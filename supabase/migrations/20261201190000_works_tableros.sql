-- Works con la estructura de Olga: tres tableros (Obras, Mantenimiento, Clima) con los grupos
-- Nueva, Pendiente, En proceso, Estancado y «Finalizado AAAA» (uno por año, que se queda como histórico).
-- La aprobación ya no mueve de grupo; las facturas de proveedor van en la ficha (items.data.facturas)
-- y cada cambio en ellas queda en audit_log. El cierre de año solo guarda una foto, no mueve nada.
-- SQL estándar de PostgreSQL.

-- Decidir una aprobación (solo administrador). Aprobar fija el importe y el año de presupuesto;
-- posponer o rechazar deja la ficha en «Estancado» con el motivo.
create or replace function public.obra_decidir(p_item bigint, p_decision text, p_nota text default null)
returns public.items
language plpgsql security definer set search_path = public as $$
declare it items; ap jsonb; imp numeric; extra jsonb := '{}'::jsonb; grp text;
begin
  if not public.is_admin() then raise exception 'solo un administrador puede decidir'; end if;
  if p_decision not in ('aprobada','otra_oferta','pospuesta','rechazada') then raise exception 'decisión no válida'; end if;
  select * into it from items where id = p_item for update;
  if not found or not public.can_space(public.board_space(it.board_id)) then raise exception 'sin acceso'; end if;
  imp := coalesce(nullif(it.data->'aprobacion'->>'importe','')::numeric, nullif(it.data->>'presupuesto_total','')::numeric);
  ap := coalesce(it.data->'aprobacion','{}'::jsonb) || jsonb_build_object(
          'estado', p_decision, 'nota', p_nota, 'decidida_por', public.me_email(), 'decidida_at', now());
  grp := it.group_id;
  if p_decision = 'aprobada' then
    extra := jsonb_build_object('importe_aprobado', imp)
          || case when it.data ? 'anio_presupuesto' then '{}'::jsonb
                  else jsonb_build_object('anio_presupuesto', extract(year from now())::int) end;
  elsif p_decision in ('pospuesta','rechazada') then
    grp := 'estancado';
    extra := jsonb_build_object('motivo_parada',
               case when p_decision = 'rechazada' then 'No se ejecuta' || coalesce(': ' || nullif(p_nota,''), '')
                    else coalesce(nullif(p_nota,''), 'Pospuesta en la aprobación') end);
  end if;
  update items set group_id = grp,
    data = data || jsonb_build_object('aprobacion', ap) || extra,
    updated_by = public.me_email()
  where id = p_item returning * into it;
  insert into audit_log(company_id, accion, detalle)
    values (public.app_empresa_actual(), 'obra_' || p_decision,
            jsonb_build_object('item', p_item, 'nombre', it.name, 'importe', imp, 'nota', p_nota, 'por', public.me_email()));
  return it;
end $$;

-- Nadie fuera de un administrador marca una decisión ni fija el importe aprobado a mano.
create or replace function public.obra_guarda_aprobacion() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.me_email(), '') = '' or public.is_admin() then return new; end if;
  if coalesce(new.data->'aprobacion'->>'estado','') is distinct from coalesce(old.data->'aprobacion'->>'estado','')
     and coalesce(new.data->'aprobacion'->>'estado','') not in ('', 'pedida') then
    raise exception 'La decisión sobre una obra solo la toma un administrador';
  end if;
  if (new.data->'importe_aprobado') is distinct from (old.data->'importe_aprobado') then
    raise exception 'El importe aprobado solo lo fija la aprobación';
  end if;
  return new;
end $$;

-- Auditoría de facturas de proveedor: cada cambio queda con quién, cuándo, antes y después.
create or replace function public.items_audit_facturas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.data ? 'facturas' then
      insert into audit_log(company_id, accion, detalle)
      values (coalesce(public.app_empresa_actual(), nullif(current_setting('app.company_id', true), ''), 'sistema'), 'facturas_proveedor', jsonb_build_object('item', new.id, 'nombre', new.name, 'por', public.me_email(), 'antes', null, 'despues', new.data->'facturas'));
    end if;
  elsif (old.data->'facturas') is distinct from (new.data->'facturas') then
    insert into audit_log(company_id, accion, detalle)
    values (coalesce(public.app_empresa_actual(), nullif(current_setting('app.company_id', true), ''), 'sistema'), 'facturas_proveedor', jsonb_build_object('item', new.id, 'nombre', new.name, 'por', public.me_email(), 'antes', old.data->'facturas', 'despues', new.data->'facturas'));
  end if;
  return new;
end $$;
drop trigger if exists items_audit_facturas on public.items;
create trigger items_audit_facturas after insert or update on public.items
  for each row execute function public.items_audit_facturas();

-- Foto del cierre de un año (solo administrador; una por año y grupo). No mueve fichas.
alter table public.obras_cierres alter column destino drop not null;
drop function if exists public.obras_cerrar_anio(text, text);
create or replace function public.obras_foto_anio(p_space text, p_anio int)
returns public.obras_cierres
language plpgsql security definer set search_path = public as $$
declare r obras_cierres; fotos jsonb; resumen jsonb; pres jsonb;
begin
  if not public.is_admin() then raise exception 'Solo un administrador puede guardar el cierre'; end if;
  if exists (select 1 from obras_cierres where space_id = p_space and anio = p_anio and company_id = public.app_empresa_actual()) then
    raise exception 'El cierre de % ya está guardado', p_anio; end if;
  with fichas as (
    select i.*, (select coalesce(sum(nullif(f->>'importe','')::numeric), 0) from jsonb_array_elements(coalesce(i.data->'facturas','[]'::jsonb)) f
                  where f ? 'validada_at' and not f ? 'pagada_at') + coalesce(case when i.data ? 'facturas' then 0 else nullif(i.data->>'pendiente_de_pago','')::numeric end, 0) sin_pagar
      from items i join boards b on b.id = i.board_id
     where b.space_id = p_space and b.settings->>'tipo' in ('obras','mantenimiento','clima') and i.parent_id is null)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'board', board_id, 'fase', group_id, 'nombre', name, 'salon', data->'salon', 'quien_paga', data->'quien_paga',
           'presupuesto', data->'presupuesto_total', 'aprobado', data->'importe_aprobado', 'coste_real', data->'coste_real',
           'pendiente_pago', nullif(sin_pagar, 0), 'facturas', data->'facturas') order by board_id, group_id, position), '[]'::jsonb),
         jsonb_build_object(
           'fases', (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from (
                      select board_id || ':' || group_id k, jsonb_build_object('n', count(*), 'importe',
                             sum(coalesce(nullif(data->>'coste_real','')::numeric, nullif(data->>'importe_aprobado','')::numeric, nullif(data->>'presupuesto_total','')::numeric, 0))) v
                        from fichas group by board_id, group_id) t),
           'pendiente_pago', coalesce(sum(sin_pagar), 0))
    into fotos, resumen from fichas;
  select to_jsonb(o) into pres from obras_presupuestos o where o.space_id = p_space and o.anio = p_anio and o.company_id = public.app_empresa_actual();
  resumen := resumen || jsonb_build_object('presupuesto', pres,
               'partidas', (select coalesce(sum(importe), 0) from obras_partidas where presupuesto_id = (pres->>'id')::bigint));
  insert into obras_cierres(company_id, space_id, destino, anio, cerrado_por, resumen, obras)
  values (public.app_empresa_actual(), p_space, null, p_anio, public.me_email(), resumen, fotos)
  returning * into r;
  insert into audit_log(company_id, accion, detalle)
    values (r.company_id, 'obras_cierre_anio', jsonb_build_object('grupo', p_space, 'anio', p_anio, 'fichas', jsonb_array_length(fotos), 'por', public.me_email()));
  return r;
end $$;
grant execute on function public.obras_foto_anio(text, int) to authenticated;
