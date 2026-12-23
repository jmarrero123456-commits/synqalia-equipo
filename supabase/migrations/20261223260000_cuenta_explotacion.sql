-- Cuenta de explotación del salón franquiciado (Jaime, 23/12/2026).
-- Conversación del área manager: datos del salón, clúster de precios, menú, cuenta, objetivos e informe.
-- 1) Referencias de la red (marcas, servicios, clústeres y salones propios), recalculadas desde el P&L y las ventas.
-- 2) Conversaciones guardadas: un borrador por local; al cerrarla queda congelada, con su seguimiento y sus acciones.
-- 3) Plantillas de la hoja de menú, que sube el administrador.
-- Aquí no hay ninguna cifra: los datos de partida se cargan aparte. Todo es SQL estándar.

create table if not exists public.ce_ajustes (
  company_id text primary key,
  datos      jsonb not null default '{}'::jsonb,   -- convenio, Seguridad Social, tramos de incentivo, límites y textos por puesto
  updated_at timestamptz not null default now()
);
create table if not exists public.ce_marcas (
  company_id text not null,
  marca      text not null,                        -- marca de la ficha
  referencia text not null,                        -- marca propia con la que se compara
  unico      boolean not null default false,       -- marca sin clústeres: todos sus salones forman uno
  datos      jsonb not null default '{}'::jsonb,   -- nombre en la hoja, estilo, objetivos de producto y salud capilar
  primary key (company_id, marca)
);
create table if not exists public.ce_servicios (
  id         bigint generated always as identity primary key,
  company_id text not null,
  marca      text not null,                        -- marca de referencia
  clave      text,                                 -- los que se preguntan en la conversación (corte, color, pein, cab, x1…)
  nombre     text not null,
  apartado   text not null,
  orden      integer not null default 0,
  mostrador  boolean not null default false,       -- sale también en el formato de mostrador
  activo     boolean not null default true,
  etiquetas  text[] not null default '{}',         -- nombre del servicio en el programa de caja
  peso       numeric,                              -- % de la venta de servicios de la marca
  precios    jsonb not null default '{}'::jsonb,   -- clúster → precio medio cobrado con IVA
  pct        jsonb not null default '{}'::jsonb,   -- clúster → servicios por cada 100 tickets
  manual     jsonb not null default '{}'::jsonb,   -- clúster → tarifa puesta a mano; manda sobre el precio medio
  updated_at timestamptz not null default now(),
  unique (company_id, marca, nombre)
);
create table if not exists public.ce_clusters (
  company_id text not null, marca text not null, clave text not null,
  nombre     text not null, salones integer not null,
  datos      jsonb not null,                       -- medias: ventas por FTE, personal, producto, renta, otros, ticket…
  desde date not null, hasta date not null, updated_at timestamptz not null default now(),
  primary key (company_id, marca, clave)
);
create table if not exists public.ce_salones (
  company_id text not null, local_id bigint not null references public.locales(id) on delete cascade,
  marca text not null, cluster text not null, datos jsonb not null,
  primary key (company_id, local_id)
);
create table if not exists public.ce_cuentas (
  id         bigint generated always as identity primary key,
  company_id text not null default public.app_empresa_actual(),
  local_id   bigint not null references public.locales(id) on delete cascade,
  estado     text not null default 'borrador' check (estado in ('borrador', 'cerrada')),
  datos      jsonb not null,                       -- lo que dice el franquiciado (incluye equipo y sueldos: datos personales)
  referencia jsonb,                                -- referencias de la red congeladas al cerrar
  resumen    jsonb,                                -- cifras del informe al cerrar
  visita_id  bigint references public.local_visitas(id) on delete set null,
  autor_email text not null default public.me_email(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cerrada_at timestamptz, cerrada_por text
);
create unique index if not exists ce_cuentas_borrador on public.ce_cuentas(company_id, local_id) where estado = 'borrador';
create index if not exists ce_cuentas_local on public.ce_cuentas(company_id, local_id);
create table if not exists public.ce_plantillas (
  id         bigint generated always as identity primary key,
  company_id text not null default public.app_empresa_actual(),
  marca      text not null,                        -- marca de la ficha
  formato    text not null check (formato in ('a4', 'a5')),
  tipo       text not null check (tipo in ('fondo', 'hoja')),  -- fondo: Synqalia escribe los precios encima; hoja: ya terminada
  cluster    text,                                 -- solo las terminadas; vacío, para todos
  nombre     text not null,
  ref        text not null,                        -- archivo original
  vista      text not null,                        -- imagen que se enseña
  ajuste     jsonb not null default '{}'::jsonb,   -- márgenes y color del texto
  subido_por text not null default public.me_email(),
  created_at timestamptz not null default now(),
  check (tipo = 'hoja' or cluster is null)
);
create unique index if not exists ce_plantillas_una on public.ce_plantillas(company_id, marca, formato, coalesce(cluster, ''));

-- ---------- permisos ----------
-- Lleva sueldos del equipo del franquiciado: solo el administrador y quien lleva hoy el salón (no Works ni Expansión).
create or replace function public.ce_ve(p_local bigint) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from locales l where l.id = p_local and l.company_id = app_empresa_actual() and l.propio is not true)
     and (is_admin() or p_local in (select locales_de(me_email())))
$$;

do $$ declare t text; begin
  foreach t in array array['ce_ajustes', 'ce_marcas', 'ce_servicios', 'ce_clusters', 'ce_salones', 'ce_cuentas', 'ce_plantillas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
  -- Referencias y plantillas: las cambia el administrador; el resto las recibe por ce_ficha()
  foreach t in array array['ce_ajustes', 'ce_marcas', 'ce_servicios', 'ce_plantillas'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using (company_id = (select app_empresa_actual()) and (select is_admin())) with check (company_id = (select app_empresa_actual()) and (select is_admin()))', t || '_admin', t);
  end loop;
end $$;

-- Conversaciones: el navegador solo guarda los datos del borrador; cerrarla, con ce_cerrar()
grant select, delete on public.ce_cuentas to authenticated;
grant insert (company_id, local_id, datos), update (datos) on public.ce_cuentas to authenticated;
drop policy if exists ce_cuentas_ver on public.ce_cuentas;
create policy ce_cuentas_ver on public.ce_cuentas for select to authenticated using (company_id = (select app_empresa_actual()) and ce_ve(local_id));
drop policy if exists ce_cuentas_alta on public.ce_cuentas;
create policy ce_cuentas_alta on public.ce_cuentas for insert to authenticated with check (company_id = (select app_empresa_actual()) and ce_ve(local_id) and estado = 'borrador');
drop policy if exists ce_cuentas_cambio on public.ce_cuentas;
create policy ce_cuentas_cambio on public.ce_cuentas for update to authenticated
  using (company_id = (select app_empresa_actual()) and ce_ve(local_id) and estado = 'borrador') with check (company_id = (select app_empresa_actual()) and ce_ve(local_id));
drop policy if exists ce_cuentas_borrar on public.ce_cuentas;
create policy ce_cuentas_borrar on public.ce_cuentas for delete to authenticated
  using (company_id = (select app_empresa_actual()) and ce_ve(local_id) and (estado = 'borrador' or (select is_admin())));

create or replace function public.ce_cuentas_auditar() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'UPDATE' and new.estado = old.estado then new.updated_at := now(); return new; end if;
  insert into audit_log(company_id, accion, detalle)
  values (coalesce(new.company_id, old.company_id), 'red.ce_cuentas.' || case when tg_op = 'UPDATE' then new.estado else lower(tg_op) end,
          jsonb_build_object('id', coalesce(new.id, old.id), 'local', coalesce(new.local_id, old.local_id), 'por', me_email()));
  return coalesce(new, old);
end $$;
revoke all on function public.ce_cuentas_auditar() from public, anon, authenticated;
drop trigger if exists ce_cuentas_auditar on public.ce_cuentas;
create trigger ce_cuentas_auditar before insert or update or delete on public.ce_cuentas for each row execute function public.ce_cuentas_auditar();

-- ---------- referencias de la red ----------
-- Precios y servicios: los tres meses que acaban en p_hasta. Ratios: desde enero de ese año (o los últimos 12 meses si es antes de junio).
create or replace function public.ce_recalcular_empresa(p_empresa text, p_hasta date) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  v_fin date := date_trunc('month', p_hasta)::date; v_p0 date := (v_fin - interval '2 months')::date;
  v_r0 date := case when extract(month from v_fin) >= 6 then date_trunc('year', v_fin)::date else (v_fin - interval '11 months')::date end;
  v_n int; v_c int;
begin
  create temp table t_s on commit drop as
    select l.id local_id, m.marca, l.ubicacion, coalesce(u.cluster, case when m.unico then upper(m.marca) end) cluster,
           case when u.cluster is null then m.marca when u.cluster ~ '^V[0-9]' then replace(u.cluster, 'LLONGUERAS', 'Llongueras') else initcap(u.cluster) end cl_nombre
      from locales l
      join ce_marcas m on m.company_id = l.company_id and m.marca = l.marca and m.referencia = m.marca
      left join lateral (select e.cluster from equipo_salon_mes e where e.company_id = p_empresa and e.local_id = l.id and e.cluster is not null and e.mes <= v_fin order by e.mes desc limit 1) u on true
     where l.company_id = p_empresa and l.propio and l.estado = 'explotacion' and coalesce(l.pais, 'España') = 'España'
       and coalesce(u.cluster, '') not ilike '%canarias%'
       and not coalesce((select a.datos->'excluidos' from ce_ajustes a where a.company_id = p_empresa), '[]'::jsonb) @> to_jsonb(l.id);
  delete from t_s where cluster is null;

  create temp table t_p on commit drop as   -- cuenta de resultados de cada salón (los gastos vienen en negativo)
    select s.*, k.tk, p.* from t_s s
      join lateral (select sum(x.ventas) v, avg(x.ventas) vm, avg(x.fte) fte, sum(x.producto) prod, abs(sum(x.personal) - sum(coalesce(x.personal_ic, 0))) per,
                           abs(sum(x.alquiler)) alq, abs(sum(x.cogs)) cogs, abs(sum(x.opex)) opex, count(*) n
                      from local_pyg_mes x where x.company_id = p_empresa and x.local_id = s.local_id and x.escenario = 'real' and x.mes between v_r0 and v_fin) p on p.v > 0 and p.fte > 0
      join lateral (select sum(e.tickets) tk from equipo_salon_mes e where e.company_id = p_empresa and e.local_id = s.local_id and e.mes between v_r0 and v_fin) k on k.tk > 0;

  create temp table t_v on commit drop as   -- servicios vendidos, con IVA peninsular
    select d.local_id, d.tipo, lower(d.etiqueta) et, sum(d.unidades) u, sum(d.importe) i
      from equipo_desglose_mes d join t_p s on s.local_id = d.local_id
     where d.company_id = p_empresa and d.tipo in ('servicio', 'familia_servicio') and d.prof_id = '' and d.mx_shop not like 'fr-%' and d.mes between v_p0 and v_fin
     group by 1, 2, 3
    union all
    select c.local_id, 'servicio', lower(f.item_name), sum(f.quantity), sum(f.neto) * 1.21
      from fresha_lineas f join local_codigos c on c.company_id = f.company_id and c.sistema = 'fresha' and c.codigo = f.cuenta join t_p s on s.local_id = c.local_id
     where f.company_id = p_empresa and f.item_type = 'Servicio' and f.fecha >= v_p0 and f.fecha < v_fin + interval '1 month'
     group by 1, 3;
  create temp table t_t on commit drop as
    select s.local_id, s.marca, s.cluster, sum(e.tickets) tk from t_p s join equipo_salon_mes e on e.company_id = p_empresa and e.local_id = s.local_id and e.mes between v_p0 and v_fin group by 1, 2, 3;

  update ce_servicios sv set updated_at = now(),
    peso = (select round(100 * sum(v.i) filter (where v.et = any(sv.etiquetas)) / nullif(sum(v.i), 0), 1) from t_v v join t_p s on s.local_id = v.local_id where s.marca = sv.marca and v.tipo = 'servicio'),
    precios = coalesce((select jsonb_object_agg(x.cluster, round(x.i / x.u, 1)) from
      (select s.cluster, sum(v.i) i, sum(v.u) u from t_v v join t_p s on s.local_id = v.local_id where s.marca = sv.marca and v.tipo = 'servicio' and v.et = any(sv.etiquetas) group by 1 having sum(v.u) >= 10) x), '{}'),
    pct = coalesce((select jsonb_object_agg(x.cluster, round(100 * x.u / x.tk, 1)) from
      (select s.cluster, sum(v.u) u, (select sum(t.tk) from t_t t where t.marca = sv.marca and t.cluster = s.cluster) tk
         from t_v v join t_p s on s.local_id = v.local_id where s.marca = sv.marca and v.tipo = 'servicio' and v.et = any(sv.etiquetas) group by 1) x where x.tk > 0), '{}')
   where sv.company_id = p_empresa;

  delete from ce_salones where company_id = p_empresa;
  insert into ce_salones(company_id, local_id, marca, cluster, datos)
  select p_empresa, s.local_id, s.marca, s.cluster, jsonb_build_object(
      'ub', case s.ubicacion when 'centro_comercial' then 'C' when 'calle' then 'K' end, 'tm', round(s.v * 1.21 / s.tk, 1), 'fte', round(s.fte, 1),
      'masa', round(100 * s.per / s.v, 1), 'alq', round(100 * s.alq / s.v, 1), 'cogs', round(100 * s.cogs / s.v, 1), 'opex', round(100 * s.opex / s.v, 1), 'pprod', round(100 * s.prod / s.v, 1),
      'precios', coalesce((select jsonb_object_agg(x.clave, x.p) from (select sv.clave, round(sum(v.i) / sum(v.u), 1) p from ce_servicios sv join t_v v on v.local_id = s.local_id and v.tipo = 'servicio' and v.et = any(sv.etiquetas)
                             where sv.company_id = p_empresa and sv.marca = s.marca and sv.clave is not null group by 1 having sum(v.u) >= 5) x), '{}'))
    from t_p s;
  get diagnostics v_n = row_count;

  -- Con menos de tres salones, los ratios del clúster son los de toda la marca: uno o dos salones no son una media
  delete from ce_clusters where company_id = p_empresa;
  insert into ce_clusters(company_id, marca, clave, nombre, salones, datos, desde, hasta)
  select p_empresa, c.marca, c.cluster, c.nombre, c.n,
         jsonb_build_object('de', case when c.n < 3 then 'marca' else 'cluster' end, 'tm', round(c.tm, 1), 'sc', round(100 * f.u / nullif(t.tk, 0), 1), 'scp', round(100 * f.i / nullif(f.tot, 0), 1))
         || case when c.n < 3 then m.r else c.r end, v_r0, v_fin
    from (select marca, cluster, min(cl_nombre) nombre, count(*)::int n, sum(v) * 1.21 / sum(tk) tm, jsonb_build_object('vfte', round(sum(vm) / sum(fte)), 'masa', round(100 * sum(per) / sum(v), 1), 'alq', round(100 * sum(alq) / sum(v), 1),
                 'cogs', round(100 * sum(cogs) / sum(v), 1), 'opex', round(100 * sum(opex) / sum(v), 1), 'pprod', round(100 * sum(prod) / sum(v), 1)) r from t_p group by 1, 2) c
    join (select marca, jsonb_build_object('vfte', round(sum(vm) / sum(fte)), 'masa', round(100 * sum(per) / sum(v), 1), 'alq', round(100 * sum(alq) / sum(v), 1),
                 'cogs', round(100 * sum(cogs) / sum(v), 1), 'opex', round(100 * sum(opex) / sum(v), 1), 'pprod', round(100 * sum(prod) / sum(v), 1)) r from t_p group by 1) m on m.marca = c.marca
    left join (select marca, cluster, sum(tk) tk from t_t group by 1, 2) t on t.marca = c.marca and t.cluster = c.cluster
    left join lateral (select sum(v.i) tot, sum(v.u) filter (where g.datos->'sc_familias' @> to_jsonb(v.et)) u, sum(v.i) filter (where g.datos->'sc_familias' @> to_jsonb(v.et)) i
                 from t_v v join t_p s on s.local_id = v.local_id join ce_marcas g on g.company_id = p_empresa and g.marca = s.marca
                where v.tipo = 'familia_servicio' and s.marca = c.marca and s.cluster = c.cluster) f on true;
  get diagnostics v_c = row_count;
  -- Precio medio de un tratamiento de salud capilar en la marca
  update ce_marcas g set datos = g.datos || jsonb_build_object('sc_precio', x.p)
    from (select s.marca, round(sum(v.i) / nullif(sum(v.u), 0), 1) p from t_v v join t_p s on s.local_id = v.local_id join ce_marcas m on m.company_id = p_empresa and m.marca = s.marca
           where v.tipo = 'familia_servicio' and m.datos->'sc_familias' @> to_jsonb(v.et) group by 1) x
   where g.company_id = p_empresa and g.referencia = x.marca;
  drop table t_s, t_p, t_v, t_t;
  return jsonb_build_object('salones', v_n, 'clusters', v_c, 'desde', v_r0, 'hasta', v_fin);
end $$;
revoke all on function public.ce_recalcular_empresa(text, date) from public, anon, authenticated;

create or replace function public.ce_recalcular(p_hasta date) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare r jsonb;
begin
  if not is_admin() then raise exception 'Solo el administrador puede actualizar las referencias'; end if;
  if not exists (select 1 from local_pyg_mes where company_id = app_empresa_actual() and escenario = 'real' and mes = date_trunc('month', p_hasta)::date) then
    raise exception 'Ese mes todavía no tiene la cuenta de resultados cargada'; end if;
  r := ce_recalcular_empresa(app_empresa_actual(), p_hasta);
  insert into audit_log(company_id, accion, detalle) values (app_empresa_actual(), 'red.ce_recalcular', r || jsonb_build_object('por', me_email()));
  return r;
end $$;
revoke all on function public.ce_recalcular(date) from public, anon;
grant execute on function public.ce_recalcular(date) to authenticated;

-- Referencias para un local. De los salones propios salen nombre, precios y porcentajes; nunca sus ventas.
create or replace function public.ce_referencia(p_local bigint) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('marca', l.marca, 'referencia', m.referencia, 'cfg', m.datos, 'ajustes', coalesce(a.datos, '{}'::jsonb) - 'excluidos',
    'servicios', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'clave', s.clave, 'nombre', s.nombre, 'apartado', s.apartado, 'orden', s.orden, 'mostrador', s.mostrador, 'peso', s.peso,
                     'precios', s.precios || s.manual, 'manual', s.manual, 'pct', s.pct) order by s.orden, s.id), '[]') from ce_servicios s where s.company_id = l.company_id and s.marca = m.referencia and s.activo),
    'clusters', (select coalesce(jsonb_agg(jsonb_build_object('clave', c.clave, 'nombre', c.nombre, 'n', c.salones, 'desde', c.desde, 'hasta', c.hasta) || c.datos order by c.clave), '[]') from ce_clusters c where c.company_id = l.company_id and c.marca = m.referencia),
    'salones', (select coalesce(jsonb_agg(jsonb_build_object('nombre', x.nombre, 'cluster', s.cluster) || s.datos order by x.nombre), '[]') from ce_salones s join locales x on x.id = s.local_id where s.company_id = l.company_id and s.marca = m.referencia))
    from locales l join ce_marcas m on m.company_id = l.company_id and m.marca = l.marca left join ce_ajustes a on a.company_id = l.company_id
   where l.id = p_local and ce_ve(p_local)
$$;
revoke all on function public.ce_referencia(bigint) from public, anon, authenticated;

create or replace function public.ce_ficha(p_local bigint) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare l record; v_ref jsonb; v_mes date := date_trunc('month', now())::date;
begin
  if not ce_ve(p_local) then raise exception 'No puedes ver la cuenta de explotación de este local'; end if;
  select * into l from locales where id = p_local;
  v_ref := ce_referencia(p_local);
  return jsonb_build_object('ref', v_ref,
    'plantillas', (select coalesce(jsonb_agg(to_jsonb(p) - 'company_id' order by p.id), '[]') from ce_plantillas p where p.company_id = l.company_id and p.marca = l.marca),
    -- lo que Synqalia ya sabe del salón
    'previo', jsonb_strip_nulls(jsonb_build_object(
      'ub', case l.ubicacion when 'centro_comercial' then 'C' when 'calle' then 'K' end,
      'renta', (select nullif(e.renta, 0) from local_etapas e where e.local_id = p_local and e.hasta is null order by e.desde desc nulls last limit 1),
      'royalty', (select round(avg(r.importe)) from (select importe from local_royalty where company_id = l.company_id and local_id = p_local and importe <> 0 and mes >= v_mes - interval '12 months' order by mes desc limit 12) r),
      'compras', (select round(sum(c.importe) / nullif(count(distinct c.mes), 0)) from compras_mes c where c.company_id = l.company_id and c.local_id = p_local and c.mes >= v_mes - interval '12 months' and c.mes < v_mes),
      'ventas', (select round(avg(x.v)) from (select sum(coalesce(e.facturacion_neta, e.facturacion / 1.21)) v from equipo_salon_mes e where e.company_id = l.company_id and e.local_id = p_local and e.mes >= v_mes - interval '3 months' and e.mes < v_mes group by e.mes) x),
      'tk', (select round(avg(x.t)) from (select sum(e.tickets) t from equipo_salon_mes e where e.company_id = l.company_id and e.local_id = p_local and e.mes >= v_mes - interval '3 months' and e.mes < v_mes group by e.mes) x),
      'servicios', (select jsonb_object_agg(q.clave, jsonb_build_array(q.p, q.u)) from (
          select s.clave, round(sum(d.importe) / sum(d.unidades), 1) p,
                 round(100 * sum(d.unidades) / nullif((select sum(e.tickets) from equipo_salon_mes e where e.company_id = l.company_id and e.local_id = p_local and e.mes >= v_mes - interval '3 months' and e.mes < v_mes), 0), 1) u
            from ce_servicios s join equipo_desglose_mes d on d.company_id = l.company_id and d.local_id = p_local and d.tipo = 'servicio' and d.prof_id = '' and lower(d.etiqueta) = any(s.etiquetas)
             and d.mes >= v_mes - interval '3 months' and d.mes < v_mes
           where s.company_id = l.company_id and s.marca = v_ref->>'referencia' and s.clave is not null group by 1 having sum(d.unidades) >= 5) q))));
end $$;
revoke all on function public.ce_ficha(bigint) from public, anon;
grant execute on function public.ce_ficha(bigint) to authenticated;

-- Cerrar la conversación: congela datos y referencias y la deja en el Historial, con las acciones pactadas
create or replace function public.ce_cerrar(p_id bigint, p_resumen jsonb, p_texto text, p_acciones jsonb) returns bigint
language plpgsql security definer set search_path to 'public' as $$
declare c ce_cuentas; v_visita bigint; v_nom text;
begin
  select * into c from ce_cuentas where id = p_id and company_id = app_empresa_actual() for update;
  if not found or not ce_ve(c.local_id) then raise exception 'No puedes cerrar esta conversación'; end if;
  if c.estado <> 'borrador' then raise exception 'Esta conversación ya está cerrada'; end if;
  if coalesce(c.datos->>'comE', '') = '' or coalesce(c.datos->>'ibiE', '') = '' then raise exception 'Falta preguntar la comunidad o el IBI'; end if;
  if jsonb_typeof(coalesce(p_acciones, '[]')) <> 'array' or jsonb_array_length(coalesce(p_acciones, '[]')) > 20 then raise exception 'Acciones no válidas'; end if;
  select coalesce(nullif(name, ''), email) into v_nom from members where company_id = c.company_id and lower(email) = me_email() limit 1;
  insert into local_visitas(company_id, local_id, tipo, fecha, como, tema, resumen, estado, autor_email, autor)
  values (c.company_id, c.local_id, 'conversacion', (now() at time zone 'Europe/Madrid')::date, 'Presencial', 'Cuenta de explotación', left(p_texto, 2000), 'cerrada', me_email(), v_nom) returning id into v_visita;
  insert into local_acciones(company_id, local_id, visita_id, texto, fecha_limite)
  select c.company_id, c.local_id, v_visita, left(x->>'texto', 500), nullif(x->>'fecha', '')::date from jsonb_array_elements(coalesce(p_acciones, '[]')) x where coalesce(trim(x->>'texto'), '') <> '';
  update ce_cuentas set estado = 'cerrada', referencia = ce_referencia(c.local_id), resumen = p_resumen, visita_id = v_visita, cerrada_at = now(), cerrada_por = me_email(), updated_at = now() where id = p_id;
  return v_visita;
end $$;
revoke all on function public.ce_cerrar(bigint, jsonb, text, jsonb) from public, anon;
grant execute on function public.ce_cerrar(bigint, jsonb, text, jsonb) to authenticated;
revoke all on function public.ce_ve(bigint) from public, anon;
grant execute on function public.ce_ve(bigint) to authenticated;

-- ---------- archivos de las plantillas ----------
-- Bucket privado «plantillas», ruta <empresa>/<marca de tiempo>-<nombre>. Sube el administrador; se abren por la función «archivos».
insert into storage.buckets(id, name, public, file_size_limit) values ('plantillas', 'plantillas', false, 26214400) on conflict (id) do nothing;
drop policy if exists plantillas_files_upload on storage.objects;
create policy plantillas_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'plantillas' and split_part(name, '/', 1) = (select public.app_empresa_actual()) and (select public.is_admin()));

-- Misma función que había, con el bucket «plantillas»
create or replace function public.archivo_puede(p_bucket text, p_ruta text) returns boolean
language sql stable security definer set search_path to 'public' as $$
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
    when 'portal' then split_part(p_ruta, '/', 1) = app_empresa_actual() and pf_archivo_equipo(p_ruta)
    when 'plantillas' then split_part(p_ruta, '/', 1) = app_empresa_actual() and (is_admin() or exists (select 1 from locales_de(me_email())))
    else false end, false) $$;
