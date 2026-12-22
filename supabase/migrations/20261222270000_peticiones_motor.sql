-- Motor común de peticiones (Jaime, 22/12/2026): cada petición llega al departamento que la resuelve, con número, plazo,
-- conversación, respuesta automática y aviso si nadie contesta. Lo usa el portal del franquiciado (origen 'franquiciado')
-- y queda preparado para los salones propios (origen 'propio').
--   · Quién pide puede ser alguien de fuera (sin fila en members). El equipo entra con su cuenta de siempre.
--   · vence_at con fecha = le debemos una respuesta. Al contestar se vacía; si quien pide vuelve a escribir, vuelve a contar.
--   · Las tablas no se leen ni se escriben desde la API: solo por las funciones de abajo, que comprueban empresa y departamento.
-- PostgreSQL estándar. Sin datos personales (repositorio público).

create table if not exists public.tk_ajustes (
  company_id text primary key,
  hora_ini   time not null default '09:00',
  hora_fin   time not null default '18:00',
  dias       int[] not null default '{1,2,3,4,5}',   -- 1 = lunes
  escalar_min int not null default 240,              -- minutos laborables entre el aviso al responsable y el aviso al administrador
  check (hora_fin > hora_ini and cardinality(dias) > 0)
);
create table if not exists public.tk_departamentos (
  company_id text not null,
  id         text not null,
  nombre     text not null,
  tipo       text not null default 'equipo' check (tipo in ('equipo', 'area_manager')),  -- area_manager: lo atiende el del local
  responsable_email text,                            -- a quien se avisa cuando se pasa el plazo
  orden      int not null default 0,
  activo     boolean not null default true,
  primary key (company_id, id)
);
create table if not exists public.tk_dep_personas (
  company_id   text not null,
  departamento text not null,
  email        text not null check (email = lower(email)),
  primary key (company_id, departamento, email),
  foreign key (company_id, departamento) references public.tk_departamentos (company_id, id) on delete cascade
);
create table if not exists public.tk_temas (
  id           bigint generated always as identity primary key,
  company_id   text not null,
  origen       text not null,
  clave        text not null,
  nombre       text not null,
  descripcion  text,
  departamento text not null,
  campo        text,                                 -- dato que se pide además del texto
  campo_ayuda  text,
  texto_ayuda  text,
  urgencia     text,                                 -- pregunta que, si se marca, la pone en nivel 1
  respuesta_auto text,                               -- lo que se contesta al momento
  orden        int not null default 0,
  activo       boolean not null default true,
  unique (company_id, origen, clave),
  foreign key (company_id, departamento) references public.tk_departamentos (company_id, id)
);
create table if not exists public.tk_plazos (
  tema_id bigint not null references public.tk_temas(id) on delete cascade,
  nivel   int not null check (nivel between 1 and 3),
  minutos int not null check (minutos > 0),          -- laborables
  primary key (tema_id, nivel)
);
create table if not exists public.tk_contador (company_id text primary key, ultimo int not null default 0);

create table if not exists public.tk_peticiones (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  numero        int not null,
  origen        text not null,
  local_id      bigint references public.locales(id) on delete set null,
  tema_id       bigint references public.tk_temas(id) on delete set null,
  departamento  text not null,
  nivel         int not null default 2 check (nivel between 1 and 3),
  asunto        text not null,
  dato          text,
  estado        text not null default 'nueva' check (estado in ('nueva', 'en_curso', 'espera_autor', 'espera_tercero', 'resuelta')),
  autor_tipo    text not null check (autor_tipo in ('externo', 'miembro')),
  autor_ref     bigint,                              -- pf_usuarios.id si es del portal
  autor_grupo   bigint,                              -- persona franquiciada: tras un traspaso, el nuevo titular no ve lo del anterior
  autor_nombre  text,
  autor_email   text,
  asignado_email text,
  canal         text not null default 'web' check (canal in ('web', 'correo')),
  correo_id     text,
  objeto_tipo   text,                                -- enlace opcional a otra ficha (p. ej. 'item')
  objeto_id     text,
  vence_at      timestamptz,
  avisos        int not null default 0,              -- 0 sin avisar · 1 avisado el responsable · 2 avisado el administrador
  avisado_at    timestamptz,
  primera_respuesta_at timestamptz,
  resuelta_at   timestamptz,
  valoracion    int check (valoracion between 1 and 5),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (company_id, numero),
  foreign key (company_id, departamento) references public.tk_departamentos (company_id, id)
);
create unique index if not exists tk_pet_correo on public.tk_peticiones (company_id, correo_id) where correo_id is not null;
create index if not exists tk_pet_dep on public.tk_peticiones (company_id, departamento, estado);
create index if not exists tk_pet_local on public.tk_peticiones (local_id);
create index if not exists tk_pet_autor on public.tk_peticiones (autor_grupo, id desc);
create index if not exists tk_pet_vence on public.tk_peticiones (vence_at) where vence_at is not null;

create table if not exists public.tk_mensajes (
  id           bigint generated always as identity primary key,
  company_id   text not null,
  peticion_id  bigint not null references public.tk_peticiones(id) on delete cascade,
  de           text not null check (de in ('autor', 'equipo', 'sistema')),
  autor_email  text,
  autor_nombre text,
  departamento text,
  texto        text not null,
  interno      boolean not null default false,       -- nota del equipo: nunca sale al portal
  adjuntos     text[] not null default '{}',         -- sq:portal/…
  created_at   timestamptz not null default now()
);
create index if not exists tk_men_pet on public.tk_mensajes (peticion_id, id);
create table if not exists public.tk_compartidas (
  peticion_id  bigint not null references public.tk_peticiones(id) on delete cascade,
  company_id   text not null,
  departamento text not null,
  por          text,
  created_at   timestamptz not null default now(),
  primary key (peticion_id, departamento),
  foreign key (company_id, departamento) references public.tk_departamentos (company_id, id)
);
create table if not exists public.tk_eventos (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  peticion_id bigint not null references public.tk_peticiones(id) on delete cascade,
  tipo        text not null,
  quien       text,
  de_dep      text,
  a_dep       text,
  motivo      text,
  created_at  timestamptz not null default now()
);
create index if not exists tk_ev_pet on public.tk_eventos (peticion_id, id);
-- Terceros (el desarrollador de Maxneo, un proveedor de mantenimiento). Solo reciben el texto que se les reenvía.
create table if not exists public.tk_terceros (
  id         bigint generated always as identity primary key,
  company_id text not null,
  nombre     text not null,
  email      text,
  activo     boolean not null default true,
  unique (company_id, nombre)
);
create table if not exists public.tk_externos (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  peticion_id bigint not null references public.tk_peticiones(id) on delete cascade,
  tercero_id  bigint not null references public.tk_terceros(id),
  numero      text,                                  -- el número que le da el tercero
  estado      text not null default 'enviada',
  texto       text not null,
  enviado_por text,
  sincronizado_at timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index if not exists tk_ext_pet on public.tk_externos (peticion_id);
-- Cola de correos (salen en segundo plano; nunca llevan el contenido de la petición, salvo lo reenviado a un tercero)
create table if not exists public.tk_correos (
  id         bigint generated always as identity primary key,
  company_id text not null,
  para       text not null,
  asunto     text not null,
  texto      text not null,
  estado     text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'error')),
  intentos   int not null default 0,
  tomado_at  timestamptz,
  error      text,
  enviado_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists tk_correos_pend on public.tk_correos (id) where estado = 'pendiente';

do $$ declare t text; begin
  foreach t in array array['tk_ajustes','tk_departamentos','tk_dep_personas','tk_temas','tk_plazos','tk_contador','tk_peticiones','tk_mensajes',
                           'tk_compartidas','tk_eventos','tk_terceros','tk_externos','tk_correos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- ============ utilidades ============
create or replace function public.tk_codigo(p_numero int) returns text language sql immutable set search_path = public as $$
  select 'P-' || case when p_numero < 10000 then lpad(p_numero::text, 4, '0') else p_numero::text end $$;

-- Suma minutos laborables (hora de Madrid, según tk_ajustes)
create or replace function public.tk_vence(p_company text, p_desde timestamptz, p_minutos int) returns timestamptz
language plpgsql stable security definer set search_path = public as $$
declare a tk_ajustes; t timestamp; fin timestamp; quedan interval := make_interval(mins => p_minutos); n int := 0;
begin
  select * into a from tk_ajustes where company_id = p_company;
  if a.company_id is null then a.hora_ini := '09:00'; a.hora_fin := '18:00'; a.dias := '{1,2,3,4,5}'; end if;
  t := p_desde at time zone 'Europe/Madrid';
  loop
    n := n + 1; if n > 1000 then raise exception 'Plazo demasiado largo'; end if;
    if not (extract(isodow from t)::int = any (a.dias)) or t::time >= a.hora_fin then t := (t::date + 1) + a.hora_ini; continue; end if;
    if t::time < a.hora_ini then t := t::date + a.hora_ini; end if;
    fin := t::date + a.hora_fin;
    if t + quedan <= fin then return (t + quedan) at time zone 'Europe/Madrid'; end if;
    quedan := quedan - (fin - t);
    t := (t::date + 1) + a.hora_ini;
  end loop;
end $$;

create or replace function public.tk_plazo_min(p_tema bigint, p_nivel int) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select minutos from tk_plazos where tema_id = p_tema and nivel = p_nivel),
                  (select minutos from tk_plazos where tema_id = p_tema order by abs(nivel - p_nivel), nivel limit 1), 540) $$;
create or replace function public.tk_plazo_txt(p_company text, p_min int) returns text
language sql stable security definer set search_path = public as $$
  with j as (select coalesce((select (extract(epoch from hora_fin - hora_ini) / 60)::int from tk_ajustes where company_id = p_company), 540) d)
  select case when p_min < 60 then p_min || ' minutos laborables'
              when p_min >= d and p_min % d = 0 then case when p_min = d then '1 día laborable' else (p_min / d) || ' días laborables' end
              when p_min = 60 then '1 hora laborable'
              else replace(trim(to_char(round(p_min / 60.0, 1), 'FM9990.9'), '.'), '.', ',') || ' horas laborables' end from j $$;

create or replace function public.tk_admins(p_company text) returns setof text
language sql stable security definer set search_path = public as $$
  select lower(email) from members where company_id = p_company and role = 'admin' $$;

-- Área manager del local (el de la etapa abierta; si no, el del local)
create or replace function public.tk_area_manager(p_company text, p_local bigint) returns text
language sql stable security definer set search_path = public as $$
  select lower(nullif(trim(coalesce(
    (select e.responsable_email from local_etapas e where e.local_id = l.id and e.hasta is null and coalesce(e.responsable_email, '') <> '' order by e.id desc limit 1),
    l.responsable_email)), '')) from locales l where l.id = p_local and l.company_id = p_company $$;

-- Quién atiende un departamento para un local. Solo gente con cuenta en la empresa.
create or replace function public.tk_dep_gente(p_company text, p_dep text, p_local bigint) returns setof text
language sql stable security definer set search_path = public as $$
  select lower(m.email) from members m join tk_departamentos d on d.company_id = p_company and d.id = p_dep
   where m.company_id = p_company
     and ((d.tipo = 'equipo' and lower(m.email) in (select email from tk_dep_personas where company_id = p_company and departamento = p_dep))
       or (d.tipo = 'area_manager' and lower(m.email) = tk_area_manager(p_company, p_local))) $$;

-- A quién le toca: la persona asignada, si no el departamento y, si no hay nadie puesto, el administrador (nunca se pierde)
create or replace function public.tk_destinatarios(p_id bigint) returns setof text
language plpgsql stable security definer set search_path = public as $$
declare p tk_peticiones;
begin
  select * into p from tk_peticiones where id = p_id;
  if p.asignado_email is not null and exists (select 1 from members where company_id = p.company_id and lower(email) = p.asignado_email) then
    return next p.asignado_email; return;
  end if;
  return query select * from tk_dep_gente(p.company_id, p.departamento, p.local_id);
  if not found then return query select * from tk_admins(p.company_id); end if;
end $$;

-- Peticiones que ve quien pregunta: administrador, su departamento, las compartidas con él y las que tiene asignadas
create or replace function public.tk_visibles() returns setof bigint
language sql stable security definer set search_path = public as $$
  with yo as (select app_usuario_actual() mail, app_empresa_actual() emp, coalesce(is_admin(), false) adm),
  mios as (select dp.departamento from yo, tk_dep_personas dp where dp.company_id = yo.emp and dp.email = yo.mail),
  am as (select d.id from yo, tk_departamentos d where d.company_id = yo.emp and d.tipo = 'area_manager')
  select p.id from yo, tk_peticiones p
   where p.company_id = yo.emp and (yo.adm or p.asignado_email = yo.mail
      or p.departamento in (select departamento from mios)
      or exists (select 1 from tk_compartidas c where c.peticion_id = p.id and c.departamento in (select departamento from mios))
      or ((p.departamento in (select id from am) or exists (select 1 from tk_compartidas c where c.peticion_id = p.id and c.departamento in (select id from am)))
          and tk_area_manager(p.company_id, p.local_id) = yo.mail)) $$;

create or replace function public.tk_ok(p_id bigint) returns tk_peticiones
language plpgsql stable security definer set search_path = public as $$
declare p tk_peticiones;
begin
  select * into p from tk_peticiones where id = p_id and id in (select tk_visibles());
  if p.id is null then raise exception 'Petición no encontrada' using errcode = '42501'; end if;
  return p;
end $$;

create or replace function public.tk_evento(p tk_peticiones, p_tipo text, p_quien text, p_de text default null, p_a text default null, p_motivo text default null)
returns void language sql security definer set search_path = public as $$
  insert into tk_eventos (company_id, peticion_id, tipo, quien, de_dep, a_dep, motivo) values (p.company_id, p.id, p_tipo, p_quien, p_de, p_a, nullif(trim(p_motivo), '')) $$;

create or replace function public.tk_enlace(p_id bigint) returns text language sql immutable set search_path = public as $$ select 'peticiones.html?id=' || p_id $$;

-- Aviso a quien le toca. «Te piden …»: su versión viva sale en Peticiones (mis_pendientes)
create or replace function public.tk_avisar(p_id bigint, p_titulo text, p_actor text) returns void
language plpgsql security definer set search_path = public as $$
declare p tk_peticiones; e text;
begin
  select * into p from tk_peticiones where id = p_id;
  for e in select * from tk_destinatarios(p_id) loop
    perform aviso_crear(e, 'peticion', 'Te piden ayuda · ' || p_titulo, tk_codigo(p.numero) || ' · ' || p.asunto, tk_enlace(p.id), p_actor, null, null, p.company_id);
  end loop;
end $$;

create or replace function public.tk_correo(p_company text, p_para text, p_asunto text, p_texto text) returns void
language sql security definer set search_path = public as $$
  insert into tk_correos (company_id, para, asunto, texto) select p_company, lower(trim(p_para)), p_asunto, p_texto where coalesce(trim(p_para), '') <> '' $$;
create or replace function public.tk_correo_autor(p tk_peticiones, p_que text) returns void
language sql security definer set search_path = public as $$
  select tk_correo(p.company_id, p.autor_email, p_que || ' · ' || tk_codigo(p.numero),
    'Hola,' || chr(10) || chr(10) || p_que || ' en tu petición ' || tk_codigo(p.numero) || ' («' || p.asunto || '»).' || chr(10) || chr(10)
    || 'Ábrela aquí: {PORTAL}#peticion/' || p.id || chr(10) || chr(10) || 'No respondas a este correo: contesta desde el portal.' || chr(10) || chr(10) || 'Provalliance')
  where p.autor_tipo = 'externo' $$;

create or replace function public.tk_correos_tomar(p_n int) returns setof tk_correos
language sql security definer set search_path = public as $$
  update tk_correos c set tomado_at = now(), intentos = c.intentos + 1
   where c.id in (select id from tk_correos where estado = 'pendiente' and (tomado_at is null or tomado_at < now() - interval '5 minutes')
                  order by id limit greatest(1, least(p_n, 50)) for update skip locked)
  returning c.* $$;

-- ============ entrada (la llama el servidor de cada origen, ya comprobado quién es) ============
create or replace function public.tk_crear(p_company text, p_origen text, p_tema bigint, p_local bigint, p_nivel int, p_asunto text, p_dato text, p_texto text,
  p_adjuntos text[], p_autor_tipo text, p_autor_ref bigint, p_autor_grupo bigint, p_autor_nombre text, p_autor_email text,
  p_canal text default 'web', p_correo_id text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare t tk_temas; n int; v bigint; m int; p tk_peticiones;
begin
  select * into t from tk_temas where id = p_tema and company_id = p_company and origen = p_origen and activo;
  if t.id is null then raise exception 'Elige qué necesitas'; end if;
  if coalesce(trim(p_texto), '') = '' then raise exception 'Cuéntanos qué pasa'; end if;
  if p_local is not null and not exists (select 1 from locales where id = p_local and company_id = p_company) then raise exception 'Elige el salón'; end if;
  m := tk_plazo_min(t.id, p_nivel);
  insert into tk_contador as c (company_id, ultimo) values (p_company, 1) on conflict (company_id) do update set ultimo = c.ultimo + 1 returning ultimo into n;
  insert into tk_peticiones (company_id, numero, origen, local_id, tema_id, departamento, nivel, asunto, dato, autor_tipo, autor_ref, autor_grupo, autor_nombre, autor_email, canal, correo_id, vence_at)
  values (p_company, n, p_origen, p_local, t.id, t.departamento, p_nivel, left(coalesce(nullif(trim(p_asunto), ''), t.nombre), 160), left(nullif(trim(p_dato), ''), 300),
          p_autor_tipo, p_autor_ref, p_autor_grupo, p_autor_nombre, lower(p_autor_email), p_canal, p_correo_id, tk_vence(p_company, now(), m)) returning * into p;
  v := p.id;
  insert into tk_mensajes (company_id, peticion_id, de, autor_email, autor_nombre, texto, adjuntos)
  values (p_company, v, 'autor', p.autor_email, p.autor_nombre, left(trim(p_texto), 8000), coalesce(p_adjuntos, '{}'));
  insert into tk_mensajes (company_id, peticion_id, de, departamento, texto)
  values (p_company, v, 'sistema', p.departamento,
    coalesce(nullif(trim(t.respuesta_auto), '') || ' ', '') || 'Hemos recibido tu petición. La atiende ' ||
    (select case d.tipo when 'area_manager' then 'tu área manager' else d.nombre end from tk_departamentos d where d.company_id = p_company and d.id = p.departamento)
    || ' y tendrás una primera respuesta en ' || tk_plazo_txt(p_company, m) || '.');
  perform tk_evento(p, 'creada', coalesce(p.autor_email, p.autor_nombre), null, p.departamento);
  perform tk_avisar(v, coalesce((select nombre from locales where id = p_local), p.autor_nombre, ''), 'portal');
  perform tk_correo_autor(p, 'Hemos recibido tu petición');
  return v;
end $$;

-- Quien pide escribe de nuevo (si estaba resuelta, se reabre) y el plazo vuelve a contar
create or replace function public.tk_autor_escribe(p_id bigint, p_nombre text, p_email text, p_texto text, p_adjuntos text[]) returns void
language plpgsql security definer set search_path = public as $$
declare p tk_peticiones;
begin
  if coalesce(trim(p_texto), '') = '' then raise exception 'Escribe tu respuesta'; end if;
  select * into p from tk_peticiones where id = p_id for update;
  if p.id is null then raise exception 'Petición no encontrada'; end if;
  insert into tk_mensajes (company_id, peticion_id, de, autor_email, autor_nombre, texto, adjuntos)
  values (p.company_id, p.id, 'autor', lower(p_email), p_nombre, left(trim(p_texto), 8000), coalesce(p_adjuntos, '{}'));
  if p.estado = 'resuelta' then perform tk_evento(p, 'reabierta', p_email); end if;
  update tk_peticiones set estado = case when estado = 'nueva' then 'nueva' else 'en_curso' end, resuelta_at = null, valoracion = null, updated_at = now(),
    avisos = case when vence_at is null then 0 else avisos end, avisado_at = case when vence_at is null then null else avisado_at end,
    vence_at = coalesce(vence_at, tk_vence(company_id, now(), tk_plazo_min(tema_id, nivel))) where id = p.id;
  perform tk_avisar(p.id, 'ha contestado ' || coalesce(p_nombre, ''), 'portal');
end $$;

create or replace function public.tk_autor_resuelve(p_id bigint, p_quien text, p_valoracion int) returns void
language plpgsql security definer set search_path = public as $$
declare p tk_peticiones;
begin
  update tk_peticiones set estado = 'resuelta', resuelta_at = coalesce(resuelta_at, now()), vence_at = null, valoracion = coalesce(p_valoracion, valoracion), updated_at = now()
   where id = p_id returning * into p;
  if p.id is null then raise exception 'Petición no encontrada'; end if;
  perform tk_evento(p, 'resuelta_autor', p_quien, null, null, case when p_valoracion is not null then 'Valoración ' || p_valoracion end);
end $$;

-- ============ equipo ============
create or replace function public.tk_config() returns jsonb
language sql stable security definer set search_path = public as $$
  with yo as (select app_usuario_actual() mail, app_empresa_actual() emp, coalesce(is_admin(), false) adm)
  select jsonb_build_object('admin', yo.adm, 'yo', yo.mail,
    'departamentos', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'nombre', d.nombre, 'tipo', d.tipo, 'responsable', d.responsable_email,
        'personas', (select coalesce(jsonb_agg(email order by email), '[]') from tk_dep_personas x where x.company_id = d.company_id and x.departamento = d.id)) order by d.orden), '[]')
        from tk_departamentos d where d.company_id = yo.emp and d.activo),
    'temas', (select coalesce(jsonb_agg(to_jsonb(t) - 'company_id' || jsonb_build_object('plazos', (select coalesce(jsonb_object_agg(nivel, minutos), '{}') from tk_plazos z where z.tema_id = t.id)) order by t.origen, t.orden), '[]')
        from tk_temas t where t.company_id = yo.emp and yo.adm),
    'terceros', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nombre', x.nombre, 'email', x.email) order by x.nombre), '[]') from tk_terceros x where x.company_id = yo.emp and x.activo),
    'gente', (select coalesce(jsonb_agg(jsonb_build_object('email', lower(m.email), 'nombre', m.name) order by m.name), '[]') from members m where m.company_id = yo.emp))
  from yo where yo.emp is not null $$;

create or replace function public.tk_bandeja(p_cerradas boolean default false) returns jsonb
language sql stable security definer set search_path = public as $$
  with yo as (select app_usuario_actual() mail, app_empresa_actual() emp), v as (select tk_visibles() id)
  select coalesce(jsonb_agg(x order by (x ->> 'vence') nulls last, (x ->> 'id')::bigint desc), '[]') from (
    select jsonb_build_object('id', p.id, 'codigo', tk_codigo(p.numero), 'asunto', p.asunto, 'estado', p.estado, 'nivel', p.nivel, 'origen', p.origen,
      'departamento', p.departamento, 'dep_nombre', d.nombre, 'local_id', p.local_id, 'local', l.nombre, 'marca', l.marca, 'autor', p.autor_nombre,
      'asignado', p.asignado_email, 'asignado_nombre', case when p.asignado_email is not null then persona_nombre(p.company_id, p.asignado_email) end,
      'vence', p.vence_at, 'avisos', p.avisos, 'creada', p.created_at, 'resuelta', p.resuelta_at, 'valoracion', p.valoracion,
      'mia', yo.mail in (select tk_destinatarios(p.id))) x
    from yo, tk_peticiones p join v on v.id = p.id join tk_departamentos d on d.company_id = p.company_id and d.id = p.departamento
         left join locales l on l.id = p.local_id
   where p.company_id = yo.emp and (p.estado = 'resuelta') = coalesce(p_cerradas, false)
   order by p.vence_at nulls last, p.id desc limit 500) s $$;

create or replace function public.tk_ficha(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p tk_peticiones;
begin
  p := tk_ok(p_id);
  return jsonb_build_object('id', p.id, 'codigo', tk_codigo(p.numero), 'asunto', p.asunto, 'dato', p.dato, 'estado', p.estado, 'nivel', p.nivel, 'origen', p.origen,
    'departamento', p.departamento, 'dep_nombre', (select nombre from tk_departamentos where company_id = p.company_id and id = p.departamento),
    'tema', (select nombre from tk_temas where id = p.tema_id), 'campo', (select campo from tk_temas where id = p.tema_id),
    'local_id', p.local_id, 'local', (select nombre from locales where id = p.local_id), 've_local', p.local_id is not null and local_ve(p.local_id),
    'autor', p.autor_nombre, 'autor_email', p.autor_email, 'asignado', p.asignado_email, 'vence', p.vence_at, 'avisos', p.avisos, 'creada', p.created_at,
    'resuelta', p.resuelta_at, 'valoracion', p.valoracion,
    'atienden', (select coalesce(jsonb_agg(persona_nombre(p.company_id, e)), '[]') from tk_destinatarios(p.id) e),
    'compartida', (select coalesce(jsonb_agg(departamento), '[]') from tk_compartidas where peticion_id = p.id),
    'mensajes', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'de', m.de, 'nombre', m.autor_nombre, 'texto', m.texto, 'interno', m.interno, 'adjuntos', m.adjuntos, 'at', m.created_at) order by m.id), '[]') from tk_mensajes m where m.peticion_id = p.id),
    'externos', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'tercero', t.nombre, 'numero', x.numero, 'estado', x.estado, 'texto', x.texto, 'at', x.created_at, 'act', x.sincronizado_at) order by x.id), '[]') from tk_externos x join tk_terceros t on t.id = x.tercero_id where x.peticion_id = p.id),
    'eventos', (select coalesce(jsonb_agg(jsonb_build_object('tipo', e.tipo, 'quien', case when e.quien like '%@%' then persona_nombre(p.company_id, e.quien) else e.quien end, 'de', e.de_dep, 'a', e.a_dep, 'motivo', e.motivo, 'at', e.created_at) order by e.id), '[]') from tk_eventos e where e.peticion_id = p.id));
end $$;

-- Adjuntos del equipo: solo lo que esa persona acaba de subir a su carpeta
create or replace function public.tk_adj_ok(p_refs text[]) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare r text;
begin
  foreach r in array coalesce(p_refs, '{}') loop
    if left(r, length('sq:portal/' || app_empresa_actual() || '/m/' || app_uid() || '/')) <> 'sq:portal/' || app_empresa_actual() || '/m/' || app_uid() || '/'
       or r ~ '(^|/)\.\.?(/|$)' then raise exception 'Archivo no válido'; end if;
  end loop;
  return coalesce(p_refs, '{}');
end $$;

create or replace function public.tk_responder(p_id bigint, p_texto text, p_interno boolean default false, p_resuelta boolean default false, p_adjuntos text[] default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare p tk_peticiones; yo text := app_usuario_actual();
begin
  p := tk_ok(p_id);
  if coalesce(trim(p_texto), '') = '' then raise exception 'Escribe la respuesta'; end if;
  insert into tk_mensajes (company_id, peticion_id, de, autor_email, autor_nombre, departamento, texto, interno, adjuntos)
  values (p.company_id, p.id, 'equipo', yo, persona_nombre(p.company_id, yo), p.departamento, left(trim(p_texto), 8000), coalesce(p_interno, false), tk_adj_ok(p_adjuntos));
  if coalesce(p_interno, false) then update tk_peticiones set updated_at = now() where id = p.id; return; end if;
  update tk_peticiones set estado = case when p_resuelta then 'resuelta' else 'espera_autor' end, resuelta_at = case when p_resuelta then now() end,
    primera_respuesta_at = coalesce(primera_respuesta_at, now()), vence_at = null, avisos = 0, avisado_at = null, updated_at = now() where id = p.id returning * into p;
  if p_resuelta then perform tk_evento(p, 'resuelta', yo); end if;
  perform tk_correo_autor(p, case when p_resuelta then 'Hemos resuelto' else 'Tienes una respuesta' end);
end $$;

-- Pasarla a otro departamento sin perder número ni conversación. El plazo no se reinicia: quien pide no paga nuestros cambios.
create or replace function public.tk_mover(p_id bigint, p_departamento text, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare p tk_peticiones; yo text := app_usuario_actual(); d tk_departamentos;
begin
  p := tk_ok(p_id);
  select * into d from tk_departamentos where company_id = p.company_id and id = p_departamento and activo;
  if d.id is null or d.id = p.departamento then raise exception 'Elige otro departamento'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo'; end if;
  perform tk_evento(p, 'movida', yo, p.departamento, d.id, p_motivo);
  delete from tk_compartidas where peticion_id = p.id and departamento = d.id;
  update tk_peticiones set departamento = d.id, asignado_email = null, updated_at = now(),
    estado = case when estado in ('resuelta', 'nueva') then estado else 'en_curso' end,   -- le toca al departamento nuevo
    vence_at = case when estado <> 'resuelta' then coalesce(vence_at, tk_vence(company_id, now(), tk_plazo_min(tema_id, nivel))) end where id = p.id;
  insert into tk_mensajes (company_id, peticion_id, de, departamento, texto)
  values (p.company_id, p.id, 'sistema', d.id, 'La petición pasa a ' || case d.tipo when 'area_manager' then 'tu área manager' else d.nombre end || '. No tienes que hacer nada.');
  perform tk_avisar(p.id, 'te la pasa ' || persona_nombre(p.company_id, yo), yo);
end $$;

create or replace function public.tk_asignar(p_id bigint, p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare p tk_peticiones; yo text := app_usuario_actual(); v text := lower(nullif(trim(p_email), ''));
begin
  p := tk_ok(p_id);
  if v is not null and v not in (select tk_dep_gente(p.company_id, p.departamento, p.local_id) union select tk_admins(p.company_id)) then
    raise exception 'Esa persona no está en el departamento';
  end if;
  update tk_peticiones set asignado_email = v, updated_at = now() where id = p.id;
  perform tk_evento(p, 'asignada', yo, null, null, coalesce(persona_nombre(p.company_id, v), 'Sin asignar'));
  if v is not null then perform tk_avisar(p.id, 'te la asigna ' || persona_nombre(p.company_id, yo), yo); end if;
end $$;

create or replace function public.tk_compartir(p_id bigint, p_departamento text, p_si boolean) returns void
language plpgsql security definer set search_path = public as $$
declare p tk_peticiones; yo text := app_usuario_actual(); e text;
begin
  p := tk_ok(p_id);
  if not p_si then delete from tk_compartidas where peticion_id = p.id and departamento = p_departamento;
  else
    if p_departamento = p.departamento or not exists (select 1 from tk_departamentos where company_id = p.company_id and id = p_departamento and activo) then raise exception 'Elige otro departamento'; end if;
    insert into tk_compartidas (peticion_id, company_id, departamento, por) values (p.id, p.company_id, p_departamento, yo) on conflict do nothing;
    for e in select tk_dep_gente(p.company_id, p_departamento, p.local_id) loop
      perform aviso_crear(e, 'respuesta', 'Comparten contigo ' || tk_codigo(p.numero), p.asunto, tk_enlace(p.id), yo, null, null, p.company_id);
    end loop;
  end if;
  perform tk_evento(p, case when p_si then 'compartida' else 'sin_compartir' end, yo, null, p_departamento);
end $$;

-- Reenviar a un tercero: solo sale el texto que se escribe aquí. Quien pide sabe que está en marcha.
create or replace function public.tk_reenviar(p_id bigint, p_tercero bigint, p_texto text, p_numero text default null) returns text
language plpgsql security definer set search_path = public as $$
declare p tk_peticiones; yo text := app_usuario_actual(); t tk_terceros;
begin
  p := tk_ok(p_id);
  select * into t from tk_terceros where id = p_tercero and company_id = p.company_id and activo;
  if t.id is null then raise exception 'Elige a quién se reenvía'; end if;
  if coalesce(trim(p_texto), '') = '' then raise exception 'Escribe lo que va a recibir'; end if;
  insert into tk_externos (company_id, peticion_id, tercero_id, numero, texto, enviado_por) values (p.company_id, p.id, t.id, nullif(trim(p_numero), ''), trim(p_texto), yo);
  if t.email is not null then
    perform tk_correo(p.company_id, t.email, 'Incidencia ' || tk_codigo(p.numero), trim(p_texto) || chr(10) || chr(10) || 'Referencia: ' || tk_codigo(p.numero) || chr(10) || 'Provalliance');
  end if;
  update tk_peticiones set estado = 'espera_tercero', primera_respuesta_at = coalesce(primera_respuesta_at, now()), avisos = 0, avisado_at = null,
    vence_at = tk_vence(company_id, now(), 1080), updated_at = now() where id = p.id returning * into p;
  insert into tk_mensajes (company_id, peticion_id, de, departamento, texto)
  values (p.company_id, p.id, 'sistema', p.departamento, 'Lo hemos pasado al equipo técnico externo. Seguimos nosotros contigo y te diremos cómo va.');
  perform tk_evento(p, 'reenviada', yo, null, null, t.nombre);
  perform tk_correo_autor(p, 'Hay novedades');
  return case when t.email is null then 'sin_correo' else 'enviada' end;
end $$;
create or replace function public.tk_externo_guardar(p_ext bigint, p_numero text, p_estado text) returns void
language plpgsql security definer set search_path = public as $$
declare x tk_externos; p tk_peticiones;
begin
  select * into x from tk_externos where id = p_ext;
  p := tk_ok(x.peticion_id);
  update tk_externos set numero = nullif(trim(p_numero), ''), estado = coalesce(nullif(trim(p_estado), ''), estado), sincronizado_at = now() where id = x.id;
  perform tk_evento(p, 'externo', app_usuario_actual(), null, null, concat_ws(' · ', nullif(trim(p_numero), ''), nullif(trim(p_estado), '')));
end $$;

-- Ajustes (solo administrador): personas y responsable de cada departamento, destino y plazos de cada tema, terceros
create or replace function public.tk_dep_guardar(p_id text, p_personas text[], p_responsable text) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); ps text[];
begin
  if not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if not exists (select 1 from tk_departamentos where company_id = co and id = p_id) then raise exception 'Departamento no encontrado'; end if;
  select coalesce(array_agg(distinct lower(trim(e))), '{}') into ps from unnest(p_personas) e where trim(e) <> '';
  if exists (select 1 from unnest(ps || case when coalesce(trim(p_responsable), '') = '' then '{}'::text[] else array[lower(trim(p_responsable))] end) e
              where not exists (select 1 from members m where m.company_id = co and lower(m.email) = e)) then raise exception 'Solo personas con cuenta en Synqalia'; end if;
  delete from tk_dep_personas where company_id = co and departamento = p_id;
  insert into tk_dep_personas (company_id, departamento, email) select co, p_id, e from unnest(ps) e;
  update tk_departamentos set responsable_email = lower(nullif(trim(p_responsable), '')) where company_id = co and id = p_id;
  insert into audit_log (company_id, owner, accion, detalle) values (co, app_uid(), 'peticiones.departamento', jsonb_build_object('departamento', p_id, 'personas', ps, 'responsable', p_responsable));
end $$;
create or replace function public.tk_tema_guardar(p_id bigint, p_departamento text, p_respuesta text, p_activo boolean, p_plazos jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual();
begin
  if not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  update tk_temas set departamento = p_departamento, respuesta_auto = nullif(trim(p_respuesta), ''), activo = p_activo where id = p_id and company_id = co;
  if not found then raise exception 'Tema no encontrado'; end if;
  insert into tk_plazos (tema_id, nivel, minutos) select p_id, k::int, v::int from jsonb_each_text(coalesce(p_plazos, '{}')) z(k, v) where v ~ '^\d+$' and v::int > 0
    on conflict (tema_id, nivel) do update set minutos = excluded.minutos;
end $$;
create or replace function public.tk_tercero_guardar(p_id bigint, p_nombre text, p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); v text := lower(nullif(trim(p_email), ''));
begin
  if not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Escribe el nombre'; end if;
  if v is not null and v !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Revisa el correo'; end if;
  if p_id is null then insert into tk_terceros (company_id, nombre, email) values (co, trim(p_nombre), v);
  else update tk_terceros set nombre = trim(p_nombre), email = v where id = p_id and company_id = co; end if;
end $$;

-- ============ nadie contesta (cada minuto, en segundo plano) ============
-- Primer aviso al vencer: a quien le toca y al responsable del departamento, y se le dice a quien pide.
-- Segundo, si sigue sin respuesta: a los administradores.
create or replace function public.tk_repaso() returns int
language plpgsql security definer set search_path = public as $$
declare p tk_peticiones; e text; n int := 0; d tk_departamentos;
begin
  for p in select * from tk_peticiones where vence_at < now() and estado <> 'resuelta' and avisos < 2
            and (avisos = 0 or tk_vence(company_id, avisado_at, coalesce((select escalar_min from tk_ajustes a where a.company_id = tk_peticiones.company_id), 240)) < now())
            order by vence_at limit 200 for update skip locked loop
    select * into d from tk_departamentos where company_id = p.company_id and id = p.departamento;
    if p.avisos = 0 then
      for e in select tk_destinatarios(p.id) union select d.responsable_email where d.responsable_email is not null loop
        perform aviso_crear(e, 'comunicado', 'Petición fuera de plazo: ' || tk_codigo(p.numero), p.asunto || ' · ' || d.nombre, tk_enlace(p.id), 'synqalia', null, null, p.company_id);
      end loop;
      if p.estado <> 'espera_tercero' then
        insert into tk_mensajes (company_id, peticion_id, de, departamento, texto)
        values (p.company_id, p.id, 'sistema', p.departamento, 'Vamos con retraso y lo sentimos. Hemos avisado al responsable para que te conteste cuanto antes.');
      end if;
    else
      for e in select tk_admins(p.company_id) loop
        perform aviso_crear(e, 'comunicado', 'Nadie ha contestado ' || tk_codigo(p.numero), p.asunto || ' · ' || d.nombre, tk_enlace(p.id), 'synqalia', null, null, p.company_id);
      end loop;
    end if;
    update tk_peticiones set avisos = avisos + 1, avisado_at = now() where id = p.id;
    perform tk_evento(p, case p.avisos when 0 then 'aviso_responsable' else 'aviso_administrador' end, 'synqalia');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Lo que espera respuesta de esa persona (para «Peticiones», el icono rojo)
create or replace function public.tk_pendientes(p_company text, p_mail text) returns setof jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('tipo', 'ticket', 'grupo', 'Franquiciados', 'id', p.id, 'titulo', 'Responder ' || tk_codigo(p.numero) || ': ' || p.asunto,
           'texto', concat_ws(' · ', l.nombre, d.nombre, case when p.vence_at < now() then 'fuera de plazo' end), 'de', p.autor_nombre, 'desde', p.created_at, 'enlace', tk_enlace(p.id))
    from tk_peticiones p join tk_departamentos d on d.company_id = p.company_id and d.id = p.departamento left join locales l on l.id = p.local_id
   where p.company_id = p_company and p.vence_at is not null and p.estado <> 'resuelta' and p_mail in (select tk_destinatarios(p.id)) $$;

-- ============ permisos ============
do $$ declare f record; begin
  for f in select p.oid::regprocedure s, p.proname n from pg_proc p join pg_namespace x on x.oid = p.pronamespace where x.nspname = 'public' and p.proname like 'tk\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    execute format('grant execute on function %s to service_role', f.s);
    if f.n in ('tk_config', 'tk_bandeja', 'tk_ficha', 'tk_responder', 'tk_mover', 'tk_asignar', 'tk_compartir', 'tk_reenviar', 'tk_externo_guardar',
               'tk_dep_guardar', 'tk_tema_guardar', 'tk_tercero_guardar') then
      execute format('grant execute on function %s to authenticated', f.s);
    end if;
  end loop;
end $$;

-- ============ punto de partida (se cambia desde Ajustes) ============
insert into public.tk_ajustes (company_id) values ('provalliance') on conflict do nothing;
insert into public.tk_departamentos (company_id, id, nombre, tipo, orden) values
  ('provalliance', 'soporte', 'Soporte Maxneo', 'equipo', 1), ('provalliance', 'financiero', 'Financiero', 'equipo', 2),
  ('provalliance', 'compras', 'Central de compras', 'equipo', 3), ('provalliance', 'area_manager', 'Área manager', 'area_manager', 4),
  ('provalliance', 'educacion', 'Educación', 'equipo', 5), ('provalliance', 'comunicacion', 'Comunicación', 'equipo', 6)
on conflict do nothing;
insert into public.tk_terceros (company_id, nombre) values ('provalliance', 'Ganbaru') on conflict do nothing;
insert into public.tk_temas (company_id, origen, clave, nombre, descripcion, departamento, campo, campo_ayuda, texto_ayuda, urgencia, orden) values
  ('provalliance', 'franquiciado', 'maxneo', 'Maxneo', 'Caja, agenda, informes, averías', 'soporte', 'Pantalla o informe', 'Caja, agenda, cierre…', 'Qué estabas haciendo y qué mensaje ha salido', 'No puedo cobrar ahora mismo', 1),
  ('provalliance', 'franquiciado', 'cobro', 'Un cobro o una factura', 'Cargos dobles, importes, recibos', 'financiero', 'Factura o recibo', 'Número, fecha e importe', 'Qué no te cuadra', null, 2),
  ('provalliance', 'franquiciado', 'pedido', 'Un pedido', 'No llega, falta algo, viene roto', 'compras', 'Número de pedido', 'Está en el correo de confirmación', 'Qué falta o qué ha pasado', null, 3),
  ('provalliance', 'franquiciado', 'google', 'Mi ficha de Google', 'Horarios, fotos, reseñas', 'area_manager', '¿Qué hay que cambiar?', 'Horario, fotos, una reseña…', 'Danos los detalles', null, 4),
  ('provalliance', 'franquiciado', 'formacion', 'Formación', 'Plazas, fechas, certificados', 'educacion', 'Curso', 'Nombre o fecha', 'Qué necesitas', null, 5),
  ('provalliance', 'franquiciado', 'otra', 'Otra consulta', 'Contrato, promociones, dudas', 'area_manager', 'Asunto', 'En pocas palabras', 'Cuéntanos', null, 6)
on conflict do nothing;
insert into public.tk_plazos (tema_id, nivel, minutos)
  select t.id, z.nivel, case when t.clave = 'maxneo' then case z.nivel when 1 then 30 when 2 then 240 else 540 end else case z.nivel when 1 then 240 else 540 end end
    from public.tk_temas t cross join (values (1), (2), (3)) z(nivel) where t.company_id = 'provalliance' and t.origen = 'franquiciado'
on conflict do nothing;
