-- Portal del franquiciado de Provalliance (Jaime, 22/12/2026): web aparte (portal-franquiciado-provalliance.html) con
-- usuario y contraseña, donde el franquiciado lleva sus peticiones y lee newsletters, consejos y noticias.
--   · No son usuarios de Supabase Auth ni miembros de la empresa: su acceso está en pf_* y pasa siempre por la función
--     «portal-franquiciado» (rol de servicio). Desde la API nadie lee estas tablas.
--   · Usuarios (Jaime 22/12): el propietario ve todos sus salones con un solo usuario, y puede haber un administrador que
--     también los ve todos. Además, si lo desea, un usuario por salón, que solo ve ese salón.
--   · Qué salones son: las franquicias abiertas enlazadas a su persona (local_etapas.franq_persona_id). En un traspaso el
--     acceso cambia solo, y el nuevo titular no ve las peticiones del anterior.
--   · Lo común (newsletters, consejos, noticias) sale una sola vez aunque tenga varios salones; lo propio, por salón.
-- Requiere 20261222270000_peticiones_motor.sql.

create table if not exists public.pf_ajustes (clave text primary key, valor text not null, updated_at timestamptz not null default now());
create table if not exists public.pf_usuarios (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  email       text not null unique check (email = lower(email)),   -- es el usuario
  nombre      text not null,
  rol         text not null check (rol in ('propietario', 'administrador', 'salon')),
  persona_id  bigint not null references public.items(id) on delete cascade,
  local_id    bigint references public.locales(id) on delete cascade,
  clave       text,                                  -- pbkdf2$vueltas$sal$resumen; nunca la contraseña
  activo      boolean not null default true,
  invitar     boolean not null default true,         -- pendiente de mandarle el enlace para crear la contraseña
  invitado_at timestamptz,
  intentos    int not null default 0,
  bloqueado_hasta timestamptz,
  ultimo_acceso timestamptz,
  creado_por  text,
  created_at  timestamptz not null default now(),
  check ((rol = 'salon') = (local_id is not null))
);
create unique index if not exists pf_usuario_salon on public.pf_usuarios (local_id, persona_id) where rol = 'salon' and activo;  -- uno por salón
create index if not exists pf_usuario_persona on public.pf_usuarios (persona_id);
-- Enlaces para crear o cambiar la contraseña, códigos de un solo uso, dispositivos conocidos y sesiones: solo el resumen
create table if not exists public.pf_llaves (
  hash       text primary key,
  usuario_id bigint not null references public.pf_usuarios(id) on delete cascade,
  tipo       text not null check (tipo in ('clave', 'codigo', 'dispositivo', 'sesion')),
  codigo     text,                                   -- resumen del código (tipo 'codigo')
  intentos   int not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists pf_llaves_usuario on public.pf_llaves (usuario_id, tipo);
create table if not exists public.pf_intentos (id bigint generated always as identity primary key, origen text not null, created_at timestamptz not null default now());
create index if not exists pf_intentos_idx on public.pf_intentos (origen, created_at);

create table if not exists public.pf_marcas (
  company_id text not null, marca text not null, web text, instagram text, material text, orden int not null default 0,
  primary key (company_id, marca)
);
create table if not exists public.pf_contenidos (
  id           bigint generated always as identity primary key,
  company_id   text not null,
  tipo         text not null check (tipo in ('newsletter', 'consejo', 'noticia')),
  categoria    text check (categoria in ('financiero', 'laboral', 'negocio')),
  marca        text,                                 -- vacía = para todos
  mes          date,                                 -- newsletters: primer día del mes
  titulo       text not null,
  cuerpo       text not null default '',             -- texto; «## » al empezar una línea es un título
  archivo      text,                                 -- PDF opcional, sq:portal/…
  revisado_por text,
  fuente       text,
  estado       text not null default 'borrador' check (estado in ('borrador', 'publicado', 'retirado')),
  publicado_at timestamptz,
  autor        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (tipo <> 'consejo' or categoria is not null), check (tipo <> 'newsletter' or mes is not null)
);
create index if not exists pf_cont_idx on public.pf_contenidos (company_id, estado, tipo, publicado_at desc);
create table if not exists public.pf_lecturas (
  contenido_id bigint not null references public.pf_contenidos(id) on delete cascade,
  usuario_id   bigint not null references public.pf_usuarios(id) on delete cascade,
  leido_at     timestamptz not null default now(),
  primary key (contenido_id, usuario_id)
);
do $$ declare t text; begin
  foreach t in array array['pf_ajustes','pf_usuarios','pf_llaves','pf_intentos','pf_marcas','pf_contenidos','pf_lecturas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- ============ portal (solo el servidor) ============
create or replace function public.pf_locales(p_u bigint) returns setof bigint
language sql stable security definer set search_path = public as $$
  select distinct l.id from pf_usuarios u join local_etapas e on e.franq_persona_id = u.persona_id and e.company_id = u.company_id and e.hasta is null and e.modelo = 'franquicia'
    join locales l on l.id = e.local_id and l.company_id = u.company_id
   where u.id = p_u and u.activo and (u.rol <> 'salon' or l.id = u.local_id) $$;
-- Peticiones: propietario y administrador, todas las de sus salones; el usuario de un salón, las que se han hecho desde ese salón
create or replace function public.pf_peticiones(p_u bigint) returns setof bigint
language sql stable security definer set search_path = public as $$
  select p.id from pf_usuarios u join tk_peticiones p on p.company_id = u.company_id and p.origen = 'franquiciado' and p.autor_grupo = u.persona_id
   where u.id = p_u and u.activo and p.local_id in (select pf_locales(p_u))
     and (u.rol <> 'salon' or exists (select 1 from pf_usuarios a where a.id = p.autor_ref and a.rol = 'salon')) $$;
create or replace function public.pf_contenidos_de(p_u bigint) returns setof bigint
language sql stable security definer set search_path = public as $$
  select c.id from pf_usuarios u join pf_contenidos c on c.company_id = u.company_id and c.estado = 'publicado'
   where u.id = p_u and u.activo and (c.marca is null or c.marca in (select l.marca from locales l where l.id in (select pf_locales(p_u)))) $$;

create or replace function public.pf_dep_nombre(p_company text, p_dep text) returns text
language sql stable security definer set search_path = public as $$
  select case tipo when 'area_manager' then 'Área manager' else nombre end from tk_departamentos where company_id = p_company and id = p_dep $$;

create or replace function public.pf_inicio(p_u bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  with u as (select * from pf_usuarios where id = p_u and activo), ls as (select pf_locales(p_u) id)
  select jsonb_build_object(
    'yo', jsonb_build_object('nombre', u.nombre, 'email', u.email, 'rol', u.rol),
    'salones', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'nombre', l.nombre, 'marca', l.marca, 'ciudad', l.ciudad,
        'area_manager', (select m.name from members m where m.company_id = u.company_id and lower(m.email) = tk_area_manager(u.company_id, l.id))) order by l.nombre), '[]') from locales l where l.id in (select id from ls)),
    'temas', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'clave', t.clave, 'nombre', t.nombre, 'descripcion', t.descripcion, 'campo', t.campo, 'campo_ayuda', t.campo_ayuda,
        'texto_ayuda', t.texto_ayuda, 'urgencia', t.urgencia, 'departamento', pf_dep_nombre(t.company_id, t.departamento),
        'plazo', tk_plazo_txt(t.company_id, tk_plazo_min(t.id, 2)), 'plazo_urgente', case when t.urgencia is not null then tk_plazo_txt(t.company_id, tk_plazo_min(t.id, 1)) end) order by t.orden), '[]')
        from tk_temas t where t.company_id = u.company_id and t.origen = 'franquiciado' and t.activo),
    'peticiones', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'codigo', tk_codigo(p.numero), 'asunto', p.asunto, 'estado', p.estado, 'local_id', p.local_id,
        'departamento', pf_dep_nombre(p.company_id, p.departamento), 'creada', p.created_at, 'actualizada', p.updated_at, 'autor', p.autor_nombre) order by p.updated_at desc), '[]')
        from (select * from tk_peticiones where id in (select pf_peticiones(p_u)) order by updated_at desc limit 300) p),
    'contenidos', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'tipo', c.tipo, 'categoria', c.categoria, 'marca', c.marca, 'mes', c.mes, 'titulo', c.titulo,
        'publicado', c.publicado_at, 'leido', exists (select 1 from pf_lecturas r where r.contenido_id = c.id and r.usuario_id = p_u)) order by coalesce(c.mes, c.publicado_at::date) desc, c.id desc), '[]')
        from pf_contenidos c where c.id in (select pf_contenidos_de(p_u))),
    'marcas', (select coalesce(jsonb_agg(jsonb_build_object('marca', m.marca, 'web', m.web, 'instagram', m.instagram, 'material', m.material,
        'mia', m.marca in (select l.marca from locales l where l.id in (select id from ls))) order by m.orden, m.marca), '[]') from pf_marcas m where m.company_id = u.company_id),
    'usuarios', case when u.rol <> 'salon' then (select coalesce(jsonb_agg(jsonb_build_object('nombre', x.nombre, 'email', x.email, 'rol', x.rol, 'local_id', x.local_id, 'ultimo', x.ultimo_acceso) order by x.id), '[]')
        from pf_usuarios x where x.persona_id = u.persona_id and x.company_id = u.company_id and x.activo) end)
  from u $$;

create or replace function public.pf_peticion(p_u bigint, p_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'codigo', tk_codigo(p.numero), 'asunto', p.asunto, 'dato', p.dato, 'estado', p.estado, 'local_id', p.local_id,
    'departamento', pf_dep_nombre(p.company_id, p.departamento), 'creada', p.created_at, 'valoracion', p.valoracion, 'campo', (select campo from tk_temas where id = p.tema_id),
    'mensajes', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'de', m.de, 'nombre', case m.de when 'autor' then m.autor_nombre when 'equipo' then pf_dep_nombre(m.company_id, m.departamento) else 'Provalliance' end,
        'texto', m.texto, 'at', m.created_at, 'archivos', (select coalesce(jsonb_agg(regexp_replace(r, '^.*/(\d+-)?', '')), '[]') from unnest(m.adjuntos) r)) order by m.id), '[]')
        from tk_mensajes m where m.peticion_id = p.id and not m.interno))
  from tk_peticiones p where p.id = p_id and p.id in (select pf_peticiones(p_u)) $$;

-- Solo valen los archivos que ese usuario ha subido a su carpeta
create or replace function public.pf_adj_ok(p_u bigint, p_refs text[]) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare r text; pre text;
begin
  select 'sq:portal/' || company_id || '/u/' || id || '/' into pre from pf_usuarios where id = p_u;
  if cardinality(coalesce(p_refs, '{}')) > 6 then raise exception 'Como mucho, 6 archivos'; end if;
  foreach r in array coalesce(p_refs, '{}') loop
    if left(r, length(pre)) <> pre or substr(r, length(pre) + 1) !~ '^[A-Za-z0-9._()+-]+$' then raise exception 'Archivo no válido'; end if;
  end loop;
  return coalesce(p_refs, '{}');
end $$;

create or replace function public.pf_crear(p_u bigint, p_local bigint, p_tema bigint, p_urgente boolean, p_dato text, p_texto text, p_adjuntos text[]) returns bigint
language plpgsql security definer set search_path = public as $$
declare u pf_usuarios; t tk_temas;
begin
  select * into u from pf_usuarios where id = p_u and activo;
  if u.id is null or p_local is null or p_local not in (select pf_locales(p_u)) then raise exception 'Elige uno de tus salones'; end if;
  select * into t from tk_temas where id = p_tema;
  if (select count(*) from tk_peticiones where autor_ref = p_u and origen = 'franquiciado' and created_at > now() - interval '1 hour') >= 20 then raise exception 'Has enviado muchas peticiones seguidas. Espera un rato.'; end if;
  return tk_crear(u.company_id, 'franquiciado', p_tema, p_local, case when p_urgente and t.urgencia is not null then 1 else 2 end,
    t.nombre || coalesce(': ' || nullif(left(regexp_replace(trim(p_texto), '\s+', ' ', 'g'), 80), ''), ''), p_dato, p_texto, pf_adj_ok(p_u, p_adjuntos),
    'externo', u.id, u.persona_id, u.nombre, u.email);
end $$;
create or replace function public.pf_escribir(p_u bigint, p_id bigint, p_texto text, p_adjuntos text[]) returns void
language plpgsql security definer set search_path = public as $$
declare u pf_usuarios;
begin
  select * into u from pf_usuarios where id = p_u and activo;
  if p_id not in (select pf_peticiones(p_u)) then raise exception 'Petición no encontrada'; end if;
  perform tk_autor_escribe(p_id, u.nombre, u.email, p_texto, pf_adj_ok(p_u, p_adjuntos));
end $$;
create or replace function public.pf_resolver(p_u bigint, p_id bigint, p_valoracion int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_id not in (select pf_peticiones(p_u)) then raise exception 'Petición no encontrada'; end if;
  perform tk_autor_resuelve(p_id, (select nombre from pf_usuarios where id = p_u), p_valoracion);
end $$;
create or replace function public.pf_contenido(p_u bigint, p_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'tipo', c.tipo, 'categoria', c.categoria, 'marca', c.marca, 'mes', c.mes, 'titulo', c.titulo, 'cuerpo', c.cuerpo,
    'archivo', c.archivo is not null, 'revisado_por', c.revisado_por, 'fuente', c.fuente, 'publicado', c.publicado_at)
  from pf_contenidos c where c.id = p_id and c.id in (select pf_contenidos_de(p_u)) $$;
create or replace function public.pf_leido(p_u bigint, p_id bigint) returns void
language sql security definer set search_path = public as $$
  insert into pf_lecturas (contenido_id, usuario_id) select p_id, p_u where p_id in (select pf_contenidos_de(p_u)) on conflict do nothing $$;
-- Archivo que ese usuario puede abrir: de un mensaje visible o de un contenido suyo
create or replace function public.pf_archivo(p_u bigint, p_mensaje bigint, p_i int, p_contenido bigint) returns text
language sql stable security definer set search_path = public as $$
  select case when p_contenido is not null then (select archivo from pf_contenidos where id = p_contenido and id in (select pf_contenidos_de(p_u)))
    else (select m.adjuntos[p_i + 1] from tk_mensajes m where m.id = p_mensaje and not m.interno and m.peticion_id in (select pf_peticiones(p_u))) end $$;
-- Fallo de contraseña: a la quinta, 15 minutos sin poder entrar
create or replace function public.pf_fallo(p_u bigint) returns void
language sql security definer set search_path = public as $$
  update pf_usuarios set bloqueado_hasta = case when intentos + 1 >= 5 then now() + interval '15 minutes' else bloqueado_hasta end,
    intentos = case when intentos + 1 >= 5 then 0 else intentos + 1 end where id = p_u $$;
-- Un intento con un código; devuelve si aún quedaban
create or replace function public.pf_codigo_intento(p_hash text) returns boolean
language sql security definer set search_path = public as $$
  with x as (update pf_llaves set intentos = intentos + 1 where hash = p_hash and tipo = 'codigo' and intentos < 5 and expires_at > now() returning 1) select exists (select 1 from x) $$;
create or replace function public.pf_limpiar() returns void
language sql security definer set search_path = public as $$
  delete from pf_llaves where expires_at < now(); delete from pf_intentos where created_at < now() - interval '1 day' $$;

-- ============ equipo ============
-- Publica el administrador y quien esté en el departamento Comunicación
create or replace function public.pf_publica() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_admin(), false) or exists (select 1 from tk_dep_personas where company_id = app_empresa_actual() and departamento = 'comunicacion' and email = app_usuario_actual()) $$;
create or replace function public.pf_editor_ok() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not pf_publica() then raise exception 'No puedes publicar en el portal' using errcode = '42501'; end if;
  return app_empresa_actual();
end $$;

create or replace function public.pf_equipo_contenidos() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare co text := pf_editor_ok();
begin
  return jsonb_build_object(
    'contenidos', (select coalesce(jsonb_agg(to_jsonb(c) - 'company_id' || jsonb_build_object('leidos', (select count(*) from pf_lecturas r where r.contenido_id = c.id)) order by c.id desc), '[]') from pf_contenidos c where c.company_id = co),
    'marcas', (select coalesce(jsonb_agg(to_jsonb(m) - 'company_id' order by m.orden, m.marca), '[]') from pf_marcas m where m.company_id = co),
    'usuarios', (select count(*) from pf_usuarios where company_id = co and activo));
end $$;
create or replace function public.pf_contenido_guardar(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare co text := pf_editor_ok(); v bigint := nullif(p ->> 'id', '')::bigint; ar text := nullif(p ->> 'archivo', ''); viejo text;
begin
  if coalesce(trim(p ->> 'titulo'), '') = '' then raise exception 'Escribe el título'; end if;
  select archivo into viejo from pf_contenidos where id = v and company_id = co;
  if ar is not null and ar is distinct from viejo then perform tk_adj_ok(array[ar]); end if;
  if nullif(p ->> 'marca', '') is not null and not exists (select 1 from pf_marcas where company_id = co and marca = p ->> 'marca') then raise exception 'Marca no encontrada'; end if;
  if v is null then
    insert into pf_contenidos (company_id, tipo, categoria, marca, mes, titulo, cuerpo, archivo, revisado_por, fuente, autor)
    values (co, p ->> 'tipo', case when p ->> 'tipo' = 'consejo' then nullif(p ->> 'categoria', '') end, nullif(p ->> 'marca', ''),
            case when p ->> 'tipo' = 'newsletter' then date_trunc('month', nullif(p ->> 'mes', '')::date)::date end, trim(p ->> 'titulo'), coalesce(p ->> 'cuerpo', ''), ar,
            nullif(trim(p ->> 'revisado_por'), ''), nullif(trim(p ->> 'fuente'), ''), app_usuario_actual()) returning id into v;
  else
    update pf_contenidos set tipo = p ->> 'tipo', categoria = case when p ->> 'tipo' = 'consejo' then nullif(p ->> 'categoria', '') end, marca = nullif(p ->> 'marca', ''),
      mes = case when p ->> 'tipo' = 'newsletter' then date_trunc('month', nullif(p ->> 'mes', '')::date)::date end, titulo = trim(p ->> 'titulo'), cuerpo = coalesce(p ->> 'cuerpo', ''), archivo = ar,
      revisado_por = nullif(trim(p ->> 'revisado_por'), ''), fuente = nullif(trim(p ->> 'fuente'), ''), updated_at = now() where id = v and company_id = co;
    if not found then raise exception 'No encontrado'; end if;
    perform pf_contenido_completo(v);
  end if;
  return v;
end $$;
-- Lo publicado siempre está completo: un consejo financiero o laboral, con quién lo ha revisado
create or replace function public.pf_contenido_completo(p_id bigint) returns void
language plpgsql stable security definer set search_path = public as $$
declare c pf_contenidos;
begin
  select * into c from pf_contenidos where id = p_id;
  if c.estado <> 'publicado' then return; end if;
  if trim(c.cuerpo) = '' and c.archivo is null then raise exception 'Escribe el texto o adjunta el PDF'; end if;
  if c.categoria in ('financiero', 'laboral') and c.revisado_por is null then raise exception 'Indica quién ha revisado este consejo'; end if;
end $$;
create or replace function public.pf_contenido_estado(p_id bigint, p_estado text, p_avisar boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare co text := pf_editor_ok(); c pf_contenidos; n int := 0; u record;
begin
  if p_estado not in ('publicado', 'retirado') then raise exception 'Estado no válido'; end if;
  update pf_contenidos set estado = p_estado, publicado_at = case when p_estado = 'publicado' then coalesce(publicado_at, now()) else publicado_at end, updated_at = now()
   where id = p_id and company_id = co returning * into c;
  if c.id is null then raise exception 'No encontrado'; end if;
  perform pf_contenido_completo(c.id);
  insert into audit_log (company_id, owner, accion, detalle) values (co, app_uid(), 'portal.contenido_' || p_estado, jsonb_build_object('id', c.id, 'titulo', c.titulo));
  if p_estado = 'publicado' and p_avisar then
    for u in select * from pf_usuarios x where x.company_id = co and x.activo and x.clave is not null and c.id in (select pf_contenidos_de(x.id)) loop
      perform tk_correo(co, u.email, c.titulo, 'Hola,' || chr(10) || chr(10) || 'Tienes algo nuevo en el portal del franquiciado: «' || c.titulo || '».' || chr(10) || chr(10)
        || 'Léelo aquí: {PORTAL}#leer/' || c.id || chr(10) || chr(10) || 'Provalliance');
      n := n + 1;
    end loop;
  end if;
  return n;
end $$;
create or replace function public.pf_marca_guardar(p_marca text, p_web text, p_instagram text, p_material text) returns void
language plpgsql security definer set search_path = public as $$
declare co text := pf_editor_ok(); x text;
begin
  foreach x in array array[p_web, p_instagram, p_material] loop
    if coalesce(trim(x), '') <> '' and trim(x) !~ '^https://[^[:space:]"<>]+$' then raise exception 'Los enlaces tienen que empezar por https://'; end if;
  end loop;
  update pf_marcas set web = nullif(trim(p_web), ''), instagram = nullif(trim(p_instagram), ''), material = nullif(trim(p_material), '') where company_id = co and marca = p_marca;
  if not found then raise exception 'Marca no encontrada'; end if;
end $$;

-- Accesos (solo administrador)
create or replace function public.pf_accesos() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare co text := app_empresa_actual();
begin
  if not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('persona_id', i.id, 'nombre', i.name, 'email', i.data ->> 'email',
      'salones', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'nombre', l.nombre, 'marca', l.marca, 'email', l.email, 'area_manager', tk_area_manager(co, l.id)) order by l.nombre), '[]') from locales l where l.id in
          (select e.local_id from local_etapas e where e.franq_persona_id = i.id and e.company_id = co and e.hasta is null and e.modelo = 'franquicia')),
      'usuarios', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'email', u.email, 'rol', u.rol, 'local_id', u.local_id, 'activo', u.activo, 'pendiente', u.invitar, 'invitado', u.invitado_at,
          'con_clave', u.clave is not null, 'ultimo', u.ultimo_acceso) order by u.id), '[]') from pf_usuarios u where u.persona_id = i.id and u.company_id = co)) order by i.name), '[]')
    from items i where i.id in (select franq_persona_id from local_etapas where company_id = co and hasta is null and modelo = 'franquicia' and franq_persona_id is not null));
end $$;
create or replace function public.pf_usuario_crear(p_persona bigint, p_email text, p_nombre text, p_rol text, p_local bigint) returns bigint
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); v bigint; em text := lower(trim(coalesce(p_email, '')));
begin
  if not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Revisa el correo'; end if;
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Escribe el nombre'; end if;
  if exists (select 1 from members where lower(email) = em) then raise exception 'Ese correo es de alguien de la empresa'; end if;
  if exists (select 1 from pf_usuarios where email = em) then raise exception 'Ese correo ya tiene usuario en el portal'; end if;
  if not exists (select 1 from local_etapas e where e.franq_persona_id = p_persona and e.company_id = co and e.hasta is null and e.modelo = 'franquicia' and (p_rol <> 'salon' or e.local_id = p_local)) then
    raise exception 'Ese salón no es de este franquiciado'; end if;
  if p_rol = 'salon' and exists (select 1 from pf_usuarios where local_id = p_local and persona_id = p_persona and rol = 'salon' and activo) then raise exception 'Ese salón ya tiene usuario'; end if;
  insert into pf_usuarios (company_id, email, nombre, rol, persona_id, local_id, creado_por)
  values (co, em, trim(p_nombre), p_rol, p_persona, case when p_rol = 'salon' then p_local end, app_usuario_actual()) returning id into v;
  insert into audit_log (company_id, owner, accion, detalle) values (co, app_uid(), 'portal.usuario_creado', jsonb_build_object('usuario', v, 'email', em, 'rol', p_rol, 'local', p_local));
  return v;
end $$;
-- Reenviar la invitación, quitar el acceso (cierra sus sesiones al momento) o devolverlo
create or replace function public.pf_usuario_accion(p_id bigint, p_accion text) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual();
begin
  if not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if p_accion = 'invitar' then update pf_usuarios set invitar = true where id = p_id and company_id = co and activo;
  elsif p_accion = 'quitar' then update pf_usuarios set activo = false, invitar = false where id = p_id and company_id = co;
  elsif p_accion = 'devolver' then update pf_usuarios set activo = true where id = p_id and company_id = co;
  else raise exception 'Acción no válida'; end if;
  if not found then raise exception 'Usuario no encontrado'; end if;
  if p_accion = 'quitar' then delete from pf_llaves where usuario_id = p_id; end if;
  insert into audit_log (company_id, owner, accion, detalle) values (co, app_uid(), 'portal.usuario_' || p_accion, jsonb_build_object('usuario', p_id));
end $$;

-- De qué Outlook salen los correos mientras no haya buzón propio del portal (vacío = esperan en cola)
create or replace function public.pf_remitente() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  return (select a.valor from pf_ajustes a join members m on lower(m.email) = a.valor and m.company_id = app_empresa_actual() where a.clave = 'remitente');
end $$;
create or replace function public.pf_remitente_guardar(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare v text := lower(nullif(trim(p_email), ''));
begin
  if not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if v is null then delete from pf_ajustes where clave = 'remitente'; return; end if;
  if not exists (select 1 from members where company_id = app_empresa_actual() and lower(email) = v) then raise exception 'Solo personas con cuenta en Synqalia'; end if;
  insert into pf_ajustes (clave, valor) values ('remitente', v) on conflict (clave) do update set valor = excluded.valor, updated_at = now();
end $$;

-- ============ archivos ============
insert into storage.buckets (id, name, public, file_size_limit) values ('portal', 'portal', false, 26214400) on conflict (id) do nothing;
drop policy if exists portal_files_upload on storage.objects;
create policy portal_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'portal' and split_part(name, '/', 1) = (select public.app_empresa_actual()) and split_part(name, '/', 2) = 'm'
              and split_part(name, '/', 3) = (select public.app_uid())::text);
create or replace function public.pf_archivo_equipo(p_ruta text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tk_mensajes m where ('sq:portal/' || p_ruta) = any (m.adjuntos) and m.company_id = app_empresa_actual() and m.peticion_id in (select tk_visibles()))
      or (pf_publica() and exists (select 1 from pf_contenidos c where c.archivo = 'sq:portal/' || p_ruta and c.company_id = app_empresa_actual())) $$;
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
    when 'mejoras' then exists (select 1 from mejora_archivos a join mejoras m on m.id = a.mejora_id
                                 where a.ref = 'sq:mejoras/' || p_ruta and m.company_id = app_empresa_actual() and (m.email = me_email() or is_admin()))
    when 'portal' then split_part(p_ruta, '/', 1) = app_empresa_actual() and pf_archivo_equipo(p_ruta)
    else false end, false) $$;

-- ============ «Peticiones» de Mi trabajo: se añade lo que espera respuesta en el motor común ============
create or replace function public.mis_pendientes() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  with yo as (select public.app_usuario_actual() mail, public.app_empresa_actual() emp, coalesce(public.is_admin(), false) adm)
  select coalesce(jsonb_agg(x order by x ->> 'desde'), '[]'::jsonb) from (
    select jsonb_build_object('tipo', 'obra_aprobacion', 'grupo', 'Obras', 'id', a.id, 'titulo', 'Aprobar presupuesto de obra',
             'texto', a.proyecto || ' · ' || case a.alcance when 'obra' then 'obra completa' else 'partida' end || ' · ' || coalesce(public.aviso_eur(a.importe), ''),
             'de', public.obra_nombre(a.pedida_por), 'desde', a.created_at, 'enlace', 'obra-aprobar.html?id=' || a.id) x
      from yo, obra_aprobaciones a
     where a.company_id = yo.emp and a.estado = 'pedida' and lower(a.aprobador) = yo.mail
    union all
    -- obras de los tableros de Works
    select jsonb_build_object('tipo', 'obra', 'grupo', 'Obras', 'id', i.id, 'titulo', 'Aprobar obra: ' || i.name,
             'texto', coalesce(public.aviso_eur(coalesce(nullif(i.data -> 'aprobacion' ->> 'importe', '')::numeric, nullif(i.data ->> 'presupuesto_total', '')::numeric)), 'Sin importe'),
             'de', case when i.data -> 'aprobacion' ->> 'pedida_por' like '%@%' then persona_nombre(yo.emp, i.data -> 'aprobacion' ->> 'pedida_por') end,
             'desde', coalesce(nullif(i.data -> 'aprobacion' ->> 'pedida_at', '')::timestamptz, i.updated_at),
             'enlace', './?z=equipo&item=' || i.id || '#board-' || i.board_id)
      from yo, items i join boards b on b.id = i.board_id join spaces s on s.id = b.space_id
     where yo.adm and s.company_id = yo.emp and i.parent_id is null and i.data -> 'aprobacion' ->> 'estado' = 'pedida'
    union all
    -- presupuestos y facturas que pasan de lo aceptado
    select jsonb_build_object('tipo', 'visto_bueno', 'grupo', 'Obras', 'id', i.id || '-' || (f ->> 'id'),
             'titulo', case f ->> 'tipo' when 'presupuesto' then 'Aceptar presupuesto de obra' else 'Dar visto bueno extraordinario' end,
             'texto', concat_ws(' · ', i.name, nullif(f ->> 'proveedor', ''), public.aviso_eur(nullif(f ->> 'importe', '')::numeric)),
             'de', persona_nombre(yo.emp, f -> 'vb_extra' ->> 'por'), 'desde', coalesce(nullif(f -> 'vb_extra' ->> 'at', '')::timestamptz, i.updated_at),
             'enlace', './?z=equipo&item=' || i.id || '#board-' || i.board_id)
      from yo, items i join boards b on b.id = i.board_id join spaces s on s.id = b.space_id
           cross join lateral jsonb_array_elements(case when jsonb_typeof(i.data -> 'facturas') = 'array' then i.data -> 'facturas' else '[]'::jsonb end) f
     where s.company_id = yo.emp and f -> 'vb_extra' ->> 'estado' = 'pedida' and lower(f -> 'vb_extra' ->> 'a') = yo.mail
    union all
    select jsonb_build_object('tipo', 'presupuesto', 'grupo', 'Obras', 'id', p.id, 'titulo', 'Aprobar presupuesto de obras ' || p.anio, 'texto', 'Enviado a dirección',
             'de', persona_nombre(p.company_id, p.enviado_por), 'desde', coalesce(p.enviado_at, p.created_at), 'enlace', './?z=equipo#space-' || p.space_id)
      from yo, obras_presupuestos p where yo.adm and p.company_id = yo.emp and p.estado = 'enviado'
    union all
    select jsonb_build_object('tipo', 'acuerdo', 'grupo', 'Acuerdos', 'id', a.id, 'titulo',
             case a.tipo when 'plan_pago' then 'Aprobar plan de pago' when 'gestion_google' then 'Aprobar gestión de ficha de Google' else 'Aprobar bonificación de royalty' end,
             'texto', concat_ws(' · ', nullif(a.franquiciado ->> 'sociedad', ''), nullif(a.local_nombre, '')),
             'de', persona_nombre(a.company_id, a.propuesto_por), 'desde', coalesce(a.propuesto_at, a.created_at), 'enlace', 'acuerdos.html?id=' || a.id)
      from yo, acuerdos a where a.company_id = yo.emp and a.estado = 'pendiente' and lower(a.aprobador) = yo.mail
    union all
    select jsonb_build_object('tipo', 'salon', 'grupo', 'Salones', 'id', p.id,
             'titulo', case p.tipo when 'alta' then 'Aprobar alta de salón' when 'apertura' then 'Aprobar apertura de salón' else 'Aprobar cierre de salón' end,
             'texto', concat_ws(' · ', coalesce(l.nombre, p.datos ->> 'nombre'), to_char(p.fecha, 'DD/MM/YYYY'), p.motivo),
             'de', persona_nombre(p.company_id, p.pedida_por), 'desde', p.created_at,
             'enlace', case when p.local_id is null then 'index.html#maestro-agenda' else 'index.html#local-' || p.local_id end)
      from yo, local_peticiones p left join locales l on l.id = p.local_id
     where yo.adm and p.company_id = yo.emp and p.estado = 'pendiente'
    union all
    select jsonb_build_object('tipo', 'equipo', 'grupo', 'Equipo', 'id', p.id, 'titulo', 'Aprobar: ' || c.nombre, 'texto', p.titulo,
             'de', persona_nombre(p.company_id, p.pide_email), 'desde', p.updated_at, 'enlace', public.com_enlace(p.space_id, 'q', p.id))
      from yo, com_peticiones p join com_circuitos c on c.id = p.circuito_id
     where p.company_id = yo.emp and p.estado = 'pedida' and yo.mail in (select public.com_aprobadores(p.circuito_id))
    union all
    select jsonb_build_object('tipo', 'validacion', 'grupo', 'Equipo', 'id', p.id, 'titulo', 'Validar: ' || p.titulo, 'texto', 'Apruébalo o pide cambios',
             'de', persona_nombre(p.company_id, p.autor_email), 'desde', coalesce(p.enviada_at, p.created_at), 'enlace', public.com_enlace(p.space_id, 'p', p.id))
      from yo, com_publicaciones p join com_destinatarios d on d.pub_id = p.id
     where p.company_id = yo.emp and p.tipo = 'validacion' and p.estado = 'enviada' and lower(d.email) = yo.mail and d.respondido_at is null
    union all
    select jsonb_build_object('tipo', 'resena', 'grupo', 'Reseñas', 'id', k.id,
             'titulo', case k.estado when 'propuesta' then 'Revisar y publicar la respuesta a una reseña' else 'Responder una reseña' end,
             'texto', concat_ws(' · ', l.nombre, nullif(left(k.propuesta, 120), '')),
             'de', persona_nombre(k.company_id, case k.estado when 'propuesta' then k.propuesta_por else k.pedido_por end),
             'desde', k.asignado_at, 'enlace', './#resenas-propios')
      from yo, google_casos k left join locales l on l.id = k.local_id
     where k.company_id = yo.emp and lower(k.asignado_email) = yo.mail
       and (k.estado = 'propuesta' or (k.estado = 'pedido' and coalesce(k.pedido_por, k.propuesta_por) is not null))
    union all
    select jsonb_build_object('tipo', 'publicacion', 'grupo', 'Reseñas', 'id', g.id, 'titulo', 'Aprobar publicación en Google',
             'texto', coalesce(nullif(g.titulo, ''), left(g.texto, 120)), 'de', persona_nombre(g.company_id, g.created_by), 'desde', g.created_at, 'enlace', './#resenas')
      from yo, google_posts g where g.company_id = yo.emp and g.estado = 'pendiente' and public.google_marketing_de(g.company_id) = yo.mail
    union all
    select jsonb_build_object('tipo', 'ia', 'grupo', 'Permisos', 'id', q.id, 'titulo', 'Aprobar saldo de IA',
             'texto', concat_ws(' · ', public.aviso_eur(q.importe_eur), nullif(q.nota, '')),
             'de', persona_nombre(q.company_id, q.solicitado_por), 'desde', q.created_at, 'enlace', 'mi.html#ia')
      from yo, ia_solicitudes q where yo.adm and q.company_id = yo.emp and q.tipo = 'solicitud' and q.estado = 'pendiente'
    union all
    select jsonb_build_object('tipo', 'descarga', 'grupo', 'Permisos', 'id', p.id, 'titulo', 'Permiso para descargar', 'texto', p.nombre || ' · ' || p.motivo,
             'de', persona_nombre(p.company_id, p.email), 'desde', p.created_at, 'enlace', 'seguridad.html')
      from yo, descarga_peticiones p where yo.adm and p.company_id = yo.emp and p.estado = 'pendiente'
    union all
    -- peticiones del portal del franquiciado (y las demás del motor común) que esperan su respuesta
    select t from yo, lateral public.tk_pendientes(yo.emp, yo.mail) t) s $$;

-- ============ tarea programada ============
-- Cada minuto se llama a la función «portal-franquiciado» (tick): invitaciones, cola de correos, repaso de plazos y limpieza.
-- En un servidor propio, el mismo tick lo llama cualquier programador con ese secreto.
insert into public.pf_ajustes (clave, valor) values ('cron_secret', encode(extensions.gen_random_bytes(32), 'hex')) on conflict (clave) do nothing;
create or replace function public.pf_tick_llamar() returns bigint
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  select valor into u from pf_ajustes where clave = 'funcion_url';
  select valor into s from pf_ajustes where clave = 'cron_secret';
  return net.http_post(url := coalesce(u, 'https://bijxbyoahhbvvegvwrlu.supabase.co/functions/v1/portal-franquiciado'),
    body := jsonb_build_object('action', 'tick'), headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', s), timeout_milliseconds := 55000);
end $$;

-- ============ permisos ============
do $$ declare f record; begin
  for f in select p.oid::regprocedure s, p.proname n from pg_proc p join pg_namespace x on x.oid = p.pronamespace where x.nspname = 'public' and p.proname like 'pf\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    execute format('grant execute on function %s to service_role', f.s);
    if f.n in ('pf_publica', 'pf_equipo_contenidos', 'pf_contenido_guardar', 'pf_contenido_estado', 'pf_marca_guardar', 'pf_accesos', 'pf_usuario_crear', 'pf_usuario_accion',
               'pf_remitente', 'pf_remitente_guardar') then
      execute format('grant execute on function %s to authenticated', f.s);
    end if;
  end loop;
end $$;
revoke all on function public.archivo_puede(text, text), public.mis_pendientes() from public, anon;

insert into public.pf_marcas (company_id, marca)
  select distinct l.company_id, l.marca from public.locales l join public.local_etapas e on e.local_id = l.id and e.hasta is null and e.modelo = 'franquicia'
   where coalesce(l.marca, '') <> '' and l.company_id = 'provalliance' on conflict do nothing;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'portal-tick';
    perform cron.schedule('portal-tick', '* * * * *', 'select public.pf_tick_llamar()');
  end if;
end $$;
