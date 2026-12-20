-- LL Mesa y López: hoja propia (Ahinoa, Mapi, Fátima, Zaida). La carga puede traer p.sis = {dni: 'myl'|'nlk'}.
create or replace function public.trabajador_comisiones_cargar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int; nc int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar comisiones'; end if;
  insert into trabajador_comision_mes(company_id, trabajador_id, mes, servicios, productos, variante, calculado, pagado, fuente)
  select v_co, t.id, (r->>'m')::date, (r->>'s')::numeric, (r->>'p')::numeric, r->>'v', (r->>'c')::numeric, nullif(r->>'g', '')::numeric, coalesce(p->>'fuente', 'dunasoft_comision_empleado')
    from jsonb_array_elements(p->'rows') r join trabajadores t on t.company_id = v_co and t.dni = r->>'d'
  on conflict (company_id, trabajador_id, mes) do update set servicios = excluded.servicios, productos = excluded.productos, variante = excluded.variante,
     calculado = excluded.calculado, pagado = excluded.pagado, fuente = excluded.fuente, updated_at = now();
  get diagnostics n = row_count;
  update trabajadores t set codigos_tpv = c.value, sistema = coalesce(t.sistema, 'nlk'), updated_at = now()
    from jsonb_each(p->'cod') c where t.company_id = v_co and t.dni = c.key;
  get diagnostics nc = row_count;
  -- Sistema indicado en la carga (manda sobre el que hubiera).
  update trabajadores t set sistema = s.value #>> '{}', updated_at = now()
    from jsonb_each(coalesce(p->'sis', '{}'::jsonb)) s where t.company_id = v_co and t.dni = s.key;
  -- Producto al 10 % si en dos o más meses es la variante que cuadra.
  update trabajadores t set sistema_param = t.sistema_param || '{"producto_pct":0.10}'::jsonb
   where t.company_id = v_co and coalesce(t.sistema, 'nlk') = 'nlk' and (select count(*) from trabajador_comision_mes m where m.trabajador_id = t.id and m.variante = 'producto10') >= 2;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'comisiones_cargar', jsonb_build_object('por', me_email(), 'filas', n, 'trabajadores', nc));
  return jsonb_build_object('filas', n, 'trabajadores', nc);
end $$;
revoke all on function public.trabajador_comisiones_cargar(jsonb) from public;
grant execute on function public.trabajador_comisiones_cargar(jsonb) to authenticated;
