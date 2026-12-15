-- Xima · Control de obra (fase 2, parte 1): presupuesto de obra por subcontratas y registro de la obra — 16/12/2026
-- PostgreSQL estándar. Cada fila lleva company_id con RLS; además el cliente filtra siempre por proyecto (xima_id).
-- El registro (obra_registro) no se puede cambiar ni borrar: lo escriben los disparadores y las acciones de la app.
-- Archivos: bucket privado «obras», ruta <empresa>/<proyecto>/<marca de tiempo>-<nombre>, siempre con enlaces firmados.

create table if not exists public.obra_subcontratas (
  id          bigint generated always as identity primary key,
  company_id  text not null default public.app_empresa_actual(),
  xima_id     text not null,                       -- proyecto de Xima (xima_docs.id, col 'projects')
  capitulo    text not null,                       -- Obra civil, Instalaciones, Mobiliario, Imagen y rotulación…
  proveedor   text not null,
  proveedor_id bigint,                             -- empresa de la Agenda, si existe
  importe     numeric(14,2) not null default 0 check (importe >= 0),  -- sin IVA
  elegida     boolean not null default true,       -- varias ofertas por capítulo: solo la elegida suma
  plan        jsonb not null default '[]'::jsonb,  -- [{importe, fecha, nota}] hasta 4 pagos
  archivos    text[] not null default '{}',        -- referencias de lib/storage, nunca enlaces públicos
  notas       text,
  estado      text not null default 'borrador'
              check (estado in ('borrador', 'pedida', 'aprobada', 'otra_oferta', 'rechazada')),
  created_by  text default public.app_usuario_actual(),
  created_at  timestamptz not null default now(),
  updated_by  text,
  updated_at  timestamptz not null default now()
);
create index if not exists obra_sub_proyecto_idx on public.obra_subcontratas (company_id, xima_id);

create table if not exists public.obra_registro (
  id          bigint generated always as identity primary key,
  company_id  text not null default public.app_empresa_actual(),
  xima_id     text not null,
  accion      text not null,      -- subcontrata.alta, subcontrata.cambio, subcontrata.baja, nota…
  detalle     jsonb not null default '{}'::jsonb,
  actor       text default public.app_usuario_actual(),
  created_at  timestamptz not null default now()
);
create index if not exists obra_registro_proyecto_idx on public.obra_registro (company_id, xima_id, created_at desc);

-- ---------- permisos: los mismos que Xima (Works, Expansión con módulo Xima, administradores) ----------
alter table public.obra_subcontratas enable row level security;
drop policy if exists obra_sub_todo on public.obra_subcontratas;
create policy obra_sub_todo on public.obra_subcontratas for all
  using (company_id = public.app_empresa_actual() and public.xima_puede())
  with check (company_id = public.app_empresa_actual() and public.xima_puede());

alter table public.obra_registro enable row level security;
drop policy if exists obra_reg_leer on public.obra_registro;
create policy obra_reg_leer on public.obra_registro for select
  using (company_id = public.app_empresa_actual() and public.xima_puede());
drop policy if exists obra_reg_apuntar on public.obra_registro;
create policy obra_reg_apuntar on public.obra_registro for insert
  with check (company_id = public.app_empresa_actual() and public.xima_puede()
              and actor = public.app_usuario_actual());
grant select, insert, update, delete on public.obra_subcontratas to authenticated;
grant select, insert on public.obra_registro to authenticated;

-- ---------- quién y cuándo; el estado de aprobación no se cambia desde aquí (parte 2: función en el servidor) ----------
create or replace function public.obra_sub_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.company_id := coalesce(public.app_empresa_actual(), new.company_id);
    new.created_by := public.app_usuario_actual();
    new.estado := 'borrador';
  else
    new.company_id := old.company_id; new.xima_id := old.xima_id;
    new.created_by := old.created_by; new.created_at := old.created_at;
    if new.estado is distinct from old.estado and current_setting('obra.decision', true) is distinct from 'si' then
      new.estado := old.estado;
    end if;
  end if;
  new.updated_by := public.app_usuario_actual();
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists obra_sub_touch on public.obra_subcontratas;
create trigger obra_sub_touch before insert or update on public.obra_subcontratas
  for each row execute function public.obra_sub_touch();

-- ---------- registro automático de cada alta, cambio y baja (y auditoría) ----------
create or replace function public.obra_sub_registrar() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; d jsonb; cambios jsonb := '{}'::jsonb;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if tg_op = 'UPDATE' then
    if new.importe is distinct from old.importe then cambios := cambios || jsonb_build_object('importe', jsonb_build_array(old.importe, new.importe)); end if;
    if new.proveedor is distinct from old.proveedor then cambios := cambios || jsonb_build_object('proveedor', jsonb_build_array(old.proveedor, new.proveedor)); end if;
    if new.capitulo is distinct from old.capitulo then cambios := cambios || jsonb_build_object('capitulo', jsonb_build_array(old.capitulo, new.capitulo)); end if;
    if new.elegida is distinct from old.elegida then cambios := cambios || jsonb_build_object('elegida', jsonb_build_array(old.elegida, new.elegida)); end if;
    if new.plan is distinct from old.plan then cambios := cambios || jsonb_build_object('plan', jsonb_build_array(old.plan, new.plan)); end if;
    if cardinality(new.archivos) <> cardinality(old.archivos) then cambios := cambios || jsonb_build_object('archivos', jsonb_build_array(cardinality(old.archivos), cardinality(new.archivos))); end if;
    if new.estado is distinct from old.estado then cambios := cambios || jsonb_build_object('estado', jsonb_build_array(old.estado, new.estado)); end if;
    if cambios = '{}'::jsonb then return null; end if;
  end if;
  d := jsonb_build_object('subcontrata', r.id, 'capitulo', r.capitulo, 'proveedor', r.proveedor, 'importe', r.importe) || case when tg_op = 'UPDATE' then jsonb_build_object('cambios', cambios) else '{}'::jsonb end;
  insert into public.obra_registro (company_id, xima_id, accion, detalle, actor)
  values (r.company_id, r.xima_id, 'subcontrata.' || case tg_op when 'INSERT' then 'alta' when 'UPDATE' then 'cambio' else 'baja' end, d, public.app_usuario_actual());
  insert into public.audit_log (company_id, owner, accion, detalle)
  values (r.company_id, auth.uid(), 'obra.subcontrata.' || lower(tg_op), d || jsonb_build_object('xima_id', r.xima_id, 'por', public.app_usuario_actual()));
  return null;
end $$;
drop trigger if exists obra_sub_registrar on public.obra_subcontratas;
create trigger obra_sub_registrar after insert or update or delete on public.obra_subcontratas
  for each row execute function public.obra_sub_registrar();

-- ---------- archivos ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('obras', 'obras', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;
create or replace function public.obras_file_ok(p text)
returns boolean language sql stable security definer set search_path = public as $$
  select split_part(p, '/', 1) = public.app_empresa_actual() and public.xima_puede()
$$;
drop policy if exists obras_files_read on storage.objects;
drop policy if exists obras_files_ins on storage.objects;
drop policy if exists obras_files_del on storage.objects;
create policy obras_files_read on storage.objects for select to authenticated using (bucket_id = 'obras' and public.obras_file_ok(name));
create policy obras_files_ins on storage.objects for insert to authenticated with check (bucket_id = 'obras' and public.obras_file_ok(name));
create policy obras_files_del on storage.objects for delete to authenticated using (bucket_id = 'obras' and public.obras_file_ok(name));

do $$ begin
  alter publication supabase_realtime add table public.obra_subcontratas;
exception when duplicate_object then null; end $$;
