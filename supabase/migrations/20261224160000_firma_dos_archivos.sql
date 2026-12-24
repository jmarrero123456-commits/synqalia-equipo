-- Synqalia Firma (24/12/2026, Jaime): el documento firmado y su certificado van en dos archivos, cada empresa rellena los datos
-- de sus avisos legales y se guardan los datos de quienes firman por la compañía.

-- 1) Certificado de firma en archivo aparte (los acuerdos cerrados antes lo llevan dentro del firmado)
alter table public.acuerdos add column if not exists certificado_ref text;
alter table public.acuerdos add column if not exists certificado_sha256 text;

-- 2) Avisos sobre la firma electrónica: {razon_social, email, telefono, direccion, coste_papel}. Vacío: la sociedad del acuerdo y quien lo envió
alter table public.acuerdo_ajustes add column if not exists avisos jsonb not null default '{}'::jsonb;

create or replace function public.acuerdo_avisos_guardar(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare comp text := public.app_empresa_actual(); me text := public.me_email(); v jsonb;
begin
  if not public.is_admin() then raise exception 'no_autorizado'; end if;
  if coalesce(trim(p->>'email'), '') <> '' and trim(p->>'email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'correo_no_valido'; end if;
  select coalesce(jsonb_object_agg(k, left(trim(p->>k), 200)), '{}'::jsonb) into v
    from unnest(array['razon_social', 'email', 'telefono', 'direccion', 'coste_papel']) k where coalesce(trim(p->>k), '') <> '';
  insert into acuerdo_ajustes(company_id, avisos, updated_by, updated_at) values (comp, v, me, now())
  on conflict (company_id) do update set avisos = excluded.avisos, updated_by = me, updated_at = now();
  insert into audit_log(company_id, accion, detalle) values (comp, 'acuerdo.avisos', v || jsonb_build_object('por', me));
end $$;

-- 3) Quienes firman por la compañía: nombre completo y documento de identidad. Solo los ve un administrador
create table if not exists public.firma_personas (
  company_id text not null,
  email      text not null,
  nombre     text,
  documento  text,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (company_id, email)
);
alter table public.firma_personas enable row level security;
revoke all on public.firma_personas from anon, authenticated;
grant select on public.firma_personas to authenticated;
drop policy if exists firma_personas_sel on public.firma_personas;
create policy firma_personas_sel on public.firma_personas for select using (company_id = public.app_empresa_actual() and public.is_admin());

create or replace function public.firma_persona_guardar(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare comp text := public.app_empresa_actual(); me text := public.me_email(); e text := lower(trim(coalesce(p->>'email', '')));
begin
  if not public.is_admin() then raise exception 'no_autorizado'; end if;
  if e = '' then raise exception 'faltan_datos'; end if;
  insert into firma_personas(company_id, email, nombre, documento, updated_by, updated_at)
  values (comp, e, nullif(trim(p->>'nombre'), ''), nullif(upper(trim(p->>'documento')), ''), me, now())
  on conflict (company_id, email) do update set nombre = excluded.nombre, documento = excluded.documento, updated_by = me, updated_at = now();
  -- El documento de identidad no se copia al registro
  insert into audit_log(company_id, accion, detalle) values (comp, 'firma.persona', jsonb_build_object('email', e, 'por', me));
end $$;

revoke all on function public.acuerdo_avisos_guardar(jsonb), public.firma_persona_guardar(jsonb) from public, anon;
grant execute on function public.acuerdo_avisos_guardar(jsonb), public.firma_persona_guardar(jsonb) to authenticated;
