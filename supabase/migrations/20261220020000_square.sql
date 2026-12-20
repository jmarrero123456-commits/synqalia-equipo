-- Square (20/12/2026): salones Mondame de Tenerife (OMC! Añaza, La Laguna, Martiánez y Siam Mall), que cobran con Square.
-- Fuente: el robot del servidor de la UE (servidor/robots/src/square.js) lee cada noche la API oficial de Square con un
-- permiso OAuth de solo lectura y sube un JSON (ingesta tipo square_dia). La función «ingesta» llama a
-- square_cargar_servicio() con ese JSON. Se guarda en las mismas tablas que Maxneo y Dunasoft (Dashboard de salones):
--   mx_shop = 'sq-<ubicación Square>', prof_id = 'sq-<miembro del equipo>' (o 'sq-sin-<ubicación>' si no casa con una cita).
-- Importes de salón, estilista y desgloses CON IGIC (como Maxneo); facturacion_neta y extra.neto sin IGIC.
-- Ubicación de Square ↔ local por local_codigos (sistema 'square', código 'sq-<ubicación>'). PostgreSQL estándar.

create or replace function public.square_cargar_empresa(v_co text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_carga bigint; m jsonb; n_s int := 0; n_p int := 0; n_d int := 0; x int;
begin
  create temp table if not exists _sq_map (codigo text primary key, local_id bigint) on commit drop;
  truncate _sq_map;
  insert into _sq_map select distinct on (codigo) codigo, local_id from local_codigos
   where company_id = v_co and sistema = 'square' order by codigo, verificado desc, local_id;

  insert into equipo_cargas(company_id, fuente, archivo, desde, hasta, cargado_por)
  values (v_co, 'square_robot', coalesce(p->>'archivo', 'square_dia_' || (p->>'fecha')),
          (select min((r->>'desde')::date) from jsonb_array_elements(coalesce(p->'meses', '[]')) r), (p->>'fecha')::date, 'robot')
  returning id into v_carga;

  for m in select * from jsonb_array_elements(coalesce(p->'meses', '[]')) loop
    insert into equipo_salon_mes(company_id, mx_shop, local_id, salon, marca, mes, facturacion, facturacion_neta, tickets, extra, carga_id, updated_at)
    select v_co, 'sq-' || (s->>'ubicacion'), d.local_id, coalesce(l.nombre, u->>'nombre'), l.marca, (m->>'mes')::date,
           (s->>'facturacion')::numeric, (s->>'neta')::numeric, (s->>'tickets')::int,
           jsonb_build_object('fuente', 'square', 'servicios', (s->>'servicios_n')::numeric, 'otros_con_igic', s->'otros',
                              'hasta', m->>'hasta', 'sin_cita', (m->>'sin_cita')::numeric), v_carga, now()
      from jsonb_array_elements(coalesce(m->'salones', '[]')) s
      left join _sq_map d on d.codigo = 'sq-' || (s->>'ubicacion') left join locales l on l.id = d.local_id
      left join jsonb_array_elements(coalesce(p->'ubicaciones', '[]')) u on u->>'id' = s->>'ubicacion'
    on conflict (company_id, mx_shop, mes) do update set local_id = excluded.local_id, salon = excluded.salon,
        marca = coalesce(excluded.marca, equipo_salon_mes.marca), facturacion = excluded.facturacion,
        facturacion_neta = excluded.facturacion_neta, tickets = excluded.tickets,
        extra = coalesce(equipo_salon_mes.extra, '{}'::jsonb) || excluded.extra, carga_id = excluded.carga_id, updated_at = now();
    get diagnostics x = row_count; n_s := n_s + x;

    -- Estilistas y desgloses del mes: se sustituyen enteros para los salones que vienen en el archivo.
    delete from equipo_prof_mes t using jsonb_array_elements(coalesce(m->'salones', '[]')) s
     where t.company_id = v_co and t.mx_shop = 'sq-' || (s->>'ubicacion') and t.mes = (m->>'mes')::date;
    insert into equipo_prof_mes(company_id, mx_shop, local_id, mes, prof_id, nombre, categoria, servicios, productos, tickets,
           tickets_producto, unidades_producto, extra, carga_id)
    select v_co, 'sq-' || (f->>'ubicacion'), d.local_id, (m->>'mes')::date, 'sq-' || (f->>'prof'), f->>'nombre', nullif(f->>'puesto', ''),
           (f->>'servicios')::numeric, (f->>'productos')::numeric, (f->>'tickets')::int, (f->>'tickets_producto')::int,
           (f->>'unidades_producto')::numeric,
           jsonb_build_object('fuente', 'square', 'servicios_n', (f->>'servicios_n')::numeric, 'neto', (f->>'neto')::numeric), v_carga
      from jsonb_array_elements(coalesce(m->'profesionales', '[]')) f left join _sq_map d on d.codigo = 'sq-' || (f->>'ubicacion')
    on conflict (company_id, mx_shop, mes, prof_id) do nothing;
    get diagnostics x = row_count; n_p := n_p + x;

    delete from equipo_desglose_mes t using jsonb_array_elements(coalesce(m->'salones', '[]')) s
     where t.company_id = v_co and t.mx_shop = 'sq-' || (s->>'ubicacion') and t.mes = (m->>'mes')::date;
    insert into equipo_desglose_mes(company_id, mx_shop, local_id, mes, tipo, prof_id, etiqueta, importe, unidades, extra, carga_id)
    select v_co, 'sq-' || (f->>'ubicacion'), d.local_id, (m->>'mes')::date, f->>'tipo',
           case when coalesce(f->>'prof', '') = '' then '' else 'sq-' || (f->>'prof') end, f->>'etiqueta',
           (f->>'importe')::numeric, (f->>'unidades')::numeric,
           case f->>'tipo' when 'familia_servicio' then jsonb_build_object('tickets', (f->>'tickets')::int)
                           when 'servicio' then jsonb_build_object('familia', f->>'grupo')
                           when 'producto' then jsonb_build_object('marca', f->>'grupo') end, v_carga
      from jsonb_array_elements(coalesce(m->'desgloses', '[]')) f left join _sq_map d on d.codigo = 'sq-' || (f->>'ubicacion')
     where f->>'tipo' in ('familia_servicio', 'marca_producto', 'servicio', 'producto')
    on conflict (company_id, mx_shop, mes, tipo, prof_id, etiqueta) do nothing;
    get diagnostics x = row_count; n_d := n_d + x;
  end loop;
  update equipo_cargas set n_salones = (select count(distinct mx_shop) from equipo_salon_mes where carga_id = v_carga),
         sin_local = (select count(distinct mx_shop) from equipo_salon_mes where carga_id = v_carga and local_id is null)
   where id = v_carga;

  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.square.carga', jsonb_build_object('carga', v_carga, 'fecha', p->>'fecha', 'salones', n_s, 'profesionales', n_p, 'desgloses', n_d));
  return jsonb_build_object('carga', v_carga, 'salones', n_s, 'profesionales', n_p, 'desgloses', n_d);
end $$;

-- Solo desde procesos en segundo plano (función «ingesta» con la clave de servicio).
create or replace function public.square_cargar_servicio(p_company text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return square_cargar_empresa(p_company, p);
end $$;

revoke all on function public.square_cargar_empresa(text, jsonb) from public, anon, authenticated;
revoke all on function public.square_cargar_servicio(text, jsonb) from public, anon, authenticated;
grant execute on function public.square_cargar_servicio(text, jsonb) to service_role;
