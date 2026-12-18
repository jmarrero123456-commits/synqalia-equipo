-- Maestro de salones: foto de toda la red en consulta para cualquier usuario de la empresa,
-- y peticiones de alta, apertura y cierre que aprueba el director de salones (administrador).
-- SQL estándar de PostgreSQL; las funciones de la app (app_empresa_actual, is_admin, me_email) se usan en reglas.

-- 1) Peticiones
create table if not exists public.local_peticiones (
  id bigserial primary key,
  company_id text not null,
  local_id bigint references public.locales(id) on delete cascade,
  tipo text not null check (tipo in ('alta', 'apertura', 'cierre')),
  fecha date,
  motivo text,
  datos jsonb not null default '{}'::jsonb,       -- alta: nombre, marca, modelo, ciudad
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada', 'retirada')),
  pedida_por text not null,
  decidida_por text,
  comentario text,
  created_at timestamptz not null default now(),
  decidida_at timestamptz
);
create index if not exists local_peticiones_estado on public.local_peticiones (company_id, estado, created_at desc);
create unique index if not exists local_peticiones_una on public.local_peticiones (local_id, tipo) where estado = 'pendiente' and local_id is not null;

alter table public.local_peticiones enable row level security;
drop policy if exists lp_ver on public.local_peticiones;
create policy lp_ver on public.local_peticiones for select to authenticated
  using (company_id = public.app_empresa_actual());
-- Se escribe solo con local_pedir / local_decidir.

-- 2) Lectura general de la red (datos generales, sin cifras): cualquier miembro de la empresa.
create or replace function public.red_maestro() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.app_empresa_actual() is null then null else jsonb_build_object(
    'locales', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'dni', l.dni, 'nombre', l.nombre, 'marca', l.marca, 'propio', l.propio, 'estado', l.estado,
        'ciudad', l.ciudad, 'provincia', l.provincia, 'zona', l.zona, 'ubicacion', l.ubicacion,
        'centro_comercial', l.centro_comercial, 'm2', l.m2,
        'titular', case when l.propio then l.sociedad else l.franquiciado end,
        'responsable', coalesce(m.name, l.responsable), 'responsable_email', lower(l.responsable_email),
        've', public.local_ve(l.id)) order by l.nombre)
      from locales l left join members m on lower(m.email) = lower(l.responsable_email) and m.company_id = l.company_id
      where l.company_id = public.app_empresa_actual()), '[]'::jsonb),
    'etapas', coalesce((select jsonb_agg(jsonb_build_object('local_id', e.local_id, 'desde', e.desde, 'hasta', e.hasta,
        'marca', e.marca, 'modelo', e.modelo, 'titular', e.titular))
      from local_etapas e join locales l on l.id = e.local_id
      where l.company_id = public.app_empresa_actual()), '[]'::jsonb),
    'peticiones', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc)
      from local_peticiones p where p.company_id = public.app_empresa_actual()
        and (p.estado = 'pendiente' or p.created_at > now() - interval '90 days')), '[]'::jsonb)
  ) end $$;

create or replace function public.local_pedir(p_tipo text, p_local bigint, p_fecha date, p_motivo text, p_datos jsonb default '{}'::jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_me text := me_email(); v_id bigint; v_nom text; r record;
begin
  if v_co is null then raise exception 'Sin empresa'; end if;
  if p_tipo not in ('alta', 'apertura', 'cierre') then raise exception 'Tipo de petición no válido'; end if;
  if p_tipo = 'alta' then
    if coalesce(trim(p_datos->>'nombre'), '') = '' then raise exception 'Falta el nombre del salón'; end if;
    if not (is_admin() or can_space('expansion') or can_space('propios') or can_space('franquicias')) then
      raise exception 'No puedes pedir el alta de un salón'; end if;
    v_nom := p_datos->>'nombre';
  else
    if p_local is null or not (is_admin() or local_puede(p_local, 'datos') or local_puede(p_local, 'historial')) then
      raise exception 'Solo quien lleva el salón puede pedirlo'; end if;
    select nombre into v_nom from locales where id = p_local and company_id = v_co;
  end if;
  insert into local_peticiones(company_id, local_id, tipo, fecha, motivo, datos, pedida_por)
  values (v_co, case when p_tipo = 'alta' then null else p_local end, p_tipo, p_fecha, nullif(trim(p_motivo), ''), coalesce(p_datos, '{}'::jsonb), v_me)
  returning id into v_id;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.peticion.' || p_tipo, jsonb_build_object('peticion', v_id, 'local', p_local, 'por', v_me));
  for r in select email from members where company_id = v_co and role = 'admin' loop
    perform aviso_crear(r.email, 'peticion',
      case p_tipo when 'alta' then 'Te piden dar de alta un salón' when 'apertura' then 'Te piden abrir un salón' else 'Te piden cerrar un salón' end,
      coalesce(v_nom, '') || coalesce(' · ' || to_char(p_fecha, 'DD/MM/YYYY'), '') || coalesce(' · ' || nullif(trim(p_motivo), ''), ''),
      case when p_tipo = 'alta' then 'index.html#maestro-agenda' else 'index.html#local-' || p_local end, v_me, null, null, v_co);
  end loop;
  return v_id;
end $$;

create or replace function public.local_decidir(p_id bigint, p_aprobar boolean, p_comentario text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_me text := me_email(); p local_peticiones; v_local bigint; v_nom text;
begin
  if not is_admin() then raise exception 'Solo el director de salones puede aprobar'; end if;
  select * into p from local_peticiones where id = p_id and company_id = v_co for update;
  if not found then raise exception 'Petición no encontrada'; end if;
  if p.estado <> 'pendiente' then raise exception 'Esta petición ya está decidida'; end if;
  v_local := p.local_id;
  if p_aprobar then
    perform set_config('sq.local_aprobado', 'si', true);
    if p.tipo = 'alta' then
      insert into locales(company_id, nombre, marca, propio, estado, ciudad, provincia, origen, updated_by)
      values (v_co, p.datos->>'nombre', nullif(p.datos->>'marca', ''), coalesce(p.datos->>'modelo', 'propio') <> 'franquicia', 'apertura',
              nullif(p.datos->>'ciudad', ''), nullif(p.datos->>'provincia', ''), 'synqalia', v_me)
      returning id into v_local;
      insert into local_etapas(company_id, local_id, desde, marca, modelo, titular)
      values (v_co, v_local, p.fecha, nullif(p.datos->>'marca', ''), coalesce(nullif(p.datos->>'modelo', ''), 'propio'), nullif(p.datos->>'titular', ''));
    elsif p.tipo = 'apertura' then
      update locales set estado = 'explotacion', updated_by = v_me where id = v_local and company_id = v_co;
    else
      update locales set estado = 'cerrado', updated_by = v_me where id = v_local and company_id = v_co;
      update local_etapas set hasta = coalesce(p.fecha, current_date) where local_id = v_local and hasta is null;
    end if;
    insert into local_eventos(company_id, local_id, tipo, fecha, texto, autor_email)
    values (v_co, v_local, 'cambio', coalesce(p.fecha, current_date),
            case p.tipo when 'alta' then 'Alta del salón' when 'apertura' then 'Apertura' else 'Cierre' end
            || ' aprobada · pedida por ' || p.pedida_por || coalesce(' · ' || p.motivo, '') || coalesce(' · ' || nullif(trim(p_comentario), ''), ''), v_me);
  end if;
  update local_peticiones set estado = case when p_aprobar then 'aprobada' else 'rechazada' end, local_id = v_local,
         decidida_por = v_me, decidida_at = now(), comentario = nullif(trim(p_comentario), '') where id = p_id;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.peticion.' || case when p_aprobar then 'aprobada' else 'rechazada' end, jsonb_build_object('peticion', p_id, 'local', v_local, 'por', v_me));
  select nombre into v_nom from locales where id = v_local;
  perform aviso_crear(p.pedida_por, 'peticion',
    case when p_aprobar then 'Aprobado: ' else 'Rechazado: ' end || case p.tipo when 'alta' then 'alta de salón' when 'apertura' then 'apertura' else 'cierre' end,
    coalesce(v_nom, p.datos->>'nombre', '') || coalesce(' · ' || nullif(trim(p_comentario), ''), ''),
    case when v_local is null then 'index.html#maestro-agenda' else 'index.html#local-' || v_local end, v_me, null, null, v_co);
  return v_local;
end $$;

create or replace function public.local_retirar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  update local_peticiones set estado = 'retirada', decidida_at = now(), decidida_por = me_email()
   where id = p_id and company_id = app_empresa_actual() and estado = 'pendiente' and (lower(pedida_por) = me_email() or is_admin());
end $$;

-- 3) Abrir, cerrar o dar de alta un salón solo con aprobación (o el administrador).
--    Expansión puede seguir creando locales «en estudio» (proyectos), que no son salones abiertos.
-- Sin security definer: así current_user es el de la sesión (las cargas del servidor no pasan por aquí).
create or replace function public.locales_guarda_estado() returns trigger
language plpgsql set search_path = public as $$
begin
  if is_admin() or coalesce(current_setting('sq.local_aprobado', true), '') = 'si' or current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' and new.estado in ('explotacion', 'apertura', 'cerrado') then
    raise exception 'Dar de alta un salón necesita la aprobación del director de salones: usa «Pedir alta»';
  end if;
  if tg_op = 'UPDATE' and new.estado is distinct from old.estado
     and (new.estado in ('explotacion', 'cerrado') or old.estado in ('explotacion', 'cerrado')) then
    raise exception 'Abrir o cerrar un salón necesita la aprobación del director de salones: usa «Pedir apertura» o «Pedir cierre»';
  end if;
  return new;
end $$;
drop trigger if exists locales_guarda_estado on public.locales;
create trigger locales_guarda_estado before insert or update of estado on public.locales
  for each row execute function public.locales_guarda_estado();

-- 4) La ficha la edita quien la lleva (área manager) y el administrador; Works deja de editar datos generales
--    (sigue subiendo planos y fotos por su permiso de historial).
update public.red_permisos set editar = true where company_id = 'provalliance' and perfil = 'am' and seccion = 'datos';
update public.red_permisos set editar = false where company_id = 'provalliance' and perfil = 'works' and seccion = 'datos';

revoke all on function public.red_maestro() from public, anon;
grant execute on function public.red_maestro() to authenticated;
revoke all on function public.local_pedir(text, bigint, date, text, jsonb) from public, anon;
grant execute on function public.local_pedir(text, bigint, date, text, jsonb) to authenticated;
revoke all on function public.local_decidir(bigint, boolean, text) from public, anon;
grant execute on function public.local_decidir(bigint, boolean, text) to authenticated;
revoke all on function public.local_retirar(bigint) from public, anon;
grant execute on function public.local_retirar(bigint) to authenticated;
grant select on public.local_peticiones to authenticated;
