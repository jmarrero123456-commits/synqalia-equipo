-- Incidencias del mes por trabajador (bajas, vacaciones, permisos, descuentos por trabajo mal hecho, premios…).
-- Las anota la supervisora a lo largo del mes; van en la prenómina a RRHH junto con las comisiones e incentivos,
-- y al llegar la nómina se marca si RRHH las ha reflejado.
-- Quién: el administrador y quien lleva el salón del trabajador (locales_de). Revisar contra la nómina: solo admin.
-- Todas las líneas de cada nómina (código, concepto, cuantía, devengo/deducción) para comprobar incidencias:
-- 451 ENFERMEDAD / 452 ACCIDENTE / 455 COMPLEMENTO I.L.T. traen los días de baja en la cuantía.
alter table public.trabajador_nominas add column if not exists lineas jsonb;

create table if not exists public.trabajador_incidencias (
  id bigserial primary key,
  company_id text not null,
  trabajador_id bigint not null references public.trabajadores(id) on delete cascade,
  mes date not null,                         -- mes de cierre (prenómina) al que va, día 1
  tipo text not null check (tipo in ('baja','vacaciones','permiso','descuento','abono','horas_extra','otro')),
  desde date,
  hasta date,
  dias numeric(5,1),
  importe numeric(10,2),                     -- con signo: descuento < 0, abono > 0; null si no lleva importe
  descripcion text,
  nomina_estado text not null default 'pendiente' check (nomina_estado in ('pendiente','reflejada','no_reflejada')),
  nomina_nota text,
  revisado_por text,
  revisado_at timestamptz,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text,
  check (hasta is null or desde is null or hasta >= desde)
);
create index if not exists trabajador_incidencias_idx on public.trabajador_incidencias(company_id, trabajador_id, mes);
create index if not exists trabajador_incidencias_mes_idx on public.trabajador_incidencias(company_id, mes);

-- ¿Puede la persona anotar incidencias de este trabajador? Admin, o quien lleva hoy su salón.
create or replace function public.trabajador_supervisa(p_trabajador bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trabajadores t where t.id = p_trabajador and t.company_id = app_empresa_actual()
                  and (is_admin() or t.local_id in (select locales_de(me_email())))) $$;
revoke all on function public.trabajador_supervisa(bigint) from public;
grant execute on function public.trabajador_supervisa(bigint) to authenticated;

alter table public.trabajador_incidencias enable row level security;
drop policy if exists trabinci_ver on public.trabajador_incidencias;
create policy trabinci_ver on public.trabajador_incidencias for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and public.trabajador_supervisa(trabajador_id));
grant select on public.trabajador_incidencias to authenticated;

-- Guardar o borrar. p = {id?, trabajador_id, mes, tipo, desde?, hasta?, dias?, importe?, descripcion?, borrar?}
create or replace function public.trabajador_incidencia_guardar(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_id bigint := nullif(p->>'id','')::bigint; v_t bigint; v_rev text;
begin
  if v_id is not null then
    select trabajador_id, nomina_estado into v_t, v_rev from trabajador_incidencias where id = v_id and company_id = v_co;
    if v_t is null then raise exception 'Incidencia no encontrada'; end if;
    if v_rev <> 'pendiente' and not is_admin() then raise exception 'Esta incidencia ya se revisó con la nómina: solo el administrador puede cambiarla'; end if;
  else
    v_t := (p->>'trabajador_id')::bigint;
  end if;
  if not trabajador_supervisa(v_t) then raise exception 'No llevas el salón de este trabajador'; end if;
  if coalesce((p->>'borrar')::boolean, false) then
    delete from trabajador_incidencias where id = v_id and company_id = v_co;
  elsif v_id is null then
    insert into trabajador_incidencias(company_id, trabajador_id, mes, tipo, desde, hasta, dias, importe, descripcion, created_by, updated_by)
    values (v_co, v_t, date_trunc('month', (p->>'mes')::date)::date, p->>'tipo', nullif(p->>'desde','')::date, nullif(p->>'hasta','')::date,
            nullif(p->>'dias','')::numeric, nullif(p->>'importe','')::numeric, nullif(p->>'descripcion',''), me_email(), me_email())
    returning id into v_id;
  else
    update trabajador_incidencias set mes = date_trunc('month', (p->>'mes')::date)::date, tipo = p->>'tipo',
      desde = nullif(p->>'desde','')::date, hasta = nullif(p->>'hasta','')::date, dias = nullif(p->>'dias','')::numeric,
      importe = nullif(p->>'importe','')::numeric, descripcion = nullif(p->>'descripcion',''), updated_at = now(), updated_by = me_email()
     where id = v_id and company_id = v_co;
  end if;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'trabajador_incidencia_guardar', jsonb_build_object('por', me_email(), 'id', v_id, 'datos', p));
  return v_id;
end $$;
revoke all on function public.trabajador_incidencia_guardar(jsonb) from public;
grant execute on function public.trabajador_incidencia_guardar(jsonb) to authenticated;

-- Al llegar la nómina: ¿RRHH la reflejó? estado = pendiente | reflejada | no_reflejada. Solo admin.
create or replace function public.trabajador_incidencia_revisar(p_id bigint, p_estado text, p_nota text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual();
begin
  if not is_admin() then raise exception 'Solo un administrador revisa las nóminas'; end if;
  if p_estado not in ('pendiente','reflejada','no_reflejada') then raise exception 'Estado no válido'; end if;
  update trabajador_incidencias set nomina_estado = p_estado, nomina_nota = p_nota,
    revisado_por = case when p_estado = 'pendiente' then null else me_email() end,
    revisado_at = case when p_estado = 'pendiente' then null else now() end
   where id = p_id and company_id = v_co;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'trabajador_incidencia_revisar', jsonb_build_object('por', me_email(), 'id', p_id, 'estado', p_estado, 'nota', p_nota));
end $$;
revoke all on function public.trabajador_incidencia_revisar(bigint, text, text) from public;
grant execute on function public.trabajador_incidencia_revisar(bigint, text, text) to authenticated;
