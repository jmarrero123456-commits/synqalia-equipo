-- Red · franquiciado de cada local (Jaime 22/12/2026): la etapa abierta del local enlaza con su persona y su empresa
-- (fichas de los tableros Personas y Empresas), y la ficha del local enseña su teléfono y su correo.
--   Quién lo ve: quien ve el local (local_ve). Un área manager, solo los franquiciados de sus locales.
--   Los datos se cargan aparte: aquí no va ninguno (repositorio público).
alter table public.local_etapas
  add column if not exists franq_persona_id bigint references public.items(id) on delete set null,
  add column if not exists franq_empresa_id bigint references public.items(id) on delete set null;
create index if not exists local_etapas_franq_persona on public.local_etapas (franq_persona_id) where franq_persona_id is not null;
create index if not exists local_etapas_franq_empresa on public.local_etapas (franq_empresa_id) where franq_empresa_id is not null;

-- ¿la ficha es de este tablero de contactos y de esta empresa cliente?
create or replace function public.franq_item_ok(p_item bigint, p_tablero text, p_company text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from items i join boards b on b.id = i.board_id join spaces s on s.id = b.space_id
                  where i.id = p_item and i.parent_id is null and b.space_id = 'agenda' and b.name = p_tablero and s.company_id = p_company)
$$;

-- Nadie puede enlazar una ficha de otra empresa o de otro tablero, venga de donde venga el cambio
create or replace function public.local_etapa_franq_guarda() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.franq_persona_id is not null and (tg_op = 'INSERT' or new.franq_persona_id is distinct from old.franq_persona_id)
     and not franq_item_ok(new.franq_persona_id, 'Personas', new.company_id) then raise exception 'Esa persona no está en Personas'; end if;
  if new.franq_empresa_id is not null and (tg_op = 'INSERT' or new.franq_empresa_id is distinct from old.franq_empresa_id)
     and not franq_item_ok(new.franq_empresa_id, 'Empresas', new.company_id) then raise exception 'Esa empresa no está en Empresas'; end if;
  return new;
end $$;
drop trigger if exists local_etapa_franq_guarda on public.local_etapas;
create trigger local_etapa_franq_guarda before insert or update of franq_persona_id, franq_empresa_id on public.local_etapas
  for each row execute function public.local_etapa_franq_guarda();

-- Franquiciado de un local: persona, empresa, otros socios de la empresa y sus otros locales (solo los que ve quien pregunta)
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
    'empresa', (select jsonb_build_object('id', i.id, 'nombre', i.name, 'cif', i.data->>'cif', 'telefono', i.data->>'telefono', 'email', i.data->>'email', 'direccion', i.data->>'direccion')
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

-- Teléfono y correo desde la ficha del local. Vale para la persona, un socio o la empresa de ese local; nada más.
create or replace function public.local_franquiciado_contacto(p_local bigint, p_item bigint, p_telefono text, p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare e local_etapas; v_mail text := lower(trim(coalesce(p_email, '')));
begin
  if not local_puede(p_local, 'datos') then raise exception 'No puedes cambiar los datos de este local' using errcode = '42501'; end if;
  select * into e from local_etapas where local_id = p_local and company_id = app_empresa_actual() and hasta is null and modelo = 'franquicia' order by id desc limit 1;
  if e.id is null or not (p_item is not distinct from e.franq_persona_id or p_item is not distinct from e.franq_empresa_id
      or exists (select 1 from items i join boards b on b.id = i.board_id where i.id = p_item and b.space_id = 'agenda' and b.name = 'Personas'
                  and e.franq_empresa_id is not null and i.data->>'empresa' = e.franq_empresa_id::text)) then
    raise exception 'Esa ficha no es del franquiciado de este local';
  end if;
  if v_mail <> '' and v_mail !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Revisa el correo'; end if;
  update items set data = coalesce(data, '{}') || jsonb_build_object('telefono', trim(coalesce(p_telefono, '')), 'email', v_mail) where id = p_item;
end $$;

-- Cambiar la persona o la empresa enlazada (quien puede cambiar etapas: admin y Expansión)
create or replace function public.local_franquiciado_enlazar(p_local bigint, p_persona bigint, p_empresa bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not local_puede(p_local, 'etapas') then raise exception 'No puedes cambiar el franquiciado de este local' using errcode = '42501'; end if;
  update local_etapas set franq_persona_id = p_persona, franq_empresa_id = p_empresa, updated_by = me_email()
   where local_id = p_local and company_id = app_empresa_actual() and hasta is null and modelo = 'franquicia';
  if not found then raise exception 'Este local no tiene una etapa de franquicia abierta'; end if;
end $$;

-- En los tableros Personas y Empresas, el franquiciado de locales que no ves no sale. Admin y Expansión los ven todos.
create or replace function public.franq_ocultos() returns setof bigint
language sql stable security definer set search_path = public as $$
  with e as (
    select franq_persona_id p, franq_empresa_id c, local_id from local_etapas
     where hasta is null and (franq_persona_id is not null or franq_empresa_id is not null)
       and not (select is_admin()) and not (select can_space('expansion'))
  ), v as (select locales_visibles() id where exists (select 1 from e)),
  t as (select p id, local_id from e where p is not null
        union all select c, local_id from e where c is not null
        union all select i.id, e.local_id from e join items i on i.data->>'empresa' = e.c::text
                    join boards b on b.id = i.board_id and b.space_id = 'agenda' and b.name = 'Personas')
  select id from t group by id having not bool_or(local_id in (select id from v))
$$;
drop policy if exists items_franq_oculto on public.items;
create policy items_franq_oculto on public.items as restrictive for all to authenticated
  using (id not in (select public.franq_ocultos()));

revoke all on function public.franq_item_ok(bigint, text, text), public.local_etapa_franq_guarda(), public.local_franquiciado(bigint),
  public.local_franquiciado_contacto(bigint, bigint, text, text), public.local_franquiciado_enlazar(bigint, bigint, bigint), public.franq_ocultos() from public, anon, authenticated;
grant execute on function public.local_franquiciado(bigint), public.local_franquiciado_contacto(bigint, bigint, text, text),
  public.local_franquiciado_enlazar(bigint, bigint, bigint), public.franq_ocultos() to authenticated, service_role;
