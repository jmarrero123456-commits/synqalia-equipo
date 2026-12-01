-- «Ver como» de verdad (01/12/2026): un administrador ve Synqalia exactamente como otra persona,
-- con sus datos (tareas, notas, listas, mensajes, grupos), SOLO EN LECTURA, mientras se configura.
--
-- Cómo: la web del administrador manda la cabecera «x-sq-ver-como: <email>». La función previa a cada
-- petición (sq_pre_request, configurada en PostgREST) comprueba que quien llama es administrador de la misma
-- empresa y que el modo está activo (empresas.ver_como_hasta), y fija la identidad de la petición:
-- app.user_email y app.user_id. Todas las reglas de acceso usan esa identidad (app_usuario_actual,
-- me_email, app_uid), así que la base de datos responde lo mismo que a esa persona.
-- Solo lectura: se rechaza cualquier escritura (solo GET y funciones STABLE).
-- Caduca sola: empresas.ver_como_hasta (Provalliance: 31/01/2027). Cada uso queda en audit_log.
--
-- Portabilidad: la identidad por petición son variables de sesión estándar de PostgreSQL (app.user_email,
-- app.user_id). En un backend propio (AWS) se fijan igual al abrir la transacción; solo la conexión
-- con PostgREST (pgrst.db_pre_request) es de Supabase.

alter table public.empresas add column if not exists ver_como_hasta timestamptz;
update public.empresas set ver_como_hasta = '2027-01-31 23:59:59+00' where id = 'provalliance' and ver_como_hasta is null;

-- Identidad de la petición
create or replace function public.app_uid()
returns uuid language plpgsql stable set search_path to 'public' as $$
declare v text;
begin
  v := nullif(current_setting('app.user_id', true), '');
  if v is not null then return v::uuid; end if;
  return auth.uid();
end $$;
grant execute on function public.app_uid() to anon, authenticated, service_role;

create or replace function public.me_email()
returns text language sql stable set search_path to 'public' as $$
  select lower(coalesce(nullif(current_setting('app.user_email', true), ''), auth.jwt()->>'email', ''))
$$;

-- Administrador de verdad (la cuenta que ha entrado, no la que se está viendo)
create or replace function public.app_admin_real()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.members where lower(email) = lower(coalesce(auth.jwt()->>'email', '')) and role = 'admin')
$$;
grant execute on function public.app_admin_real() to authenticated;

-- Notas, tareas y demás datos personales: por la identidad de la petición
alter policy pd_own on public.personal_docs using (owner = public.app_uid()) with check (owner = public.app_uid());

do $$
declare d text;
begin
  d := pg_get_functiondef('public.asistente_buscar'::regproc);
  if position('d.owner = auth.uid()' in d) > 0 then
    execute replace(d, 'd.owner = auth.uid()', 'd.owner = public.app_uid()');
  end if;
end $$;

-- Antes de cada petición de la web
create or replace function public.sq_pre_request()
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  h json; objetivo text; yo text; empresa text; hasta timestamptz; uid text; metodo text; ruta text; fn text;
begin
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
end $$;
grant execute on function public.sq_pre_request() to anon, authenticated, service_role;

-- Datos para el desplegable y registro de uso (siempre con la cuenta real del administrador)
create or replace function public.ver_como_info(p_email text)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when public.app_admin_real() then jsonb_build_object(
    'uid', (select u.id from auth.users u where lower(u.email) = lower(p_email) limit 1),
    'hasta', (select e.ver_como_hasta from public.empresas e join public.members m on m.company_id = e.id
               where lower(m.email) = lower(coalesce(auth.jwt()->>'email', '')) limit 1)) end
$$;
grant execute on function public.ver_como_info(text) to authenticated;

create or replace function public.audit_ver_como(p_email text)
returns void language sql volatile security definer set search_path to 'public' as $$
  insert into public.audit_log (company_id, owner, accion, detalle)
  select m.company_id, auth.uid(), 'permisos.ver_como',
         jsonb_build_object('email', lower(p_email), 'por', lower(auth.jwt()->>'email'), 'modo', 'lectura')
    from public.members m
   where lower(m.email) = lower(coalesce(auth.jwt()->>'email', '')) and m.role = 'admin'
   limit 1
$$;

-- Activar la función previa en PostgREST (Supabase)
alter role authenticator set pgrst.db_pre_request to 'public.sq_pre_request';
notify pgrst, 'reload config';
