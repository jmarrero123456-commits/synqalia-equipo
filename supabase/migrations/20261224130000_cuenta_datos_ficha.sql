-- Lo que dice el franquiciado en la Cuenta de explotación completa la ficha del local (Jaime, 24/12/2026).
--  * Al cerrar la conversación, la renta pasa a la etapa actual y la ubicación (calle o centro comercial) al local.
--  * El resto (FTE, comunidad, IBI, ventas, tickets, precios…) se enseña en la ficha desde la última conversación cerrada
--    con el franquiciado actual, sin copiarlo: un solo sitio donde está el dato. Nunca salen nombres ni sueldos.
-- Se puede ejecutar más de una vez.

create or replace function public.ce_cerrar(p_id bigint, p_resumen jsonb, p_texto text, p_acciones jsonb) returns bigint
language plpgsql security definer set search_path to 'public' as $$
declare c ce_cuentas; v_visita bigint; v_nom text;
begin
  select * into c from ce_cuentas where id = p_id and company_id = app_empresa_actual() for update;
  if not found or not ce_ve(c.local_id) then raise exception 'No puedes cerrar esta conversación'; end if;
  if c.estado <> 'borrador' then raise exception 'Esta conversación ya está cerrada'; end if;
  if coalesce(c.datos->>'comE', '') = '' or coalesce(c.datos->>'ibiE', '') = '' then raise exception 'Falta preguntar la comunidad o el IBI'; end if;
  if jsonb_typeof(coalesce(p_acciones, '[]')) <> 'array' or jsonb_array_length(coalesce(p_acciones, '[]')) > 20 then raise exception 'Acciones no válidas'; end if;
  select coalesce(nullif(name, ''), email) into v_nom from members where company_id = c.company_id and lower(email) = me_email() limit 1;
  insert into local_visitas(company_id, local_id, tipo, fecha, como, tema, resumen, estado, autor_email, autor)
  values (c.company_id, c.local_id, 'conversacion', (now() at time zone 'Europe/Madrid')::date, 'Presencial', 'Cuenta de explotación', left(p_texto, 2000), 'cerrada', me_email(), v_nom) returning id into v_visita;
  insert into local_acciones(company_id, local_id, visita_id, texto, fecha_limite)
  select c.company_id, c.local_id, v_visita, left(x->>'texto', 500), nullif(x->>'fecha', '')::date from jsonb_array_elements(coalesce(p_acciones, '[]')) x where coalesce(trim(x->>'texto'), '') <> '';
  -- La ficha del local se queda con lo que ha dicho el franquiciado; el resto lo lee de aquí con ce_datos_salon()
  if jsonb_typeof(c.datos->'renta') = 'number' and (c.datos->>'renta')::numeric > 0 then
    update local_etapas set renta = (c.datos->>'renta')::numeric, updated_by = me_email()
     where id = (select e.id from local_etapas e where e.company_id = c.company_id and e.local_id = c.local_id and e.hasta is null order by e.desde desc nulls last limit 1)
       and renta is distinct from (c.datos->>'renta')::numeric;
  end if;
  if c.datos->>'ub' in ('C', 'K') then
    update locales set ubicacion = case c.datos->>'ub' when 'C' then 'centro_comercial' else 'calle' end, updated_by = me_email()
     where id = c.local_id and company_id = c.company_id and ubicacion is distinct from case c.datos->>'ub' when 'C' then 'centro_comercial' else 'calle' end;
  end if;
  update ce_cuentas set estado = 'cerrada', referencia = ce_referencia(c.local_id), resumen = p_resumen, visita_id = v_visita, cerrada_at = now(), cerrada_por = me_email(), updated_at = now() where id = p_id;
  return v_visita;
end $$;
revoke all on function public.ce_cerrar(bigint, jsonb, text, jsonb) from public, anon;
grant execute on function public.ce_cerrar(bigint, jsonb, text, jsonb) to authenticated;

create or replace function public.ce_datos_salon(p_local bigint) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('fecha', c.cerrada_at, 'fte', q.fte, 'personas', q.personas, 'estilistas', q.estilistas)
      || (select coalesce(jsonb_object_agg(k, c.datos->k), '{}') from unnest(array['ub', 'renta', 'comE', 'com', 'ibiE', 'ibi', 'ventas', 'tk', 'pprod', 'psc', 'sis']) k where c.datos ? k)
      || jsonb_build_object('servicios', (select coalesce(jsonb_agg(jsonb_build_object('nombre', s->>'nombre', 'precio', c.datos->'sv'->(s->>'clave')->0) order by (s->>'orden')::int), '[]')
           from jsonb_array_elements(c.referencia->'servicios') s where jsonb_typeof(c.datos->'sv'->(s->>'clave')->0) = 'number' and (c.datos->'sv'->(s->>'clave')->>0)::numeric > 0))
    from ce_cuentas c
    cross join lateral (select count(*) personas, count(*) filter (where w->>'p' like '%stilista%') estilistas,
        round(sum((w->>'h')::numeric) / greatest(1, coalesce((c.datos->>'jor')::numeric, 40)), 2) fte from jsonb_array_elements(coalesce(c.datos->'w', '[]')) w) q
   where c.company_id = app_empresa_actual() and c.local_id = p_local and c.estado = 'cerrada' and ce_ve(p_local)
     -- si ha cambiado el franquiciado, los datos del anterior no valen
     and c.cerrada_at::date >= coalesce((select max(e.desde) from local_etapas e where e.company_id = c.company_id and e.local_id = p_local and e.hasta is null), '-infinity'::date)
   order by c.cerrada_at desc limit 1
$$;
revoke all on function public.ce_datos_salon(bigint) from public, anon;
grant execute on function public.ce_datos_salon(bigint) to authenticated;
