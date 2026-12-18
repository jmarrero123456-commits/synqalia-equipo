-- Comunicaciones de equipo (18/12/2026)
-- Pestaña «Comunicaciones» en cada grupo de trabajo: comunicados con acuse de lectura («leído» / «Entendido»),
-- encuestas, validaciones de documentos con versiones, peticiones con aprobación (circuitos) y registro.
-- El chat del equipo es el chat por grupo de trabajo que ya existe (chats.space_id).
-- Cola genérica de trabajos en segundo plano (public.trabajos), compartida con «Firmar planes de pago y bonificaciones».
--
-- Arquitectura portable: SQL estándar de PostgreSQL (tablas, funciones plpgsql, disparadores). Toda escritura pasa por
-- funciones que comprueban empresa y grupo; además hay RLS. Dependencias externas: me_email(), app_empresa_actual(),
-- is_admin() (ya portables) y pg_cron para lanzar com_tick() cada 5 min (pg_cron existe también en AWS RDS; cualquier
-- programador de tareas puede llamar «select public.com_tick()»). Los archivos van por lib/storage (bucket privado
-- «comunicaciones», enlaces firmados). Solo añade: no borra ni cambia datos existentes.

-- 0) Empresa en grupos de trabajo y en el chat (regla 2 de portabilidad: company_id en cada tabla con datos de cliente)
alter table public.spaces add column if not exists company_id text;
update public.spaces set company_id = 'provalliance' where company_id is null;
alter table public.spaces alter column company_id set default coalesce(public.app_empresa_actual(), 'provalliance');
alter table public.spaces alter column company_id set not null;

alter table public.chats add column if not exists company_id text;
update public.chats set company_id = 'provalliance' where company_id is null;
alter table public.chats alter column company_id set default coalesce(public.app_empresa_actual(), 'provalliance');
alter table public.chats alter column company_id set not null;
alter table public.chat_members add column if not exists company_id text;
update public.chat_members set company_id = 'provalliance' where company_id is null;
alter table public.chat_members alter column company_id set default coalesce(public.app_empresa_actual(), 'provalliance');
alter table public.chat_members alter column company_id set not null;
alter table public.chat_messages add column if not exists company_id text;
update public.chat_messages set company_id = 'provalliance' where company_id is null;
alter table public.chat_messages alter column company_id set default coalesce(public.app_empresa_actual(), 'provalliance');
alter table public.chat_messages alter column company_id set not null;

-- Responsable del grupo: puede enviar comunicados, encuestas y validaciones y aprobar peticiones (además de los administradores)
alter table public.space_members add column if not exists rol text not null default 'miembro';
alter table public.space_members drop constraint if exists space_members_rol_check;
alter table public.space_members add constraint space_members_rol_check check (rol in ('miembro', 'responsable'));

-- Avisos: nuevo tipo «comunicado»
alter table public.avisos drop constraint if exists avisos_tipo_check;
alter table public.avisos add constraint avisos_tipo_check
  check (tipo in ('mencion', 'tablero', 'respuesta', 'decision', 'peticion', 'comunicado'));

-- 1) Tablas
create table if not exists public.com_publicaciones (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  space_id      text not null references public.spaces(id) on delete cascade,
  tipo          text not null check (tipo in ('comunicado', 'encuesta', 'validacion')),
  titulo        text not null check (length(titulo) between 1 and 200),
  cuerpo        text not null default '' check (length(cuerpo) <= 12000),
  autor_email   text not null,
  estado        text not null default 'enviada' check (estado in ('programada', 'enviada', 'cerrada', 'validada', 'cancelada')),
  pide_entendido boolean not null default false,
  recordar_h    integer check (recordar_h is null or recordar_h between 1 and 720),
  fijado_hasta  timestamptz,
  modo          text check (modo is null or modo in ('una', 'varias', 'puntuar', 'libre')),
  anonima       boolean not null default false,
  cierra_at     timestamptz,
  programada_at timestamptz,
  enviada_at    timestamptz,
  cerrada_at    timestamptz,
  resultado     text,
  version       integer not null default 1,
  local_id      bigint,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists com_pub_space_idx on public.com_publicaciones (company_id, space_id, created_at desc);

create table if not exists public.com_destinatarios (
  pub_id        bigint not null references public.com_publicaciones(id) on delete cascade,
  email         text not null,
  company_id    text not null,
  entregado_at  timestamptz,
  leido_at      timestamptz,
  entendido_at  timestamptz,
  respondido_at timestamptz,
  recordado_at  timestamptz,
  primary key (pub_id, email)
);
create index if not exists com_dest_email_idx on public.com_destinatarios (lower(email), pub_id);

create table if not exists public.com_opciones (
  id         bigint generated always as identity primary key,
  pub_id     bigint not null references public.com_publicaciones(id) on delete cascade,
  company_id text not null,
  orden      integer not null default 0,
  texto      text not null check (length(texto) between 1 and 300)
);
create index if not exists com_opc_pub_idx on public.com_opciones (pub_id, orden);

-- En una encuesta anónima el voto se guarda sin email; solo se marca «respondido» en destinatarios.
create table if not exists public.com_votos (
  id         bigint generated always as identity primary key,
  pub_id     bigint not null references public.com_publicaciones(id) on delete cascade,
  company_id text not null,
  opcion_id  bigint references public.com_opciones(id) on delete cascade,
  email      text,
  valor      integer check (valor is null or valor between 1 and 5),
  texto      text check (texto is null or length(texto) <= 4000),
  created_at timestamptz not null default now()
);
create index if not exists com_votos_pub_idx on public.com_votos (pub_id);

create table if not exists public.com_decisiones (
  id         bigint generated always as identity primary key,
  pub_id     bigint not null references public.com_publicaciones(id) on delete cascade,
  company_id text not null,
  version    integer not null,
  email      text not null,
  decision   text not null check (decision in ('aprueba', 'cambios')),
  comentario text check (comentario is null or length(comentario) <= 4000),
  created_at timestamptz not null default now(),
  unique (pub_id, version, email)
);

-- Respuestas a un comunicado: privadas entre quien responde y quien lo envió
create table if not exists public.com_respuestas (
  id         bigint generated always as identity primary key,
  pub_id     bigint not null references public.com_publicaciones(id) on delete cascade,
  company_id text not null,
  email      text not null,
  texto      text not null check (length(texto) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists com_resp_pub_idx on public.com_respuestas (pub_id, created_at);

-- Circuitos de peticiones con aprobación (uno por tipo y grupo)
create table if not exists public.com_circuitos (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  space_id    text not null references public.spaces(id) on delete cascade,
  clave       text not null check (clave ~ '^[a-z0-9_]{2,40}$'),
  nombre      text not null check (length(nombre) between 1 and 120),
  formulario  jsonb not null default '[]'::jsonb,   -- [{key, label, tipo: texto|numero|fecha|largo, req}]
  aprobador   text not null default 'responsable',  -- email o «responsable» (responsables del grupo; si no hay, administradores)
  ejecutor    text,                                  -- email de quien lo hace tras aprobarse (tarea en Mi trabajo)
  al_aprobar  text,                                  -- clave de acción para la cola (p. ej. 'acuerdos.generar_y_firmar'); sin ella, tarea al ejecutor
  al_rechazar text,
  al_devolver text,
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (space_id, clave)
);

create table if not exists public.com_peticiones (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  space_id      text not null references public.spaces(id) on delete cascade,
  circuito_id   bigint not null references public.com_circuitos(id),
  titulo        text not null check (length(titulo) between 1 and 200),
  datos         jsonb not null default '{}'::jsonb,
  pide_email    text not null,
  objeto_tipo   text,
  objeto_id     text,
  estado        text not null default 'pedida' check (estado in ('pedida', 'aprobada', 'rechazada', 'devuelta', 'hecha', 'cancelada')),
  version       integer not null default 1,
  decide_email  text,
  decidida_at   timestamptz,
  comentario    text,
  ejecutor_email text,
  tarea_id      text,
  hecha_at      timestamptz,
  nota_hecha    text,
  local_id      bigint,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists com_pet_space_idx on public.com_peticiones (company_id, space_id, created_at desc);
create index if not exists com_pet_obj_idx on public.com_peticiones (objeto_tipo, objeto_id);

-- Archivos de comunicados, validaciones (por versión) y peticiones. ref = «sq:comunicaciones/…» (lib/storage)
create table if not exists public.com_archivos (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  space_id    text not null references public.spaces(id) on delete cascade,
  pub_id      bigint references public.com_publicaciones(id) on delete cascade,
  peticion_id bigint references public.com_peticiones(id) on delete cascade,
  version     integer not null default 1,
  ref         text not null check (ref like 'sq:comunicaciones/%'),
  nombre      text not null,
  tamano      bigint,
  tipo_mime   text,
  subido_por  text not null,
  created_at  timestamptz not null default now(),
  check (pub_id is not null or peticion_id is not null)
);
create index if not exists com_arch_pub_idx on public.com_archivos (pub_id, version);
create index if not exists com_arch_pet_idx on public.com_archivos (peticion_id, version);

-- Registro de todo lo que pasa (lo que se ve en «Registro»). Lo escriben solo las funciones.
create table if not exists public.com_eventos (
  id         bigint generated always as identity primary key,
  company_id text not null,
  space_id   text not null,
  objeto     text not null check (objeto in ('publicacion', 'peticion', 'circuito', 'grupo')),
  objeto_id  bigint,
  accion     text not null,
  email      text not null,
  detalle    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists com_ev_space_idx on public.com_eventos (company_id, space_id, created_at desc);
create index if not exists com_ev_obj_idx on public.com_eventos (objeto, objeto_id, created_at);

-- Cola genérica de trabajos en segundo plano (misma forma que acuerda el hilo de acuerdos; «if not exists» para no chocar)
create table if not exists public.trabajos (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  tipo          text not null,
  payload       jsonb not null default '{}'::jsonb,
  estado        text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'hecho', 'error')),
  intentos      integer not null default 0,
  programado_at timestamptz not null default now(),
  error         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists trabajos_pend_idx on public.trabajos (estado, programado_at);
alter table public.trabajos enable row level security;  -- sin políticas: solo funciones y service_role

do $$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'trabajo_encolar') then
    execute $f$
      create function public.trabajo_encolar(p_company text, p_tipo text, p_payload jsonb) returns bigint
      language sql security definer set search_path = public as $q$
        insert into trabajos(company_id, tipo, payload) values (p_company, p_tipo, coalesce(p_payload, '{}'::jsonb)) returning id
      $q$;
    $f$;
    execute 'revoke all on function public.trabajo_encolar(text, text, jsonb) from public';
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute 'revoke all on function public.trabajo_encolar(text, text, jsonb) from anon, authenticated';
    end if;
  end if;
end $$;

-- 2) Ayudas
create or replace function public.com_space_company(p_space text) returns text
language sql stable security definer set search_path = public as $$
  select company_id from spaces where id = p_space
$$;

-- ¿Puedo enviar y gestionar en este grupo? (administrador de la empresa o responsable del grupo)
create or replace function public.com_es_responsable(p_space text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.com_space_company(p_space) = public.app_empresa_actual()
     and (public.is_admin()
          or exists (select 1 from space_members where space_id = p_space and lower(email) = public.me_email() and rol = 'responsable'))
$$;

create or replace function public.com_en_grupo(p_space text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.com_space_company(p_space) = public.app_empresa_actual() and public.can_space(p_space)
$$;

create or replace function public.com_nombre(p_email text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select name from members where lower(email) = lower(p_email) limit 1), p_email)
$$;

create or replace function public.com_evento(p_space text, p_objeto text, p_id bigint, p_accion text, p_detalle jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_co text := public.com_space_company(p_space);
begin
  insert into com_eventos(company_id, space_id, objeto, objeto_id, accion, email, detalle)
  values (v_co, p_space, p_objeto, p_id, p_accion, coalesce(nullif(public.me_email(), ''), 'synqalia'), coalesce(p_detalle, '{}'::jsonb));
  insert into audit_log(company_id, owner, accion, detalle)
  values (v_co, auth.uid(), 'comunicaciones.' || p_accion,
          jsonb_build_object('space', p_space, 'objeto', p_objeto, 'id', p_id, 'email', public.me_email()) || coalesce(p_detalle, '{}'::jsonb));
end $$;

create or replace function public.com_enlace(p_space text, p_sec text, p_id bigint) returns text
language sql immutable as $$
  select './?z=equipo#com-' || p_space || '~' || p_sec || coalesce('~' || p_id, '')
$$;

-- Ids visibles para la persona (para RLS sin llamar a funciones fila a fila)
create or replace function public.com_mis_pubs() returns setof bigint
language sql stable security definer set search_path = public as $$
  select p.id from com_publicaciones p
   where p.company_id = public.app_empresa_actual()
     and (lower(p.autor_email) = public.me_email()
          or public.is_admin()
          or p.space_id in (select space_id from space_members where lower(email) = public.me_email() and rol = 'responsable')
          or (p.estado <> 'programada' and exists (select 1 from com_destinatarios d where d.pub_id = p.id and lower(d.email) = public.me_email())))
$$;
create or replace function public.com_mis_peticiones() returns setof bigint
language sql stable security definer set search_path = public as $$
  select x.id from com_peticiones x
   where x.company_id = public.app_empresa_actual()
     and (lower(x.pide_email) = public.me_email() or lower(coalesce(x.ejecutor_email, '')) = public.me_email() or public.is_admin()
          or x.space_id in (select space_id from space_members where lower(email) = public.me_email() and rol = 'responsable'))
$$;

-- 3) RLS: lectura limitada; escritura solo por funciones
alter table public.com_publicaciones enable row level security;
alter table public.com_destinatarios enable row level security;
alter table public.com_opciones enable row level security;
alter table public.com_votos enable row level security;
alter table public.com_decisiones enable row level security;
alter table public.com_respuestas enable row level security;
alter table public.com_circuitos enable row level security;
alter table public.com_peticiones enable row level security;
alter table public.com_archivos enable row level security;
alter table public.com_eventos enable row level security;

drop policy if exists com_pub_read on public.com_publicaciones;
create policy com_pub_read on public.com_publicaciones for select using (id in (select public.com_mis_pubs()));
drop policy if exists com_dest_read on public.com_destinatarios;
create policy com_dest_read on public.com_destinatarios for select using (pub_id in (select public.com_mis_pubs()));
drop policy if exists com_opc_read on public.com_opciones;
create policy com_opc_read on public.com_opciones for select using (pub_id in (select public.com_mis_pubs()));
drop policy if exists com_dec_read on public.com_decisiones;
create policy com_dec_read on public.com_decisiones for select using (lower(email) = public.me_email());
drop policy if exists com_resp_read on public.com_respuestas;
create policy com_resp_read on public.com_respuestas for select using (lower(email) = public.me_email());
drop policy if exists com_circ_read on public.com_circuitos;
create policy com_circ_read on public.com_circuitos for select using (company_id = public.app_empresa_actual() and space_id in (select space_id from space_members where lower(email) = public.me_email() union select id from spaces where public.is_admin()));
drop policy if exists com_pet_read on public.com_peticiones;
create policy com_pet_read on public.com_peticiones for select using (id in (select public.com_mis_peticiones()));
drop policy if exists com_arch_read on public.com_archivos;
create policy com_arch_read on public.com_archivos for select using (pub_id in (select public.com_mis_pubs()) or peticion_id in (select public.com_mis_peticiones()));
-- com_votos y com_eventos: sin lectura directa (se leen por com_detalle / com_registro)

-- Archivos: bucket privado «comunicaciones», ruta <empresa>/<grupo>/<marca>-<nombre>. Leer: quien está en el grupo.
insert into storage.buckets (id, name, public, file_size_limit)
values ('comunicaciones', 'comunicaciones', false, 52428800)
on conflict (id) do nothing;
drop policy if exists com_files_read on storage.objects;
create policy com_files_read on storage.objects for select to authenticated
  using (bucket_id = 'comunicaciones' and split_part(name, '/', 1) = public.app_empresa_actual() and public.can_space(split_part(name, '/', 2)));
drop policy if exists com_files_upload on storage.objects;
create policy com_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'comunicaciones' and split_part(name, '/', 1) = public.app_empresa_actual() and public.can_space(split_part(name, '/', 2)));

-- 4) Publicar (comunicado, encuesta o validación)
-- p: {space_id, tipo, titulo, cuerpo, emails[] (vacío = todo el grupo), pide_entendido, recordar_h, fijado_hasta,
--     modo, anonima, opciones[] (textos), cierra_at, programada_at, local_id, archivos[] ({ref,nombre,tamano,tipo_mime})}
create or replace function public.com_publicar(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  me text := public.me_email(); v_space text := p->>'space_id'; v_co text; v_id bigint; v_tipo text := coalesce(p->>'tipo', 'comunicado');
  v_prog timestamptz := nullif(p->>'programada_at', '')::timestamptz; a jsonb; o text; i int := 0;
begin
  if not public.com_es_responsable(v_space) then raise exception 'Solo los responsables del grupo pueden enviar'; end if;
  v_co := public.com_space_company(v_space);
  if v_tipo = 'encuesta' and coalesce(p->>'modo', 'una') in ('una', 'varias') and jsonb_array_length(coalesce(p->'opciones', '[]'::jsonb)) < 2 then
    raise exception 'Una encuesta necesita al menos dos opciones';
  end if;
  insert into com_publicaciones(company_id, space_id, tipo, titulo, cuerpo, autor_email, estado, pide_entendido, recordar_h, fijado_hasta,
      modo, anonima, cierra_at, programada_at, local_id)
  values (v_co, v_space, v_tipo, btrim(p->>'titulo'), coalesce(p->>'cuerpo', ''), me,
      case when v_prog is not null and v_prog > now() then 'programada' else 'enviada' end,
      coalesce((p->>'pide_entendido')::boolean, false), nullif(p->>'recordar_h', '')::int, nullif(p->>'fijado_hasta', '')::timestamptz,
      case when v_tipo = 'encuesta' then coalesce(p->>'modo', 'una') end, coalesce((p->>'anonima')::boolean, false),
      nullif(p->>'cierra_at', '')::timestamptz, v_prog, nullif(p->>'local_id', '')::bigint)
  returning id into v_id;
  for o in select jsonb_array_elements_text(coalesce(p->'opciones', '[]'::jsonb)) loop
    if btrim(o) <> '' then i := i + 1; insert into com_opciones(pub_id, company_id, orden, texto) values (v_id, v_co, i, left(btrim(o), 300)); end if;
  end loop;
  for a in select * from jsonb_array_elements(coalesce(p->'archivos', '[]'::jsonb)) loop
    if (a->>'ref') like 'sq:comunicaciones/' || v_co || '/' || v_space || '/%' then
      insert into com_archivos(company_id, space_id, pub_id, version, ref, nombre, tamano, tipo_mime, subido_por)
      values (v_co, v_space, v_id, 1, a->>'ref', coalesce(a->>'nombre', 'archivo'), nullif(a->>'tamano', '')::bigint, a->>'tipo_mime', me);
    end if;
  end loop;
  -- destinatarios: los elegidos (que estén en el grupo) o todo el grupo; nunca quien lo envía
  insert into com_destinatarios(pub_id, email, company_id)
  select v_id, lower(sm.email), v_co from space_members sm
   where sm.space_id = v_space and lower(sm.email) <> me
     and (jsonb_array_length(coalesce(p->'emails', '[]'::jsonb)) = 0
          or lower(sm.email) in (select lower(x) from jsonb_array_elements_text(p->'emails') x))
  on conflict do nothing;
  perform public.com_evento(v_space, 'publicacion', v_id, case when v_prog > now() then 'programar' else 'enviar' end,
    jsonb_build_object('tipo', v_tipo, 'titulo', p->>'titulo', 'destinatarios', (select count(*) from com_destinatarios where pub_id = v_id)));
  if not (v_prog is not null and v_prog > now()) then perform public.com_entregar(v_id); end if;
  return v_id;
end $$;

-- Entregar: marca la hora de envío y crea los avisos (campana + Inicio). Interna.
create or replace function public.com_entregar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare p com_publicaciones; d record; tit text;
begin
  select * into p from com_publicaciones where id = p_id;
  if p.id is null then return; end if;
  update com_publicaciones set estado = 'enviada', enviada_at = coalesce(enviada_at, now()), updated_at = now() where id = p_id;
  tit := case p.tipo when 'encuesta' then 'Encuesta: ' when 'validacion' then 'Para validar: ' else '' end || p.titulo;
  for d in select email from com_destinatarios where pub_id = p_id loop
    update com_destinatarios set entregado_at = coalesce(entregado_at, now()) where pub_id = p_id and email = d.email;
    perform public.aviso_crear(d.email, 'comunicado', tit,
      case when p.tipo = 'comunicado' and p.pide_entendido then 'Pide que confirmes «Entendido»'
           when p.tipo = 'encuesta' then coalesce('Cierra ' || to_char(p.cierra_at at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), 'Responde cuando puedas')
           when p.tipo = 'validacion' then 'Apruébalo o pide cambios'
           else left(regexp_replace(p.cuerpo, '\s+', ' ', 'g'), 140) end,
      public.com_enlace(p.space_id, 'p', p_id), p.autor_email, null, null, p.company_id);
  end loop;
end $$;
revoke all on function public.com_entregar(bigint) from public;

-- Leído / Entendido / Responder
create or replace function public.com_leer(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update com_destinatarios set leido_at = now(), entregado_at = coalesce(entregado_at, now())
   where pub_id = p_id and lower(email) = public.me_email() and leido_at is null
     and company_id = public.app_empresa_actual();
  get diagnostics n = row_count;
  if n > 0 then
    -- «Ver como» es solo lectura: me_email() es la persona vista, pero sq_pre_request bloquea escrituras
    update avisos set read_at = now() where lower(email) = public.me_email() and read_at is null and enlace like '%~p~' || p_id;
  end if;
end $$;

create or replace function public.com_entendido(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_space text;
begin
  update com_destinatarios set entendido_at = coalesce(entendido_at, now()), leido_at = coalesce(leido_at, now())
   where pub_id = p_id and lower(email) = public.me_email() and company_id = public.app_empresa_actual();
  if not found then raise exception 'No eres destinatario de este comunicado'; end if;
  select space_id into v_space from com_publicaciones where id = p_id;
  perform public.com_evento(v_space, 'publicacion', p_id, 'entendido');
end $$;

create or replace function public.com_responder(p_id bigint, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare p com_publicaciones; me text := public.me_email();
begin
  select * into p from com_publicaciones where id = p_id and company_id = public.app_empresa_actual();
  if p.id is null or not exists (select 1 from com_destinatarios where pub_id = p_id and lower(email) = me) then
    raise exception 'No puedes responder a este comunicado';
  end if;
  if coalesce(btrim(p_texto), '') = '' then raise exception 'Escribe la respuesta'; end if;
  insert into com_respuestas(pub_id, company_id, email, texto) values (p_id, p.company_id, me, left(btrim(p_texto), 4000));
  update com_destinatarios set respondido_at = now(), leido_at = coalesce(leido_at, now()) where pub_id = p_id and lower(email) = me;
  perform public.aviso_crear(p.autor_email, 'respuesta', 'Respuesta a «' || p.titulo || '»', left(btrim(p_texto), 160),
    public.com_enlace(p.space_id, 'p', p_id), me, null, null, p.company_id);
  perform public.com_evento(p.space_id, 'publicacion', p_id, 'responder');
end $$;

-- Votar en una encuesta. p_opciones: ids (una o varias); p_valor 1–5 (puntuar); p_texto (libre)
create or replace function public.com_votar(p_id bigint, p_opciones bigint[], p_valor int, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare p com_publicaciones; me text := public.me_email(); d com_destinatarios; o bigint;
begin
  select * into p from com_publicaciones where id = p_id and tipo = 'encuesta' and company_id = public.app_empresa_actual();
  select * into d from com_destinatarios where pub_id = p_id and lower(email) = me;
  if p.id is null or d.pub_id is null then raise exception 'No estás en esta encuesta'; end if;
  if p.estado <> 'enviada' or (p.cierra_at is not null and p.cierra_at < now()) then raise exception 'La encuesta está cerrada'; end if;
  if p.anonima and d.respondido_at is not null then raise exception 'Ya has respondido (encuesta anónima)'; end if;
  if p.modo in ('una', 'varias') then
    if coalesce(array_length(p_opciones, 1), 0) = 0 then raise exception 'Elige una opción'; end if;
    if p.modo = 'una' and array_length(p_opciones, 1) > 1 then raise exception 'Solo una opción'; end if;
    if exists (select 1 from unnest(p_opciones) x where x not in (select id from com_opciones where pub_id = p_id)) then raise exception 'Opción no válida'; end if;
  elsif p.modo = 'puntuar' and (p_valor is null or p_valor not between 1 and 5) then raise exception 'Puntúa de 1 a 5';
  elsif p.modo = 'libre' and coalesce(btrim(p_texto), '') = '' then raise exception 'Escribe tu respuesta';
  end if;
  if not p.anonima then delete from com_votos where pub_id = p_id and lower(email) = me; end if;
  if p.modo in ('una', 'varias') then
    foreach o in array p_opciones loop
      insert into com_votos(pub_id, company_id, opcion_id, email) values (p_id, p.company_id, o, case when p.anonima then null else me end);
    end loop;
  else
    insert into com_votos(pub_id, company_id, email, valor, texto)
    values (p_id, p.company_id, case when p.anonima then null else me end, case when p.modo = 'puntuar' then p_valor end,
            case when p.modo = 'libre' then left(btrim(p_texto), 4000) end);
  end if;
  update com_destinatarios set respondido_at = now(), leido_at = coalesce(leido_at, now()) where pub_id = p_id and lower(email) = me;
  perform public.com_evento(p.space_id, 'publicacion', p_id, 'votar', case when p.anonima then '{}'::jsonb else jsonb_build_object('opciones', p_opciones, 'valor', p_valor) end);
end $$;

-- Validar un documento: aprueba o pide cambios (sobre la versión actual)
create or replace function public.com_decidir(p_id bigint, p_decision text, p_comentario text) returns void
language plpgsql security definer set search_path = public as $$
declare p com_publicaciones; me text := public.me_email();
begin
  select * into p from com_publicaciones where id = p_id and tipo = 'validacion' and company_id = public.app_empresa_actual();
  if p.id is null or not exists (select 1 from com_destinatarios where pub_id = p_id and lower(email) = me) then raise exception 'No te han pedido validar esto'; end if;
  if p.estado <> 'enviada' then raise exception 'Esta validación ya está cerrada'; end if;
  if p_decision not in ('aprueba', 'cambios') then raise exception 'Decisión no válida'; end if;
  if p_decision = 'cambios' and coalesce(btrim(p_comentario), '') = '' then raise exception 'Di qué cambios pides'; end if;
  insert into com_decisiones(pub_id, company_id, version, email, decision, comentario)
  values (p_id, p.company_id, p.version, me, p_decision, nullif(btrim(p_comentario), ''))
  on conflict (pub_id, version, email) do update set decision = excluded.decision, comentario = excluded.comentario, created_at = now();
  update com_destinatarios set respondido_at = now(), leido_at = coalesce(leido_at, now()) where pub_id = p_id and lower(email) = me;
  if p_decision = 'cambios' then
    perform public.aviso_crear(p.autor_email, 'respuesta', 'Piden cambios en «' || p.titulo || '»', public.com_nombre(me) || ': ' || left(p_comentario, 140),
      public.com_enlace(p.space_id, 'p', p_id), me, null, null, p.company_id);
  end if;
  perform public.com_evento(p.space_id, 'publicacion', p_id, 'validar', jsonb_build_object('decision', p_decision, 'version', p.version, 'comentario', p_comentario));
end $$;

-- Nueva versión de un documento a validar: se piden de nuevo las aprobaciones (las anteriores quedan guardadas)
create or replace function public.com_nueva_version(p_id bigint, p_archivo jsonb, p_nota text) returns integer
language plpgsql security definer set search_path = public as $$
declare p com_publicaciones; v int;
begin
  select * into p from com_publicaciones where id = p_id and tipo = 'validacion';
  if p.id is null or not public.com_es_responsable(p.space_id) then raise exception 'No autorizado'; end if;
  if p.estado <> 'enviada' then raise exception 'Esta validación ya está cerrada'; end if;
  v := p.version + 1;
  update com_publicaciones set version = v, cuerpo = case when coalesce(btrim(p_nota), '') <> '' then p.cuerpo || E'\n\nVersión ' || v || ': ' || btrim(p_nota) else p.cuerpo end, updated_at = now() where id = p_id;
  if (p_archivo->>'ref') like 'sq:comunicaciones/' || p.company_id || '/' || p.space_id || '/%' then
    insert into com_archivos(company_id, space_id, pub_id, version, ref, nombre, tamano, tipo_mime, subido_por)
    values (p.company_id, p.space_id, p_id, v, p_archivo->>'ref', coalesce(p_archivo->>'nombre', 'archivo'), nullif(p_archivo->>'tamano', '')::bigint, p_archivo->>'tipo_mime', public.me_email());
  end if;
  update com_destinatarios set respondido_at = null, leido_at = null, recordado_at = null where pub_id = p_id;
  perform public.com_evento(p.space_id, 'publicacion', p_id, 'nueva_version', jsonb_build_object('version', v, 'nota', p_nota));
  perform public.com_entregar(p_id);
  return v;
end $$;

-- Cerrar encuesta / dar por validado / cancelar
create or replace function public.com_cerrar(p_id bigint, p_estado text, p_resultado text) returns void
language plpgsql security definer set search_path = public as $$
declare p com_publicaciones;
begin
  select * into p from com_publicaciones where id = p_id;
  if p.id is null or not public.com_es_responsable(p.space_id) then raise exception 'No autorizado'; end if;
  if p_estado not in ('cerrada', 'validada', 'cancelada') then raise exception 'Estado no válido'; end if;
  update com_publicaciones set estado = p_estado, cerrada_at = now(), resultado = nullif(btrim(p_resultado), ''), updated_at = now() where id = p_id;
  perform public.com_evento(p.space_id, 'publicacion', p_id, p_estado, jsonb_build_object('resultado', p_resultado));
end $$;

-- Recordar a quien falta (no lo ha abierto, no ha confirmado o no ha respondido según el tipo)
create or replace function public.com_recordar(p_id bigint) returns integer
language plpgsql security definer set search_path = public as $$
declare p com_publicaciones; n int;
begin
  select * into p from com_publicaciones where id = p_id;
  if p.id is null or not public.com_es_responsable(p.space_id) then raise exception 'No autorizado'; end if;
  n := public.com_recordar_int(p_id);
  perform public.com_evento(p.space_id, 'publicacion', p_id, 'recordar', jsonb_build_object('personas', n));
  return n;
end $$;
create or replace function public.com_recordar_int(p_id bigint) returns integer
language plpgsql security definer set search_path = public as $$
declare p com_publicaciones; d record; n int := 0;
begin
  select * into p from com_publicaciones where id = p_id;
  if p.id is null or p.estado <> 'enviada' then return 0; end if;
  for d in select email from com_destinatarios
            where pub_id = p_id
              and case when p.tipo = 'comunicado' then (case when p.pide_entendido then entendido_at is null else leido_at is null end)
                       else respondido_at is null end loop
    perform public.aviso_crear(d.email, 'comunicado', 'Recordatorio: ' || p.titulo,
      case p.tipo when 'encuesta' then 'Aún no has respondido' when 'validacion' then 'Aún no lo has validado'
                  else case when p.pide_entendido then 'Confirma que lo has leído' else 'Aún no lo has abierto' end end,
      public.com_enlace(p.space_id, 'p', p_id), p.autor_email, null, null, p.company_id);
    update com_destinatarios set recordado_at = now() where pub_id = p_id and email = d.email;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.com_recordar_int(bigint) from public;

-- 5) Lecturas
-- Lista de un grupo: lo que la persona puede ver, con recuentos y su propio estado
create or replace function public.com_lista(p_space text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := public.me_email(); resp boolean := public.com_es_responsable(p_space);
begin
  if not public.com_en_grupo(p_space) then raise exception 'No autorizado'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'orden')::timestamptz desc) from (
    select jsonb_build_object(
      'id', p.id, 'tipo', p.tipo, 'titulo', p.titulo, 'cuerpo', left(p.cuerpo, 400), 'autor', p.autor_email, 'autor_nombre', public.com_nombre(p.autor_email),
      'estado', p.estado, 'pide_entendido', p.pide_entendido, 'modo', p.modo, 'anonima', p.anonima, 'cierra_at', p.cierra_at,
      'programada_at', p.programada_at, 'enviada_at', p.enviada_at, 'fijado_hasta', p.fijado_hasta, 'version', p.version, 'resultado', p.resultado,
      'orden', coalesce(p.enviada_at, p.programada_at, p.created_at),
      'mio', lower(p.autor_email) = me,
      'total', (select count(*) from com_destinatarios d where d.pub_id = p.id),
      'leidos', (select count(*) from com_destinatarios d where d.pub_id = p.id and d.leido_at is not null),
      'entendidos', (select count(*) from com_destinatarios d where d.pub_id = p.id and d.entendido_at is not null),
      'respondidos', (select count(*) from com_destinatarios d where d.pub_id = p.id and d.respondido_at is not null),
      'aprueban', (select count(*) from com_decisiones c where c.pub_id = p.id and c.version = p.version and c.decision = 'aprueba'),
      'cambios', (select count(*) from com_decisiones c where c.pub_id = p.id and c.version = p.version and c.decision = 'cambios'),
      'respuestas', case when resp or lower(p.autor_email) = me then (select count(*) from com_respuestas r where r.pub_id = p.id) end,
      'faltan', case when resp or lower(p.autor_email) = me then (select jsonb_agg(public.com_nombre(d.email) order by d.email) from com_destinatarios d where d.pub_id = p.id
                     and case when p.tipo = 'comunicado' then (case when p.pide_entendido then d.entendido_at is null else d.leido_at is null end) else d.respondido_at is null end) end,
      'yo', (select jsonb_build_object('leido', d.leido_at, 'entendido', d.entendido_at, 'respondido', d.respondido_at) from com_destinatarios d where d.pub_id = p.id and lower(d.email) = me)
    ) x
    from com_publicaciones p
   where p.space_id = p_space and p.company_id = public.app_empresa_actual()
     and (resp or lower(p.autor_email) = me or (p.estado <> 'programada' and exists (select 1 from com_destinatarios d where d.pub_id = p.id and lower(d.email) = me)))
   order by coalesce(p.enviada_at, p.programada_at, p.created_at) desc
   limit 300) q), '[]'::jsonb);
end $$;

-- Detalle de una publicación
create or replace function public.com_detalle(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p com_publicaciones; me text := public.me_email(); ve boolean; resp boolean; voto boolean;
begin
  select * into p from com_publicaciones where id = p_id and company_id = public.app_empresa_actual();
  if p.id is null then raise exception 'No encontrado'; end if;
  resp := public.com_es_responsable(p.space_id) or lower(p.autor_email) = me;
  ve := resp or (p.estado <> 'programada' and exists (select 1 from com_destinatarios where pub_id = p_id and lower(email) = me));
  if not ve then raise exception 'No autorizado'; end if;
  voto := exists (select 1 from com_destinatarios where pub_id = p_id and lower(email) = me and respondido_at is not null);
  return jsonb_build_object(
    'pub', to_jsonb(p) || jsonb_build_object('autor_nombre', public.com_nombre(p.autor_email)),
    'gestiona', resp,
    'yo', (select to_jsonb(d) from com_destinatarios d where d.pub_id = p_id and lower(d.email) = me),
    'destinatarios', case when resp then (select jsonb_agg(to_jsonb(d) || jsonb_build_object('nombre', public.com_nombre(d.email),
                        'decision', (select c.decision from com_decisiones c where c.pub_id = p_id and c.version = p.version and lower(c.email) = lower(d.email)),
                        'comentario', (select c.comentario from com_decisiones c where c.pub_id = p_id and c.version = p.version and lower(c.email) = lower(d.email)))
                        order by d.email) from com_destinatarios d where d.pub_id = p_id) end,
    'opciones', (select jsonb_agg(jsonb_build_object('id', o.id, 'texto', o.texto,
                   'votos', case when resp or voto or p.estado <> 'enviada' then (select count(*) from com_votos v where v.opcion_id = o.id) end,
                   'quien', case when resp and not p.anonima then (select jsonb_agg(public.com_nombre(v.email)) from com_votos v where v.opcion_id = o.id) end,
                   'mio', exists (select 1 from com_votos v where v.opcion_id = o.id and lower(v.email) = me)) order by o.orden)
                 from com_opciones o where o.pub_id = p_id),
    'puntuacion', case when p.modo = 'puntuar' and (resp or voto or p.estado <> 'enviada') then
                   (select jsonb_build_object('media', round(avg(valor)::numeric, 2), 'n', count(*)) from com_votos where pub_id = p_id) end,
    'libres', case when p.modo = 'libre' and resp then (select jsonb_agg(jsonb_build_object('texto', v.texto, 'quien', case when p.anonima then null else public.com_nombre(v.email) end, 'at', v.created_at) order by v.created_at)
                   from com_votos v where v.pub_id = p_id) end,
    'mi_voto', (select jsonb_agg(jsonb_build_object('opcion', v.opcion_id, 'valor', v.valor, 'texto', v.texto)) from com_votos v where v.pub_id = p_id and lower(v.email) = me),
    'mi_decision', (select to_jsonb(c) from com_decisiones c where c.pub_id = p_id and c.version = p.version and lower(c.email) = me),
    'decisiones_antes', case when resp then (select jsonb_agg(jsonb_build_object('version', c.version, 'nombre', public.com_nombre(c.email), 'decision', c.decision, 'comentario', c.comentario, 'at', c.created_at) order by c.version, c.created_at)
                         from com_decisiones c where c.pub_id = p_id and c.version < p.version) end,
    'respuestas', (select jsonb_agg(jsonb_build_object('nombre', public.com_nombre(r.email), 'email', r.email, 'texto', r.texto, 'at', r.created_at) order by r.created_at)
                   from com_respuestas r where r.pub_id = p_id and (resp or lower(r.email) = me)),
    'archivos', (select jsonb_agg(jsonb_build_object('id', a.id, 'ref', a.ref, 'nombre', a.nombre, 'version', a.version, 'tamano', a.tamano, 'tipo_mime', a.tipo_mime) order by a.version desc, a.id)
                 from com_archivos a where a.pub_id = p_id),
    'historial', case when resp then (select jsonb_agg(jsonb_build_object('accion', e.accion, 'nombre', public.com_nombre(e.email), 'detalle', e.detalle, 'at', e.created_at) order by e.created_at)
                   from com_eventos e where e.objeto = 'publicacion' and e.objeto_id = p_id) end
  );
end $$;

-- Registro del grupo (solo responsables)
create or replace function public.com_registro(p_space text, p_desde timestamptz default null, p_limite int default 300) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.com_es_responsable(p_space) then raise exception 'No autorizado'; end if;
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('id', e.id, 'objeto', e.objeto, 'objeto_id', e.objeto_id, 'accion', e.accion, 'email', e.email, 'nombre', public.com_nombre(e.email),
           'detalle', e.detalle, 'at', e.created_at,
           'titulo', case e.objeto when 'publicacion' then (select titulo from com_publicaciones where id = e.objeto_id)
                                   when 'peticion' then (select titulo from com_peticiones where id = e.objeto_id) end) x
      from com_eventos e
     where e.space_id = p_space and e.company_id = public.app_empresa_actual() and (p_desde is null or e.created_at >= p_desde)
     order by e.created_at desc limit least(coalesce(p_limite, 300), 2000)) q), '[]'::jsonb);
end $$;

-- Exportar el acuse o el registro queda apuntado (la descarga la hace el navegador con lo que ya ve)
create or replace function public.com_apuntar_exportacion(p_space text, p_que text, p_id bigint default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.com_es_responsable(p_space) then raise exception 'No autorizado'; end if;
  perform public.com_evento(p_space, case when p_id is null then 'grupo' else 'publicacion' end, p_id, 'exportar', jsonb_build_object('que', p_que));
end $$;

-- Personas del grupo (para elegir destinatarios) y responsables
create or replace function public.com_personas(p_space text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.com_en_grupo(p_space) then raise exception 'No autorizado'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('email', lower(sm.email), 'nombre', public.com_nombre(sm.email), 'rol', sm.rol) order by public.com_nombre(sm.email))
                   from space_members sm where sm.space_id = p_space), '[]'::jsonb);
end $$;

create or replace function public.com_set_responsable(p_space text, p_email text, p_si boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() and public.com_space_company(p_space) = public.app_empresa_actual()) then raise exception 'Solo administradores'; end if;
  update space_members set rol = case when p_si then 'responsable' else 'miembro' end where space_id = p_space and lower(email) = lower(p_email);
  if not found then raise exception 'Esa persona no está en el grupo'; end if;
  perform public.com_evento(p_space, 'grupo', null, case when p_si then 'responsable_alta' else 'responsable_baja' end, jsonb_build_object('persona', lower(p_email)));
end $$;

-- 6) Peticiones con aprobación
create or replace function public.com_circuito_guardar(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_space text := p->>'space_id'; v_id bigint := nullif(p->>'id', '')::bigint; v_co text;
begin
  if not public.com_es_responsable(v_space) then raise exception 'No autorizado'; end if;
  v_co := public.com_space_company(v_space);
  if v_id is null then
    insert into com_circuitos(company_id, space_id, clave, nombre, formulario, aprobador, ejecutor, al_aprobar, al_rechazar, al_devolver, activo)
    values (v_co, v_space, p->>'clave', p->>'nombre', coalesce(p->'formulario', '[]'::jsonb), coalesce(nullif(lower(p->>'aprobador'), ''), 'responsable'),
            nullif(lower(p->>'ejecutor'), ''), nullif(p->>'al_aprobar', ''), nullif(p->>'al_rechazar', ''), nullif(p->>'al_devolver', ''), coalesce((p->>'activo')::boolean, true))
    returning id into v_id;
  else
    update com_circuitos set nombre = p->>'nombre', formulario = coalesce(p->'formulario', formulario), aprobador = coalesce(nullif(lower(p->>'aprobador'), ''), 'responsable'),
           ejecutor = nullif(lower(p->>'ejecutor'), ''), al_aprobar = nullif(p->>'al_aprobar', ''), al_rechazar = nullif(p->>'al_rechazar', ''),
           al_devolver = nullif(p->>'al_devolver', ''), activo = coalesce((p->>'activo')::boolean, activo)
     where id = v_id and space_id = v_space;
  end if;
  perform public.com_evento(v_space, 'circuito', v_id, 'circuito_guardar', p - 'space_id');
  return v_id;
end $$;

-- Quién aprueba: el email del circuito, o los responsables del grupo, o (si no hay) los administradores
create or replace function public.com_aprobadores(p_circuito bigint) returns setof text
language plpgsql stable security definer set search_path = public as $$
declare c com_circuitos;
begin
  select * into c from com_circuitos where id = p_circuito;
  if c.aprobador <> 'responsable' then return next lower(c.aprobador); return; end if;
  if exists (select 1 from space_members where space_id = c.space_id and rol = 'responsable') then
    return query select lower(email) from space_members where space_id = c.space_id and rol = 'responsable';
  else
    return query select lower(email) from members where role = 'admin' and company_id = c.company_id;
  end if;
end $$;

-- p: {space_id, circuito (clave o id), titulo, datos, objeto_tipo, objeto_id, local_id, archivos[]}
create or replace function public.com_peticion_crear(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_space text := p->>'space_id'; c com_circuitos; v_id bigint; a jsonb; r text;
begin
  if not public.com_en_grupo(v_space) then raise exception 'No autorizado'; end if;
  select * into c from com_circuitos where space_id = v_space and activo and (clave = p->>'circuito' or id::text = p->>'circuito');
  if c.id is null then raise exception 'Ese tipo de petición no existe en el grupo'; end if;
  if coalesce(btrim(p->>'titulo'), '') = '' then raise exception 'Pon un título'; end if;
  insert into com_peticiones(company_id, space_id, circuito_id, titulo, datos, pide_email, objeto_tipo, objeto_id, ejecutor_email, local_id)
  values (c.company_id, v_space, c.id, left(btrim(p->>'titulo'), 200), coalesce(p->'datos', '{}'::jsonb), me,
          nullif(p->>'objeto_tipo', ''), nullif(p->>'objeto_id', ''), c.ejecutor, nullif(p->>'local_id', '')::bigint)
  returning id into v_id;
  for a in select * from jsonb_array_elements(coalesce(p->'archivos', '[]'::jsonb)) loop
    if (a->>'ref') like 'sq:comunicaciones/' || c.company_id || '/' || v_space || '/%' then
      insert into com_archivos(company_id, space_id, peticion_id, version, ref, nombre, tamano, tipo_mime, subido_por)
      values (c.company_id, v_space, v_id, 1, a->>'ref', coalesce(a->>'nombre', 'archivo'), nullif(a->>'tamano', '')::bigint, a->>'tipo_mime', me);
    end if;
  end loop;
  for r in select * from public.com_aprobadores(c.id) loop
    perform public.aviso_crear(r, 'peticion', 'Te piden aprobar: ' || c.nombre, left(btrim(p->>'titulo'), 160) || ' · ' || public.com_nombre(me),
      public.com_enlace(v_space, 'q', v_id), me, null, null, c.company_id);
  end loop;
  perform public.com_evento(v_space, 'peticion', v_id, 'pedir', jsonb_build_object('circuito', c.clave, 'titulo', p->>'titulo'));
  return v_id;
end $$;

-- El que pidió corrige una petición devuelta (datos y/o archivo nuevo) y vuelve a «pedida»
create or replace function public.com_peticion_reenviar(p_id bigint, p_datos jsonb, p_archivo jsonb, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
declare x com_peticiones; c com_circuitos; r text; v int;
begin
  select * into x from com_peticiones where id = p_id and company_id = public.app_empresa_actual();
  if x.id is null or lower(x.pide_email) <> public.me_email() then raise exception 'No autorizado'; end if;
  if x.estado <> 'devuelta' then raise exception 'Solo se reenvía una petición devuelta'; end if;
  select * into c from com_circuitos where id = x.circuito_id;
  v := x.version + 1;
  update com_peticiones set estado = 'pedida', version = v, datos = coalesce(p_datos, datos), updated_at = now() where id = p_id;
  if (p_archivo->>'ref') like 'sq:comunicaciones/' || x.company_id || '/' || x.space_id || '/%' then
    insert into com_archivos(company_id, space_id, peticion_id, version, ref, nombre, tamano, tipo_mime, subido_por)
    values (x.company_id, x.space_id, p_id, v, p_archivo->>'ref', coalesce(p_archivo->>'nombre', 'archivo'), nullif(p_archivo->>'tamano', '')::bigint, p_archivo->>'tipo_mime', public.me_email());
  end if;
  for r in select * from public.com_aprobadores(c.id) loop
    perform public.aviso_crear(r, 'peticion', 'Corregida: ' || c.nombre, x.titulo || coalesce(' · «' || nullif(btrim(p_nota), '') || '»', ''),
      public.com_enlace(x.space_id, 'q', p_id), public.me_email(), null, null, x.company_id);
  end loop;
  perform public.com_evento(x.space_id, 'peticion', p_id, 'reenviar', jsonb_build_object('version', v, 'nota', p_nota));
end $$;

-- Crear la tarea en Mi trabajo de quien ejecuta (o dejarla pendiente si aún no ha entrado nunca). Interna.
create or replace function public.com_tarea_crear(p_peticion bigint) returns text
language plpgsql security definer set search_path = public as $$
declare x com_peticiones; c com_circuitos; to_uid uuid; doc jsonb; did text; det text; k text; v text;
begin
  select * into x from com_peticiones where id = p_peticion;
  select * into c from com_circuitos where id = x.circuito_id;
  if x.ejecutor_email is null then return null; end if;
  did := 'pet-' || x.id;
  det := '';
  for k, v in select key, value #>> '{}' from jsonb_each(x.datos) loop
    det := det || coalesce((select f->>'label' from jsonb_array_elements(c.formulario) f where f->>'key' = k limit 1), k) || ': ' || coalesce(v, '') || E'\n';
  end loop;
  det := det || E'\nPedido por ' || public.com_nombre(x.pide_email) || '. Aprobado por ' || public.com_nombre(x.decide_email)
         || coalesce(' («' || nullif(x.comentario, '') || '»)', '') || '.';
  doc := jsonb_build_object('titulo', c.nombre || ': ' || x.titulo, 'detalle', det, 'prioridad', 'alta', 'estado', 'pendiente', 'hecha', null,
           'origen', 'peticion', 'espera', 'mia', 'persona', public.com_nombre(x.decide_email), 'creada', now(),
           'peticionId', x.id, 'enlace', public.com_enlace(x.space_id, 'q', x.id));
  select id into to_uid from auth.users where lower(email) = lower(x.ejecutor_email) limit 1;
  if to_uid is not null then
    insert into personal_docs(owner, col, id, data) values (to_uid, 'tareas', did, doc)
      on conflict (owner, col, id) do update set data = excluded.data;
  else
    insert into task_pending(to_email, id, data) values (lower(x.ejecutor_email), did, doc)
      on conflict (to_email, id) do update set data = excluded.data;
  end if;
  update com_peticiones set tarea_id = did where id = x.id;
  perform public.aviso_crear(x.ejecutor_email, 'peticion', 'Tienes que hacer: ' || c.nombre, x.titulo || ' · aprobada por ' || public.com_nombre(x.decide_email),
    public.com_enlace(x.space_id, 'q', x.id), x.decide_email, null, null, x.company_id);
  return did;
end $$;
revoke all on function public.com_tarea_crear(bigint) from public;

-- Aprobar / rechazar / devolver. Si el circuito tiene acción, va a la cola; si no, al aprobar se crea la tarea del ejecutor.
create or replace function public.com_peticion_decidir(p_id bigint, p_estado text, p_comentario text) returns void
language plpgsql security definer set search_path = public as $$
declare x com_peticiones; c com_circuitos; me text := public.me_email(); acc text; tit text;
begin
  select * into x from com_peticiones where id = p_id and company_id = public.app_empresa_actual() for update;
  if x.id is null then raise exception 'No encontrada'; end if;
  select * into c from com_circuitos where id = x.circuito_id;
  if not (public.is_admin() or me in (select * from public.com_aprobadores(c.id))) then raise exception 'No te toca aprobar esta petición'; end if;
  if x.estado <> 'pedida' then raise exception 'Esta petición ya está decidida'; end if;
  if p_estado not in ('aprobada', 'rechazada', 'devuelta') then raise exception 'Estado no válido'; end if;
  if p_estado in ('rechazada', 'devuelta') and coalesce(btrim(p_comentario), '') = '' then raise exception 'Explica el motivo'; end if;
  update com_peticiones set estado = p_estado, decide_email = me, decidida_at = now(), comentario = nullif(btrim(p_comentario), ''), updated_at = now() where id = p_id;
  tit := case p_estado when 'aprobada' then 'Aprobada: ' when 'rechazada' then 'Rechazada: ' else 'Devuelta para corregir: ' end || c.nombre;
  perform public.aviso_crear(x.pide_email, 'decision', tit, x.titulo || coalesce(' · «' || nullif(btrim(p_comentario), '') || '»', ''),
    public.com_enlace(x.space_id, 'q', p_id), me, null, null, x.company_id);
  perform public.com_evento(x.space_id, 'peticion', p_id, p_estado, jsonb_build_object('comentario', p_comentario));
  acc := case p_estado when 'aprobada' then c.al_aprobar when 'rechazada' then c.al_rechazar else c.al_devolver end;
  if acc is not null then
    perform public.trabajo_encolar(x.company_id, acc, jsonb_build_object('peticion_id', x.id, 'objeto_tipo', x.objeto_tipo, 'objeto_id', x.objeto_id,
      'space_id', x.space_id, 'decide_email', me, 'comentario', p_comentario, 'estado', p_estado));
  elsif p_estado = 'aprobada' then
    if x.ejecutor_email is not null then
      perform public.com_tarea_crear(p_id);
    end if;
  end if;
end $$;

-- Hecha: la marca quien ejecuta (o un administrador); también desde un manejador de la cola (service_role)
create or replace function public.com_peticion_hecha(p_id bigint, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
declare x com_peticiones; c com_circuitos; me text := public.me_email(); sr boolean := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') = 'service_role'
    or (public.me_email() = '' and session_user not in ('authenticator', 'anon', 'authenticated'));  -- trabajador propio conectado directamente
begin
  select * into x from com_peticiones where id = p_id;
  if x.id is null then raise exception 'No encontrada'; end if;
  if not sr and not (x.company_id = public.app_empresa_actual() and (public.is_admin() or lower(coalesce(x.ejecutor_email, '')) = me)) then raise exception 'No autorizado'; end if;
  if x.estado = 'hecha' then return; end if;
  if x.estado <> 'aprobada' then raise exception 'Solo se marca hecha una petición aprobada'; end if;
  select * into c from com_circuitos where id = x.circuito_id;
  update com_peticiones set estado = 'hecha', hecha_at = now(), nota_hecha = nullif(btrim(p_nota), ''), updated_at = now() where id = p_id;
  perform public.aviso_crear(x.pide_email, 'decision', 'Hecho: ' || c.nombre, x.titulo || coalesce(' · «' || nullif(btrim(p_nota), '') || '»', ''),
    public.com_enlace(x.space_id, 'q', p_id), coalesce(nullif(me, ''), x.ejecutor_email, 'synqalia'), null, null, x.company_id);
  if x.space_id is not null then
    insert into com_eventos(company_id, space_id, objeto, objeto_id, accion, email, detalle)
    values (x.company_id, x.space_id, 'peticion', p_id, 'hecha', coalesce(nullif(me, ''), 'synqalia'), jsonb_build_object('nota', p_nota));
    insert into audit_log(company_id, owner, accion, detalle) values (x.company_id, auth.uid(), 'comunicaciones.hecha', jsonb_build_object('peticion', p_id, 'nota', p_nota));
  end if;
end $$;

create or replace function public.com_peticion_cancelar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare x com_peticiones;
begin
  select * into x from com_peticiones where id = p_id and company_id = public.app_empresa_actual();
  if x.id is null or not (lower(x.pide_email) = public.me_email() or public.is_admin()) then raise exception 'No autorizado'; end if;
  if x.estado not in ('pedida', 'devuelta') then raise exception 'Ya no se puede cancelar'; end if;
  update com_peticiones set estado = 'cancelada', updated_at = now() where id = p_id;
  perform public.com_evento(x.space_id, 'peticion', p_id, 'cancelar');
end $$;

-- Al marcar «hecha» la tarea en Mi trabajo, la petición pasa a «hecha»
create or replace function public.com_tarea_hecha_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare pid bigint; x com_peticiones; c com_circuitos;
begin
  if new.col <> 'tareas' or not (new.data ? 'peticionId') then return null; end if;
  if not ((new.data->>'estado') = 'hecha' or (new.data->>'hecha') is not null) then return null; end if;
  if tg_op = 'UPDATE' and ((old.data->>'estado') = 'hecha' or (old.data->>'hecha') is not null) then return null; end if;
  pid := (new.data->>'peticionId')::bigint;
  select * into x from com_peticiones where id = pid;
  if x.id is null or x.estado <> 'aprobada' then return null; end if;
  select * into c from com_circuitos where id = x.circuito_id;
  update com_peticiones set estado = 'hecha', hecha_at = now(), updated_at = now() where id = pid;
  perform public.aviso_crear(x.pide_email, 'decision', 'Hecho: ' || c.nombre, x.titulo, public.com_enlace(x.space_id, 'q', pid),
    coalesce(x.ejecutor_email, 'synqalia'), null, null, x.company_id);
  insert into com_eventos(company_id, space_id, objeto, objeto_id, accion, email, detalle)
  values (x.company_id, x.space_id, 'peticion', pid, 'hecha', coalesce(x.ejecutor_email, 'synqalia'), '{"desde":"tarea"}'::jsonb);
  return null;
end $$;
drop trigger if exists com_tarea_hecha on public.personal_docs;
create trigger com_tarea_hecha after insert or update on public.personal_docs
  for each row when (new.col = 'tareas' and new.data ? 'peticionId') execute function public.com_tarea_hecha_trg();

create or replace function public.com_peticiones_lista(p_space text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := public.me_email(); resp boolean := public.com_es_responsable(p_space);
begin
  if not public.com_en_grupo(p_space) then raise exception 'No autorizado'; end if;
  return jsonb_build_object(
    'circuitos', coalesce((select jsonb_agg(to_jsonb(c) order by c.nombre) from com_circuitos c where c.space_id = p_space and (c.activo or resp)), '[]'::jsonb),
    'puedo_aprobar', coalesce((select jsonb_agg(c.id) from com_circuitos c where c.space_id = p_space and (public.is_admin() or me in (select * from public.com_aprobadores(c.id)))), '[]'::jsonb),
    'peticiones', coalesce((select jsonb_agg(to_jsonb(x) || jsonb_build_object('circuito', c.nombre, 'clave', c.clave, 'pide_nombre', public.com_nombre(x.pide_email),
                     'decide_nombre', public.com_nombre(x.decide_email), 'ejecutor_nombre', public.com_nombre(x.ejecutor_email),
                     'archivos', (select jsonb_agg(jsonb_build_object('ref', a.ref, 'nombre', a.nombre, 'version', a.version, 'tipo_mime', a.tipo_mime) order by a.version desc) from com_archivos a where a.peticion_id = x.id),
                     'historial', (select jsonb_agg(jsonb_build_object('accion', e.accion, 'nombre', public.com_nombre(e.email), 'detalle', e.detalle, 'at', e.created_at) order by e.created_at) from com_eventos e where e.objeto = 'peticion' and e.objeto_id = x.id))
                   order by x.created_at desc)
                   from com_peticiones x join com_circuitos c on c.id = x.circuito_id
                  where x.space_id = p_space and x.company_id = public.app_empresa_actual()
                    and (resp or lower(x.pide_email) = me or lower(coalesce(x.ejecutor_email, '')) = me or me in (select * from public.com_aprobadores(c.id)))), '[]'::jsonb)
  );
end $$;

-- 7) Tarea periódica (cada 5 min): envíos programados, recordatorios automáticos, cierre de encuestas y trabajos «com.*»
create or replace function public.com_tick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; n_env int := 0; n_rec int := 0; n_cer int := 0; n_tr int := 0;
begin
  for r in select id from com_publicaciones where estado = 'programada' and programada_at <= now() loop
    perform public.com_entregar(r.id); n_env := n_env + 1;
  end loop;
  for r in select p.id from com_publicaciones p
            where p.estado = 'enviada' and p.recordar_h is not null and p.enviada_at + make_interval(hours => p.recordar_h) <= now()
              and exists (select 1 from com_destinatarios d where d.pub_id = p.id and d.recordado_at is null
                            and case when p.tipo = 'comunicado' then (case when p.pide_entendido then d.entendido_at is null else d.leido_at is null end) else d.respondido_at is null end) loop
    -- un solo recordatorio automático por persona
    n_rec := n_rec + public.com_recordar_auto(r.id);
  end loop;
  for r in select id, space_id from com_publicaciones where tipo = 'encuesta' and estado = 'enviada' and cierra_at is not null and cierra_at <= now() loop
    update com_publicaciones set estado = 'cerrada', cerrada_at = now(), updated_at = now() where id = r.id;
    insert into com_eventos(company_id, space_id, objeto, objeto_id, accion, email) select company_id, space_id, 'publicacion', id, 'cerrada', 'synqalia' from com_publicaciones where id = r.id;
    n_cer := n_cer + 1;
  end loop;
  for r in select id, tipo, payload from trabajos where estado = 'pendiente' and tipo like 'com.%' and programado_at <= now()
            order by id limit 50 for update skip locked loop
    begin
      if r.tipo = 'com.tarea_crear' then perform public.com_tarea_crear((r.payload->>'peticion_id')::bigint);
      else raise exception 'tipo desconocido %', r.tipo; end if;
      update trabajos set estado = 'hecho', intentos = intentos + 1, updated_at = now() where id = r.id;
      n_tr := n_tr + 1;
    exception when others then
      update trabajos set estado = case when intentos >= 4 then 'error' else 'pendiente' end, intentos = intentos + 1, error = sqlerrm,
             programado_at = now() + interval '10 minutes', updated_at = now() where id = r.id;
    end;
  end loop;
  return jsonb_build_object('enviados', n_env, 'recordatorios', n_rec, 'cerradas', n_cer, 'trabajos', n_tr);
end $$;
-- Recordatorio automático: solo a quien aún no se le ha recordado
create or replace function public.com_recordar_auto(p_id bigint) returns integer
language plpgsql security definer set search_path = public as $$
declare p com_publicaciones; d record; n int := 0;
begin
  select * into p from com_publicaciones where id = p_id;
  for d in select email from com_destinatarios
            where pub_id = p_id and recordado_at is null
              and case when p.tipo = 'comunicado' then (case when p.pide_entendido then entendido_at is null else leido_at is null end) else respondido_at is null end loop
    perform public.aviso_crear(d.email, 'comunicado', 'Recordatorio: ' || p.titulo,
      case p.tipo when 'encuesta' then 'Aún no has respondido' when 'validacion' then 'Aún no lo has validado'
                  else case when p.pide_entendido then 'Confirma que lo has leído' else 'Aún no lo has abierto' end end,
      public.com_enlace(p.space_id, 'p', p_id), p.autor_email, null, null, p.company_id);
    update com_destinatarios set recordado_at = now() where pub_id = p_id and email = d.email;
    n := n + 1;
  end loop;
  if n > 0 then
    insert into com_eventos(company_id, space_id, objeto, objeto_id, accion, email, detalle)
    values (p.company_id, p.space_id, 'publicacion', p_id, 'recordar', 'synqalia', jsonb_build_object('personas', n, 'auto', true));
  end if;
  return n;
end $$;
revoke all on function public.com_recordar_auto(bigint) from public;
revoke all on function public.com_tick() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.com_tick() from anon, authenticated;
    revoke all on function public.com_recordar_auto(bigint) from anon, authenticated;
    revoke all on function public.com_recordar_int(bigint) from anon, authenticated;
    revoke all on function public.com_tarea_crear(bigint) from anon, authenticated;
    revoke all on function public.com_entregar(bigint) from anon, authenticated;
  end if;
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'com-tick';
    perform cron.schedule('com-tick', '*/5 * * * *', 'select public.com_tick()');
  end if;
end $$;

-- 8) Tiempo real: la pestaña se refresca sola
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.com_publicaciones; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.com_destinatarios; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.com_peticiones; exception when duplicate_object then null; end;
  end if;
end $$;
