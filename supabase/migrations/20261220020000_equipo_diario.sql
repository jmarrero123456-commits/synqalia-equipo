-- synqalia · carga diaria de Maxneo en Equipo (20/12/2026)
-- Del correo de las 00:00 (informe 188), que el lector «maxneo-correo» copia a maxneo_filas:
--   turnos  → equipo_turno_dia: por salón, staff y día, minutos de turno y reservados, ingresos estimados según reservas y final.
--             Sirve para «cierre estimado frente al real» por salón, área manager y red.
--   reservas (archivo «reservas-proximos-7-dias») → equipo_reserva_dia: foto de la agenda de hoy+0 a hoy+7 por salón y staff.
--             Sirve para la previsión de mañana y de los 7 días (reservas, minutos y € estimados con el €/minuto reservado real).
-- SQL estándar. company_id + RLS (admin o AM del local, como equipo_salon_mes). El cargador lo llama el servidor (service role).

create table if not exists equipo_turno_dia (
  company_id text not null,
  fecha date not null,
  salon text not null,
  staff text not null default '',
  mx_shop text,
  local_id bigint,
  turnos int not null default 0,
  min_turno numeric not null default 0,      -- solo turnos laborables (tipo 1)
  min_ausencia numeric not null default 0,   -- tipo 2
  min_reservados numeric not null default 0,
  estimado numeric not null default 0,       -- «Ingresos estimados según reservas» (con IVA)
  final numeric not null default 0,          -- «Importe final ingresado (tras descuentos)»
  efectivo numeric not null default 0,       -- «Importe efectivo ingresado (previo a descuentos)»
  adjunto_id bigint,
  updated_at timestamptz not null default now(),
  primary key (company_id, fecha, salon, staff)
);
create index if not exists equipo_turno_dia_local on equipo_turno_dia (company_id, local_id, fecha);

create table if not exists equipo_reserva_dia (
  company_id text not null,
  foto date not null,                         -- día de datos del correo (el correo sale a las 00:00 del día siguiente)
  fecha date not null,                        -- fecha reservada
  salon text not null,
  staff text not null default '',
  mx_shop text,
  local_id bigint,
  reservas int not null default 0,            -- sin canceladas
  lineas int not null default 0,
  minutos numeric not null default 0,
  online int not null default 0,
  canceladas int not null default 0,
  adjunto_id bigint,
  updated_at timestamptz not null default now(),
  primary key (company_id, foto, fecha, salon, staff)
);
create index if not exists equipo_reserva_dia_local on equipo_reserva_dia (company_id, local_id, fecha);

alter table equipo_turno_dia enable row level security;
alter table equipo_reserva_dia enable row level security;
drop policy if exists equipo_turno_dia_ver on equipo_turno_dia;
create policy equipo_turno_dia_ver on equipo_turno_dia for select using (
  company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select pyg_locales())));
drop policy if exists equipo_reserva_dia_ver on equipo_reserva_dia;
create policy equipo_reserva_dia_ver on equipo_reserva_dia for select using (
  company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select pyg_locales())));

-- «1.234,50» → 1234.50 ; vacío → 0
create or replace function mx_num(t text) returns numeric language sql immutable as $$
  select coalesce(nullif(replace(replace(trim(coalesce(t, '')), '.', ''), ',', '.'), '')::numeric, 0)
$$;

-- Carga un adjunto (turnos o reservas de los próximos 7 días) desde maxneo_filas. Idempotente: borra lo del mismo día/foto y vuelve a insertar.
create or replace function equipo_cargar_diario(p_adjunto bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a record; n int := 0; sin int := 0;
begin
  select * into a from maxneo_adjuntos where id = p_adjunto;
  if a is null then raise exception 'Adjunto % no existe', p_adjunto; end if;
  if a.tipo = 'turnos' then
    delete from equipo_turno_dia where company_id = a.company_id and fecha in
      (select distinct (f.fila->>'Fecha')::date from maxneo_filas f where f.adjunto_id = p_adjunto and f.fila->>'Fecha' is not null);
    insert into equipo_turno_dia (company_id, fecha, salon, staff, turnos, min_turno, min_ausencia, min_reservados, estimado, final, efectivo, adjunto_id)
    select a.company_id, (fila->>'Fecha')::date, fila->>'Salón', coalesce(fila->>'Staff', ''),
           count(*),
           sum(case when fila->>'Tipo de turno' = '2' then 0 else mx_num(fila->>'Minutos del turno') end),
           sum(case when fila->>'Tipo de turno' = '2' then mx_num(fila->>'Minutos del turno') else 0 end),
           sum(mx_num(fila->>'Minutos reservados')), sum(mx_num(fila->>'Ingresos estimados según reservas')),
           sum(mx_num(fila->>'Importe final ingresado (tras descuentos)')), sum(mx_num(fila->>'Importe efectivo ingresado (previo a descuentos)')),
           p_adjunto
    from maxneo_filas where adjunto_id = p_adjunto and fila->>'Fecha' is not null and fila->>'Salón' is not null
    group by 1, 2, 3, 4;
    get diagnostics n = row_count;
    update equipo_turno_dia t set mx_shop = s.mx_shop, local_id = s.local_id
      from (select distinct on (salon) salon, mx_shop, local_id from equipo_salon_mes where company_id = a.company_id order by salon, mes desc) s
      where t.company_id = a.company_id and t.adjunto_id = p_adjunto and t.salon = s.salon;
    select count(*) into sin from equipo_turno_dia where adjunto_id = p_adjunto and local_id is null;
  elsif a.tipo = 'reservas' and a.nombre ilike '%proximos%' then
    delete from equipo_reserva_dia where company_id = a.company_id and foto = a.fecha;
    insert into equipo_reserva_dia (company_id, foto, fecha, salon, staff, reservas, lineas, minutos, online, canceladas, adjunto_id)
    select a.company_id, a.fecha, (fila->>'Fecha reservada')::date, fila->>'Salón', coalesce(fila->>'Staff', ''),
           count(*) filter (where fila->>'Fecha de cancelación de la reserva' is null),
           coalesce(sum(mx_num(fila->>'Líneas de reserva')) filter (where fila->>'Fecha de cancelación de la reserva' is null), 0),
           coalesce(sum(greatest(0, extract(epoch from ((fila->>'Hora de fin')::time - (fila->>'Hora de inicio')::time)) / 60))
             filter (where fila->>'Fecha de cancelación de la reserva' is null and fila->>'Hora de fin' is not null and fila->>'Hora de inicio' is not null), 0),
           count(*) filter (where fila->>'Reserva online' = '1' and fila->>'Fecha de cancelación de la reserva' is null),
           count(*) filter (where fila->>'Fecha de cancelación de la reserva' is not null),
           p_adjunto
    from maxneo_filas where adjunto_id = p_adjunto and fila->>'Fecha reservada' is not null and fila->>'Salón' is not null
    group by 3, 4, 5;
    get diagnostics n = row_count;
    update equipo_reserva_dia t set mx_shop = s.mx_shop, local_id = s.local_id
      from (select distinct on (salon) salon, mx_shop, local_id from equipo_salon_mes where company_id = a.company_id order by salon, mes desc) s
      where t.company_id = a.company_id and t.adjunto_id = p_adjunto and t.salon = s.salon;
    select count(*) into sin from equipo_reserva_dia where adjunto_id = p_adjunto and local_id is null;
  else
    return jsonb_build_object('adjunto', p_adjunto, 'omitido', a.tipo);
  end if;
  return jsonb_build_object('adjunto', p_adjunto, 'tipo', a.tipo, 'filas', n, 'sin_local', sin);
end $$;

-- Procesa los adjuntos de turnos y reservas a 7 días que el lector dejó en estado 'filas'. Lo llama el lector al final de cada pasada.
create or replace function equipo_cargar_pendientes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare a record; r jsonb; out jsonb := '[]'::jsonb;
begin
  for a in select id from maxneo_adjuntos
           where estado = 'filas' and (tipo = 'turnos' or (tipo = 'reservas' and nombre ilike '%proximos%')) order by id loop
    begin
      r := equipo_cargar_diario(a.id);
      update maxneo_adjuntos set estado = 'procesado', procesado_at = now(), resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('equipo', r) where id = a.id;
    exception when others then
      r := jsonb_build_object('adjunto', a.id, 'error', sqlerrm);
      update maxneo_adjuntos set estado = 'error', error = sqlerrm where id = a.id;
    end;
    out := out || r;
  end loop;
  return out;
end $$;

revoke all on function equipo_cargar_diario(bigint) from public, anon, authenticated;
revoke all on function equipo_cargar_pendientes() from public, anon, authenticated;
