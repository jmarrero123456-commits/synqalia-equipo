-- synqalia · Dashboard de salones: los datos del año en una sola consulta por tabla (21/12/2026)
-- La app pedía equipo_desglose_mes y equipo_prof_mes en ~28 páginas de 1.000 filas y cada página volvía a leer y ordenar
-- todas las filas del año: saturaba la base de datos al arrancar. Cada fila va como lista, en el orden de columnas de equipo.js.
-- Se ejecuta con los permisos de quien llama: las reglas RLS de las tablas siguen decidiendo qué salones ve cada uno.
create or replace function public.equipo_anio(p_anio int, p_que text)
 returns jsonb language sql stable set search_path to 'public'
as $function$
  select case p_que
    when 'desglose' then (
      select coalesce(jsonb_agg(jsonb_build_array(mx_shop, mes, tipo, etiqueta, importe, importe_py, unidades,
        case when tipo = 'familia_servicio' then extra->'tickets' end, case when tipo = 'familia_servicio' then extra->'eje' end)), '[]'::jsonb)
      from equipo_desglose_mes
      where company_id = (select app_empresa_actual()) and prof_id = '' and tipo in ('familia_servicio', 'marca_producto')
        and mes between make_date(p_anio, 1, 1) and make_date(p_anio, 12, 31))
    when 'prof' then (
      select coalesce(jsonb_agg(jsonb_build_array(mx_shop, local_id, mes, prof_id, nombre, categoria, servicios, productos, total_py, servicios_py,
        productos_py, ocupacion, ocupacion_py, horas, horas_ocupadas, horas_py, tickets, tickets_py, tickets_producto, tickets_producto_py,
        unidades_producto, tickets_mujer, tickets_hombre, horas_ocupadas_py, extra->'tm_m', extra->'tm_h', extra->'tk_x')), '[]'::jsonb)
      from equipo_prof_mes
      where company_id = (select app_empresa_actual()) and mes between make_date(p_anio, 1, 1) and make_date(p_anio, 12, 31))
  end
$function$;
revoke all on function public.equipo_anio(int, text) from public, anon;
grant execute on function public.equipo_anio(int, text) to authenticated, service_role;
