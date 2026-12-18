-- Ficha del local · fase 5: retroplanning (18/12/2026).
--  * retro_plantillas: tareas tipo por expediente (apertura, adquisición, traspaso), con departamento,
--    responsable por defecto y días respecto a la fecha objetivo (negativo = antes). Las edita el administrador.
--    Se carga un BORRADOR; Jaime lo sustituirá por su lista.
--  * retro_planes: un retroplanning por expediente del local, con fecha objetivo y owner.
--  * retro_tareas: copia de la plantilla al crear el plan; cada tarea con responsable, fecha límite y estado.
-- Ver: quien ve el local (local_ve) y, además, cada responsable ve sus propias tareas.
-- Editar el plan: administrador, owner del plan o sección «retroplanning» de red_permisos (Works y Expansión).
-- El responsable de una tarea solo puede marcarla (estado y nota).
-- Avisos: al asignar una tarea, a su responsable. Auditoría de planes y tareas en audit_log.

create table if not exists public.retro_plantillas (
  id bigserial primary key,
  company_id text not null default public.app_empresa_actual(),
  tipo text not null check (tipo in ('apertura', 'adquisicion', 'traspaso')),
  orden int not null default 0,
  tarea text not null,
  departamento text not null,
  responsable_email text,
  dias int not null default 0,           -- respecto a la fecha objetivo (negativo = antes)
  nota text,
  updated_at timestamptz not null default now()
);
create index if not exists retro_plantillas_tipo_idx on public.retro_plantillas(company_id, tipo, orden);

create table if not exists public.retro_planes (
  id bigserial primary key,
  company_id text not null,
  local_id bigint not null references public.locales(id) on delete cascade,
  tipo text not null check (tipo in ('apertura', 'adquisicion', 'traspaso')),
  nombre text,
  fecha_objetivo date not null,
  owner_email text not null,
  estado text not null default 'activo' check (estado in ('activo', 'cerrado', 'cancelado')),
  created_by text not null default public.me_email(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists retro_planes_local_idx on public.retro_planes(company_id, local_id);

create table if not exists public.retro_tareas (
  id bigserial primary key,
  company_id text not null,
  plan_id bigint not null references public.retro_planes(id) on delete cascade,
  local_id bigint not null references public.locales(id) on delete cascade,
  orden int not null default 0,
  tarea text not null,
  departamento text not null,
  responsable_email text,
  dias int,
  fecha_limite date,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'hecha', 'no_aplica')),
  hecha_at timestamptz,
  hecha_por text,
  nota text,
  updated_at timestamptz not null default now()
);
create index if not exists retro_tareas_plan_idx on public.retro_tareas(plan_id, orden);
create index if not exists retro_tareas_resp_idx on public.retro_tareas(company_id, lower(responsable_email), estado);

-- Nueva sección de permisos.
insert into public.red_permisos(company_id, perfil, seccion, editar) values
  ('provalliance', 'am', 'retroplanning', false),
  ('provalliance', 'works', 'retroplanning', true),
  ('provalliance', 'expansion', 'retroplanning', true)
on conflict do nothing;

create or replace function public.local_secciones(p_id bigint) returns text[]
language sql stable security definer set search_path = public as $$
  select case when is_admin() then array['datos','etapas','codigos','historial','obras','expedientes','deuda','compras','mantenimiento','retroplanning']
    when not local_ve(p_id) then array[]::text[]
    else coalesce((select array_agg(distinct r.seccion) from red_permisos r
      where r.company_id = app_empresa_actual() and r.editar and r.perfil = any (local_perfiles(p_id))), array[]::text[]) end $$;

create or replace function public.retro_puede(p_plan bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from retro_planes p where p.id = p_plan and p.company_id = app_empresa_actual()
    and (is_admin() or lower(p.owner_email) = me_email() or local_puede(p.local_id, 'retroplanning'))) $$;

-- Crear un plan desde la plantilla (las fechas se calculan hacia atrás desde la fecha objetivo).
create or replace function public.retro_crear(p_local bigint, p_tipo text, p_fecha date, p_owner text, p_nombre text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_co text := app_empresa_actual();
begin
  if not (is_admin() or local_puede(p_local, 'retroplanning')) then
    raise exception 'No puedes crear un retroplanning en este local';
  end if;
  if p_fecha is null or coalesce(p_owner, '') = '' then raise exception 'Falta la fecha objetivo o el owner'; end if;
  insert into retro_planes(company_id, local_id, tipo, nombre, fecha_objetivo, owner_email)
  values (v_co, p_local, p_tipo, nullif(p_nombre, ''), p_fecha, lower(p_owner)) returning id into v_id;
  insert into retro_tareas(company_id, plan_id, local_id, orden, tarea, departamento, responsable_email, dias, fecha_limite, nota)
  select v_co, v_id, p_local, t.orden, t.tarea, t.departamento, lower(coalesce(nullif(t.responsable_email, ''), p_owner)), t.dias, p_fecha + t.dias, t.nota
    from retro_plantillas t where t.company_id = v_co and t.tipo = p_tipo order by t.orden;
  return v_id;
end $$;

-- Mover la fecha objetivo: las tareas pendientes que siguen la plantilla se desplazan con ella.
create or replace function public.retro_mover(p_plan bigint, p_fecha date)
returns void language plpgsql security definer set search_path = public as $$
declare v_old date;
begin
  if not retro_puede(p_plan) then raise exception 'No puedes cambiar este retroplanning'; end if;
  select fecha_objetivo into v_old from retro_planes where id = p_plan;
  update retro_planes set fecha_objetivo = p_fecha, updated_at = now() where id = p_plan;
  update retro_tareas set fecha_limite = fecha_limite + (p_fecha - v_old), updated_at = now()
   where plan_id = p_plan and estado in ('pendiente', 'en_curso') and fecha_limite is not null;
end $$;

-- El responsable de una tarea (sin permiso sobre el plan) solo puede cambiar estado y nota.
create or replace function public.retro_tarea_guarda() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if me_email() <> '' and not retro_puede(new.plan_id) then
    if lower(coalesce(old.responsable_email, '')) <> me_email() then raise exception 'Esta tarea no es tuya'; end if;
    if (new.tarea, new.departamento, new.responsable_email, new.fecha_limite, new.orden, new.plan_id, new.local_id)
       is distinct from (old.tarea, old.departamento, old.responsable_email, old.fecha_limite, old.orden, old.plan_id, old.local_id) then
      raise exception 'Solo puedes marcar el estado y anotar en esta tarea';
    end if;
  end if;
  if new.estado = 'hecha' and old.estado is distinct from 'hecha' then new.hecha_at := now(); new.hecha_por := nullif(me_email(), ''); end if;
  if new.estado <> 'hecha' then new.hecha_at := null; new.hecha_por := null; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists retro_tarea_guarda on public.retro_tareas;
create trigger retro_tarea_guarda before update on public.retro_tareas for each row execute function public.retro_tarea_guarda();

-- Aviso al responsable cuando se le asigna una tarea.
create or replace function public.retro_tarea_aviso() returns trigger
language plpgsql security definer set search_path = public as $$
declare l record; p record;
begin
  if new.responsable_email is null or (tg_op = 'UPDATE' and lower(coalesce(old.responsable_email, '')) = lower(new.responsable_email)) then return new; end if;
  select nombre into l from locales where id = new.local_id;
  select tipo into p from retro_planes where id = new.plan_id;
  perform aviso_crear(new.responsable_email, 'peticion', 'Tarea de ' || case p.tipo when 'adquisicion' then 'adquisición' else p.tipo end || ': ' || new.tarea,
    coalesce(l.nombre, 'Local') || coalesce(' · antes del ' || to_char(new.fecha_limite, 'DD/MM/YYYY'), ''),
    './?z=equipo#local-' || new.local_id, coalesce(nullif(me_email(), ''), 'synqalia'), null, null, new.company_id);
  return new;
end $$;
drop trigger if exists retro_tarea_aviso on public.retro_tareas;
create trigger retro_tarea_aviso after insert or update of responsable_email on public.retro_tareas for each row execute function public.retro_tarea_aviso();

-- Auditoría.
create or replace function public.retro_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(company_id, accion, detalle)
  values (coalesce(case when tg_op = 'DELETE' then old.company_id else new.company_id end, 'sistema'),
          'red.' || tg_table_name || '.' || lower(tg_op),
          jsonb_build_object('id', case when tg_op = 'DELETE' then old.id else new.id end, 'por', me_email(),
            'antes', case when tg_op <> 'INSERT' then to_jsonb(old) end,
            'despues', case when tg_op <> 'DELETE' then to_jsonb(new) end));
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists retro_auditar on public.retro_planes;
create trigger retro_auditar after insert or update or delete on public.retro_planes for each row execute function public.retro_auditar();
drop trigger if exists retro_auditar on public.retro_tareas;
create trigger retro_auditar after insert or update or delete on public.retro_tareas for each row execute function public.retro_auditar();
drop trigger if exists retro_auditar on public.retro_plantillas;
create trigger retro_auditar after insert or update or delete on public.retro_plantillas for each row execute function public.retro_auditar();

-- Reglas de acceso.
alter table public.retro_plantillas enable row level security;
alter table public.retro_planes enable row level security;
alter table public.retro_tareas enable row level security;

drop policy if exists rpl_ver on public.retro_plantillas;
create policy rpl_ver on public.retro_plantillas for select to authenticated using (company_id = app_empresa_actual());
drop policy if exists rpl_admin on public.retro_plantillas;
create policy rpl_admin on public.retro_plantillas for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

drop policy if exists rp_ver on public.retro_planes;
create policy rp_ver on public.retro_planes for select to authenticated
  using (company_id = app_empresa_actual() and (local_ve(local_id) or lower(owner_email) = me_email()
    or exists (select 1 from retro_tareas t where t.plan_id = retro_planes.id and lower(t.responsable_email) = me_email())));
drop policy if exists rp_editar on public.retro_planes;
create policy rp_editar on public.retro_planes for update to authenticated
  using (company_id = app_empresa_actual() and retro_puede(id)) with check (company_id = app_empresa_actual());
drop policy if exists rp_borrar on public.retro_planes;
create policy rp_borrar on public.retro_planes for delete to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or lower(owner_email) = me_email()));

drop policy if exists rt_ver on public.retro_tareas;
create policy rt_ver on public.retro_tareas for select to authenticated
  using (company_id = app_empresa_actual() and (local_ve(local_id) or lower(responsable_email) = me_email() or retro_puede(plan_id)));
drop policy if exists rt_alta on public.retro_tareas;
create policy rt_alta on public.retro_tareas for insert to authenticated
  with check (company_id = app_empresa_actual() and retro_puede(plan_id));
drop policy if exists rt_editar on public.retro_tareas;
create policy rt_editar on public.retro_tareas for update to authenticated
  using (company_id = app_empresa_actual() and (retro_puede(plan_id) or lower(responsable_email) = me_email()))
  with check (company_id = app_empresa_actual());
drop policy if exists rt_borrar on public.retro_tareas;
create policy rt_borrar on public.retro_tareas for delete to authenticated
  using (company_id = app_empresa_actual() and retro_puede(plan_id));

grant select, insert, update, delete on public.retro_plantillas, public.retro_planes, public.retro_tareas to authenticated;
grant usage, select on sequence public.retro_plantillas_id_seq, public.retro_planes_id_seq, public.retro_tareas_id_seq to authenticated;
grant execute on function public.retro_crear(bigint, text, date, text, text), public.retro_mover(bigint, date), public.retro_puede(bigint) to authenticated;

-- Borrador de plantillas (solo si aún no hay ninguna). Jaime lo sustituirá por su lista.
insert into public.retro_plantillas(company_id, tipo, orden, tarea, departamento, dias)
select 'provalliance', v.tipo, v.orden, v.tarea, v.dep, v.dias from (values
  ('apertura', 10, 'Estudio de viabilidad aprobado en Xima', 'Expansión', -150),
  ('apertura', 20, 'Firma del contrato de arrendamiento', 'Expansión', -120),
  ('apertura', 30, 'Proyecto y planos del local', 'Obras', -110),
  ('apertura', 40, 'Licencia de obra solicitada', 'Obras', -105),
  ('apertura', 50, 'Presupuestos de obra aprobados', 'Obras', -90),
  ('apertura', 60, 'Inicio de obra', 'Obras', -60),
  ('apertura', 70, 'Alta de códigos (X3, Maxneo) y cuentas', 'Financiero', -45),
  ('apertura', 80, 'Selección del equipo del salón', 'RRHH', -45),
  ('apertura', 90, 'Alta en proveedores (L''Oréal, Wella, GHD, central de compras)', 'Compras', -30),
  ('apertura', 100, 'Plan de marketing de apertura', 'Marketing', -30),
  ('apertura', 110, 'Sistemas: TPV, Maxneo, línea y wifi', 'Sistemas', -20),
  ('apertura', 120, 'Formación del equipo', 'RRHH', -15),
  ('apertura', 130, 'Pedido de producto inicial', 'Área manager', -10),
  ('apertura', 140, 'Fin de obra y entrega de llaves', 'Obras', -7),
  ('apertura', 150, 'Licencia de actividad o comunicación previa', 'Legal', -5),
  ('apertura', 160, 'Apertura del salón', 'Área manager', 0),
  ('apertura', 170, 'Revisión a los 30 días', 'Área manager', 30),
  ('adquisicion', 10, 'Documentación del vendedor recibida', 'Expansión', -90),
  ('adquisicion', 20, 'Estudio de viabilidad en Xima', 'Expansión', -75),
  ('adquisicion', 30, 'Revisión legal y laboral (due diligence)', 'Legal', -60),
  ('adquisicion', 40, 'Revisión financiera (cuentas y deuda)', 'Financiero', -60),
  ('adquisicion', 50, 'Oferta y carta de intenciones', 'Expansión', -50),
  ('adquisicion', 60, 'Aprobación de dirección', 'Dirección', -40),
  ('adquisicion', 70, 'Contrato de compraventa y subrogación del alquiler', 'Legal', -15),
  ('adquisicion', 80, 'Subrogación de la plantilla', 'RRHH', -10),
  ('adquisicion', 90, 'Cambio de titular de suministros y códigos', 'Financiero', -5),
  ('adquisicion', 100, 'Firma y toma de posesión', 'Expansión', 0),
  ('adquisicion', 110, 'Alta en sistemas (Maxneo, TPV)', 'Sistemas', 3),
  ('adquisicion', 120, 'Primera visita del área manager', 'Área manager', 7),
  ('adquisicion', 130, 'Plan de restyling u obra si procede', 'Obras', 30),
  ('traspaso', 10, 'Acuerdo de traspaso entre las partes', 'Franquicias', -60),
  ('traspaso', 20, 'Validación del nuevo franquiciado', 'Franquicias', -45),
  ('traspaso', 30, 'Deuda del saliente liquidada o garantizada', 'Financiero', -30),
  ('traspaso', 40, 'Contrato de franquicia nuevo', 'Legal', -20),
  ('traspaso', 50, 'Cesión del contrato de alquiler', 'Legal', -15),
  ('traspaso', 60, 'Formación del nuevo franquiciado', 'Franquicias', -10),
  ('traspaso', 70, 'Cambio de códigos y tercero X3', 'Financiero', -5),
  ('traspaso', 80, 'Firma del traspaso', 'Franquicias', 0),
  ('traspaso', 90, 'Nueva etapa en la ficha del local', 'Área manager', 0),
  ('traspaso', 100, 'Primera visita del área manager', 'Área manager', 15)
) as v(tipo, orden, tarea, dep, dias)
where not exists (select 1 from public.retro_plantillas where company_id = 'provalliance');
