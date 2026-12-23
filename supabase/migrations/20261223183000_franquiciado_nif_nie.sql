-- El campo «CIF» del franquiciado acepta CIF, NIF y NIE, con su letra de control (mejora nº 4 del buzón, 23/12/2026).
-- Va DESPUÉS de 20261222272000_franquiciado_completar.sql, que es la que añade p_cif a local_franquiciado_contacto.
--   El CIF de una sociedad se guarda en su ficha de Empresas, como hasta ahora.
--   El NIF o NIE de una persona NO se guarda en Empresas: va en la etapa del local (local_etapas.cif), donde ya estaban los de los autónomos.
--   En locales de fuera de España no se comprueba la letra. Un valor antiguo que no se cambia tampoco se comprueba.

create or replace function public.nif_limpio(p text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(upper(regexp_replace(coalesce(p, ''), '[[:space:]./-]', '', 'g')), '^ES(.{9})$', '\1')
$$;

-- 'cif' (sociedad), 'nif' o 'nie' (persona física); null si no es ninguno o la letra no cuadra. Misma regla que nif.js
create or replace function public.nif_tipo(p text) returns text
language plpgsql immutable set search_path = public as $$
declare k text := nif_limpio(p); letras constant text := 'TRWAGMYFPDXBNJZSQVHLCKE'; fin text := right(k, 1); s int := 0; d int; c int;
begin
  if k ~ '^[0-9]{8}[A-Z]$' then
    return case when substr(letras, left(k, 8)::int % 23 + 1, 1) = fin then 'nif' end;
  elsif k ~ '^[KLM][0-9]{7}[A-Z]$' then
    return case when substr(letras, substr(k, 2, 7)::int % 23 + 1, 1) = fin then 'nif' end;
  elsif k ~ '^[XYZ][0-9]{7}[A-Z]$' then
    return case when substr(letras, translate(left(k, 8), 'XYZ', '012')::int % 23 + 1, 1) = fin then 'nie' end;
  elsif k ~ '^[A-HJNP-SUVW][0-9]{7}[0-9A-J]$' then
    for i in 1..7 loop
      d := substr(k, i + 1, 1)::int * (case when i % 2 = 1 then 2 else 1 end);
      s := s + case when d > 9 then d - 9 else d end;
    end loop;
    c := (10 - s % 10) % 10;
    return case when fin in (c::text, substr('JABCDEFGHI', c + 1, 1)) then 'cif' end;
  end if;
  return null;
end $$;

-- Igual que antes, y además: el CIF sale de Empresas y, si allí no hay, el CIF, NIF o NIE de la etapa del local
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
    'empresa', (select jsonb_build_object('id', i.id, 'nombre', i.name, 'cif', coalesce(nullif(i.data->>'cif', ''), e.cif), 'telefono', i.data->>'telefono', 'email', i.data->>'email',
                         'direccion', i.data->>'direccion',
                         'autonomo', case when nif_tipo(i.data->>'cif') = 'cif' then false
                                          else coalesce(i.data->>'notas', '') ilike 'autónomo%' or coalesce(nif_tipo(coalesce(nullif(i.data->>'cif', ''), e.cif)) in ('nif', 'nie'), false) end)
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

-- Teléfono, correo, nombre de la persona y CIF, NIF o NIE de quien contrata (null = no se toca)
create or replace function public.local_franquiciado_contacto(p_local bigint, p_item bigint, p_telefono text, p_email text,
  p_nombre text default null, p_cif text default null) returns void
language plpgsql security definer set search_path = public as $$
declare e local_etapas; a items; v_mail text := lower(trim(coalesce(p_email, ''))); v_nom text := trim(regexp_replace(p_nombre, '\s+', ' ', 'g'));
  v_cif text; v_antes text; v_tipo text; v_pais text; v_persona boolean;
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
  select * into a from items where id = p_item for update;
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
   where id = p_item;
  if v_nom is distinct from a.name and v_nom is not null or v_cif is not null then
    insert into audit_log(company_id, accion, detalle) values (e.company_id, 'red.franquiciado.completar',
      jsonb_build_object('por', me_email(), 'local', p_local, 'ficha', p_item, 'nombre_antes', a.name, 'cif_antes', v_antes));
  end if;
end $$;

revoke all on function public.nif_limpio(text), public.nif_tipo(text), public.local_franquiciado(bigint),
  public.local_franquiciado_contacto(bigint, bigint, text, text, text, text) from public, anon, authenticated;
grant execute on function public.nif_limpio(text), public.nif_tipo(text), public.local_franquiciado(bigint),
  public.local_franquiciado_contacto(bigint, bigint, text, text, text, text) to authenticated, service_role;
