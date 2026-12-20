-- Trabajadores de salones propios y sus nóminas (20/12/2026).
-- Primera carga: nóminas 2026 de Provalliance Canarias que Elena Manero (RRHH) manda por correo, ya separadas
-- por trabajador y mes (una carpeta por trabajador, un PDF por mes; si un correo posterior corrige una nómina,
-- la nueva queda como «final» y la anterior como «sustituida»).
-- Datos personales: solo los ve el administrador. Más adelante, cada trabajador verá solo las suyas desde su app
-- (columna email; la política se añadirá entonces). Los PDF van al bucket privado «nominas» (ruta
-- <empresa>/<dni>/<mes>-<correo>-<nombre>), siempre a través de storage.js y con enlace firmado que caduca.
-- Cada apertura de una nómina y cada carga quedan en audit_log. SQL estándar salvo las reglas del bucket.

create table if not exists public.trabajadores (
  id bigserial primary key,
  company_id text not null,
  dni text not null,                      -- DNI/NIE; si la nómina no lo trae, el nombre
  nombre text not null,
  empresa_cif text,
  centro text,                            -- centro de la última nómina (nombre en la nómina)
  local_id bigint references public.locales(id) on delete set null,
  email text,                             -- para la futura app del trabajador
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, dni)
);
create index if not exists trabajadores_local_idx on public.trabajadores(company_id, local_id);

create table if not exists public.trabajador_nominas (
  id bigserial primary key,
  company_id text not null,
  trabajador_id bigint not null references public.trabajadores(id) on delete cascade,
  mes date not null,                      -- primer día del mes de la nómina
  correo date not null,                   -- fecha del correo de RRHH del que sale
  estado text not null default 'final' check (estado in ('final', 'sustituida')),
  liquido numeric(12,2),
  comision numeric(12,2),                 -- suma de las líneas de comisión de la nómina
  conceptos jsonb not null default '[]'::jsonb,   -- [{concepto, importe}]
  centro text,
  local_id bigint references public.locales(id) on delete set null,
  origen text,                            -- archivo del correo del que sale
  archivo_ref text not null,              -- «sq:nominas/…» (nunca un enlace público)
  cargado_por text default public.me_email(),
  created_at timestamptz not null default now(),
  unique (company_id, trabajador_id, mes, correo)
);
create index if not exists trabajador_nominas_idx on public.trabajador_nominas(company_id, trabajador_id, mes);

alter table public.trabajadores enable row level security;
alter table public.trabajador_nominas enable row level security;
drop policy if exists trab_admin on public.trabajadores;
create policy trab_admin on public.trabajadores for all to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.is_admin()))
  with check (company_id = (select public.app_empresa_actual()) and (select public.is_admin()));
drop policy if exists trabnom_admin on public.trabajador_nominas;
create policy trabnom_admin on public.trabajador_nominas for all to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.is_admin()))
  with check (company_id = (select public.app_empresa_actual()) and (select public.is_admin()));
grant select, insert, update, delete on public.trabajadores, public.trabajador_nominas to authenticated;
grant usage, select on sequence public.trabajadores_id_seq, public.trabajador_nominas_id_seq to authenticated;

-- Carga de un lote de nóminas ya subidas al bucket. p = {fuente, filas:[{dni,nombre,cif,mes,correo,estado,liquido,
-- comision,conceptos,centro,local_id,origen,archivo_ref}]}. Idempotente: la misma nómina (trabajador, mes, correo) se actualiza.
create or replace function public.nominas_cargar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar nóminas'; end if;
  insert into trabajadores(company_id, dni, nombre, empresa_cif)
  select distinct on (f->>'dni') v_co, f->>'dni', f->>'nombre', f->>'cif'
    from jsonb_array_elements(p->'filas') f
  on conflict (company_id, dni) do update set nombre = excluded.nombre, empresa_cif = coalesce(excluded.empresa_cif, trabajadores.empresa_cif), updated_at = now();

  insert into trabajador_nominas(company_id, trabajador_id, mes, correo, estado, liquido, comision, conceptos, centro, local_id, origen, archivo_ref)
  select v_co, t.id, (f->>'mes')::date, (f->>'correo')::date, f->>'estado', nullif(f->>'liquido', '')::numeric, nullif(f->>'comision', '')::numeric,
         coalesce(f->'conceptos', '[]'::jsonb), nullif(f->>'centro', ''), nullif(f->>'local_id', '')::bigint, f->>'origen', f->>'archivo_ref'
    from jsonb_array_elements(p->'filas') f
    join trabajadores t on t.company_id = v_co and t.dni = f->>'dni'
  on conflict (company_id, trabajador_id, mes, correo) do update set estado = excluded.estado, liquido = excluded.liquido, comision = excluded.comision,
     conceptos = excluded.conceptos, centro = excluded.centro, local_id = excluded.local_id, origen = excluded.origen, archivo_ref = excluded.archivo_ref;
  get diagnostics n = row_count;

  -- Centro y local del trabajador = los de su última nómina final.
  update trabajadores t set centro = u.centro, local_id = u.local_id, updated_at = now()
    from (select distinct on (trabajador_id) trabajador_id, centro, local_id from trabajador_nominas
           where company_id = v_co and estado = 'final' and centro is not null order by trabajador_id, mes desc) u
   where t.company_id = v_co and t.id = u.trabajador_id;

  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'nominas_cargar', jsonb_build_object('por', me_email(), 'fuente', p->>'fuente', 'filas', n));
  return jsonb_build_object('nominas', n);
end $$;

-- Abrir una nómina: comprueba permiso, deja constancia y devuelve la referencia del archivo
-- (el enlace firmado lo pide storage.js con esa referencia).
create or replace function public.nomina_abrir(p_id bigint) returns text
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); r record;
begin
  if not is_admin() then raise exception 'Sin permiso para ver nóminas'; end if;
  select n.archivo_ref, n.mes, t.dni into r from trabajador_nominas n join trabajadores t on t.id = n.trabajador_id
   where n.id = p_id and n.company_id = v_co;
  if r.archivo_ref is null then raise exception 'Nómina no encontrada'; end if;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'nomina_abrir', jsonb_build_object('por', me_email(), 'nomina', p_id, 'dni', r.dni, 'mes', r.mes));
  return r.archivo_ref;
end $$;

revoke all on function public.nominas_cargar(jsonb), public.nomina_abrir(bigint) from public;
grant execute on function public.nominas_cargar(jsonb), public.nomina_abrir(bigint) to authenticated;

-- Bucket privado «nominas»: solo el administrador de la empresa sube y firma enlaces.
insert into storage.buckets (id, name, public, file_size_limit)
values ('nominas', 'nominas', false, 10485760)
on conflict (id) do nothing;
drop policy if exists nominas_files_read on storage.objects;
create policy nominas_files_read on storage.objects for select to authenticated
  using (bucket_id = 'nominas' and split_part(name, '/', 1) = (select public.app_empresa_actual()) and (select public.is_admin()));
drop policy if exists nominas_files_upload on storage.objects;
create policy nominas_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'nominas' and split_part(name, '/', 1) = (select public.app_empresa_actual()) and (select public.is_admin()));
drop policy if exists nominas_files_update on storage.objects;
create policy nominas_files_update on storage.objects for update to authenticated
  using (bucket_id = 'nominas' and split_part(name, '/', 1) = (select public.app_empresa_actual()) and (select public.is_admin()));
