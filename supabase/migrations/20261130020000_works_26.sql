-- Synqalia · Works 26: Obras por fases, Mantenimiento aparte, enlace con Operaciones de Expansión — 30/11/2026
-- Datos (30/11): espacio «Works 26»; tablero 1 → «Obras 26» con fases (Por presupuestar, Presupuesto aprobado, En obra,
-- Pendiente de pago, Stand by, Finalizada, Finalizada 2025), columnas Tipo/Origen/Operación; mantenimientos a «Mantenimiento 26»;
-- Operaciones 26 con settings.obras = 1. Copia previa en backup_borrados.
-- PostgreSQL estándar.

-- 1) Ver (sin editar) solo las fichas enlazadas entre grupos de trabajo:
--    quien ve una obra ve la operación que enlaza, y quien ve la operación ve sus obras.
create or replace function public.item_enlace_visible(i_id bigint, i_data jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select
    -- es una obra (u otra ficha) que enlaza una operación que puedo ver
    (coalesce(i_data->>'operacion', '') <> '' and exists (
       select 1 from items o where o.id = (i_data->>'operacion')::bigint and can_space(board_space(o.board_id))))
    -- es una operación enlazada desde una obra que puedo ver
    or exists (select 1 from items w where w.data->>'operacion' = i_id::text and can_space(board_space(w.board_id)))
$$;

create or replace function public.board_enlace_visible(b_id bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from items i where i.board_id = b_id and i.parent_id is null and public.item_enlace_visible(i.id, i.data))
$$;

drop policy if exists items_enlace_read on public.items;
create policy items_enlace_read on public.items for select using (public.item_enlace_visible(id, data));

drop policy if exists boards_enlace_read on public.boards;
create policy boards_enlace_read on public.boards for select using (public.board_enlace_visible(id));

-- 2) «Pedir obra» desde una operación: crea la obra en el tablero de obras configurado (boards.settings.obras = id),
--    enlazada a la operación. Si ya existe, devuelve la que hay. Lo puede pedir quien trabaja en la operación.
create or replace function public.pedir_obra(p_op bigint) returns bigint
language plpgsql security definer set search_path = public as $$
declare op items; cfg jsonb; ob bigint; nueva bigint; nombre text; tipo text;
begin
  select * into op from items where id = p_op and parent_id is null;
  if op.id is null then raise exception 'La operación no existe'; end if;
  if not can_space(board_space(op.board_id)) then raise exception 'Sin acceso a esta operación'; end if;
  select settings into cfg from boards where id = op.board_id;
  ob := nullif(cfg->>'obras', '')::bigint;
  if ob is null then raise exception 'Este tablero no tiene tablero de obras configurado'; end if;
  select id into nueva from items where board_id = ob and parent_id is null and data->>'operacion' = p_op::text limit 1;
  if nueva is not null then return nueva; end if;
  select name into nombre from items where id = nullif(op.data->>'proyecto', '')::bigint;
  nombre := coalesce(nombre, nullif(op.data->>'titulo', ''), op.name);
  tipo := case when op.data->>'tipo' in ('Apertura', 'Adquisición', 'Traspaso') then 'Apertura' else 'Reforma / Restyling' end;
  insert into items (board_id, group_id, parent_id, name, data, position, updated_by)
  values (ob, 'por_presupuestar', null, nombre,
          jsonb_build_object('operacion', p_op, 'origen', 'Expansión', 'tipo', tipo, 'comentarios', 'Pedida desde ' || op.name),
          coalesce((select min(position) from items where board_id = ob and parent_id is null), 0) - 1, me_email())
  returning id into nueva;
  return nueva;
end $$;
grant execute on function public.pedir_obra(bigint) to authenticated;
