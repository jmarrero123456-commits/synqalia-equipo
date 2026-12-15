-- Xima · Control de obra (fase 2, parte 2): aprobación por supervisor — 16/12/2026
-- Cada persona tiene un supervisor (members.supervisor). Obras pide la aprobación de una partida (subcontrata)
-- o de la obra completa; por defecto al supervisor, o a otra persona de la empresa que elija.
-- Quien aprueba decide: aprobar, pedir otra oferta, rechazar o pasarla a otra persona. Solo por funciones del
-- servidor (nadie cambia el estado a mano). Cada paso va a obra_registro, a audit_log y a los avisos (campana).
-- PostgreSQL estándar.

alter table public.members add column if not exists supervisor text;

create table if not exists public.obra_aprobaciones (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  xima_id       text not null,
  proyecto      text,                       -- nombre del proyecto al pedirla
  alcance       text not null check (alcance in ('partida', 'obra')),
  subcontratas  bigint[] not null default '{}',
  importe       numeric(14,2) not null default 0,
  aprobador     text not null,
  pedida_por    text not null,
  comentario    text,
  estado        text not null default 'pedida' check (estado in ('pedida', 'aprobada', 'otra_oferta', 'rechazada')),
  nota          text,
  decidida_por  text,
  decidida_at   timestamptz,
  historial     jsonb not null default '[]'::jsonb,   -- pases a otra persona
  created_at    timestamptz not null default now()
);
create index if not exists obra_aprob_proyecto_idx on public.obra_aprobaciones (company_id, xima_id);
create index if not exists obra_aprob_aprobador_idx on public.obra_aprobaciones (company_id, lower(aprobador), estado);
alter table public.obra_aprobaciones enable row level security;
drop policy if exists obra_aprob_ver on public.obra_aprobaciones;
create policy obra_aprob_ver on public.obra_aprobaciones for select
  using (company_id = public.app_empresa_actual()
         and (public.xima_puede() or lower(aprobador) = public.app_usuario_actual() or lower(pedida_por) = public.app_usuario_actual()));
grant select on public.obra_aprobaciones to authenticated;   -- escribir solo por las funciones de abajo

-- quien aprueba puede abrir los PDF del proyecto aunque no tenga Xima
create or replace function public.obras_file_ok(p text)
returns boolean language sql stable security definer set search_path = public as $$
  select split_part(p, '/', 1) = public.app_empresa_actual()
     and (public.xima_puede()
          or exists (select 1 from public.obra_aprobaciones a
                      where a.company_id = split_part(p, '/', 1) and a.xima_id = split_part(p, '/', 2)
                        and lower(a.aprobador) = public.app_usuario_actual()))
$$;

create or replace function public.obra_nombre(e text) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select name from public.members where lower(email) = lower(e) limit 1), e)
$$;


-- si se cambia el importe o la subcontrata de algo pedido o aprobado, vuelve a «sin pedir» (hay que pedirlo otra vez)
create or replace function public.obra_sub_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.company_id := coalesce(public.app_empresa_actual(), new.company_id);
    new.created_by := public.app_usuario_actual();
    new.estado := 'borrador';
  else
    new.company_id := old.company_id; new.xima_id := old.xima_id;
    new.created_by := old.created_by; new.created_at := old.created_at;
    if new.estado is distinct from old.estado and current_setting('obra.decision', true) is distinct from 'si' then
      new.estado := old.estado;
    end if;
    if old.estado in ('pedida', 'aprobada') and current_setting('obra.decision', true) is distinct from 'si'
       and (new.importe is distinct from old.importe or new.proveedor is distinct from old.proveedor) then
      new.estado := 'borrador';
      update public.obra_aprobaciones set estado = 'otra_oferta', nota = 'Cambiada después de pedirla', decidida_at = now()
       where estado = 'pedida' and old.id = any(subcontratas);
    end if;
  end if;
  new.updated_by := public.app_usuario_actual();
  new.updated_at := now();
  return new;
end $$;

-- el registro automático no repite los cambios de estado que hacen estas funciones
create or replace function public.obra_sub_registrar() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; d jsonb; cambios jsonb := '{}'::jsonb;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if tg_op = 'UPDATE' then
    if new.importe is distinct from old.importe then cambios := cambios || jsonb_build_object('importe', jsonb_build_array(old.importe, new.importe)); end if;
    if new.proveedor is distinct from old.proveedor then cambios := cambios || jsonb_build_object('proveedor', jsonb_build_array(old.proveedor, new.proveedor)); end if;
    if new.capitulo is distinct from old.capitulo then cambios := cambios || jsonb_build_object('capitulo', jsonb_build_array(old.capitulo, new.capitulo)); end if;
    if new.elegida is distinct from old.elegida then cambios := cambios || jsonb_build_object('elegida', jsonb_build_array(old.elegida, new.elegida)); end if;
    if new.plan is distinct from old.plan then cambios := cambios || jsonb_build_object('plan', jsonb_build_array(old.plan, new.plan)); end if;
    if cardinality(new.archivos) <> cardinality(old.archivos) then cambios := cambios || jsonb_build_object('archivos', jsonb_build_array(cardinality(old.archivos), cardinality(new.archivos))); end if;
    if new.estado is distinct from old.estado then cambios := cambios || jsonb_build_object('estado', jsonb_build_array(old.estado, new.estado)); end if;
    if cambios = '{}'::jsonb then return null; end if;
    -- los cambios de estado que hacen las funciones de aprobación ya se apuntan con más detalle
    if cambios ? 'estado' and (cambios - 'estado') = '{}'::jsonb and current_setting('obra.decision', true) = 'si' then return null; end if;
  end if;
  d := jsonb_build_object('subcontrata', r.id, 'capitulo', r.capitulo, 'proveedor', r.proveedor, 'importe', r.importe) || case when tg_op = 'UPDATE' then jsonb_build_object('cambios', cambios) else '{}'::jsonb end;
  insert into public.obra_registro (company_id, xima_id, accion, detalle, actor)
  values (r.company_id, r.xima_id, 'subcontrata.' || case tg_op when 'INSERT' then 'alta' when 'UPDATE' then 'cambio' else 'baja' end, d, public.app_usuario_actual());
  insert into public.audit_log (company_id, owner, accion, detalle)
  values (r.company_id, auth.uid(), 'obra.subcontrata.' || lower(tg_op), d || jsonb_build_object('xima_id', r.xima_id, 'por', public.app_usuario_actual()));
  return null;
end $$;

-- ---------- pedir ----------
create or replace function public.obra_pedir_aprobacion(p_xima text, p_sub bigint, p_aprobador text, p_comentario text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  yo text := public.app_usuario_actual(); emp text := public.app_empresa_actual();
  apr text := lower(nullif(trim(p_aprobador), ''));
  subs bigint[]; imp numeric; nom text; v_id bigint; alc text; txt text;
begin
  if not public.xima_puede() then raise exception 'Sin permiso en Xima'; end if;
  if apr is null then apr := lower((select supervisor from members where lower(email) = yo limit 1)); end if;
  if apr is null then raise exception 'No tienes supervisor: elige quién lo aprueba'; end if;
  if apr = yo then raise exception 'No puedes pedirte la aprobación a ti mismo'; end if;
  if not exists (select 1 from members where lower(email) = apr and company_id is not distinct from emp) then
    raise exception 'Esa persona no es de la empresa'; end if;
  nom := (select data->>'nombre' from xima_docs where company_id = emp and col = 'projects' and id = p_xima);
  if nom is null then raise exception 'Guarda el proyecto antes de pedir la aprobación'; end if;
  if p_sub is not null then
    select array_agg(id), sum(importe) into subs, imp from obra_subcontratas
     where company_id = emp and xima_id = p_xima and id = p_sub and estado in ('borrador', 'otra_oferta', 'rechazada');
    alc := 'partida';
  else
    select array_agg(id), sum(importe) into subs, imp from obra_subcontratas
     where company_id = emp and xima_id = p_xima and elegida and estado in ('borrador', 'otra_oferta', 'rechazada');
    alc := 'obra';
  end if;
  if subs is null then raise exception 'No hay nada pendiente de aprobar'; end if;
  insert into obra_aprobaciones (company_id, xima_id, proyecto, alcance, subcontratas, importe, aprobador, pedida_por, comentario)
  values (emp, p_xima, nom, alc, subs, coalesce(imp, 0), apr, yo, nullif(trim(p_comentario), '')) returning id into v_id;
  perform set_config('obra.decision', 'si', true);
  update obra_subcontratas set estado = 'pedida' where id = any(subs) and company_id = emp;
  perform set_config('obra.decision', '', true);
  txt := case alc when 'obra' then 'Obra completa' else (select capitulo || ' · ' || proveedor from obra_subcontratas where id = p_sub) end;
  insert into obra_registro (company_id, xima_id, accion, detalle, actor)
  values (emp, p_xima, 'aprobacion.pedida', jsonb_build_object('aprobacion', v_id, 'alcance', alc, 'que', txt, 'importe', imp, 'aprobador', apr, 'aprobador_nombre', public.obra_nombre(apr), 'comentario', p_comentario), yo);
  insert into audit_log (company_id, owner, accion, detalle)
  values (emp, auth.uid(), 'obra.aprobacion.pedida', jsonb_build_object('id', v_id, 'xima_id', p_xima, 'importe', imp, 'aprobador', apr, 'por', yo));
  perform public.aviso_crear(apr, 'peticion', 'Te piden aprobar un presupuesto de obra',
    nom || ' · ' || txt || ' · ' || coalesce(public.aviso_eur(imp), ''), 'obra-aprobar.html?id=' || v_id, yo, null, null, emp);
  return v_id;
end $$;

-- ---------- decidir (o pasar a otra persona) ----------
create or replace function public.obra_decidir_aprobacion(p_id bigint, p_decision text, p_nota text, p_pasar_a text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  yo text := public.app_usuario_actual(); emp text := public.app_empresa_actual();
  a obra_aprobaciones%rowtype; nuevo text; tit text; est_sub text;
begin
  select * into a from obra_aprobaciones where id = p_id and company_id = emp for update;
  if not found then raise exception 'No existe'; end if;
  if a.estado <> 'pedida' then raise exception 'Ya está decidida'; end if;
  if lower(a.aprobador) <> yo and not public.app_es_admin_empresa() then raise exception 'No te corresponde decidir'; end if;
  if p_decision = 'pasar' then
    nuevo := lower(nullif(trim(p_pasar_a), ''));
    if nuevo is null or nuevo = lower(a.aprobador) or not exists (select 1 from members where lower(email) = nuevo and company_id is not distinct from emp) then
      raise exception 'Elige otra persona de la empresa'; end if;
    update obra_aprobaciones set aprobador = nuevo,
      historial = historial || jsonb_build_array(jsonb_build_object('at', now(), 'de', a.aprobador, 'a', nuevo, 'por', yo, 'nota', p_nota))
     where id = p_id;
    insert into obra_registro (company_id, xima_id, accion, detalle, actor)
    values (emp, a.xima_id, 'aprobacion.pasada', jsonb_build_object('aprobacion', p_id, 'de', public.obra_nombre(a.aprobador), 'a', public.obra_nombre(nuevo), 'nota', p_nota, 'importe', a.importe), yo);
    perform public.aviso_crear(nuevo, 'peticion', 'Te piden aprobar un presupuesto de obra',
      a.proyecto || ' · ' || coalesce(public.aviso_eur(a.importe), '') || ' · te lo pasa ' || public.obra_nombre(yo), 'obra-aprobar.html?id=' || p_id, yo, null, null, emp);
    perform public.aviso_crear(a.pedida_por, 'decision', 'Aprobación pasada a ' || public.obra_nombre(nuevo),
      a.proyecto || coalesce(' · «' || nullif(p_nota, '') || '»', ''), 'xima.html#proyecto-' || a.xima_id, yo, null, null, emp);
    return;
  end if;
  if p_decision not in ('aprobada', 'otra_oferta', 'rechazada') then raise exception 'Decisión no válida'; end if;
  update obra_aprobaciones set estado = p_decision, nota = nullif(trim(p_nota), ''), decidida_por = yo, decidida_at = now() where id = p_id;
  est_sub := p_decision;
  perform set_config('obra.decision', 'si', true);
  update obra_subcontratas set estado = est_sub where id = any(a.subcontratas) and company_id = emp and estado = 'pedida';
  perform set_config('obra.decision', '', true);
  insert into obra_registro (company_id, xima_id, accion, detalle, actor)
  values (emp, a.xima_id, 'aprobacion.' || p_decision, jsonb_build_object('aprobacion', p_id, 'alcance', a.alcance, 'importe', a.importe, 'nota', p_nota, 'pedida_por', public.obra_nombre(a.pedida_por)), yo);
  insert into audit_log (company_id, owner, accion, detalle)
  values (emp, auth.uid(), 'obra.aprobacion.' || p_decision, jsonb_build_object('id', p_id, 'xima_id', a.xima_id, 'importe', a.importe, 'por', yo));
  tit := case p_decision when 'aprobada' then 'Presupuesto de obra aprobado' when 'otra_oferta' then 'Piden otra oferta' else 'Presupuesto de obra rechazado' end;
  perform public.aviso_crear(a.pedida_por, 'decision', tit,
    a.proyecto || ' · ' || coalesce(public.aviso_eur(a.importe), '') || coalesce(' · «' || nullif(p_nota, '') || '»', ''),
    'xima.html#proyecto-' || a.xima_id, yo, null, null, emp);
end $$;

-- ---------- ver una petición (para quien aprueba, aunque no tenga Xima) ----------
create or replace function public.obra_aprobacion_ver(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a obra_aprobaciones%rowtype; emp text := public.app_empresa_actual(); yo text := public.app_usuario_actual();
begin
  select * into a from obra_aprobaciones where id = p_id and company_id = emp;
  if not found then return null; end if;
  if not (public.xima_puede() or lower(a.aprobador) = yo or lower(a.pedida_por) = yo) then return null; end if;
  return to_jsonb(a) || jsonb_build_object(
    'aprobador_nombre', public.obra_nombre(a.aprobador), 'pedida_por_nombre', public.obra_nombre(a.pedida_por),
    'puedo_decidir', a.estado = 'pedida' and (lower(a.aprobador) = yo or public.app_es_admin_empresa()),
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'capitulo', s.capitulo, 'proveedor', s.proveedor, 'importe', s.importe, 'archivos', s.archivos, 'plan', s.plan, 'notas', s.notas) order by s.capitulo)
                         from obra_subcontratas s where s.id = any(a.subcontratas)), '[]'::jsonb),
    'proyecto_total', (select sum(importe) from obra_subcontratas where company_id = emp and xima_id = a.xima_id and elegida),
    'proyecto_aprobado', (select sum(importe) from obra_subcontratas where company_id = emp and xima_id = a.xima_id and elegida and estado = 'aprobada'),
    'personas', (select jsonb_agg(jsonb_build_object('email', lower(email), 'nombre', name) order by name) from members where company_id is not distinct from emp and coalesce(activated, true)));
end $$;

-- personas a quien se puede pedir (para el desplegable de Xima) y supervisor por defecto
create or replace function public.obra_aprobadores() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'supervisor', (select lower(supervisor) from members where lower(email) = public.app_usuario_actual() limit 1),
    'personas', (select jsonb_agg(jsonb_build_object('email', lower(email), 'nombre', name, 'admin', role = 'admin') order by name)
                   from members where company_id is not distinct from public.app_empresa_actual() and coalesce(activated, true)
                     and lower(email) <> public.app_usuario_actual()))
$$;

revoke all on function public.obra_pedir_aprobacion(text, bigint, text, text), public.obra_decidir_aprobacion(bigint, text, text, text),
  public.obra_aprobacion_ver(bigint), public.obra_aprobadores(), public.obra_nombre(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.obra_pedir_aprobacion(text, bigint, text, text), public.obra_decidir_aprobacion(bigint, text, text, text),
      public.obra_aprobacion_ver(bigint), public.obra_aprobadores() to authenticated;
  end if;
end $$;
