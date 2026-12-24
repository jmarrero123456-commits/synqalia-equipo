-- DNI y domicilio de las personas de Red (Jaime 23/12/2026), para que los acuerdos salgan completos.
-- 1. Columnas «DNI / NIE» y «Domicilio» en el tablero Personas. Los datos se cargan aparte: nunca en git, el repositorio es público.
-- 2. local_franquiciado los devuelve solo a quien puede cambiar los datos del local.
-- 3. local_franquiciado_contacto los guarda (y la dirección social de la empresa) y apunta en audit_log qué cambió, sin el dato.
-- 4. El historial de fichas apunta que cambió el DNI o el domicilio, sin copiar el valor.

update public.boards b set columns = (
    select jsonb_agg(c order by o, n) from (
      select c, o::numeric o, 0 n from jsonb_array_elements(b.columns) with ordinality t(c, o)
      union all
      select v.c, coalesce((select max(o) from jsonb_array_elements(b.columns) with ordinality t(c, o) where t.c->>'key' = 'email'), jsonb_array_length(b.columns)), v.n
        from (values ('{"key":"dni","type":"text","title":"DNI / NIE"}'::jsonb, 1), ('{"key":"domicilio","type":"text","title":"Domicilio"}'::jsonb, 2)) v(c, n)
       where not exists (select 1 from jsonb_array_elements(b.columns) x where x->>'key' = v.c->>'key')
    ) z)
 where b.space_id = 'agenda' and b.name = 'Personas';

create or replace function public.local_franquiciado(p_local bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e local_etapas; v_co text := app_empresa_actual(); v_ed boolean;
begin
  if not local_ve(p_local) then raise exception 'No puedes ver este local' using errcode = '42501'; end if;
  select * into e from local_etapas where local_id = p_local and company_id = v_co and hasta is null and modelo = 'franquicia' order by id desc limit 1;
  if e.id is null then return null; end if;
  v_ed := coalesce(local_puede(p_local, 'datos'), false); -- DNI y domicilio: solo quien puede cambiar los datos del local
  return jsonb_build_object(
    'persona', (select jsonb_build_object('id', i.id, 'nombre', i.name, 'telefono', i.data->>'telefono', 'email', i.data->>'email', 'cargo', i.data->>'cargo')
                         || case when v_ed then jsonb_build_object('dni', coalesce(i.data->>'dni', ''), 'domicilio', coalesce(i.data->>'domicilio', '')) else '{}' end
                  from items i where i.id = e.franq_persona_id),
    'empresa', (select jsonb_build_object('id', i.id, 'nombre', i.name, 'cif', coalesce(nullif(i.data->>'cif', ''), e.cif), 'telefono', i.data->>'telefono', 'email', i.data->>'email',
                         'direccion', i.data->>'direccion',
                         'autonomo', case when nif_tipo(i.data->>'cif') = 'cif' then false
                                          else coalesce(i.data->>'notas', '') ilike 'autónomo%' or coalesce(nif_tipo(coalesce(nullif(i.data->>'cif', ''), e.cif)) in ('nif', 'nie'), false) end)
                  from items i where i.id = e.franq_empresa_id),
    'socios', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'nombre', i.name, 'telefono', i.data->>'telefono', 'email', i.data->>'email')
                         || case when v_ed then jsonb_build_object('dni', coalesce(i.data->>'dni', ''), 'domicilio', coalesce(i.data->>'domicilio', '')) else '{}' end order by i.name), '[]')
                 from items i join boards b on b.id = i.board_id
                where b.space_id = 'agenda' and b.name = 'Personas' and i.parent_id is null
                  and i.data->>'empresa' = e.franq_empresa_id::text and i.id is distinct from e.franq_persona_id),
    'locales', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'nombre', l.nombre, 'marca', l.marca) order by l.nombre), '[]')
                  from locales l where l.company_id = v_co and l.id <> p_local and l.id in (select locales_visibles())
                   and exists (select 1 from local_etapas x where x.local_id = l.id and x.hasta is null
                                and (x.franq_persona_id = e.franq_persona_id or x.franq_empresa_id = e.franq_empresa_id))));
end $$;
drop function if exists public.local_franquiciado_contacto(bigint, bigint, text, text, text, text);
create or replace function public.local_franquiciado_contacto(p_local bigint, p_item bigint, p_telefono text, p_email text,
  p_nombre text default null, p_cif text default null, p_dni text default null, p_domicilio text default null, p_direccion text default null) returns void
language plpgsql security definer set search_path = public as $$
declare e local_etapas; a items; v_mail text := lower(trim(coalesce(p_email, ''))); v_nom text := trim(regexp_replace(p_nombre, '\s+', ' ', 'g'));
  v_cif text; v_antes text; v_tipo text; v_pais text; v_persona boolean;
  v_dni text; v_dom text := trim(regexp_replace(p_domicilio, '\s+', ' ', 'g')); v_dir text := trim(regexp_replace(p_direccion, '\s+', ' ', 'g')); v_mas text[] := '{}';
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
  if p_cif is not null and p_item is distinct from e.franq_empresa_id then raise exception 'El CIF, NIF o NIE va en la empresa'; end if;
  if (p_dni is not null or p_domicilio is not null) and p_item is not distinct from e.franq_empresa_id then raise exception 'El DNI y el domicilio van en la persona'; end if;
  if p_direccion is not null and p_item is distinct from e.franq_empresa_id then raise exception 'La dirección social va en la empresa'; end if;
  select * into a from items where id = p_item for update;
  if p_dni is not null and nif_limpio(p_dni) <> nif_limpio(a.data->>'dni') then
    v_dni := nif_limpio(p_dni);
    -- Con forma de DNI o NIE, la letra tiene que cuadrar; un pasaporte u otro documento extranjero se guarda como venga
    if (v_dni ~ '^[0-9]{7,8}[A-Z]?$' or v_dni ~ '^[XYZ][0-9]{7}[A-Z]?$') and nif_tipo(v_dni) is null
       and coalesce((select nullif(pais, '') from locales where id = p_local and company_id = e.company_id), 'España') = 'España' then
      raise exception 'Revisa el DNI o NIE: la letra o algún número no cuadra';
    end if;
    if nif_tipo(v_dni) = 'cif' then raise exception 'Eso es un CIF: el de la sociedad va en la empresa'; end if;
    v_mas := v_mas || 'dni'::text;
  end if;
  if v_dom is not null and v_dom <> coalesce(a.data->>'domicilio', '') then v_mas := v_mas || 'domicilio'::text; end if;
  if v_dir is not null and v_dir <> coalesce(a.data->>'direccion', '') then v_mas := v_mas || 'direccion'::text; end if;
  if p_cif is not null then
    v_antes := coalesce(nullif(a.data->>'cif', ''), e.cif, '');
    if nif_limpio(p_cif) <> nif_limpio(v_antes) then v_cif := nif_limpio(p_cif); end if; -- si no cambia, se queda como estaba
  end if;
  if v_cif is not null then
    v_tipo := nif_tipo(v_cif);
    select pais into v_pais from locales where id = p_local and company_id = e.company_id;
    if v_cif <> '' and v_tipo is null and coalesce(nullif(v_pais, ''), 'España') = 'España' then
      raise exception 'Revisa el CIF, NIF o NIE: la letra o algún número no cuadra';
    end if;
    v_persona := coalesce(v_tipo in ('nif', 'nie'), false) or (v_tipo is null and coalesce(a.data->>'notas', '') ilike 'autónomo%');
    update local_etapas set cif = nullif(v_cif, ''), updated_by = me_email()
     where company_id = e.company_id and franq_empresa_id = p_item and hasta is null and modelo = 'franquicia' and cif is distinct from nullif(v_cif, '');
  end if;
  update items set name = coalesce(v_nom, name), updated_by = me_email(),
    data = coalesce(data, '{}') || jsonb_build_object('telefono', trim(coalesce(p_telefono, '')), 'email', v_mail)
           || case when v_cif is null or (v_persona and coalesce(data->>'cif', '') = '') then '{}'::jsonb
                   else jsonb_build_object('cif', case when v_persona then '' else v_cif end) end
           || case when 'dni' = any(v_mas) then jsonb_build_object('dni', v_dni) else '{}'::jsonb end
           || case when 'domicilio' = any(v_mas) then jsonb_build_object('domicilio', v_dom) else '{}'::jsonb end
           || case when 'direccion' = any(v_mas) then jsonb_build_object('direccion', v_dir) else '{}'::jsonb end
   where id = p_item;
  if v_nom is distinct from a.name and v_nom is not null or v_cif is not null or cardinality(v_mas) > 0 then
    insert into audit_log(company_id, accion, detalle) values (e.company_id, 'red.franquiciado.completar',
      jsonb_build_object('por', me_email(), 'local', p_local, 'ficha', p_item, 'nombre_antes', a.name, 'cif_antes', v_antes, 'cambia', to_jsonb(v_mas)));
  end if;
end $$;
create or replace function public.items_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare ch jsonb := '{}'; k text;
begin
  if public.me_email() = '' then return coalesce(new,old); end if;
  if tg_op='INSERT' then
    insert into activity(board_id,item_id,item_name,actor_email,action) values(new.board_id,new.id,new.name,public.me_email(),case when new.parent_id is null then 'create' else 'create_sub' end);
  elsif tg_op='DELETE' then
    insert into activity(board_id,item_id,item_name,actor_email,action) values(old.board_id,old.id,old.name,public.me_email(),'delete');
  else
    for k in select jsonb_object_keys(new.data || old.data) loop
      if (new.data->k) is distinct from (old.data->k) then
        ch := ch || jsonb_build_object(k, case when k in ('dni', 'domicilio') then '["•••", "•••"]'::jsonb else jsonb_build_array(old.data->k, new.data->k) end);
      end if;
    end loop;
    if new.name is distinct from old.name then ch := ch || jsonb_build_object('_name', jsonb_build_array(old.name,new.name)); end if;
    if new.group_id is distinct from old.group_id then ch := ch || jsonb_build_object('_group', jsonb_build_array(old.group_id,new.group_id)); end if;
    if ch <> '{}' then
      insert into activity(board_id,item_id,item_name,actor_email,action,detail) values(new.board_id,new.id,new.name,public.me_email(),'update',ch);
    end if;
  end if;
  return coalesce(new,old);
end $$;

revoke all on function public.local_franquiciado(bigint), public.local_franquiciado_contacto(bigint, bigint, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.local_franquiciado(bigint), public.local_franquiciado_contacto(bigint, bigint, text, text, text, text, text, text, text) to authenticated, service_role;
