-- Dunasoft: tickets, ticket medio (salón, estilista, mujer/hombre) y ocupación (pedido de Jaime, 20/12/2026).
-- Salón: facturas detalladas (una factura = un ticket). Estilista: cliente distinto atendido en el día
-- (comisionDetalladaPorEmpleado no trae nº de factura). Sexo: ficha del cliente (M/H). Ocupación: agenda (ocupacionPorCentro),
-- jornada y horas ocupadas por estilista y día. Año anterior en las columnas *_py de las filas del año en curso.
-- p = { meses: [{ mes, tickets: [{centro, tickets, base, tickets_mujer, base_mujer, tickets_hombre, base_hombre, py:{…}}],
--                  prof_tickets: [{centro, codigo, tickets, tickets_servicio, tickets_producto, tickets_mujer, tickets_hombre,
--                                  sin_igic, dias, horas, horas_ocupadas, py:{…}}] }] }

create or replace function public.dunasoft_tickets_aplicar(v_co text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_s int := 0; n_p int := 0; x int; m jsonb;
begin
  for m in select * from jsonb_array_elements(coalesce(p->'meses', '[]')) loop
    update equipo_salon_mes s set
        tickets = nullif(t->>'tickets', '')::int,
        tickets_py = nullif(t->'py'->>'tickets', '')::int,
        extra = coalesce(s.extra, '{}'::jsonb) || jsonb_build_object('tickets', t - 'centro')
      from jsonb_array_elements(coalesce(m->'tickets', '[]')) t
     where s.company_id = v_co and s.mx_shop = 'dn-' || (t->>'centro') and s.mes = (m->>'mes')::date;
    get diagnostics x = row_count; n_s := n_s + x;

    update equipo_prof_mes f set
        tickets = nullif(t->>'tickets', '')::int,
        tickets_producto = nullif(t->>'tickets_producto', '')::int,
        tickets_mujer = nullif(t->>'tickets_mujer', '')::int,
        tickets_hombre = nullif(t->>'tickets_hombre', '')::int,
        horas = nullif(t->>'horas', '')::numeric,
        horas_ocupadas = nullif(t->>'horas_ocupadas', '')::numeric,
        ocupacion = case when (t->>'horas')::numeric > 0 then round(100 * (t->>'horas_ocupadas')::numeric / (t->>'horas')::numeric, 2) end,
        tickets_py = nullif(t->'py'->>'tickets', '')::int,
        tickets_producto_py = nullif(t->'py'->>'tickets_producto', '')::int,
        horas_py = nullif(t->'py'->>'horas', '')::numeric,
        horas_ocupadas_py = nullif(t->'py'->>'horas_ocupadas', '')::numeric,
        ocupacion_py = case when (t->'py'->>'horas')::numeric > 0
                            then round(100 * (t->'py'->>'horas_ocupadas')::numeric / (t->'py'->>'horas')::numeric, 2) end,
        extra = coalesce(f.extra, '{}'::jsonb) || jsonb_build_object('tickets_servicio', t->'tickets_servicio', 'sin_igic', t->'sin_igic',
                  'dias', t->'dias', 'tickets_py_detalle', t->'py')
      from jsonb_array_elements(coalesce(m->'prof_tickets', '[]')) t
     where f.company_id = v_co and f.mx_shop = 'dn-' || (t->>'centro') and f.mes = (m->>'mes')::date
       and f.prof_id = 'dn-' || (t->>'centro') || '-' || (t->>'codigo');
    get diagnostics x = row_count; n_p := n_p + x;
  end loop;
  return jsonb_build_object('salones', n_s, 'profesionales', n_p);
end $$;
revoke all on function public.dunasoft_tickets_aplicar(text, jsonb) from public, anon, authenticated;

-- La carga nocturna aplica los tickets tras cargar salones y estilistas.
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
  -- Tickets (salón, estilista, mujer/hombre) y ocupación del mes: se aplican sobre las filas recién cargadas.
  perform dunasoft_tickets_aplicar(v_co, p);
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
    -- Solo los movimientos de esta carga (recorrer todos los movimientos superaba el tiempo máximo).
    update stock_movs t set local_id = d.local_id from _dn_map d
     where t.company_id = v_co and t.carga_id = (v_stock->>'carga')::bigint
       and t.almacen like 'DN ' || d.centro || ' · %' and t.local_id is distinct from d.local_id;
    v_stock := v_stock || jsonb_build_object('coste_maxneo', dunasoft_revalorar(v_co, (v_stock->>'carga')::bigint));
  end if;

  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.dunasoft.carga', jsonb_build_object('carga', v_carga, 'fecha', p->>'fecha', 'salones', n_s, 'profesionales', n_p,
          'desgloses', n_d, 'stock', v_stock));
  return jsonb_build_object('carga', v_carga, 'salones', n_s, 'profesionales', n_p, 'desgloses', n_d, 'stock', v_stock);
end $$;
