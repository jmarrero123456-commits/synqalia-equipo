-- Educación (20/12/2026, pedido por Jaime): el planning de formación de la red (antes «FormaProv») dentro de Equipo,
-- como un grupo más junto a Works, Expansión, Red, Franquicias y Salones propios.
--   · Formaciones, bloqueos de agenda y festivos por formador (propios, colaboradores como GHD o Wella, externos).
--   · A quién va dirigida cada formación: propios/franquicias, marcas, zonas, área managers y salones sueltos,
--     sobre los locales de Synqalia (ficha del local, «ID de salón»). No hay una lista de salones aparte.
--   · Inscripciones con cupo y lista de espera; enlace público sin usuario (formacion.html) para que cada salón apunte a su gente.
--   · Convocatorias y avisos por correo: se ponen en cola (edu_envios) y los envía en segundo plano la función «educacion»
--     (acción tick, cada 5 minutos). Recordatorios automáticos 7, 2 y 1 día antes. Nunca dentro de una petición web.
--   · Pasar lista y horas de las no asistencias para RRHH.
-- Quién hace qué (edu_rol):
--   formacion = administrador, responsable del grupo Educación o persona con permiso «formacion»: todo.
--   rrhh      = permiso «rrhh»: ve, apunta y decide qué se hace con las horas de las no asistencias.
--   am        = miembro del grupo que lleva salones: ve, apunta gente de los salones destinatarios y escribe notas.
--   consulta  = resto de miembros del grupo: ve el planning y las formaciones.
--   Los bloqueos de agenda solo los ve Formación.
-- Portable: PostgreSQL estándar, company_id + RLS en todas las tablas y las funciones vuelven a filtrar por empresa.
-- pg_cron y pg_net solo son el transporte de hoy del tick; en un servidor propio lo llama cualquier programador de tareas.

-- ---------- grupo de trabajo ----------
insert into public.spaces (id, name, description, sort, company_id)
values ('educacion', 'Educación', 'Planning de formación de la red: formaciones, inscripciones, convocatorias y asistencia', 6, 'provalliance')
on conflict (id) do nothing;

-- ---------- permisos propios del grupo (RRHH y equipo de Formación sin ser responsables del grupo) ----------
create table if not exists public.edu_permisos (
  company_id text not null,
  email text not null,
  rol text not null check (rol in ('formacion', 'rrhh')),
  created_at timestamptz not null default now(),
  created_by text,
  primary key (company_id, email)
);

create or replace function public.edu_rol() returns text
language sql stable security definer set search_path = public as $$
  select case
    when public.app_empresa_actual() is null then 'none'
    when public.is_admin()
      or exists (select 1 from space_members where space_id = 'educacion' and lower(email) = public.me_email() and rol = 'responsable')
      or exists (select 1 from edu_permisos where company_id = public.app_empresa_actual() and lower(email) = public.me_email() and rol = 'formacion')
      then 'formacion'
    when exists (select 1 from edu_permisos where company_id = public.app_empresa_actual() and lower(email) = public.me_email() and rol = 'rrhh')
      then 'rrhh'
    when not public.can_space('educacion') then 'none'
    when exists (select 1 from locales where company_id = public.app_empresa_actual() and lower(responsable_email) = public.me_email())
      then 'am'
    else 'consulta'
  end
$$;
grant execute on function public.edu_rol() to authenticated;

-- ---------- recursos: quien imparte ----------
create table if not exists public.edu_recursos (
  id uuid primary key default gen_random_uuid(),
  company_id text not null,
  tipo text not null check (tipo in ('propio', 'colaborador', 'externo')),
  nombre text not null default '',
  apellidos text not null default '',
  empresa text not null default '',
  sede text not null default '',
  especialidad text not null default '',
  email text not null default '',
  telefono text not null default '',
  coordinador text not null default '',
  activo boolean not null default true,
  fijo boolean not null default true,              -- su columna sale siempre en el planning
  orden int not null default 100,
  created_at timestamptz not null default now()
);
create index if not exists edu_recursos_company_idx on public.edu_recursos(company_id);

-- ---------- contactos de salón: el encargado/a de cada local, destinatario de las convocatorias ----------
create table if not exists public.edu_contactos (
  local_id bigint primary key references public.locales(id) on delete cascade,
  company_id text not null,
  nombre text not null default '',
  email text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text
);

-- ---------- formaciones, bloqueos y festivos ----------
create table if not exists public.edu_sesiones (
  id uuid primary key default gen_random_uuid(),
  company_id text not null,
  tipo text not null default 'formacion' check (tipo in ('formacion', 'bloqueo', 'festivo')),
  recurso_id uuid references public.edu_recursos(id) on delete set null,
  titulo text not null,
  nivel int check (nivel between 1 and 4),
  color text,                                       -- color del Excel original (hex sin #)
  dias date[] not null check (cardinality(dias) > 0),
  inicio date not null,                             -- primer y último día (los pone el disparador)
  fin date not null,
  hora_inicio time,
  hora_fin time,
  zona_horaria text not null default 'peninsula' check (zona_horaria in ('peninsula', 'canarias')),
  horario_texto text not null default '',           -- horario antiguo en texto, si no hay horas
  horas_dia numeric not null default 7,
  lugar text not null default '',
  online boolean not null default false,
  plazas_max int not null default 10,
  plazas_min int not null default 0,
  modelo text not null default '',
  llevar text[] not null default '{}',
  -- {"modelos":["propio"],"marcas":["Oh My Cut!"],"zonas":["Canarias"],"ams":["am@…"],"salones":["123"]}
  -- dentro de cada lista vale cualquiera; entre listas, todas; «salones» se suman; vacío = toda la red
  destinatarios jsonb not null default '{}'::jsonb,
  estado text not null default 'abierta' check (estado in ('abierta', 'cancelada')),
  token uuid not null default gen_random_uuid() unique,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists edu_sesiones_inicio_idx on public.edu_sesiones(company_id, inicio);

create or replace function public.edu_sesion_antes() returns trigger language plpgsql as $$
begin
  new.dias := (select array_agg(d order by d) from (select distinct unnest(new.dias) d) x);
  new.inicio := new.dias[1];
  new.fin := new.dias[array_upper(new.dias, 1)];
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists edu_sesion_antes_trg on public.edu_sesiones;
create trigger edu_sesion_antes_trg before insert or update on public.edu_sesiones
  for each row execute function public.edu_sesion_antes();

create table if not exists public.edu_notas (
  id bigserial primary key,
  company_id text not null,
  sesion_id uuid not null references public.edu_sesiones(id) on delete cascade,
  texto text not null,
  autor text not null default '',
  autor_email text,
  created_at timestamptz not null default now()
);
create index if not exists edu_notas_sesion_idx on public.edu_notas(sesion_id);

-- ---------- inscripciones ----------
create table if not exists public.edu_inscripciones (
  id uuid primary key default gen_random_uuid(),
  company_id text not null,
  sesion_id uuid not null references public.edu_sesiones(id) on delete cascade,
  local_id bigint references public.locales(id) on delete set null,
  salon text not null default '',
  persona text not null,
  puesto text not null default '',
  email text not null default '',
  telefono text not null default '',
  modelo_nombre text not null default '',
  modelo_ok boolean not null default false,
  recursos_ok boolean not null default false,
  confirmado boolean not null default false,
  estado text not null default 'inscrito' check (estado in ('inscrito', 'espera', 'cancelado')),
  asistencia text check (asistencia in ('asistio', 'no_asistio')),
  rrhh text check (rrhh in ('pendiente', 'regularizar', 'recupera', 'justificada')),
  origen text not null default '',
  creado_por text,
  created_at timestamptz not null default now()
);
create index if not exists edu_insc_sesion_idx on public.edu_inscripciones(sesion_id);
create index if not exists edu_insc_company_idx on public.edu_inscripciones(company_id, estado);

-- ---------- convocatorias y cola de correos ----------
create table if not exists public.edu_convocatorias (
  id uuid primary key default gen_random_uuid(),
  company_id text not null,
  tipo text not null check (tipo in ('convocatoria', 'recordatorio')),
  sesion_ids uuid[] not null,
  a_encargados boolean not null default true,
  a_ams boolean not null default true,
  extra text[] not null default '{}',
  asunto text not null default '',
  intro text not null default '',
  destinatarios int not null default 0,
  token uuid not null default gen_random_uuid() unique,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists edu_conv_company_idx on public.edu_convocatorias(company_id, created_at desc);

-- Un correo por fila. Los pone en cola la base de datos; los envía la función «educacion» (tick) en segundo plano.
create table if not exists public.edu_envios (
  id bigserial primary key,
  company_id text not null,
  tipo text not null check (tipo in ('convocatoria', 'recordatorio', 'confirmacion', 'rec7', 'rec2', 'rec1', 'cambio', 'cancelacion')),
  convocatoria_id uuid references public.edu_convocatorias(id) on delete cascade,
  sesion_id uuid references public.edu_sesiones(id) on delete cascade,
  inscripcion_id uuid references public.edu_inscripciones(id) on delete cascade,
  para text not null,
  desde text,                                        -- buzón de Synqalia desde el que sale si no hay buzón de sistema
  estado text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'error', 'omitido')),
  intentos int not null default 0,
  error text,
  created_at timestamptz not null default now(),
  enviado_at timestamptz
);
create index if not exists edu_envios_pend_idx on public.edu_envios(created_at) where estado = 'pendiente';
create index if not exists edu_envios_conv_idx on public.edu_envios(convocatoria_id);
-- un recordatorio de cada tipo por inscripción, como mucho
create unique index if not exists edu_envios_uno_idx on public.edu_envios(inscripcion_id, tipo)
  where tipo in ('confirmacion', 'rec7', 'rec2', 'rec1');

-- =====================================================================
-- Salones = locales de Synqalia en explotación
-- =====================================================================
create or replace function public.edu_region(p_zona text, p_provincia text) returns text
language sql immutable as $$
  select case when p_zona ilike 'canarias' or p_provincia ilike '%palmas%' or p_provincia ilike '%tenerife%' then 'canarias' else 'peninsula' end
$$;

create or replace function public.edu_salones() returns table (
  id bigint, dni text, nombre text, marca text, propio boolean, zona text, provincia text, region text,
  am_email text, am_nombre text, encargado text, encargado_email text)
language sql stable security definer set search_path = public as $$
  select l.id, l.dni, l.nombre, coalesce(l.marca, ''), coalesce(l.propio, false), coalesce(l.zona, ''), coalesce(l.provincia, ''),
         public.edu_region(l.zona, l.provincia),
         lower(coalesce(l.responsable_email, '')),
         coalesce((select m.name from members m where lower(m.email) = lower(l.responsable_email) limit 1), l.responsable, ''),
         coalesce(c.nombre, ''), lower(coalesce(c.email, ''))
  from locales l left join edu_contactos c on c.local_id = l.id
  where l.company_id = public.app_empresa_actual() and l.activo and l.estado = 'explotacion'
    and public.edu_rol() <> 'none'
$$;
grant execute on function public.edu_salones() to authenticated;

-- ¿El salón está entre los destinatarios? (misma regla en la web: educacion.js y formacion.html)
create or replace function public.edu_elegible(p_aud jsonb, p_id bigint, p_propio boolean, p_marca text, p_zona text, p_am text)
returns boolean language sql immutable as $$
  with a as (select coalesce(p_aud, '{}'::jsonb) j),
  n as (select j,
    coalesce(jsonb_array_length(j->'modelos'), 0) nm, coalesce(jsonb_array_length(j->'marcas'), 0) nb,
    coalesce(jsonb_array_length(j->'zonas'), 0) nz, coalesce(jsonb_array_length(j->'ams'), 0) na,
    coalesce(jsonb_array_length(j->'salones'), 0) ns from a)
  select (nm + nb + nz + na + ns = 0)
      or (nm + nb + nz + na > 0
          and (nm = 0 or (j->'modelos') ? (case when p_propio then 'propio' else 'franquicia' end))
          and (nb = 0 or (j->'marcas') ? coalesce(p_marca, ''))
          and (nz = 0 or (j->'zonas') ? coalesce(p_zona, ''))
          and (na = 0 or (j->'ams') ? lower(coalesce(p_am, ''))))
      or (ns > 0 and (j->'salones') ? p_id::text)
  from n
$$;

create or replace function public.edu_local_elegible(p_aud jsonb, p_local bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.edu_elegible(p_aud, l.id, coalesce(l.propio, false), l.marca, l.zona, l.responsable_email)
                   from locales l where l.id = p_local and l.activo and l.estado = 'explotacion'), false)
$$;
revoke all on function public.edu_local_elegible(jsonb, bigint) from public, anon;

create or replace function public.edu_destinatarios_texto(p_aud jsonb) returns text
language plpgsql stable security definer set search_path = public as $$
declare j jsonb := coalesce(p_aud, '{}'::jsonb); parts text[] := '{}'; t text;
begin
  if coalesce(jsonb_array_length(j->'modelos'), 0) = 1 then
    parts := parts || case when j->'modelos' ? 'propio' then 'Salones propios' else 'Franquicias' end;
  end if;
  select string_agg(x, ', ' order by x) into t from jsonb_array_elements_text(coalesce(j->'marcas', '[]')) x;
  if t is not null then parts := parts || t; end if;
  select string_agg('Zona ' || x, ', ') into t from jsonb_array_elements_text(coalesce(j->'zonas', '[]')) x;
  if t is not null then parts := parts || t; end if;
  select string_agg('Área de ' || coalesce((select name from members where lower(email) = x limit 1), x), ', ') into t
    from jsonb_array_elements_text(coalesce(j->'ams', '[]')) x;
  if t is not null then parts := parts || t; end if;
  if coalesce(jsonb_array_length(j->'salones'), 0) > 0 then
    parts := parts || ((case when cardinality(parts) = 0 then '' else '+ ' end) || jsonb_array_length(j->'salones') || ' salón(es) concretos');
  end if;
  return coalesce(nullif(array_to_string(parts, ' · '), ''), 'Toda la red');
end $$;
grant execute on function public.edu_destinatarios_texto(jsonb) to authenticated;

-- =====================================================================
-- Reglas: lista de espera, no asistencias, RRHH
-- =====================================================================
create or replace function public.edu_promover_espera(p_sesion uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s record; n int; e record;
begin
  select * into s from edu_sesiones where id = p_sesion for update;
  if not found then return; end if;
  select count(*) into n from edu_inscripciones where sesion_id = p_sesion and estado = 'inscrito';
  for e in select id from edu_inscripciones where sesion_id = p_sesion and estado = 'espera' order by created_at loop
    exit when n >= s.plazas_max;
    update edu_inscripciones set estado = 'inscrito' where id = e.id;
    n := n + 1;
  end loop;
end $$;
revoke all on function public.edu_promover_espera(uuid) from public, anon, authenticated;

create or replace function public.edu_insc_antes() returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- RRHH solo decide qué se hace con las horas
  if tg_op = 'UPDATE' and public.edu_rol() = 'rrhh' and coalesce(current_setting('role', true), '') <> 'service_role' then
    if (new.sesion_id, new.persona, new.estado, new.asistencia, new.confirmado, new.modelo_ok, new.recursos_ok, new.local_id, new.email)
       is distinct from (old.sesion_id, old.persona, old.estado, old.asistencia, old.confirmado, old.modelo_ok, old.recursos_ok, old.local_id, old.email) then
      raise exception 'RRHH solo puede decidir qué se hace con las horas';
    end if;
  end if;
  if new.asistencia = 'no_asistio' and new.rrhh is null then new.rrhh := 'pendiente';
  elsif new.asistencia is distinct from 'no_asistio' then new.rrhh := null;
  end if;
  return new;
end $$;
drop trigger if exists edu_insc_antes_trg on public.edu_inscripciones;
create trigger edu_insc_antes_trg before insert or update on public.edu_inscripciones
  for each row execute function public.edu_insc_antes();

create or replace function public.edu_insc_despues() returns trigger language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if tg_op = 'DELETE' then
    if old.estado = 'inscrito' then perform public.edu_promover_espera(old.sesion_id); end if;
    insert into audit_log(company_id, owner, accion, detalle)
    values (old.company_id, auth.uid(), 'educacion.inscripcion.borrar', jsonb_build_object('id', old.id, 'sesion', old.sesion_id, 'persona', old.persona, 'por', public.me_email()));
    return old;
  end if;
  if tg_op = 'UPDATE' and old.estado = 'inscrito' and new.estado = 'cancelado' then perform public.edu_promover_espera(new.sesion_id); end if;
  -- confirmación por correo a quien queda inscrito (o pasa de la espera a inscrito) y dejó su email
  if new.estado = 'inscrito' and new.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and (tg_op = 'INSERT' or old.estado is distinct from 'inscrito') then
    select * into s from edu_sesiones where id = new.sesion_id;
    if s.inicio >= current_date then
      insert into edu_envios(company_id, tipo, sesion_id, inscripcion_id, para, desde)
      values (new.company_id, 'confirmacion', new.sesion_id, new.id, lower(new.email), s.created_by)
      on conflict do nothing;
    end if;
  end if;
  if tg_op = 'UPDATE' and (new.asistencia, new.rrhh, new.estado) is distinct from (old.asistencia, old.rrhh, old.estado) then
    insert into audit_log(company_id, owner, accion, detalle)
    values (new.company_id, auth.uid(), 'educacion.inscripcion.cambio', jsonb_build_object('id', new.id, 'sesion', new.sesion_id, 'persona', new.persona,
      'estado', new.estado, 'asistencia', new.asistencia, 'rrhh', new.rrhh, 'por', public.me_email()));
  end if;
  return new;
end $$;
drop trigger if exists edu_insc_despues_trg on public.edu_inscripciones;
create trigger edu_insc_despues_trg after insert or update or delete on public.edu_inscripciones
  for each row execute function public.edu_insc_despues();

create or replace function public.edu_sesion_despues() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.plazas_max > old.plazas_max then perform public.edu_promover_espera(new.id); end if;
  insert into audit_log(company_id, owner, accion, detalle)
  values (coalesce(new.company_id, old.company_id), auth.uid(), 'educacion.sesion.' || lower(tg_op),
    jsonb_build_object('id', coalesce(new.id, old.id), 'titulo', coalesce(new.titulo, old.titulo), 'tipo', coalesce(new.tipo, old.tipo),
      'estado', new.estado, 'por', public.me_email()));
  return coalesce(new, old);
end $$;
drop trigger if exists edu_sesion_despues_trg on public.edu_sesiones;
create trigger edu_sesion_despues_trg after insert or update or delete on public.edu_sesiones
  for each row execute function public.edu_sesion_despues();

-- =====================================================================
-- Inscribir (con control de cupo)
-- =====================================================================
create or replace function public._edu_inscribir(p_sesion uuid, p_local bigint, p_persona text, p_puesto text, p_email text,
  p_telefono text, p_modelo text, p_recursos_ok boolean, p_origen text, p_por text) returns json
language plpgsql security definer set search_path = public as $$
declare s record; n int; st text; nid uuid; nom text; pos int;
begin
  if coalesce(trim(p_persona), '') = '' then raise exception 'Falta el nombre de la persona'; end if;
  select * into s from edu_sesiones where id = p_sesion for update;
  if not found or s.tipo <> 'formacion' then raise exception 'Formación no encontrada'; end if;
  if s.estado = 'cancelada' then raise exception 'Esta formación está cancelada'; end if;
  if s.inicio < current_date then raise exception 'La inscripción a esta formación ya está cerrada'; end if;
  if exists (select 1 from edu_inscripciones where sesion_id = p_sesion and estado <> 'cancelado'
             and lower(trim(persona)) = lower(trim(p_persona)) and local_id is not distinct from p_local) then
    raise exception 'Esta persona ya está inscrita en esta formación';
  end if;
  select count(*) into n from edu_inscripciones where sesion_id = p_sesion and estado = 'inscrito';
  st := case when n < s.plazas_max then 'inscrito' else 'espera' end;
  select l.nombre into nom from locales l where l.id = p_local and l.company_id = s.company_id;
  insert into edu_inscripciones(company_id, sesion_id, local_id, salon, persona, puesto, email, telefono, modelo_nombre, modelo_ok, recursos_ok, origen, estado, creado_por)
  values (s.company_id, p_sesion, p_local, coalesce(nom, ''), trim(p_persona), coalesce(trim(p_puesto), ''), lower(coalesce(trim(p_email), '')),
          coalesce(trim(p_telefono), ''), coalesce(trim(p_modelo), ''),
          (s.modelo = '' or (coalesce(trim(p_modelo), '') <> '' and lower(trim(p_modelo)) <> 'pendiente')),
          coalesce(p_recursos_ok, false), coalesce(p_origen, ''), st, p_por)
  returning id into nid;
  select count(*) into pos from edu_inscripciones where sesion_id = p_sesion and estado = 'espera';
  return json_build_object('id', nid, 'estado', st, 'libres', greatest(0, s.plazas_max - n - case when st = 'inscrito' then 1 else 0 end),
                           'puesto_espera', case when st = 'espera' then pos end);
end $$;
revoke all on function public._edu_inscribir(uuid, bigint, text, text, text, text, text, boolean, text, text) from public, anon, authenticated;

create or replace function public.edu_inscribir(p_sesion uuid, p_local bigint, p_persona text, p_puesto text, p_email text,
  p_telefono text, p_modelo text, p_recursos_ok boolean) returns json
language plpgsql security definer set search_path = public as $$
declare r text := public.edu_rol(); s record;
begin
  if r not in ('formacion', 'rrhh', 'am') then raise exception 'Sin permiso para apuntar personas'; end if;
  select * into s from edu_sesiones where id = p_sesion and company_id = public.app_empresa_actual();
  if not found then raise exception 'Formación no encontrada'; end if;
  if p_local is null then raise exception 'Elige el salón'; end if;
  if r <> 'formacion' and not public.edu_local_elegible(s.destinatarios, p_local) then
    raise exception 'Este salón no está entre los destinatarios de la formación';
  end if;
  return public._edu_inscribir(p_sesion, p_local, p_persona, p_puesto, p_email, p_telefono, p_modelo, p_recursos_ok,
    case r when 'formacion' then 'Formación' when 'am' then 'Área manager' else 'RRHH' end, public.me_email());
end $$;
grant execute on function public.edu_inscribir(uuid, bigint, text, text, text, text, text, boolean) to authenticated;

-- =====================================================================
-- Página pública de inscripción (formacion.html, sin usuario): solo por estas funciones
-- =====================================================================
create or replace function public._edu_sesion_publica(s public.edu_sesiones) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'token', s.token, 'titulo', s.titulo, 'nivel', s.nivel, 'dias', s.dias, 'inicio', s.inicio, 'fin', s.fin,
    'hora_inicio', to_char(s.hora_inicio, 'HH24:MI'), 'hora_fin', to_char(s.hora_fin, 'HH24:MI'), 'zona_horaria', s.zona_horaria,
    'horario_texto', s.horario_texto, 'lugar', s.lugar, 'online', s.online, 'modelo', s.modelo, 'llevar', s.llevar,
    'plazas_max', s.plazas_max, 'destinatarios', public.edu_destinatarios_texto(s.destinatarios),
    'salones', (select coalesce(json_agg(l.id), '[]'::json) from locales l
                where l.company_id = s.company_id and l.activo and l.estado = 'explotacion'
                  and public.edu_elegible(s.destinatarios, l.id, coalesce(l.propio, false), l.marca, l.zona, l.responsable_email)),
    'formador', (select case when r.tipo = 'colaborador' then r.empresa else trim(r.nombre || ' ' || r.apellidos) end from edu_recursos r where r.id = s.recurso_id),
    'libres', greatest(0, s.plazas_max - (select count(*) from edu_inscripciones e where e.sesion_id = s.id and e.estado = 'inscrito')),
    'abierta', (s.estado = 'abierta' and s.inicio >= current_date))
$$;
revoke all on function public._edu_sesion_publica(public.edu_sesiones) from public, anon, authenticated;

-- ?s=<token de formación>  |  ?c=<token de convocatoria>
create or replace function public.edu_publico_info(p_sesion uuid default null, p_convocatoria uuid default null) returns json
language plpgsql stable security definer set search_path = public as $$
declare res json; c record; emp text; ids uuid[];
begin
  if p_sesion is not null then
    select company_id into emp from edu_sesiones where token = p_sesion and tipo = 'formacion';
    if emp is null then return null; end if;
    select array_agg(id) into ids from edu_sesiones where token = p_sesion;
    select json_agg(public._edu_sesion_publica(s)) into res from edu_sesiones s where s.token = p_sesion and s.tipo = 'formacion';
  elsif p_convocatoria is not null then
    select * into c from edu_convocatorias where token = p_convocatoria;
    if not found then return null; end if;
    emp := c.company_id; ids := c.sesion_ids;
    select coalesce(json_agg(public._edu_sesion_publica(s) order by s.inicio), '[]'::json) into res
    from edu_sesiones s where s.id = any(c.sesion_ids) and s.tipo = 'formacion' and s.company_id = c.company_id;
  else
    return null;
  end if;
  return json_build_object('sesiones', res,
    'salones', (select coalesce(json_agg(json_build_object('id', l.id, 'nombre', l.nombre, 'region', public.edu_region(l.zona, l.provincia)) order by l.nombre), '[]'::json)
                from locales l where l.company_id = emp and l.activo and l.estado = 'explotacion'
                  and exists (select 1 from edu_sesiones s where s.company_id = emp and s.tipo = 'formacion'
                              and s.id = any(ids)
                              and public.edu_elegible(s.destinatarios, l.id, coalesce(l.propio, false), l.marca, l.zona, l.responsable_email))));
end $$;
grant execute on function public.edu_publico_info(uuid, uuid) to anon, authenticated;

create or replace function public.edu_publico_inscribir(p_token uuid, p_local bigint, p_persona text, p_puesto text, p_email text,
  p_telefono text, p_modelo text, p_recursos_ok boolean) returns json
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  select * into s from edu_sesiones where token = p_token and tipo = 'formacion';
  if not found then raise exception 'Enlace no válido'; end if;
  if p_local is null then raise exception 'Elige tu salón'; end if;
  if not public.edu_local_elegible(s.destinatarios, p_local)
     or not exists (select 1 from locales where id = p_local and company_id = s.company_id) then
    raise exception 'Tu salón no está entre los destinatarios de esta formación';
  end if;
  if (select count(*) from edu_inscripciones where sesion_id = s.id and created_at > now() - interval '1 minute') > 30 then
    raise exception 'Demasiadas solicitudes, inténtalo en un minuto';
  end if;
  return public._edu_inscribir(s.id, p_local, left(p_persona, 120), left(p_puesto, 80), left(p_email, 160), left(p_telefono, 40),
    left(p_modelo, 120), p_recursos_ok, 'Enlace de inscripción', null);
end $$;
grant execute on function public.edu_publico_inscribir(uuid, bigint, text, text, text, text, text, boolean) to anon, authenticated;

-- =====================================================================
-- Convocatorias y avisos: se ponen en cola y salen en segundo plano
-- =====================================================================
create or replace function public.edu_convocar(p_tipo text, p_sesiones uuid[], p_encargados boolean, p_ams boolean,
  p_extra text[], p_asunto text, p_intro text) returns json
language plpgsql security definer set search_path = public as $$
declare emp text := public.app_empresa_actual(); cid uuid; n int;
begin
  if public.edu_rol() <> 'formacion' then raise exception 'Solo el equipo de Formación envía convocatorias'; end if;
  if p_tipo not in ('convocatoria', 'recordatorio') then raise exception 'Tipo no válido'; end if;
  if coalesce(cardinality(p_sesiones), 0) = 0 then raise exception 'Elige al menos una formación'; end if;
  insert into edu_convocatorias(company_id, tipo, sesion_ids, a_encargados, a_ams, extra, asunto, intro, created_by)
  values (emp, p_tipo, p_sesiones, coalesce(p_encargados, false), coalesce(p_ams, false), coalesce(p_extra, '{}'),
          coalesce(p_asunto, ''), coalesce(p_intro, ''), public.me_email())
  returning id into cid;
  with sal as (
    select l.id, l.responsable_email, c.email enc
    from locales l left join edu_contactos c on c.local_id = l.id
    where l.company_id = emp and l.activo and l.estado = 'explotacion'
      and exists (select 1 from edu_sesiones s where s.id = any(p_sesiones) and s.company_id = emp
                  and public.edu_elegible(s.destinatarios, l.id, coalesce(l.propio, false), l.marca, l.zona, l.responsable_email))
  ), para as (
    select lower(enc) e from sal where p_encargados and coalesce(enc, '') <> ''
    union select lower(responsable_email) from sal where p_ams and coalesce(responsable_email, '') <> ''
    union select lower(trim(x)) from unnest(coalesce(p_extra, '{}')) x
  )
  insert into edu_envios(company_id, tipo, convocatoria_id, para, desde)
  select emp, p_tipo, cid, e, public.me_email() from para where e ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
  get diagnostics n = row_count;
  update edu_convocatorias set destinatarios = n where id = cid;
  insert into audit_log(company_id, owner, accion, detalle)
  values (emp, auth.uid(), 'educacion.convocatoria', jsonb_build_object('id', cid, 'tipo', p_tipo, 'sesiones', p_sesiones, 'destinatarios', n, 'por', public.me_email()));
  return json_build_object('id', cid, 'destinatarios', n, 'token', (select token from edu_convocatorias where id = cid));
end $$;
grant execute on function public.edu_convocar(text, uuid[], boolean, boolean, text[], text, text) to authenticated;

-- Avisar a los inscritos de un cambio (fecha, hora, lugar) o de la cancelación
create or replace function public.edu_avisar(p_sesion uuid, p_tipo text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if public.edu_rol() <> 'formacion' then raise exception 'Solo el equipo de Formación avisa a los inscritos'; end if;
  if p_tipo not in ('cambio', 'cancelacion') then raise exception 'Tipo no válido'; end if;
  insert into edu_envios(company_id, tipo, sesion_id, inscripcion_id, para, desde)
  select e.company_id, p_tipo, e.sesion_id, e.id, lower(e.email), public.me_email()
  from edu_inscripciones e join edu_sesiones s on s.id = e.sesion_id
  where e.sesion_id = p_sesion and s.company_id = public.app_empresa_actual() and e.estado <> 'cancelado'
    and e.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.edu_avisar(uuid, text) to authenticated;

-- Recordatorios 7, 2 y 1 día antes (lo llama el tick; uno de cada por inscripción)
create or replace function public.edu_programar_recordatorios() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- rec7: faltan de 3 a 7 días · rec2: faltan 2 · rec1: falta 1 (el índice único evita repetir)
  insert into edu_envios(company_id, tipo, sesion_id, inscripcion_id, para, desde)
  select e.company_id, case when s.inicio - current_date >= 3 then 'rec7' when s.inicio - current_date = 2 then 'rec2' else 'rec1' end,
         e.sesion_id, e.id, lower(e.email), s.created_by
  from edu_inscripciones e join edu_sesiones s on s.id = e.sesion_id
  where e.estado = 'inscrito' and s.estado = 'abierta' and s.tipo = 'formacion'
    and s.inicio - current_date between 1 and 7
    and e.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.edu_programar_recordatorios() from public, anon, authenticated;

-- =====================================================================
-- RLS
-- =====================================================================
alter table public.edu_permisos enable row level security;
alter table public.edu_recursos enable row level security;
alter table public.edu_contactos enable row level security;
alter table public.edu_sesiones enable row level security;
alter table public.edu_notas enable row level security;
alter table public.edu_inscripciones enable row level security;
alter table public.edu_convocatorias enable row level security;
alter table public.edu_envios enable row level security;
revoke all on public.edu_permisos, public.edu_recursos, public.edu_contactos, public.edu_sesiones, public.edu_notas,
  public.edu_inscripciones, public.edu_convocatorias, public.edu_envios from anon;

drop policy if exists edu_perm_ver on public.edu_permisos;
create policy edu_perm_ver on public.edu_permisos for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) <> 'none');
drop policy if exists edu_perm_w on public.edu_permisos;
create policy edu_perm_w on public.edu_permisos for all to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion')
  with check (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion');

drop policy if exists edu_rec_ver on public.edu_recursos;
create policy edu_rec_ver on public.edu_recursos for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) <> 'none');
drop policy if exists edu_rec_w on public.edu_recursos;
create policy edu_rec_w on public.edu_recursos for all to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion')
  with check (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion');

drop policy if exists edu_con_ver on public.edu_contactos;
create policy edu_con_ver on public.edu_contactos for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion');
drop policy if exists edu_con_w on public.edu_contactos;
create policy edu_con_w on public.edu_contactos for all to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion')
  with check (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion');

drop policy if exists edu_ses_ver on public.edu_sesiones;
create policy edu_ses_ver on public.edu_sesiones for select to authenticated
  using (company_id = (select public.app_empresa_actual())
         and ((select public.edu_rol()) = 'formacion' or ((select public.edu_rol()) <> 'none' and tipo <> 'bloqueo')));
drop policy if exists edu_ses_w on public.edu_sesiones;
create policy edu_ses_w on public.edu_sesiones for all to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion')
  with check (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion');

drop policy if exists edu_nota_ver on public.edu_notas;
create policy edu_nota_ver on public.edu_notas for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) <> 'none');
drop policy if exists edu_nota_ins on public.edu_notas;
create policy edu_nota_ins on public.edu_notas for insert to authenticated
  with check (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) in ('formacion', 'rrhh', 'am')
              and lower(coalesce(autor_email, '')) = (select public.me_email()));
drop policy if exists edu_nota_del on public.edu_notas;
create policy edu_nota_del on public.edu_notas for delete to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion');

drop policy if exists edu_insc_ver on public.edu_inscripciones;
create policy edu_insc_ver on public.edu_inscripciones for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) <> 'none');
drop policy if exists edu_insc_form on public.edu_inscripciones;
create policy edu_insc_form on public.edu_inscripciones for all to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion')
  with check (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion');
drop policy if exists edu_insc_rrhh on public.edu_inscripciones;
create policy edu_insc_rrhh on public.edu_inscripciones for update to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'rrhh')
  with check (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'rrhh');

drop policy if exists edu_conv_ver on public.edu_convocatorias;
create policy edu_conv_ver on public.edu_convocatorias for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion');

drop policy if exists edu_env_ver on public.edu_envios;
create policy edu_env_ver on public.edu_envios for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.edu_rol()) = 'formacion');

-- =====================================================================
-- Tick en segundo plano (cada 5 minutos, de 7:00 a 21:50 hora peninsular): recordatorios a la cola y,
-- si hay correos pendientes, la función «educacion» envía un lote
-- =====================================================================
create table if not exists public.edu_ajustes (
  clave text primary key,
  valor text not null,
  updated_at timestamptz not null default now()
);
alter table public.edu_ajustes enable row level security;
revoke all on public.edu_ajustes from anon, authenticated;
insert into public.edu_ajustes (clave, valor)
values ('cron_secret', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (clave) do nothing;

create or replace function public.edu_tick_llamar() returns bigint
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  perform public.edu_programar_recordatorios();     -- recordatorios de 7, 2 y 1 día: a la cola
  if not exists (select 1 from edu_envios where estado = 'pendiente' and intentos < 5) then
    return null;                                    -- nada que enviar: no se llama a la función
  end if;
  select valor into u from edu_ajustes where clave = 'funcion_url';
  select valor into s from edu_ajustes where clave = 'cron_secret';
  return net.http_post(
    url := coalesce(u, 'https://bijxbyoahhbvvegvwrlu.supabase.co/functions/v1/educacion'),
    body := jsonb_build_object('op', 'tick'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', s),
    timeout_milliseconds := 120000);
end $$;
revoke all on function public.edu_tick_llamar() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'educacion';
    perform cron.schedule('educacion', '*/5 6-20 * * *', 'select public.edu_tick_llamar()');
  end if;
end $$;
