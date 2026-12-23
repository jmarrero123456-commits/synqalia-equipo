-- Completar la ficha del franquiciado desde el local (Jaime 22/12/2026): quien lleva el local puede escribir el nombre completo,
-- el CIF, y crear la persona o la empresa cuando falta. El aviso de lo que falta lo calcula la pantalla (franquiciado.js).

-- Igual que antes, y además dice si la empresa es un autónomo (no se le pide CIF: su NIF no se guarda en Empresas)
create or replace function public.local_franquiciado(p_local bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e local_etapas; v_co text := app_empresa_actual();
begin
  if not local_ve(p_local) then raise exception 'No puedes ver este local' using errcode = '42501'; end if;
  select * into e from local_etapas where local_id = p_local and company_id = v_co and hasta is null and modelo = 'franquicia' order by id desc limit 1;
  if e.id is null then return null; end if;
  return jsonb_build_object(
    'persona', (select jsonb_build_object('id', i.id, 'nombre', i.name, 'telefono', i.data->>'telefono', 'email', i.data->>'email', 'cargo', i.data->>'cargo')
                  from items i where i.id = e.franq_persona_id),
    'empresa', (select jsonb_build_object('id', i.id, 'nombre', i.name, 'cif', i.data->>'cif', 'telefono', i.data->>'telefono', 'email', i.data->>'email',
                         'direccion', i.data->>'direccion', 'autonomo', coalesce(i.data->>'notas', '') ilike 'autónomo%')
                  from items i where i.id = e.franq_empresa_id),
    'socios', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'nombre', i.name, 'telefono', i.data->>'telefono', 'email', i.data->>'email') order by i.name), '[]')
                 from items i join boards b on b.id = i.board_id
                where b.space_id = 'agenda' and b.name = 'Personas' and i.parent_id is null
                  and i.data->>'empresa' = e.franq_empresa_id::text and i.id is distinct from e.franq_persona_id),
    'locales', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'nombre', l.nombre, 'marca', l.marca) order by l.nombre), '[]')
                  from locales l where l.company_id = v_co and l.id <> p_local and l.id in (select locales_visibles())
                   and exists (select 1 from local_etapas x where x.local_id = l.id and x.hasta is null
                                and (x.franq_persona_id = e.franq_persona_id or x.franq_empresa_id = e.franq_empresa_id))));
end $$;

-- Teléfono y correo, y ahora también el nombre de la persona y el CIF de la empresa (null = no se toca)
drop function if exists public.local_franquiciado_contacto(bigint, bigint, text, text);
create or replace function public.local_franquiciado_contacto(p_local bigint, p_item bigint, p_telefono text, p_email text,
  p_nombre text default null, p_cif text default null) returns void
language plpgsql security definer set search_path = public as $$
declare e local_etapas; a items; v_mail text := lower(trim(coalesce(p_email, ''))); v_nom text := trim(regexp_replace(p_nombre, '\s+', ' ', 'g'));
  v_cif text := upper(regexp_replace(p_cif, '[\s.-]', '', 'g'));
begin
  if not local_puede(p_local, 'datos') then raise exception 'No puedes cambiar los datos de este local' using errcode = '42501'; end if;
  select * into e from local_etapas where local_id = p_local and company_id = app_empresa_actual() and hasta is null and modelo = 'franquicia' order by id desc limit 1;
  if e.id is null or not (p_item is not distinct from e.franq_persona_id or p_item is not distinct from e.franq_empresa_id
      or exists (select 1 from items i join boards b on b.id = i.board_id where i.id = p_item and b.space_id = 'agenda' and b.name = 'Personas'
                  and e.franq_empresa_id is not null and i.data->>'empresa' = e.franq_empresa_id::text)) then
    raise exception 'Esa ficha no es del franquiciado de este local';
  end if;
  if v_mail <> '' and v_mail !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Revisa el correo'; end if;
  if v_nom = '' then raise exception 'Escribe el nombre'; end if;
  if v_nom is not null and p_item is not distinct from e.franq_empresa_id then raise exception 'El nombre de la empresa se cambia en Empresas'; end if;
  if v_cif is not null and p_item is distinct from e.franq_empresa_id then raise exception 'El CIF va en la empresa'; end if;
  select * into a from items where id = p_item for update;
  update items set name = coalesce(v_nom, name), updated_by = me_email(),
    data = coalesce(data, '{}') || jsonb_build_object('telefono', trim(coalesce(p_telefono, '')), 'email', v_mail)
           || case when v_cif is null then '{}'::jsonb else jsonb_build_object('cif', v_cif) end
   where id = p_item;
  if v_nom is distinct from a.name and v_nom is not null or v_cif is not null and v_cif <> coalesce(a.data->>'cif', '') then
    insert into audit_log(company_id, accion, detalle) values (e.company_id, 'red.franquiciado.completar',
      jsonb_build_object('por', me_email(), 'local', p_local, 'ficha', p_item, 'nombre_antes', a.name, 'cif_antes', a.data->>'cif'));
  end if;
end $$;

-- Crear la persona o la empresa cuando el local no la tiene. Solo si falta: cambiarla por otra sigue siendo de quien cambia etapas.
create or replace function public.local_franquiciado_crear(p_local bigint, p_tablero text, p_nombre text) returns bigint
language plpgsql security definer set search_path = public as $$
declare e local_etapas; b boards; v bigint; v_nom text := trim(regexp_replace(coalesce(p_nombre, ''), '\s+', ' ', 'g'));
begin
  if not local_puede(p_local, 'datos') then raise exception 'No puedes cambiar los datos de este local' using errcode = '42501'; end if;
  if p_tablero not in ('Personas', 'Empresas') then raise exception 'Tablero no válido'; end if;
  if v_nom = '' then raise exception 'Escribe el nombre'; end if;
  select * into e from local_etapas where local_id = p_local and company_id = app_empresa_actual() and hasta is null and modelo = 'franquicia' order by id desc limit 1 for update;
  if e.id is null then raise exception 'Este local no tiene una etapa de franquicia abierta'; end if;
  if (case p_tablero when 'Personas' then e.franq_persona_id else e.franq_empresa_id end) is not null then raise exception 'Este local ya la tiene'; end if;
  select x.* into b from boards x join spaces s on s.id = x.space_id where x.space_id = 'agenda' and x.name = p_tablero and s.company_id = e.company_id limit 1;
  if b.id is null then raise exception 'No se encuentra el tablero'; end if;
  insert into items(board_id, group_id, name, data, position, updated_by) values (b.id, 'franquiciado', v_nom,
    jsonb_strip_nulls(jsonb_build_object('tipo', 'Franquiciado', 'empresa', case when p_tablero = 'Personas' then e.franq_empresa_id end,
      'franquiciado', case when p_tablero = 'Empresas' then e.franq_persona_id end)),
    1000 + (select count(*) from items i where i.board_id = b.id), me_email()) returning id into v;
  if p_tablero = 'Personas' then
    update local_etapas set franq_persona_id = v, updated_by = me_email() where id = e.id;
    update items set data = coalesce(data, '{}') || jsonb_build_object('franquiciado', v) where id = e.franq_empresa_id and data->>'franquiciado' is null;
  else
    update local_etapas set franq_empresa_id = v, updated_by = me_email() where id = e.id;
    update items set data = coalesce(data, '{}') || jsonb_build_object('empresa', v) where id = e.franq_persona_id and data->>'empresa' is null;
  end if;
  insert into audit_log(company_id, accion, detalle) values (e.company_id, 'red.franquiciado.crear', jsonb_build_object('por', me_email(), 'local', p_local, 'ficha', v, 'tablero', p_tablero));
  return v;
end $$;

revoke all on function public.local_franquiciado(bigint), public.local_franquiciado_contacto(bigint, bigint, text, text, text, text),
  public.local_franquiciado_crear(bigint, text, text) from public, anon, authenticated;
grant execute on function public.local_franquiciado(bigint), public.local_franquiciado_contacto(bigint, bigint, text, text, text, text),
  public.local_franquiciado_crear(bigint, text, text) to authenticated, service_role;
