-- Bloqueo por inactividad en móvil, tableta y ordenador (pedido por Jaime, 22/12/2026): tras 5 minutos sin uso, el máximo que
-- el Reglamento (UE) 2018/389, art. 4.3.d, pone a la banca en línea. Se abre con huella, cara, PIN o llave, o con el código del móvil.
-- Aquí van las piezas; se hace obligatorio en 20261222191000, cuando la web nueva está publicada.
alter table public.seguridad_ajustes add column if not exists bloqueo_min int not null default 5 check (bloqueo_min between 1 and 60);
create table if not exists public.seguridad_aperturas (
  sesion text primary key, user_id uuid not null, hasta timestamptz not null
);
-- Hora del último código del móvil que abrió la sesión: cada código abre una sola vez.
alter table public.seguridad_aperturas add column if not exists codigo_at timestamptz;
alter table public.seguridad_aperturas enable row level security;
revoke all on public.seguridad_aperturas from public, anon, authenticated;
alter table public.seguridad_retos drop constraint if exists seguridad_retos_tipo_check;
alter table public.seguridad_retos add constraint seguridad_retos_tipo_check check (tipo in ('alta', 'uso', 'app'));

create or replace function public.bloqueo_minutos(p_user uuid) returns int language sql stable security definer set search_path to 'public' as $$
  select coalesce((select a.bloqueo_min from auth.users u join members m on lower(m.email) = lower(u.email) join seguridad_ajustes a on a.company_id = m.company_id where u.id = p_user limit 1), 5) $$;
create or replace function public.bloqueo_abierto(p_sesion text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from seguridad_aperturas where sesion = p_sesion and hasta > now()) $$;
-- La consultan las funciones del servidor. Hasta 20261222191000 no bloquea a nadie.
create or replace function public.sesion_abierta(p_sesion text) returns boolean language sql stable security definer set search_path to 'public' as $$ select true $$;
-- Un minuto de margen: el bloqueo exacto lo pone la pantalla, que además cierra la sesión aquí (bloqueo_cerrar).
create or replace function public.bloqueo_abrir(p_user uuid, p_sesion text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  delete from seguridad_aperturas where hasta < now() - interval '1 day';
  insert into seguridad_aperturas(sesion, user_id, hasta) values (p_sesion, p_user, now() + make_interval(mins => bloqueo_minutos(p_user) + 1))
    on conflict (sesion) do update set hasta = excluded.hasta, user_id = excluded.user_id;
end $$;

create or replace function public.bloqueo_estado() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('abierto', bloqueo_abierto(app_sesion()), 'minutos', bloqueo_minutos(auth.uid()),
    'registrada', exists (select 1 from seguridad_llaves where user_id = auth.uid())) $$;
-- La web la llama mientras la persona usa Synqalia. No reabre una sesión ya bloqueada.
create or replace function public.bloqueo_sigue() returns boolean language plpgsql security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from seguridad_aperturas where sesion = app_sesion() and user_id = auth.uid() and hasta > now()) then return false; end if;
  perform bloqueo_abrir(auth.uid(), app_sesion());
  return true;
end $$;
create or replace function public.bloqueo_cerrar() returns void language sql security definer set search_path to 'public' as $$
  update seguridad_aperturas set hasta = now() where sesion = app_sesion() and user_id = auth.uid();
  update seguridad_pases set hasta = now() where sesion = app_sesion() and user_id = auth.uid(); $$;
-- Hora del último código de la aplicación del móvil escrito en esta sesión (dato firmado del token: «amr»).
create or replace function public.codigo_hora() returns timestamptz language sql stable set search_path to 'public' as $$
  select max(to_timestamp((x ->> 'timestamp')::bigint)) from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end) x
   where x ->> 'method' = 'totp' $$;
-- Abre con un código escrito hace menos de 2 minutos que no haya abierto ya esta sesión: recargar tras un bloqueo no la reabre.
create or replace function public.bloqueo_codigo() returns boolean language plpgsql security definer set search_path to 'public' as $$
declare h timestamptz := codigo_hora();
begin
  if app_sesion() is null or auth.uid() is null or h is null or h < now() - interval '2 minutes' then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(app_sesion(), 17));
  if exists (select 1 from seguridad_aperturas where sesion = app_sesion() and codigo_at >= h) then return false; end if;
  perform bloqueo_abrir(auth.uid(), app_sesion());
  update seguridad_aperturas set codigo_at = h where sesion = app_sesion();
  return true;
end $$;

-- Registrar un dispositivo: el primero, con la doble verificación; los demás, con una llave usada en esta sesión o con el código
-- del móvil recién escrito (p_codigo, lo comprueba la función «llave» en el token).
drop function if exists public.llave_guardar(uuid, text, text, text, text, text, bigint, text[], text);
create or replace function public.llave_guardar(p_user uuid, p_sesion text, p_company text, p_email text, p_id text, p_clave text, p_contador bigint, p_transportes text[], p_nombre text, p_codigo boolean default false) returns void
language plpgsql security definer set search_path to 'public' as $$
declare nom text := left(coalesce(nullif(trim(p_nombre), ''), 'Dispositivo'), 60);
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 13));
  if not p_codigo and exists (select 1 from seguridad_llaves where user_id = p_user) and not llave_pase(p_user, p_sesion) then
    raise exception 'Confirma antes con una huella o llave que ya tengas' using errcode = '42501'; end if;
  if not bloqueo_abierto(p_sesion) then raise exception 'Synqalia está bloqueada. Desbloquéala y vuelve a intentarlo.' using errcode = '42501'; end if;
  insert into seguridad_llaves(id, user_id, company_id, email, clave, contador, transportes, nombre) values (p_id, p_user, p_company, lower(p_email), p_clave, p_contador, coalesce(p_transportes, '{}'), nom);
  insert into seguridad_pases(sesion, user_id, hasta) values (p_sesion, p_user, now() + interval '10 minutes') on conflict (sesion) do update set hasta = excluded.hasta, user_id = excluded.user_id;
  perform bloqueo_abrir(p_user, p_sesion);
  insert into audit_log(company_id, owner, accion, detalle) values (p_company, p_user, 'llave.alta', jsonb_build_object('por', lower(p_email), 'nombre', nom));
  perform seguridad_alertar(p_company, 'llave_nueva_' || left(p_id, 24), lower(p_email), 'Nueva huella o llave registrada',
    persona_nombre(p_company, p_email) || ' ha registrado «' || nom || '». Si no lo reconoces, reinicia su acceso.', interval '1 minute');
end $$;
-- p_tipo: «uso» abre nóminas y contratos 10 minutos; «app» solo desbloquea Synqalia.
drop function if exists public.llave_usada(uuid, text, text, bigint);
create or replace function public.llave_usada(p_user uuid, p_sesion text, p_id text, p_contador bigint, p_tipo text default 'uso') returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  update seguridad_llaves set contador = p_contador, usada_at = now() where id = p_id and user_id = p_user;
  if not found then raise exception 'Llave desconocida' using errcode = '42501'; end if;
  if p_tipo = 'uso' then
    insert into seguridad_pases(sesion, user_id, hasta) values (p_sesion, p_user, now() + interval '10 minutes') on conflict (sesion) do update set hasta = excluded.hasta, user_id = excluded.user_id;
  end if;
  perform bloqueo_abrir(p_user, p_sesion);
end $$;

-- La doble verificación pasa a ser para todos: es la forma de desbloquear donde no hay huella.
create or replace function public.doble_verificacion_requerida() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from members where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))) $$;

-- Límites: también los minutos sin uso
drop function if exists public.seguridad_ajustar(int, int, int);
create or replace function public.seguridad_ajustar(p_avisar int, p_cortar int, p_horas int, p_minutos int default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := app_empresa_actual(); antes jsonb;
begin
  if not is_admin() then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if p_cortar < p_avisar then raise exception 'El corte debe ser mayor que el aviso'; end if;
  select to_jsonb(a) into antes from seguridad_ajustes a where company_id = co;
  update seguridad_ajustes set avisar_hora = p_avisar, cortar_hora = p_cortar, permiso_horas = p_horas, bloqueo_min = coalesce(p_minutos, bloqueo_min) where company_id = co;
  insert into audit_log(company_id, owner, accion, detalle) values (co, app_uid(), 'permisos.limites_descarga',
    jsonb_build_object('por', me_email(), 'antes', antes, 'ahora', jsonb_build_object('avisar', p_avisar, 'cortar', p_cortar, 'horas', p_horas, 'minutos', p_minutos)));
end $$;

do $$ declare f text; begin
  foreach f in array array['bloqueo_minutos(uuid)','bloqueo_abierto(text)','sesion_abierta(text)','bloqueo_abrir(uuid,text)','codigo_hora()',
    'llave_guardar(uuid,text,text,text,text,text,bigint,text[],text,boolean)','llave_usada(uuid,text,text,bigint,text)',
    'bloqueo_estado()','bloqueo_sigue()','bloqueo_cerrar()','bloqueo_codigo()','seguridad_ajustar(int,int,int,int)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
  foreach f in array array['bloqueo_estado()','bloqueo_sigue()','bloqueo_cerrar()','bloqueo_codigo()','seguridad_ajustar(int,int,int,int)'] loop
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
