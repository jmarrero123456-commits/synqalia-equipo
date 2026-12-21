-- synqalia · venta diaria por salón y profesional desde el correo de Maxneo (21/12/2026)
-- Llena equipo_venta_dia (tabla del hilo de dashboards, migración 20261221100000) con el correo de las 00:00 (informe 188):
--   venta («Contribución de staff en línea de pedido»): servicios / productos / otros e unidades de producto por profesional;
--   compras (tickets): tickets, tickets con producto, mujer/hombre e importe por género, por profesional y total del salón
--   (fila prof_id = '', tickets sin repetir).
-- prof_id = id de staff de Maxneo, casado por salón y nombre con equipo_prof_mes («Beatriz A.» ↔ «BEATRIZ ALMEIDA LOPEZ»);
-- si no casa, 'n:' + nombre completo. Importes con IVA, como el resto del Dashboard. SQL estándar.

-- Nombre sin acentos y en minúsculas
create or replace function mx_norm(t text) returns text language sql immutable as $$
  select lower(trim(regexp_replace(translate(coalesce(t, ''), 'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑÇáàäâéèëêíìïîóòöôúùüûñç', 'AAAAEEEEIIIIOOOOUUUUNCaaaaeeeeiiiioooouuuunc'), '\s+', ' ', 'g')))
$$;

-- id de staff de Maxneo para un nombre completo en un salón (equipo_prof_mes guarda «Nombre I.»)
create or replace function equipo_prof_de(p_company text, p_shop text, p_nombre text) returns text
language sql stable as $$
  select p.prof_id from (
    select distinct on (prof_id) prof_id, mx_norm(nombre) n, mes from equipo_prof_mes
    where company_id = p_company and mx_shop = p_shop and nombre is not null order by prof_id, mes desc) p
  where mx_norm(p_nombre) like regexp_replace(p.n, '\.$', '') || '%'
     or mx_norm(p_nombre) = p.n
  order by length(p.n) desc, p.mes desc limit 1
$$;

create or replace function equipo_venta_dia_correo(p_fecha date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare co text; v_venta bigint; v_comp bigint; n int := 0;
begin
  select company_id, max(id) filter (where tipo = 'venta'), max(id) filter (where tipo = 'compras') into co, v_venta, v_comp
    from maxneo_adjuntos where fecha = p_fecha and tipo in ('venta', 'compras') and id in (select adjunto_id from maxneo_filas) group by company_id limit 1;
  if v_venta is null then return jsonb_build_object('fecha', p_fecha, 'omitido', 'sin venta'); end if;
  drop table if exists _vd;
  create temp table _vd on commit drop as
  with sal as (select distinct on (salon) salon, mx_shop from equipo_salon_mes where company_id = co order by salon, mes desc),
  v as (
    select f.fila->>'Salón' salon, coalesce(f.fila->>'Nombre del staff', f.fila->>'Staff', '') nombre, left(f.fila->>'Fecha', 10)::date fecha,
      sum(mx_num(f.fila->>'Importe asignado a staff')) filter (where f.fila->>'Tipo de línea' = 'Servicio') s,
      sum(mx_num(f.fila->>'Importe asignado a staff')) filter (where f.fila->>'Tipo de línea' = 'Producto') p,
      sum(mx_num(f.fila->>'Importe asignado a staff')) filter (where coalesce(f.fila->>'Tipo de línea', '') not in ('Servicio', 'Producto')) o,
      sum(mx_num(f.fila->>'Unidades') * mx_num(coalesce(f.fila->>'Porcentaje de contribución', '100')) / 100) filter (where f.fila->>'Tipo de línea' = 'Producto') u
    from maxneo_filas f where f.adjunto_id = v_venta group by 1, 2, 3),
  c as (
    select f.fila->>'Salón' salon, coalesce(f.fila->>'Nombre del staff', f.fila->>'Staff', '') nombre, left(f.fila->>'Fecha y hora del ticket', 10)::date fecha,
      count(*) t, count(*) filter (where f.fila->>'Nombres de producto' is not null) tp,
      count(*) filter (where f.fila->>'Género del cliente' = 'F') tm, count(*) filter (where f.fila->>'Género del cliente' = 'M') th,
      sum(mx_num(f.fila->>'Importe tras devoluciones')) filter (where f.fila->>'Género del cliente' = 'F') im,
      sum(mx_num(f.fila->>'Importe tras devoluciones')) filter (where f.fila->>'Género del cliente' = 'M') ih
    from maxneo_filas f where f.adjunto_id = v_comp group by 1, 2, 3)
  select coalesce(v.fecha, c.fecha) fecha, sal.mx_shop, coalesce(v.salon, c.salon) salon, coalesce(v.nombre, c.nombre) nombre,
    coalesce(v.s, 0) s, coalesce(v.p, 0) p, coalesce(v.o, 0) o, coalesce(v.u, 0) u,
    coalesce(c.t, 0) t, coalesce(c.tp, 0) tp, coalesce(c.tm, 0) tm, coalesce(c.th, 0) th, coalesce(c.im, 0) im, coalesce(c.ih, 0) ih
  from v full join c on c.salon = v.salon and c.nombre = v.nombre and c.fecha = v.fecha
  join sal on sal.salon = coalesce(v.salon, c.salon);
  insert into equipo_venta_dia as x (company_id, fecha, mx_shop, local_id, prof_id, nombre, servicios, productos, otros, tickets,
    tickets_producto, tickets_mujer, tickets_hombre, importe_mujer, importe_hombre, unidades_producto, fuente, updated_at)
  select co, d.fecha, d.mx_shop, (select lc.local_id from local_codigos lc where lc.company_id = co and lc.sistema = 'maxneo' and lc.codigo = d.mx_shop limit 1),
    coalesce(equipo_prof_de(co, d.mx_shop, d.nombre), 'n:' || mx_norm(d.nombre)), min(d.nombre),
    sum(d.s), sum(d.p), sum(d.o), sum(d.t), sum(d.tp), sum(d.tm), sum(d.th), sum(d.im), sum(d.ih), sum(d.u), 'correo_188', now()
  from _vd d where d.nombre <> '' group by 1, 2, 3, 4, 5
  union all
  select co, d.fecha, d.mx_shop, (select lc.local_id from local_codigos lc where lc.company_id = co and lc.sistema = 'maxneo' and lc.codigo = d.mx_shop limit 1),
    '', min(d.salon), sum(d.s), sum(d.p), sum(d.o), sum(d.t), sum(d.tp), sum(d.tm), sum(d.th), sum(d.im), sum(d.ih), sum(d.u), 'correo_188', now()
  from _vd d group by 1, 2, 3, 4
  on conflict (company_id, fecha, mx_shop, prof_id) do update set
    local_id = excluded.local_id, nombre = excluded.nombre, servicios = excluded.servicios, productos = excluded.productos,
    otros = excluded.otros, tickets = excluded.tickets, tickets_producto = excluded.tickets_producto,
    tickets_mujer = excluded.tickets_mujer, tickets_hombre = excluded.tickets_hombre, importe_mujer = excluded.importe_mujer,
    importe_hombre = excluded.importe_hombre, unidades_producto = excluded.unidades_producto, fuente = excluded.fuente, updated_at = now();
  get diagnostics n = row_count;
  return jsonb_build_object('fecha', p_fecha, 'filas', n, 'venta', v_venta, 'compras', v_comp);
end $$;
revoke all on function equipo_venta_dia_correo(date) from public, anon, authenticated;

-- El cargador diario también pasa la venta (y sus compras) a equipo_venta_dia.
create or replace function equipo_cargar_pendientes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare a record; r jsonb; out jsonb := '[]'::jsonb;
begin
  for a in select id, tipo, fecha from maxneo_adjuntos
           where estado = 'filas' and (tipo in ('turnos', 'venta') or (tipo = 'reservas' and nombre ilike '%proximos%'))
           order by fecha, case tipo when 'reservas' then 0 when 'turnos' then 1 else 2 end, id loop
    begin
      if a.tipo = 'venta' then
        r := equipo_venta_dia_correo(a.fecha);
        update maxneo_adjuntos set estado = 'procesado', procesado_at = now(), resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('equipo', r)
          where id = a.id or (fecha = a.fecha and tipo = 'compras' and estado = 'filas');
      else
        r := equipo_cargar_diario(a.id);
        update maxneo_adjuntos set estado = 'procesado', procesado_at = now(), resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('equipo', r) where id = a.id;
      end if;
    exception when others then
      r := jsonb_build_object('adjunto', a.id, 'error', sqlerrm);
      update maxneo_adjuntos set estado = 'error', error = sqlerrm where id = a.id;
    end;
    out := out || r;
  end loop;
  return out;
end $$;
revoke all on function equipo_cargar_pendientes() from public, anon, authenticated;
