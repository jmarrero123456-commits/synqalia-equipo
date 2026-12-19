-- Dashboard de salones · pestañas Productos y Servicios (19/12/2026, pedido por Jaime).
-- Datos: equipo_desglose_mes con tipo 'producto' / 'servicio'.
--   prof_id = ''  → ranking completo del salón y mes (Maxneo › Productos › Ranking y Servicios › Ranking).
--   prof_id <> '' → lo que vendió cada estilista (detalle del estilista en Maxneo: sus 20 productos y 25 servicios más vendidos).
--   extra: producto {marca, familia, margen}; servicio {familia, tickets, pct_tickets, unidades_py, minutos}.
-- equipo_salon_mes.extra: lo del equipo del salón que no va por profesional (facturación no aprovechada, ausencias, ocupación por franja).
-- equipo_ranking(p) suma en el servidor (no baja miles de filas al navegador) y respeta la RLS de equipo_desglose_mes:
-- el administrador ve todo y cada área manager solo sus locales.
alter table public.equipo_salon_mes add column if not exists extra jsonb;
create index if not exists equipo_desglose_tipo_idx on public.equipo_desglose_mes(company_id, tipo, mes);

create or replace function public.equipo_ranking(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_co text := app_empresa_actual();
  v_tipo text := coalesce(p->>'tipo', 'producto');
  v_dim text := coalesce(p->>'dim', 'grupo');               -- grupo | item | salon | prof | mes
  v_g text := case when coalesce(p->>'tipo', 'producto') = 'producto' then 'marca' else 'familia' end;
  v_d0 date := (p->>'d0')::date; v_d1 date := (p->>'d1')::date;
  v_cmp text := coalesce(p->>'cmp', 'py');                  -- py (mismo periodo del año anterior) | rango | ''
  v_c0 date := nullif(p->>'c0', '')::date; v_c1 date := nullif(p->>'c1', '')::date;
  v_shops text[] := (select array_agg(x) from jsonb_array_elements_text(coalesce(p->'shops', 'null'::jsonb)) x);
  v_grupo text := nullif(p->>'grupo', ''); v_item text := nullif(p->>'item', ''); v_q text := nullif(lower(p->>'q'), '');
  v_prof boolean := coalesce(p->>'dim', 'grupo') = 'prof';
  v_lim int := least(coalesce((p->>'limite')::int, 200), 1000);
  -- Maxneo solo da el año anterior de cada producto o servicio que también se vendió este año: para marcas, familias,
  -- salones y meses el año anterior sale del total de su marca o familia (Productos › Marcas, Servicios › Familias).
  v_gt text := case when coalesce(p->>'tipo', 'producto') = 'producto' then 'marca_producto' else 'familia_servicio' end;
  v_pyg boolean := coalesce(p->>'cmp', 'py') = 'py' and nullif(p->>'item', '') is null and nullif(p->>'q', '') is null
                   and coalesce(p->>'dim', 'grupo') in ('grupo', 'salon', 'mes');
  r jsonb;
begin
  if v_tipo not in ('producto', 'servicio') then raise exception 'Tipo desconocido'; end if;
  if v_dim not in ('grupo', 'item', 'salon', 'prof', 'mes') then raise exception 'Dimensión desconocida'; end if;
  with base as (
    select d.*, case when v_dim = 'grupo' then coalesce(nullif(d.extra->>v_g, ''), 'Otras')
                     when v_dim = 'item' then d.etiqueta
                     when v_dim = 'salon' then d.mx_shop
                     when v_dim = 'prof' then d.prof_id
                     else to_char(d.mes, 'YYYY-MM') end as k
      from equipo_desglose_mes d
     where d.company_id = v_co and d.tipo = v_tipo
       and (case when v_prof then d.prof_id <> '' else d.prof_id = '' end)
       and (v_shops is null or d.mx_shop = any(v_shops))
       and (v_grupo is null or coalesce(nullif(d.extra->>v_g, ''), 'Otras') = v_grupo)
       and (v_item is null or d.etiqueta = v_item)
       and (v_q is null or lower(d.etiqueta || ' ' || coalesce(d.extra->>v_g, '')) like '%' || v_q || '%')
       and ((d.mes between v_d0 and v_d1) or (v_cmp = 'rango' and d.mes between v_c0 and v_c1))
  ), agg0 as (
    select k,
      sum(importe) filter (where mes between v_d0 and v_d1) v,
      sum(unidades) filter (where mes between v_d0 and v_d1) u,
      sum((extra->>'tickets')::numeric) filter (where mes between v_d0 and v_d1) t,
      sum((extra->>'margen')::numeric * importe) filter (where mes between v_d0 and v_d1) mgw,
      case when v_cmp = 'py' then sum(importe_py) filter (where mes between v_d0 and v_d1)
           when v_cmp = 'rango' then sum(importe) filter (where mes between v_c0 and v_c1) end vc,
      case when v_cmp = 'py' then sum((extra->>'unidades_py')::numeric) filter (where mes between v_d0 and v_d1)
           when v_cmp = 'rango' then sum(unidades) filter (where mes between v_c0 and v_c1) end uc,
      count(distinct mx_shop) filter (where mes between v_d0 and v_d1 and importe > 0) ns,
      max(etiqueta) e, max(extra->>v_g) g, max(mx_shop) s
    from base group by k
  ), pyg as (
    select case when v_dim = 'grupo' then g.etiqueta when v_dim = 'salon' then g.mx_shop else to_char(g.mes, 'YYYY-MM') end k, sum(g.importe_py) vc
      from equipo_desglose_mes g
     where v_pyg and g.company_id = v_co and g.tipo = v_gt and g.prof_id = '' and g.mes between v_d0 and v_d1
       and (v_shops is null or g.mx_shop = any(v_shops)) and (v_grupo is null or g.etiqueta = v_grupo)
     group by 1
  ), agg as (
    select a0.k, a0.v, a0.u, a0.t, a0.mgw, case when v_pyg then coalesce(y.vc, 0) else a0.vc end vc, a0.uc, a0.ns, a0.e, a0.g, a0.s
      from agg0 a0 left join pyg y on y.k = a0.k
  ), tot as (select sum(v) tv, sum(u) tu, case when v_pyg then (select sum(vc) from pyg) else sum(vc) end tvc from agg)
  select jsonb_build_object(
    'total', (select jsonb_build_object('v', tv, 'u', tu, 'vc', tvc) from tot),
    'n', (select count(*) from agg where coalesce(v, 0) <> 0),
    'filas', coalesce((select jsonb_agg(x order by (x->>'v')::numeric desc nulls last) from (
      select jsonb_build_object('k', a.k, 'v', a.v, 'u', a.u, 't', a.t, 'mg', case when a.v > 0 then round(a.mgw / a.v, 1) end,
        'vc', a.vc, 'uc', a.uc, 'ns', a.ns,
        'l', case when v_dim = 'item' then a.e
                  when v_dim = 'salon' then coalesce((select l.nombre from equipo_salon_mes m join locales l on l.id = m.local_id
                                                        where m.company_id = v_co and m.mx_shop = a.k limit 1),
                                                     (select m.salon from equipo_salon_mes m where m.company_id = v_co and m.mx_shop = a.k limit 1), a.k)
                  when v_dim = 'prof' then coalesce((select pm.nombre from equipo_prof_mes pm where pm.company_id = v_co and pm.prof_id = a.k order by pm.mes desc limit 1), a.k)
                  else a.k end,
        'sub', case when v_dim = 'item' then a.g
                    when v_dim = 'prof' then (select coalesce(l.nombre, m.salon) from equipo_salon_mes m left join locales l on l.id = m.local_id
                                               where m.company_id = v_co and m.mx_shop = a.s limit 1) end) x
      from agg a where coalesce(a.v, 0) <> 0 or coalesce(a.vc, 0) <> 0
      order by a.v desc nulls last limit case when v_dim = 'mes' then 100 else v_lim end) q), '[]'::jsonb)
  ) into r;
  return r;
end $$;
revoke all on function public.equipo_ranking(jsonb) from public;
grant execute on function public.equipo_ranking(jsonb) to authenticated;

-- La carga del archivo de Maxneo también guarda lo del equipo de cada salón (equipo_salon_mes.extra).
create or replace function public.equipo_cargar_neto(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar los datos de Maxneo'; end if;
  update equipo_salon_mes t set facturacion_neta = (f->>'facturacion_neta')::numeric, facturacion_neta_py = (f->>'facturacion_neta_py')::numeric,
         cluster = coalesce(nullif(f->>'cluster', ''), t.cluster),
         extra = case when jsonb_typeof(f->'extra') = 'object' then coalesce(t.extra, '{}'::jsonb) || (f->'extra') else t.extra end
    from jsonb_array_elements(coalesce(p->'salones', '[]'::jsonb)) f
   where t.company_id = v_co and t.mx_shop = f->>'mx_shop' and t.mes = (f->>'mes')::date;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.equipo_cargar_neto(jsonb) from public;
grant execute on function public.equipo_cargar_neto(jsonb) to authenticated;

-- Los servicios y productos (del estilista y del salón) también van en equipo_desglose_mes.
alter table public.equipo_desglose_mes drop constraint if exists equipo_desglose_mes_tipo_check;
alter table public.equipo_desglose_mes add constraint equipo_desglose_mes_tipo_check check (tipo in ('familia_servicio', 'marca_producto', 'servicio', 'producto'));
