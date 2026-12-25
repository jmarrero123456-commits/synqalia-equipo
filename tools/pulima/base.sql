-- Lo mínimo de la base de datos que necesita la migración de Pulima, para probarla en un PostgreSQL vacío. Las funciones de permisos y de
-- acuerdos son copia de las de producción (25/12/2026); lo que no interviene va simplificado.
create role anon; create role authenticated; create role service_role bypassrls;
grant usage on schema public to anon, authenticated, service_role;
create schema auth; grant usage on schema auth to public;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;

create table members (email text primary key, name text not null, role text not null default 'member', company_id text not null);
create table space_members (space_id text, email text);
create table boards (id bigint primary key, space_id text);
create table items (id bigint primary key, board_id bigint, data jsonb not null default '{}');
create table locales (id bigint primary key, company_id text not null, nombre text not null, propio boolean not null default true, estado text not null default 'explotacion', responsable_email text);
create table local_etapas (id bigint generated always as identity primary key, company_id text, local_id bigint, hasta date, responsable_email text);
create table audit_log (id bigint generated always as identity primary key, company_id text not null, owner uuid, accion text not null, detalle jsonb not null default '{}', created_at timestamptz not null default now());
create table avisos (id bigint generated always as identity primary key, company_id text not null, email text not null, tipo text not null check (tipo in ('mencion', 'tablero', 'respuesta', 'decision', 'peticion', 'comunicado')),
  item_id bigint, board_id bigint, actor_email text not null, titulo text not null, texto text, enlace text);
create table trabajos (id bigint generated always as identity primary key, company_id text not null, tipo text not null, payload jsonb not null default '{}', estado text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'hecho', 'error')),
  intentos integer not null default 0, programado_at timestamptz not null default now(), error text, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table acuerdos (id bigint generated always as identity primary key, company_id text not null, tipo text not null, numero text,
  estado text not null check (estado in ('borrador', 'pendiente', 'devuelto', 'rechazado', 'aprobado', 'en_firma', 'firmado', 'anulado', 'caducado')), local_id bigint, datos jsonb not null default '{}', nivel_firma text not null default 'basica',
  propuesto_por text not null, aprobador text, pdf_ref text, pdf_sha256 text, firmado_ref text, firmado_sha256 text, firmado_at timestamptz, certificado_ref text, certificado_sha256 text,
  proveedor text not null default 'synqalia', proveedor_ref text, firma_cajas jsonb, prueba_de bigint, updated_at timestamptz not null default now());
create table acuerdo_firmantes_todos (id bigint generated always as identity primary key, company_id text not null, acuerdo_id bigint not null references acuerdos(id), orden int not null, parte text not null check (parte in ('franquiciado', 'compania')),
  nombre text not null, cargo text, dni text, email text not null, movil text, estado text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'abierto', 'firmado', 'rechazado')), token_hash text, token_caduca timestamptz,
  otp_hash text, sms_hash text, enviado_at timestamptz, abierto_at timestamptz, firmado_at timestamptz, motivo_rechazo text, retirado_at timestamptz);
create unique index on acuerdo_firmantes_todos (acuerdo_id, orden) where retirado_at is null;
create view acuerdo_firmantes as select * from acuerdo_firmantes_todos where retirado_at is null;
create rule acuerdo_firmantes_retirar as on delete to acuerdo_firmantes do instead
  update acuerdo_firmantes_todos set retirado_at = now(), token_hash = null, otp_hash = null, sms_hash = null where id = old.id;
create table acuerdo_eventos (id bigint generated always as identity primary key, company_id text not null, acuerdo_id bigint not null, firmante_id bigint, tipo text not null, actor text, detalle jsonb not null default '{}', at timestamptz not null default clock_timestamp());
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop execute format('alter table %I enable row level security', t); end loop;
end $$;
grant all on all tables in schema public to service_role;

create function app_usuario_actual() returns text language sql stable as $$ select lower(coalesce(nullif(current_setting('app.user_email', true), ''), auth.jwt()->>'email', '')) $$;
create function me_email() returns text language sql stable as $$ select app_usuario_actual() $$;
create function app_empresa_actual() returns text language sql stable security definer as $$ select company_id from public.members where lower(email) = public.app_usuario_actual() limit 1 $$;
create function is_admin() returns boolean language sql stable security definer as $$ select exists(select 1 from members where lower(email)=public.me_email() and role='admin') $$;
create function can_space(s text) returns boolean language sql stable security definer as $$ select public.is_admin() or exists(select 1 from space_members where space_id=s and lower(email)=public.me_email()) $$;
create function local_ve(p_id bigint) returns boolean language plpgsql stable security definer as $$
declare l record; yo text;
begin
  select id, company_id, responsable_email, propio, estado into l from locales where id = p_id;
  if not found or l.company_id is distinct from app_empresa_actual() then return false; end if;
  if is_admin() then return true; end if;
  yo := me_email();
  if lower(coalesce(l.responsable_email, '')) = yo then return true; end if;
  if exists (select 1 from local_etapas e where e.local_id = p_id and e.hasta is null and lower(coalesce(e.responsable_email, '')) = yo) then return true; end if;
  if can_space('works') and (l.propio or exists (select 1 from items i join boards b on b.id = i.board_id where b.space_id = 'works' and i.data->>'salon' = p_id::text)) then return true; end if;
  if can_space('expansion') and (l.estado in ('estudio', 'apertura', 'descartado') or exists (select 1 from items i join boards b on b.id = i.board_id where b.space_id = 'expansion' and i.data->>'local_id' = p_id::text)) then return true; end if;
  return false;
end $$;
create function acuerdo_lector(p text) returns boolean language sql stable security definer as $$ select is_admin() $$;
create function acuerdo_ve(p_id bigint) returns boolean language sql stable security definer as $$
  select exists (select 1 from acuerdos a where a.id = p_id and a.company_id = public.app_empresa_actual() and (lower(a.propuesto_por) = public.me_email() or lower(coalesce(a.aprobador, '')) = public.me_email() or public.acuerdo_lector(a.company_id)
    or exists (select 1 from locales l where l.id = a.local_id and l.company_id = a.company_id and lower(coalesce(l.responsable_email, '')) = public.me_email()))) $$;
create function acuerdo_puede_editar(v_a acuerdos) returns boolean language sql stable security definer as $$
  select public.is_admin() or lower(coalesce(v_a.propuesto_por, '')) = public.me_email() or lower(coalesce(v_a.aprobador, '')) = public.me_email()
      or exists (select 1 from locales l where l.id = v_a.local_id and l.company_id = v_a.company_id and lower(l.responsable_email) = public.me_email()) $$;
create function acuerdo_tipo_txt(p_tipo text) returns text language sql immutable as $$ select case p_tipo when 'plan_pago' then 'plan de pago' when 'bonificacion' then 'bonificación de royalty' when 'renovacion' then 'renovación del contrato de franquicia' else p_tipo end $$;
create function acuerdo_evento(p_acuerdo bigint, p_tipo text, p_actor text default null, p_firmante bigint default null, p_ip text default null, p_ua text default null, p_detalle jsonb default '{}') returns bigint language sql security definer as $$
  insert into acuerdo_eventos(company_id, acuerdo_id, firmante_id, tipo, actor, detalle) select company_id, p_acuerdo, p_firmante, p_tipo, p_actor, coalesce(p_detalle, '{}') from acuerdos where id = p_acuerdo returning id $$;
create function acuerdo_retirar_envio(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  if v_a.estado <> 'en_firma' or exists (select 1 from acuerdo_firmantes where acuerdo_id = p_id and estado = 'firmado') then raise exception 'no_retirable'; end if;
  delete from acuerdo_firmantes where acuerdo_id = p_id;
  update acuerdos set estado = 'aprobado', updated_at = now() where id = p_id;
  perform public.acuerdo_evento(p_id, 'envio_retirado', me, null, null, null, '{}'::jsonb);
end $$;
create function trabajo_encolar(p_company text, p_tipo text, p_payload jsonb) returns bigint language sql security definer as $$ insert into trabajos(company_id, tipo, payload) values (p_company, p_tipo, coalesce(p_payload, '{}')) returning id $$;
create function aviso_crear(p_email text, p_tipo text, p_titulo text, p_texto text, p_enlace text, p_actor text, p_item bigint default null, p_board bigint default null, p_company text default null) returns void language sql security definer as $$
  insert into avisos(company_id, email, tipo, actor_email, titulo, texto, enlace) values (p_company, lower(p_email), p_tipo, p_actor, p_titulo, p_texto, p_enlace) $$;
create function archivo_puede(p_bucket text, p_ruta text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(case p_bucket when 'nominas' then is_admin()
    else false end, false) $$;
create function sesion_abierta(p_sesion text) returns boolean language sql as $$ select true $$;

insert into members values ('jefa@uno.test', 'Jefa Uno', 'admin', 'uno'), ('area@uno.test', 'Área Uno', 'member', 'uno'), ('otra@uno.test', 'Otra Uno', 'member', 'uno'), ('expansion@uno.test', 'Expansión Uno', 'member', 'uno'), ('jefe@dos.test', 'Jefe Dos', 'admin', 'dos');
insert into space_members values ('expansion', 'expansion@uno.test');
insert into locales values (1, 'uno', 'Salón Franquicia', false, 'explotacion', 'area@uno.test'), (2, 'uno', 'Salón Propio', true, 'explotacion', 'area@uno.test'), (3, 'uno', 'Local en Estudio', true, 'estudio', null), (4, 'dos', 'Salón de Dos', false, 'explotacion', null);
