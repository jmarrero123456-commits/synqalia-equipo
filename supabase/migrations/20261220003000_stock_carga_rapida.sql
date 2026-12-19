-- Carga del stock más rápida (20/12/2026).
-- El correo de Maxneo del 20/12 trajo por fin el stock (≈30.700 filas), pero el último trozo se cortaba por el
-- statement_timeout de 8 s de la API: al cerrar la carga se casaban de nuevo TODAS las filas de stock_actual,
-- stock_dia y stock_movs con su local. Ahora cada fila entra ya con su local_id (mismo criterio que
-- stock_casar_empresa: código 'maxneo_almacen' y, si no, nombre del local propio) y el cierre no recasa nada.
-- stock_casar_empresa sigue existiendo para cuando cambien los códigos.

create or replace function public.stock_local_de(v_co text)
returns table(almacen text, local_id bigint)
language sql stable security definer set search_path = public as $$
  with a as (
    select distinct on (upper(codigo)) upper(codigo) almacen, local_id, 1 pri from local_codigos
     where company_id = v_co and sistema = 'maxneo_almacen' order by upper(codigo), verificado desc, local_id),
  b as (
    select distinct on (upper(trim(l.nombre))) upper(trim(l.nombre)) almacen, l.id local_id, 2 pri from locales l
     where l.company_id = v_co and coalesce(l.propio, true)
     order by upper(trim(l.nombre)), (l.estado = 'cerrado'), l.id)
  select distinct on (almacen) almacen, local_id from (select * from a union all select * from b) x order by almacen, pri
$$;
revoke all on function public.stock_local_de(text) from public, anon, authenticated;

create or replace function public.stock_cargar_empresa(v_co text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id bigint := nullif(p->>'carga', '')::bigint; v_fecha date; v_dn boolean; n_i int := 0; n_m int := 0; v_sin int; v_items int;
begin
  if v_id is null then
    insert into stock_cargas(company_id, fuente, archivo, fecha)
    values (v_co, coalesce(p->>'fuente', 'maxneo_excel'), p->>'archivo', coalesce(nullif(p->>'fecha', '')::date, current_date - 1))
    returning id into v_id;
    insert into audit_log(company_id, accion, detalle)
    values (v_co, 'stock.carga', jsonb_build_object('carga', v_id, 'archivo', p->>'archivo', 'fuente', p->>'fuente', 'por', me_email()));
  elsif not exists (select 1 from stock_cargas where id = v_id and company_id = v_co) then
    raise exception 'Carga desconocida';
  end if;
  select fecha, fuente like 'dunasoft%' into v_fecha, v_dn from stock_cargas where id = v_id;

  create temp table if not exists _stk_map (almacen text primary key, local_id bigint) on commit drop;
  truncate _stk_map;
  insert into _stk_map select * from stock_local_de(v_co);

  insert into stock_actual(company_id, almacen, producto, cantidad, pmp, valor, coste, minimo, maximo, ult_mov, ult_venta, fecha, carga_id, local_id)
  select v_co, f->>'almacen', f->>'producto', coalesce((f->>'cantidad')::numeric, 0), (f->>'pmp')::numeric, (f->>'valor')::numeric,
         (f->>'coste')::numeric, (f->>'minimo')::numeric, (f->>'maximo')::numeric,
         nullif(f->>'ult_mov', '')::date, nullif(f->>'ult_venta', '')::date, v_fecha, v_id, m.local_id
    from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) f
    left join _stk_map m on m.almacen = upper(f->>'almacen')
   where coalesce(f->>'almacen', '') <> '' and coalesce(f->>'producto', '') <> ''
  on conflict (company_id, almacen, producto) do update set cantidad = excluded.cantidad, pmp = excluded.pmp, valor = excluded.valor,
      coste = excluded.coste, minimo = excluded.minimo, maximo = excluded.maximo, ult_mov = excluded.ult_mov,
      ult_venta = excluded.ult_venta, fecha = excluded.fecha, carga_id = excluded.carga_id, local_id = excluded.local_id;
  get diagnostics n_i = row_count;

  insert into stock_movs(company_id, mx_id, fecha, almacen, producto, tipo, grupo, documento, usuario, cantidad, stock_antes, stock_despues,
      coste_unit, coste_total, carga_id, local_id)
  select v_co, f->>'mx_id', (f->>'fecha')::timestamptz, f->>'almacen', f->>'producto', coalesce(f->>'tipo', ''), stock_grupo(coalesce(f->>'tipo', '')),
         f->>'documento', f->>'usuario', (f->>'cantidad')::numeric, (f->>'stock_antes')::numeric, (f->>'stock_despues')::numeric,
         (f->>'coste_unit')::numeric, (f->>'coste_total')::numeric, v_id, m.local_id
    from jsonb_array_elements(coalesce(p->'movs', '[]'::jsonb)) f
    left join _stk_map m on m.almacen = upper(f->>'almacen')
   where coalesce(f->>'mx_id', '') <> '' and coalesce(f->>'almacen', '') <> '' and f->>'fecha' is not null
  on conflict (company_id, mx_id) do update set fecha = excluded.fecha, almacen = excluded.almacen, producto = excluded.producto,
      tipo = excluded.tipo, grupo = excluded.grupo, documento = excluded.documento, usuario = excluded.usuario, cantidad = excluded.cantidad,
      stock_antes = excluded.stock_antes, stock_despues = excluded.stock_despues, coste_unit = excluded.coste_unit,
      coste_total = excluded.coste_total, carga_id = excluded.carga_id, local_id = excluded.local_id;
  get diagnostics n_m = row_count;

  update stock_cargas set n_items = coalesce(n_items, 0) + n_i, n_movs = coalesce(n_movs, 0) + n_m where id = v_id;

  if coalesce((p->>'final')::boolean, false) then
    select n_items into v_items from stock_cargas where id = v_id;
    if coalesce(v_items, 0) > 0 then
      -- Cada sistema sustituye solo sus almacenes: Dunasoft («DN …») no borra los de Maxneo ni al revés.
      delete from stock_actual where company_id = v_co and carga_id is distinct from v_id and (almacen like 'DN %') = v_dn;
      insert into stock_dia(company_id, fecha, almacen, referencias, unidades, valor, carga_id, local_id)
      select v_co, v_fecha, almacen, count(*), sum(cantidad), sum(valor), v_id, max(local_id)
        from stock_actual where company_id = v_co and (almacen like 'DN %') = v_dn group by almacen
      on conflict (company_id, fecha, almacen) do update set referencias = excluded.referencias, unidades = excluded.unidades,
          valor = excluded.valor, carga_id = excluded.carga_id, local_id = excluded.local_id;
    end if;
    select count(distinct almacen) into v_sin from stock_actual where company_id = v_co and local_id is null;
    update stock_cargas set sin_local = v_sin, completa = true where id = v_id;
  end if;
  return jsonb_build_object('carga', v_id, 'items', n_i, 'movs', n_m, 'sin_local', v_sin);
end $$;
