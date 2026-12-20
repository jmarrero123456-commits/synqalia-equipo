-- Tabla maestra de sistemas de comisión: cada sistema con su ficha (parámetros en JSON que aplica comisiones.js),
-- se puede editar o duplicar (p. ej. un acuerdo personal) y se enlaza con la ficha del trabajador (trabajadores.sistema_id).
create table if not exists public.comision_sistemas (
  id bigserial primary key,
  company_id text not null,
  codigo text not null,
  nombre text not null,
  ambito text,
  descripcion text,
  estado text not null default 'pendiente' check (estado in ('verificado','parcial','pendiente')),
  params jsonb not null default '{}'::jsonb,
  activo boolean not null default true,
  basado_en bigint references public.comision_sistemas(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  unique (company_id, codigo)
);
alter table public.comision_sistemas enable row level security;
drop policy if exists comsis_admin on public.comision_sistemas;
create policy comsis_admin on public.comision_sistemas for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.is_admin()));
grant select on public.comision_sistemas to authenticated;

alter table public.trabajadores add column if not exists sistema_id bigint references public.comision_sistemas(id) on delete set null;
create index if not exists trabajadores_sistema_idx on public.trabajadores(company_id, sistema_id);

-- Guardar (crear, editar o duplicar) un sistema. p = {id?, nombre, ambito, descripcion, estado, params, activo, basado_en?}
create or replace function public.comision_sistema_guardar(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_id bigint := nullif(p->>'id','')::bigint; v_cod text;
begin
  if not is_admin() then raise exception 'Solo un administrador puede editar sistemas de comisión'; end if;
  if coalesce(trim(p->>'nombre'),'') = '' then raise exception 'El sistema necesita un nombre'; end if;
  if v_id is null then
    select 'S' || lpad((coalesce(max(nullif(regexp_replace(codigo,'\D','','g'),'')::int),0) + 1)::text, 2, '0') into v_cod
      from comision_sistemas where company_id = v_co;
    insert into comision_sistemas(company_id, codigo, nombre, ambito, descripcion, estado, params, activo, basado_en, updated_by)
    values (v_co, v_cod, p->>'nombre', p->>'ambito', p->>'descripcion', coalesce(p->>'estado','pendiente'), coalesce(p->'params','{}'::jsonb),
            coalesce((p->>'activo')::boolean, true), nullif(p->>'basado_en','')::bigint, me_email())
    returning id into v_id;
  else
    update comision_sistemas set nombre = p->>'nombre', ambito = p->>'ambito', descripcion = p->>'descripcion',
      estado = coalesce(p->>'estado', estado), params = coalesce(p->'params', params), activo = coalesce((p->>'activo')::boolean, activo),
      updated_at = now(), updated_by = me_email()
     where id = v_id and company_id = v_co;
    if not found then raise exception 'Sistema no encontrado'; end if;
  end if;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'comision_sistema_guardar', jsonb_build_object('por', me_email(), 'id', v_id, 'datos', p));
  return v_id;
end $$;
revoke all on function public.comision_sistema_guardar(jsonb) from public;
grant execute on function public.comision_sistema_guardar(jsonb) to authenticated;

-- Asignar (o quitar, con null) el sistema de un trabajador.
create or replace function public.trabajador_sistema_asignar(p_trabajador bigint, p_sistema bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_old bigint;
begin
  if not is_admin() then raise exception 'Solo un administrador puede asignar sistemas de comisión'; end if;
  if p_sistema is not null and not exists (select 1 from comision_sistemas where id = p_sistema and company_id = v_co) then raise exception 'Sistema no encontrado'; end if;
  select sistema_id into v_old from trabajadores where id = p_trabajador and company_id = v_co;
  if not found then raise exception 'Trabajador no encontrado'; end if;
  update trabajadores set sistema_id = p_sistema, updated_at = now() where id = p_trabajador and company_id = v_co;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'trabajador_sistema_asignar', jsonb_build_object('por', me_email(), 'trabajador', p_trabajador, 'antes', v_old, 'ahora', p_sistema));
end $$;
revoke all on function public.trabajador_sistema_asignar(bigint, bigint) from public;
grant execute on function public.trabajador_sistema_asignar(bigint, bigint) to authenticated;

-- La carga de comprobación asigna el sistema: p.sis = {dni: código del sistema}; si no viene, S01 (tabla NLK).
create or replace function public.trabajador_comisiones_cargar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int; nc int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar comisiones'; end if;
  insert into trabajador_comision_mes(company_id, trabajador_id, mes, servicios, productos, variante, calculado, pagado, fuente)
  select v_co, t.id, (r->>'m')::date, (r->>'s')::numeric, (r->>'p')::numeric, r->>'v', (r->>'c')::numeric, nullif(r->>'g', '')::numeric, coalesce(p->>'fuente', 'dunasoft_comision_empleado')
    from jsonb_array_elements(p->'rows') r join trabajadores t on t.company_id = v_co and t.dni = r->>'d'
  on conflict (company_id, trabajador_id, mes) do update set servicios = excluded.servicios, productos = excluded.productos, variante = excluded.variante,
     calculado = excluded.calculado, pagado = excluded.pagado, fuente = excluded.fuente, updated_at = now();
  get diagnostics n = row_count;
  update trabajadores t set codigos_tpv = c.value, updated_at = now()
    from jsonb_each(p->'cod') c where t.company_id = v_co and t.dni = c.key;
  get diagnostics nc = row_count;
  -- Sistema: el que diga la carga; si no, S01 solo a quien aún no tiene ninguno.
  update trabajadores t set sistema_id = s.id, updated_at = now()
    from jsonb_each_text(coalesce(p->'sis', '{}'::jsonb)) x join comision_sistemas s on s.company_id = v_co and s.codigo = x.value
   where t.company_id = v_co and t.dni = x.key;
  update trabajadores t set sistema_id = (select id from comision_sistemas where company_id = v_co and codigo = 'S01'), updated_at = now()
   where t.company_id = v_co and t.sistema_id is null and t.dni in (select jsonb_object_keys(p->'cod'));
  insert into audit_log(company_id, accion, detalle) values (v_co, 'comisiones_cargar', jsonb_build_object('por', me_email(), 'filas', n, 'trabajadores', nc));
  return jsonb_build_object('filas', n, 'trabajadores', nc);
end $$;
revoke all on function public.trabajador_comisiones_cargar(jsonb) from public;
grant execute on function public.trabajador_comisiones_cargar(jsonb) to authenticated;


-- Incentivos y acuerdos de cada trabajador, además de su sistema (p. ej. +100 € por responsable de salón).
-- Fechas en meses de venta: desde (obligatorio) y hasta (opcional; si vence, deja de calcularse desde el mes siguiente).
create table if not exists public.trabajador_incentivos (
  id bigserial primary key,
  company_id text not null,
  trabajador_id bigint not null references public.trabajadores(id) on delete cascade,
  concepto text not null,
  importe numeric(10,2) not null,
  desde date not null,
  hasta date,
  motivo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  check (hasta is null or hasta >= desde)
);
create index if not exists trabajador_incentivos_idx on public.trabajador_incentivos(company_id, trabajador_id);
alter table public.trabajador_incentivos enable row level security;
drop policy if exists trabinc_admin on public.trabajador_incentivos;
create policy trabinc_admin on public.trabajador_incentivos for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.is_admin()));
grant select on public.trabajador_incentivos to authenticated;

-- Guardar o borrar un incentivo. p = {id?, trabajador_id, concepto, importe, desde, hasta?, motivo?, borrar?}
create or replace function public.trabajador_incentivo_guardar(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_id bigint := nullif(p->>'id','')::bigint;
begin
  if not is_admin() then raise exception 'Solo un administrador puede poner incentivos'; end if;
  if coalesce((p->>'borrar')::boolean, false) then
    delete from trabajador_incentivos where id = v_id and company_id = v_co;
  elsif v_id is null then
    if not exists (select 1 from trabajadores where id = (p->>'trabajador_id')::bigint and company_id = v_co) then raise exception 'Trabajador no encontrado'; end if;
    insert into trabajador_incentivos(company_id, trabajador_id, concepto, importe, desde, hasta, motivo, updated_by)
    values (v_co, (p->>'trabajador_id')::bigint, p->>'concepto', (p->>'importe')::numeric, (p->>'desde')::date, nullif(p->>'hasta','')::date, p->>'motivo', me_email())
    returning id into v_id;
  else
    update trabajador_incentivos set concepto = p->>'concepto', importe = (p->>'importe')::numeric, desde = (p->>'desde')::date,
      hasta = nullif(p->>'hasta','')::date, motivo = p->>'motivo', updated_at = now(), updated_by = me_email()
     where id = v_id and company_id = v_co;
  end if;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'trabajador_incentivo_guardar', jsonb_build_object('por', me_email(), 'id', v_id, 'datos', p));
  return v_id;
end $$;
revoke all on function public.trabajador_incentivo_guardar(jsonb) from public;
grant execute on function public.trabajador_incentivo_guardar(jsonb) to authenticated;

-- Sistemas de partida (presentación de Elena, hojas de Canarias y comprobación con nóminas de 2026).
insert into public.comision_sistemas(company_id, codigo, nombre, ambito, estado, descripcion, params) values
('provalliance','S01','Tabla NLK de Canarias','Canarias · Nuevo Look, LL y JLD de Dunasoft','verificado','Tabla exponencial sobre servicios sin IGIC (% sobre todo + bono desde 8.800 €). Primer tramo 4.345 € hasta nov-26, 4.515 € en dic-26 y 4.565 € desde ene-27. Producto al 8 % si llega al primer tramo y al 5 % si no. Con 1 o 2 semanas de vacaciones se usa la hoja Nivel 1/Nivel 2. El fijo de responsable (100/50 €) va aparte.','{"modo": "todo", "tramos": [{"desde": 4345, "pct": 3, "bono": 0}, {"desde": 4565, "pct": 3.3, "bono": 0}, {"desde": 4785, "pct": 3.5, "bono": 0}, {"desde": 5005, "pct": 4.8, "bono": 0}, {"desde": 5225, "pct": 5.1, "bono": 0}, {"desde": 5500, "pct": 6, "bono": 0}, {"desde": 5720, "pct": 6.4, "bono": 0}, {"desde": 5940, "pct": 6.6, "bono": 0}, {"desde": 6160, "pct": 7.1, "bono": 0}, {"desde": 6380, "pct": 7.3, "bono": 0}, {"desde": 6600, "pct": 7.5, "bono": 0}, {"desde": 6820, "pct": 7.7, "bono": 0}, {"desde": 7040, "pct": 7.9, "bono": 0}, {"desde": 7260, "pct": 8.4, "bono": 0}, {"desde": 7480, "pct": 8.6, "bono": 0}, {"desde": 7700, "pct": 8.8, "bono": 0}, {"desde": 7920, "pct": 9, "bono": 0}, {"desde": 8140, "pct": 9.2, "bono": 0}, {"desde": 8360, "pct": 9.8, "bono": 0}, {"desde": 8580, "pct": 9.9, "bono": 0}, {"desde": 8800, "pct": 10, "bono": 10}, {"desde": 9020, "pct": 10, "bono": 20}, {"desde": 9240, "pct": 10, "bono": 30}, {"desde": 9460, "pct": 10, "bono": 90}, {"desde": 9680, "pct": 10, "bono": 100}, {"desde": 9900, "pct": 10, "bono": 120}, {"desde": 10120, "pct": 10, "bono": 130}, {"desde": 10340, "pct": 10, "bono": 140}, {"desde": 10560, "pct": 10, "bono": 150}, {"desde": 10780, "pct": 10, "bono": 160}, {"desde": 10980, "pct": 10, "bono": 200}], "ajustes": [{"desde_mes": "2026-12", "suma": 170}, {"desde_mes": "2027-01", "suma": 220}], "producto": {"pct": 8, "pct_bajo": 5, "minimo": "umbral"}}'::jsonb),
('provalliance','S02','LL Mesa y López · tabla A','LL Mesa y López (Mapi)','verificado','Servicios sin IGIC × 0,88 × 0,96 × % de la tabla A − salario base 1.350 €. Pactado 1.625 € (lo que falte, plus temporal). Producto al 10 %.','{"factor": 0.8448, "tramos": [{"desde": 0, "pct": 22, "bono": 0}, {"desde": 5400.737, "pct": 25, "bono": 0}, {"desde": 6184.322, "pct": 30.4, "bono": 0}, {"desde": 20020.122, "pct": 34, "bono": 0}, {"desde": 24008.194, "pct": 38.1, "bono": 0}], "resta": 1350, "producto": {"pct": 10}}'::jsonb),
('provalliance','S03','LL Mesa y López · tabla B','LL Mesa y López (Fátima)','verificado','Servicios sin IGIC × 0,88 × 0,96 × % de la tabla B − salario base 1.250 €. Producto al 10 %.','{"factor": 0.8448, "tramos": [{"desde": 0, "pct": 22, "bono": 0}, {"desde": 5400.737, "pct": 25, "bono": 0}, {"desde": 6184.322, "pct": 27, "bono": 0}, {"desde": 20020.122, "pct": 29, "bono": 0}, {"desde": 24008.194, "pct": 32, "bono": 0}], "resta": 1250, "producto": {"pct": 10}}'::jsonb),
('provalliance','S04','LL Mesa y López · esteticistas','LL Mesa y López (Ahinoa)','verificado','Servicios sin IGIC × 0,88 × 0,96 × % de la tabla de esteticistas + plus de presencia 220 € − salario base 1.080 €. Producto al 10 %.','{"factor": 0.8448, "tramos": [{"desde": 0, "pct": 25, "bono": 0}, {"desde": 2533.939, "pct": 26, "bono": 0}, {"desde": 3097.007, "pct": 27, "bono": 0}, {"desde": 3660.108, "pct": 28, "bono": 0}, {"desde": 4631.199, "pct": 29, "bono": 0}, {"desde": 6193.991, "pct": 31, "bono": 0}, {"desde": 7883.294, "pct": 33, "bono": 0}], "suma": 220, "resta": 1080, "producto": {"pct": 10}}'::jsonb),
('provalliance','S05','LL Mesa y López · 10 %','LL Mesa y López (Zaida)','parcial','10 % de servicios sin IGIC × 0,88 × 0,96. Producto al 10 %.','{"factor": 0.8448, "tramos": [{"desde": 0, "pct": 10, "bono": 0}], "producto": {"pct": 10}}'::jsonb),
('provalliance','S06','LL ECI Tenerife (3 de Mayo)','LL ECI Tenerife','verificado','% sobre todo el servicio sin IGIC: hasta 2.500 € 0 %, hasta 3.000 € 5 %, hasta 4.000 € 7 %, desde 4.000 € 10 %. Producto al 13 %. Cuadra 18 de 18 (ene–jun 2026).','{"tramos": [{"desde": 2500.01, "pct": 5, "bono": 0}, {"desde": 3000.01, "pct": 7, "bono": 0}, {"desde": 4000.01, "pct": 10, "bono": 0}], "producto": {"pct": 13}}'::jsonb),
('provalliance','S07','Llongueras 10 % desde 0','Llongueras península','parcial','10 % de servicios sin IVA desde el primer euro. Producto al 13 %.','{"tramos": [{"desde": 0, "pct": 10, "bono": 0}], "producto": {"pct": 13}}'::jsonb),
('provalliance','S08','Llongueras 10 % (descuento 4 %)','Llongueras península','parcial','10 % de servicios sin IVA × 0,96. Producto al 13 %.','{"factor": 0.96, "tramos": [{"desde": 0, "pct": 10, "bono": 0}], "producto": {"pct": 13}}'::jsonb),
('provalliance','S09','Llongueras 10 % (descuento 10 %)','Llongueras península','parcial','10 % de servicios sin IVA × 0,90. Producto al 13 %.','{"factor": 0.9, "tramos": [{"desde": 0, "pct": 10, "bono": 0}], "producto": {"pct": 13}}'::jsonb),
('provalliance','S10','Llongueras veteranos (tabla)','Llongueras península','pendiente','Tabla 22–38 % sobre servicios sin IVA menos el fijo de cada persona (presentación de Elena). Ventas al 13 o 10 %. Falta el fijo de cada persona.','{"tramos": [{"desde": 0, "pct": 22, "bono": 0}, {"desde": 5058.44, "pct": 25, "bono": 0}, {"desde": 5820.78, "pct": 30.4, "bono": 0}, {"desde": 18843.74, "pct": 34, "bono": 0}, {"desde": 22597.38, "pct": 38, "bono": 0}], "resta": 0, "producto": {"pct": 13}}'::jsonb),
('provalliance','S11','Oh My Cut! Levante','OMC Levante','parcial','% del tramo sobre servicios sin IVA; el tramo se mira con IVA (jornada completa). Falta ajustar el umbral por días trabajados.','{"factor_tramos": 1.21, "tramos": [{"desde": 4841.21, "pct": 4.5, "bono": 0}, {"desde": 5083.21, "pct": 4.6, "bono": 0}, {"desde": 5325.21, "pct": 4.7, "bono": 0}, {"desde": 5567.21, "pct": 5, "bono": 0}, {"desde": 5809.21, "pct": 5.3, "bono": 0}, {"desde": 6051.21, "pct": 6, "bono": 0}, {"desde": 6293.21, "pct": 6.4, "bono": 0}, {"desde": 6535.21, "pct": 6.6, "bono": 0}, {"desde": 6777.21, "pct": 7.1, "bono": 0}, {"desde": 7019.21, "pct": 7.3, "bono": 0}, {"desde": 7261.21, "pct": 7.5, "bono": 0}, {"desde": 7503.21, "pct": 7.7, "bono": 0}, {"desde": 7745.21, "pct": 7.9, "bono": 0}, {"desde": 7987.21, "pct": 8.4, "bono": 0}, {"desde": 8229.21, "pct": 8.6, "bono": 0}, {"desde": 8471.21, "pct": 8.8, "bono": 0}, {"desde": 8713.21, "pct": 9, "bono": 0}, {"desde": 8955.21, "pct": 9.2, "bono": 0}, {"desde": 9197.21, "pct": 9.8, "bono": 0}, {"desde": 9439.21, "pct": 9.9, "bono": 0}, {"desde": 9681.21, "pct": 10, "bono": 0}], "producto": {"pct": 10}}'::jsonb),
('provalliance','S12','Oh My Cut! Centro y Norte','OMC Madrid y País Vasco','pendiente','Desde 5.300 € con IVA (jornada completa) 4,5 %; 5.852 € 5,5 %; 6.349 € 6,5 %; 6.846 € 7,5 %. Umbral según días trabajados.','{"factor_tramos": 1.21, "tramos": [{"desde": 5300, "pct": 4.5, "bono": 0}, {"desde": 5852, "pct": 5.5, "bono": 0}, {"desde": 6349, "pct": 6.5, "bono": 0}, {"desde": 6846, "pct": 7.5, "bono": 0}], "producto": {"pct": 10}}'::jsonb),
('provalliance','S13','Total 2 + 10 % sobre la base del salón','Claudio Coello, Gavia, Garbera, Urbil, Itaroa…','pendiente','Propuesta de la presentación: 10 % de lo que pasa de la base del salón + Total 2 (100–400 € desde 5.000 € con IVA). Lo pagado en 2026 no sigue esta fórmula: faltan las tablas vigentes. Duplicar por salón con su base.','{"modo": "exceso", "factor_tramos": 1.21, "tramos": [{"desde": 4000, "pct": 10, "bono": 0}], "total2": [{"desde": 5000, "importe": 100}, {"desde": 6000, "importe": 200}, {"desde": 7000, "importe": 300}, {"desde": 8000, "importe": 400}], "producto": {"pct": 10}}'::jsonb),
('provalliance','S14','JLD Zaragoza','JLD Gran Casa y Puerto Venecia','pendiente','Servicios >5.000 € 100 €, >5.500 € 150 €, >6.000 € 200 €; Total 2 >7.000 € 100 €… Ventas desde 400 € al 10 %. Falta confirmar.','{"factor_tramos": 1.21, "tramos": [{"desde": 5000, "pct": 0, "bono": 100}, {"desde": 5500, "pct": 0, "bono": 150}, {"desde": 6000, "pct": 0, "bono": 200}], "producto": {"pct": 10}}'::jsonb),
('provalliance','S15','Rasel','Rasel','pendiente','3 % o 5 % según umbral por jornada (40 h: 4.000/4.500 €). Ventas al 10 %.','{"tramos": [{"desde": 4000, "pct": 3, "bono": 0}, {"desde": 4500, "pct": 5, "bono": 0}], "producto": {"pct": 10}}'::jsonb),
('provalliance','S16','JLD Artea','JLD CC Artea','pendiente','Con IVA: 6.300 € 4 %, 7.300 € 5 %, 8.300 € 6 %, 9.300 € 7 %. Ventas al 10 %. Lo pagado no sigue esta tabla.','{"factor_tramos": 1.21, "tramos": [{"desde": 6300, "pct": 4, "bono": 0}, {"desde": 7300, "pct": 5, "bono": 0}, {"desde": 8300, "pct": 6, "bono": 0}, {"desde": 9300, "pct": 7, "bono": 0}], "producto": {"pct": 10}}'::jsonb),
('provalliance','S17','JLD Maquinista','JLD CC Maquinista','pendiente','Desde 4.000 €: 100 € + 10 % del exceso; 13 % desde 5.501 €. Festivos 120 €. Ventas al 10 %.','{"modo": "exceso", "tramos": [{"desde": 4000, "pct": 10, "bono": 100}], "producto": {"pct": 10}}'::jsonb),
('provalliance','S18','LL CC La Villa','LL CC La Villa (Tenerife)','pendiente','Presentación: desde 3.100 € 6 % y 7 % sobre lo que pasa. Lo pagado en junio va entre 7 y 10 %: falta la tabla vigente.','{"tramos": [{"desde": 3100, "pct": 7, "bono": 0}], "producto": {"pct": 10}}'::jsonb),
('provalliance','S19','Loida','Loida','pendiente','Umbral fijo anual por persona. Ventas al 10 %. Duplicar por persona con su umbral.','{"modo": "exceso", "tramos": [{"desde": 4000, "pct": 10, "bono": 0}], "producto": {"pct": 10}}'::jsonb),
('provalliance','S20','Élite Lanzarote','Élite Lanzarote','pendiente','Sin sistema todavía.','{}'::jsonb),
('provalliance','S21','Mondame (Tenerife)','OMC/Mondame Tenerife','pendiente','Sin sistema todavía.','{}'::jsonb),
('provalliance','S22','Sin comisión','','verificado','No cobra comisión (por ejemplo, Isabel Bedia en 2026).','{}'::jsonb)
on conflict (company_id, codigo) do nothing;
