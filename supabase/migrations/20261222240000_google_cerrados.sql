-- Franquicias cerradas con la ficha de Google abierta (Jaime 22/12/2026 21:43).
-- Un salón de franquicia cerrado en Synqalia cuya ficha sigue «abierta» en Google incumple el acuerdo: el área manager
-- tiene que pedir al ex franquiciado que la cierre. Normas de Google Maps Platform: se guarda sin límite solo el place_id;
-- nombre, dirección y candidatos de Google se borran a los 30 días (la pasada mensual los vuelve a leer).
create table if not exists public.google_cerrados (
  company_id text not null,
  local_id bigint not null references public.locales(id) on delete cascade,
  place_id text,
  busqueda text not null default 'pendiente' check (busqueda in ('pendiente', 'casada', 'dudosa', 'sin_resultado', 'manual')),
  titulo text, direccion text, candidatos jsonb, leida_at timestamptz,          -- contenido de Google: máximo 30 días
  estado_google text,                                                         -- OPERATIONAL, CLOSED_TEMPORARILY, CLOSED_PERMANENTLY
  comprobado_at timestamptz,
  resuelto text check (resuelto in ('cerrada', 'no_es')),
  resuelto_por text, resuelto_at timestamptz, nota text,
  aviso_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, local_id)
);
alter table public.google_cerrados enable row level security;
revoke all on public.google_cerrados from anon, authenticated;
grant all on public.google_cerrados to service_role;
-- se lee y se cambia solo con las funciones de abajo (y la función google-places con su rol de servicio)

-- Al cerrar un salón de franquicia, su ficha (place_id) pasa a vigilarse en vez de perderse.
create or replace function public.google_baja_al_cerrar()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_pid text;
begin
  if old.estado = 'explotacion' and new.estado is distinct from 'explotacion' then
    if not coalesce(new.propio, false) then
      select place_id into v_pid from google_fichas where company_id = new.company_id and local_id = new.id and place_id is not null
        order by (origen = 'gbp') desc limit 1;
      insert into google_cerrados (company_id, local_id, place_id, busqueda)
      values (new.company_id, new.id, v_pid, case when v_pid is null then 'pendiente' else 'casada' end)
      on conflict (company_id, local_id) do update set place_id = coalesce(excluded.place_id, google_cerrados.place_id),
        busqueda = case when excluded.place_id is null then google_cerrados.busqueda else 'casada' end,
        resuelto = null, resuelto_por = null, resuelto_at = null, aviso_at = null, comprobado_at = null, updated_at = now();
    end if;
    delete from google_fichas where company_id = new.company_id and local_id = new.id and origen = 'places';
    update google_fichas set local_id = null, casado = null, verificado = true, updated_at = now()
     where company_id = new.company_id and local_id = new.id and origen = 'gbp';
    update google_alarmas set estado = 'descartada', nota = coalesce(nota, 'Salón cerrado'), cerrada_at = now()
     where company_id = new.company_id and local_id = new.id and estado = 'abierta';
    insert into audit_log(company_id, accion, detalle)
    values (new.company_id, 'google_baja_al_cerrar', jsonb_build_object('local', new.id, 'estado', new.estado, 'por', coalesce(me_email(), 'sistema')));
  elsif new.estado = 'explotacion' and old.estado is distinct from 'explotacion' then
    delete from google_cerrados where company_id = new.company_id and local_id = new.id;   -- vuelve a abrir: deja de vigilarse
  end if;
  return new;
end $$;

-- Lo que hay que mover: ficha abierta (o cerrada temporalmente) de un salón cerrado, o una ficha dudosa por confirmar.
-- Administrador: toda la red. Área manager: los salones que lleva.
create or replace function public.google_cerrados_lista()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'local_id', l.id, 'dni', l.dni, 'nombre', l.nombre, 'marca', l.marca, 'ciudad', l.ciudad, 'franq', l.franquiciado,
      'am', l.responsable, 'am_email', lower(l.responsable_email), 'place_id', g.place_id, 'busqueda', g.busqueda,
      'titulo', g.titulo, 'direccion', g.direccion, 'candidatos', g.candidatos, 'estado_google', g.estado_google,
      'comprobado_at', g.comprobado_at, 'aviso_at', g.aviso_at, 'resuelto', g.resuelto, 'resuelto_at', g.resuelto_at, 'nota', g.nota)
      order by (g.estado_google = 'OPERATIONAL') desc, l.nombre), '[]'::jsonb)
  from google_cerrados g join locales l on l.id = g.local_id and l.company_id = g.company_id
  where g.company_id = app_empresa_actual() and l.estado <> 'explotacion' and not coalesce(l.propio, false)
    and g.resuelto is null
    and (g.estado_google in ('OPERATIONAL', 'CLOSED_TEMPORARILY') or g.busqueda = 'dudosa')
    and (coalesce(is_admin(), false) or lower(l.responsable_email) = me_email())
$$;
revoke all on function public.google_cerrados_lista() from public, anon;
grant execute on function public.google_cerrados_lista() to authenticated;

-- El área manager o el administrador: «ya la ha cerrado» (se vuelve a comprobar en la siguiente pasada),
-- «no es la de este salón» (deja de vigilarse) o «es esta» (elige entre los candidatos de una búsqueda dudosa).
create or replace function public.google_cerrado_resolver(p_local bigint, p_accion text, p_nota text default null, p_place text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_am text;
begin
  select lower(responsable_email) into v_am from locales where id = p_local and company_id = v_co;
  if not found then raise exception 'Salón no encontrado'; end if;
  if not (coalesce(is_admin(), false) or v_am = me_email()) then raise exception 'Solo el área manager del salón o un administrador'; end if;
  if p_accion = 'cerrada' then
    update google_cerrados set resuelto = 'cerrada', resuelto_por = me_email(), resuelto_at = now(), nota = nullif(trim(p_nota), ''), updated_at = now()
     where company_id = v_co and local_id = p_local;
  elsif p_accion = 'no_es' then
    update google_cerrados set resuelto = 'no_es', resuelto_por = me_email(), resuelto_at = now(), nota = nullif(trim(p_nota), ''), place_id = null, updated_at = now()
     where company_id = v_co and local_id = p_local;
  elsif p_accion = 'es_esta' then
    if coalesce(p_place, '') !~ '^[A-Za-z0-9_-]{10,}$' then raise exception 'Ficha no válida'; end if;
    update google_cerrados set place_id = p_place, busqueda = 'manual', estado_google = null, comprobado_at = null, candidatos = null, updated_at = now()
     where company_id = v_co and local_id = p_local;
  else raise exception 'Acción no válida'; end if;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'google_cerrado_resolver', jsonb_build_object('por', me_email(), 'local', p_local, 'accion', p_accion, 'nota', p_nota));
end $$;
revoke all on function public.google_cerrado_resolver(bigint, text, text, text) from public, anon;
grant execute on function public.google_cerrado_resolver(bigint, text, text, text) to authenticated;

-- Aviso en la campana a los administradores la primera vez que se ve abierta (y otra vez si se dijo que estaba cerrada y no lo está).
-- Lo llama la función google-places con su rol de servicio. Los área managers lo ven en su Resumen de Franquicias.
create or replace function public.google_cerrado_avisar(p_company text, p_local bigint)
returns void language plpgsql security definer set search_path = public as $$
declare l record; m record;
begin
  select id, nombre, dni, responsable into l from locales where id = p_local and company_id = p_company;
  if not found then return; end if;
  for m in select lower(email) email from members where company_id = p_company and role = 'admin' loop
    perform aviso_crear(m.email, 'decision', 'Ficha de Google abierta en un salón cerrado',
      format('%s (%s) está cerrado en Synqalia, pero su ficha sigue abierta en Google. %s tiene que pedir al ex franquiciado que la cierre.',
        l.nombre, coalesce(l.dni, ''), coalesce(l.responsable, 'Su área manager')),
      '#local-' || l.id, 'synqalia', null, null, p_company);
  end loop;
  update google_cerrados set aviso_at = now() where company_id = p_company and local_id = p_local;
end $$;
revoke all on function public.google_cerrado_avisar(text, bigint) from public, anon, authenticated;
grant execute on function public.google_cerrado_avisar(text, bigint) to service_role;

-- Salones de franquicia ya cerrados: a la cola para buscar su ficha.
insert into public.google_cerrados (company_id, local_id)
select company_id, id from public.locales where estado = 'cerrado' and not coalesce(propio, false)
on conflict do nothing;
