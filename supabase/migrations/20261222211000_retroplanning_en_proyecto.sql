-- Retroplanning dentro de cada proyecto (Jaime, 22/12/2026): deja de ser una pestaña de los grupos. El plan se crea
-- desde la ficha del proyecto, la operación o la obra (items) y sigue unido a su local, que decide quién lo ve.
alter table public.retro_planes add column if not exists item_id bigint references public.items(id) on delete set null;
create index if not exists retro_planes_item_idx on public.retro_planes(company_id, item_id);

drop function if exists public.retro_crear(bigint, text, date, text, text);
create function public.retro_crear(p_local bigint, p_tipo text, p_fecha date, p_owner text, p_nombre text default null, p_item bigint default null)
 returns bigint language plpgsql security definer set search_path to 'public'
as $function$
declare v_id bigint; v_co text := app_empresa_actual();
begin
  if not (is_admin() or local_puede(p_local, 'retroplanning')) then
    raise exception 'No puedes crear un retroplanning en este local';
  end if;
  if p_fecha is null or coalesce(p_owner, '') = '' then raise exception 'Falta la fecha objetivo o el owner'; end if;
  if not exists (select 1 from locales l where l.id = p_local and l.company_id = v_co) then raise exception 'Local no encontrado'; end if;
  if p_item is not null and not exists (
    select 1 from items i join boards b on b.id = i.board_id join spaces s on s.id = b.space_id
     where i.id = p_item and s.company_id = v_co and can_space(b.space_id)
       and p_local::text in (i.data->>'local_id', i.data->>'salon')) then
    raise exception 'El proyecto no es de este local';
  end if;
  insert into retro_planes(company_id, local_id, item_id, tipo, nombre, fecha_objetivo, owner_email)
  values (v_co, p_local, p_item, p_tipo, nullif(p_nombre, ''), p_fecha, lower(p_owner)) returning id into v_id;
  insert into retro_tareas(company_id, plan_id, local_id, orden, tarea, departamento, responsable_email, dias, fecha_limite, nota)
  select v_co, v_id, p_local, t.orden, t.tarea, t.departamento, lower(coalesce(nullif(t.responsable_email, ''), p_owner)), t.dias, p_fecha + t.dias, t.nota
    from retro_plantillas t where t.company_id = v_co and t.tipo = p_tipo order by t.orden;
  return v_id;
end $function$;
revoke all on function public.retro_crear(bigint, text, date, text, text, bigint) from public, anon;
grant execute on function public.retro_crear(bigint, text, date, text, text, bigint) to authenticated;
