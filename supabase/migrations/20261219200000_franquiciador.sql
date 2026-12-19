-- Franquiciador de cada salón (19/12/2026)
-- Los franquiciados tienen contrato con distintas sociedades del grupo (Jean Louis David Franchise, Franck Provost
-- Franchise, Rasel, ISUC, Peldom…). Cada sociedad lleva sus datos legales y quién firma por ella; la etapa abierta del
-- local dice con cuál tiene el contrato, y los acuerdos (planes de pago, bonificaciones) se firman con esa sociedad.
-- SQL estándar; la carga inicial (qué sociedad tiene cada salón) son datos de negocio y se hace aparte, no aquí.

-- 1) Sociedades del grupo (código = número de sociedad en X3, p. ej. '002')
create table if not exists public.grupo_sociedades (
  company_id      text not null default public.app_empresa_actual(),
  codigo          text not null,
  nombre          text not null,
  cif             text,
  domicilio       text,
  firmante_email  text,
  firmante        text,
  firmante_cargo  text,
  activa          boolean not null default true,
  updated_by      text,
  updated_at      timestamptz not null default now(),
  primary key (company_id, codigo)
);
alter table public.grupo_sociedades enable row level security;
drop policy if exists grupo_sociedades_ver on public.grupo_sociedades;
create policy grupo_sociedades_ver on public.grupo_sociedades for select using (company_id = public.app_empresa_actual());
revoke insert, update, delete on public.grupo_sociedades from anon, authenticated;

-- Guardar una sociedad (administradores). El firmante debe ser un contacto de la organización.
create or replace function public.grupo_sociedad_guardar(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare comp text := public.app_empresa_actual(); me text := public.me_email(); f text := nullif(lower(p->>'firmante_email'), '');
begin
  if not public.is_admin() then raise exception 'no_autorizado'; end if;
  if coalesce(p->>'codigo', '') = '' or coalesce(p->>'nombre', '') = '' then raise exception 'faltan_datos'; end if;
  if f is not null and not exists (select 1 from members where company_id = comp and lower(email) = f)
     and not exists (select 1 from directorio where company_id = comp and lower(email) = f) then
    raise exception 'contacto_no_valido: %', f;
  end if;
  insert into grupo_sociedades(company_id, codigo, nombre, cif, domicilio, firmante_email, firmante, firmante_cargo, activa, updated_by, updated_at)
  values (comp, p->>'codigo', p->>'nombre', nullif(p->>'cif', ''), nullif(p->>'domicilio', ''), f, nullif(p->>'firmante', ''),
          nullif(p->>'firmante_cargo', ''), coalesce((p->>'activa')::boolean, true), me, now())
  on conflict (company_id, codigo) do update set nombre = excluded.nombre, cif = excluded.cif, domicilio = excluded.domicilio,
    firmante_email = excluded.firmante_email, firmante = excluded.firmante, firmante_cargo = excluded.firmante_cargo,
    activa = excluded.activa, updated_by = me, updated_at = now();
  insert into audit_log(company_id, accion, detalle) values (comp, 'grupo.sociedad', p || jsonb_build_object('por', me));
end $$;

-- 2) Franquiciador en la etapa del local (cambia con el contrato, así que va por etapa)
alter table public.local_etapas add column if not exists franquiciador text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'local_etapas_franquiciador_fk') then
    alter table public.local_etapas add constraint local_etapas_franquiciador_fk
      foreign key (company_id, franquiciador) references public.grupo_sociedades(company_id, codigo);
  end if;
end $$;

-- 3) El buscador de salones de Acuerdos devuelve también el franquiciador de la etapa abierta
drop function if exists public.acuerdo_buscar_locales(text);
create function public.acuerdo_buscar_locales(p_q text) returns table (
  id bigint, dni text, nombre text, ciudad text, sociedad text, cif text, tercero_x3 text, franquiciador text)
language sql stable security definer set search_path = public as $$
  select l.id, l.dni, l.nombre, l.ciudad, coalesce(e.titular, l.franquiciado, l.sociedad), e.cif, e.tercero_x3, e.franquiciador
    from locales l
    left join lateral (select * from local_etapas e where e.local_id = l.id and e.hasta is null order by e.desde desc nulls last limit 1) e on true
   where l.company_id = public.app_empresa_actual()
     and (coalesce(p_q, '') = '' or l.nombre ilike '%' || p_q || '%' or l.dni ilike '%' || p_q || '%'
          or coalesce(e.titular, l.franquiciado, '') ilike '%' || p_q || '%' or coalesce(e.tercero_x3, '') ilike '%' || p_q || '%')
   order by l.nombre limit 20
$$;
revoke all on function public.acuerdo_buscar_locales(text) from public, anon;
grant execute on function public.acuerdo_buscar_locales(text) to authenticated;
revoke all on function public.grupo_sociedad_guardar(jsonb) from public, anon;
grant execute on function public.grupo_sociedad_guardar(jsonb) to authenticated;

-- 4) Los acuerdos guardan con qué sociedad se firman en datos.franquiciador (código); el servidor toma de
--    grupo_sociedades su nombre, CIF, domicilio y firmante al generar el documento.
