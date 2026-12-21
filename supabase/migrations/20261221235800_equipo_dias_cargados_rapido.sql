-- Días con venta cargada: salta de un día al siguiente por el índice en lugar de leer las ~280.000 ventas (tardaba 3-5 s
-- y, con la base de datos ocupada, se cortaba y el Dashboard daba error).
create or replace function public.equipo_dias_cargados()
 returns jsonb language sql stable set search_path to 'public'
as $function$
  with recursive d(fecha) as (
    (select fecha from equipo_venta_dia where company_id = (select app_empresa_actual()) and prof_id = '' order by fecha limit 1)
    union all
    select (select v.fecha from equipo_venta_dia v where v.company_id = (select app_empresa_actual()) and v.prof_id = '' and v.fecha > d.fecha order by v.fecha limit 1)
    from d where d.fecha is not null
  )
  select coalesce(jsonb_agg(jsonb_build_object('anio', a, 'desde', d0, 'hasta', d1, 'dias', n) order by a), '[]'::jsonb)
  from (select extract(year from fecha)::int a, min(fecha) d0, max(fecha) d1, count(*) n from d where fecha is not null group by 1) t
$function$;
