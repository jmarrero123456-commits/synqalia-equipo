-- Deuda de franquiciados: situación, grupos de deuda y planes de pago aparte (23/12/2026, pedido por Jaime).
--  * Grupos: cada deuda pertenece a un grupo, y cada grupo dice si cuenta o no para el equipo de franquicia.
--    Una regla mueve deuda a un grupo por marca, franquiciado, salón o factura (gana la más concreta) y desde
--    una fecha, para que los cortes anteriores no cambien.
--  * Planes de pago: la deuda metida en un plan sale de la deuda vencida. En X3 son los documentos de clase
--    «Plan de pagos»; un plan firmado en Synqalia después del corte se descuenta hasta que llegue el siguiente reporte.
--  * Deuda nacida en el año: criterio de Financiero (hoja «Deuda generada AAAA»), por fecha de factura.
-- PostgreSQL estándar. Volver a ejecutarla no cambia nada.

-- 1) Columnas nuevas por salón
alter table public.deuda_salon add column if not exists forma_cobro text;
alter table public.deuda_salon add column if not exists anio_generada int;            -- año de la hoja «Deuda generada»; null = el reporte no la traía
alter table public.deuda_salon add column if not exists plan_no_vencido numeric not null default 0; -- cuotas de plan que aún no han vencido (incluidas en no_vencido)
alter table public.deuda_salon add column if not exists plan_firmado numeric not null default 0; -- pasado a plan en Synqalia tras el corte
alter table public.deuda_salon add column if not exists deuda_neta numeric
  generated always as (coalesce(deuda_vencida, 0) - coalesce(plan_vencido, 0) - plan_firmado) stored;
alter table public.deuda_salon add column if not exists mas_180_neta numeric
  generated always as (case when plan_firmado > 0 then greatest(coalesce(mas_180, 0) - plan_firmado, 0) else coalesce(mas_180, 0) end) stored;
comment on column public.deuda_salon.deuda_neta is 'Deuda vencida sin lo que está en plan de pagos. Es la que enseñan las pantallas';
comment on column public.deuda_salon.mas_180 is 'Vencida de más de 180 días, sin documentos de plan de pagos';

-- «Más de 180 días» ya no incluye documentos de plan, y las cuotas por vencer se separan de lo no vencido
update public.deuda_salon d set mas_180 = x.m, plan_no_vencido = x.p
  from (select s.id, round(coalesce(sum((f->>'vencida')::numeric) filter (where (f->>'dias')::numeric > 180 and coalesce(f->>'clase', '') !~* 'plan'), 0), 2) m,
               round(coalesce(sum((f->>'no_vencido')::numeric) filter (where f->>'clase' ~* 'plan'), 0), 2) p
          from public.deuda_salon s cross join lateral jsonb_array_elements(s.facturas) f
         group by s.id) x
 where x.id = d.id and (d.mas_180, d.plan_no_vencido) is distinct from (x.m, x.p);

-- 2) Grupos y reglas
create table if not exists public.deuda_grupos (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  nombre      text not null check (btrim(nombre) <> ''),
  descripcion text,
  cuenta      boolean not null default false,      -- ¿cuenta al valorar al equipo de franquicia?
  por_defecto boolean not null default false,      -- la deuda sin regla va aquí
  orden       int not null default 100,
  activo      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists deuda_grupos_nombre_uq on public.deuda_grupos (company_id, lower(nombre)) where activo;
create unique index if not exists deuda_grupos_defecto_uq on public.deuda_grupos (company_id) where por_defecto;

create table if not exists public.deuda_grupo_reglas (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  grupo_id    bigint not null references public.deuda_grupos(id),
  ambito      text not null check (ambito in ('marca', 'franquiciado', 'salon', 'factura')),
  clave       text not null,       -- marca en mayúsculas · franq_clave() · código de salón · código|documento
  etiqueta    text not null,       -- lo que se lee en pantalla
  motivo      text,
  desde       date not null,
  hasta       date,                -- la regla vale para cortes con desde <= corte < hasta
  creado_por  text,
  created_at  timestamptz not null default now(),
  check (hasta is null or hasta > desde)
);
create unique index if not exists deuda_grupo_reglas_viva_uq on public.deuda_grupo_reglas (company_id, ambito, clave) where hasta is null;
create index if not exists deuda_grupo_reglas_busca_idx on public.deuda_grupo_reglas (company_id, clave);
create index if not exists deuda_grupo_reglas_grupo_idx on public.deuda_grupo_reglas (grupo_id);

alter table public.deuda_grupos enable row level security;
alter table public.deuda_grupo_reglas enable row level security;
revoke all on public.deuda_grupos, public.deuda_grupo_reglas from public, anon, authenticated;
grant select on public.deuda_grupos, public.deuda_grupo_reglas to authenticated;
drop policy if exists deuda_grupos_ver on public.deuda_grupos;
create policy deuda_grupos_ver on public.deuda_grupos for select to authenticated
  using (company_id = (select app_empresa_actual()) and ((select is_admin()) or (select can_space('franquicias'))
         or exists (select 1 from deuda_acceso a where a.company_id = deuda_grupos.company_id and lower(a.email) = (select me_email()))));
-- Las reglas llevan nombres y motivos de toda la red: solo administración. El resto ve en qué grupo está su deuda.
drop policy if exists deuda_grupo_reglas_ver on public.deuda_grupo_reglas;
create policy deuda_grupo_reglas_ver on public.deuda_grupo_reglas for select to authenticated
  using (company_id = (select app_empresa_actual()) and (select is_admin()));

-- Grupos con los que empieza una empresa
create or replace function public.deuda_grupos_iniciar(p_co text) returns void
language sql security definer set search_path = public as $$
  insert into deuda_grupos (company_id, nombre, descripcion, cuenta, por_defecto, orden)
  select p_co, v.* from (values
    ('Franquicias (equipo)', 'La deuda normal, la que gestiona el equipo de franquicia', true, true, 10),
    ('Pagan ellos', 'No se les gira: tienen que pagar ellos', false, false, 20),
    ('Legal', 'Depende de un asunto legal', false, false, 30),
    ('Financiero', 'Depende de un tema de Financiero', false, false, 40)) v
   where p_co is not null and not exists (select 1 from deuda_grupos g where g.company_id = p_co) $$;
revoke all on function public.deuda_grupos_iniciar(text) from public, anon, authenticated;
select public.deuda_grupos_iniciar(c.company_id) from (select distinct company_id from public.deuda_cortes) c;

-- 3) Cambios de grupos y reglas: solo administración, con registro
create or replace function public.deuda_grupo_guardar(p_id bigint, p_nombre text, p_descripcion text, p_cuenta boolean, p_activo boolean default true) returns bigint
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); v_id bigint; antes jsonb;
begin
  if co is null or not is_admin() then raise exception 'Solo un administrador puede cambiar los grupos de deuda' using errcode = '42501'; end if;
  if btrim(coalesce(p_nombre, '')) = '' then raise exception 'Escribe el nombre del grupo'; end if;
  if exists (select 1 from deuda_grupos g where g.company_id = co and g.activo and lower(g.nombre) = lower(btrim(p_nombre)) and g.id is distinct from p_id) then
    raise exception 'Ya hay un grupo con ese nombre'; end if;
  if p_id is null then
    insert into deuda_grupos (company_id, nombre, descripcion, cuenta) values (co, btrim(p_nombre), nullif(btrim(p_descripcion), ''), coalesce(p_cuenta, false)) returning id into v_id;
  else
    select to_jsonb(g) into antes from deuda_grupos g where g.id = p_id and g.company_id = co for update;
    if antes is null then raise exception 'Ese grupo no existe'; end if;
    if not coalesce(p_activo, true) then
      if (antes->>'por_defecto')::boolean then raise exception 'El grupo principal no se puede quitar'; end if;
      if exists (select 1 from deuda_grupo_reglas r where r.company_id = co and r.grupo_id = p_id and r.hasta is null) then
        raise exception 'Saca antes la deuda que hay en este grupo'; end if;
    end if;
    update deuda_grupos set nombre = btrim(p_nombre), descripcion = nullif(btrim(p_descripcion), ''), cuenta = coalesce(p_cuenta, false), activo = coalesce(p_activo, true)
     where id = p_id and company_id = co returning id into v_id;
  end if;
  insert into audit_log (company_id, accion, detalle)
  values (co, 'red.deuda.grupo', jsonb_build_object('por', me_email(), 'antes', antes, 'despues', (select to_jsonb(g) from deuda_grupos g where g.id = v_id)));
  return v_id;
end $$;

-- p_items: [{clave, etiqueta}]. Sustituye la regla que tuviera cada uno desde esa fecha.
create or replace function public.deuda_grupo_mover(p_grupo bigint, p_ambito text, p_items jsonb, p_desde date, p_motivo text default null) returns int
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); x jsonb; v_clave text; n int := 0;
begin
  if co is null or not is_admin() then raise exception 'Solo un administrador puede mover deuda de grupo' using errcode = '42501'; end if;
  if p_desde is null then raise exception 'Falta la fecha desde la que vale el cambio'; end if;
  if not exists (select 1 from deuda_grupos g where g.id = p_grupo and g.company_id = co and g.activo) then raise exception 'Ese grupo no existe'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    v_clave := case p_ambito when 'marca' then upper(btrim(x->>'clave')) when 'franquiciado' then franq_clave(x->>'clave') else btrim(x->>'clave') end;
    if coalesce(v_clave, '') = '' then raise exception 'Elige qué deuda se mueve'; end if;
    delete from deuda_grupo_reglas r where r.company_id = co and r.ambito = p_ambito and r.clave = v_clave and r.desde >= p_desde;
    update deuda_grupo_reglas r set hasta = p_desde where r.company_id = co and r.ambito = p_ambito and r.clave = v_clave and (r.hasta is null or r.hasta > p_desde);
    insert into deuda_grupo_reglas (company_id, grupo_id, ambito, clave, etiqueta, motivo, desde, creado_por)
    values (co, p_grupo, p_ambito, v_clave, coalesce(nullif(btrim(x->>'etiqueta'), ''), v_clave), nullif(btrim(p_motivo), ''), p_desde, me_email());
    n := n + 1;
  end loop;
  insert into audit_log (company_id, accion, detalle)
  values (co, 'red.deuda.grupo_mover', jsonb_build_object('por', me_email(), 'grupo', p_grupo, 'ambito', p_ambito, 'items', p_items, 'desde', p_desde, 'motivo', p_motivo));
  return n;
end $$;

-- Deja de aplicar una regla desde una fecha (si es la misma en que empezó, se borra)
create or replace function public.deuda_regla_quitar(p_id bigint, p_desde date) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); r deuda_grupo_reglas;
begin
  if co is null or not is_admin() then raise exception 'Solo un administrador puede mover deuda de grupo' using errcode = '42501'; end if;
  if p_desde is null then raise exception 'Falta la fecha desde la que vale el cambio'; end if;
  select * into r from deuda_grupo_reglas where id = p_id and company_id = co for update;
  if r.id is null then raise exception 'Esa regla ya no existe'; end if;
  if p_desde <= r.desde then delete from deuda_grupo_reglas where id = p_id and company_id = co;
  else update deuda_grupo_reglas set hasta = p_desde where id = p_id and company_id = co; end if;
  insert into audit_log (company_id, accion, detalle)
  values (co, 'red.deuda.grupo_quitar', jsonb_build_object('por', me_email(), 'regla', to_jsonb(r), 'desde', p_desde));
end $$;
revoke all on function public.deuda_grupo_guardar(bigint, text, text, boolean, boolean), public.deuda_grupo_mover(bigint, text, jsonb, date, text), public.deuda_regla_quitar(bigint, date) from public, anon;
grant execute on function public.deuda_grupo_guardar(bigint, text, text, boolean, boolean), public.deuda_grupo_mover(bigint, text, jsonb, date, text), public.deuda_regla_quitar(bigint, date) to authenticated;

-- Grupo de una deuda a una fecha de corte. Solo devuelve el número de grupo, nunca la regla.
create or replace function public.deuda_grupo_de(p_marca text, p_franq text, p_codigo text, p_doc text, p_corte date) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select r.grupo_id from deuda_grupo_reglas r
      where r.company_id = app_empresa_actual() and r.desde <= p_corte and (r.hasta is null or r.hasta > p_corte)
        and ((r.ambito = 'factura' and r.clave = p_codigo || '|' || p_doc) or (r.ambito = 'salon' and r.clave = p_codigo)
          or (r.ambito = 'franquiciado' and r.clave = p_franq) or (r.ambito = 'marca' and r.clave = upper(btrim(p_marca))))
      order by array_position(array['factura', 'salon', 'franquiciado', 'marca'], r.ambito), r.desde desc limit 1),
    (select g.id from deuda_grupos g where g.company_id = app_empresa_actual() and g.por_defecto)) $$;
revoke all on function public.deuda_grupo_de(text, text, text, text, date) from public, anon;
grant execute on function public.deuda_grupo_de(text, text, text, text, date) to authenticated;

-- 4) Planes firmados en Synqalia después del último corte: se descuentan de la deuda hasta el siguiente reporte
create or replace function public.deuda_planes_recalcular(p_co text) returns void
language plpgsql security definer set search_path = public as $$
declare c record; a record; d record; resto numeric; q numeric;
begin
  update deuda_salon set plan_firmado = 0 where company_id = p_co and plan_firmado <> 0;
  select id, fecha_corte into c from deuda_cortes where company_id = p_co order by fecha_corte desc limit 1;
  if c.id is null then return; end if;
  for a in select x.importe, array_append(coalesce(x.locales, '{}'), x.local_id) locs from acuerdos x
            where x.company_id = p_co and x.tipo = 'plan_pago' and coalesce(x.importe, 0) > 0
              and (x.estado = 'firmado' or (x.estado = 'aprobado' and coalesce((x.datos->>'sin_firma')::boolean, false)))
              and (coalesce(x.firmado_at, x.decidido_at) at time zone 'Europe/Madrid')::date > c.fecha_corte
            order by x.id loop
    resto := a.importe;
    for d in select s.id, s.deuda_neta from deuda_salon s where s.company_id = p_co and s.corte_id = c.id and s.local_id = any (a.locs) and s.deuda_neta > 0 order by s.deuda_neta desc, s.id loop
      exit when resto <= 0;
      q := least(resto, d.deuda_neta);
      update deuda_salon set plan_firmado = plan_firmado + q where id = d.id;
      resto := resto - q;
    end loop;
  end loop;
end $$;
revoke all on function public.deuda_planes_recalcular(text) from public, anon, authenticated;

create or replace function public.deuda_planes_al_firmar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' and old.tipo = 'plan_pago' then perform deuda_planes_recalcular(old.company_id);
  elsif tg_op <> 'DELETE' and new.tipo = 'plan_pago' then perform deuda_planes_recalcular(new.company_id); end if;
  return null;
end $$;
revoke all on function public.deuda_planes_al_firmar() from public, anon, authenticated;
drop trigger if exists deuda_planes_al_firmar on public.acuerdos;
create trigger deuda_planes_al_firmar after insert or delete or update of estado, importe, local_id, locales, firmado_at on public.acuerdos
  for each row execute function public.deuda_planes_al_firmar();

-- 5) Una línea por factura, con su grupo. Respeta los permisos de quien pregunta (sin «security definer»)
create or replace function public.deuda_lineas(p_corte bigint)
returns table (fila bigint, doc text, dias numeric, es_plan boolean, nacida boolean, vencida numeric, no_vencido numeric, a_plan numeric, grupo_id bigint)
language sql stable set search_path = public as $$
  with s as (
    select d.*, franq_clave(coalesce(d.franquiciado, d.razon_social, d.salon)) k
      from deuda_salon d where d.company_id = app_empresa_actual() and d.corte_id = p_corte),
  l as (
    select s.id fila, s.marca, s.k, s.codigo, s.fecha_corte, s.plan_firmado, f.n, f.j->>'doc' doc, (f.j->>'dias')::numeric dias, coalesce(f.j->>'clase', '') ~* 'plan' es_plan,
           case when s.anio_generada is null then null else coalesce((f.j->>'gen')::int = s.anio_generada, false) end nacida,
           coalesce((f.j->>'vencida')::numeric, 0) v, coalesce((f.j->>'no_vencido')::numeric, 0) nv
      from s cross join lateral jsonb_array_elements(s.facturas) with ordinality f(j, n)
    union all  -- cortes cargados sin detalle por factura
    select s.id, s.marca, s.k, s.codigo, s.fecha_corte, s.plan_firmado, 0, null, null, x.pl, null, x.v, x.nv
      from s cross join lateral (values (false, coalesce(s.deuda_vencida, 0) - coalesce(s.plan_vencido, 0), coalesce(s.no_vencido, 0) - s.plan_no_vencido), (true, coalesce(s.plan_vencido, 0), s.plan_no_vencido)) x(pl, v, nv)
     where jsonb_array_length(coalesce(s.facturas, '[]')) = 0 and (x.v <> 0 or x.nv <> 0)),
  -- el plan firmado descuenta primero la deuda más antigua
  q as (
    select l.*, case when l.es_plan or l.v <= 0 or l.plan_firmado = 0 then 0 else
             greatest(0, least(l.v, l.plan_firmado - coalesce(sum(case when l.es_plan then 0 else greatest(l.v, 0) end)
               over (partition by l.fila order by l.dias desc nulls last, l.n rows between unbounded preceding and 1 preceding), 0))) end a_plan
      from l)
  select q.fila, q.doc, q.dias, q.es_plan, q.nacida, q.v - q.a_plan, q.nv, q.a_plan, deuda_grupo_de(q.marca, q.k, q.codigo, q.doc, q.fecha_corte) from q $$;
revoke all on function public.deuda_lineas(bigint) from public, anon;
grant execute on function public.deuda_lineas(bigint) to authenticated;

-- Pantalla Deuda: una fila por salón y grupo, más los grupos y (solo administración) sus reglas.
--  v vencida sin planes · g nacida en el año · o más de 180 días · nv no vencida · p en plan pendiente · pv cuotas de plan vencidas
create or replace function public.deuda_situacion(p_corte bigint) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'corte', c.id, 'fecha', c.fecha_corte,
    'anio', (select max(d.anio_generada) from deuda_salon d where d.company_id = c.company_id and d.corte_id = c.id),
    'grupos', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'nombre', g.nombre, 'descripcion', g.descripcion, 'cuenta', g.cuenta, 'por_defecto', g.por_defecto, 'activo', g.activo) order by g.orden, g.id), '[]')
                 from deuda_grupos g where g.company_id = c.company_id),
    'reglas', (select coalesce(jsonb_agg(to_jsonb(r) - 'company_id' order by r.etiqueta, r.desde), '[]') from deuda_grupo_reglas r where r.company_id = c.company_id),
    'filas', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
        select d.local_id, d.codigo, d.salon, d.marca, coalesce(d.franquiciado, d.razon_social, d.salon) franq, franq_clave(coalesce(d.franquiciado, d.razon_social, d.salon)) clave,
               d.area_manager am, d.forma_cobro cobro, l.grupo_id grupo,
               round(coalesce(sum(l.vencida) filter (where not l.es_plan), 0), 2) v,
               case when d.anio_generada is not null then round(coalesce(sum(l.vencida) filter (where not l.es_plan and l.nacida), 0), 2) end g,
               round(coalesce(sum(l.vencida) filter (where not l.es_plan and l.dias > 180), 0), 2) o,
               round(coalesce(sum(l.no_vencido) filter (where not l.es_plan), 0), 2) nv,
               round(coalesce(sum(l.vencida + l.no_vencido) filter (where l.es_plan), 0) + sum(l.a_plan), 2) p,
               round(coalesce(sum(l.vencida) filter (where l.es_plan), 0), 2) pv
          from deuda_lineas(c.id) l join deuda_salon d on d.id = l.fila and d.company_id = c.company_id
         group by d.id, l.grupo_id) x))
    from deuda_cortes c where c.id = p_corte and c.company_id = app_empresa_actual() $$;
revoke all on function public.deuda_situacion(bigint) from public, anon;
grant execute on function public.deuda_situacion(bigint) to authenticated;

-- 6) Las funciones que ya enseñaban deuda pasan a la deuda sin planes. Se parte de la versión instalada
--    para no pisar cambios de otros; si alguna ya no tiene el texto esperado, la migración se para.
do $$
declare t record; d text; n text;
begin
  for t in select * from (values
    ('public.franq_resumen()', '''vencida'', d.deuda_vencida, ''mas180'', d.mas_180,', '''vencida'', d.deuda_neta, ''mas180'', d.mas_180_neta,'),
    ('public.franq_resumen()', '(d.deuda_vencida > 0 or d.mas_180 > 0 or d.plan_vencido > 0)', '(d.deuda_neta > 0 or d.mas_180_neta > 0 or d.plan_vencido > 0)'),
    ('public.acuerdo_datos_local(bigint)', '''deuda_vencida'', d.deuda_vencida,', '''deuda_vencida'', d.deuda_neta,'),
    ('public.acuerdo_datos_local(bigint)', 'where coalesce((f->>''vencida'')::numeric, 0) > 0)', 'where coalesce((f->>''vencida'')::numeric, 0) > 0 and coalesce(f->>''clase'', '''') !~* ''plan'')'),
    ('public.deuda_casar(bigint)', 'select count(*) into n from deuda_salon where', 'perform deuda_grupos_iniciar(v_co); perform deuda_planes_recalcular(v_co);' || chr(10) || '  select count(*) into n from deuda_salon where')
  ) v(f, viejo, nuevo) loop
    d := pg_get_functiondef(t.f::regprocedure);
    if position(t.nuevo in d) > 0 then continue; end if;
    n := replace(d, t.viejo, t.nuevo);
    if n = d then raise exception 'La función % ha cambiado: revisa la migración', t.f; end if;
    execute n;
  end loop;
end $$;

select public.deuda_planes_recalcular(c.company_id) from (select distinct company_id from public.deuda_cortes) c;
