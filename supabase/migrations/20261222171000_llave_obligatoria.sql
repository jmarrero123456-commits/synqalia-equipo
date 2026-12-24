-- En producción se aplicó en su lugar 20261224230000_encender_bloqueo.
-- APLICAR DESPUÉS de publicar la web con la huella: la versión anterior no sabe pedirla.
-- Nóminas y contratos solo se abren, descargan o leen con la huella o llave confirmada en los últimos 10 minutos.
create or replace function public.archivo_autorizar(p_ref text, p_accion text, p_nombre text default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  co text := app_empresa_actual(); yo text := me_email(); adm boolean := is_admin();
  m text[]; n int; aj seguridad_ajustes; tope int; pet descarga_peticiones; nom text := left(coalesce(nullif(trim(p_nombre), ''), p_ref), 200);
begin
  if co is null or coalesce(yo, '') = '' then return jsonb_build_object('ok', false, 'error', 'sin_sesion'); end if;
  if p_accion is null or p_accion not in ('ver', 'descargar', 'proceso', 'miniatura', 'borrar', 'exportar') then return jsonb_build_object('ok', false, 'error', 'accion'); end if;
  if length(coalesce(p_ref, '')) not between 3 and 600 then return jsonb_build_object('ok', false, 'error', 'referencia'); end if;

  if p_accion = 'exportar' then
    if p_ref !~ '^export:[a-z0-9-]+$' then return jsonb_build_object('ok', false, 'error', 'referencia'); end if;
  else
    m := regexp_match(p_ref, '^sq:([a-z0-9-]+)/(.+)$');
    if m is null or m[2] ~ '(^|/)\.\.?(/|$)' or not archivo_puede(m[1], m[2])
       or (p_accion in ('borrar', 'proceso') and m[1] not in ('equipo', 'obras') and not adm)
       or (p_accion = 'miniatura' and m[2] !~* '\.(jpe?g|png|webp|gif|heic)$') then
      insert into archivos_accesos(company_id, email, ref, nombre, accion) values (co, yo, p_ref, nom, 'denegado');
      return jsonb_build_object('ok', false, 'error', 'sin_permiso');
    end if;
  end if;

  -- Nóminas y contratos: hace falta la huella o llave en esta sesión (pase de 10 minutos)
  if m[1] in ('nominas', 'contratos') and not llave_vigente() then
    return jsonb_build_object('ok', false, 'error', 'llave', 'registrada', exists (select 1 from seguridad_llaves where user_id = app_uid()));
  end if;

  select * into aj from seguridad_ajustes where company_id = co;
  if not found then insert into seguridad_ajustes(company_id) values (co) on conflict do nothing; select * into aj from seguridad_ajustes where company_id = co; end if;
  perform pg_advisory_xact_lock(hashtextextended(co || yo, 11));
  select count(*) into n from archivos_accesos where company_id = co and email = yo and created_at > now() - interval '1 hour'
     and case when p_accion = 'miniatura' then accion = 'miniatura' else accion in ('ver', 'descargar', 'proceso', 'exportar') end;
  tope := case when p_accion = 'miniatura' then 1000 when adm then aj.cortar_admin else aj.cortar_hora end;
  if n >= tope and p_accion <> 'borrar' then
    insert into archivos_accesos(company_id, email, ref, nombre, accion) values (co, yo, p_ref, nom, 'cortado');
    perform seguridad_alertar(co, 'descargas_cortadas', yo, 'Acceso a archivos cortado: ' || persona_nombre(co, yo),
      persona_nombre(co, yo) || ' ha llegado a ' || n || ' archivos en una hora. No puede abrir más hasta que pase la hora.', interval '1 hour');
    return jsonb_build_object('ok', false, 'error', 'limite');
  end if;

  if p_accion in ('descargar', 'exportar') and not adm then
    select * into pet from descarga_peticiones where company_id = co and email = yo and ref = p_ref and estado = 'aprobada' and caduca_at > now()
      order by id desc limit 1;
    if not found then
      select * into pet from descarga_peticiones where company_id = co and email = yo and ref = p_ref and estado = 'pendiente' limit 1;
      return jsonb_build_object('ok', false, 'error', 'pedir', 'pendiente', found);
    end if;
  end if;

  insert into archivos_accesos(company_id, email, ref, nombre, accion) values (co, yo, p_ref, nom, p_accion);
  if p_accion not in ('miniatura', 'borrar') and n + 1 >= aj.avisar_hora then
    perform seguridad_alertar(co, 'descargas_masivas', yo, 'Muchos archivos abiertos: ' || persona_nombre(co, yo),
      persona_nombre(co, yo) || ' ha abierto o descargado ' || (n + 1) || ' archivos en la última hora.', interval '1 hour');
  end if;
  return jsonb_build_object('ok', true, 'bucket', m[1], 'ruta', m[2], 'marca', p_accion = 'ver' and not adm,
    'persona', persona_nombre(co, yo), 'email', yo, 'admin', adm);
end $$;

-- Tampoco el administrador lee esos almacenes directamente sin la llave.
drop policy if exists archivos_por_la_puerta on storage.objects;
create policy archivos_por_la_puerta on storage.objects as restrictive for select to authenticated
  using (bucket_id not in ('equipo', 'obras', 'comunicaciones', 'red', 'nominas', 'contratos')
         or ((select public.is_admin()) and (bucket_id not in ('nominas', 'contratos') or (select public.llave_vigente()))));
