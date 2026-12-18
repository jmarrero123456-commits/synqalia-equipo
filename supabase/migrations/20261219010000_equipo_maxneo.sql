-- Equipo de salones · facturación por profesional desde Maxneo (18/12/2026).
-- Fuente hoy: lectura de Maxneo › Estadísticas › Análisis de salones (archivo JSON que se sube en Red › Carga de Maxneo).
-- Fuente diaria prevista: el Excel del envío programado de Maxneo (informe 188, líneas de venta del día anterior).
-- En enero, la API de Maxneo. La carga se lee en el navegador; aquí solo se guardan y se casan los datos (SQL estándar).
-- Se guarda por salón de Maxneo (mx_shop = id del salón en Maxneo) y mes; el local se casa por local_codigos sistema 'maxneo'.
-- Quién lo ve: administrador y el área manager que lleva hoy el local (pyg_locales(), la misma regla que el P&L).

create table if not exists public.equipo_cargas (
  id bigserial primary key,
  company_id text not null,
  fuente text not null default 'maxneo_panel',   -- maxneo_panel | maxneo_excel | maxneo_api
  archivo text,
  desde date,
  hasta date,
  n_salones int,
  sin_local int,
  cargado_por text default public.me_email(),
  created_at timestamptz not null default now()
);
create index if not exists equipo_cargas_idx on public.equipo_cargas(company_id, created_at desc);

-- Totales del salón por mes (con el mismo mes del año anterior).
create table if not exists public.equipo_salon_mes (
  id bigserial primary key,
  company_id text not null,
  mx_shop text not null,
  local_id bigint references public.locales(id) on delete set null,
  salon text,
  marca text,
  mes date not null,                              -- primer día del mes
  facturacion numeric(14,2),
  facturacion_py numeric(14,2),
  tickets int,
  tickets_py int,
  carga_id bigint references public.equipo_cargas(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (company_id, mx_shop, mes)
);
create index if not exists equipo_salon_mes_local_idx on public.equipo_salon_mes(company_id, local_id, mes);

-- Rendimiento de cada profesional en un salón y mes (dato de empleados: solo admin y quien lleva el local).
create table if not exists public.equipo_prof_mes (
  id bigserial primary key,
  company_id text not null,
  mx_shop text not null,
  local_id bigint references public.locales(id) on delete set null,
  mes date not null,
  prof_id text not null,                          -- id del profesional en Maxneo
  nombre text,                                    -- como lo muestra Maxneo (nombre e inicial)
  categoria text,
  servicios numeric(14,2),
  productos numeric(14,2),
  total_py numeric(14,2),                         -- facturación del mismo mes del año anterior
  ocupacion numeric(6,2),                         -- %
  horas numeric(8,2),
  tickets int,
  carga_id bigint references public.equipo_cargas(id) on delete set null,
  unique (company_id, mx_shop, mes, prof_id)
);
create index if not exists equipo_prof_mes_local_idx on public.equipo_prof_mes(company_id, local_id, mes);
create index if not exists equipo_prof_mes_prof_idx on public.equipo_prof_mes(company_id, prof_id);

-- Desgloses del salón por mes: familias de servicio y marcas de producto (y por profesional cuando llegue el Excel diario).
create table if not exists public.equipo_desglose_mes (
  id bigserial primary key,
  company_id text not null,
  mx_shop text not null,
  local_id bigint references public.locales(id) on delete set null,
  mes date not null,
  tipo text not null check (tipo in ('familia_servicio', 'marca_producto')),
  prof_id text not null default '',               -- '' = todo el salón
  etiqueta text not null,
  importe numeric(14,2),
  importe_py numeric(14,2),
  unidades numeric(12,2),
  carga_id bigint references public.equipo_cargas(id) on delete set null,
  unique (company_id, mx_shop, mes, tipo, prof_id, etiqueta)
);
create index if not exists equipo_desglose_local_idx on public.equipo_desglose_mes(company_id, local_id, mes);

-- Casa las filas con su local por el código 'maxneo' de la ficha del local.
create or replace function public.equipo_casar() returns int
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar los datos de Maxneo'; end if;
  with c as (select distinct on (codigo) codigo, local_id from local_codigos
              where company_id = v_co and sistema = 'maxneo' order by codigo, verificado desc, local_id)
  update equipo_salon_mes t set local_id = c.local_id from c
   where t.company_id = v_co and t.mx_shop = c.codigo and t.local_id is distinct from c.local_id;
  with c as (select distinct on (codigo) codigo, local_id from local_codigos
              where company_id = v_co and sistema = 'maxneo' order by codigo, verificado desc, local_id)
  update equipo_prof_mes t set local_id = c.local_id from c
   where t.company_id = v_co and t.mx_shop = c.codigo and t.local_id is distinct from c.local_id;
  with c as (select distinct on (codigo) codigo, local_id from local_codigos
              where company_id = v_co and sistema = 'maxneo' order by codigo, verificado desc, local_id)
  update equipo_desglose_mes t set local_id = c.local_id from c
   where t.company_id = v_co and t.mx_shop = c.codigo and t.local_id is distinct from c.local_id;
  select count(distinct mx_shop) into n from equipo_salon_mes where company_id = v_co and local_id is null;
  return n;
end $$;

-- Carga: p = { fuente, archivo, desde, hasta, salones: [{mx_shop, salon, marca, mes, facturacion, facturacion_py, tickets, tickets_py}],
--              profesionales: [{mx_shop, mes, prof_id, nombre, categoria, servicios, productos, total_py, ocupacion, horas, tickets}],
--              desgloses: [{mx_shop, mes, tipo, prof_id, etiqueta, importe, importe_py, unidades}] }.
-- Se puede llamar en varios trozos con el mismo carga_id (p.carga) para no mandar todo de golpe.
create or replace function public.equipo_cargar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_id bigint := nullif(p->>'carga', '')::bigint; v_sin int; n_s int; n_p int; n_d int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar los datos de Maxneo'; end if;
  if v_id is null then
    insert into equipo_cargas(company_id, fuente, archivo, desde, hasta)
    values (v_co, coalesce(p->>'fuente', 'maxneo_panel'), p->>'archivo', nullif(p->>'desde', '')::date, nullif(p->>'hasta', '')::date)
    returning id into v_id;
  elsif not exists (select 1 from equipo_cargas where id = v_id and company_id = v_co) then
    raise exception 'Carga desconocida';
  end if;

  insert into equipo_salon_mes(company_id, mx_shop, salon, marca, mes, facturacion, facturacion_py, tickets, tickets_py, carga_id, updated_at)
  select v_co, f->>'mx_shop', f->>'salon', f->>'marca', (f->>'mes')::date, (f->>'facturacion')::numeric, (f->>'facturacion_py')::numeric,
         (f->>'tickets')::int, (f->>'tickets_py')::int, v_id, now()
    from jsonb_array_elements(coalesce(p->'salones', '[]'::jsonb)) f
  on conflict (company_id, mx_shop, mes) do update set salon = excluded.salon, marca = excluded.marca,
      facturacion = excluded.facturacion, facturacion_py = excluded.facturacion_py, tickets = excluded.tickets,
      tickets_py = excluded.tickets_py, carga_id = excluded.carga_id, updated_at = now();
  get diagnostics n_s = row_count;

  -- Los profesionales de un salón y mes se sustituyen enteros (si alguien deja de salir, desaparece).
  delete from equipo_prof_mes t using (select distinct f->>'mx_shop' s, (f->>'mes')::date m from jsonb_array_elements(coalesce(p->'profesionales', '[]'::jsonb)) f) x
   where t.company_id = v_co and t.mx_shop = x.s and t.mes = x.m and t.carga_id is distinct from v_id;
  insert into equipo_prof_mes(company_id, mx_shop, mes, prof_id, nombre, categoria, servicios, productos, total_py, ocupacion, horas, tickets, carga_id)
  select v_co, f->>'mx_shop', (f->>'mes')::date, f->>'prof_id', f->>'nombre', f->>'categoria', (f->>'servicios')::numeric, (f->>'productos')::numeric,
         (f->>'total_py')::numeric, (f->>'ocupacion')::numeric, (f->>'horas')::numeric, (f->>'tickets')::int, v_id
    from jsonb_array_elements(coalesce(p->'profesionales', '[]'::jsonb)) f
  on conflict (company_id, mx_shop, mes, prof_id) do update set nombre = excluded.nombre, categoria = excluded.categoria,
      servicios = excluded.servicios, productos = excluded.productos, total_py = excluded.total_py, ocupacion = excluded.ocupacion,
      horas = excluded.horas, tickets = excluded.tickets, carga_id = excluded.carga_id;
  get diagnostics n_p = row_count;

  insert into equipo_desglose_mes(company_id, mx_shop, mes, tipo, prof_id, etiqueta, importe, importe_py, unidades, carga_id)
  select v_co, f->>'mx_shop', (f->>'mes')::date, f->>'tipo', coalesce(f->>'prof_id', ''), f->>'etiqueta', (f->>'importe')::numeric,
         (f->>'importe_py')::numeric, (f->>'unidades')::numeric, v_id
    from jsonb_array_elements(coalesce(p->'desgloses', '[]'::jsonb)) f
  on conflict (company_id, mx_shop, mes, tipo, prof_id, etiqueta) do update set importe = excluded.importe,
      importe_py = excluded.importe_py, unidades = excluded.unidades, carga_id = excluded.carga_id;
  get diagnostics n_d = row_count;

  v_sin := equipo_casar();
  update equipo_cargas set sin_local = v_sin,
         n_salones = (select count(distinct mx_shop) from equipo_salon_mes where company_id = v_co and carga_id = v_id)
   where id = v_id;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.equipo.carga', jsonb_build_object('carga', v_id, 'archivo', p->>'archivo', 'salones', n_s, 'profesionales', n_p, 'desgloses', n_d, 'sin_local', v_sin, 'por', me_email()));
  return jsonb_build_object('carga', v_id, 'salones', n_s, 'profesionales', n_p, 'desgloses', n_d, 'sin_local', v_sin);
end $$;

alter table public.equipo_cargas enable row level security;
alter table public.equipo_salon_mes enable row level security;
alter table public.equipo_prof_mes enable row level security;
alter table public.equipo_desglose_mes enable row level security;

drop policy if exists equipo_cargas_ver on public.equipo_cargas;
create policy equipo_cargas_ver on public.equipo_cargas for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or can_space('propios')));
drop policy if exists equipo_cargas_admin on public.equipo_cargas;
create policy equipo_cargas_admin on public.equipo_cargas for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

drop policy if exists equipo_salon_mes_ver on public.equipo_salon_mes;
create policy equipo_salon_mes_ver on public.equipo_salon_mes for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or local_id in (select public.pyg_locales())));
drop policy if exists equipo_salon_mes_admin on public.equipo_salon_mes;
create policy equipo_salon_mes_admin on public.equipo_salon_mes for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

drop policy if exists equipo_prof_mes_ver on public.equipo_prof_mes;
create policy equipo_prof_mes_ver on public.equipo_prof_mes for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or local_id in (select public.pyg_locales())));
drop policy if exists equipo_prof_mes_admin on public.equipo_prof_mes;
create policy equipo_prof_mes_admin on public.equipo_prof_mes for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

drop policy if exists equipo_desglose_ver on public.equipo_desglose_mes;
create policy equipo_desglose_ver on public.equipo_desglose_mes for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or local_id in (select public.pyg_locales())));
drop policy if exists equipo_desglose_admin on public.equipo_desglose_mes;
create policy equipo_desglose_admin on public.equipo_desglose_mes for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

grant select, insert, update, delete on public.equipo_cargas, public.equipo_salon_mes, public.equipo_prof_mes, public.equipo_desglose_mes to authenticated;
grant usage, select on sequence public.equipo_cargas_id_seq, public.equipo_salon_mes_id_seq, public.equipo_prof_mes_id_seq, public.equipo_desglose_mes_id_seq to authenticated;
revoke all on function public.equipo_casar() from public;
revoke all on function public.equipo_cargar(jsonb) from public;
grant execute on function public.equipo_casar(), public.equipo_cargar(jsonb) to authenticated;
