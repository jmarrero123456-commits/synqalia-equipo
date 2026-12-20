-- synqalia · día a día con datos reales (20/12/2026)
-- La tabla «Turnos de staff» de Maxneo llega con «Ingresos estimados», «Importe final» y «Minutos reservados» VACÍOS
-- (comprobado con el correo del 19/12: 399 turnos, 0 importes). Por eso, por salón, estilista y día:
--   final / efectivo  = suma de «Importe asignado a staff» / «Importe efectivo asignado a staff» de la venta del día (informe 188);
--   min_reservados    = minutos de las reservas no canceladas del día (tabla «Reserva»);
--   estimado          = minutos que ese día tenía reservados la agenda de la víspera (equipo_reserva_dia, foto = día − 1)
--                       × € por minuto reservado del salón en los 14 días anteriores (si no hay, el de la red).
-- Si Maxneo algún día rellena sus columnas, se usan las suyas.
create or replace function equipo_cargar_diario(p_adjunto bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a record; n int := 0; sin int := 0; v_venta bigint; v_res bigint; d date;
begin
  select * into a from maxneo_adjuntos where id = p_adjunto;
  if a is null then raise exception 'Adjunto % no existe', p_adjunto; end if;
  if a.tipo = 'turnos' then
    select max((fila->>'Fecha')::date) into d from maxneo_filas where adjunto_id = p_adjunto;
    d := coalesce(d, a.fecha);
    select max(id) into v_venta from maxneo_adjuntos where company_id = a.company_id and tipo = 'venta' and fecha = a.fecha and id in (select adjunto_id from maxneo_filas);
    select max(id) into v_res from maxneo_adjuntos where company_id = a.company_id and tipo = 'reservas' and nombre not ilike '%proximos%' and fecha = a.fecha and id in (select adjunto_id from maxneo_filas);
    delete from equipo_turno_dia where company_id = a.company_id and fecha = d;
    insert into equipo_turno_dia (company_id, fecha, salon, staff, turnos, min_turno, min_ausencia, min_reservados, estimado, final, efectivo, adjunto_id)
    select a.company_id, d, k.salon, k.staff, coalesce(t.turnos, 0), coalesce(t.mt, 0), coalesce(t.ma, 0),
           greatest(coalesce(t.mr, 0), coalesce(r.mr, 0)), coalesce(t.e, 0),
           case when coalesce(t.f, 0) > 0 then t.f else coalesce(v.f, 0) end,
           case when coalesce(t.ef, 0) > 0 then t.ef else coalesce(v.ef, 0) end, p_adjunto
    from (
      select fila->>'Salón' salon, coalesce(fila->>'Staff', '') staff from maxneo_filas where adjunto_id = p_adjunto and fila->>'Salón' is not null
      union select fila->>'Salón', coalesce(fila->>'Staff', '') from maxneo_filas where adjunto_id = v_venta and fila->>'Salón' is not null and left(fila->>'Fecha', 10)::date = d
      union select fila->>'Salón', coalesce(fila->>'Staff', '') from maxneo_filas where adjunto_id = v_res and fila->>'Salón' is not null and (fila->>'Fecha reservada')::date = d
    ) k
    left join (
      select fila->>'Salón' salon, coalesce(fila->>'Staff', '') staff, count(*) turnos,
             sum(case when fila->>'Tipo de turno' = '2' then 0 else mx_num(fila->>'Minutos del turno') end) mt,
             sum(case when fila->>'Tipo de turno' = '2' then mx_num(fila->>'Minutos del turno') else 0 end) ma,
             sum(mx_num(fila->>'Minutos reservados')) mr, sum(mx_num(fila->>'Ingresos estimados según reservas')) e,
             sum(mx_num(fila->>'Importe final ingresado (tras descuentos)')) f, sum(mx_num(fila->>'Importe efectivo ingresado (previo a descuentos)')) ef
      from maxneo_filas where adjunto_id = p_adjunto group by 1, 2
    ) t using (salon, staff)
    left join (
      select fila->>'Salón' salon, coalesce(fila->>'Staff', '') staff, sum(mx_num(fila->>'Importe asignado a staff')) f, sum(mx_num(fila->>'Importe efectivo asignado a staff')) ef
      from maxneo_filas where adjunto_id = v_venta and left(fila->>'Fecha', 10)::date = d group by 1, 2
    ) v using (salon, staff)
    left join (
      select fila->>'Salón' salon, coalesce(fila->>'Staff', '') staff,
             sum(greatest(0, extract(epoch from ((fila->>'Hora de fin')::time - (fila->>'Hora de inicio')::time)) / 60)) mr
      from maxneo_filas where adjunto_id = v_res and (fila->>'Fecha reservada')::date = d and fila->>'Fecha de cancelación de la reserva' is null
        and fila->>'Hora de fin' is not null and fila->>'Hora de inicio' is not null group by 1, 2
    ) r using (salon, staff)
    where k.salon is not null;
    get diagnostics n = row_count;
    update equipo_turno_dia t set mx_shop = s.mx_shop, local_id = s.local_id
      from (select distinct on (salon) salon, mx_shop, local_id from equipo_salon_mes where company_id = a.company_id order by salon, mes desc) s
      where t.company_id = a.company_id and t.fecha = d and t.salon = s.salon;
    -- Estimado propio donde Maxneo no lo da: agenda de la víspera × € por minuto reservado de los 14 días anteriores.
    update equipo_turno_dia t set estimado = round(p.minutos * coalesce(h.em, red.em), 2)
      from equipo_reserva_dia p
      left join lateral (select sum(final) / nullif(sum(min_reservados), 0) em from equipo_turno_dia x
                         where x.company_id = p.company_id and x.salon = p.salon and x.fecha between d - 14 and d - 1 having sum(min_reservados) > 600) h on true
      cross join lateral (select sum(final) / nullif(sum(min_reservados), 0) em from equipo_turno_dia x
                          where x.company_id = a.company_id and x.fecha between d - 14 and d - 1) red
      where t.company_id = a.company_id and t.fecha = d and t.estimado = 0
        and p.company_id = t.company_id and p.foto = d - 1 and p.fecha = d and p.salon = t.salon and p.staff = t.staff;
    select count(*) into sin from equipo_turno_dia where company_id = a.company_id and fecha = d and local_id is null;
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

-- Reservas antes que turnos: el estimado de los turnos usa la agenda de la víspera.
create or replace function equipo_cargar_pendientes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare a record; r jsonb; out jsonb := '[]'::jsonb;
begin
  for a in select id from maxneo_adjuntos
           where estado = 'filas' and (tipo = 'turnos' or (tipo = 'reservas' and nombre ilike '%proximos%'))
           order by fecha, (tipo = 'turnos'), id loop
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
