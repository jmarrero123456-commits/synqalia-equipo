-- Equipo tardaba en cargar (~0,4–0,5 s solo en leer las fichas, por página de 1000).
-- Causa: las reglas de lectura de «items» llamaban a funciones de permiso fila a fila
-- (can_space(board_space(board_id)) y, para las fichas enlazadas, un recorrido de toda la tabla por ficha).
-- Ahora el permiso se calcula una vez por consulta: «mis tableros» y «fichas enlazadas visibles».
-- Mismo resultado de permisos (comprobado por usuario: 1020 / 447 / 447 / 573 fichas), ~5–9 ms.
-- SQL estándar de PostgreSQL (portable a RDS).
create index if not exists items_operacion_idx on public.items ((data->>'operacion')) where coalesce(data->>'operacion', '') <> '';
create index if not exists items_board_idx on public.items (board_id);
alter function public.can_space(text) cost 5;
alter function public.board_space(bigint) cost 5;

-- Tableros cuyo espacio puede ver el usuario actual
create or replace function public.mis_tableros()
returns setof bigint language sql stable security definer set search_path to 'public' as $$
  select b.id from boards b where public.can_space(b.space_id)
$$;
grant execute on function public.mis_tableros() to authenticated;

-- Fichas visibles por estar enlazadas (data.operacion) con una ficha que el usuario sí puede ver, en los dos sentidos
create or replace function public.items_enlazados_visibles()
returns setof bigint language sql stable security definer set search_path to 'public' as $$
  with mios as (
    select i.id, i.data->>'operacion' as op from items i where i.board_id in (select public.mis_tableros())
  )
  select i.id from items i
   where coalesce(i.data->>'operacion', '') <> '' and i.data->>'operacion' in (select id::text from mios)
  union
  select (m.op)::bigint from mios m where coalesce(m.op, '') <> '' and m.op ~ '^[0-9]+$'
$$;
grant execute on function public.items_enlazados_visibles() to authenticated;

-- Lectura (la comprobación al escribir de items_all no cambia)
alter policy items_all on public.items using (board_id in (select public.mis_tableros()));
alter policy items_enlace_read on public.items using (id in (select public.items_enlazados_visibles()));

-- item_enlace_visible se mantiene (la usa board_enlace_visible), con la búsqueda por índice
create or replace function public.item_enlace_visible(i_id bigint, i_data jsonb)
returns boolean language sql stable security definer set search_path to 'public' cost 10000 as $$
  select
    (coalesce(i_data->>'operacion', '') <> '' and exists (
       select 1 from items o where o.id = (i_data->>'operacion')::bigint and can_space(board_space(o.board_id))))
    or exists (select 1 from items w
               where coalesce(w.data->>'operacion', '') <> '' and w.data->>'operacion' = i_id::text
                 and can_space(board_space(w.board_id)))
$$;
