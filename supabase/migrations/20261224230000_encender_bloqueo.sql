-- Enciende el bloqueo por inactividad y la huella para nóminas y contratos. Sustituye en producción a 20261222171000 y
-- 20261222191000, que no llegaron a aplicarse allí; en una base nueva puede ir detrás de ellas sin problema.
-- Se aplica a quien tiene (o debe tener) la doble verificación: administradores, members.exige_2fa y quien la haya activado.
-- Con seguridad_ajustes.doble_todos = true pasa a ser para toda la empresa.
alter table public.seguridad_ajustes add column if not exists doble_todos boolean not null default false;

create or replace function public.doble_verificacion_requerida() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from members m left join seguridad_ajustes a on a.company_id = m.company_id
                  where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and (m.role = 'admin' or m.exige_2fa or a.doble_todos)) $$;

create or replace function public.bloqueo_aplica(p_user uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from auth.mfa_factors f where f.user_id = p_user and f.status = 'verified')
      or exists (select 1 from auth.users u join members m on lower(m.email) = lower(u.email) left join seguridad_ajustes a on a.company_id = m.company_id
                  where u.id = p_user and (m.role = 'admin' or m.exige_2fa or a.doble_todos)) $$;
-- La consultan las funciones del servidor. Una sesión que no existe cuenta como cerrada.
create or replace function public.sesion_abierta(p_sesion text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select bloqueo_abierto(p_sesion) or coalesce((select not bloqueo_aplica(s.user_id) from auth.sessions s where s.id::text = p_sesion), false) $$;
create or replace function public.mi_sesion_abierta() returns boolean language sql stable security definer set search_path to 'public' as $$
  select bloqueo_abierto(app_sesion()) or not bloqueo_aplica(auth.uid()) $$;
create or replace function public.bloqueo_estado() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('abierto', bloqueo_abierto(app_sesion()), 'minutos', bloqueo_minutos(auth.uid()), 'activo', bloqueo_aplica(auth.uid()),
    'registrada', exists (select 1 from seguridad_llaves where user_id = auth.uid())) $$;
do $$ declare f text; begin
  foreach f in array array['bloqueo_aplica(uuid)', 'sesion_abierta(text)', 'mi_sesion_abierta()', 'bloqueo_estado()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
grant execute on function public.mi_sesion_abierta(), public.bloqueo_estado() to authenticated;

-- Se modifica la versión vigente de cada función, para no perder cambios posteriores. Si no se reconoce el texto, se detiene.
do $$
declare d text; viejo text; nuevo text;
begin
  d := pg_get_functiondef('public.sq_pre_request()'::regprocedure);
  nuevo := $n$if auth.uid() is not null and not public.mi_sesion_abierta()
     and coalesce(current_setting('request.path', true), '') !~ '/rpc/(bloqueo_estado|bloqueo_codigo|bloqueo_cerrar|bloqueo_sigue|doble_verificacion_requerida)$' then$n$;
  if strpos(d, 'Synqalia está bloqueada') = 0 then
    viejo := '  begin h := current_setting(''request.headers'', true)::json;';
    if strpos(d, viejo) = 0 then raise exception 'sq_pre_request ha cambiado: revisar'; end if;
    d := replace(d, viejo, '  -- bloqueada por inactividad: solo se atiende lo necesario para abrirla
  ' || nuevo || '
    raise exception ''Synqalia está bloqueada'' using errcode = ''42501'', hint = ''bloqueo'';
  end if;
' || viejo);
  else
    d := replace(d, 'not public.bloqueo_abierto(public.app_sesion())', 'not public.mi_sesion_abierta()');
  end if;
  execute d;

  d := pg_get_functiondef('public.archivo_autorizar(text,text,text)'::regprocedure);
  if strpos(d, 'llave_vigente') = 0 then
    viejo := '  select * into aj from seguridad_ajustes where company_id = co;' || chr(10) || '  if not found';
    if strpos(d, viejo) = 0 then raise exception 'archivo_autorizar ha cambiado: revisar'; end if;
    d := replace(d, viejo, '  -- Nóminas y contratos: hace falta la huella o llave en esta sesión (pase de 10 minutos)
  if m[1] in (''nominas'', ''contratos'') and not llave_vigente() then
    return jsonb_build_object(''ok'', false, ''error'', ''llave'', ''registrada'', exists (select 1 from seguridad_llaves where user_id = app_uid()));
  end if;

' || viejo);
    execute d;
  end if;
end $$;

-- Archivos: sesión abierta, y para nóminas y contratos también la huella, incluso para el administrador.
drop policy if exists bloqueo_por_inactividad on storage.objects;
create policy bloqueo_por_inactividad on storage.objects as restrictive for all to authenticated using ((select public.mi_sesion_abierta())) with check ((select public.mi_sesion_abierta()));
drop policy if exists archivos_por_la_puerta on storage.objects;
create policy archivos_por_la_puerta on storage.objects as restrictive for select to authenticated
  using (bucket_id not in ('equipo', 'obras', 'comunicaciones', 'red', 'nominas', 'contratos')
         or ((select public.is_admin()) and (bucket_id not in ('nominas', 'contratos') or (select public.llave_vigente()))));
