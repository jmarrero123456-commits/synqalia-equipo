-- Buzón de mejoras (22/12/2026)
-- Cada persona propone mejoras o deja comentarios; el administrador (que los usuarios ven siempre como «Desarrollador»)
-- los responde y, si los aprueba, escribe un ENCARGO aparte. Solo el encargo aprobado pasa a desarrollo: el texto de la
-- persona se guarda como dato y nunca forma parte del encargo.
-- Portable: PostgreSQL estándar. Las tablas no se leen directamente desde el navegador (RLS sin políticas ni permisos):
-- todo pasa por funciones que filtran por empresa y persona, y que nunca devuelven a los usuarios quién hay detrás de
-- «Desarrollador». Archivos por lib/storage (almacén privado «mejoras»). Solo añade: no cambia datos existentes.

create table if not exists public.mejoras (
  id           bigint generated always as identity primary key,
  company_id   text not null,
  email        text not null,
  tipo         text not null check (tipo in ('mejora', 'nuevo', 'fallo', 'comentario')),
  titulo       text not null check (length(titulo) between 3 and 140),
  problema     text not null check (length(problema) between 3 and 4000),
  deseo        text check (length(deseo) <= 4000),
  impacto      text check (length(impacto) <= 500),
  modulo       text check (length(modulo) <= 60),
  pantalla     text check (length(pantalla) <= 300),
  grupo        text,
  estado       text not null default 'pendiente' check (estado in
                 ('pendiente', 'aclarar', 'aprobada', 'aplazada', 'rechazada', 'unida', 'desarrollo', 'revisar', 'publicada', 'contestada')),
  unida_a      bigint references public.mejoras(id),
  dev_leido    boolean not null default false,   -- false: hay algo de la persona que el desarrollador no ha visto
  sol_leido    boolean not null default true,    -- false: hay una respuesta que la persona no ha visto
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (tipo = 'comentario' or length(deseo) >= 3),
  check ((estado = 'unida') = (unida_a is not null)),
  check (unida_a is distinct from id)
);
create index if not exists mejoras_empresa_idx on public.mejoras (company_id, updated_at desc);
create index if not exists mejoras_persona_idx on public.mejoras (company_id, email, updated_at desc);
create index if not exists mejoras_unida_idx on public.mejoras (unida_a) where unida_a is not null;

create table if not exists public.mejora_mensajes (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  mejora_id   bigint not null references public.mejoras(id) on delete cascade,
  de_dev      boolean not null,
  email       text not null,                      -- quién lo escribió (solo auditoría; no sale al navegador)
  accion      text not null default 'mensaje',
  texto       text not null check (length(texto) between 1 and 4000),
  created_at  timestamptz not null default now()
);
create index if not exists mejora_mensajes_idx on public.mejora_mensajes (mejora_id, id);

-- Lo que se desarrolla. Cada versión queda fija: para cambiarla se aprueba otra.
create table if not exists public.mejora_encargos (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  mejora_id     bigint not null references public.mejoras(id) on delete cascade,
  version       integer not null,
  que           text not null check (length(que) between 3 and 6000),
  donde         text not null check (length(donde) between 1 and 1000),
  quien         text not null check (length(quien) between 1 and 1000),
  comprobar     text not null check (length(comprobar) between 1 and 2000),
  aprobado_por  text not null,
  aprobado_at   timestamptz not null default now(),
  unique (mejora_id, version)
);

create table if not exists public.mejora_archivos (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  mejora_id   bigint not null references public.mejoras(id) on delete cascade,
  ref         text not null unique check (ref like 'sq:mejoras/%'),
  nombre      text not null check (length(nombre) between 1 and 200),
  created_at  timestamptz not null default now()
);
create index if not exists mejora_archivos_idx on public.mejora_archivos (mejora_id);

-- Mientras «abierto» sea false, el buzón solo existe para el administrador (también con «Ver como»)
create table if not exists public.mejora_ajustes (
  company_id  text primary key,
  abierto     boolean not null default false,
  updated_at  timestamptz not null default now()
);
alter table public.mejora_ajustes enable row level security;
revoke all on public.mejora_ajustes from anon, authenticated;

alter table public.mejoras enable row level security;
alter table public.mejora_mensajes enable row level security;
alter table public.mejora_encargos enable row level security;
alter table public.mejora_archivos enable row level security;
revoke all on public.mejoras, public.mejora_mensajes, public.mejora_encargos, public.mejora_archivos from anon, authenticated;

-- Un encargo aprobado no se edita
create or replace function public.mejora_encargo_fijo() returns trigger
language plpgsql set search_path = public as $$
begin raise exception 'Un encargo aprobado no se puede cambiar: aprueba una versión nueva'; end $$;
drop trigger if exists mejora_encargo_fijo on public.mejora_encargos;
create trigger mejora_encargo_fijo before update on public.mejora_encargos for each row execute function public.mejora_encargo_fijo();

-- ---------- Piezas internas ----------
-- Quita caracteres invisibles o de control (en un encargo no puede haber texto que no se vea)
create or replace function public.mejora_limpio(p text) returns text language sql immutable set search_path = public as $$
  select nullif(btrim(regexp_replace(replace(coalesce(p, ''), E'\r', ''),
    '[\u0001-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\U000E0000-\U000E007F]', '', 'g'), E' \n\t'), '') $$;

create or replace function public.mejora_registro(p_id bigint, p_accion text, p_detalle jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = public as $$
  insert into audit_log(company_id, owner, accion, detalle)
  values (app_empresa_actual(), app_uid(), 'mejoras.' || p_accion, jsonb_build_object('id', p_id, 'por', me_email()) || coalesce(p_detalle, '{}'::jsonb)) $$;

create or replace function public.mejora_exige_dev() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() or app_empresa_actual() is null or not sesion_verificada() then
    raise exception 'Solo el desarrollador puede hacer esto' using errcode = '42501';
  end if;
  return app_empresa_actual();
end $$;

-- ¿Puede usar el buzón quien llama? Se mira la cuenta real, para que el administrador pueda comprobarlo con «Ver como».
create or replace function public.mejora_acceso() returns boolean
language sql stable security definer set search_path = public as $$
  select app_empresa_actual() is not null and (
    exists (select 1 from mejora_ajustes where company_id = app_empresa_actual() and abierto)
    or exists (select 1 from members where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) and role = 'admin' and company_id = app_empresa_actual())) $$;

-- ---------- Lectura (STABLE: también valen con «Ver como») ----------
-- Lo que enseña la campana y la lista. Al usuario, solo lo suyo; al desarrollador, todo lo de su empresa.
create or replace function public.mejoras_lista() returns jsonb
language sql stable security definer set search_path = public as $$
  with yo as (select app_empresa_actual() co, me_email() em, is_admin() dev),
  f as (
    select m.*, p.estado as estado_principal, yo.dev,
           (select x.texto from mejora_mensajes x where x.mejora_id = m.id and x.de_dev order by x.id desc limit 1) as respuesta,
           (select count(*) from mejoras h where h.unida_a = m.id) as unidas
      from yo join mejoras m on m.company_id = yo.co and (yo.dev or m.email = yo.em)
      left join mejoras p on p.id = m.unida_a
     order by m.updated_at desc limit 1000)
  select jsonb_build_object(
    'dev', (select dev from yo),
    'abierto', exists (select 1 from mejora_ajustes a, yo where a.company_id = yo.co and a.abierto),
    'lista', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'tipo', tipo, 'titulo', titulo, 'modulo', modulo, 'creada', created_at, 'cambio', updated_at,
        'estado', case when not dev and estado = 'revisar' then 'desarrollo' else estado end,
        'estado_principal', case when not dev and estado_principal = 'revisar' then 'desarrollo' else estado_principal end,
        'nuevo', case when dev then not dev_leido else not sol_leido end,
        'respuesta', left(respuesta, 200))
      || case when dev then jsonb_build_object('de', persona_nombre(company_id, email), 'grupo', grupo, 'unida_a', unida_a, 'unidas', unidas) else '{}'::jsonb end
      order by updated_at desc) from f), '[]'::jsonb))
  where mejora_acceso() $$;

create or replace function public.mejora_detalle(p_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  with yo as (select app_empresa_actual() co, me_email() em, is_admin() dev),
  m as (select x.*, yo.dev from yo join mejoras x on x.id = p_id and x.company_id = yo.co and (yo.dev or x.email = yo.em))
  select jsonb_build_object(
      'id', m.id, 'tipo', m.tipo, 'titulo', m.titulo, 'problema', m.problema, 'deseo', m.deseo, 'impacto', m.impacto,
      'modulo', m.modulo, 'pantalla', m.pantalla, 'creada', m.created_at,
      'estado', case when not m.dev and m.estado = 'revisar' then 'desarrollo' else m.estado end,
      'estado_principal', (select case when not m.dev and p.estado = 'revisar' then 'desarrollo' else p.estado end from mejoras p where p.id = m.unida_a),
      'mensajes', coalesce((select jsonb_agg(jsonb_build_object('dev', x.de_dev, 'accion', x.accion, 'texto', x.texto, 'fecha', x.created_at) order by x.id)
                              from mejora_mensajes x where x.mejora_id = m.id), '[]'::jsonb),
      'archivos', coalesce((select jsonb_agg(jsonb_build_object('ref', a.ref, 'nombre', a.nombre) order by a.id)
                              from mejora_archivos a where a.mejora_id = m.id), '[]'::jsonb))
    || case when m.dev then jsonb_build_object(
      'de', persona_nombre(m.company_id, m.email), 'grupo', m.grupo, 'unida_a', m.unida_a,
      'unidas', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'titulo', h.titulo, 'de', persona_nombre(h.company_id, h.email)) order by h.id)
                            from mejoras h where h.unida_a = m.id), '[]'::jsonb),
      'encargo', (select jsonb_build_object('version', e.version, 'que', e.que, 'donde', e.donde, 'quien', e.quien, 'comprobar', e.comprobar, 'fecha', e.aprobado_at)
                    from mejora_encargos e where e.mejora_id = m.id order by e.version desc limit 1)) else '{}'::jsonb end
  from m where mejora_acceso() $$;

-- ---------- Escritura: la persona ----------
create or replace function public.mejora_crear(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); yo text := me_email(); v bigint; a jsonb; pre text; t text := p ->> 'tipo';
begin
  if co is null or coalesce(yo, '') = '' then raise exception 'Inicia sesión' using errcode = '42501'; end if;
  if not mejora_acceso() then raise exception 'El buzón de mejoras todavía no está abierto' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mejoras' || co || yo, 7));
  if (select count(*) from mejoras where company_id = co and email = yo and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Has enviado muchas propuestas hoy. Prueba mañana.';
  end if;
  if length(coalesce(mejora_limpio(p ->> 'titulo'), '')) < 3 then raise exception 'Falta el título'; end if;
  if length(coalesce(mejora_limpio(p ->> 'problema'), '')) < 3 then raise exception 'Falta la explicación'; end if;
  if t is distinct from 'comentario' and length(coalesce(mejora_limpio(p ->> 'deseo'), '')) < 3 then raise exception 'Falta qué te gustaría que hiciera'; end if;
  insert into mejoras(company_id, email, tipo, titulo, problema, deseo, impacto, modulo, pantalla, grupo)
  values (co, yo, t, left(mejora_limpio(p ->> 'titulo'), 140), left(mejora_limpio(p ->> 'problema'), 4000),
          case when t <> 'comentario' then left(mejora_limpio(p ->> 'deseo'), 4000) end, left(mejora_limpio(p ->> 'impacto'), 500),
          left(mejora_limpio(p ->> 'modulo'), 60), left(mejora_limpio(p ->> 'pantalla'), 300),
          (select string_agg(s.name, ' · ' order by s.name) from space_members sm join spaces s on s.id = sm.space_id
            where lower(sm.email) = yo and s.company_id = co))
  returning id into v;
  pre := 'sq:mejoras/' || co || '/' || app_uid()::text || '/';
  if jsonb_typeof(p -> 'archivos') = 'array' then
    if jsonb_array_length(p -> 'archivos') > 5 then raise exception 'Como máximo, 5 archivos'; end if;
    for a in select * from jsonb_array_elements(p -> 'archivos') loop
      if left(coalesce(a ->> 'ref', ''), length(pre)) <> pre or (a ->> 'ref') ~ '(^|/)\.\.?(/|$)' then raise exception 'Archivo no válido'; end if;
      insert into mejora_archivos(company_id, mejora_id, ref, nombre) values (co, v, a ->> 'ref', left(coalesce(mejora_limpio(a ->> 'nombre'), 'archivo'), 200));
    end loop;
  end if;
  perform mejora_registro(v, 'enviada', jsonb_build_object('tipo', t));
  return v;
end $$;

create or replace function public.mejora_escribir(p_id bigint, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); yo text := me_email(); m mejoras; tx text := left(mejora_limpio(p_texto), 4000);
begin
  if not mejora_acceso() then raise exception 'El buzón de mejoras todavía no está abierto' using errcode = '42501'; end if;
  select * into m from mejoras where id = p_id and company_id = co and email = yo for update;
  if not found then raise exception 'No existe esta propuesta' using errcode = '42501'; end if;
  if tx is null then raise exception 'Escribe algo'; end if;
  if m.estado in ('rechazada', 'publicada', 'contestada', 'unida') then raise exception 'Esta propuesta ya está cerrada. Envía una nueva.'; end if;
  if (select count(*) from mejora_mensajes where mejora_id = p_id and not de_dev and created_at > now() - interval '1 day') >= 30 then raise exception 'Demasiados mensajes hoy'; end if;
  insert into mejora_mensajes(company_id, mejora_id, de_dev, email, texto) values (co, p_id, false, yo, tx);
  update mejoras set dev_leido = false, updated_at = now(), estado = case when estado = 'aclarar' then 'pendiente' else estado end where id = p_id;
  perform mejora_registro(p_id, 'mensaje');
end $$;

create or replace function public.mejora_vista(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if is_admin() then update mejoras set dev_leido = true where id = p_id and company_id = app_empresa_actual() and not dev_leido; end if;
  update mejoras set sol_leido = true where id = p_id and company_id = app_empresa_actual() and email = me_email() and not sol_leido;
end $$;

-- ---------- Escritura: el desarrollador ----------
create or replace function public.mejora_decidir(p_id bigint, p_accion text, p_texto text default null, p_encargo jsonb default null, p_unir bigint default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  co text := mejora_exige_dev(); yo text := me_email(); m mejoras; q mejoras; nuevo text; ver int; h record;
  tx text := left(mejora_limpio(p_texto), 4000);
begin
  select * into m from mejoras where id = p_id and company_id = co for update;
  if not found then raise exception 'No existe esta propuesta' using errcode = '42501'; end if;
  nuevo := case
    when p_accion = 'aclarar'   and m.estado in ('pendiente', 'aplazada') then 'aclarar'
    when p_accion = 'aprobar'   and m.tipo <> 'comentario' and m.estado in ('pendiente', 'aclarar', 'aplazada', 'rechazada', 'aprobada', 'desarrollo', 'revisar') then 'aprobada'
    when p_accion = 'aplazar'   and m.estado in ('pendiente', 'aclarar', 'aprobada') then 'aplazada'
    when p_accion = 'rechazar'  and m.estado not in ('rechazada', 'publicada', 'unida', 'contestada') then 'rechazada'
    when p_accion = 'contestar' and m.tipo = 'comentario' and m.estado in ('pendiente', 'aclarar') then 'contestada'
    when p_accion = 'unir'      and m.estado in ('pendiente', 'aclarar', 'aplazada') then 'unida'
    when p_accion = 'entregar'  and m.estado = 'aprobada' then 'desarrollo'
    when p_accion = 'publicar'  and m.estado in ('aprobada', 'desarrollo', 'revisar') then 'publicada'
    when p_accion = 'mensaje'   and m.estado not in ('rechazada', 'publicada', 'unida', 'contestada') then m.estado
  end;
  if nuevo is null then raise exception 'Esta acción no se puede hacer con la propuesta en su estado actual. Vuelve a abrirla.'; end if;
  if p_accion in ('aclarar', 'aplazar', 'rechazar', 'contestar', 'publicar', 'mensaje') and tx is null then raise exception 'Escribe el texto que verá la persona'; end if;

  if p_accion = 'aprobar' then
    if mejora_limpio(p_encargo ->> 'que') is null or mejora_limpio(p_encargo ->> 'donde') is null
       or mejora_limpio(p_encargo ->> 'quien') is null or mejora_limpio(p_encargo ->> 'comprobar') is null then
      raise exception 'Completa los cuatro apartados del encargo';
    end if;
    select coalesce(max(version), 0) + 1 into ver from mejora_encargos where mejora_id = p_id;
    insert into mejora_encargos(company_id, mejora_id, version, que, donde, quien, comprobar, aprobado_por)
    values (co, p_id, ver, mejora_limpio(p_encargo ->> 'que'), mejora_limpio(p_encargo ->> 'donde'), mejora_limpio(p_encargo ->> 'quien'),
            mejora_limpio(p_encargo ->> 'comprobar'), yo);
  end if;

  if p_accion = 'unir' then
    select * into q from mejoras where id = p_unir and company_id = co for update;
    if not found or q.id = m.id or q.estado = 'unida' then raise exception 'Elige otra propuesta que no esté unida ya'; end if;
    update mejoras set unida_a = q.id where unida_a = m.id;
  end if;

  update mejoras set estado = nuevo, unida_a = case when p_accion = 'unir' then q.id end, dev_leido = true, updated_at = now(),
         sol_leido = case when p_accion = 'entregar' or (p_accion = 'aprobar' and m.estado in ('aprobada', 'desarrollo', 'revisar')) then sol_leido else email = yo end
   where id = p_id;
  if tx is not null and p_accion <> 'entregar' then
    insert into mejora_mensajes(company_id, mejora_id, de_dev, email, accion, texto) values (co, p_id, true, yo, p_accion, tx);
  end if;

  -- Quien pidió lo mismo se entera de lo que pase con la principal
  if p_accion in ('publicar', 'rechazar', 'aplazar') or (p_accion = 'aprobar' and ver = 1) then
    for h in select id, email from mejoras where unida_a = p_id loop
      update mejoras set sol_leido = (h.email = yo), updated_at = now() where id = h.id;
      if tx is not null then insert into mejora_mensajes(company_id, mejora_id, de_dev, email, accion, texto) values (co, h.id, true, yo, p_accion, tx); end if;
    end loop;
  end if;
  perform mejora_registro(p_id, p_accion, jsonb_strip_nulls(jsonb_build_object('antes', m.estado, 'despues', nuevo, 'version', ver, 'unida_a', p_unir)));
end $$;

create or replace function public.mejoras_abrir(p_abierto boolean) returns void
language plpgsql security definer set search_path = public as $$
declare co text := mejora_exige_dev();
begin
  insert into mejora_ajustes(company_id, abierto) values (co, coalesce(p_abierto, false))
  on conflict (company_id) do update set abierto = excluded.abierto, updated_at = now();
  perform mejora_registro(null, case when p_abierto then 'abierto' else 'cerrado' end);
end $$;

-- ---------- Archivos: almacén privado, siempre por la puerta de archivos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mejoras', 'mejoras', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'])
on conflict (id) do nothing;
drop policy if exists mejoras_files_upload on storage.objects;
create policy mejoras_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'mejoras' and split_part(name, '/', 1) = (select public.app_empresa_actual()) and split_part(name, '/', 2) = (select public.app_uid())::text);

create or replace function public.archivo_puede(p_bucket text, p_ruta text) returns boolean
language sql stable security definer set search_path = public as $$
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
    else false end, false) $$;

-- ---------- Permisos ----------
do $$ declare f text; begin
  foreach f in array array['mejora_encargo_fijo()', 'mejora_limpio(text)', 'mejora_registro(bigint, text, jsonb)', 'mejora_exige_dev()', 'mejora_acceso()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['mejoras_lista()', 'mejora_detalle(bigint)', 'mejora_crear(jsonb)', 'mejora_escribir(bigint, text)', 'mejora_vista(bigint)',
                           'mejora_decidir(bigint, text, text, jsonb, bigint)', 'mejoras_abrir(boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
