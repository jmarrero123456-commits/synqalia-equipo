-- synqalia · venta diaria de Maxneo para comparar periodos con días comparables (21/12/2026)
-- Pedido de Jaime: comparar del día 1 a ayer frente a los mismos días de la semana del año anterior
-- (1–20 dic 2026 frente a 2–21 dic 2025), por red, área manager, salón y estilista.
-- equipo_venta_dia: un registro por día, salón y profesional; prof_id = '' es el total del salón
-- (sus tickets no se repiten aunque un ticket lo atiendan dos profesionales).
-- Se llena con el informe 118/188 de Maxneo (líneas de venta) mes a mes para 2025–2026 y luego cada día con el correo.
-- SQL estándar. company_id + RLS (admin o AM del local, como equipo_salon_mes).

create table if not exists equipo_venta_dia (
  company_id text not null,
  fecha date not null,
  mx_shop text not null,
  local_id bigint,
  prof_id text not null default '',
  nombre text,
  servicios numeric not null default 0,          -- con IVA
  productos numeric not null default 0,          -- con IVA
  otros numeric not null default 0,              -- bonos, vales… (ni servicio ni producto)
  tickets int not null default 0,
  tickets_producto int not null default 0,
  tickets_mujer int not null default 0,
  tickets_hombre int not null default 0,
  importe_mujer numeric not null default 0,
  importe_hombre numeric not null default 0,
  unidades_producto numeric not null default 0,
  fuente text,                                   -- 'informe118' | 'correo188' …
  updated_at timestamptz not null default now(),
  primary key (company_id, fecha, mx_shop, prof_id)
);
create index if not exists equipo_venta_dia_local on equipo_venta_dia (company_id, local_id, fecha);
create index if not exists equipo_venta_dia_fecha on equipo_venta_dia (company_id, fecha, prof_id);

alter table equipo_venta_dia enable row level security;
drop policy if exists equipo_venta_dia_ver on equipo_venta_dia;
create policy equipo_venta_dia_ver on equipo_venta_dia for select using (
  company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select pyg_locales())));

-- Carga (solo admin): p = {filas: [{fecha, mx_shop, prof_id, nombre, servicios, productos, otros, tickets, tickets_producto,
--   tickets_mujer, tickets_hombre, importe_mujer, importe_hombre, unidades_producto}], fuente}
-- Sustituye los días que trae. local_id sale de local_codigos 'maxneo'.
create or replace function equipo_cargar_dia(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); n int;
begin
  if not is_admin() then raise exception 'Solo el administrador carga la venta diaria'; end if;
  insert into equipo_venta_dia as v (company_id, fecha, mx_shop, local_id, prof_id, nombre, servicios, productos, otros, tickets,
    tickets_producto, tickets_mujer, tickets_hombre, importe_mujer, importe_hombre, unidades_producto, fuente, updated_at)
  select co, (f->>'fecha')::date, f->>'mx_shop',
    (select lc.local_id from local_codigos lc where lc.company_id = co and lc.sistema = 'maxneo' and lc.codigo = f->>'mx_shop' limit 1),
    coalesce(f->>'prof_id', ''), f->>'nombre',
    coalesce((f->>'servicios')::numeric, 0), coalesce((f->>'productos')::numeric, 0), coalesce((f->>'otros')::numeric, 0),
    coalesce((f->>'tickets')::int, 0), coalesce((f->>'tickets_producto')::int, 0),
    coalesce((f->>'tickets_mujer')::int, 0), coalesce((f->>'tickets_hombre')::int, 0),
    coalesce((f->>'importe_mujer')::numeric, 0), coalesce((f->>'importe_hombre')::numeric, 0),
    coalesce((f->>'unidades_producto')::numeric, 0), p->>'fuente', now()
  from jsonb_array_elements(p->'filas') f
  on conflict (company_id, fecha, mx_shop, prof_id) do update set
    local_id = excluded.local_id, nombre = excluded.nombre, servicios = excluded.servicios, productos = excluded.productos,
    otros = excluded.otros, tickets = excluded.tickets, tickets_producto = excluded.tickets_producto,
    tickets_mujer = excluded.tickets_mujer, tickets_hombre = excluded.tickets_hombre, importe_mujer = excluded.importe_mujer,
    importe_hombre = excluded.importe_hombre, unidades_producto = excluded.unidades_producto, fuente = excluded.fuente, updated_at = now();
  get diagnostics n = row_count; return n;
end $$;
revoke all on function equipo_cargar_dia(jsonb) from public;
grant execute on function equipo_cargar_dia(jsonb) to authenticated;

-- Suma de dos periodos (el elegido y el comparable) por salón y profesional. La suma se hace en el servidor y respeta RLS.
-- p = {desde, hasta, cdesde, chasta}. Devuelve [{s: mx_shop, p: prof_id, n: nombre, a: {...}, b: {...}}]
create or replace function equipo_periodo(p jsonb) returns jsonb
language sql stable security invoker set search_path = public as $$
  with r as (
    select v.mx_shop, v.prof_id,
      case when v.fecha between (p->>'desde')::date and (p->>'hasta')::date then 'a' else 'b' end per,
      max(v.nombre) nombre, sum(v.servicios) s, sum(v.productos) pr, sum(v.otros) o, sum(v.tickets) tk, sum(v.tickets_producto) tp,
      sum(v.tickets_mujer) tw, sum(v.tickets_hombre) th, sum(v.importe_mujer) iw, sum(v.importe_hombre) ih,
      sum(v.unidades_producto) up, count(distinct v.fecha) dias
    from equipo_venta_dia v
    where v.company_id = app_empresa_actual()
      and (v.fecha between (p->>'desde')::date and (p->>'hasta')::date
        or (p->>'cdesde') is not null and v.fecha between (p->>'cdesde')::date and (p->>'chasta')::date)
    group by 1, 2, 3
  )
  select coalesce(jsonb_agg(jsonb_build_object('s', x.mx_shop, 'p', x.prof_id, 'n', x.nombre, 'a', x.a, 'b', x.b)), '[]'::jsonb)
  from (
    select mx_shop, prof_id, max(nombre) nombre,
      (array_agg(jsonb_build_object('s', s, 'p', pr, 'o', o, 'tk', tk, 'tp', tp, 'tw', tw, 'th', th, 'iw', iw, 'ih', ih, 'up', up, 'd', dias)) filter (where per = 'a'))[1] a,
      (array_agg(jsonb_build_object('s', s, 'p', pr, 'o', o, 'tk', tk, 'tp', tp, 'tw', tw, 'th', th, 'iw', iw, 'ih', ih, 'up', up, 'd', dias)) filter (where per = 'b'))[1] b
    from r group by 1, 2
  ) x
$$;
grant execute on function equipo_periodo(jsonb) to authenticated;

-- Días cargados (para saber hasta dónde llega el dato): primer y último día y nº de días por año.
create or replace function equipo_dias_cargados() returns jsonb
language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('anio', a, 'desde', d0, 'hasta', d1, 'dias', n) order by a), '[]'::jsonb)
  from (select extract(year from fecha)::int a, min(fecha) d0, max(fecha) d1, count(distinct fecha) n
        from equipo_venta_dia where company_id = app_empresa_actual() and prof_id = '' group by 1) t
$$;
grant execute on function equipo_dias_cargados() to authenticated;
