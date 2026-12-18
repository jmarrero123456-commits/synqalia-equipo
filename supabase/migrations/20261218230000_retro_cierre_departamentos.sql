-- Retroplanning (18/12/2026): tipo «cierre» y visibilidad por departamento.
-- Jaime: cada departamento (Obras, Expansión, Salones propios, Franquicias) ve los retroplannings ACTIVOS,
-- su estado y las tareas que le tocan, aunque no vea la ficha del local. Cambiar sigue siendo de quien tiene permiso.

alter table public.retro_plantillas drop constraint if exists retro_plantillas_tipo_check;
alter table public.retro_plantillas add constraint retro_plantillas_tipo_check check (tipo in ('apertura', 'adquisicion', 'traspaso', 'cierre'));
alter table public.retro_planes drop constraint if exists retro_planes_tipo_check;
alter table public.retro_planes add constraint retro_planes_tipo_check check (tipo in ('apertura', 'adquisicion', 'traspaso', 'cierre'));

create or replace function public.retro_departamento() returns boolean
language sql stable security definer set search_path = public as $$
  select can_space('works') or can_space('expansion') or can_space('propios') or can_space('franquicias') $$;
grant execute on function public.retro_departamento() to authenticated;

drop policy if exists rp_ver on public.retro_planes;
create policy rp_ver on public.retro_planes for select to authenticated
  using (company_id = app_empresa_actual() and (local_ve(local_id) or lower(owner_email) = me_email()
    or (estado = 'activo' and retro_departamento())
    or exists (select 1 from retro_tareas t where t.plan_id = retro_planes.id and lower(t.responsable_email) = me_email())));

-- (función aparte para no encadenar las reglas de planes y tareas)
create or replace function public.retro_plan_activo(p_plan bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from retro_planes p where p.id = p_plan and p.estado = 'activo') $$;
grant execute on function public.retro_plan_activo(bigint) to authenticated;

drop policy if exists rt_ver on public.retro_tareas;
create policy rt_ver on public.retro_tareas for select to authenticated
  using (company_id = app_empresa_actual() and (local_ve(local_id) or lower(responsable_email) = me_email() or retro_puede(plan_id)
    or (retro_departamento() and retro_plan_activo(plan_id))));

-- Nombre mínimo del local de un plan activo (para quien ve el plan pero no la ficha).
create or replace function public.retro_locales() returns table (id bigint, nombre text, dni text)
language sql stable security definer set search_path = public as $$
  select l.id, l.nombre, l.dni from locales l
   where l.company_id = app_empresa_actual() and retro_departamento()
     and exists (select 1 from retro_planes p where p.local_id = l.id and p.estado = 'activo') $$;
grant execute on function public.retro_locales() to authenticated;

-- Borrador de plantilla de cierre (solo si no hay ninguna).
insert into public.retro_plantillas(company_id, tipo, orden, tarea, departamento, dias)
select 'provalliance', 'cierre', v.orden, v.tarea, v.dep, v.dias from (values
  (10, 'Decisión de cierre aprobada', 'Dirección', -120),
  (20, 'Preaviso al propietario según contrato', 'Expansión', -90),
  (30, 'Plan para el equipo (traslados o despidos)', 'RRHH', -60),
  (40, 'Comunicación al equipo del salón', 'Área manager', -45),
  (50, 'Aviso a clientes y traslado de citas a salones cercanos', 'Área manager', -30),
  (60, 'Baja de proveedores y último pedido', 'Compras', -30),
  (70, 'Devolución o traslado de stock y mobiliario', 'Área manager', -7),
  (80, 'Baja de suministros, TPV y Maxneo', 'Sistemas', -5),
  (90, 'Desmontaje y estado del local para la entrega', 'Obras', -3),
  (100, 'Último día de apertura', 'Área manager', 0),
  (110, 'Entrega de llaves y acta con el propietario', 'Expansión', 7),
  (120, 'Recuperar la fianza y cerrar cuentas', 'Financiero', 30),
  (130, 'Cerrar la etapa en la ficha del local', 'Área manager', 30)
) as v(orden, tarea, dep, dias)
where not exists (select 1 from public.retro_plantillas where company_id = 'provalliance' and tipo = 'cierre');
