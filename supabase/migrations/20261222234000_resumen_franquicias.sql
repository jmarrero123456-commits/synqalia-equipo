-- Resumen de Franquicias (Jaime, 22/12/2026): alarmas y pendientes en lugar de «mis salones».
-- 1) Objetivos de compra por franquiciado, proveedor y trimestre. Sin objetivo aprobado no hay alarma.
-- 2) franq_resumen(): todo lo del Resumen en una sola lectura. 3) compras_trimestre(): pantalla de objetivos.
-- Todo es SQL estándar. Los filtros por empresa y por área manager van dentro de cada función.

create table if not exists public.compras_objetivos_trim (
  company_id text not null,
  clave      text not null,                      -- franquiciado normalizado (franq_clave)
  nombre     text not null,
  proveedor  text not null check (proveedor in ('central', 'wella', 'loreal', 'ghd')),
  anio       integer not null check (anio between 2024 and 2100),
  trimestre  integer not null check (trimestre between 1 and 4),
  importe    numeric not null check (importe > 0),
  aprobado_por text,
  updated_at timestamptz not null default now(),
  primary key (company_id, clave, proveedor, anio, trimestre)
);
alter table public.compras_objetivos_trim enable row level security;
-- Se lee y se escribe solo por las funciones de abajo.
revoke all on public.compras_objetivos_trim from public, anon, authenticated;
drop policy if exists cot_admin on public.compras_objetivos_trim;
create policy cot_admin on public.compras_objetivos_trim for select to authenticated
  using (company_id = (select app_empresa_actual()) and (select is_admin()));

create or replace function public.franq_clave(p text) returns text
language sql immutable set search_path to 'public' as $$
  select trim(regexp_replace(translate(lower(coalesce(p, '')), 'áéíóúàèìòùäëïöüñç', 'aeiouaeiouaeiounc'), '[^a-z0-9]+', ' ', 'g'))
$$;

-- Franquiciado de cada local abierto: la persona que da el último reporte de deuda; si no sale, su grupo de sociedades; si no, el titular.
create or replace function public.franq_locales(p_empresa text)
returns table(local_id bigint, clave text, nombre text)
language sql stable security definer set search_path to 'public' as $$
  with d as (
    select distinct on (s.local_id) s.local_id, s.franquiciado from deuda_salon s
     where s.company_id = p_empresa and s.local_id is not null and nullif(trim(s.franquiciado), '') is not null
     order by s.local_id, s.fecha_corte desc)
  select l.id, franq_clave(x.n), x.n
    from locales l
    left join d on d.local_id = l.id
    left join lateral (select g.grupo from franquiciado_grupos g where g.company_id = l.company_id and lower(g.titular) = lower(trim(l.franquiciado)) limit 1) g on true
    cross join lateral (select coalesce(d.franquiciado, g.grupo, nullif(trim(l.franquiciado), ''), l.nombre) n) x
   where l.company_id = p_empresa and l.propio is not true and l.estado = 'explotacion'
$$;

-- Meses con datos completos de cada proveedor: al menos el 60 % de los códigos de un mes normal (misma regla que Compras).
create or replace function public.compras_meses_completos(p_empresa text)
returns table(proveedor text, mes date)
language sql stable security definer set search_path to 'public' as $$
  with n as (select c.proveedor, c.mes, count(distinct c.codigo) n from compras_mes c where c.company_id = p_empresa group by 1, 2),
  m as (select n.proveedor, percentile_disc(0.5) within group (order by n.n) med from n group by 1)
  select n.proveedor, n.mes from n join m using (proveedor) where n.n >= m.med * 0.6
$$;

-- Compras de cada franquiciado en un trimestre y en el mismo del año anterior (solo locales abiertos hoy, más los códigos de oficina de su grupo).
create or replace function public.compras_trim_datos(p_empresa text, p_prov text, p_ini date)
returns table(clave text, nombre text, salones integer, actual numeric, base numeric)
language sql stable security definer set search_path to 'public' as $$
  with f as (select * from franq_locales(p_empresa)),
  c as (
    select coalesce(f.clave, franq_clave(g.grupo)) clave, c.mes, c.importe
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

-- Pantalla de objetivos (solo administrador).
create or replace function public.compras_trimestre(p_prov text, p_anio integer, p_trim integer)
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
                'objetivo', o.importe, 'por', o.aprobado_por) order by d.base desc, d.nombre), '[]')
                from compras_trim_datos(co, p_prov, ini) d
                left join compras_objetivos_trim o on o.company_id = co and o.clave = d.clave and o.proveedor = p_prov and o.anio = p_anio and o.trimestre = p_trim
               where d.base > 0 or d.actual > 0 or o.importe is not null));
end $$;

-- Guarda objetivos: p_filas = [{clave, nombre, importe}]; importe vacío o 0 lo quita. Queda en el registro de auditoría.
create or replace function public.compras_objetivos_guardar(p_prov text, p_anio integer, p_trim integer, p_filas jsonb)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare co text := app_empresa_actual(); n integer;
begin
  if co is null or not is_admin() then raise exception 'Solo el administrador fija los objetivos de compra' using errcode = '42501'; end if;
  if jsonb_typeof(p_filas) <> 'array' then raise exception 'Datos no válidos'; end if;
  insert into audit_log(company_id, accion, detalle)
  select co, 'red.compras.objetivo_trimestre', jsonb_build_object('por', me_email(), 'proveedor', p_prov, 'anio', p_anio, 'trimestre', p_trim, 'despues', p_filas,
    'antes', (select coalesce(jsonb_agg(jsonb_build_object('clave', o.clave, 'importe', o.importe)), '[]') from compras_objetivos_trim o
               where o.company_id = co and o.proveedor = p_prov and o.anio = p_anio and o.trimestre = p_trim and o.clave in (select x->>'clave' from jsonb_array_elements(p_filas) x)));
  delete from compras_objetivos_trim o where o.company_id = co and o.proveedor = p_prov and o.anio = p_anio and o.trimestre = p_trim
     and o.clave in (select x->>'clave' from jsonb_array_elements(p_filas) x where coalesce((x->>'importe')::numeric, 0) <= 0);
  insert into compras_objetivos_trim(company_id, clave, nombre, proveedor, anio, trimestre, importe, aprobado_por)
  select co, x->>'clave', coalesce(x->>'nombre', x->>'clave'), p_prov, p_anio, p_trim, round((x->>'importe')::numeric, 2), me_email()
    from jsonb_array_elements(p_filas) x where nullif(x->>'clave', '') is not null and coalesce((x->>'importe')::numeric, 0) > 0
  on conflict (company_id, clave, proveedor, anio, trimestre) do update set importe = excluded.importe, nombre = excluded.nombre, aprobado_por = excluded.aprobado_por, updated_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- Todo el Resumen en una lectura. El administrador ve la red; un área manager, solo los salones que lleva.
create or replace function public.franq_resumen()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare co text := app_empresa_actual(); yo text := me_email(); adm boolean := is_admin(); hoy date := (now() at time zone 'Europe/Madrid')::date;
  corte bigint; f_corte date; ids bigint[]; ids_deuda bigint[]; todo_deuda boolean;
begin
  if co is null then return null; end if;
  if not adm and not can_space('franquicias') then raise exception 'No tienes acceso a Franquicias' using errcode = '42501'; end if;
  select array_agg(l.id) into ids from locales l
   where l.company_id = co and l.propio is not true and l.estado = 'explotacion'
     and (adm or lower(coalesce(l.responsable_email, '')) = yo
       or l.id in (select e.local_id from local_etapas e where e.company_id = co and e.hasta is null and lower(coalesce(e.responsable_email, '')) = yo));
  ids := coalesce(ids, '{}');
  -- Deuda: la de sus salones si su perfil puede verla, más la que le haya dado el administrador (deuda_acceso)
  todo_deuda := adm or exists (select 1 from deuda_acceso a where a.company_id = co and lower(a.email) = yo and a.ve = 'todo');
  select coalesce(array_agg(l.id), '{}') into ids_deuda from locales l where l.company_id = co and (
      (l.id = any (ids) and exists (select 1 from red_permisos r where r.company_id = co and r.perfil = 'am' and r.seccion = 'deuda' and r.editar))
      or lower(coalesce(l.responsable_email, '')) in (select lower(a.ve) from deuda_acceso a where a.company_id = co and lower(a.email) = yo));
  select c.id, c.fecha_corte into corte, f_corte from deuda_cortes c where c.company_id = co order by c.fecha_corte desc limit 1;

  return jsonb_build_object(
    'hoy', hoy, 'corte', f_corte,
    'locales', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'dni', l.dni, 'nombre', l.nombre, 'marca', l.marca, 'ciudad', l.ciudad,
          'am', coalesce(m.name, l.responsable), 'am_email', lower(coalesce(l.responsable_email, l.responsable)), 'clave', f.clave, 'franq', f.nombre,
          'nota', g.nota, 'resenas', g.total, 'fin', e.fin_contrato, 'contacto', uc.fecha,
          'gestion', case when gg.id is not null then jsonb_build_object('fecha', gg.fecha, 'como', gg.como, 'autor', coalesce(gg.autor, gg.autor_email), 'texto', left(gg.resumen, 200), 'mes', gg.fecha >= date_trunc('month', hoy)::date) end) order by l.nombre), '[]')
        from locales l
        join franq_locales(co) f on f.local_id = l.id
        left join members m on m.company_id = co and lower(m.email) = lower(l.responsable_email)
        left join lateral (select x.nota, x.total from google_fichas x where x.company_id = co and x.local_id = l.id and x.nota is not null order by (x.origen = 'gbp') desc, x.total desc nulls last limit 1) g on true
        left join lateral (select x.fin_contrato from local_etapas x where x.local_id = l.id and x.hasta is null order by x.id desc limit 1) e on true
        left join lateral (select x.* from local_visitas x where x.local_id = l.id and x.estado = 'cerrada' and x.tema = 'Reseñas de Google' order by x.fecha desc, x.id desc limit 1) gg on true
        left join lateral (select max(y.fecha) fecha from (
              select v.fecha from local_visitas v where v.local_id = l.id and v.estado = 'cerrada'
              union all select ev.fecha from local_eventos ev where ev.local_id = l.id and ev.tipo <> 'cambio') y) uc on true
       where l.id = any (ids)),
    'deuda', (select coalesce(jsonb_agg(jsonb_build_object('local_id', d.local_id, 'salon', d.salon, 'clave', franq_clave(coalesce(d.franquiciado, d.razon_social, d.salon)),
          'franq', coalesce(d.franquiciado, d.razon_social, d.salon), 'vencida', d.deuda_vencida, 'mas180', d.mas_180, 'plan_vencido', d.plan_vencido,
          'am_email', lower(coalesce(l.responsable_email, l.responsable)), 'manos', gl.en_manos_de)), '[]')
        from deuda_salon d left join locales l on l.id = d.local_id
        left join deuda_gestion_local gl on gl.company_id = co and gl.local_id = d.local_id
       where d.company_id = co and d.corte_id = corte and (d.deuda_vencida > 0 or d.mas_180 > 0 or d.plan_vencido > 0)
         and (todo_deuda or d.local_id = any (ids_deuda))),
    'pendientes', (select coalesce(jsonb_agg(p order by (p->>'decide')::boolean desc, p->>'fecha' nulls last), '[]') from (
        select jsonb_build_object('tipo', 'accion', 'id', a.id, 'texto', a.texto, 'local_id', a.local_id, 'quien', a.responsable, 'mio', lower(coalesce(a.responsable_email, '')) = yo, 'fecha', a.fecha_limite, 'decide', false) p
          from local_acciones a where a.company_id = co and a.estado = 'pendiente' and a.local_id = any (ids)
        union all
        select jsonb_build_object('tipo', 'acuerdo', 'id', a.id, 'clase', a.tipo, 'local_id', a.local_id, 'local', a.local_nombre, 'quien', coalesce(m.name, a.aprobador), 'mio', lower(coalesce(a.aprobador, '')) = yo, 'fecha', null, 'decide', lower(coalesce(a.aprobador, '')) = yo)
          from acuerdos a left join members m on m.company_id = co and lower(m.email) = lower(a.aprobador)
         where a.company_id = co and a.estado = 'pendiente' and (adm or a.local_id = any (ids) or lower(coalesce(a.aprobador, '')) = yo)
        union all
        select jsonb_build_object('tipo', 'peticion', 'id', q.id, 'clase', q.tipo, 'local_id', q.local_id, 'local', l.nombre, 'quien', null, 'mio', adm, 'fecha', null, 'decide', adm)
          from local_peticiones q left join locales l on l.id = q.local_id where q.company_id = co and q.estado = 'pendiente' and l.propio is not true and (adm or lower(q.pedida_por) = yo)
        union all
        select jsonb_build_object('tipo', 'retro', 'id', t.id, 'texto', t.tarea, 'local_id', t.local_id, 'local', l.nombre, 'quien', null, 'mio', true, 'fecha', t.fecha_limite, 'decide', false)
          from retro_tareas t left join locales l on l.id = t.local_id where t.company_id = co and lower(t.responsable_email) = yo and t.estado in ('pendiente', 'en_curso') and l.propio is not true
      ) z),
    'compras', (
      with ok as (select * from compras_meses_completos(co)),
      q as (select o.proveedor, date_trunc('quarter', o.mes)::date ini from ok o where o.mes < date_trunc('quarter', hoy) group by 1, 2 having count(*) = 3),
      u as (select q.proveedor, max(q.ini) ini from q group by 1)
      select coalesce(jsonb_agg(jsonb_build_object('proveedor', u.proveedor, 'anio', extract(year from u.ini)::int, 'trimestre', extract(quarter from u.ini)::int,
          'al_dia', u.ini = (date_trunc('quarter', hoy) - interval '3 months')::date,
          'aprobados', (select count(*) from compras_objetivos_trim o where o.company_id = co and o.proveedor = u.proveedor and o.anio = extract(year from u.ini) and o.trimestre = extract(quarter from u.ini)),
          'filas', (select coalesce(jsonb_agg(jsonb_build_object('clave', o.clave, 'nombre', d.nombre, 'actual', round(d.actual, 2), 'objetivo', o.importe) order by d.actual / o.importe), '[]')
                      from compras_objetivos_trim o join compras_trim_datos(co, u.proveedor, u.ini) d on d.clave = o.clave
                     where o.company_id = co and o.proveedor = u.proveedor and o.anio = extract(year from u.ini) and o.trimestre = extract(quarter from u.ini) and d.actual < o.importe * 0.85
                       and (adm or o.clave in (select f.clave from franq_locales(co) f where f.local_id = any (ids)))))), '[]')
        from u));
end $$;

revoke all on function public.franq_locales(text), public.compras_meses_completos(text), public.compras_trim_datos(text, text, date) from public, anon, authenticated;
revoke all on function public.franq_clave(text), public.compras_trimestre(text, integer, integer), public.compras_objetivos_guardar(text, integer, integer, jsonb), public.franq_resumen() from public, anon;
grant execute on function public.franq_clave(text), public.compras_trimestre(text, integer, integer), public.compras_objetivos_guardar(text, integer, integer, jsonb), public.franq_resumen() to authenticated;
