-- En producción se aplicó en su lugar 20261224230000_encender_bloqueo.
-- APLICAR DESPUÉS de publicar la web con el bloqueo: la versión anterior no sabe desbloquear.
-- Desde aquí el servidor no entrega datos ni archivos a una sesión bloqueada.
create or replace function public.sq_pre_request() returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  h json; objetivo text; yo text; empresa text; hasta timestamptz; uid text; metodo text; ruta text; fn text;
begin
  if auth.uid() is not null and not public.sesion_verificada() then
    raise exception 'Falta la doble verificación' using errcode = '42501', hint = 'doble_verificacion';
  end if;
  -- bloqueada por inactividad: solo se atiende lo necesario para abrirla
  if auth.uid() is not null and not public.bloqueo_abierto(public.app_sesion())
     and coalesce(current_setting('request.path', true), '') !~ '/rpc/(bloqueo_estado|bloqueo_codigo|bloqueo_cerrar|bloqueo_sigue|doble_verificacion_requerida)$' then
    raise exception 'Synqalia está bloqueada' using errcode = '42501', hint = 'bloqueo';
  end if;
  begin h := current_setting('request.headers', true)::json; exception when others then return; end;
  objetivo := lower(nullif(trim(coalesce(h->>'x-sq-ver-como', '')), ''));
  if objetivo is null then return; end if;

  yo := lower(coalesce(auth.jwt()->>'email', ''));
  select m.company_id into empresa from public.members m where lower(m.email) = yo and m.role = 'admin' limit 1;
  if empresa is null then raise exception 'Ver como: solo para administradores' using errcode = '42501'; end if;
  select e.ver_como_hasta into hasta from public.empresas e where e.id = empresa;
  if hasta is null or hasta < now() then raise exception 'Ver como: desactivado' using errcode = '42501'; end if;
  if not exists (select 1 from public.members m where lower(m.email) = objetivo and m.company_id = empresa) then
    raise exception 'Ver como: persona no encontrada' using errcode = '42501';
  end if;

  metodo := coalesce(current_setting('request.method', true), 'GET');
  ruta := coalesce(current_setting('request.path', true), '');
  if metodo not in ('GET', 'HEAD', 'OPTIONS') then
    fn := substring(ruta from '/rpc/([A-Za-z0-9_]+)$');
    if fn is null or not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = fn and p.provolatile in ('s', 'i')) then
      raise exception 'Ver como es solo lectura' using errcode = '42501';
    end if;
  end if;

  select u.id::text into uid from auth.users u where lower(u.email) = objetivo limit 1;
  perform set_config('app.user_email', objetivo, true);
  perform set_config('app.user_id', coalesce(uid, '00000000-0000-0000-0000-000000000000'), true);
end $function$;

create or replace function public.sesion_abierta(p_sesion text) returns boolean language sql stable security definer set search_path to 'public' as $$ select bloqueo_abierto(p_sesion) $$;

-- Archivos: la misma condición. Función sin parámetros, para que nadie consulte la sesión de otro.
create or replace function public.mi_sesion_abierta() returns boolean language sql stable security definer set search_path to 'public' as $$ select bloqueo_abierto(app_sesion()) $$;
revoke all on function public.mi_sesion_abierta() from public, anon;
grant execute on function public.mi_sesion_abierta() to authenticated, service_role;
drop policy if exists bloqueo_por_inactividad on storage.objects;
create policy bloqueo_por_inactividad on storage.objects as restrictive for all to authenticated using ((select public.mi_sesion_abierta())) with check ((select public.mi_sesion_abierta()));

-- La doble verificación pasa a ser para todos: es la forma de desbloquear donde no hay huella.
create or replace function public.doble_verificacion_requerida() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from members where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))) $$;
