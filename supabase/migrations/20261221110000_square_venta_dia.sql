-- Square · venta diaria (21/12/2026): el robot de Square (servidor/robots/src/square.js) manda también, en cada mes,
-- la venta de cada día por salón (prof '') y por estilista. Se guarda en equipo_venta_dia (migración 20261221100000)
-- para comparar días comparables en el Dashboard de salones. Importes con IGIC; Square no da el sexo del cliente.
-- Aplicar después de 20261220020000_square.sql. PostgreSQL estándar.

create or replace function public.square_cargar_dias(v_co text, p jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- Los días que vienen en el archivo se sustituyen enteros (si cambia el estilista de una línea, no quedan filas viejas).
  delete from equipo_venta_dia t
   using jsonb_array_elements(coalesce(p->'meses', '[]')) m, jsonb_array_elements(coalesce(m->'salones', '[]')) s
   where t.company_id = v_co and t.mx_shop = 'sq-' || (s->>'ubicacion')
     and t.fecha between (m->>'desde')::date and (m->>'hasta')::date;
  insert into equipo_venta_dia as v (company_id, fecha, mx_shop, local_id, prof_id, nombre, servicios, productos, otros, tickets,
         tickets_producto, unidades_producto, fuente, updated_at)
  select v_co, (f->>'fecha')::date, 'sq-' || (f->>'ubicacion'),
         (select lc.local_id from local_codigos lc where lc.company_id = v_co and lc.sistema = 'square'
            and lc.codigo = 'sq-' || (f->>'ubicacion') order by lc.verificado desc limit 1),
         case when coalesce(f->>'prof', '') = '' then '' else 'sq-' || (f->>'prof') end, f->>'nombre',
         coalesce((f->>'servicios')::numeric, 0), coalesce((f->>'productos')::numeric, 0), coalesce((f->>'otros')::numeric, 0),
         coalesce((f->>'tickets')::int, 0), coalesce((f->>'tickets_producto')::int, 0), coalesce((f->>'unidades_producto')::numeric, 0),
         'square', now()
    from jsonb_array_elements(coalesce(p->'meses', '[]')) m, jsonb_array_elements(coalesce(m->'dias', '[]')) f
  on conflict (company_id, fecha, mx_shop, prof_id) do update set local_id = excluded.local_id, nombre = excluded.nombre,
      servicios = excluded.servicios, productos = excluded.productos, otros = excluded.otros, tickets = excluded.tickets,
      tickets_producto = excluded.tickets_producto, unidades_producto = excluded.unidades_producto, fuente = excluded.fuente,
      updated_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.square_cargar_servicio(p_company text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  r := square_cargar_empresa(p_company, p);
  return r || jsonb_build_object('dias', square_cargar_dias(p_company, p));
end $$;

revoke all on function public.square_cargar_dias(text, jsonb) from public, anon, authenticated;
revoke all on function public.square_cargar_servicio(text, jsonb) from public, anon, authenticated;
grant execute on function public.square_cargar_servicio(text, jsonb) to service_role;
