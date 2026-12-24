-- Club 100 (Jaime, 24/12/2026): acuerdos por los que se paga a franquiciados según lo que compran.
-- 1) Objetivos por trimestre también por marca, con su estado (propuesto, enviado, aceptado, aprobado).
-- 2) Asociados, condiciones con fecha de inicio, liquidación trimestral y ajuste de trimestres ya aprobados.
-- 3) El 9+1 de Wella: lo que Wella descuenta por los tubos gratis de cada franquiciado.
-- Todo es SQL estándar. Las tablas se leen y se escriben solo por las funciones: filtran por empresa y por persona.

-- ---------- 1. objetivos por marca ----------
alter table public.compras_objetivos_trim add column if not exists marca text not null default '';
alter table public.compras_objetivos_trim add column if not exists estado text not null default 'aprobado';
alter table public.compras_objetivos_trim add column if not exists acuerdo_id bigint;   -- pactado en un acuerdo firmado: no se toca desde Compras
alter table public.compras_objetivos_trim drop constraint if exists compras_objetivos_trim_estado_check;
alter table public.compras_objetivos_trim add constraint compras_objetivos_trim_estado_check check (estado in ('propuesto', 'enviado', 'aceptado', 'aprobado'));
alter table public.compras_objetivos_trim drop constraint compras_objetivos_trim_pkey;
alter table public.compras_objetivos_trim add primary key (company_id, clave, proveedor, anio, trimestre, marca);

drop function if exists public.compras_trim_datos(text, text, date);
create or replace function public.compras_trim_datos(p_empresa text, p_prov text, p_ini date, p_marca text default '')
returns table(clave text, nombre text, salones integer, actual numeric, base numeric)
language sql stable security definer set search_path to 'public' as $$
  with f as (select * from franq_locales(p_empresa)),
  c as (
    select coalesce(f.clave, franq_clave(g.grupo)) clave, c.mes, case when p_marca = '' then c.importe else coalesce((c.marcas->>p_marca)::numeric, 0) end importe
      from compras_mes c
      left join f on f.local_id = c.local_id
      left join compras_codigo_grupo g on c.local_id is null and g.company_id = c.company_id and g.proveedor = c.proveedor and g.codigo = c.codigo
     where c.company_id = p_empresa and c.proveedor = p_prov
       and ((c.mes >= p_ini and c.mes < p_ini + interval '3 months')
         or (c.mes >= p_ini - interval '1 year' and c.mes < p_ini - interval '9 months'))),
  s as (select c.clave, coalesce(sum(c.importe) filter (where c.mes >= p_ini), 0) actual, coalesce(sum(c.importe) filter (where c.mes < p_ini), 0) base
          from c where c.clave is not null group by 1),
  t as (select f.clave, min(f.nombre) nombre, count(*)::int salones from f group by 1)
  select t.clave, t.nombre, t.salones, coalesce(s.actual, 0), coalesce(s.base, 0) from t left join s using (clave)
$$;

drop function if exists public.compras_trimestre(text, integer, integer);
create or replace function public.compras_trimestre(p_prov text, p_anio integer, p_trim integer, p_marca text default '')
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare co text := app_empresa_actual(); ini date;
begin
  if co is null or not is_admin() then raise exception 'Solo el administrador fija los objetivos de compra' using errcode = '42501'; end if;
  if p_trim not between 1 and 4 then raise exception 'Trimestre no válido'; end if;
  ini := make_date(p_anio, (p_trim - 1) * 3 + 1, 1);
  return jsonb_build_object(
    'meses', (select coalesce(jsonb_agg(m.mes order by m.mes), '[]') from compras_meses_completos(co) m where m.proveedor = p_prov and m.mes >= ini and m.mes < ini + interval '3 months'),
    'meses_base', (select coalesce(jsonb_agg(m.mes order by m.mes), '[]') from compras_meses_completos(co) m where m.proveedor = p_prov and m.mes >= ini - interval '1 year' and m.mes < ini - interval '9 months'),
    'filas', (select coalesce(jsonb_agg(jsonb_build_object('clave', d.clave, 'nombre', d.nombre, 'salones', d.salones, 'actual', round(d.actual, 2), 'base', round(d.base, 2),
                'objetivo', o.importe, 'estado', o.estado, 'acuerdo', o.acuerdo_id, 'por', o.aprobado_por) order by d.base desc, d.nombre), '[]')
                from compras_trim_datos(co, p_prov, ini, coalesce(p_marca, '')) d
                left join compras_objetivos_trim o on o.company_id = co and o.clave = d.clave and o.proveedor = p_prov and o.anio = p_anio and o.trimestre = p_trim and o.marca = coalesce(p_marca, '')
               where d.base > 0 or d.actual > 0 or o.importe is not null));
end $$;

drop function if exists public.compras_objetivos_guardar(text, integer, integer, jsonb);
create or replace function public.compras_objetivos_guardar(p_prov text, p_anio integer, p_trim integer, p_filas jsonb, p_marca text default '')
returns integer language plpgsql security definer set search_path to 'public' as $$
declare co text := app_empresa_actual(); n integer; mk text := coalesce(p_marca, '');
begin
  if co is null or not is_admin() then raise exception 'Solo el administrador fija los objetivos de compra' using errcode = '42501'; end if;
  if jsonb_typeof(p_filas) <> 'array' then raise exception 'Datos no válidos'; end if;
  if exists (select 1 from compras_objetivos_trim o where o.company_id = co and o.proveedor = p_prov and o.anio = p_anio and o.trimestre = p_trim and o.marca = mk
              and o.acuerdo_id is not null and o.clave in (select x->>'clave' from jsonb_array_elements(p_filas) x)) then
    raise exception 'Este objetivo está pactado en un acuerdo: se cambia modificando el acuerdo'; end if;
  insert into audit_log(company_id, accion, detalle)
  select co, 'red.compras.objetivo_trimestre', jsonb_build_object('por', me_email(), 'proveedor', p_prov, 'marca', mk, 'anio', p_anio, 'trimestre', p_trim, 'despues', p_filas,
    'antes', (select coalesce(jsonb_agg(jsonb_build_object('clave', o.clave, 'importe', o.importe, 'estado', o.estado)), '[]') from compras_objetivos_trim o
               where o.company_id = co and o.proveedor = p_prov and o.anio = p_anio and o.trimestre = p_trim and o.marca = mk and o.clave in (select x->>'clave' from jsonb_array_elements(p_filas) x)));
  delete from compras_objetivos_trim o where o.company_id = co and o.proveedor = p_prov and o.anio = p_anio and o.trimestre = p_trim and o.marca = mk
     and o.clave in (select x->>'clave' from jsonb_array_elements(p_filas) x where coalesce((x->>'importe')::numeric, 0) <= 0);
  insert into compras_objetivos_trim(company_id, clave, nombre, proveedor, anio, trimestre, marca, importe, estado, aprobado_por)
  select co, x->>'clave', coalesce(x->>'nombre', x->>'clave'), p_prov, p_anio, p_trim, mk, round((x->>'importe')::numeric, 2), coalesce(x->>'estado', 'aprobado'),
         case when coalesce(x->>'estado', 'aprobado') = 'aprobado' then me_email() end
    from jsonb_array_elements(p_filas) x where nullif(x->>'clave', '') is not null and coalesce((x->>'importe')::numeric, 0) > 0
  on conflict (company_id, clave, proveedor, anio, trimestre, marca) do update set importe = excluded.importe, nombre = excluded.nombre, estado = excluded.estado, aprobado_por = excluded.aprobado_por, updated_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- El Resumen de Franquicias solo avisa con el objetivo total del proveedor y ya aprobado
do $$
declare d text := pg_get_functiondef('public.franq_resumen()'::regprocedure); v text := 'o.company_id = co and o.proveedor = u.proveedor'; nuevo text := v || ' and o.marca = '''' and o.estado = ''aprobado''';
begin
  if position(nuevo in d) > 0 then return; end if;
  if (length(d) - length(replace(d, v, ''))) / length(v) <> 2 then raise exception 'franq_resumen ha cambiado: revisar el filtro de objetivos'; end if;
  execute replace(d, v, nuevo);
end $$;

-- ---------- 2. Club 100 ----------
create table if not exists public.club100_asociados (
  company_id text not null,
  clave      text not null,                     -- franquiciado normalizado (franq_clave)
  nombre     text not null,
  sociedad   text,                              -- sociedad del grupo que paga (grupo_sociedades.codigo)
  compensa_canon boolean not null default false,
  extra_pct  numeric not null default 5 check (extra_pct between 0 and 100),
  extra_modo text not null default 'trimestral' check (extra_modo in ('trimestral', 'anual', 'no')),
  extra_provs text[] not null default '{loreal}',
  activo     boolean not null default true,
  nota       text,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (company_id, clave)
);
create table if not exists public.club100_condiciones (
  id         bigint generated always as identity primary key,
  company_id text not null,
  clave      text not null,
  proveedor  text not null check (proveedor in ('central', 'wella', 'loreal', 'ghd')),
  marca      text not null default '',          -- '' = todo el proveedor
  clase      text not null default '' check (clase in ('', 'tecnico', 'reventa')),
  pct        numeric not null check (pct between 0 and 100),
  base       text not null default 'neto' check (base in ('bruto', 'neto')),
  desde      date not null check (extract(day from desde) = 1 and extract(month from desde) in (1, 4, 7, 10)),   -- por trimestres completos
  hasta      date check (hasta is null or (hasta > desde and extract(day from hasta + 1) = 1 and extract(month from hasta + 1) in (1, 4, 7, 10))),
  nota       text,
  created_by text,
  created_at timestamptz not null default now(),
  foreign key (company_id, clave) references public.club100_asociados (company_id, clave)
);
create index if not exists club100_cond_idx on public.club100_condiciones (company_id, clave);
-- Compra del trimestre que no está en compras_mes (bruto, o separada en técnico y reventa): se apunta aquí
create table if not exists public.club100_bases (
  company_id text not null, clave text not null, proveedor text not null, marca text not null default '', clase text not null default '',
  anio integer not null, trimestre integer not null check (trimestre between 1 and 4),
  bruto numeric, neto numeric, updated_by text, updated_at timestamptz not null default now(),
  primary key (company_id, clave, proveedor, marca, clase, anio, trimestre)
);
create table if not exists public.club100_liquidaciones (
  id         bigint generated always as identity primary key,
  company_id text not null,
  clave      text not null,
  nombre     text not null,
  anio       integer not null check (anio between 2022 and 2100),
  trimestre  integer not null check (trimestre between 1 and 4),
  estado     text not null check (estado in ('aprobado', 'factura', 'financiero', 'pagado')),
  lineas     jsonb not null default '[]',       -- cálculo tal y como se aprobó
  ajuste     numeric not null default 0,        -- diferencia de trimestres anteriores ya aprobados
  importe    numeric not null check (importe >= 0),   -- sin IVA
  manual     boolean not null default false,    -- hecha fuera de Synqalia: no se recalcula
  factura    text,
  nota       text,
  aprobado_por text, aprobado_at timestamptz not null default now(), pagado_at date,
  updated_at timestamptz not null default now(),
  unique (company_id, clave, anio, trimestre)
);
-- ---------- 3. 9+1 de Wella ----------
create table if not exists public.club100_wella (
  company_id text not null, codigo text not null, nombre text, mes date not null,
  contractual numeric not null default 0, promocional numeric not null default 0, unidades numeric not null default 0,
  updated_by text, updated_at timestamptz not null default now(), primary key (company_id, codigo, mes)
);
create table if not exists public.club100_wella_codigos (
  company_id text not null, codigo text not null, clave text, desde date, updated_by text, updated_at timestamptz not null default now(), primary key (company_id, codigo)
);
create table if not exists public.club100_wella_descuentos (   -- lo que Wella dice que descuenta cada trimestre
  company_id text not null, anio integer not null, trimestre integer not null check (trimestre between 1 and 4), importe numeric not null, updated_by text,
  updated_at timestamptz not null default now(), primary key (company_id, anio, trimestre)
);
do $$ declare t text; begin
  foreach t in array array['club100_asociados', 'club100_condiciones', 'club100_bases', 'club100_liquidaciones', 'club100_wella', 'club100_wella_codigos', 'club100_wella_descuentos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for select to authenticated using (company_id = (select app_empresa_actual()) and (select is_admin()))', t || '_admin', t);
  end loop;
end $$;

-- Franquiciados que ve cada persona: el administrador, todos; un área manager, los suyos
create or replace function public.club100_claves() returns setof text
language sql stable security definer set search_path to 'public' as $$
  select distinct f.clave from franq_locales((select app_empresa_actual())) f join locales l on l.id = f.local_id
   where (select is_admin()) or ((select can_space('franquicias')) and (select me_email()) <> '' and (lower(coalesce(l.responsable_email, '')) = (select me_email())
      or l.id in (select e.local_id from local_etapas e where e.company_id = (select app_empresa_actual()) and e.hasta is null and lower(coalesce(e.responsable_email, '')) = (select me_email()))))
$$;

-- Compra de cada franquiciado por trimestre: total del proveedor (marca '') y cada marca. El bruto solo si lo traen todas las filas
create or replace function public.club100_compras(p_empresa text, p_anio integer)
returns table(clave text, proveedor text, marca text, trimestre integer, neto numeric, bruto numeric)
language sql stable security definer set search_path to 'public' as $$
  with f as (select * from franq_locales(p_empresa)),
  c as (select coalesce(f.clave, franq_clave(g.grupo)) clave, c.proveedor, extract(quarter from c.mes)::int trimestre, c.importe, c.bruto, c.marcas
          from compras_mes c left join f on f.local_id = c.local_id
          left join compras_codigo_grupo g on c.local_id is null and g.company_id = c.company_id and g.proveedor = c.proveedor and g.codigo = c.codigo
         where c.company_id = p_empresa and c.mes >= make_date(p_anio, 1, 1) and c.mes < make_date(p_anio + 1, 1, 1))
  select c.clave, c.proveedor, '', c.trimestre, sum(c.importe), case when count(c.bruto) = count(*) then sum(c.bruto) end from c where c.clave is not null group by 1, 2, 4
  union all
  select c.clave, c.proveedor, m.key, c.trimestre, sum(m.value::numeric), null from c cross join lateral jsonb_each_text(coalesce(c.marcas, '{}')) m where c.clave is not null group by 1, 2, 3, 4
$$;

-- Cálculo de un año entero, línea a línea. valor null = falta el dato; completo = se puede liquidar
create or replace function public.club100_lineas(p_empresa text, p_anio integer)
returns table(clave text, trimestre integer, tipo text, proveedor text, marca text, clase text, base text, valor numeric, pct numeric, objetivo numeric, importe numeric, completo boolean, dato text)
language sql stable security definer set search_path to 'public' as $$
  with t as (select q, make_date(p_anio, q * 3 - 2, 1) ini from generate_series(1, 4) q),
  c as materialized (select * from club100_compras(p_empresa, p_anio)),
  ok as materialized (select m.proveedor, extract(quarter from m.mes)::int q from compras_meses_completos(p_empresa) m where extract(year from m.mes) = p_anio group by 1, 2 having count(*) = 3),
  a as (select * from club100_asociados x where x.company_id = p_empresa and x.activo),
  fijo as (
    select k.clave, t.q, k.proveedor, k.marca, k.clase, k.base, k.pct,
           case k.base when 'neto' then b.neto else b.bruto end mano,
           case when k.clase <> '' then null when c.clave is null then case when ok.q is not null then 0 end when k.base = 'neto' then c.neto else c.bruto end auto,
           ok.q is not null cerrado
      from club100_condiciones k join a on a.clave = k.clave
      join t on k.desde <= t.ini and (k.hasta is null or k.hasta >= t.ini)
      left join c on c.clave = k.clave and c.proveedor = k.proveedor and c.marca = k.marca and c.trimestre = t.q
      left join ok on ok.proveedor = k.proveedor and ok.q = t.q
      left join club100_bases b on b.company_id = p_empresa and b.clave = k.clave and b.proveedor = k.proveedor and b.marca = k.marca and b.clase = k.clase and b.anio = p_anio and b.trimestre = t.q
     where k.company_id = p_empresa),
  -- si un proveedor tiene objetivo por marca y total en el mismo trimestre, cuentan los de las marcas
  obj as (
    select o.clave, o.proveedor, o.marca, o.trimestre q, o.importe objetivo, coalesce(c.neto, 0) neto, ok.q is not null cerrado, a.extra_pct pct, a.extra_modo modo
      from compras_objetivos_trim o join a on a.clave = o.clave and a.extra_modo <> 'no' and a.extra_pct > 0 and o.proveedor = any (a.extra_provs)
      left join c on c.clave = o.clave and c.proveedor = o.proveedor and c.marca = o.marca and c.trimestre = o.trimestre
      left join ok on ok.proveedor = o.proveedor and ok.q = o.trimestre
     where o.company_id = p_empresa and o.anio = p_anio and o.estado = 'aprobado'
       and (o.marca <> '' or not exists (select 1 from compras_objetivos_trim z where z.company_id = o.company_id and z.clave = o.clave and z.proveedor = o.proveedor and z.anio = o.anio
              and (z.trimestre = o.trimestre or a.extra_modo = 'anual') and z.marca <> '' and z.estado = 'aprobado'))),
  extra as (
    select o.clave, o.q, o.proveedor, o.marca, o.neto, o.pct, o.objetivo, o.cerrado, true todos from obj o where o.modo = 'trimestral'
    union all
    select o.clave, 4, o.proveedor, o.marca, sum(o.neto), max(o.pct), sum(o.objetivo), bool_and(o.cerrado), count(*) = 4 from obj o where o.modo = 'anual' group by o.clave, o.proveedor, o.marca)
  select f.clave, f.q, 'fijo', f.proveedor, f.marca, f.clase, f.base, coalesce(f.mano, f.auto), f.pct, null::numeric, round(coalesce(f.mano, f.auto) * f.pct / 100, 2),
         coalesce(f.mano is not null or (f.auto is not null and f.cerrado), false), case when f.mano is not null then 'mano' when f.auto is not null then 'compras' else 'falta' end
    from fijo f
  union all
  select e.clave, e.q, 'extra', e.proveedor, e.marca, '', 'neto', e.neto, e.pct, e.objetivo, case when e.todos and e.neto >= e.objetivo then round(e.neto * e.pct / 100, 2) else 0 end,
         e.cerrado and e.todos, case when e.todos then 'compras' else 'falta' end
    from extra e
$$;

-- Lo que falta o sobra de los trimestres ya aprobados al volver a calcularlos con los datos y condiciones de hoy. null = no se puede recalcular alguno
create or replace function public.club100_ajuste(p_empresa text, p_clave text, p_anio integer, p_trim integer) returns numeric
language sql stable security definer set search_path to 'public' as $$
  with l as (select * from club100_liquidaciones x where x.company_id = p_empresa and x.clave = p_clave and not x.manual and x.anio * 4 + x.trimestre < p_anio * 4 + p_trim),
  k as (select n.*, y.anio from (select distinct anio from l) y cross join lateral club100_lineas(p_empresa, y.anio) n where n.clave = p_clave)
  select case when bool_or(not coalesce(r.listo, true)) then null else coalesce(round(sum(coalesce(r.total, 0) - l.importe), 2), 0) end
    from l left join lateral (select sum(k.importe) total, bool_and(k.completo) listo from k where k.anio = l.anio and k.trimestre = l.trimestre) r on true
$$;

create or replace function public.club100_panel(p_anio integer) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare co text := app_empresa_actual(); adm boolean := is_admin(); mias text[]; corte bigint;
begin
  if co is null then return null; end if;
  if not adm and not can_space('franquicias') then raise exception 'No tienes acceso a Franquicias' using errcode = '42501'; end if;
  select coalesce(array_agg(x), '{}') into mias from club100_claves() x;
  select c.id into corte from deuda_cortes c where c.company_id = co order by c.fecha_corte desc limit 1;
  return (
    with n as materialized (select * from club100_lineas(co, p_anio) z where adm or z.clave = any (mias)),
    f as materialized (select x.clave, min(x.nombre) nombre, count(*)::int salones from franq_locales(co) x group by 1),
    c as materialized (select x.clave, sum(x.neto) neto from club100_compras(co, p_anio) x where x.marca = '' group by 1),
    d as (select franq_clave(coalesce(s.franquiciado, s.razon_social, s.salon)) clave, sum(s.deuda_neta) deuda from deuda_salon s where adm and s.company_id = co and s.corte_id = corte group by 1)
    select jsonb_build_object('admin', adm, 'anio', p_anio,
      'meses', (select coalesce(jsonb_agg(jsonb_build_object('proveedor', m.proveedor, 'mes', m.mes)), '[]') from compras_meses_completos(co) m where extract(year from m.mes) = p_anio),
      'sociedades', (select coalesce(jsonb_agg(jsonb_build_object('codigo', g.codigo, 'nombre', g.nombre) order by g.codigo), '[]') from grupo_sociedades g where g.company_id = co and g.activa),
      'franquiciados', case when adm then (select coalesce(jsonb_agg(jsonb_build_object('clave', f.clave, 'nombre', f.nombre) order by f.nombre), '[]') from f) else '[]' end,
      'asociados', (select coalesce(jsonb_agg(jsonb_build_object('clave', a.clave, 'nombre', a.nombre, 'salones', coalesce(f.salones, 0), 'sociedad', a.sociedad, 'compensa_canon', a.compensa_canon,
            'extra_pct', a.extra_pct, 'extra_modo', a.extra_modo, 'extra_provs', a.extra_provs, 'activo', a.activo, 'nota', a.nota, 'compra', c.neto, 'deuda', d.deuda,
            'condiciones', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'proveedor', k.proveedor, 'marca', k.marca, 'clase', k.clase, 'pct', k.pct, 'base', k.base, 'desde', k.desde, 'hasta', k.hasta, 'nota', k.nota)
                              order by k.hasta is not null, k.proveedor, k.marca, k.clase, k.desde desc), '[]') from club100_condiciones k where k.company_id = co and k.clave = a.clave),
            'lineas', (select coalesce(jsonb_agg(to_jsonb(n) - 'clave' order by n.trimestre, n.tipo desc, n.proveedor, n.marca, n.clase), '[]') from n where n.clave = a.clave),
            'liquidaciones', (select coalesce(jsonb_agg(jsonb_build_object('trimestre', q.trimestre, 'estado', q.estado, 'lineas', q.lineas, 'ajuste', q.ajuste, 'importe', q.importe, 'manual', q.manual, 'factura', q.factura,
                                'nota', q.nota, 'aprobado_por', q.aprobado_por, 'aprobado_at', q.aprobado_at, 'pagado_at', q.pagado_at) order by q.trimestre), '[]') from club100_liquidaciones q where q.company_id = co and q.clave = a.clave and q.anio = p_anio),
            -- los trimestres se aprueban en orden: el ajuste de lo ya aprobado va al primero que queda por aprobar
            'primero', p.q, 'ajuste', case when p.q is not null and exists (select 1 from club100_liquidaciones z where z.company_id = co and z.clave = a.clave and not z.manual) then club100_ajuste(co, a.clave, p_anio, p.q) else 0 end) order by a.nombre), '[]')
          from club100_asociados a left join f using (clave) left join c using (clave) left join d using (clave)
          left join lateral (select min(n.trimestre) q from n where n.clave = a.clave and not exists (select 1 from club100_liquidaciones z where z.company_id = co and z.clave = a.clave and z.anio = p_anio and z.trimestre = n.trimestre)) p on true
         where a.company_id = co and (adm or a.clave = any (mias))),
      'wella', jsonb_build_object(
        'filas', (select coalesce(jsonb_agg(jsonb_build_object('codigo', w.codigo, 'nombre', w.nombre, 'mes', w.mes, 'contractual', w.contractual, 'promocional', w.promocional, 'unidades', w.unidades) order by w.nombre, w.mes), '[]')
                    from club100_wella w left join club100_wella_codigos z on z.company_id = co and z.codigo = w.codigo where w.company_id = co and extract(year from w.mes) = p_anio and (adm or z.clave = any (mias))),
        'codigos', (select coalesce(jsonb_agg(jsonb_build_object('codigo', z.codigo, 'clave', z.clave, 'desde', z.desde)), '[]') from club100_wella_codigos z where z.company_id = co and (adm or z.clave = any (mias))),
        'descuentos', case when adm then (select coalesce(jsonb_agg(jsonb_build_object('trimestre', z.trimestre, 'importe', z.importe)), '[]') from club100_wella_descuentos z where z.company_id = co and z.anio = p_anio) else '[]' end)));
end $$;

-- ---------- escrituras: solo el administrador, siempre con registro ----------
create or replace function public.club100_empresa_admin(p_accion text, p_detalle jsonb) returns text
language plpgsql security definer set search_path to 'public' as $$
declare co text := app_empresa_actual();
begin
  if co is null or not is_admin() then raise exception 'Solo el administrador gestiona el Club 100' using errcode = '42501'; end if;
  insert into audit_log(company_id, accion, detalle) values (co, 'red.club100.' || p_accion, coalesce(p_detalle, '{}') || jsonb_build_object('por', me_email()));
  return co;
end $$;

create or replace function public.club100_asociado_guardar(p jsonb) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := club100_empresa_admin('asociado', p); v_nombre text;
begin
  select min(f.nombre) into v_nombre from franq_locales(co) f where f.clave = p->>'clave';
  v_nombre := coalesce(v_nombre, (select a.nombre from club100_asociados a where a.company_id = co and a.clave = p->>'clave'));
  if v_nombre is null then raise exception 'Elige un franquiciado de la lista'; end if;
  insert into club100_asociados(company_id, clave, nombre, sociedad, compensa_canon, extra_pct, extra_modo, extra_provs, activo, nota, updated_by)
  values (co, p->>'clave', v_nombre, nullif(p->>'sociedad', ''), coalesce((p->>'compensa_canon')::boolean, false), coalesce((p->>'extra_pct')::numeric, 5), coalesce(p->>'extra_modo', 'trimestral'),
          coalesce((select array_agg(x) from jsonb_array_elements_text(p->'extra_provs') x), '{loreal}'), coalesce((p->>'activo')::boolean, true), nullif(trim(p->>'nota'), ''), me_email())
  on conflict (company_id, clave) do update set nombre = excluded.nombre, sociedad = excluded.sociedad, compensa_canon = excluded.compensa_canon, extra_pct = excluded.extra_pct, extra_modo = excluded.extra_modo,
    extra_provs = excluded.extra_provs, activo = excluded.activo, nota = excluded.nota, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- Una condición nueva para la misma marca y tipo cierra la anterior el día antes de empezar
create or replace function public.club100_condicion_guardar(p jsonb) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := club100_empresa_admin('condicion', p); d date := (p->>'desde')::date; mk text := coalesce(p->>'marca', ''); cl text := coalesce(p->>'clase', '');
begin
  if d is null or p->>'pct' is null then raise exception 'Falta el porcentaje o la fecha de inicio'; end if;
  -- no se paga dos veces la misma compra: todo el proveedor y una marca suya, o una marca entera y su técnico o reventa
  if exists (select 1 from club100_condiciones k where k.company_id = co and k.clave = p->>'clave' and k.proveedor = p->>'proveedor' and (k.hasta is null or k.hasta >= d)
              and (((k.marca = '') <> (mk = '')) or (k.marca = mk and ((k.clase = '') <> (cl = ''))))) then
    raise exception 'Ya hay una condición que incluye esa compra. Ciérrala antes para no pagarla dos veces'; end if;
  if exists (select 1 from club100_condiciones k where k.company_id = co and k.clave = p->>'clave' and k.proveedor = p->>'proveedor' and k.marca = mk and k.clase = cl and k.desde > d) then
    raise exception 'Hay una condición posterior para esa marca. Quítala antes'; end if;
  delete from club100_condiciones k where k.company_id = co and k.clave = p->>'clave' and k.proveedor = p->>'proveedor' and k.marca = mk and k.clase = cl and k.desde = d;
  update club100_condiciones k set hasta = d - 1 where k.company_id = co and k.clave = p->>'clave' and k.proveedor = p->>'proveedor' and k.marca = mk and k.clase = cl and (k.hasta is null or k.hasta >= d);
  insert into club100_condiciones(company_id, clave, proveedor, marca, clase, pct, base, desde, nota, created_by)
  values (co, p->>'clave', p->>'proveedor', mk, cl, (p->>'pct')::numeric, coalesce(p->>'base', 'neto'), d, nullif(trim(p->>'nota'), ''), me_email());
end $$;

-- p_hasta null: borra la condición (alta por error); con fecha, la termina ese día
create or replace function public.club100_condicion_cerrar(p_id bigint, p_hasta date) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := club100_empresa_admin('condicion_cerrar', jsonb_build_object('id', p_id, 'hasta', p_hasta, 'antes', (select to_jsonb(k) from club100_condiciones k where k.id = p_id and k.company_id = app_empresa_actual())));
begin
  if p_hasta is null then delete from club100_condiciones where id = p_id and company_id = co;
  else update club100_condiciones set hasta = p_hasta where id = p_id and company_id = co; end if;
  if not found then raise exception 'No encuentro esa condición'; end if;
end $$;

create or replace function public.club100_base_guardar(p jsonb) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := club100_empresa_admin('compra_a_mano', p); v numeric := (p->>'valor')::numeric;
begin
  if p->>'base' not in ('bruto', 'neto') then raise exception 'Datos no válidos'; end if;
  insert into club100_bases(company_id, clave, proveedor, marca, clase, anio, trimestre, bruto, neto, updated_by)
  values (co, p->>'clave', p->>'proveedor', coalesce(p->>'marca', ''), coalesce(p->>'clase', ''), (p->>'anio')::int, (p->>'trimestre')::int,
          case when p->>'base' = 'bruto' then v end, case when p->>'base' = 'neto' then v end, me_email())
  on conflict (company_id, clave, proveedor, marca, clase, anio, trimestre) do update set
    bruto = case when p->>'base' = 'bruto' then v else club100_bases.bruto end, neto = case when p->>'base' = 'neto' then v else club100_bases.neto end, updated_by = me_email(), updated_at = now();
end $$;

-- Aprobar congela el cálculo. p_importe es lo que se veía en pantalla: si ya no coincide, no se aprueba
create or replace function public.club100_aprobar(p_clave text, p_anio integer, p_trim integer, p_importe numeric) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := club100_empresa_admin('aprobar', jsonb_build_object('clave', p_clave, 'anio', p_anio, 'trimestre', p_trim, 'importe', p_importe)); v_lin jsonb; v_ok boolean; v_calc numeric; v_aj numeric; v_tot numeric;
begin
  perform 1 from club100_asociados a where a.company_id = co and a.clave = p_clave for update;
  if not found then raise exception 'No está en el Club 100'; end if;
  if exists (select 1 from club100_liquidaciones l where l.company_id = co and l.clave = p_clave and l.anio * 4 + l.trimestre > p_anio * 4 + p_trim and not l.manual) then raise exception 'Ya hay un trimestre posterior aprobado'; end if;
  select jsonb_agg(to_jsonb(n) - 'clave' order by n.tipo desc, n.proveedor, n.marca, n.clase), bool_and(n.completo), sum(n.importe) into v_lin, v_ok, v_calc from club100_lineas(co, p_anio) n where n.clave = p_clave and n.trimestre = p_trim;
  if v_lin is null then raise exception 'No hay nada que liquidar en ese trimestre'; end if;
  if not v_ok then raise exception 'Falta algún dato de compras de ese trimestre'; end if;
  if exists (select 1 from club100_lineas(co, p_anio) n where n.clave = p_clave and n.trimestre < p_trim and not exists (select 1 from club100_liquidaciones l where l.company_id = co and l.clave = p_clave and l.anio = p_anio and l.trimestre = n.trimestre))
     or (exists (select 1 from club100_liquidaciones l where l.company_id = co and l.clave = p_clave and l.anio = p_anio - 1 and not l.manual)
         and exists (select 1 from club100_lineas(co, p_anio - 1) n where n.clave = p_clave and not exists (select 1 from club100_liquidaciones l where l.company_id = co and l.clave = p_clave and l.anio = p_anio - 1 and l.trimestre = n.trimestre))) then
    raise exception 'Queda un trimestre anterior por aprobar o por apuntar'; end if;
  v_aj := club100_ajuste(co, p_clave, p_anio, p_trim);
  if v_aj is null then raise exception 'Falta algún dato para recalcular un trimestre anterior'; end if;
  v_tot := greatest(v_calc + v_aj, 0);
  if abs(v_tot - p_importe) > 0.01 then raise exception 'El importe ha cambiado mientras lo mirabas. Vuelve a abrir la pantalla y revísalo'; end if;
  -- si no queda nada que pagar, nace cerrada; lo que sobre se resta en el siguiente
  insert into club100_liquidaciones(company_id, clave, nombre, anio, trimestre, estado, lineas, ajuste, importe, aprobado_por, pagado_at)
  select co, p_clave, a.nombre, p_anio, p_trim, case when v_tot > 0 then 'aprobado' else 'pagado' end, v_lin, v_aj, v_tot, me_email(), case when v_tot > 0 then null else current_date end
    from club100_asociados a where a.company_id = co and a.clave = p_clave;
exception when unique_violation then raise exception 'Ese trimestre ya está aprobado';
end $$;

-- factura → financiero → pagado, o «anular» mientras no haya factura
create or replace function public.club100_avanzar(p_clave text, p_anio integer, p_trim integer, p_estado text, p_factura text default null, p_fecha date default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := club100_empresa_admin('liquidacion', jsonb_build_object('clave', p_clave, 'anio', p_anio, 'trimestre', p_trim, 'estado', p_estado, 'factura', p_factura, 'fecha', p_fecha)); l club100_liquidaciones;
begin
  select * into l from club100_liquidaciones x where x.company_id = co and x.clave = p_clave and x.anio = p_anio and x.trimestre = p_trim for update;
  if not found then raise exception 'Ese trimestre no está aprobado'; end if;
  if p_estado = 'anular' then
    if l.estado <> 'aprobado' and not l.manual and l.importe > 0 then raise exception 'Ya tiene factura: no se puede anular'; end if;
    if not l.manual and exists (select 1 from club100_liquidaciones x where x.company_id = co and x.clave = p_clave and not x.manual and x.anio * 4 + x.trimestre > p_anio * 4 + p_trim) then raise exception 'Ya hay un trimestre posterior aprobado'; end if;
    delete from club100_liquidaciones where id = l.id; return;
  end if;
  if (l.estado, p_estado) not in (('aprobado', 'factura'), ('factura', 'financiero'), ('financiero', 'pagado')) then raise exception 'Ese paso no toca ahora'; end if;
  if p_estado = 'factura' and nullif(trim(p_factura), '') is null then raise exception 'Escribe el número de la factura'; end if;
  update club100_liquidaciones set estado = p_estado, factura = coalesce(nullif(trim(p_factura), ''), factura), pagado_at = case when p_estado = 'pagado' then coalesce(p_fecha, current_date) end, updated_at = now() where id = l.id;
end $$;

-- Liquidación hecha antes de usar Synqalia: solo para que conste
create or replace function public.club100_apuntar(p jsonb) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := club100_empresa_admin('apuntar', p);
begin
  insert into club100_liquidaciones(company_id, clave, nombre, anio, trimestre, estado, importe, manual, factura, nota, aprobado_por, pagado_at)
  select co, a.clave, a.nombre, (p->>'anio')::int, (p->>'trimestre')::int, coalesce(p->>'estado', 'pagado'), round((p->>'importe')::numeric, 2), true, nullif(trim(p->>'factura'), ''), nullif(trim(p->>'nota'), ''), me_email(),
         case when coalesce(p->>'estado', 'pagado') = 'pagado' then (p->>'fecha')::date end
    from club100_asociados a where a.company_id = co and a.clave = p->>'clave';
  if not found then raise exception 'No está en el Club 100'; end if;
exception when unique_violation then raise exception 'Ese trimestre ya tiene liquidación';
end $$;

-- Fichero mensual «Free Qty» de Wella: sustituye los meses que trae
create or replace function public.club100_wella_cargar(p_filas jsonb, p_archivo text) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare co text; n integer;
begin
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then raise exception 'El fichero no trae datos'; end if;
  co := club100_empresa_admin('wella_cargar', jsonb_build_object('archivo', p_archivo, 'filas', jsonb_array_length(p_filas),
    'antes', (select jsonb_agg(jsonb_build_object('mes', z.mes, 'contractual', z.c)) from (select w.mes, sum(w.contractual) c from club100_wella w where w.company_id = app_empresa_actual() group by 1) z)));
  delete from club100_wella w where w.company_id = co and w.mes in (select distinct (x->>'mes')::date from jsonb_array_elements(p_filas) x);
  insert into club100_wella(company_id, codigo, nombre, mes, contractual, promocional, unidades, updated_by)
  select co, x->>'codigo', x->>'nombre', (x->>'mes')::date, coalesce((x->>'contractual')::numeric, 0), coalesce((x->>'promocional')::numeric, 0), coalesce((x->>'unidades')::numeric, 0), me_email() from jsonb_array_elements(p_filas) x;
  get diagnostics n = row_count;
  -- primer enlace automático: solo si el código ya está casado con un salón
  insert into club100_wella_codigos(company_id, codigo, clave, updated_by)
  select distinct on (x->>'codigo') co, x->>'codigo', f.clave, 'auto' from jsonb_array_elements(p_filas) x
    left join local_codigos k on k.company_id = co and k.sistema = 'wella' and k.codigo = x->>'codigo' left join franq_locales(co) f on f.local_id = k.local_id
   order by x->>'codigo', f.clave nulls last
  on conflict (company_id, codigo) do nothing;
  return n;
end $$;

create or replace function public.club100_wella_codigo(p_codigo text, p_clave text, p_desde date) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := club100_empresa_admin('wella_codigo', jsonb_build_object('codigo', p_codigo, 'clave', p_clave, 'desde', p_desde));
begin
  insert into club100_wella_codigos(company_id, codigo, clave, desde, updated_by) values (co, p_codigo, nullif(p_clave, ''), p_desde, me_email())
  on conflict (company_id, codigo) do update set clave = excluded.clave, desde = excluded.desde, updated_by = excluded.updated_by, updated_at = now();
end $$;

create or replace function public.club100_wella_descuento(p_anio integer, p_trim integer, p_importe numeric) returns void
language plpgsql security definer set search_path to 'public' as $$
declare co text := club100_empresa_admin('wella_descuento', jsonb_build_object('anio', p_anio, 'trimestre', p_trim, 'importe', p_importe));
begin
  if p_importe is null then delete from club100_wella_descuentos d where d.company_id = co and d.anio = p_anio and d.trimestre = p_trim; return; end if;
  insert into club100_wella_descuentos(company_id, anio, trimestre, importe, updated_by) values (co, p_anio, p_trim, p_importe, me_email())
  on conflict (company_id, anio, trimestre) do update set importe = excluded.importe, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- Para la pestaña Deuda de la ficha: lo que se le debe al franquiciado de ese salón. Nunca se resta de su deuda
create or replace function public.club100_de_local(p_local bigint) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('nombre', a.nombre, 'compensa_canon', a.compensa_canon,
      'pendiente', (select coalesce(sum(l.importe), 0) from club100_liquidaciones l where l.company_id = a.company_id and l.clave = a.clave and l.estado <> 'pagado'),
      'liquidaciones', (select coalesce(jsonb_agg(jsonb_build_object('anio', l.anio, 'trimestre', l.trimestre, 'estado', l.estado, 'importe', l.importe, 'factura', l.factura, 'pagado_at', l.pagado_at) order by l.anio desc, l.trimestre desc), '[]')
                          from (select * from club100_liquidaciones z where z.company_id = a.company_id and z.clave = a.clave order by z.anio desc, z.trimestre desc limit 8) l))
    from franq_locales((select app_empresa_actual())) f join club100_asociados a on a.company_id = (select app_empresa_actual()) and a.clave = f.clave
   where f.local_id = p_local and f.clave in (select club100_claves()) and (a.activo or exists (select 1 from club100_liquidaciones l where l.company_id = a.company_id and l.clave = a.clave))
$$;

revoke all on function public.compras_trim_datos(text, text, date, text), public.club100_compras(text, integer), public.club100_lineas(text, integer), public.club100_ajuste(text, text, integer, integer),
  public.club100_empresa_admin(text, jsonb), public.club100_claves() from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['compras_trimestre(text, integer, integer, text)', 'compras_objetivos_guardar(text, integer, integer, jsonb, text)', 'club100_panel(integer)', 'club100_asociado_guardar(jsonb)',
    'club100_condicion_guardar(jsonb)', 'club100_condicion_cerrar(bigint, date)', 'club100_base_guardar(jsonb)', 'club100_aprobar(text, integer, integer, numeric)',
    'club100_avanzar(text, integer, integer, text, text, date)', 'club100_apuntar(jsonb)', 'club100_wella_cargar(jsonb, text)', 'club100_wella_codigo(text, text, date)',
    'club100_wella_descuento(integer, integer, numeric)', 'club100_de_local(bigint)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
