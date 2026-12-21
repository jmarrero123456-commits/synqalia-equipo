-- synqalia · Dashboard de salones más rápido (21/12/2026, Jaime: «lo veo bastante lento»)
-- 1) app_empresa_actual() se evaluaba fila a fila dentro de equipo_periodo y equipo_dias_cargados: ahora una vez (select …).
-- 2) Índice parcial para los días cargados (solo filas de salón).
create index if not exists equipo_venta_dia_salon_fecha on equipo_venta_dia (company_id, fecha) where prof_id = '';

create or replace function public.equipo_dias_cargados()
 returns jsonb language sql stable set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('anio', a, 'desde', d0, 'hasta', d1, 'dias', n) order by a), '[]'::jsonb)
  from (select extract(year from fecha)::int a, min(fecha) d0, max(fecha) d1, count(distinct fecha) n
        from equipo_venta_dia where company_id = (select app_empresa_actual()) and prof_id = '' group by 1) t
$function$;

create or replace function public.equipo_periodo(p jsonb)
 returns jsonb language sql stable set search_path to 'public'
as $function$
  with r as (
    select v.mx_shop, v.prof_id,
      case when v.fecha between (p->>'desde')::date and (p->>'hasta')::date then 'a' else 'b' end per,
      max(v.nombre) nombre, sum(v.servicios) s, sum(v.productos) pr, sum(v.otros) o, sum(v.tickets) tk, sum(v.tickets_producto) tp,
      sum(v.tickets_mujer) tw, sum(v.tickets_hombre) th, sum(v.importe_mujer) iw, sum(v.importe_hombre) ih,
      sum(v.unidades_producto) up, count(distinct v.fecha) dias
    from equipo_venta_dia v
    where v.company_id = (select app_empresa_actual())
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
$function$;
