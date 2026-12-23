-- Synqalia · Locations · Visibilidad en asistentes de IA (Jaime, 23/12/2026): piloto de 4 semanas en 14 ciudades.
-- Cada ronda pregunta a ChatGPT (semanal) y a Gemini, Claude y Grok (cada 4 semanas) por peluquerías de cada ciudad, sin nombrar
-- nuestras marcas, y anota qué marcas nuestras y qué competidores salen.
--   vis_preparar()  (cada día)       crea las preguntas de la ronda que toca, cierra el piloto y borra textos de más de 90 días
--   vis_tomar()     (función)        reparte preguntas pendientes, sin pasar del tope de gasto
--   vis_guardar()   (función)        guarda la respuesta y calcula su coste
-- PostgreSQL estándar. Las tablas no se leen desde la web: solo por vis_panel/vis_textos (administrador y marketing) y por la
-- función «visibilidad». Los importes son privados del propietario de Synqalia y solo salen por esa función.

create table if not exists public.vis_config (
  company_id  text primary key references public.empresas(id),
  activa      boolean not null default false,
  arranque    date,
  semanas     int not null default 4 check (semanas between 1 and 520),
  tope_usd    numeric not null default 45 check (tope_usd > 0),   -- tope del gasto total acumulado
  parada      text,                                               -- 'tope' cuando se ha parado sola
  fin_avisado timestamptz,
  updated_at  timestamptz not null default now(),
  updated_by  text
);
create table if not exists public.vis_secretos (clave text primary key, valor text not null);
create table if not exists public.vis_marcas (
  company_id text not null references public.empresas(id), marca text not null, orden int not null default 0,
  alias text[] not null,                       -- cómo puede escribirla un asistente
  ambigua boolean not null default false,      -- también es una expresión corriente: solo cuenta si la IA la da como nombre de un salón
  primary key (company_id, marca)
);
create table if not exists public.vis_zonas (
  id bigint generated always as identity primary key, company_id text not null references public.empresas(id),
  nombre text not null, region text not null, zona_horaria text not null default 'Europe/Madrid',
  marcas text[] not null, activa boolean not null default true, unique (company_id, nombre)
);
create table if not exists public.vis_preguntas (
  id bigint generated always as identity primary key, company_id text not null references public.empresas(id),
  orden int not null, texto text not null check (position('{zona}' in texto) > 0),
  marca text,                                  -- solo en las zonas de esta marca, y solo cuenta para ella
  activa boolean not null default true, unique (company_id, orden)
);
create table if not exists public.vis_asistentes (
  company_id text not null references public.empresas(id), clave text not null check (clave in ('chatgpt', 'gemini', 'claude', 'grok')),
  orden int not null, nombre text not null, modelo text not null,
  cada int not null check (cada > 0),          -- cada cuántas semanas
  repeticiones int not null default 3 check (repeticiones between 1 and 10),
  usd_entrada_mtok numeric not null, usd_salida_mtok numeric not null, usd_busqueda numeric not null default 0,
  activo boolean not null default true, fallo text, primary key (company_id, clave)
);
create table if not exists public.vis_consultas (
  id bigint generated always as identity primary key, company_id text not null references public.empresas(id),
  ronda date not null, asistente text not null, zona_id bigint not null references public.vis_zonas(id),
  pregunta_id bigint not null references public.vis_preguntas(id), repeticion int not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'ok', 'error')),
  intentos int not null default 0, tomada_at timestamptz, hecha_at timestamptz, error text,
  texto text, fuentes jsonb not null default '[]', marcas text[] not null default '{}', competidores text[] not null default '{}',
  modelo text, tokens_entrada int not null default 0, tokens_salida int not null default 0, busquedas int not null default 0,
  coste_usd numeric not null default 0, coste_eur numeric not null default 0,
  unique (company_id, ronda, asistente, zona_id, pregunta_id, repeticion),
  foreign key (company_id, asistente) references public.vis_asistentes(company_id, clave)
);
create index if not exists vis_consultas_cola on public.vis_consultas (company_id, estado, id) where estado in ('pendiente', 'en_curso');
-- Lo ya facturado al cliente: lo pendiente es el coste total menos la suma de aquí
create table if not exists public.vis_facturas (
  id bigint generated always as identity primary key, company_id text not null references public.empresas(id),
  coste_eur numeric not null check (coste_eur > 0), referencia text not null, por text not null, created_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['vis_config', 'vis_secretos', 'vis_marcas', 'vis_zonas', 'vis_preguntas', 'vis_asistentes', 'vis_consultas', 'vis_facturas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- Lo que se paga a Anthropic se apunta también en ia_consumo (bolsa propia), para que cuadre su saldo. No gasta el bono de la empresa.
alter table public.ia_consumo drop constraint if exists ia_consumo_bolsa_check;
alter table public.ia_consumo add constraint ia_consumo_bolsa_check check (bolsa in ('empresa', 'locations', 'visibilidad'));

-- ---------- datos del piloto ----------
insert into public.vis_config (company_id) values ('provalliance') on conflict do nothing;
insert into public.vis_secretos values ('cron_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict do nothing;
insert into public.vis_marcas (company_id, orden, marca, alias, ambigua) values
  ('provalliance', 1, 'Llongueras', '{Llongueras}', false),
  ('provalliance', 2, 'Jean Louis David', '{Jean Louis David,Jean-Louis David,JLD}', false),
  ('provalliance', 3, 'Nuevo Look', '{Nuevo Look,NuevoLook}', true),
  ('provalliance', 4, 'Oh My Cut!', '{Oh My Cut,OhMyCut}', false),
  ('provalliance', 5, 'Franck Provost', '{Franck Provost,Frank Provost}', false),
  ('provalliance', 6, 'The Barber Company', '{The Barber Company,Barber Company}', false),
  ('provalliance', 7, 'Carlos Conde', '{Carlos Conde}', false),
  ('provalliance', 8, 'Rasel', '{Rasel}', true),
  ('provalliance', 9, 'Loida', '{Loida}', true)
on conflict do nothing;
insert into public.vis_zonas (company_id, nombre, region, zona_horaria, marcas) values
  ('provalliance', 'Madrid', 'Comunidad de Madrid', 'Europe/Madrid', array['Llongueras', 'Jean Louis David', 'Oh My Cut!', 'Franck Provost', 'The Barber Company', 'Carlos Conde', 'Rasel']),
  ('provalliance', 'Barcelona', 'Cataluña', 'Europe/Madrid', array['Llongueras', 'Jean Louis David', 'Franck Provost']),
  ('provalliance', 'Valencia', 'Comunidad Valenciana', 'Europe/Madrid', array['Llongueras', 'Oh My Cut!', 'Carlos Conde']),
  ('provalliance', 'A Coruña', 'Galicia', 'Europe/Madrid', array['Llongueras', 'Carlos Conde', 'Loida']),
  ('provalliance', 'Las Palmas de Gran Canaria', 'Canarias', 'Atlantic/Canary', array['Llongueras', 'Nuevo Look', 'Oh My Cut!', 'The Barber Company']),
  ('provalliance', 'Telde', 'Canarias', 'Atlantic/Canary', array['Nuevo Look']),
  ('provalliance', 'Vecindario', 'Canarias', 'Atlantic/Canary', array['Nuevo Look']),
  ('provalliance', 'Santa Cruz de Tenerife', 'Canarias', 'Atlantic/Canary', array['Llongueras', 'Oh My Cut!']),
  ('provalliance', 'San Cristóbal de La Laguna', 'Canarias', 'Atlantic/Canary', array['Oh My Cut!']),
  ('provalliance', 'Puerto de la Cruz', 'Canarias', 'Atlantic/Canary', array['Oh My Cut!']),
  ('provalliance', 'La Orotava', 'Canarias', 'Atlantic/Canary', array['Llongueras']),
  ('provalliance', 'Costa Adeje', 'Canarias', 'Atlantic/Canary', array['Oh My Cut!']),
  ('provalliance', 'Arrecife', 'Canarias', 'Atlantic/Canary', array['Oh My Cut!']),
  ('provalliance', 'Puerto del Rosario', 'Canarias', 'Atlantic/Canary', array['Jean Louis David'])
on conflict do nothing;
insert into public.vis_preguntas (company_id, orden, texto, marca) values
  ('provalliance', 1, '¿Cuál es la mejor peluquería en {zona}?', null),
  ('provalliance', 2, '¿Dónde puedo hacerme mechas o color en {zona}?', null),
  ('provalliance', 3, 'Recomiéndame una peluquería buena y a buen precio en {zona}', null),
  ('provalliance', 4, '¿Cuál es la mejor barbería en {zona}?', 'The Barber Company')
on conflict do nothing;
insert into public.vis_asistentes (company_id, orden, clave, nombre, modelo, cada, usd_entrada_mtok, usd_salida_mtok, usd_busqueda) values
  ('provalliance', 1, 'chatgpt', 'ChatGPT', 'gpt-6.1-terra', 1, 1, 5, 0.01),
  ('provalliance', 2, 'gemini', 'Gemini', 'gemini-3.8-flash', 4, 1.5, 7.5, 0),
  ('provalliance', 3, 'claude', 'Claude', 'claude-sonnet-5-5', 4, 2, 10, 0.01),
  ('provalliance', 4, 'grok', 'Grok', 'grok-4.7', 4, 2, 6, 0.005)
on conflict do nothing;

-- ---------- trabajo en segundo plano ----------
create or replace function public.vis_avisar(p_company text, p_titulo text, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  for m in select lower(email) email from members where company_id = p_company and role = 'admin' loop
    perform aviso_crear(m.email, 'comunicado', p_titulo, p_texto, './?z=equipo#resenas-marketing', 'synqalia', null, null, p_company);
  end loop;
end $$;

create or replace function public.vis_preparar() returns int
language plpgsql security definer set search_path = public as $$
declare c record; hoy date := (now() at time zone 'Europe/Madrid')::date; n int; v_ronda date; t int := 0; k int;
begin
  update vis_consultas set texto = null where texto is not null and hecha_at < now() - interval '90 days';
  for c in select * from vis_config where activa and arranque is not null for update loop
    n := (hoy - c.arranque) / 7;
    if n >= c.semanas then
      -- el piloto termina cuando no queda nada por preguntar
      if not exists (select 1 from vis_consultas where company_id = c.company_id and estado in ('pendiente', 'en_curso')) then
        update vis_config set activa = false, fin_avisado = now(), updated_at = now() where company_id = c.company_id;
        perform vis_avisar(c.company_id, 'Visibilidad en IA: han terminado las ' || c.semanas || ' semanas',
          'Ya puedes comparar la evolución y decidir si se amplía. Está en Locations › Herramientas › Visibilidad en IA.');
      end if;
      continue;
    end if;
    v_ronda := c.arranque + 7 * n;
    insert into vis_consultas (company_id, ronda, asistente, zona_id, pregunta_id, repeticion)
    select c.company_id, v_ronda, a.clave, z.id, q.id, r
      from vis_asistentes a
      join vis_zonas z on z.company_id = a.company_id and z.activa
      join vis_preguntas q on q.company_id = a.company_id and q.activa and (q.marca is null or q.marca = any(z.marcas))
      cross join lateral generate_series(1, a.repeticiones) r
     where a.company_id = c.company_id and a.activo and n % a.cada = 0
     order by a.orden, r, z.id, q.orden
    on conflict do nothing;
    get diagnostics k = row_count; t := t + k;
  end loop;
  return t;
end $$;

-- Reparte hasta p_n preguntas. Las que llevan más de 10 minutos sin respuesta vuelven a la cola (3 intentos).
create or replace function public.vis_tomar(p_n int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record; v jsonb := '[]'::jsonb; x jsonb; v_gasto numeric; v_libres int;
begin
  update vis_consultas set estado = case when intentos >= 3 then 'error' else 'pendiente' end, error = 'Sin respuesta a tiempo'
   where estado = 'en_curso' and tomada_at < now() - interval '10 minutes';
  for c in select * from vis_config where activa and parada is null order by company_id for update loop
    exit when jsonb_array_length(v) >= p_n;
    -- cada pregunta en marcha reserva 0,15 $ para no pasarse del tope
    select coalesce(sum(coste_usd), 0) + 0.15 * count(*) filter (where estado = 'en_curso') into v_gasto from vis_consultas where company_id = c.company_id;
    v_libres := floor((c.tope_usd - v_gasto) / 0.15);
    if v_libres <= 0 then
      if exists (select 1 from vis_consultas where company_id = c.company_id and estado = 'pendiente')
         and not exists (select 1 from vis_consultas where company_id = c.company_id and estado = 'en_curso') then
        update vis_config set parada = 'tope', updated_at = now() where company_id = c.company_id;
        perform vis_avisar(c.company_id, 'Visibilidad en IA parada: ha llegado al tope de gasto', 'No se harán más preguntas hasta que se suba el tope.');
      end if;
      continue;
    end if;
    with t as (
      select q.id from vis_consultas q join vis_asistentes a on a.company_id = q.company_id and a.clave = q.asistente
       where q.company_id = c.company_id and q.estado = 'pendiente' and a.activo and a.fallo is null
       order by q.id limit least(v_libres, p_n - jsonb_array_length(v)) for update of q skip locked
    ), u as (
      update vis_consultas q set estado = 'en_curso', intentos = q.intentos + 1, tomada_at = now(), error = null from t where q.id = t.id returning q.*
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'company_id', u.company_id, 'asistente', u.asistente, 'modelo', a.modelo, 'intentos', u.intentos,
        'pregunta', replace(p.texto, '{zona}', z.nombre), 'ciudad', z.nombre, 'region', z.region, 'zona_horaria', z.zona_horaria,
        'marcas', (select jsonb_agg(jsonb_build_object('marca', m.marca, 'alias', m.alias, 'ambigua', m.ambigua) order by m.orden) from vis_marcas m where m.company_id = u.company_id))), '[]'::jsonb)
      into x from u join vis_asistentes a on a.company_id = u.company_id and a.clave = u.asistente join vis_zonas z on z.id = u.zona_id join vis_preguntas p on p.id = u.pregunta_id;
    v := v || x;
  end loop;
  return v;
end $$;

-- p: { texto, fuentes, marcas, competidores, modelo, entrada, salida, busquedas, recargo, ex_modelo, ex_entrada, ex_salida, duracion_ms }
create or replace function public.vis_guardar(p_id bigint, p jsonb) returns numeric
language plpgsql security definer set search_path = public as $$
declare q vis_consultas; a vis_asistentes; v_cambio numeric; v_usd numeric; v_ex numeric;
begin
  select * into q from vis_consultas where id = p_id for update;
  if q.id is null or q.estado = 'ok' then return null; end if;
  select * into a from vis_asistentes where company_id = q.company_id and clave = q.asistente;
  select eur_por_usd into v_cambio from ia_tarifas where vigente_desde <= now() order by vigente_desde desc, id desc limit 1;
  v_cambio := coalesce(v_cambio, 0.89);
  v_usd := ((p->>'entrada')::numeric * a.usd_entrada_mtok + (p->>'salida')::numeric * a.usd_salida_mtok) / 1000000 * coalesce((p->>'recargo')::numeric, 1)
         + (p->>'busquedas')::numeric * a.usd_busqueda;
  v_ex := coalesce(ia_coste('anthropic', p->>'ex_modelo', (p->>'ex_entrada')::int, (p->>'ex_salida')::int), 0);   -- en euros
  update vis_consultas set estado = 'ok', hecha_at = now(), error = null, texto = left(p->>'texto', 20000), fuentes = coalesce(p->'fuentes', '[]'::jsonb),
    marcas = array(select jsonb_array_elements_text(p->'marcas')), competidores = array(select jsonb_array_elements_text(p->'competidores')),
    modelo = coalesce(p->>'modelo', a.modelo), tokens_entrada = (p->>'entrada')::int, tokens_salida = (p->>'salida')::int, busquedas = (p->>'busquedas')::int,
    coste_usd = coste_usd + round(v_usd + v_ex / v_cambio, 6), coste_eur = coste_eur + round(v_usd * v_cambio + v_ex, 6)
   where id = p_id;
  insert into ia_consumo (company_id, usuario, funcion, nivel_pedido, nivel, proveedor, modelo, tokens_entrada, tokens_salida, busquedas_web, coste_real_eur, estado, terminado, bolsa, accion, origen)
  select q.company_id, 'sistema', 'visibilidad', 'basico', 'basico', 'anthropic', x.modelo, x.e, x.s, x.b, x.eur, 'ok', now(), 'visibilidad', x.accion, 'automatico'
    from (values (coalesce(p->>'modelo', a.modelo), (p->>'entrada')::int, (p->>'salida')::int, (p->>'busquedas')::int, round(v_usd * v_cambio, 6), 'preguntar'),
                 (p->>'ex_modelo', (p->>'ex_entrada')::int, (p->>'ex_salida')::int, 0, v_ex, 'extraer')) x(modelo, e, s, b, eur, accion)
   where x.modelo is not null and (x.accion = 'extraer' or q.asistente = 'claude');
  return round(v_usd * v_cambio + v_ex, 6);
end $$;

-- Error de una pregunta. p_config: la clave o el modelo no valen → se para ese asistente, sin gastar el intento, y se avisa.
create or replace function public.vis_fallar(p_id bigint, p_error text, p_config boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare q vis_consultas; v_nombre text;
begin
  select * into q from vis_consultas where id = p_id and estado = 'en_curso' for update;
  if q.id is null then return; end if;
  update vis_consultas set error = left(p_error, 300), intentos = case when p_config then intentos - 1 else intentos end,
    estado = case when p_config or intentos < 3 then 'pendiente' else 'error' end where id = p_id;
  if p_config then
    update vis_asistentes set fallo = left(p_error, 300) where company_id = q.company_id and clave = q.asistente and fallo is null returning nombre into v_nombre;
    if v_nombre is not null then
      perform vis_avisar(q.company_id, 'Visibilidad en IA: ' || v_nombre || ' no responde', 'Hay que revisar su clave o su saldo. Las demás siguen.');
    end if;
  end if;
end $$;

create or replace function public.vis_tick_llamar() returns bigint
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from vis_consultas q join vis_config c on c.company_id = q.company_id and c.activa and c.parada is null
                   join vis_asistentes a on a.company_id = q.company_id and a.clave = q.asistente and a.activo and a.fallo is null
                  where q.estado in ('pendiente', 'en_curso')) then return null; end if;
  return net.http_post(
    url := coalesce((select valor from vis_secretos where clave = 'url'), 'https://bijxbyoahhbvvegvwrlu.supabase.co/functions/v1/visibilidad'),
    body := jsonb_build_object('op', 'tick'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select valor from vis_secretos where clave = 'cron_secret')),
    timeout_milliseconds := 10000);
end $$;

-- ---------- lo que cambia el propietario (lo llama la función «visibilidad», que comprueba quién es) ----------
create or replace function public.vis_accion(p_company text, p_accion text, p_por text, p jsonb default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare v_pend numeric;
begin
  perform 1 from vis_config where company_id = p_company for update;
  if not found then raise exception 'Sin configurar'; end if;
  if p_accion = 'activar' then
    update vis_config set activa = true, arranque = coalesce(arranque, (now() at time zone 'Europe/Madrid')::date), updated_at = now(), updated_by = p_por where company_id = p_company;
    update vis_asistentes set fallo = null where company_id = p_company;
    perform vis_preparar();
  elsif p_accion = 'pausar' then
    update vis_config set activa = false, updated_at = now(), updated_by = p_por where company_id = p_company;
  elsif p_accion = 'reintentar' then
    update vis_asistentes set fallo = null where company_id = p_company;
    update vis_consultas set estado = 'pendiente', intentos = 0 where company_id = p_company and estado = 'error';
  elsif p_accion = 'tope' then
    update vis_config set tope_usd = (p->>'tope_usd')::numeric, parada = null, updated_at = now(), updated_by = p_por where company_id = p_company;
  elsif p_accion = 'facturar' then
    if coalesce(btrim(p->>'referencia'), '') = '' then raise exception 'Escribe el número de la factura'; end if;
    select round(coalesce((select sum(coste_eur) from vis_consultas where company_id = p_company), 0) - coalesce((select sum(coste_eur) from vis_facturas where company_id = p_company), 0), 2) into v_pend;
    if v_pend <= 0 then raise exception 'No hay nada pendiente de facturar'; end if;
    insert into vis_facturas (company_id, coste_eur, referencia, por) values (p_company, v_pend, left(btrim(p->>'referencia'), 80), p_por);
  else raise exception 'Acción no válida'; end if;
  insert into audit_log (company_id, accion, detalle) values (p_company, 'visibilidad_ia.' || p_accion, p || jsonb_build_object('por', p_por));
end $$;

create or replace function public.vis_coste(p_company text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('tope_usd', c.tope_usd,
    'gasto_usd', (select coalesce(sum(coste_usd), 0) from vis_consultas where company_id = c.company_id),
    'gasto_eur', (select coalesce(sum(coste_eur), 0) from vis_consultas where company_id = c.company_id),
    'facturado_eur', (select coalesce(sum(coste_eur), 0) from vis_facturas where company_id = c.company_id),
    'asistentes', (select jsonb_agg(jsonb_build_object('clave', a.clave, 'nombre', a.nombre, 'n', x.n, 'eur', x.eur) order by a.orden) from vis_asistentes a
       cross join lateral (select count(*) n, coalesce(sum(coste_eur), 0) eur from vis_consultas q where q.company_id = a.company_id and q.asistente = a.clave and q.estado = 'ok') x where a.company_id = c.company_id),
    'facturas', (select coalesce(jsonb_agg(jsonb_build_object('fecha', f.created_at, 'coste_eur', f.coste_eur, 'referencia', f.referencia) order by f.id desc), '[]'::jsonb) from vis_facturas f where f.company_id = c.company_id))
  from vis_config c where c.company_id = p_company
$$;

-- ---------- pantalla (administrador y marketing) ----------
create or replace function public.vis_panel() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare co text := app_empresa_actual();
begin
  if co is null or not google_es_gestor() then raise exception 'Solo el administrador y marketing' using errcode = '42501'; end if;
  return jsonb_build_object(
    'config', (select jsonb_build_object('activa', activa, 'arranque', arranque, 'semanas', semanas, 'parada', parada, 'fin', fin_avisado) from vis_config where company_id = co),
    'marcas', (select coalesce(jsonb_agg(marca order by orden), '[]'::jsonb) from vis_marcas where company_id = co),
    'asistentes', (select coalesce(jsonb_agg(jsonb_build_object('clave', clave, 'nombre', nombre, 'cada', cada, 'fallo', fallo is not null) order by orden), '[]'::jsonb) from vis_asistentes where company_id = co and activo),
    'zonas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'marcas', marcas) order by id), '[]'::jsonb) from vis_zonas where company_id = co),
    'preguntas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'texto', texto, 'marca', marca) order by orden), '[]'::jsonb) from vis_preguntas where company_id = co),
    'cola', (select jsonb_build_object('total', count(*), 'faltan', count(*) filter (where estado in ('pendiente', 'en_curso')), 'error', count(*) filter (where estado = 'error')) from vis_consultas where company_id = co),
    'r', (select coalesce(jsonb_agg(jsonb_build_object('a', q.asistente, 'w', q.ronda, 'z', q.zona_id, 'q', q.pregunta_id, 'm', q.marcas, 'c', q.competidores,
            'f', (select coalesce(jsonb_agg(distinct f->>'d'), '[]'::jsonb) from jsonb_array_elements(q.fuentes) f)) order by q.ronda, q.id), '[]'::jsonb) from vis_consultas q where q.company_id = co and q.estado = 'ok'));
end $$;

create or replace function public.vis_textos(p_zona bigint, p_asistente text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare co text := app_empresa_actual();
begin
  if co is null or not google_es_gestor() then raise exception 'Solo el administrador y marketing' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('ronda', q.ronda, 'pregunta', q.pregunta_id, 'texto', q.texto, 'marcas', q.marcas, 'fuentes', q.fuentes) order by q.pregunta_id, q.repeticion), '[]'::jsonb)
    from vis_consultas q where q.company_id = co and q.zona_id = p_zona and q.asistente = p_asistente and q.estado = 'ok'
     and q.ronda = (select max(ronda) from vis_consultas where company_id = co and zona_id = p_zona and asistente = p_asistente and estado = 'ok'));
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure s, p.proname n from pg_proc p join pg_namespace x on x.oid = p.pronamespace where x.nspname = 'public' and p.proname like 'vis\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    execute format('grant execute on function %s to service_role', f.s);
    if f.n in ('vis_panel', 'vis_textos') then execute format('grant execute on function %s to authenticated', f.s); end if;
  end loop;
end $$;

insert into public.automatizacion_catalogo (clave, orden, area, nombre, cuando, a_quien, nivel, nota, enlace, enlace_txt, tarea) values
  ('visibilidad_ia', 46, 'Marketing', 'Preguntar a ChatGPT, Gemini, Claude y Grok por peluquerías de cada ciudad', 'ChatGPT cada semana; los demás, cada 4 semanas', 'Administradores y marketing, en Locations', 'ver',
   'Se para sola al llegar al tope de gasto o al terminar las semanas del piloto.', null, null, 'visibilidad-ia')
on conflict (clave) do nothing;

-- En un servidor propio, cualquier programador que ejecute estas dos líneas.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.schedule('visibilidad-ia', '10 2 * * *', 'select public.vis_preparar()');
    perform cron.schedule('visibilidad-ia-preguntas', '*/5 * * * *', 'select public.vis_tick_llamar()');
  end if;
end $$;
