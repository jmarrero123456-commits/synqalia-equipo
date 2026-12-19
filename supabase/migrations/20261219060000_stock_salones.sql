-- Stock de salones (19/12/2026): stock de cada almacén de Maxneo, su evolución diaria y todos los movimientos
-- (venta, consumo interno, robo, rotura, caducado, ajustes, traspasos, recepciones…), para controlar el COGS.
-- Fuente: el informe de Maxneo id=190 «Informe Jaime · Stock y movimientos día anterior», que llega cada noche a las 00:00
-- en el correo del envío 9 (tablas «Stock - Listado detalle» y «Movimiento de stock - Listado detalle»).
-- Hoy: Jaime sube el Excel en Red › Carga del stock. Mañana: el lector del correo en segundo plano llama a stock_cargar_servicio().
-- PostgreSQL estándar. Cada almacén se casa con su local por local_codigos (sistema 'maxneo_almacen') o, si no hay código,
-- por el nombre del local. Quién lo ve: administrador y el área manager que lleva hoy el local (pyg_locales(), igual que el P&L).

create table if not exists public.stock_cargas (
  id bigserial primary key,
  company_id text not null,
  fuente text not null default 'maxneo_excel',     -- maxneo_excel (subido a mano) | maxneo_correo | maxneo_api
  archivo text,
  fecha date not null,                             -- día al que se refiere la foto (normalmente ayer)
  n_items int,
  n_movs int,
  sin_local int,
  completa boolean not null default false,
  cargado_por text default public.me_email(),
  created_at timestamptz not null default now()
);
create index if not exists stock_cargas_idx on public.stock_cargas(company_id, created_at desc);

-- Foto actual: una fila por almacén y producto (se sustituye entera en cada carga completa).
create table if not exists public.stock_actual (
  id bigserial primary key,
  company_id text not null,
  almacen text not null,                           -- nombre del almacén en Maxneo, sin «Almacén · »
  local_id bigint references public.locales(id) on delete set null,
  producto text not null,
  cantidad numeric(12,2) not null default 0,
  pmp numeric(12,4),                               -- precio medio ponderado
  valor numeric(14,2),                             -- valor en stock (a coste)
  coste numeric(12,4),
  minimo numeric(12,2),
  maximo numeric(12,2),
  ult_mov date,
  ult_venta date,                                  -- última venta o consumo
  fecha date not null,
  carga_id bigint references public.stock_cargas(id) on delete set null,
  unique (company_id, almacen, producto)
);
create index if not exists stock_actual_local_idx on public.stock_actual(company_id, local_id);
create index if not exists stock_actual_prod_idx on public.stock_actual(company_id, lower(producto));

-- Evolución: total de cada almacén por día (se guarda en cada carga completa y no se borra).
create table if not exists public.stock_dia (
  id bigserial primary key,
  company_id text not null,
  fecha date not null,
  almacen text not null,
  local_id bigint references public.locales(id) on delete set null,
  referencias int,
  unidades numeric(14,2),
  valor numeric(14,2),
  carga_id bigint references public.stock_cargas(id) on delete set null,
  unique (company_id, fecha, almacen)
);
create index if not exists stock_dia_local_idx on public.stock_dia(company_id, local_id, fecha);

-- Movimientos (el id de Maxneo evita duplicados si un día se carga dos veces).
create table if not exists public.stock_movs (
  id bigserial primary key,
  company_id text not null,
  mx_id text not null,
  fecha timestamptz not null,
  almacen text not null,
  local_id bigint references public.locales(id) on delete set null,
  producto text,
  tipo text not null,                              -- tal cual Maxneo: Venta, Consumo interno, Robo, Rotura…
  grupo text not null,                             -- venta | consumo | merma | ajuste | entrada | traspaso | reserva | otro
  documento text,
  usuario text,
  cantidad numeric(12,2),
  stock_antes numeric(12,2),
  stock_despues numeric(12,2),
  coste_unit numeric(12,4),
  coste_total numeric(14,2),
  carga_id bigint references public.stock_cargas(id) on delete set null,
  unique (company_id, mx_id)
);
create index if not exists stock_movs_local_idx on public.stock_movs(company_id, local_id, fecha);
create index if not exists stock_movs_fecha_idx on public.stock_movs(company_id, fecha);

-- Grupo de cada tipo de movimiento de Maxneo (código en SQL estándar, para que sirva en cualquier servidor).
create or replace function public.stock_grupo(t text) returns text language sql immutable as $$
  select case
    when t ilike 'venta%' then 'venta'
    when t ilike 'consumo interno%' then 'consumo'
    when t ilike any (array['robo%', 'rotura%', 'caducado%', 'producto extraviado%', 'producto abierto%', 'stock muerto%']) then 'merma'
    when t ilike any (array['%ajuste inventario%', 'corrección%', 'correccion%', 'error de%', 'producto localizado%', 'conteo%']) then 'ajuste'
    when t ilike any (array['%transferencia%', '%traspaso%']) then 'traspaso'
    when t ilike any (array['bienes recibidos%', 'productos recibidos%', 'carga inicial%', 'devoluci%']) then 'entrada'
    when t ilike any (array['reserva%']) then 'reserva'
    else 'otro' end $$;

-- Casa almacenes con locales: primero por código 'maxneo_almacen', luego por nombre exacto del local (sin mayúsculas).
create or replace function public.stock_casar_empresa(v_co text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  create temp table if not exists _stk_map (almacen text primary key, local_id bigint) on commit drop;
  truncate _stk_map;
  insert into _stk_map
  select distinct on (upper(codigo)) upper(codigo), local_id from local_codigos
   where company_id = v_co and sistema = 'maxneo_almacen' order by upper(codigo), verificado desc, local_id;
  insert into _stk_map
  select distinct on (upper(trim(l.nombre))) upper(trim(l.nombre)), l.id from locales l
   where l.company_id = v_co and coalesce(l.propio, true)
   order by upper(trim(l.nombre)), (l.estado = 'cerrado'), l.id
  on conflict (almacen) do nothing;
  update stock_actual t set local_id = m.local_id from _stk_map m
   where t.company_id = v_co and upper(t.almacen) = m.almacen and t.local_id is distinct from m.local_id;
  update stock_dia t set local_id = m.local_id from _stk_map m
   where t.company_id = v_co and upper(t.almacen) = m.almacen and t.local_id is distinct from m.local_id;
  update stock_movs t set local_id = m.local_id from _stk_map m
   where t.company_id = v_co and upper(t.almacen) = m.almacen and t.local_id is distinct from m.local_id;
  select count(distinct almacen) into n from stock_actual where company_id = v_co and local_id is null;
  return n;
end $$;

-- Carga (en trozos): p = { carga, fuente, archivo, fecha, final,
--   items: [{almacen, producto, cantidad, pmp, valor, coste, minimo, maximo, ult_mov, ult_venta}],
--   movs:  [{mx_id, fecha, almacen, producto, tipo, documento, usuario, cantidad, stock_antes, stock_despues, coste_unit, coste_total}] }
-- Con final = true y si llegaron artículos: borra de la foto lo que ya no está, guarda el total del día por almacén y casa locales.
create or replace function public.stock_cargar_empresa(v_co text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id bigint := nullif(p->>'carga', '')::bigint; v_fecha date; n_i int := 0; n_m int := 0; v_sin int; v_items int;
begin
  if v_id is null then
    insert into stock_cargas(company_id, fuente, archivo, fecha)
    values (v_co, coalesce(p->>'fuente', 'maxneo_excel'), p->>'archivo', coalesce(nullif(p->>'fecha', '')::date, current_date - 1))
    returning id into v_id;
    insert into audit_log(company_id, accion, detalle)
    values (v_co, 'stock.carga', jsonb_build_object('carga', v_id, 'archivo', p->>'archivo', 'fuente', p->>'fuente', 'por', me_email()));
  elsif not exists (select 1 from stock_cargas where id = v_id and company_id = v_co) then
    raise exception 'Carga desconocida';
  end if;
  select fecha into v_fecha from stock_cargas where id = v_id;

  insert into stock_actual(company_id, almacen, producto, cantidad, pmp, valor, coste, minimo, maximo, ult_mov, ult_venta, fecha, carga_id)
  select v_co, f->>'almacen', f->>'producto', coalesce((f->>'cantidad')::numeric, 0), (f->>'pmp')::numeric, (f->>'valor')::numeric,
         (f->>'coste')::numeric, (f->>'minimo')::numeric, (f->>'maximo')::numeric,
         nullif(f->>'ult_mov', '')::date, nullif(f->>'ult_venta', '')::date, v_fecha, v_id
    from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) f
   where coalesce(f->>'almacen', '') <> '' and coalesce(f->>'producto', '') <> ''
  on conflict (company_id, almacen, producto) do update set cantidad = excluded.cantidad, pmp = excluded.pmp, valor = excluded.valor,
      coste = excluded.coste, minimo = excluded.minimo, maximo = excluded.maximo, ult_mov = excluded.ult_mov,
      ult_venta = excluded.ult_venta, fecha = excluded.fecha, carga_id = excluded.carga_id;
  get diagnostics n_i = row_count;

  insert into stock_movs(company_id, mx_id, fecha, almacen, producto, tipo, grupo, documento, usuario, cantidad, stock_antes, stock_despues,
      coste_unit, coste_total, carga_id)
  select v_co, f->>'mx_id', (f->>'fecha')::timestamptz, f->>'almacen', f->>'producto', coalesce(f->>'tipo', ''), stock_grupo(coalesce(f->>'tipo', '')),
         f->>'documento', f->>'usuario', (f->>'cantidad')::numeric, (f->>'stock_antes')::numeric, (f->>'stock_despues')::numeric,
         (f->>'coste_unit')::numeric, (f->>'coste_total')::numeric, v_id
    from jsonb_array_elements(coalesce(p->'movs', '[]'::jsonb)) f
   where coalesce(f->>'mx_id', '') <> '' and coalesce(f->>'almacen', '') <> '' and f->>'fecha' is not null
  on conflict (company_id, mx_id) do update set fecha = excluded.fecha, almacen = excluded.almacen, producto = excluded.producto,
      tipo = excluded.tipo, grupo = excluded.grupo, documento = excluded.documento, usuario = excluded.usuario, cantidad = excluded.cantidad,
      stock_antes = excluded.stock_antes, stock_despues = excluded.stock_despues, coste_unit = excluded.coste_unit,
      coste_total = excluded.coste_total, carga_id = excluded.carga_id;
  get diagnostics n_m = row_count;

  update stock_cargas set n_items = coalesce(n_items, 0) + n_i, n_movs = coalesce(n_movs, 0) + n_m where id = v_id;

  if coalesce((p->>'final')::boolean, false) then
    select n_items into v_items from stock_cargas where id = v_id;
    if coalesce(v_items, 0) > 0 then
      delete from stock_actual where company_id = v_co and carga_id is distinct from v_id;
      insert into stock_dia(company_id, fecha, almacen, referencias, unidades, valor, carga_id)
      select v_co, v_fecha, almacen, count(*), sum(cantidad), sum(valor), v_id
        from stock_actual where company_id = v_co group by almacen
      on conflict (company_id, fecha, almacen) do update set referencias = excluded.referencias, unidades = excluded.unidades,
          valor = excluded.valor, carga_id = excluded.carga_id;
    end if;
    v_sin := stock_casar_empresa(v_co);
    update stock_cargas set sin_local = v_sin, completa = true where id = v_id;
  end if;
  return jsonb_build_object('carga', v_id, 'items', n_i, 'movs', n_m, 'sin_local', v_sin);
end $$;

-- Desde la pantalla (solo administrador de la empresa actual).
create or replace function public.stock_cargar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar el stock'; end if;
  return stock_cargar_empresa(app_empresa_actual(), p);
end $$;

-- Desde un proceso en segundo plano (lector del correo de Maxneo): solo con la clave de servicio.
create or replace function public.stock_cargar_servicio(p_company text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return stock_cargar_empresa(p_company, p || jsonb_build_object('fuente', coalesce(p->>'fuente', 'maxneo_correo')));
end $$;

-- Resumen de movimientos por local y grupo en un periodo (para el COGS y las mermas). Respeta quién ve qué local.
create or replace function public.stock_movs_resumen(p_desde date, p_hasta date)
returns table (local_id bigint, almacen text, grupo text, tipo text, movimientos bigint, unidades numeric, coste numeric)
language sql stable security definer set search_path = public as $$
  select m.local_id, m.almacen, m.grupo, m.tipo, count(*), sum(m.cantidad), sum(m.coste_total)
    from stock_movs m
   where m.company_id = app_empresa_actual()
     and m.fecha >= p_desde and m.fecha < p_hasta + 1
     and (is_admin() or m.local_id in (select public.pyg_locales()))
   group by 1, 2, 3, 4 $$;

-- ---------- permisos ----------
alter table public.stock_cargas enable row level security;
alter table public.stock_actual enable row level security;
alter table public.stock_dia enable row level security;
alter table public.stock_movs enable row level security;

drop policy if exists stock_cargas_ver on public.stock_cargas;
create policy stock_cargas_ver on public.stock_cargas for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or can_space('propios')));
drop policy if exists stock_actual_ver on public.stock_actual;
create policy stock_actual_ver on public.stock_actual for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or local_id in (select public.pyg_locales())));
drop policy if exists stock_dia_ver on public.stock_dia;
create policy stock_dia_ver on public.stock_dia for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or local_id in (select public.pyg_locales())));
drop policy if exists stock_movs_ver on public.stock_movs;
create policy stock_movs_ver on public.stock_movs for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or local_id in (select public.pyg_locales())));

-- Se escribe solo por las funciones de carga.
revoke all on public.stock_cargas, public.stock_actual, public.stock_dia, public.stock_movs from anon, authenticated;
grant select on public.stock_cargas, public.stock_actual, public.stock_dia, public.stock_movs to authenticated;
revoke all on function public.stock_casar_empresa(text) from public;
revoke all on function public.stock_cargar_empresa(text, jsonb) from public;
revoke all on function public.stock_cargar(jsonb) from public;
revoke all on function public.stock_cargar_servicio(text, jsonb) from public, anon, authenticated;
revoke all on function public.stock_movs_resumen(date, date) from public;
grant execute on function public.stock_cargar(jsonb), public.stock_movs_resumen(date, date) to authenticated;
grant execute on function public.stock_cargar_servicio(text, jsonb) to service_role;

-- ---------- lector del correo diario de Maxneo (segundo plano) ----------
-- Cada noche, el envío 9 de Maxneo manda a Jaime un correo con tres Excel: venta (informe 188), cobros (189) y stock (190).
-- La función «maxneo-correo» (programada) lo lee por Microsoft Graph, guarda cada adjunto en el bucket privado «maxneo»
-- y carga el stock con stock_cargar_servicio(). Venta y cobros quedan guardados en cola (estado 'recibido') para su cargador.
create table if not exists public.maxneo_adjuntos (
  id bigserial primary key,
  company_id text not null,
  mensaje_id text not null,                        -- id del correo en Graph
  recibido_at timestamptz,
  asunto text,
  nombre text not null,
  tipo text not null,                              -- stock | venta | cobros | otro
  fecha date,                                      -- día al que se refieren los datos (día anterior al correo)
  tamano bigint,
  sha256 text,
  archivo_ref text,                                -- sq:maxneo/<empresa>/<fecha>/<nombre>
  estado text not null default 'recibido' check (estado in ('recibido', 'procesando', 'procesado', 'error', 'ignorado')),
  resultado jsonb,
  error text,
  created_at timestamptz not null default now(),
  procesado_at timestamptz,
  unique (company_id, mensaje_id, nombre)
);
create index if not exists maxneo_adjuntos_idx on public.maxneo_adjuntos(company_id, tipo, estado, fecha desc);
alter table public.maxneo_adjuntos enable row level security;
revoke all on public.maxneo_adjuntos from anon, authenticated;
grant select on public.maxneo_adjuntos to authenticated;
drop policy if exists maxneo_adjuntos_ver on public.maxneo_adjuntos;
create policy maxneo_adjuntos_ver on public.maxneo_adjuntos for select to authenticated
  using (company_id = app_empresa_actual() and is_admin());

insert into storage.buckets (id, name, public, file_size_limit)
values ('maxneo', 'maxneo', false, 104857600)
on conflict (id) do nothing;

-- Secreto de la llamada programada (lo lee solo el rol de servicio). En un servidor propio, cualquier cron llama igual.
insert into public.prov_ajustes (clave, valor)
values ('maxneo_cron_secret', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (clave) do nothing;

create or replace function public.maxneo_correo_llamar() returns bigint
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  select valor into u from prov_ajustes where clave = 'maxneo_funcion_url';
  select valor into s from prov_ajustes where clave = 'maxneo_cron_secret';
  return net.http_post(
    url := coalesce(u, 'https://bijxbyoahhbvvegvwrlu.supabase.co/functions/v1/maxneo-correo'),
    body := jsonb_build_object('action', 'tick'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', s),
    timeout_milliseconds := 150000);
end $$;
revoke all on function public.maxneo_correo_llamar() from public, anon, authenticated;

-- A los 20 minutos de cada hora entre las 00:20 y las 07:20 UTC (el correo sale a las 00:00 de Madrid).
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'maxneo-correo';
    perform cron.schedule('maxneo-correo', '20 0-7 * * *', 'select public.maxneo_correo_llamar()');
  end if;
end $$;
