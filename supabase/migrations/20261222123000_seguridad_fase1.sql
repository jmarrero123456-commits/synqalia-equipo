-- Seguridad, fase 1 (OK de Jaime, 22/12/2026).
-- 1) Lo nuevo nace cerrado · 2) nada abierto a visitantes sin sesión salvo la inscripción pública
-- 3) miembros solo de la propia empresa · 4) códigos de invitación con caducidad e intentos
-- 5) doble verificación comprobada en el servidor · 6) solo se registran correos dados de alta

-- 1 ------------------------------------------------------------------------------------------------
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
alter default privileges for role postgres revoke execute on functions from public;

-- Toda tabla nueva de «public» (también las copias con create table as) nace con RLS activado
create or replace function public.seg_rls_automatico() returns event_trigger
language plpgsql set search_path to 'pg_catalog' as $$
declare r record;
begin
  for r in select * from pg_event_trigger_ddl_commands()
            where schema_name = 'public' and object_type = 'table'
              and command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO') loop
    execute format('alter table %s enable row level security', r.object_identity);
  end loop;
end $$;
drop event trigger if exists seg_rls_automatico;
create event trigger seg_rls_automatico on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO') execute function public.seg_rls_automatico();

-- 2 ------------------------------------------------------------------------------------------------
do $$
declare f record;
begin
  revoke all on all tables in schema public from anon;
  revoke all on all sequences in schema public from anon;
  for f in select p.oid::regprocedure sig, p.proname, has_function_privilege('authenticated', p.oid, 'execute') con_sesion,
                  has_function_privilege('service_role', p.oid, 'execute') con_servicio
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind in ('f', 'p') and pg_get_userbyid(p.proowner) = 'postgres'
              and p.proname not in ('sq_pre_request', 'edu_publico_info', 'edu_publico_inscribir')
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    if f.con_sesion then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.con_servicio then execute format('grant execute on function %s to service_role', f.sig); end if;
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end $$;

-- 3 ------------------------------------------------------------------------------------------------
drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated
  using (company_id = (select public.app_empresa_actual()));

-- 4 ------------------------------------------------------------------------------------------------
alter table public.members add column if not exists invite_expira timestamptz default now() + interval '14 days';
alter table public.members add column if not exists invite_intentos int not null default 0;
alter table public.members add column if not exists exige_2fa boolean not null default false;
create or replace function public.invitacion_codigo() returns text
language sql volatile set search_path to 'public' as $$
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)) $$;
alter table public.members alter column invite_code set default public.invitacion_codigo();
update public.members set invite_code = public.invitacion_codigo(), invite_expira = now() + interval '14 days', invite_intentos = 0
 where not activated;

-- Comprueba un código y cuenta el intento en la misma operación. Máximo 5 fallos por código.
create or replace function public.invitacion_comprobar(p_email text, p_codigo text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare m record;
begin
  select email, invite_code, invite_expira, invite_intentos, activated into m
    from members where lower(email) = lower(trim(p_email)) for update;
  if not found or m.activated or m.invite_code is null or m.invite_intentos >= 5 or m.invite_expira < now() then return null; end if;
  if upper(m.invite_code) <> upper(trim(p_codigo)) then
    update members set invite_intentos = invite_intentos + 1 where email = m.email;
    return null;
  end if;
  return lower(m.email);
end $$;
revoke all on function public.invitacion_comprobar(text, text) from public, anon, authenticated;
grant execute on function public.invitacion_comprobar(text, text) to service_role;

-- 5 ------------------------------------------------------------------------------------------------
-- Quien tiene un segundo factor dado de alta debe haberlo usado en esta sesión.
create or replace function public.sesion_verificada() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') $$;
revoke all on function public.sesion_verificada() from public, anon;
grant execute on function public.sesion_verificada() to authenticated, service_role;

-- ¿Esta cuenta está obligada a tener doble verificación? (siempre la cuenta real, no la de «Ver como»)
create or replace function public.doble_verificacion_requerida() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from members where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
                  and (role = 'admin' or exige_2fa)) $$;
revoke all on function public.doble_verificacion_requerida() from public, anon;
grant execute on function public.doble_verificacion_requerida() to authenticated, service_role;

drop policy if exists sesion_verificada_obligatoria on storage.objects;
create policy sesion_verificada_obligatoria on storage.objects as restrictive for all to authenticated
  using ((select public.sesion_verificada())) with check ((select public.sesion_verificada()));

create or replace function public.sq_pre_request() returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  h json; objetivo text; yo text; empresa text; hasta timestamptz; uid text; metodo text; ruta text; fn text;
begin
  if auth.uid() is not null and not public.sesion_verificada() then
    raise exception 'Falta la doble verificación' using errcode = '42501', hint = 'doble_verificacion';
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

-- 6 ------------------------------------------------------------------------------------------------
-- La llama el proveedor de acceso antes de crear un usuario (en Supabase: Authentication › Hooks › Before User Created).
create or replace function public.alta_usuario_permitida(event jsonb) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if exists (select 1 from members where lower(email) = lower(coalesce(event -> 'user' ->> 'email', ''))) then return '{}'::jsonb; end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Esta cuenta no está dada de alta en Synqalia.'));
end $$;
revoke all on function public.alta_usuario_permitida(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema public to supabase_auth_admin;
    grant execute on function public.alta_usuario_permitida(jsonb) to supabase_auth_admin;
  end if;
end $$;

-- Comprobación: debe devolver cero filas. La ejecuta tools/seguridad.sql.
create or replace function public.seguridad_revision() returns table(problema text, objeto text)
language sql stable set search_path to 'public' as $$
  select 'tabla sin RLS', c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  union all
  select 'tabla abierta a visitantes', c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege('anon', c.oid, 'select, insert, update, delete')
  union all
  select 'función abierta a visitantes', p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
     and p.proname not in ('sq_pre_request', 'edu_publico_info', 'edu_publico_inscribir')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
$$;
revoke all on function public.seguridad_revision() from public, anon, authenticated;
