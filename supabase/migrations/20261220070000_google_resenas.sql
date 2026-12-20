-- Reseñas de Google por salón (20/12/2026, pedido por Jaime).
-- Cada día se lee de Google Business Profile la nota y las reseñas de cada salón (función «google-resenas», acción tick,
-- en segundo plano). La IA de Synqalia lee cada reseña nueva: tono, temas y nombres del equipo. Una reseña de 1 o 2★
-- abre una alarma para hablarlo con la persona; las menciones dan puntos, y los retos («10 reseñas positivas que te
-- nombren = 50 €») acaban como incentivo en la ficha del trabajador (trabajador_incentivos).
-- Portable: PostgreSQL estándar. pg_cron y pg_net solo son el transporte de hoy; en un servidor propio el tick lo llama
-- cualquier programador de tareas con el secreto de google_ajustes (o GOOGLE_CRON_SECRET).

-- ---------- conexión con Google (la cuenta que administra las fichas) ----------
create table if not exists public.google_conexion (
  id uuid primary key default gen_random_uuid(),
  company_id text not null,
  email text not null,
  refresh_token text not null,                      -- cifrado (AES-GCM con TOKEN_KEY), nunca sale a la web
  conectado_por text,
  connected_at timestamptz not null default now(),
  last_ok timestamptz,
  last_error text,
  unique (company_id, email)
);
alter table public.google_conexion enable row level security;
revoke all on public.google_conexion from anon, authenticated;
drop policy if exists gcon_admin on public.google_conexion;
create policy gcon_admin on public.google_conexion for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.is_admin()));
grant select (id, company_id, email, conectado_por, connected_at, last_ok, last_error) on public.google_conexion to authenticated;

-- ---------- fichas de Google ↔ locales ----------
create table if not exists public.google_fichas (
  id bigserial primary key,
  company_id text not null,
  conexion_id uuid references public.google_conexion(id) on delete set null,
  cuenta text,                                      -- accounts/123
  location text not null,                           -- locations/456
  titulo text,
  direccion text,
  maps_uri text,
  place_id text,
  local_id bigint references public.locales(id) on delete set null,
  casado text check (casado in ('auto', 'manual')),
  verificado boolean not null default false,        -- casado confirmado por el admin
  nota numeric(3,2),
  total int,
  leida_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, location)
);
create index if not exists google_fichas_local_idx on public.google_fichas(company_id, local_id);

create table if not exists public.google_nota_dia (
  company_id text not null,
  ficha_id bigint not null references public.google_fichas(id) on delete cascade,
  local_id bigint references public.locales(id) on delete set null,
  dia date not null,
  nota numeric(3,2),
  total int,
  primary key (ficha_id, dia)
);
create index if not exists google_nota_dia_local_idx on public.google_nota_dia(company_id, local_id, dia);

-- ---------- reseñas ----------
create table if not exists public.google_resenas (
  id bigserial primary key,
  company_id text not null,
  ficha_id bigint not null references public.google_fichas(id) on delete cascade,
  local_id bigint references public.locales(id) on delete set null,
  review_id text not null,
  estrellas smallint check (estrellas between 1 and 5),
  texto text,
  autor text,
  creada timestamptz,
  actualizada timestamptz,
  respuesta text,
  respuesta_at timestamptz,
  respuesta_estado text,                            -- PENDING / APPROVED / REJECTED (moderación de Google)
  tono text check (tono in ('positivo', 'neutro', 'negativo')),
  temas text[],
  resumen text,
  analizada_at timestamptz,
  vista_at timestamptz not null default now(),      -- cuándo la leyó Synqalia por primera vez
  sigue_at timestamptz not null default now(),      -- última vez que seguía publicada en Google
  borrada_at timestamptz,                           -- ya no aparece en Google
  unique (company_id, review_id)
);
create index if not exists google_resenas_local_idx on public.google_resenas(company_id, local_id, creada desc);
create index if not exists google_resenas_pend_idx on public.google_resenas(company_id) where analizada_at is null;

-- ---------- menciones del equipo ----------
create table if not exists public.google_menciones (
  id bigserial primary key,
  company_id text not null,
  resena_id bigint not null references public.google_resenas(id) on delete cascade,
  local_id bigint references public.locales(id) on delete set null,
  nombre text not null,                             -- como aparece en la reseña
  profesional text,                                 -- nombre casado con la plantilla del salón
  prof_key text,                                    -- 'mx:<id Maxneo>' / 'tr:<id trabajador>' / 'nm:<nombre>'
  trabajador_id bigint references public.trabajadores(id) on delete set null,
  estado text not null default 'sugerida' check (estado in ('sugerida', 'confirmada', 'descartada')),
  puntos int not null default 0,                    -- +1 si 4-5★, −2 si 1-2★, 0 si 3★
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  unique (resena_id, nombre)
);
create index if not exists google_menciones_local_idx on public.google_menciones(company_id, local_id);
create index if not exists google_menciones_prof_idx on public.google_menciones(company_id, prof_key);

-- ---------- alarmas (reseña negativa) ----------
create table if not exists public.google_alarmas (
  id bigserial primary key,
  company_id text not null,
  resena_id bigint not null unique references public.google_resenas(id) on delete cascade,
  local_id bigint references public.locales(id) on delete set null,
  motivo text,
  estado text not null default 'abierta' check (estado in ('abierta', 'hablada', 'descartada')),
  nota text,
  cerrada_por text,
  cerrada_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists google_alarmas_local_idx on public.google_alarmas(company_id, local_id, estado);

-- ---------- retos con premio ----------
create table if not exists public.google_retos (
  id bigserial primary key,
  company_id text not null,
  nombre text not null,
  desde date not null,
  hasta date not null,
  estrellas_min smallint not null default 4 check (estrellas_min between 1 and 5),
  cuantas int not null check (cuantas > 0),         -- reseñas que nombran a la persona por cada premio
  importe numeric(10,2) not null check (importe >= 0),
  tope numeric(10,2),                               -- máximo por persona en el reto (null = sin tope)
  dias_espera int not null default 15,              -- solo cuentan reseñas que siguen publicadas pasados estos días
  ambito text not null default 'propios' check (ambito in ('propios', 'todos', 'locales')),
  locales bigint[],                                 -- si ambito = 'locales'
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  check (hasta >= desde)
);

create table if not exists public.google_reto_pagos (
  id bigserial primary key,
  company_id text not null,
  reto_id bigint not null references public.google_retos(id) on delete cascade,
  prof_key text not null,
  trabajador_id bigint references public.trabajadores(id) on delete set null,
  resenas int not null,
  importe numeric(10,2) not null,
  incentivo_id bigint references public.trabajador_incentivos(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by text,
  unique (reto_id, prof_key)
);

-- ---------- quién ve qué: admin toda la red; cada área manager sus salones (pyg_locales) ----------
alter table public.google_fichas enable row level security;
alter table public.google_nota_dia enable row level security;
alter table public.google_resenas enable row level security;
alter table public.google_menciones enable row level security;
alter table public.google_alarmas enable row level security;
alter table public.google_retos enable row level security;
alter table public.google_reto_pagos enable row level security;

drop policy if exists gfic_ver on public.google_fichas;
create policy gfic_ver on public.google_fichas for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.is_admin()) or local_id in (select public.pyg_locales())));
drop policy if exists gnot_ver on public.google_nota_dia;
create policy gnot_ver on public.google_nota_dia for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and local_id in (select public.pyg_locales()));
drop policy if exists gres_ver on public.google_resenas;
create policy gres_ver on public.google_resenas for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and local_id in (select public.pyg_locales()));
drop policy if exists gmen_ver on public.google_menciones;
create policy gmen_ver on public.google_menciones for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and local_id in (select public.pyg_locales()));
drop policy if exists galm_ver on public.google_alarmas;
create policy galm_ver on public.google_alarmas for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and local_id in (select public.pyg_locales()));
drop policy if exists gret_ver on public.google_retos;
create policy gret_ver on public.google_retos for select to authenticated
  using (company_id = (select public.app_empresa_actual()));
drop policy if exists grpa_ver on public.google_reto_pagos;
create policy grpa_ver on public.google_reto_pagos for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.is_admin()));

grant select on public.google_fichas, public.google_nota_dia, public.google_resenas, public.google_menciones,
  public.google_alarmas, public.google_retos, public.google_reto_pagos to authenticated;
revoke insert, update, delete on public.google_fichas, public.google_nota_dia, public.google_resenas, public.google_menciones,
  public.google_alarmas, public.google_retos, public.google_reto_pagos from anon, authenticated;

-- ---------- acciones (todas con auditoría) ----------

-- Casar una ficha de Google con un local (o quitarla: p_local null). Solo admin.
create or replace function public.google_ficha_casar(p_ficha bigint, p_local bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual();
begin
  if not is_admin() then raise exception 'Solo un administrador puede casar fichas de Google'; end if;
  if p_local is not null and not exists (select 1 from locales where id = p_local and company_id = v_co) then raise exception 'Local no encontrado'; end if;
  update google_fichas set local_id = p_local, casado = case when p_local is null then null else 'manual' end,
         verificado = p_local is not null, updated_at = now()
   where id = p_ficha and company_id = v_co;
  if not found then raise exception 'Ficha no encontrada'; end if;
  update google_resenas set local_id = p_local where ficha_id = p_ficha and company_id = v_co;
  update google_nota_dia set local_id = p_local where ficha_id = p_ficha and company_id = v_co;
  update google_menciones m set local_id = p_local from google_resenas r where m.resena_id = r.id and r.ficha_id = p_ficha and m.company_id = v_co;
  update google_alarmas a set local_id = p_local from google_resenas r where a.resena_id = r.id and r.ficha_id = p_ficha and a.company_id = v_co;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'google_ficha_casar', jsonb_build_object('por', me_email(), 'ficha', p_ficha, 'local', p_local));
end $$;

-- Confirmar, corregir o descartar una mención. Admin o el área manager del salón.
-- p = {id, estado, prof_key?, profesional?, trabajador_id?}
create or replace function public.google_mencion_marcar(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_loc bigint;
begin
  select local_id into v_loc from google_menciones where id = (p->>'id')::bigint and company_id = v_co;
  if not found then raise exception 'Mención no encontrada'; end if;
  if not (is_admin() or v_loc in (select pyg_locales())) then raise exception 'No puedes cambiar menciones de este salón'; end if;
  if coalesce(p->>'estado', '') not in ('sugerida', 'confirmada', 'descartada') then raise exception 'Estado no válido'; end if;
  if nullif(p->>'trabajador_id', '') is not null and not exists (select 1 from trabajadores where id = (p->>'trabajador_id')::bigint and company_id = v_co) then
    raise exception 'Trabajador no encontrado';
  end if;
  update google_menciones set estado = p->>'estado',
         prof_key = coalesce(nullif(p->>'prof_key', ''), prof_key),
         profesional = coalesce(nullif(p->>'profesional', ''), profesional),
         trabajador_id = case when p ? 'trabajador_id' then nullif(p->>'trabajador_id', '')::bigint else trabajador_id end,
         updated_at = now(), updated_by = me_email()
   where id = (p->>'id')::bigint and company_id = v_co;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'google_mencion_marcar', jsonb_build_object('por', me_email(), 'datos', p));
end $$;

-- Cerrar (o reabrir) una alarma con una nota. Admin o el área manager del salón.
create or replace function public.google_alarma_cerrar(p_id bigint, p_estado text, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_loc bigint;
begin
  select local_id into v_loc from google_alarmas where id = p_id and company_id = v_co;
  if not found then raise exception 'Alarma no encontrada'; end if;
  if not (is_admin() or v_loc in (select pyg_locales())) then raise exception 'No puedes cerrar alarmas de este salón'; end if;
  if p_estado not in ('abierta', 'hablada', 'descartada') then raise exception 'Estado no válido'; end if;
  update google_alarmas set estado = p_estado, nota = nullif(trim(coalesce(p_nota, '')), ''),
         cerrada_por = case when p_estado = 'abierta' then null else me_email() end,
         cerrada_at = case when p_estado = 'abierta' then null else now() end
   where id = p_id and company_id = v_co;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'google_alarma_cerrar', jsonb_build_object('por', me_email(), 'id', p_id, 'estado', p_estado));
end $$;

-- Crear, editar o borrar un reto. Solo admin. p = {id?, nombre, desde, hasta, estrellas_min, cuantas, importe, tope?, dias_espera, ambito, locales?, activo, borrar?}
create or replace function public.google_reto_guardar(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_id bigint := nullif(p->>'id', '')::bigint;
begin
  if not is_admin() then raise exception 'Solo un administrador puede poner retos'; end if;
  if coalesce((p->>'borrar')::boolean, false) then
    if exists (select 1 from google_reto_pagos where reto_id = v_id) then raise exception 'Este reto ya se ha pasado a incentivos: desactívalo en vez de borrarlo'; end if;
    delete from google_retos where id = v_id and company_id = v_co;
  elsif v_id is null then
    insert into google_retos(company_id, nombre, desde, hasta, estrellas_min, cuantas, importe, tope, dias_espera, ambito, locales, activo, updated_by)
    values (v_co, p->>'nombre', (p->>'desde')::date, (p->>'hasta')::date, coalesce((p->>'estrellas_min')::smallint, 4), (p->>'cuantas')::int,
            (p->>'importe')::numeric, nullif(p->>'tope', '')::numeric, coalesce((p->>'dias_espera')::int, 15), coalesce(p->>'ambito', 'propios'),
            case when jsonb_typeof(p->'locales') = 'array' then array(select jsonb_array_elements_text(p->'locales')::bigint) end,
            coalesce((p->>'activo')::boolean, true), me_email())
    returning id into v_id;
  else
    update google_retos set nombre = p->>'nombre', desde = (p->>'desde')::date, hasta = (p->>'hasta')::date,
      estrellas_min = coalesce((p->>'estrellas_min')::smallint, estrellas_min), cuantas = (p->>'cuantas')::int, importe = (p->>'importe')::numeric,
      tope = nullif(p->>'tope', '')::numeric, dias_espera = coalesce((p->>'dias_espera')::int, dias_espera), ambito = coalesce(p->>'ambito', ambito),
      locales = case when jsonb_typeof(p->'locales') = 'array' then array(select jsonb_array_elements_text(p->'locales')::bigint) else locales end,
      activo = coalesce((p->>'activo')::boolean, activo), updated_at = now(), updated_by = me_email()
     where id = v_id and company_id = v_co;
    if not found then raise exception 'Reto no encontrado'; end if;
  end if;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'google_reto_guardar', jsonb_build_object('por', me_email(), 'id', v_id, 'datos', p));
  return v_id;
end $$;

-- Cómo va un reto: por persona, reseñas que cuentan y premio ganado. Cada uno ve solo sus salones.
-- Cuentan las menciones no descartadas en reseñas de estrellas_min o más, escritas dentro del reto, que siguen publicadas
-- y que llevan al menos dias_espera días en Google. «en_espera» son las que aún no han cumplido esos días.
create or replace function public.google_reto_progreso(p_reto bigint)
returns table(prof_key text, profesional text, local_id bigint, trabajador_id bigint, resenas int, en_espera int, importe numeric, pagado numeric)
language sql stable security definer set search_path = public as $$
  with r as (select * from google_retos where id = p_reto and company_id = app_empresa_actual()),
  m as (
    select coalesce(mm.prof_key, 'nm:' || lower(mm.nombre)) k, mm.profesional, mm.nombre, mm.local_id, mm.trabajador_id,
           (g.creada <= now() - make_interval(days => r.dias_espera)) as firme
      from r join google_resenas g on g.company_id = r.company_id
      join google_menciones mm on mm.resena_id = g.id and mm.estado <> 'descartada'
      join locales l on l.id = g.local_id
     where g.borrada_at is null and g.estrellas >= r.estrellas_min
       and g.creada >= r.desde and g.creada < r.hasta + 1
       and g.local_id in (select pyg_locales())
       and (r.ambito = 'todos' or (r.ambito = 'propios' and l.propio) or (r.ambito = 'locales' and g.local_id = any(r.locales)))
  ), a as (
    select k, max(coalesce(profesional, nombre)) profesional, max(local_id) local_id, max(trabajador_id) trabajador_id,
           count(*) filter (where firme)::int resenas, count(*) filter (where not firme)::int en_espera
      from m group by k
  )
  select a.k, a.profesional, a.local_id, a.trabajador_id, a.resenas, a.en_espera,
         (select case when r.tope is null then floor(a.resenas::numeric / r.cuantas) * r.importe
                      else least(r.tope, floor(a.resenas::numeric / r.cuantas) * r.importe) end from r),
         (select p.importe from google_reto_pagos p where p.reto_id = p_reto and p.prof_key = a.k)
    from a order by a.resenas desc, a.profesional $$;

-- Pasar los premios conseguidos a la ficha del trabajador como incentivo (solo admin, una vez por persona y reto).
-- Quien no tiene ficha de trabajador se queda fuera y se devuelve en «sin_ficha» para casarlo a mano.
create or replace function public.google_reto_pagar(p_reto bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); r record; x record; v_inc bigint; n int := 0; tot numeric := 0; sin jsonb := '[]'::jsonb;
begin
  if not is_admin() then raise exception 'Solo un administrador puede pasar premios a incentivos'; end if;
  select * into r from google_retos where id = p_reto and company_id = v_co;
  if not found then raise exception 'Reto no encontrado'; end if;
  for x in select * from google_reto_progreso(p_reto) where importe > 0 and pagado is null loop
    if x.trabajador_id is null then
      sin := sin || jsonb_build_object('profesional', x.profesional, 'importe', x.importe, 'resenas', x.resenas);
      continue;
    end if;
    insert into trabajador_incentivos(company_id, trabajador_id, concepto, importe, desde, hasta, motivo, updated_by)
    values (v_co, x.trabajador_id, 'Reto de reseñas: ' || r.nombre, x.importe, r.hasta, r.hasta,
            x.resenas || ' reseñas de Google que la nombran (' || r.cuantas || ' = ' || r.importe || ' €)', me_email())
    returning id into v_inc;
    insert into google_reto_pagos(company_id, reto_id, prof_key, trabajador_id, resenas, importe, incentivo_id, created_by)
    values (v_co, p_reto, x.prof_key, x.trabajador_id, x.resenas, x.importe, v_inc, me_email());
    n := n + 1; tot := tot + x.importe;
  end loop;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'google_reto_pagar', jsonb_build_object('por', me_email(), 'reto', p_reto, 'personas', n, 'importe', tot));
  return jsonb_build_object('personas', n, 'importe', tot, 'sin_ficha', sin);
end $$;

-- Puntos del equipo en un periodo (menciones no descartadas). Cada uno ve solo sus salones.
create or replace function public.google_puntos(p_desde date, p_hasta date)
returns table(prof_key text, profesional text, local_id bigint, trabajador_id bigint, positivas int, negativas int, neutras int, puntos int)
language sql stable security definer set search_path = public as $$
  select coalesce(m.prof_key, 'nm:' || lower(m.nombre)), max(coalesce(m.profesional, m.nombre)), max(m.local_id), max(m.trabajador_id),
         count(*) filter (where g.estrellas >= 4)::int, count(*) filter (where g.estrellas <= 2)::int, count(*) filter (where g.estrellas = 3)::int,
         sum(m.puntos)::int
    from google_menciones m join google_resenas g on g.id = m.resena_id
   where m.company_id = app_empresa_actual() and m.estado <> 'descartada' and g.borrada_at is null
     and g.creada >= p_desde and g.creada < p_hasta + 1 and m.local_id in (select pyg_locales())
   group by 1 $$;

revoke all on function public.google_ficha_casar(bigint, bigint), public.google_mencion_marcar(jsonb), public.google_alarma_cerrar(bigint, text, text),
  public.google_reto_guardar(jsonb), public.google_reto_progreso(bigint), public.google_reto_pagar(bigint), public.google_puntos(date, date) from public, anon;
grant execute on function public.google_ficha_casar(bigint, bigint), public.google_mencion_marcar(jsonb), public.google_alarma_cerrar(bigint, text, text),
  public.google_reto_guardar(jsonb), public.google_reto_progreso(bigint), public.google_reto_pagar(bigint), public.google_puntos(date, date) to authenticated;

-- ---------- lectura diaria en segundo plano ----------
create table if not exists public.google_ajustes (
  clave text primary key,
  valor text not null,
  updated_at timestamptz not null default now()
);
alter table public.google_ajustes enable row level security;
revoke all on public.google_ajustes from anon, authenticated;
grant select on public.google_ajustes to service_role;
insert into public.google_ajustes (clave, valor)
values ('cron_secret', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (clave) do nothing;

create or replace function public.google_tick_llamar() returns bigint
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  select valor into u from google_ajustes where clave = 'funcion_url';
  select valor into s from google_ajustes where clave = 'cron_secret';
  return net.http_post(
    url := coalesce(u, 'https://bijxbyoahhbvvegvwrlu.supabase.co/functions/v1/google-resenas'),
    body := jsonb_build_object('op', 'tick'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', s),
    timeout_milliseconds := 150000);
end $$;
revoke all on function public.google_tick_llamar() from public, anon, authenticated;

-- De 05:00 a 07:50 (hora UTC 04-06) cada 10 minutos: cada pasada lee un lote de fichas que aún no se han leído hoy
-- y analiza un lote de reseñas nuevas. Así ninguna pasada es larga y, si Google falla, la siguiente lo reintenta.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'google-resenas';
    perform cron.schedule('google-resenas', '*/10 4-6 * * *', 'select public.google_tick_llamar()');
  end if;
end $$;
