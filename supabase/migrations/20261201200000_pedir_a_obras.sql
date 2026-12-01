-- Expansión pide a Obras (plano, estudio de obra, presupuesto u obra) desde la ficha de un proyecto.
-- La petición entra en Obras › Nueva enlazada al proyecto (data.proyecto). Quien la pide la ve y la
-- comenta desde su proyecto o desde «Peticiones a Obras», sin acceso al resto de Works.
-- SQL estándar de PostgreSQL; queda en audit_log.

create or replace function public.pedir_a_obras(p_item bigint, p_tipo text, p_para date default null, p_nota text default null)
returns public.items
language plpgsql security definer set search_path = public as $$
declare it items; destino bigint; r items; nombre text;
begin
  if p_tipo not in ('Plano','Estudio de obra','Presupuesto','Obra') then raise exception 'Tipo de petición no válido'; end if;
  select * into it from items where id = p_item and parent_id is null;
  if it.id is null then raise exception 'La ficha no existe'; end if;
  if not public.can_space(public.board_space(it.board_id)) then raise exception 'Sin acceso a esta ficha'; end if;
  select nullif(settings->>'pedir_obras','')::bigint into destino from boards where id = it.board_id;
  if destino is null then raise exception 'Desde este tablero no se pueden hacer peticiones a Obras'; end if;
  -- si ya hay una petición abierta del mismo tipo para este proyecto, se devuelve esa
  select * into r from items
   where board_id = destino and parent_id is null and data->>'proyecto' = p_item::text and data->>'peticion' = p_tipo
     and group_id in ('nueva','pendiente','en_proceso','estancado') limit 1;
  if r.id is not null then return r; end if;
  nombre := it.name || ' · ' || p_tipo;
  insert into items (board_id, group_id, parent_id, name, data, position, updated_by)
  values (destino, 'nueva', null, nombre,
          jsonb_strip_nulls(jsonb_build_object('proyecto', p_item, 'origen', 'Expansión', 'peticion', p_tipo,
                             'tipo', case when p_tipo = 'Obra' then 'Apertura' end,
                             'solicitante', jsonb_build_array(public.me_email()), 'fecha_deseada', p_para,
                             'siguiente_paso', 'Revisar petición de Expansión',
                             'comentarios', coalesce(nullif(p_nota,''), 'Pedido desde ' || it.name))),
          coalesce((select min(position) from items where board_id = destino and parent_id is null), 0) - 1, public.me_email())
  returning * into r;
  insert into audit_log(company_id, accion, detalle)
    values (coalesce(public.app_empresa_actual(), 'sistema'), 'pedir_a_obras',
            jsonb_build_object('item', r.id, 'proyecto', p_item, 'tipo', p_tipo, 'por', public.me_email()));
  return r;
end $$;
grant execute on function public.pedir_a_obras(bigint, text, date, text) to authenticated;

-- Fichas enlazadas visibles: además de las operaciones, las peticiones enlazadas a un proyecto.
create or replace function public.items_enlazados_visibles()
returns setof bigint language sql stable security definer set search_path to 'public' as $$
  with mios as (
    select i.id, i.data->>'operacion' as op, i.data->>'proyecto' as pr from items i where i.board_id in (select public.mis_tableros())
  )
  select i.id from items i
   where (coalesce(i.data->>'operacion', '') <> '' and i.data->>'operacion' in (select id::text from mios))
      or (coalesce(i.data->>'proyecto', '') <> '' and i.data->>'proyecto' in (select id::text from mios))
  union
  select (m.op)::bigint from mios m where coalesce(m.op, '') ~ '^[0-9]+$'
  union
  select (m.pr)::bigint from mios m where coalesce(m.pr, '') ~ '^[0-9]+$'
$$;

-- Quien ve una ficha enlazada puede leer y escribir comentarios en ella (no editarla).
drop policy if exists comments_enlace_read on public.comments;
create policy comments_enlace_read on public.comments for select
  using (item_id in (select public.items_enlazados_visibles()));
drop policy if exists comments_enlace_ins on public.comments;
create policy comments_enlace_ins on public.comments for insert
  with check (item_id in (select public.items_enlazados_visibles()) and lower(author_email) = public.me_email());

-- El tablero de una ficha enlazada (operación o proyecto) se puede leer para mostrar la ficha.
create or replace function public.item_enlace_visible(i_id bigint, i_data jsonb)
returns boolean language sql stable security definer cost 10000 set search_path to 'public' as $$
  select
    (coalesce(i_data->>'operacion', '') ~ '^[0-9]+$' and exists (
       select 1 from items o where o.id = (i_data->>'operacion')::bigint and can_space(board_space(o.board_id))))
    or (coalesce(i_data->>'proyecto', '') ~ '^[0-9]+$' and exists (
       select 1 from items p where p.id = (i_data->>'proyecto')::bigint and can_space(board_space(p.board_id))))
    or exists (select 1 from items w
               where (w.data->>'operacion' = i_id::text or w.data->>'proyecto' = i_id::text)
                 and can_space(board_space(w.board_id)))
$$;
