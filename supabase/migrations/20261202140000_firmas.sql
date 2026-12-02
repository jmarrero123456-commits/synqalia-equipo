-- synqalia · Firma digital de PDF con AutoFirma (02/12/2026)
-- La firma se hace en el ordenador de la persona (AutoFirma + su certificado). Aquí solo se guarda una copia del PDF
-- firmado y el registro de quién firmó qué y cuándo.
-- PostgreSQL estándar: quién es la persona y su empresa salen de app_usuario_actual() / app_empresa_actual()
-- (no de funciones exclusivas de Supabase). Cada fila lleva company_id; RLS por empresa y persona; queda en audit_log.

create table if not exists public.firmas (
  id            uuid primary key default gen_random_uuid(),
  company_id    text not null,
  owner_email   text not null,
  nombre        text not null check (length(nombre) between 1 and 200),
  origen        jsonb not null default '{}'::jsonb,   -- de dónde salió el PDF (p. ej. {"tipo":"correo","mid":…,"aid":…,"adjunto":…})
  firmante      text,                                 -- nombre del titular del certificado (sin DNI/NIF)
  sha256_original text,
  sha256_firmado  text,
  bytes         integer check (bytes is null or bytes between 1 and 52428800),
  path          text not null unique,                 -- <empresa>/<id>.pdf en el cubo «firmas»
  created_at    timestamptz not null default now()
);
create index if not exists firmas_owner_idx on public.firmas (company_id, owner_email, created_at desc);

alter table public.firmas enable row level security;
revoke all on public.firmas from anon;
grant select on public.firmas to authenticated;
drop policy if exists firmas_propias on public.firmas;
create policy firmas_propias on public.firmas for select to authenticated
  using (company_id = public.app_empresa_actual() and owner_email = public.app_usuario_actual());
-- Las altas solo por firma_registrar (valida empresa y persona y deja constancia en audit_log).

create or replace function public.firma_registrar(
  p_nombre text, p_origen jsonb, p_firmante text, p_sha_original text, p_sha_firmado text, p_bytes integer)
returns table (id uuid, path text)
language plpgsql security definer set search_path = public as $$
declare
  v_email text := public.app_usuario_actual();
  v_emp   text := public.app_empresa_actual();
  v_id    uuid := gen_random_uuid();
  v_path  text;
begin
  if coalesce(v_email, '') = '' or v_emp is null then raise exception 'no_autorizado'; end if;
  if p_bytes is null or p_bytes < 1 or p_bytes > 52428800 then raise exception 'tamano_no_valido'; end if;
  v_path := v_emp || '/' || v_id::text || '.pdf';
  insert into public.firmas (id, company_id, owner_email, nombre, origen, firmante, sha256_original, sha256_firmado, bytes, path)
  values (v_id, v_emp, v_email, left(coalesce(nullif(trim(p_nombre), ''), 'documento (firmado).pdf'), 200),
          coalesce(p_origen, '{}'::jsonb), left(p_firmante, 200), p_sha_original, p_sha_firmado, p_bytes, v_path);
  insert into public.audit_log (company_id, accion, detalle)
  values (v_emp, 'firma.pdf', jsonb_build_object('firma', v_id, 'por', v_email, 'nombre', p_nombre, 'firmante', p_firmante,
          'origen', coalesce(p_origen, '{}'::jsonb), 'sha256_original', p_sha_original, 'sha256_firmado', p_sha_firmado, 'bytes', p_bytes));
  return query select v_id, v_path;
end $$;
revoke all on function public.firma_registrar(text, jsonb, text, text, text, integer) from public, anon;
grant execute on function public.firma_registrar(text, jsonb, text, text, text, integer) to authenticated;

-- ¿Esta ruta del cubo es una firma de la persona que pide? (para subir y para abrir)
create or replace function public.firma_path_ok(p text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.firmas f
                 where f.path = p and f.company_id = public.app_empresa_actual() and f.owner_email = public.app_usuario_actual())
$$;

-- Cubo privado: solo enlaces firmados que caducan. 50 MB por archivo.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('firmas', 'firmas', false, 52428800, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = array['application/pdf'];

drop policy if exists firmas_files_read on storage.objects;
drop policy if exists firmas_files_ins on storage.objects;
create policy firmas_files_read on storage.objects for select to authenticated using (bucket_id = 'firmas' and public.firma_path_ok(name));
create policy firmas_files_ins on storage.objects for insert to authenticated with check (bucket_id = 'firmas' and public.firma_path_ok(name));
-- Sin políticas de borrar ni de cambiar: una copia firmada no se pisa ni se borra desde la web.
