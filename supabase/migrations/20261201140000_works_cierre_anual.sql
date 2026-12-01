-- Works por años: cada año es un grupo de trabajo (Works 26, Works 27…) con sus tableros de obras y mantenimiento
-- y su presupuesto. El cierre de año guarda una foto de cómo quedó a 31/12 y pasa lo que sigue abierto al año siguiente.
-- SQL estándar de PostgreSQL; solo un administrador puede cerrar; queda en audit_log.

create table if not exists public.obras_cierres (
  id          bigserial primary key,
  company_id  text not null default public.app_empresa_actual(),
  space_id    text not null,          -- grupo que se cierra (p. ej. works)
  destino     text not null,          -- grupo al que pasan las obras abiertas (p. ej. works-27)
  anio        integer not null,
  cerrado_por text,
  cerrado_at  timestamptz not null default now(),
  resumen     jsonb not null,         -- totales y fases a la fecha de cierre
  obras       jsonb not null,         -- fichas tal como estaban (id, tablero, fase, nombre, importes)
  unique (company_id, space_id, anio)
);
alter table public.obras_cierres enable row level security;
drop policy if exists obras_cierres_ver on public.obras_cierres;
create policy obras_cierres_ver on public.obras_cierres for select
  using (company_id = public.app_empresa_actual() and public.can_space(space_id));
-- Se escribe solo desde obras_cerrar_anio.

create or replace function public.obras_cerrar_anio(p_origen text, p_destino text)
returns public.obras_cierres
language plpgsql security definer set search_path = public as $$
declare
  y int; r obras_cierres; ob_o bigint; ob_d bigint; mn_o bigint; mn_d bigint;
  fotos jsonb; resumen jsonb; pres jsonb; movidas int := 0; n int;
begin
  if not public.is_admin() then raise exception 'Solo un administrador puede cerrar el año'; end if;
  select (settings->>'anio')::int into y from spaces where id = p_origen;
  if y is null then raise exception 'El grupo % no tiene año', p_origen; end if;
  if exists (select 1 from obras_cierres where space_id = p_origen and anio = y and company_id = public.app_empresa_actual()) then
    raise exception 'El año % de este grupo ya está cerrado', y; end if;
  select id into ob_o from boards where space_id = p_origen and settings->>'tipo' = 'obras' order by sort limit 1;
  select id into ob_d from boards where space_id = p_destino and settings->>'tipo' = 'obras' order by sort limit 1;
  select id into mn_o from boards where space_id = p_origen and settings->>'tipo' = 'mantenimiento' order by sort limit 1;
  select id into mn_d from boards where space_id = p_destino and settings->>'tipo' = 'mantenimiento' order by sort limit 1;
  if ob_o is null or ob_d is null then raise exception 'Falta el tablero de obras en uno de los grupos'; end if;

  -- foto de todas las fichas de los tableros del grupo
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', i.id, 'board', i.board_id, 'fase', i.group_id, 'nombre', i.name,
           'salon', i.data->'salon', 'quien_paga', i.data->'quien_paga',
           'presupuesto', i.data->'presupuesto_total', 'aprobado', i.data->'importe_aprobado',
           'coste_real', i.data->'coste_real', 'pendiente_pago', i.data->'pendiente_de_pago') order by i.board_id, i.group_id, i.position), '[]'::jsonb)
    into fotos
    from items i join boards b on b.id = i.board_id
   where b.space_id = p_origen and i.parent_id is null;

  select to_jsonb(o) into pres from obras_presupuestos o where o.space_id = p_origen and o.anio = y and o.company_id = public.app_empresa_actual();
  select jsonb_build_object(
      'fases', (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from (
                  select i.board_id || ':' || i.group_id k,
                         jsonb_build_object('n', count(*), 'importe', sum(coalesce(nullif(i.data->>'coste_real','')::numeric, nullif(i.data->>'importe_aprobado','')::numeric, nullif(i.data->>'presupuesto_total','')::numeric, 0))) v
                    from items i join boards b on b.id = i.board_id
                   where b.space_id = p_origen and i.parent_id is null
                   group by i.board_id, i.group_id) t),
      'pendiente_pago', (select coalesce(sum(nullif(i.data->>'pendiente_de_pago','')::numeric), 0) from items i join boards b on b.id = i.board_id where b.space_id = p_origen and i.parent_id is null),
      'presupuesto', pres,
      'partidas', (select coalesce(sum(importe), 0) from obras_partidas where presupuesto_id = (pres->>'id')::bigint))
    into resumen;

  -- lo que sigue abierto pasa al año siguiente (con subtareas, comentarios e historial)
  with abiertas as (
    select i.id, case when i.board_id = ob_o then ob_d else mn_d end destino
      from items i join boards b on b.id = i.board_id
     where i.parent_id is null and i.board_id in (ob_o, mn_o)
       and (i.board_id = ob_o or mn_d is not null)
       and not exists (select 1 from jsonb_array_elements(b.groups) g where g->>'id' = i.group_id and (g->>'closed')::boolean)
  ), mov as (
    -- las obras ya aprobadas siguen contando contra el presupuesto del año en que se aprobaron
    update items set board_id = a.destino,
      data = case when items.group_id in ('aprobada', 'en_ejecucion', 'cierre_economico') and not (items.data ? 'anio_presupuesto')
                  then items.data || jsonb_build_object('anio_presupuesto', y) else items.data end
      from abiertas a where items.id = a.id returning items.id
  ) select count(*) into movidas from mov;
  update items s set board_id = p.board_id from items p where s.parent_id = p.id and s.board_id <> p.board_id and p.board_id in (ob_d, mn_d);
  get diagnostics n = row_count;

  -- «Pedir obra» desde Expansión pasa a crear las obras en el tablero del año nuevo
  update boards set settings = jsonb_set(settings, '{obras}', to_jsonb(ob_d)) where (settings->>'obras') = ob_o::text;
  update spaces set settings = settings || jsonb_build_object('cerrado', true, 'cerrado_at', now()) where id = p_origen;

  insert into obras_cierres(company_id, space_id, destino, anio, cerrado_por, resumen, obras)
  values (public.app_empresa_actual(), p_origen, p_destino, y, public.me_email(), resumen || jsonb_build_object('movidas', movidas), fotos)
  returning * into r;
  insert into audit_log(company_id, accion, detalle)
    values (r.company_id, 'obras_cierre_anio', jsonb_build_object('grupo', p_origen, 'destino', p_destino, 'anio', y, 'movidas', movidas, 'subtareas', n, 'por', public.me_email()));
  return r;
end $$;
grant execute on function public.obras_cerrar_anio(text, text) to authenticated;
