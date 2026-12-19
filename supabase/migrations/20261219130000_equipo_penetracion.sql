-- % de clientes atendidos (tickets del salón) que se llevan una familia de servicio, este periodo y el de comparación.
-- Maxneo da por salón y mes los tickets de la familia y su % sobre los tickets del salón, también del año anterior.
create or replace function public.equipo_penetracion(p jsonb) returns jsonb
language sql stable security invoker set search_path = public as $$
  with par as (
    select (select app_empresa_actual()) co, nullif(p->>'grupo', '') g, (p->>'d0')::date d0, (p->>'d1')::date d1,
           coalesce(p->>'cmp', 'py') cmp, nullif(p->>'c0', '')::date c0, nullif(p->>'c1', '')::date c1,
           case when jsonb_typeof(p->'shops') = 'array' then (select array_agg(x) from jsonb_array_elements_text(p->'shops') x) end shops
  ), s as (
    select m.mx_shop, m.mes, m.tickets, m.tickets_py from equipo_salon_mes m, par
     where m.company_id = par.co and (par.shops is null or m.mx_shop = any(par.shops))
       and (m.mes between par.d0 and par.d1 or (par.cmp = 'rango' and m.mes between par.c0 and par.c1))
  ), f as (
    select d.mx_shop, d.mes, (d.extra->>'tickets')::numeric tk, (d.extra->>'pct_tickets_py')::numeric pp
      from equipo_desglose_mes d, par
     where d.company_id = par.co and d.tipo = 'familia_servicio' and d.prof_id = '' and d.etiqueta = par.g
       and (par.shops is null or d.mx_shop = any(par.shops))
       and (d.mes between par.d0 and par.d1 or (par.cmp = 'rango' and d.mes between par.c0 and par.c1))
  )
  select jsonb_build_object(
    'tk', (select sum(tk) from f, par where f.mes between par.d0 and par.d1),
    'tt', (select sum(tickets) from s, par where s.mes between par.d0 and par.d1),
    'tkc', case when (select cmp from par) = 'py' then (select sum(round(coalesce(f.pp, 0) / 100 * s.tickets_py)) from f join s using (mx_shop, mes), par where f.mes between par.d0 and par.d1)
                when (select cmp from par) = 'rango' then (select sum(tk) from f, par where f.mes between par.c0 and par.c1) end,
    'ttc', case when (select cmp from par) = 'py' then (select sum(tickets_py) from s, par where s.mes between par.d0 and par.d1)
                when (select cmp from par) = 'rango' then (select sum(tickets) from s, par where s.mes between par.c0 and par.c1) end)
$$;
