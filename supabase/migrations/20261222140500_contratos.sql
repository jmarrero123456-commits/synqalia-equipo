-- Contratos de los salones (alquiler, El Corte Inglés, franquicia) en la ficha del local (22/12/2026).
-- Dos niveles, por persona y no por ser administrador:
--   resumen   → vencimiento, preaviso, condiciones y cosas a tener en cuenta. Lo ven además, siempre, quienes llevan el salón.
--   documento → además, la lista de documentos con el enlace para abrirlos en DiliTrust.
-- Los documentos NO se descargan ni se guardan en Synqalia (decisión de Jaime, 22/12/2026): solo el resumen.
-- Aquí solo va la estructura: los contratos, los correos y los datos del negocio NO van en el repositorio.

create table if not exists public.contrato_permisos (
  company_id text not null,
  email      text not null check (email = lower(email)),
  nivel      text not null check (nivel in ('resumen', 'documento')),
  creado_por text,
  created_at timestamptz not null default now(),
  primary key (company_id, email)
);

-- Un contrato = una relación (el alquiler de un local, la franquicia de un salón…); sus anexos van en contrato_docs.
create table if not exists public.contratos (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  local_id      bigint references public.locales(id) on delete set null,
  clase         text not null check (clase in ('arrendamiento', 'eci', 'franquicia', 'otro')),
  titulo        text not null,
  contraparte   text,
  sociedad      text,
  fecha_firma   date,
  inicio        date,
  vencimiento   date,
  prox_vencimiento date,          -- próxima fecha en la que se puede salir o renovar, si es distinta del final
  prox_nota     text,
  preaviso      text,             -- tal como lo dice el contrato («6 meses»)
  preaviso_limite date,           -- último día para comunicarlo
  renovacion    text,
  renta         text,
  fianza        text,
  condiciones   jsonb not null default '[]'::jsonb,   -- [{t:'Superficie', v:'120 m²'}]
  atencion      text,             -- cosas a tener en cuenta
  plan_pagos    jsonb,            -- {importe, cuotas, fin, firmado, nota}
  estado        text not null default 'vigente' check (estado in ('vigente', 'vencido', 'rescindido', 'sin_confirmar')),
  revisado      boolean not null default false,       -- true: leído en el documento, no solo en la ficha de origen
  fuente        text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    text
);
create index if not exists contratos_local on public.contratos(company_id, local_id);

create table if not exists public.contrato_docs (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  contrato_id bigint references public.contratos(id) on delete set null,
  local_id    bigint references public.locales(id) on delete set null,
  ref_origen  text not null,
  origen_id   text,
  nombre      text not null,
  tipo        text,
  fecha       date,
  created_at  timestamptz not null default now(),
  unique (company_id, ref_origen)
);
create index if not exists contrato_docs_local on public.contrato_docs(company_id, local_id);
create index if not exists contrato_docs_contrato on public.contrato_docs(contrato_id);

alter table public.contrato_permisos enable row level security;
alter table public.contratos enable row level security;
alter table public.contrato_docs enable row level security;
revoke all on public.contrato_permisos, public.contratos, public.contrato_docs from public, anon, authenticated;
grant select on public.contrato_permisos, public.contratos, public.contrato_docs to authenticated;
grant update on public.contratos to authenticated;

-- Nivel de la persona que pregunta: 'documento', 'resumen' o null.
create or replace function public.contrato_nivel() returns text
language sql stable security definer set search_path = public as $$
  select nivel from contrato_permisos where company_id = app_empresa_actual() and email = lower(me_email()) $$;

-- Locales cuyo resumen puede ver: los que lleva, y con permiso, todos los que ya ve en Red.
create or replace function public.contrato_locales() returns setof bigint
language sql stable security definer set search_path = public as $$
  select locales_de(me_email())
  union
  select v from locales_visibles() v where (select contrato_nivel()) is not null $$;

revoke all on function public.contrato_nivel(), public.contrato_locales() from public, anon;
grant execute on function public.contrato_nivel(), public.contrato_locales() to authenticated;

drop policy if exists contrato_permisos_ver on public.contrato_permisos;
create policy contrato_permisos_ver on public.contrato_permisos for select to authenticated
  using (company_id = (select app_empresa_actual())
    and (email = (select lower(me_email())) or ((select is_admin()) and (select contrato_nivel()) = 'documento')));

drop policy if exists contratos_ver on public.contratos;
create policy contratos_ver on public.contratos for select to authenticated
  using (company_id = (select app_empresa_actual())
    and (local_id in (select contrato_locales()) or ((select is_admin()) and (select contrato_nivel()) = 'documento')));
drop policy if exists contratos_editar on public.contratos;
create policy contratos_editar on public.contratos for update to authenticated
  using (company_id = (select app_empresa_actual()) and (select is_admin()) and (select contrato_nivel()) = 'documento')
  with check (company_id = (select app_empresa_actual()) and (select is_admin()) and (select contrato_nivel()) = 'documento');

drop policy if exists contrato_docs_ver on public.contrato_docs;
create policy contrato_docs_ver on public.contrato_docs for select to authenticated
  using (company_id = (select app_empresa_actual()) and (select contrato_nivel()) = 'documento'
    and ((select is_admin()) or local_id in (select contrato_locales())));

-- Cambios del resumen: quedan en el registro con lo que había antes.
create or replace function public.contratos_apunta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if coalesce(me_email(), '') <> '' then
    new.updated_by := me_email();
    insert into audit_log(company_id, owner, accion, detalle)
    values (old.company_id, app_uid(), 'contrato.cambiar', jsonb_build_object('por', me_email(), 'contrato', old.id, 'local', old.local_id,
      'antes', (select coalesce(jsonb_object_agg(a.key, a.value), '{}'::jsonb) from jsonb_each(to_jsonb(old)) a
                where a.key not in ('updated_at', 'updated_by') and a.value is distinct from to_jsonb(new) -> a.key)));
  end if;
  return new;
end $$;
revoke all on function public.contratos_apunta() from public, anon, authenticated;
drop trigger if exists contratos_apunta on public.contratos;
create trigger contratos_apunta before update on public.contratos for each row execute function public.contratos_apunta();

-- Dar, cambiar o quitar el permiso de una persona (p_nivel null = quitar). Solo quien es admin y ya ve los documentos.
create or replace function public.contrato_permiso_poner(p_email text, p_nivel text) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_em text := lower(trim(p_email)); v_antes text;
begin
  if not is_admin() or contrato_nivel() is distinct from 'documento' then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if v_em = lower(me_email()) then raise exception 'Tu propio permiso no se cambia desde aquí'; end if;
  if not exists (select 1 from members where company_id = v_co and lower(email) = v_em) then raise exception 'Esa persona no está en la empresa'; end if;
  select nivel into v_antes from contrato_permisos where company_id = v_co and email = v_em;
  if p_nivel is null then delete from contrato_permisos where company_id = v_co and email = v_em;
  else insert into contrato_permisos(company_id, email, nivel, creado_por) values (v_co, v_em, p_nivel, me_email())
    on conflict (company_id, email) do update set nivel = excluded.nivel, creado_por = excluded.creado_por, created_at = now(); end if;
  insert into audit_log(company_id, owner, accion, detalle)
  values (v_co, app_uid(), 'contrato.permiso', jsonb_build_object('por', me_email(), 'persona', v_em, 'antes', v_antes, 'ahora', p_nivel));
end $$;

revoke all on function public.contrato_permiso_poner(text, text) from public, anon;
grant execute on function public.contrato_permiso_poner(text, text) to authenticated;
