-- Huella, cara o llave física (WebAuthn / FIDO2) para abrir nóminas y contratos (pedido por Jaime, 22/12/2026).
-- La función «llave» comprueba la firma; aquí se guardan la clave pública de cada dispositivo y el pase de 10 minutos.
-- La huella nunca sale del dispositivo de la persona. La obligación se activa en 20261222171000.
create table if not exists public.seguridad_llaves (
  id           text primary key,              -- identificador público de la llave (base64url)
  user_id      uuid not null,
  company_id   text not null,
  email        text not null,
  clave        text not null,                 -- clave pública (base64url)
  contador     bigint not null default 0,
  transportes  text[] not null default '{}',
  nombre       text not null check (length(nombre) between 1 and 60),
  usada_at     timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists seguridad_llaves_persona on public.seguridad_llaves(user_id);
-- Un reto vale una sola vez, 5 minutos y para la sesión que lo pidió.
create table if not exists public.seguridad_retos (
  sesion text not null, tipo text not null check (tipo in ('alta', 'uso')), user_id uuid not null, reto text not null,
  created_at timestamptz not null default now(), primary key (sesion, tipo)
);
create table if not exists public.seguridad_pases (
  sesion text primary key, user_id uuid not null, hasta timestamptz not null
);
do $$ declare t text; begin
  foreach t in array array['seguridad_llaves','seguridad_retos','seguridad_pases'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- Sesión de la petición (dato firmado del token). Al cambiar de proveedor de acceso, cambiar solo esta función.
create or replace function public.app_sesion() returns text language sql stable set search_path to 'public' as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', '') $$;
create or replace function public.llave_vigente() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from seguridad_pases where sesion = app_sesion() and user_id = app_uid() and hasta > now()) $$;

create or replace function public.mis_llaves() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('vigente', llave_vigente(), 'llaves', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'creada', created_at, 'usada', usada_at) order by created_at)
    from seguridad_llaves where user_id = app_uid()), '[]'::jsonb)) $$;

-- Quitar una llave exige haber usado una: con una sesión robada no se puede.
create or replace function public.llave_quitar(p_id text) returns void language plpgsql security definer set search_path to 'public' as $$
declare l seguridad_llaves;
begin
  if not llave_vigente() then raise exception 'Confirma antes con tu huella o llave' using errcode = '42501'; end if;
  delete from seguridad_llaves where id = p_id and user_id = app_uid() returning * into l;
  if not found then raise exception 'Esa llave ya no existe'; end if;
  insert into audit_log(company_id, owner, accion, detalle) values (l.company_id, l.user_id, 'llave.quitar', jsonb_build_object('por', l.email, 'nombre', l.nombre));
  perform seguridad_alertar(l.company_id, 'llave_quitada_' || left(l.id, 24), l.email, 'Huella o llave eliminada', persona_nombre(l.company_id, l.email) || ' ha quitado «' || l.nombre || '».', interval '1 minute');
end $$;

-- Las usa solo el servidor (función «llave»), después de comprobar la firma.
create or replace function public.llave_reto_guardar(p_user uuid, p_sesion text, p_tipo text, p_reto text) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  delete from seguridad_retos where created_at < now() - interval '5 minutes';
  delete from seguridad_pases where hasta < now();
  insert into seguridad_retos(sesion, tipo, user_id, reto) values (p_sesion, p_tipo, p_user, p_reto)
    on conflict (sesion, tipo) do update set reto = excluded.reto, user_id = excluded.user_id, created_at = now();
end $$;
create or replace function public.llave_reto_usar(p_user uuid, p_sesion text, p_tipo text) returns text
language sql security definer set search_path to 'public' as $$
  delete from seguridad_retos where sesion = p_sesion and tipo = p_tipo and user_id = p_user and created_at > now() - interval '5 minutes' returning reto $$;
create or replace function public.llave_pase(p_user uuid, p_sesion text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from seguridad_pases where sesion = p_sesion and user_id = p_user and hasta > now()) $$;
create or replace function public.llave_guardar(p_user uuid, p_sesion text, p_company text, p_email text, p_id text, p_clave text, p_contador bigint, p_transportes text[], p_nombre text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare nom text := left(coalesce(nullif(trim(p_nombre), ''), 'Dispositivo'), 60);
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 13));
  -- la primera se registra con la doble verificación; las siguientes, además, con una llave que ya tenga
  if exists (select 1 from seguridad_llaves where user_id = p_user) and not llave_pase(p_user, p_sesion) then
    raise exception 'Confirma antes con una huella o llave que ya tengas' using errcode = '42501'; end if;
  insert into seguridad_llaves(id, user_id, company_id, email, clave, contador, transportes, nombre) values (p_id, p_user, p_company, lower(p_email), p_clave, p_contador, coalesce(p_transportes, '{}'), nom);
  insert into seguridad_pases(sesion, user_id, hasta) values (p_sesion, p_user, now() + interval '10 minutes') on conflict (sesion) do update set hasta = excluded.hasta, user_id = excluded.user_id;
  insert into audit_log(company_id, owner, accion, detalle) values (p_company, p_user, 'llave.alta', jsonb_build_object('por', lower(p_email), 'nombre', nom));
  perform seguridad_alertar(p_company, 'llave_nueva_' || left(p_id, 24), lower(p_email), 'Nueva huella o llave registrada',
    persona_nombre(p_company, p_email) || ' ha registrado «' || nom || '» para abrir nóminas y contratos. Si no lo reconoces, reinicia su acceso.', interval '1 minute');
end $$;
create or replace function public.llave_usada(p_user uuid, p_sesion text, p_id text, p_contador bigint) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  update seguridad_llaves set contador = p_contador, usada_at = now() where id = p_id and user_id = p_user;
  if not found then raise exception 'Llave desconocida' using errcode = '42501'; end if;
  insert into seguridad_pases(sesion, user_id, hasta) values (p_sesion, p_user, now() + interval '10 minutes') on conflict (sesion) do update set hasta = excluded.hasta, user_id = excluded.user_id;
end $$;

do $$ declare f text; begin
  foreach f in array array['app_sesion()','llave_vigente()','mis_llaves()','llave_quitar(text)','llave_reto_guardar(uuid,text,text,text)','llave_reto_usar(uuid,text,text)','llave_pase(uuid,text)',
    'llave_guardar(uuid,text,text,text,text,text,bigint,text[],text)','llave_usada(uuid,text,text,bigint)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
  foreach f in array array['app_sesion()','llave_vigente()','mis_llaves()','llave_quitar(text)'] loop
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
