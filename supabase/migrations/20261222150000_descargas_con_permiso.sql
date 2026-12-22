-- Descargas solo con permiso del administrador, registro de accesos a archivos y alertas de seguridad (22/12/2026).
-- Pedido por Jaime. Lógica en SQL estándar; los bytes los sirve la función «archivos», que llama a archivo_autorizar.
-- El cierre del acceso directo a los archivos va en 20261222151000 (se aplica cuando la web nueva está publicada).

create table if not exists public.seguridad_ajustes (
  company_id    text primary key,
  avisar_hora   int not null default 25  check (avisar_hora between 1 and 10000),   -- archivos por persona y hora: avisa
  cortar_hora   int not null default 100 check (cortar_hora between 1 and 10000),   -- a partir de aquí se corta
  cortar_admin  int not null default 300 check (cortar_admin between 1 and 10000),
  permiso_horas int not null default 24  check (permiso_horas between 1 and 720)    -- lo que dura una descarga aprobada
);
insert into public.seguridad_ajustes(company_id) select distinct company_id from public.members where company_id is not null on conflict do nothing;

create table if not exists public.descarga_peticiones (
  id           bigint generated always as identity primary key,
  company_id   text not null,
  email        text not null,
  ref          text not null check (length(ref) <= 600),
  nombre       text not null check (length(nombre) <= 200),
  motivo       text not null check (length(motivo) between 3 and 500),
  estado       text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  nota         text,
  decidida_por text,
  decidida_at  timestamptz,
  caduca_at    timestamptz,
  correo_at    timestamptz,
  created_at   timestamptz not null default now()
);
create unique index if not exists descarga_peticion_viva on public.descarga_peticiones(company_id, email, ref) where estado = 'pendiente';
create index if not exists descarga_peticiones_estado on public.descarga_peticiones(company_id, estado, created_at desc);

create table if not exists public.archivos_accesos (
  id         bigint generated always as identity primary key,
  company_id text not null,
  email      text not null,
  ref        text not null,
  nombre     text,
  accion     text not null check (accion in ('ver', 'descargar', 'proceso', 'miniatura', 'exportar', 'borrar', 'denegado', 'cortado')),
  created_at timestamptz not null default now()
);
create index if not exists archivos_accesos_persona on public.archivos_accesos(company_id, email, created_at desc);
create index if not exists archivos_accesos_fecha on public.archivos_accesos(company_id, created_at desc);

create table if not exists public.seguridad_alertas (
  id         bigint generated always as identity primary key,
  company_id text not null,
  tipo       text not null,
  persona    text,
  titulo     text not null,
  texto      text not null,
  correo_at  timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists seguridad_alertas_fecha on public.seguridad_alertas(company_id, created_at desc);

create table if not exists public.seguridad_dispositivos (
  user_id uuid not null, huella text not null, primera_vez timestamptz not null default now(),
  primary key (user_id, huella)
);

-- Todo pasa por las funciones de abajo: nadie lee ni escribe estas tablas directamente.
do $$ declare t text; begin
  foreach t in array array['seguridad_ajustes','descarga_peticiones','archivos_accesos','seguridad_alertas','seguridad_dispositivos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- El registro no se puede cambiar ni borrar.
create or replace function public.registro_inalterable() returns trigger language plpgsql set search_path to 'public' as $$
begin raise exception 'El registro de accesos no se puede modificar' using errcode = '42501'; end $$;
drop trigger if exists archivos_accesos_fijo on public.archivos_accesos;
create trigger archivos_accesos_fijo before update or delete on public.archivos_accesos for each row execute function public.registro_inalterable();
drop trigger if exists archivos_accesos_fijo_t on public.archivos_accesos;
create trigger archivos_accesos_fijo_t before truncate on public.archivos_accesos for each statement execute function public.registro_inalterable();

create or replace function public.persona_nombre(p_company text, p_email text) returns text
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select name from members where company_id = p_company and lower(email) = lower(p_email) limit 1), p_email) $$;

-- Una alerta avisa a todos los administradores de la empresa (campana) y sale por correo en la siguiente pasada.
create or replace function public.seguridad_alerta_avisa() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  insert into avisos(company_id, email, tipo, actor_email, titulo, texto, enlace)
  select new.company_id, lower(m.email), 'comunicado', coalesce(new.persona, 'sistema'), new.titulo, new.texto, 'seguridad.html'
    from members m where m.company_id = new.company_id and m.role = 'admin';
  return new;
end $$;
drop trigger if exists seguridad_alerta_avisa on public.seguridad_alertas;
create trigger seguridad_alerta_avisa after insert on public.seguridad_alertas for each row execute function public.seguridad_alerta_avisa();

create or replace function public.seguridad_alertar(p_company text, p_tipo text, p_persona text, p_titulo text, p_texto text, p_cada interval)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_company || p_tipo || coalesce(p_persona, ''), 7));
  if exists (select 1 from seguridad_alertas where company_id = p_company and tipo = p_tipo
               and persona is not distinct from p_persona and created_at > now() - p_cada) then return; end if;
  insert into seguridad_alertas(company_id, tipo, persona, titulo, texto) values (p_company, p_tipo, p_persona, p_titulo, p_texto);
end $$;

-- ¿Puede esta persona ver el archivo? Mismas reglas que tenía cada almacén.
create or replace function public.archivo_puede(p_bucket text, p_ruta text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce(case p_bucket
    when 'equipo' then equipo_file_ok(p_ruta)
    when 'obras' then obras_file_ok(p_ruta)
    when 'comunicaciones' then split_part(p_ruta, '/', 1) = app_empresa_actual() and can_space(split_part(p_ruta, '/', 2))
    when 'red' then split_part(p_ruta, '/', 1) = app_empresa_actual()
                and case when split_part(p_ruta, '/', 2) ~ '^\d+$' then local_ve(split_part(p_ruta, '/', 2)::bigint) else false end
    when 'nominas' then split_part(p_ruta, '/', 1) = app_empresa_actual() and is_admin()
    when 'contratos' then split_part(p_ruta, '/', 1) = app_empresa_actual() and is_admin()
                      and exists (select 1 from contrato_permisos where company_id = app_empresa_actual() and email = me_email() and nivel = 'documento')
    else false end, false) $$;

-- Puerta única: comprueba el permiso, aplica el límite, deja constancia y avisa.
-- p_accion: ver (con marca de agua) · descargar · proceso (la aplicación necesita el original: sellar o enviar una factura)
--           miniatura (fotos en pantalla) · borrar · exportar (listados; p_ref = «export:<listado>»)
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

create or replace function public.descarga_pedir(p_ref text, p_nombre text, p_motivo text) returns bigint
language plpgsql security definer set search_path to 'public' as $$
declare co text := app_empresa_actual(); yo text := me_email(); m text[]; v bigint;
begin
  if co is null then raise exception 'Sin sesión' using errcode = '42501'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribe para qué lo necesitas'; end if;
  m := regexp_match(coalesce(p_ref, ''), '^sq:([a-z0-9-]+)/(.+)$');
  if not coalesce(p_ref ~ '^export:[a-z0-9-]+$', false) and (m is null or not archivo_puede(m[1], m[2])) then raise exception 'No tienes acceso a ese archivo' using errcode = '42501'; end if;
  if (select count(*) from descarga_peticiones where company_id = co and email = yo and estado = 'pendiente') >= 30 then raise exception 'Tienes demasiadas peticiones pendientes'; end if;
  insert into descarga_peticiones(company_id, email, ref, nombre, motivo)
  values (co, yo, p_ref, left(coalesce(nullif(trim(p_nombre), ''), p_ref), 200), left(trim(p_motivo), 500))
  on conflict (company_id, email, ref) where estado = 'pendiente' do update set motivo = excluded.motivo returning id into v;
  return v;
end $$;

create or replace function public.descarga_decidir(p_id bigint, p_aprobar boolean, p_nota text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := app_empresa_actual(); p descarga_peticiones; h int;
begin
  if not is_admin() then raise exception 'Solo el administrador decide las descargas' using errcode = '42501'; end if;
  if p_aprobar is null then raise exception 'Falta la decisión'; end if;
  select permiso_horas into h from seguridad_ajustes where company_id = co;
  update descarga_peticiones set estado = case when p_aprobar then 'aprobada' else 'rechazada' end, nota = nullif(trim(p_nota), ''),
         decidida_por = me_email(), decidida_at = now(), caduca_at = case when p_aprobar then now() + make_interval(hours => coalesce(h, 24)) end
   where id = p_id and company_id = co and estado = 'pendiente' returning * into p;
  if not found then raise exception 'Esa petición ya está decidida'; end if;
  insert into avisos(company_id, email, tipo, actor_email, titulo, texto, enlace)
  values (co, p.email, 'decision', me_email(), case when p_aprobar then 'Descarga aprobada' else 'Descarga rechazada' end,
          p.nombre || case when p_aprobar then ' · tienes ' || coalesce(h, 24) || ' horas para descargarlo' else '' end || coalesce(' · ' || p.nota, ''),
          case when p.ref like 'sq:%' then 'seguridad.html?p=' || p.id else 'seguridad.html' end);
  insert into audit_log(company_id, owner, accion, detalle)
  values (co, app_uid(), 'descarga.decidir', jsonb_build_object('por', me_email(), 'peticion', p.id, 'persona', p.email, 'ref', p.ref, 'aprobada', p_aprobar));
end $$;

create or replace function public.seguridad_panel() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('admin', is_admin(),
    'peticiones', (select coalesce(jsonb_agg(to_jsonb(q) order by (q.estado = 'pendiente') desc, q.created_at desc), '[]'::jsonb) from (
        select id, email, persona_nombre(company_id, email) persona, ref, nombre, motivo, estado, nota, decidida_at, caduca_at, created_at
          from descarga_peticiones where company_id = app_empresa_actual() and (is_admin() or email = me_email()) order by (estado = 'pendiente') desc, id desc limit 100) q),
    'alertas', case when is_admin() then (select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc), '[]'::jsonb) from (
        select id, tipo, titulo, texto, created_at from seguridad_alertas where company_id = app_empresa_actual() order by id desc limit 50) q) end,
    'accesos', case when is_admin() then (select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc), '[]'::jsonb) from (
        select id, persona_nombre(company_id, email) persona, ref, nombre, accion, created_at from archivos_accesos
         where company_id = app_empresa_actual() and accion <> 'miniatura' order by id desc limit 200) q) end,
    'ajustes', case when is_admin() then (select to_jsonb(a) - 'company_id' from seguridad_ajustes a where company_id = app_empresa_actual()) end) $$;

create or replace function public.seguridad_ajustar(p_avisar int, p_cortar int, p_horas int) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := app_empresa_actual(); antes jsonb;
begin
  if not is_admin() then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if p_cortar < p_avisar then raise exception 'El corte debe ser mayor que el aviso'; end if;
  select to_jsonb(a) into antes from seguridad_ajustes a where company_id = co;
  update seguridad_ajustes set avisar_hora = p_avisar, cortar_hora = p_cortar, permiso_horas = p_horas where company_id = co;
  insert into audit_log(company_id, owner, accion, detalle) values (co, app_uid(), 'permisos.limites_descarga',
    jsonb_build_object('por', me_email(), 'antes', antes, 'ahora', jsonb_build_object('avisar', p_avisar, 'cortar', p_cortar, 'horas', p_horas)));
end $$;

-- Campana: las descargas por decidir salen junto a las obras por aprobar.
create or replace function public.mis_pendientes() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(x order by x ->> 'desde'), '[]'::jsonb) from (
    select jsonb_build_object('tipo', 'obra_aprobacion', 'id', a.id, 'titulo', 'Aprobar presupuesto de obra',
             'texto', a.proyecto || ' · ' || case a.alcance when 'obra' then 'obra completa' else 'partida' end || ' · ' || coalesce(public.aviso_eur(a.importe), ''),
             'de', public.obra_nombre(a.pedida_por), 'desde', a.created_at, 'enlace', 'obra-aprobar.html?id=' || a.id) x
      from obra_aprobaciones a
     where a.company_id = public.app_empresa_actual() and a.estado = 'pedida' and lower(a.aprobador) = public.app_usuario_actual()
    union all
    select jsonb_build_object('tipo', 'descarga', 'id', p.id, 'titulo', 'Permiso para descargar', 'texto', p.nombre || ' · ' || p.motivo,
             'de', persona_nombre(p.company_id, p.email), 'desde', p.created_at, 'enlace', 'seguridad.html')
      from descarga_peticiones p where p.company_id = public.app_empresa_actual() and p.estado = 'pendiente' and public.is_admin()) s $$;

-- Cambios de permisos: alerta al administrador.
create or replace function public.seguridad_permiso_cambiado() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare quien text := coalesce(new.detalle ->> 'por', 'la base de datos'); aquien text := coalesce(new.detalle ->> 'email', new.detalle ->> 'persona');
begin
  if new.accion like 'permisos.%' or new.accion = 'contrato.permiso' then
    perform seguridad_alertar(coalesce(new.company_id, 'provalliance'), 'permiso_' || new.id, aquien, 'Cambio de permisos',
      persona_nombre(new.company_id, quien) || case new.accion
        when 'permisos.limites_descarga' then ' ha cambiado los límites de descarga.'
        when 'permisos.grupo_alta' then ' ha dado acceso a un grupo a ' || persona_nombre(new.company_id, aquien) || '.'
        when 'permisos.grupo_baja' then ' ha quitado de un grupo a ' || persona_nombre(new.company_id, aquien) || '.'
        when 'contrato.permiso' then ' ha cambiado el acceso a contratos de ' || persona_nombre(new.company_id, aquien) || '.'
        else ' ha cambiado los permisos de ' || persona_nombre(new.company_id, aquien) || '.' end, interval '1 minute');
  end if;
  return new;
exception when others then return new; -- una alerta nunca impide el cambio
end $$;
drop trigger if exists seguridad_permiso_cambiado on public.audit_log;
create trigger seguridad_permiso_cambiado after insert on public.audit_log for each row execute function public.seguridad_permiso_cambiado();

-- Entradas desde un dispositivo o navegador nuevo. Único sitio que lee las sesiones de Supabase Auth: al migrar, cambiar solo esta función.
create or replace function public.seguridad_huella(p_agente text) returns text language sql immutable set search_path to 'public' as $$
  select left(regexp_replace(coalesce(p_agente, 'desconocido'), '[0-9._]+', '', 'g'), 300) $$;
create or replace function public.seguridad_revisar_sesiones() returns int
language plpgsql security definer set search_path to 'public' as $$
declare r record; n int := 0;
begin
  for r in select distinct on (s.user_id, seguridad_huella(s.user_agent)) s.user_id, s.user_agent, host(s.ip) ip, s.created_at, u.email, m.company_id
             from auth.sessions s join auth.users u on u.id = s.user_id join members m on lower(m.email) = lower(u.email)
            where not exists (select 1 from seguridad_dispositivos d where d.user_id = s.user_id and d.huella = seguridad_huella(s.user_agent))
            order by s.user_id, seguridad_huella(s.user_agent), s.created_at loop
    insert into seguridad_dispositivos(user_id, huella) values (r.user_id, seguridad_huella(r.user_agent)) on conflict do nothing;
    insert into seguridad_alertas(company_id, tipo, persona, titulo, texto)
    values (r.company_id, 'dispositivo_nuevo', lower(r.email), 'Entrada desde un dispositivo nuevo: ' || persona_nombre(r.company_id, r.email),
      persona_nombre(r.company_id, r.email) || ' ha entrado el ' || to_char(r.created_at at time zone 'Europe/Madrid', 'DD/MM "a las" HH24:MI') || ' desde '
      || case when r.user_agent ~* 'iphone|ipad' then 'un iPhone o iPad' when r.user_agent ~* 'android' then 'un Android' when r.user_agent ~* 'windows' then 'un PC con Windows'
              when r.user_agent ~* 'mac os' then 'un Mac' else 'un dispositivo sin identificar' end || coalesce(' (IP ' || r.ip || ')', '') || '. Si no lo reconoces, reinicia su acceso.');
    n := n + 1;
  end loop;
  return n;
end $$;
-- los dispositivos que ya se usaban no generan alerta
insert into public.seguridad_dispositivos(user_id, huella) select distinct user_id, public.seguridad_huella(user_agent) from auth.sessions on conflict do nothing;

-- Cola de correos al administrador: la función «archivos» los envía y marca (op «tick»).
create or replace function public.seguridad_correos() returns table (clase text, id bigint, para text, asunto text, texto text)
language sql stable security definer set search_path to 'public' as $$
  select 'alerta', a.id, lower(m.email), 'Synqalia · ' || a.titulo, a.texto || E'\n\nVer en Synqalia: https://app.synqalia.com/seguridad.html'
    from seguridad_alertas a join members m on m.company_id = a.company_id and m.role = 'admin' where a.correo_at is null and a.created_at > now() - interval '1 day'
  union all
  select 'peticion', p.id, lower(m.email), 'Synqalia · Permiso para descargar: ' || p.nombre,
         persona_nombre(p.company_id, p.email) || ' pide descargar «' || p.nombre || E'».\n\nMotivo: ' || p.motivo || E'\n\nAprobar o rechazar: https://app.synqalia.com/seguridad.html'
    from descarga_peticiones p join members m on m.company_id = p.company_id and m.role = 'admin' where p.estado = 'pendiente' and p.correo_at is null and p.created_at > now() - interval '1 day'
  limit 20 $$;
create or replace function public.seguridad_correo_hecho(p_clase text, p_id bigint) returns void
language sql security definer set search_path to 'public' as $$
  update seguridad_alertas set correo_at = now() where p_clase = 'alerta' and id = p_id;
  update descarga_peticiones set correo_at = now() where p_clase = 'peticion' and id = p_id; $$;

-- Los administradores solo gestionan a las personas de su empresa.
drop policy if exists members_admin on public.members;
create policy members_admin on public.members for all to authenticated
  using ((select is_admin()) and company_id = (select app_empresa_actual()))
  with check ((select is_admin()) and company_id = (select app_empresa_actual()));

-- Quién puede llamar a qué
do $$ declare f text; begin
  foreach f in array array['registro_inalterable()','persona_nombre(text,text)','seguridad_alerta_avisa()','seguridad_alertar(text,text,text,text,text,interval)','archivo_puede(text,text)',
    'seguridad_permiso_cambiado()','seguridad_huella(text)','seguridad_revisar_sesiones()','seguridad_correos()','seguridad_correo_hecho(text,bigint)',
    'archivo_autorizar(text,text,text)','descarga_pedir(text,text,text)','descarga_decidir(bigint,boolean,text)','seguridad_panel()','seguridad_ajustar(int,int,int)','mis_pendientes()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
  foreach f in array array['archivo_autorizar(text,text,text)','descarga_pedir(text,text,text)','descarga_decidir(bigint,boolean,text)','seguridad_panel()','seguridad_ajustar(int,int,int)','mis_pendientes()'] loop
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

-- Pasada cada 2 minutos: dispositivos nuevos y correos pendientes (solo llama a la función si hay algo que enviar).
create table if not exists public.seguridad_secretos (clave text primary key, valor text not null);
alter table public.seguridad_secretos enable row level security;
revoke all on public.seguridad_secretos from public, anon, authenticated;
insert into public.seguridad_secretos(clave, valor) values ('cron', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict do nothing;
create or replace function public.seguridad_tick() returns bigint
language plpgsql security definer set search_path to 'public' as $$
begin
  perform seguridad_revisar_sesiones();
  if not exists (select 1 from seguridad_correos()) then return null; end if;
  return net.http_post(
    url := coalesce((select valor from seguridad_secretos where clave = 'funcion_url'), 'https://bijxbyoahhbvvegvwrlu.supabase.co/functions/v1/archivos'),
    body := jsonb_build_object('op', 'tick'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select valor from seguridad_secretos where clave = 'cron')),
    timeout_milliseconds := 60000);
end $$;
revoke all on function public.seguridad_tick() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'seguridad';
    perform cron.schedule('seguridad', '*/2 * * * *', 'select public.seguridad_tick()');
  end if;
end $$;
