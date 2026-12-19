-- Tickets del periodo para los KPI del Dashboard de salones:
-- tt/ttc = tickets de los salones (este periodo / comparación);
-- pk/pkc = tickets de los profesionales y pp/ppc = de ellos, con producto (para el % de tickets con producto).
create or replace function public.equipo_tickets(p jsonb)
returns jsonb language sql stable set search_path to 'public' as $$
  with par as (
    select (select app_empresa_actual()) co, (p->>'d0')::date d0, (p->>'d1')::date d1,
           coalesce(p->>'cmp', 'py') cmp, nullif(p->>'c0', '')::date c0, nullif(p->>'c1', '')::date c1,
           case when jsonb_typeof(p->'shops') = 'array' then (select array_agg(x) from jsonb_array_elements_text(p->'shops') x) end shops
  ), s as (
    select m.mes, m.tickets, m.tickets_py from equipo_salon_mes m, par
     where m.company_id = par.co and (par.shops is null or m.mx_shop = any(par.shops))
       and (m.mes between par.d0 and par.d1 or (par.cmp = 'rango' and m.mes between par.c0 and par.c1))
  ), f as (
    select m.mes, m.tickets, m.tickets_py, m.tickets_producto, m.tickets_producto_py from equipo_prof_mes m, par
     where m.company_id = par.co and (par.shops is null or m.mx_shop = any(par.shops))
       and (m.mes between par.d0 and par.d1 or (par.cmp = 'rango' and m.mes between par.c0 and par.c1))
  )
  select jsonb_build_object(
    'tt', (select sum(tickets) from s, par where s.mes between par.d0 and par.d1),
    'ttc', case when (select cmp from par) = 'py' then (select sum(tickets_py) from s, par where s.mes between par.d0 and par.d1)
                when (select cmp from par) = 'rango' then (select sum(tickets) from s, par where s.mes between par.c0 and par.c1) end,
    'pk', (select sum(tickets) from f, par where f.mes between par.d0 and par.d1),
    'pp', (select sum(tickets_producto) from f, par where f.mes between par.d0 and par.d1),
    'pkc', case when (select cmp from par) = 'py' then (select sum(tickets_py) from f, par where f.mes between par.d0 and par.d1)
                when (select cmp from par) = 'rango' then (select sum(tickets) from f, par where f.mes between par.c0 and par.c1) end,
    'ppc', case when (select cmp from par) = 'py' then (select sum(tickets_producto_py) from f, par where f.mes between par.d0 and par.d1)
                when (select cmp from par) = 'rango' then (select sum(tickets_producto) from f, par where f.mes between par.c0 and par.c1) end)
$$;
grant execute on function public.equipo_tickets(jsonb) to authenticated;
