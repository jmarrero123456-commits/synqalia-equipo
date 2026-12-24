-- Las acciones de un seguimiento aparecen en Tareas de la persona responsable (Jaime, 24/12/2026).
--  * La tarea se crea al guardar la acción, también cuando uno se la asigna a sí mismo. Si la persona aún no ha entrado
--    nunca, la recibe en su primera entrada (task_pending).
--  * Marcarla hecha o reabrirla en un sitio lo cambia en el otro. Cambiar el responsable mueve la tarea.
--  * Aplazar o borrar la tarea en la lista personal no cambia la acción del salón: su fecha límite es la acordada.
-- SQL estándar: no depende de funciones propias de Supabase, salvo auth.users para localizar a la persona (como assign_task).

create or replace function public.accion_tarea_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare did text := 'acc-' || coalesce(new.id, old.id); v_uid uuid; v_mail text; v_local text; doc jsonb; cambio jsonb;
begin
  -- sin acción, descartada o con otro responsable: se quita la tarea abierta de quien la tenía
  if tg_op <> 'INSERT' and old.responsable_email is not null
     and (tg_op = 'DELETE' or new.estado = 'descartada' or lower(new.responsable_email) is distinct from lower(old.responsable_email)) then
    delete from personal_docs where col = 'tareas' and id = did and coalesce(data->>'estado', '') <> 'hecha'
      and owner in (select u.id from auth.users u where lower(u.email) = lower(old.responsable_email));
    delete from task_pending where id = did and to_email = lower(old.responsable_email);
  end if;
  if tg_op = 'DELETE' then return null; end if;
  if new.estado = 'descartada' or coalesce(new.responsable_email, '') = '' then return null; end if;

  -- solo personas de la misma empresa
  select lower(m.email) into v_mail from members m where lower(m.email) = lower(new.responsable_email) and m.company_id = new.company_id limit 1;
  if v_mail is null then return null; end if;
  select u.id into v_uid from auth.users u where lower(u.email) = v_mail limit 1;
  select l.nombre into v_local from locales l where l.id = new.local_id and l.company_id = new.company_id;

  if tg_op = 'UPDATE' and lower(new.responsable_email) is not distinct from lower(old.responsable_email) and old.estado <> 'descartada' then
    cambio := '{}'::jsonb;
    if new.texto is distinct from old.texto then cambio := cambio || jsonb_build_object('titulo', concat_ws(': ', v_local, new.texto)); end if;
    if new.fecha_limite is distinct from old.fecha_limite then cambio := cambio || jsonb_build_object('vence', new.fecha_limite); end if;
    if new.estado is distinct from old.estado then cambio := cambio || jsonb_build_object('estado', new.estado, 'hecha', case when new.estado = 'hecha' then coalesce(new.hecha_at, now()) end); end if;
    if cambio = '{}'::jsonb then return null; end if;
    update personal_docs set data = data || cambio where owner = v_uid and col = 'tareas' and id = did and not data @> cambio
      -- si el cambio de estado viene de la propia tarea, ya está puesto
      and not (cambio - 'estado' - 'hecha' = '{}'::jsonb and data->>'estado' = cambio->>'estado');
    update task_pending set data = data || cambio where to_email = v_mail and id = did;
    return null;
  end if;

  if new.estado <> 'pendiente' then return null; end if;
  doc := jsonb_build_object('titulo', concat_ws(': ', v_local, new.texto), 'detalle', 'Acción del seguimiento del salón.',
    'empresa', 'Provalliance', 'prioridad', 'Media', 'vence', new.fecha_limite, 'estado', 'pendiente', 'hecha', null,
    'origen', 'seguimiento', 'espera', 'mia', 'creada', new.created_at,
    'persona', case when lower(new.created_by) <> v_mail and new.created_by like '%@%' then com_nombre(new.created_by) end,
    'accionId', new.id, 'enlace', './?z=equipo#local-' || new.local_id || coalesce('-c' || new.visita_id, ''));
  if v_uid is not null then
    insert into personal_docs(owner, col, id, data) values (v_uid, 'tareas', did, doc)
      on conflict (owner, col, id) do update set data = excluded.data;
  else
    insert into task_pending(to_email, id, data) values (v_mail, did, doc)
      on conflict (to_email, id) do update set data = excluded.data;
  end if;
  return null;
end $$;
revoke all on function public.accion_tarea_trg() from public, anon, authenticated;

drop trigger if exists accion_tarea on public.local_acciones;
create trigger accion_tarea after insert or update or delete on public.local_acciones for each row execute function public.accion_tarea_trg();

-- De la tarea al seguimiento: hecha o reabierta. Solo si la tarea es de quien figura como responsable de esa acción:
-- el contenido de una tarea personal lo puede escribir su dueño, así que no basta con el número de acción.
create or replace function public.tarea_accion_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text := case when new.data->>'estado' = 'hecha' then 'hecha' else 'pendiente' end;
begin
  if new.data->>'estado' is not distinct from old.data->>'estado' or new.id !~ '^acc-\d{1,18}$' then return null; end if;
  update local_acciones a set estado = v, hecha_at = case when v = 'hecha' then now() end
   where a.id = substr(new.id, 5)::bigint and a.estado in ('pendiente', 'hecha') and a.estado <> v
     and exists (select 1 from auth.users u join members m on lower(m.email) = lower(u.email)
                  where u.id = new.owner and lower(u.email) = lower(a.responsable_email) and m.company_id = a.company_id);
  return null;
end $$;
revoke all on function public.tarea_accion_trg() from public, anon, authenticated;

drop trigger if exists tarea_accion on public.personal_docs;
create trigger tarea_accion after update on public.personal_docs for each row
  when (new.col = 'tareas' and new.id like 'acc-%') execute function public.tarea_accion_trg();

-- Las acciones que ya estaban pendientes también pasan a Tareas de su responsable
with p as (
  select a.*, lower(m.email) mail, l.nombre local,
    (select u.id from auth.users u where lower(u.email) = lower(m.email) limit 1) uid
  from local_acciones a join members m on m.company_id = a.company_id and lower(m.email) = lower(a.responsable_email)
  join locales l on l.id = a.local_id and l.company_id = a.company_id
  where a.estado = 'pendiente'),
d as (
  select p.uid, p.mail, 'acc-' || p.id did, jsonb_build_object('titulo', concat_ws(': ', p.local, p.texto), 'detalle', 'Acción del seguimiento del salón.',
    'empresa', 'Provalliance', 'prioridad', 'Media', 'vence', p.fecha_limite, 'estado', 'pendiente', 'hecha', null,
    'origen', 'seguimiento', 'espera', 'mia', 'creada', p.created_at,
    'persona', case when lower(p.created_by) <> p.mail and p.created_by like '%@%' then com_nombre(p.created_by) end,
    'accionId', p.id, 'enlace', './?z=equipo#local-' || p.local_id || coalesce('-c' || p.visita_id, '')) doc from p),
x as (insert into personal_docs(owner, col, id, data) select uid, 'tareas', did, doc from d where uid is not null on conflict (owner, col, id) do nothing)
insert into task_pending(to_email, id, data) select mail, did, doc from d where uid is null on conflict (to_email, id) do nothing;
