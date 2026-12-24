-- Visibilidad en IA: el gasto anotado era más alto que el cobrado, porque no se descontaba lo que el proveedor lee de caché
-- y Grok ya dice lo que cobra. También: Mondame es el nombre público de los Oh My Cut! de Tenerife, y Rasel ya no se mide (Jaime, 24/12/2026).
alter table public.vis_asistentes add column if not exists usd_cache_mtok numeric;   -- precio de la entrada leída de caché
update public.vis_asistentes set usd_cache_mtok = 0.05 where clave = 'chatgpt' and modelo = 'gpt-6.1-terra' and usd_cache_mtok is null;

create or replace function public.vis_guardar(p_id bigint, p jsonb) returns numeric
language plpgsql security definer set search_path = public as $$
declare q vis_consultas; a vis_asistentes; v_cambio numeric; v_usd numeric; v_ex numeric; v_cache numeric := coalesce((p->>'cache')::numeric, 0);
begin
  select * into q from vis_consultas where id = p_id for update;
  if q.id is null or q.estado = 'ok' then return null; end if;
  select * into a from vis_asistentes where company_id = q.company_id and clave = q.asistente;
  select eur_por_usd into v_cambio from ia_tarifas where vigente_desde <= now() order by vigente_desde desc, id desc limit 1;
  v_cambio := coalesce(v_cambio, 0.89);
  -- lo que dice el proveedor que ha cobrado, si lo dice; si no, por tarifa, con lo leído de caché a su precio
  v_usd := coalesce((p->>'usd')::numeric, (((p->>'entrada')::numeric - v_cache) * a.usd_entrada_mtok + v_cache * coalesce(a.usd_cache_mtok, a.usd_entrada_mtok)
         + (p->>'salida')::numeric * a.usd_salida_mtok) / 1000000 * coalesce((p->>'recargo')::numeric, 1) + (p->>'busquedas')::numeric * a.usd_busqueda);
  v_ex := coalesce(ia_coste('anthropic', p->>'ex_modelo', (p->>'ex_entrada')::int, (p->>'ex_salida')::int), 0);   -- en euros
  update vis_consultas set estado = 'ok', hecha_at = now(), error = null, texto = left(p->>'texto', 20000), fuentes = coalesce(p->'fuentes', '[]'::jsonb),
    marcas = array(select jsonb_array_elements_text(p->'marcas')), competidores = array(select jsonb_array_elements_text(p->'competidores')),
    modelo = coalesce(p->>'modelo', a.modelo), tokens_entrada = (p->>'entrada')::int, tokens_salida = (p->>'salida')::int, busquedas = (p->>'busquedas')::int,
    coste_usd = coste_usd + round(v_usd + v_ex / v_cambio, 6), coste_eur = coste_eur + round(v_usd * v_cambio + v_ex, 6)
   where id = p_id;
  insert into ia_consumo (company_id, usuario, funcion, nivel_pedido, nivel, proveedor, modelo, tokens_entrada, tokens_salida, busquedas_web, coste_real_eur, estado, terminado, bolsa, accion, origen)
  select q.company_id, 'sistema', 'visibilidad', 'basico', 'basico', 'anthropic', x.modelo, x.e, x.s, x.b, x.eur, 'ok', now(), 'visibilidad', x.accion, 'automatico'
    from (values (coalesce(p->>'modelo', a.modelo), (p->>'entrada')::int, (p->>'salida')::int, (p->>'busquedas')::int, round(v_usd * v_cambio, 6), 'preguntar'),
                 (p->>'ex_modelo', (p->>'ex_entrada')::int, (p->>'ex_salida')::int, 0, v_ex, 'extraer')) x(modelo, e, s, b, eur, accion)
   where x.modelo is not null and (x.accion = 'extraer' or q.asistente = 'claude');
  return round(v_usd * v_cambio + v_ex, 6);
end $$;
revoke all on function public.vis_guardar(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.vis_guardar(bigint, jsonb) to service_role;

update public.vis_marcas set alias = alias || array['Mondame'] where company_id = 'provalliance' and marca = 'Oh My Cut!' and not 'Mondame' = any(alias);
delete from public.vis_marcas where company_id = 'provalliance' and marca = 'Rasel';
update public.vis_zonas set marcas = array_remove(marcas, 'Rasel') where company_id = 'provalliance' and 'Rasel' = any(marcas);

-- Grok busca mucho más que los demás (unos 0,23 $ por respuesta): una sola pasada (Jaime, 24/12/2026).
update public.vis_asistentes set repeticiones = 1 where company_id = 'provalliance' and clave = 'grok';
