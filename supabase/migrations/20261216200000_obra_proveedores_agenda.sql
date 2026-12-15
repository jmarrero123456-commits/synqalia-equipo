-- Xima · Control de obra: buscar la subcontrata en la Agenda (Empresas) y darla de alta si no está — 16/12/2026
-- Quien usa Xima no siempre tiene acceso al espacio Agenda, así que la búsqueda y el alta van por funciones que solo
-- devuelven/escriben lo necesario (nombre, CIF, contacto) del tablero «Empresas» del espacio «agenda».
-- PostgreSQL estándar. (El espacio Equipo aún no lleva company_id por fila; cuando lo lleve, se filtra aquí también.)

create or replace function public.obra_agenda_tablero() returns bigint
language sql stable security definer set search_path = public as $$
  select id from boards where space_id = 'agenda' and name = 'Empresas' order by id limit 1
$$;
revoke execute on function public.obra_agenda_tablero() from public, anon, authenticated;

create or replace function public.obra_proveedores()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b bigint := public.obra_agenda_tablero();
begin
  if not public.xima_puede() then raise exception 'Sin permiso de Xima'; end if;
  if b is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'nombre', i.name, 'tipo', i.data->>'tipo', 'cif', i.data->>'cif',
            'email', i.data->>'email', 'telefono', i.data->>'telefono', 'ciudad', i.data->>'ciudad')
            order by (i.data->>'tipo' = 'Proveedor de obra') desc, i.name)
          from items i where i.board_id = b and i.parent_id is null), '[]'::jsonb);
end $$;

create or replace function public.obra_proveedor_crear(p_nombre text, p_cif text, p_email text, p_telefono text, p_ciudad text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b bigint := public.obra_agenda_tablero(); r items; dup bigint;
begin
  if not public.xima_puede() then raise exception 'Sin permiso de Xima'; end if;
  if b is null then raise exception 'No hay tablero de Empresas en la Agenda'; end if;
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Falta el nombre'; end if;
  select id into dup from items where board_id = b and parent_id is null
     and (lower(name) = lower(trim(p_nombre)) or (coalesce(trim(p_cif), '') <> '' and upper(data->>'cif') = upper(trim(p_cif)))) limit 1;
  if dup is not null then raise exception 'Ya está en la Agenda'; end if;
  insert into items (board_id, group_id, name, data, position, updated_by)
  values (b, 'proveedor_de_obra', trim(p_nombre),
          jsonb_strip_nulls(jsonb_build_object('tipo', 'Proveedor de obra', 'cif', nullif(upper(trim(p_cif)), ''), 'email', nullif(lower(trim(p_email)), ''),
                                               'telefono', nullif(trim(p_telefono), ''), 'ciudad', nullif(trim(p_ciudad), ''),
                                               'notas', 'Alta desde Xima (presupuesto de obra) por ' || coalesce(public.app_usuario_actual(), '?'))),
          coalesce((select max(position) + 1 from items where board_id = b), 0), public.app_usuario_actual())
  returning * into r;
  insert into audit_log (company_id, owner, accion, detalle)
  values (public.app_empresa_actual(), auth.uid(), 'agenda.empresa.alta_desde_xima', jsonb_build_object('item', r.id, 'nombre', r.name, 'por', public.app_usuario_actual()));
  return jsonb_build_object('id', r.id, 'nombre', r.name, 'tipo', 'Proveedor de obra', 'cif', r.data->>'cif', 'email', r.data->>'email', 'telefono', r.data->>'telefono');
end $$;

grant execute on function public.obra_proveedores() to authenticated;
grant execute on function public.obra_proveedor_crear(text, text, text, text, text) to authenticated;
