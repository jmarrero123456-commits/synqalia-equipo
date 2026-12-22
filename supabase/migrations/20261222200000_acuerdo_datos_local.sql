-- Datos para rellenar un acuerdo a partir de la ficha del salón (22/12/2026).
-- Devuelve en un solo JSON: salón (dirección), etapa abierta (titular, CIF, X3, sociedad del grupo),
-- contrato de franquicia (DiliTrust), deuda del último corte con sus facturas vencidas y los datos del
-- franquiciado del último acuerdo con ese CIF (domicilio, representante, DNI, correo, móvil).
-- Solo para quien puede ver el salón. PostgreSQL estándar.

create or replace function public.acuerdo_datos_local(p_local bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare comp text := public.app_empresa_actual(); v jsonb; v_cif text; v_tit text;
begin
  if comp is null then raise exception 'sin_empresa'; end if;
  if not (public.is_admin() or p_local in (select public.locales_visibles())) then raise exception 'no_autorizado'; end if;
  select e.cif, e.titular into v_cif, v_tit from local_etapas e where e.local_id = p_local and e.company_id = comp and e.hasta is null
   order by e.desde desc nulls last limit 1;
  select jsonb_build_object(
    'local', (select jsonb_build_object('id', l.id, 'dni', l.dni, 'nombre', l.nombre,
                'direccion', concat_ws(', ', nullif(l.direccion, ''), nullif(l.num_local, ''), nullif(concat_ws(' ', nullif(l.cp, ''), nullif(l.ciudad, '')), ''), nullif(l.provincia, '')),
                'centro_comercial', l.centro_comercial)
              from locales l where l.id = p_local and l.company_id = comp),
    'etapa', (select jsonb_build_object('titular', coalesce(e.titular, l.franquiciado), 'cif', e.cif, 'tercero_x3', e.tercero_x3,
                'franquiciador', e.franquiciador, 'inicio_contrato', e.inicio_contrato, 'fin_contrato', e.fin_contrato)
              from locales l left join lateral (select * from local_etapas x where x.local_id = l.id and x.hasta is null order by x.desde desc nulls last limit 1) e on true
              where l.id = p_local and l.company_id = comp),
    'contrato', (select jsonb_build_object('contraparte', c.contraparte, 'inicio', c.inicio, 'fecha_firma', c.fecha_firma, 'vencimiento', c.vencimiento,
                   'estado', c.estado, 'fuente', c.fuente)
                 from contratos c where c.local_id = p_local and c.company_id = comp and c.clase = 'franquicia'
                 order by (c.estado = 'vigente') desc, c.inicio desc nulls last limit 1),
    'deuda', (select jsonb_build_object('fecha_corte', d.fecha_corte, 'deuda_vencida', d.deuda_vencida, 'royalty', d.royalty, 'producto', d.producto,
                'total_pendiente', d.total_pendiente,
                'facturas', coalesce((select jsonb_agg(f order by f->>'vto') from jsonb_array_elements(d.facturas) f where coalesce((f->>'vencida')::numeric, 0) > 0), '[]'::jsonb))
              from deuda_salon d where d.local_id = p_local and d.company_id = comp order by d.fecha_corte desc limit 1),
    'previo', (select a.franquiciado from acuerdos a where a.company_id = comp
                 and (a.local_id = p_local or (v_cif is not null and a.franquiciado->>'cif' = v_cif))
                 and a.estado not in ('borrador', 'anulado')
               order by a.created_at desc limit 1)
  ) into v;
  return v;
end $$;
revoke all on function public.acuerdo_datos_local(bigint) from public, anon;
grant execute on function public.acuerdo_datos_local(bigint) to authenticated;
