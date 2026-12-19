-- Dunasoft (19/12/2026): salones de Canarias que no están en Maxneo (Nuevo Look, Llongueras, JLD Las Rotondas).
-- Fuente: el robot del servidor de la UE (servidor/robots/src/dunasoft.js) lee cada noche la intranet de Dunasoft y sube un
-- JSON (ingesta tipo dunasoft_dia). La función «ingesta» llama a dunasoft_cargar_servicio() con ese JSON.
-- Se guarda en las mismas tablas que Maxneo (Equipo de salones y Stock de salones), con códigos propios:
--   ventas: mx_shop = 'dn-<centro>', prof_id = 'dn-<centro>-<código empleado>';  stock: almacén = 'DN <centro> · <nombre>'.
-- Centro de Dunasoft ↔ local por local_codigos (sistema 'dunasoft'). PostgreSQL estándar.

-- Stock: cada sistema sustituye solo sus propios almacenes (antes, una carga completa de Maxneo borraba todo lo demás).
create or replace function public.stock_cargar_empresa(v_co text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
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

  insert into stock_actual(company_id, almacen, producto, cantidad, pmp, valor, coste, minimo, maximo, ult_mov, ult_venta, fecha, carga_id)
  select v_co, f->>'almacen', f->>'producto', coalesce((f->>'cantidad')::numeric, 0), (f->>'pmp')::numeric, (f->>'valor')::numeric,
         (f->>'coste')::numeric, (f->>'minimo')::numeric, (f->>'maximo')::numeric,
         nullif(f->>'ult_mov', '')::date, nullif(f->>'ult_venta', '')::date, v_fecha, v_id
    from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) f
   where coalesce(f->>'almacen', '') <> '' and coalesce(f->>'producto', '') <> ''
  on conflict (company_id, almacen, producto) do update set cantidad = excluded.cantidad, pmp = excluded.pmp, valor = excluded.valor,
      coste = excluded.coste, minimo = excluded.minimo, maximo = excluded.maximo, ult_mov = excluded.ult_mov,
      ult_venta = excluded.ult_venta, fecha = excluded.fecha, carga_id = excluded.carga_id;
  get diagnostics n_i = row_count;

  insert into stock_movs(company_id, mx_id, fecha, almacen, producto, tipo, grupo, documento, usuario, cantidad, stock_antes, stock_despues,
      coste_unit, coste_total, carga_id)
  select v_co, f->>'mx_id', (f->>'fecha')::timestamptz, f->>'almacen', f->>'producto', coalesce(f->>'tipo', ''), stock_grupo(coalesce(f->>'tipo', '')),
         f->>'documento', f->>'usuario', (f->>'cantidad')::numeric, (f->>'stock_antes')::numeric, (f->>'stock_despues')::numeric,
         (f->>'coste_unit')::numeric, (f->>'coste_total')::numeric, v_id
    from jsonb_array_elements(coalesce(p->'movs', '[]'::jsonb)) f
   where coalesce(f->>'mx_id', '') <> '' and coalesce(f->>'almacen', '') <> '' and f->>'fecha' is not null
  on conflict (company_id, mx_id) do update set fecha = excluded.fecha, almacen = excluded.almacen, producto = excluded.producto,
      tipo = excluded.tipo, grupo = excluded.grupo, documento = excluded.documento, usuario = excluded.usuario, cantidad = excluded.cantidad,
      stock_antes = excluded.stock_antes, stock_despues = excluded.stock_despues, coste_unit = excluded.coste_unit,
      coste_total = excluded.coste_total, carga_id = excluded.carga_id;
  get diagnostics n_m = row_count;

  update stock_cargas set n_items = coalesce(n_items, 0) + n_i, n_movs = coalesce(n_movs, 0) + n_m where id = v_id;

  if coalesce((p->>'final')::boolean, false) then
    select n_items into v_items from stock_cargas where id = v_id;
    if coalesce(v_items, 0) > 0 then
      -- Cada sistema sustituye solo sus almacenes: Dunasoft («DN …») no borra los de Maxneo ni al revés.
      delete from stock_actual where company_id = v_co and carga_id is distinct from v_id and (almacen like 'DN %') = v_dn;
      insert into stock_dia(company_id, fecha, almacen, referencias, unidades, valor, carga_id)
      select v_co, v_fecha, almacen, count(*), sum(cantidad), sum(valor), v_id
        from stock_actual where company_id = v_co and (almacen like 'DN %') = v_dn group by almacen
      on conflict (company_id, fecha, almacen) do update set referencias = excluded.referencias, unidades = excluded.unidades,
          valor = excluded.valor, carga_id = excluded.carga_id;
    end if;
    v_sin := stock_casar_empresa(v_co);
    update stock_cargas set sin_local = v_sin, completa = true where id = v_id;
  end if;
  return jsonb_build_object('carga', v_id, 'items', n_i, 'movs', n_m, 'sin_local', v_sin);
end $$;


-- Tipo de movimiento a partir del motivo de salida de Dunasoft (viene cortado a 10 letras).
create or replace function public.dunasoft_tipo(t text) returns text language sql immutable as $$
  select case
    when t ilike 'venta' then 'Venta'
    when t ilike 'ventas con%' then 'Consumo interno (ventas con consumo)'
    when t ilike 'cubo basur%' or coalesce(trim(t), '') = '' then 'Consumo interno'
    when t ilike 'productos%' then 'Consumo interno (productos)'
    when t ilike 'robo%' then 'Robo'
    when t ilike 'rotura%' then 'Rotura'
    when t ilike 'caducado%' then 'Caducado'
    when t ilike 'stock muer%' then 'Stock muerto'
    when t ilike 'entrada aj%' then 'Ajuste inventario (entrada)'
    when t ilike 'salida aju%' then 'Ajuste inventario (salida)'
    when t ilike 'devoluci%' then 'Devolución'
    else initcap(lower(t)) end $$;

create or replace function public.dunasoft_cargar_empresa(v_co text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_carga bigint; v_stock jsonb; m jsonb; n_s int := 0; n_p int := 0; n_d int := 0; x int;
  v_cat text := '[\s.\-]+((PELUQUER[AO]|ESTETICISTA|ESTILISTA|BARBER[OA]?|AYUDANTE|RECEPCI\w*|GERENTE|ENCARGAD[AO])(\s+\w+)?)\s*$';
begin
  create temp table if not exists _dn_map (centro text primary key, local_id bigint) on commit drop;
  truncate _dn_map;
  insert into _dn_map select distinct on (codigo) codigo, local_id from local_codigos
   where company_id = v_co and sistema = 'dunasoft' order by codigo, verificado desc, local_id;

  insert into equipo_cargas(company_id, fuente, archivo, desde, hasta, cargado_por)
  values (v_co, 'dunasoft_robot', coalesce(p->>'archivo', 'dunasoft_dia_' || (p->>'fecha')),
          (select min((r->>'desde')::date) from jsonb_array_elements(coalesce(p->'meses', '[]')) r), (p->>'fecha')::date, 'robot')
  returning id into v_carga;

  for m in select * from jsonb_array_elements(coalesce(p->'meses', '[]')) loop
    insert into equipo_salon_mes(company_id, mx_shop, local_id, salon, marca, mes, facturacion, facturacion_py, facturacion_neta,
           facturacion_neta_py, extra, carga_id, updated_at)
    select v_co, 'dn-' || (s->>'centro'), d.local_id, s->>'nombre', l.marca, (m->>'mes')::date, (s->>'facturacion')::numeric,
           (s->>'facturacion_py')::numeric, (s->>'neta')::numeric, (s->>'neta_py')::numeric,
           jsonb_build_object('fuente', 'dunasoft', 'servicios', (s->>'servicios')::numeric, 'hasta', m->>'hasta'), v_carga, now()
      from jsonb_array_elements(coalesce(m->'salones', '[]')) s
      left join _dn_map d on d.centro = s->>'centro' left join locales l on l.id = d.local_id
    on conflict (company_id, mx_shop, mes) do update set local_id = excluded.local_id, salon = excluded.salon,
        marca = coalesce(excluded.marca, equipo_salon_mes.marca), facturacion = excluded.facturacion, facturacion_py = excluded.facturacion_py,
        facturacion_neta = excluded.facturacion_neta, facturacion_neta_py = excluded.facturacion_neta_py,
        extra = excluded.extra, carga_id = excluded.carga_id, updated_at = now();
    get diagnostics x = row_count; n_s := n_s + x;

    -- Estilistas y familias del mes: se sustituyen enteros para los salones que vienen en el archivo.
    delete from equipo_prof_mes t using jsonb_array_elements(coalesce(m->'salones', '[]')) s
     where t.company_id = v_co and t.mx_shop = 'dn-' || (s->>'centro') and t.mes = (m->>'mes')::date;
    insert into equipo_prof_mes(company_id, mx_shop, local_id, mes, prof_id, nombre, categoria, servicios, productos, extra, carga_id)
    select v_co, 'dn-' || (f->>'centro'), d.local_id, (m->>'mes')::date, 'dn-' || (f->>'centro') || '-' || (f->>'codigo'),
           initcap(lower(btrim(regexp_replace(f->>'nombre', v_cat, '', 'i'), ' .-'))),
           initcap(lower((regexp_match(f->>'nombre', v_cat, 'i'))[1])),
           round((f->>'servicios')::numeric, 2), round((f->>'productos')::numeric, 2),
           jsonb_build_object('fuente', 'dunasoft', 'servicios_n', (f->>'n')::numeric), v_carga
      from jsonb_array_elements(coalesce(m->'profesionales', '[]')) f left join _dn_map d on d.centro = f->>'centro'
    on conflict (company_id, mx_shop, mes, prof_id) do nothing;
    get diagnostics x = row_count; n_p := n_p + x;

    delete from equipo_desglose_mes t using jsonb_array_elements(coalesce(m->'salones', '[]')) s
     where t.company_id = v_co and t.mx_shop = 'dn-' || (s->>'centro') and t.mes = (m->>'mes')::date;
    insert into equipo_desglose_mes(company_id, mx_shop, local_id, mes, tipo, prof_id, etiqueta, importe, unidades, carga_id)
    select v_co, 'dn-' || (f->>'centro'), max(d.local_id), (m->>'mes')::date, f->>'tipo', 'dn-' || (f->>'centro') || '-' || (f->>'codigo'),
           initcap(lower(f->>'etiqueta')), round(sum((f->>'importe')::numeric), 2), sum((f->>'unidades')::numeric), v_carga
      from jsonb_array_elements(coalesce(m->'desgloses', '[]')) f left join _dn_map d on d.centro = f->>'centro'
     where f->>'tipo' in ('familia_servicio', 'marca_producto')
     group by f->>'centro', f->>'tipo', f->>'codigo', initcap(lower(f->>'etiqueta'));
    get diagnostics x = row_count; n_d := n_d + x;
  end loop;
  update equipo_cargas set n_salones = (select count(distinct mx_shop) from equipo_salon_mes where carga_id = v_carga),
         sin_local = (select count(distinct mx_shop) from equipo_salon_mes where carga_id = v_carga and local_id is null)
   where id = v_carga;

  -- Stock (foto de hoy) y salidas del día.
  if jsonb_array_length(coalesce(p->'stock', '[]')) > 0 then
    v_stock := stock_cargar_empresa(v_co, jsonb_build_object('fuente', 'dunasoft_robot', 'archivo', p->>'archivo',
      'fecha', p->>'fecha', 'final', true,
      'items', (select jsonb_agg(jsonb_build_object('almacen', 'DN ' || (i->>'centro') || ' · ' || coalesce(c->>'nombre', ''),
                 'producto', i->>'producto', 'cantidad', (i->>'cantidad')::numeric, 'valor', (i->>'valor')::numeric,
                 'pmp', case when (i->>'cantidad')::numeric <> 0 then round((i->>'valor')::numeric / (i->>'cantidad')::numeric, 4) end))
                  from jsonb_array_elements(p->'stock') i
                  left join jsonb_array_elements(p->'centros') c on c->>'id' = i->>'centro'),
      'movs', coalesce((select jsonb_agg(jsonb_build_object('mx_id', s->>'id',
                 'fecha', ((s->>'fecha') || ' ' || coalesce(nullif(s->>'hora', ''), '00:00'))::timestamp at time zone 'Atlantic/Canary',
                 'almacen', 'DN ' || (s->>'centro') || ' · ' || coalesce(c->>'nombre', ''), 'producto', s->>'producto',
                 'tipo', dunasoft_tipo(s->>'tipo_salida'), 'documento', s->>'documento', 'cantidad', (s->>'cantidad')::numeric,
                 'coste_total', (s->>'coste_total')::numeric))
                  from jsonb_array_elements(coalesce(p->'salidas', '[]')) s
                  left join jsonb_array_elements(p->'centros') c on c->>'id' = s->>'centro'), '[]')));
    -- Los almacenes de Dunasoft se casan con su local por el código del centro.
    update stock_actual t set local_id = d.local_id from _dn_map d
     where t.company_id = v_co and t.almacen like 'DN ' || d.centro || ' · %' and t.local_id is distinct from d.local_id;
    update stock_dia t set local_id = d.local_id from _dn_map d
     where t.company_id = v_co and t.almacen like 'DN ' || d.centro || ' · %' and t.local_id is distinct from d.local_id;
    update stock_movs t set local_id = d.local_id from _dn_map d
     where t.company_id = v_co and t.almacen like 'DN ' || d.centro || ' · %' and t.local_id is distinct from d.local_id;
  end if;

  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.dunasoft.carga', jsonb_build_object('carga', v_carga, 'fecha', p->>'fecha', 'salones', n_s, 'profesionales', n_p,
          'desgloses', n_d, 'stock', v_stock));
  return jsonb_build_object('carga', v_carga, 'salones', n_s, 'profesionales', n_p, 'desgloses', n_d, 'stock', v_stock);
end $$;

-- Solo desde procesos en segundo plano (función «ingesta» con la clave de servicio).
create or replace function public.dunasoft_cargar_servicio(p_company text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return dunasoft_cargar_empresa(p_company, p);
end $$;
-- Primera carga a mano desde la pantalla (solo administrador de la empresa actual).
create or replace function public.dunasoft_cargar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar los datos de Dunasoft'; end if;
  return dunasoft_cargar_empresa(app_empresa_actual(), p);
end $$;

revoke all on function public.dunasoft_cargar_empresa(text, jsonb) from public, anon, authenticated;
revoke all on function public.dunasoft_cargar_servicio(text, jsonb) from public, anon, authenticated;
grant execute on function public.dunasoft_cargar_servicio(text, jsonb) to service_role;
revoke all on function public.dunasoft_cargar(jsonb) from public, anon;
grant execute on function public.dunasoft_cargar(jsonb) to authenticated;
