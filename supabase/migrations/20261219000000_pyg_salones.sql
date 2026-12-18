-- Ficha del local · cuenta del salón (P&L mensual) y dashboards por área manager (18/12/2026).
-- Cada mes Jaime sube el pack de dashboards de salones (HTML con los datos embebidos) o, más adelante,
-- el Excel «ACTUALS» o la lectura de Maxneo. Se guarda una fila por salón, mes y escenario:
--  * escenario 'real'   : lo ocurrido (meses del año en curso y del año anterior)
--  * escenario 'budget' : el presupuesto del año
-- Importes en euros (el pack los trae en miles). Visitas y FTE en unidades.
-- El salón se casa con su local por local_codigos (sistema 'cco_pyg' = el CCO del P&L, 100xx, que no es el X3).
-- Quién lo ve: administrador y quien lleva hoy el local (local_ve + perfil 'am'). Works y Expansión no.
-- SQL estándar: la lectura del archivo se hace en el navegador; aquí solo se guardan y se casan los datos.

create table if not exists public.pyg_cargas (
  id bigserial primary key,
  company_id text not null,
  archivo text,
  fuente text not null default 'pack_html',   -- pack_html | actuals_xlsx | maxneo
  periodo text,                               -- p. ej. «Enero-Noviembre 2026»
  hasta date,                                 -- último mes con real
  n_salones int,
  sin_local int,
  comisiones_periodo text,
  cargado_por text default public.me_email(),
  publicado_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pyg_cargas_idx on public.pyg_cargas(company_id, created_at desc);

create table if not exists public.local_pyg_mes (
  id bigserial primary key,
  company_id text not null,
  cco text not null,                          -- CCO del P&L
  local_id bigint references public.locales(id) on delete set null,
  salon text,                                 -- nombre en el P&L
  gerencia text,
  marca text,
  lfl text,                                   -- LFL / OP / CL
  mes date not null,                          -- primer día del mes
  escenario text not null check (escenario in ('real', 'budget')),
  ventas numeric(14,2),
  producto numeric(14,2),
  visitas numeric(12,2),                      -- visitas totales (mujer + hombre)
  fte numeric(10,3),
  cogs numeric(14,2),
  personal numeric(14,2),
  personal_ic numeric(14,2),
  alquiler numeric(14,2),
  opex numeric(14,2),
  ebitda numeric(14,2),
  ebitda_contrib numeric(14,2),
  comision numeric(14,2),
  carga_id bigint references public.pyg_cargas(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (company_id, cco, mes, escenario)
);
create index if not exists local_pyg_mes_local_idx on public.local_pyg_mes(company_id, local_id, mes);

-- Comisiones por empleado (detalle sensible: solo admin y quien lleva el local).
create table if not exists public.local_comisiones_mes (
  id bigserial primary key,
  company_id text not null,
  local_id bigint references public.locales(id) on delete cascade,
  tienda text,                                -- nombre de la tienda en el informe de comisiones
  zona text,
  mes date not null,
  empleado text not null,
  comision numeric(12,2) not null default 0,
  carga_id bigint references public.pyg_cargas(id) on delete set null,
  unique (company_id, tienda, mes, empleado)
);
create index if not exists local_comisiones_local_idx on public.local_comisiones_mes(company_id, local_id, mes);

-- Locales cuyo P&L puede ver la persona: todos si es admin; si no, los que lleva hoy.
create or replace function public.pyg_locales() returns setof bigint
language sql stable security definer set search_path = public as $$
  select l.id from locales l where l.company_id = app_empresa_actual() and is_admin()
  union
  select x from locales_de(me_email()) x $$;

-- Casa las filas sin local por el código 'cco_pyg' (y si no hay, por el CCO X3 = cco + 11001/11000/10999 con el mismo nombre no se intenta: se asigna a mano).
create or replace function public.pyg_casar() returns int
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar el P&L'; end if;
  update local_pyg_mes p set local_id = c.local_id
    from (select distinct on (codigo) codigo, local_id from local_codigos
           where company_id = v_co and sistema = 'cco_pyg' order by codigo, verificado desc, local_id) c
   where p.company_id = v_co and p.cco = c.codigo and p.local_id is distinct from c.local_id;
  update local_comisiones_mes m set local_id = x.local_id
    from (select distinct on (codigo) codigo, local_id from local_codigos
           where company_id = v_co and sistema = 'comisiones' order by codigo, verificado desc, local_id) x
   where m.company_id = v_co and m.tienda = x.codigo and m.local_id is distinct from x.local_id;
  select count(distinct cco) into n from local_pyg_mes where company_id = v_co and local_id is null;
  return n;
end $$;

-- Carga de un pack: p = { archivo, fuente, periodo, hasta, comisiones_periodo, filas: [...], comisiones: [...] }.
-- Cada fila: { cco, salon, gerencia, marca, lfl, mes, escenario, ventas, …, solo_si_falta }.
-- solo_si_falta = true para el año anterior: no pisa un real que ya esté guardado.
create or replace function public.pyg_cargar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_id bigint; v_sin int; n_f int; n_c int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar el P&L'; end if;
  insert into pyg_cargas(company_id, archivo, fuente, periodo, hasta, comisiones_periodo, n_salones)
  values (v_co, p->>'archivo', coalesce(p->>'fuente', 'pack_html'), p->>'periodo', nullif(p->>'hasta', '')::date,
          p->>'comisiones_periodo', (select count(distinct f->>'cco') from jsonb_array_elements(p->'filas') f))
  returning id into v_id;

  insert into local_pyg_mes(company_id, cco, salon, gerencia, marca, lfl, mes, escenario, ventas, producto, visitas, fte,
      cogs, personal, personal_ic, alquiler, opex, ebitda, ebitda_contrib, comision, carga_id, updated_at)
  select v_co, f->>'cco', f->>'salon', f->>'gerencia', f->>'marca', f->>'lfl', (f->>'mes')::date, f->>'escenario',
      (f->>'ventas')::numeric, (f->>'producto')::numeric, (f->>'visitas')::numeric, (f->>'fte')::numeric,
      (f->>'cogs')::numeric, (f->>'personal')::numeric, (f->>'personal_ic')::numeric, (f->>'alquiler')::numeric,
      (f->>'opex')::numeric, (f->>'ebitda')::numeric, (f->>'ebitda_contrib')::numeric, (f->>'comision')::numeric, v_id, now()
    from jsonb_array_elements(p->'filas') f
   where not coalesce((f->>'solo_si_falta')::boolean, false)
  on conflict (company_id, cco, mes, escenario) do update set
      salon = excluded.salon, gerencia = excluded.gerencia, marca = excluded.marca, lfl = excluded.lfl,
      ventas = excluded.ventas, producto = excluded.producto, visitas = excluded.visitas, fte = excluded.fte,
      cogs = excluded.cogs, personal = excluded.personal, personal_ic = excluded.personal_ic, alquiler = excluded.alquiler,
      opex = excluded.opex, ebitda = excluded.ebitda, ebitda_contrib = excluded.ebitda_contrib, comision = excluded.comision,
      carga_id = excluded.carga_id, updated_at = now();
  get diagnostics n_f = row_count;

  insert into local_pyg_mes(company_id, cco, salon, gerencia, marca, lfl, mes, escenario, ventas, producto, visitas, fte,
      cogs, personal, personal_ic, alquiler, opex, ebitda, ebitda_contrib, comision, carga_id)
  select v_co, f->>'cco', f->>'salon', f->>'gerencia', f->>'marca', f->>'lfl', (f->>'mes')::date, f->>'escenario',
      (f->>'ventas')::numeric, (f->>'producto')::numeric, (f->>'visitas')::numeric, (f->>'fte')::numeric,
      (f->>'cogs')::numeric, (f->>'personal')::numeric, (f->>'personal_ic')::numeric, (f->>'alquiler')::numeric,
      (f->>'opex')::numeric, (f->>'ebitda')::numeric, (f->>'ebitda_contrib')::numeric, (f->>'comision')::numeric, v_id
    from jsonb_array_elements(p->'filas') f
   where coalesce((f->>'solo_si_falta')::boolean, false)
  on conflict (company_id, cco, mes, escenario) do nothing;

  if jsonb_array_length(coalesce(p->'comisiones', '[]'::jsonb)) > 0 then
    insert into local_comisiones_mes(company_id, tienda, zona, mes, empleado, comision, carga_id)
    select v_co, c->>'tienda', c->>'zona', (c->>'mes')::date, c->>'empleado', coalesce((c->>'comision')::numeric, 0), v_id
      from jsonb_array_elements(p->'comisiones') c
    on conflict (company_id, tienda, mes, empleado) do update set comision = excluded.comision, zona = excluded.zona, carga_id = excluded.carga_id;
    get diagnostics n_c = row_count;
  end if;

  v_sin := pyg_casar();
  update pyg_cargas set sin_local = v_sin where id = v_id;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.pyg.carga', jsonb_build_object('carga', v_id, 'archivo', p->>'archivo', 'filas', n_f, 'comisiones', n_c, 'sin_local', v_sin, 'por', me_email()));
  return jsonb_build_object('carga', v_id, 'filas', n_f, 'comisiones', coalesce(n_c, 0), 'sin_local', v_sin);
end $$;

-- Renta de la etapa abierta = último alquiler real del P&L (solo si la etapa no tiene renta puesta a mano o la puso esta carga).
create or replace function public.pyg_renta_etapas() returns int
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int;
begin
  if not is_admin() then raise exception 'Solo un administrador'; end if;
  update local_etapas e set renta = round(x.alquiler, 0), updated_at = now(), updated_by = 'pyg'
    from (select distinct on (local_id) local_id, -alquiler as alquiler from local_pyg_mes
           where company_id = v_co and escenario = 'real' and local_id is not null and coalesce(alquiler, 0) < 0
           order by local_id, mes desc) x
   where e.company_id = v_co and e.local_id = x.local_id and e.hasta is null
     and (e.renta is null or e.updated_by = 'pyg');
  get diagnostics n = row_count;
  return n;
end $$;

alter table public.pyg_cargas enable row level security;
alter table public.local_pyg_mes enable row level security;
alter table public.local_comisiones_mes enable row level security;

drop policy if exists pyg_cargas_ver on public.pyg_cargas;
create policy pyg_cargas_ver on public.pyg_cargas for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or can_space('propios')));
drop policy if exists pyg_cargas_admin on public.pyg_cargas;
create policy pyg_cargas_admin on public.pyg_cargas for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

drop policy if exists local_pyg_mes_ver on public.local_pyg_mes;
create policy local_pyg_mes_ver on public.local_pyg_mes for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or local_id in (select public.pyg_locales())));
drop policy if exists local_pyg_mes_admin on public.local_pyg_mes;
create policy local_pyg_mes_admin on public.local_pyg_mes for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

drop policy if exists local_comisiones_ver on public.local_comisiones_mes;
create policy local_comisiones_ver on public.local_comisiones_mes for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or local_id in (select public.pyg_locales())));
drop policy if exists local_comisiones_admin on public.local_comisiones_mes;
create policy local_comisiones_admin on public.local_comisiones_mes for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

grant select, insert, update, delete on public.pyg_cargas, public.local_pyg_mes, public.local_comisiones_mes to authenticated;
grant usage, select on sequence public.pyg_cargas_id_seq, public.local_pyg_mes_id_seq, public.local_comisiones_mes_id_seq to authenticated;
revoke all on function public.pyg_locales() from public;
revoke all on function public.pyg_casar() from public;
revoke all on function public.pyg_cargar(jsonb) from public;
revoke all on function public.pyg_renta_etapas() from public;
grant execute on function public.pyg_locales(), public.pyg_casar(), public.pyg_cargar(jsonb), public.pyg_renta_etapas() to authenticated;

-- Totales de la red por mes (sin detalle por salón), para que cada área manager compare sus salones con la media.
create or replace function public.pyg_red() returns table (mes date, escenario text, ventas numeric, producto numeric, visitas numeric, fte numeric,
  cogs numeric, personal numeric, personal_ic numeric, alquiler numeric, opex numeric, ebitda numeric, ebitda_contrib numeric, comision numeric)
language sql stable security definer set search_path = public as $$
  select p.mes, p.escenario, sum(p.ventas), sum(p.producto), sum(p.visitas), sum(p.fte), sum(p.cogs), sum(p.personal), sum(p.personal_ic),
         sum(p.alquiler), sum(p.opex), sum(p.ebitda), sum(p.ebitda_contrib), sum(p.comision)
    from local_pyg_mes p
   where p.company_id = app_empresa_actual() and (is_admin() or can_space('propios') or exists (select 1 from pyg_locales()))
   group by p.mes, p.escenario $$;
revoke all on function public.pyg_red() from public;
grant execute on function public.pyg_red() to authenticated;
