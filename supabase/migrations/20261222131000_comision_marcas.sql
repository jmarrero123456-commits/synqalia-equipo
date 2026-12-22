-- Venta de producto por grupo de marca (sin IVA) para los sistemas que pagan distinto % según la marca
-- (hoja «Calculo Primas» de RRHH: marcas de la casa, L'Oréal y resto, GHD). marcas = {"lp": €, "ghd": €}.
alter table trabajador_comision_mes add column if not exists marcas jsonb;

create or replace function public.trabajador_comisiones_cargar(p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare v_co text := app_empresa_actual(); n int; nc int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar comisiones'; end if;
  insert into trabajador_comision_mes(company_id, trabajador_id, mes, servicios, productos, variante, calculado, pagado, fuente, marcas)
  select v_co, t.id, (r->>'m')::date, (r->>'s')::numeric, (r->>'p')::numeric, r->>'v', (r->>'c')::numeric, nullif(r->>'g', '')::numeric,
         coalesce(p->>'fuente', 'dunasoft_comision_empleado'), r->'x'
    from jsonb_array_elements(p->'rows') r join trabajadores t on t.company_id = v_co and t.dni = r->>'d'
  on conflict (company_id, trabajador_id, mes) do update set servicios = excluded.servicios, productos = excluded.productos, variante = excluded.variante,
     calculado = excluded.calculado, pagado = excluded.pagado, fuente = excluded.fuente,
     marcas = coalesce(excluded.marcas, trabajador_comision_mes.marcas), updated_at = now();
  get diagnostics n = row_count;
  update trabajadores t set codigos_tpv = c.value, updated_at = now()
    from jsonb_each(p->'cod') c where t.company_id = v_co and t.dni = c.key;
  get diagnostics nc = row_count;
  update trabajadores t set sistema_id = s.id, updated_at = now()
    from jsonb_each_text(coalesce(p->'sis', '{}'::jsonb)) x join comision_sistemas s on s.company_id = v_co and s.codigo = x.value
   where t.company_id = v_co and t.dni = x.key;
  update trabajadores t set sistema_id = (select id from comision_sistemas where company_id = v_co and codigo = 'S01'), updated_at = now()
   where t.company_id = v_co and t.sistema_id is null and t.dni in (select jsonb_object_keys(p->'cod'));
  insert into audit_log(company_id, accion, detalle) values (v_co, 'comisiones_cargar', jsonb_build_object('por', me_email(), 'filas', n, 'trabajadores', nc));
  return jsonb_build_object('filas', n, 'trabajadores', nc);
end $function$;
