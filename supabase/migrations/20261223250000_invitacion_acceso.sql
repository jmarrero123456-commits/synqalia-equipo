-- Invitación de acceso por correo, accesos en un solo paso y supervisor también para el administrador (Jaime, 23/12/2026).
-- SQL estándar. El correo y las contraseñas van en la función account (lib/auth y lib/correo).

-- 1) Estado del acceso
alter table members add column if not exists invitada_at timestamptz;    -- último envío de la invitación
alter table members add column if not exists invitada_por text;
alter table members add column if not exists invite_tipo text not null default 'alta';  -- alta | clave (contraseña nueva)
alter table members add column if not exists ultimo_acceso timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'members_invite_tipo_ok') then
    alter table members add constraint members_invite_tipo_ok check (invite_tipo in ('alta', 'clave'));
  end if;
end $$;

-- Quien entró con Microsoft se quedaba «sin activar» para siempre. Se pone al día una vez con lo que ya hay.
update members m set ultimo_acceso = u.last_sign_in_at, activated = true, invite_code = null
  from auth.users u where lower(u.email) = lower(m.email) and u.last_sign_in_at is not null and m.ultimo_acceso is null;

-- La web lo llama al entrar (acceso.js), con cualquier forma de inicio de sesión
create or replace function public.acceso_registrar() returns void
language sql security definer set search_path to 'public' as $$
  update members set ultimo_acceso = now(), activated = true,
         invite_code = case when invite_tipo = 'clave' then invite_code end
   where lower(email) = public.app_usuario_actual()
     and (not activated or ultimo_acceso is null or ultimo_acceso < now() - interval '10 minutes') $$;
revoke all on function public.acceso_registrar() from public, anon;
grant execute on function public.acceso_registrar() to authenticated, service_role;

-- 2) Códigos: el de contraseña nueva vale 24 horas y sirve también para quien ya ha entrado
create or replace function public.invitacion_comprobar(p_email text, p_codigo text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare m record;
begin
  select email, invite_code, invite_expira, invite_intentos, activated, invite_tipo into m
    from members where lower(email) = lower(trim(p_email)) for update;
  if not found or (m.activated and m.invite_tipo <> 'clave') or m.invite_code is null
     or m.invite_intentos >= 5 or m.invite_expira is null or m.invite_expira < now() then return null; end if;
  if upper(m.invite_code) <> upper(trim(p_codigo)) then
    update members set invite_intentos = invite_intentos + 1 where email = m.email;
    return null;
  end if;
  return lower(m.email);
end $$;

create or replace function public.invitacion_preparar(p_empresa text, p_email text, p_tipo text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare c text := public.invitacion_codigo();
begin
  if p_tipo not in ('alta', 'clave') then raise exception 'tipo no válido'; end if;
  update members set invite_code = c, invite_intentos = 0, invite_tipo = p_tipo,
         invite_expira = now() + case p_tipo when 'clave' then interval '24 hours' else interval '14 days' end
   where lower(email) = lower(p_email) and company_id = p_empresa and activated = (p_tipo = 'clave');
  if not found then raise exception 'esa persona no admite este envío'; end if;
  return c;
end $$;

create or replace function public.invitacion_enviada(p_empresa text, p_email text, p_tipo text, p_por text) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if p_tipo = 'alta' then
    update members set invitada_at = now(), invitada_por = lower(p_por) where lower(email) = lower(p_email) and company_id = p_empresa;
  end if;
  insert into audit_log (company_id, accion, detalle)
  values (p_empresa, case p_tipo when 'clave' then 'acceso.clave_enviada' else 'acceso.invitacion_enviada' end,
          jsonb_build_object('email', lower(p_email), 'por', lower(p_por)));
end $$;

-- Al pedir contraseña nueva se cierran las sesiones abiertas de esa persona (auth.sessions: al cambiar de proveedor, solo esto)
create or replace function public.acceso_cerrar_sesiones(p_email text) returns void
language sql security definer set search_path to 'public' as $$
  delete from auth.sessions s using auth.users u where u.id = s.user_id and lower(u.email) = lower(p_email) $$;

revoke all on function public.invitacion_comprobar(text, text), public.invitacion_preparar(text, text, text),
  public.invitacion_enviada(text, text, text, text), public.acceso_cerrar_sesiones(text) from public, anon, authenticated;
grant execute on function public.invitacion_comprobar(text, text), public.invitacion_preparar(text, text, text),
  public.invitacion_enviada(text, text, text, text), public.acceso_cerrar_sesiones(text) to service_role;

-- 3) Grupos y módulos de una persona, todo o nada (la auditoría la ponen los disparadores de members y space_members)
create or replace function public.accesos_guardar(p_email text, p_grupos text[], p_modulos jsonb) returns void
language plpgsql security definer set search_path to 'public' as $$
declare emp text := public.app_empresa_actual(); v_mail text;
begin
  if not public.is_admin() then raise exception 'Solo un administrador puede cambiar accesos'; end if;
  select email into v_mail from members where lower(email) = lower(p_email) and company_id = emp and role <> 'admin' for update;
  if v_mail is null then raise exception 'Esa persona no está en tu equipo'; end if;
  if exists (select 1 from unnest(coalesce(p_grupos, '{}')) g where not exists (select 1 from spaces s where s.id = g and s.company_id = emp)) then
    raise exception 'Hay un grupo de trabajo que no existe'; end if;
  delete from space_members x using spaces s
   where s.id = x.space_id and s.company_id = emp and lower(x.email) = lower(v_mail) and x.space_id <> all (coalesce(p_grupos, '{}'));
  insert into space_members (space_id, email)
  select distinct g, v_mail from unnest(coalesce(p_grupos, '{}')) g
   where not exists (select 1 from space_members x where x.space_id = g and lower(x.email) = lower(v_mail));
  update members set modulos = jsonb_build_object('mi', coalesce(p_modulos -> 'mi', '[]'::jsonb), 'xima', coalesce((p_modulos ->> 'xima')::boolean, false))
   where email = v_mail;
end $$;
revoke all on function public.accesos_guardar(text, text[], jsonb) from public, anon;
grant execute on function public.accesos_guardar(text, text[], jsonb) to authenticated, service_role;

-- 4) El cambio de supervisor también queda registrado
create or replace function public.audit_supervisor() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  insert into audit_log (company_id, owner, accion, detalle)
  values (new.company_id, auth.uid(), 'permisos.supervisor',
          jsonb_build_object('email', new.email, 'por', public.app_usuario_actual(), 'antes', old.supervisor, 'despues', new.supervisor));
  return new;
end $$;
revoke all on function public.audit_supervisor() from public, anon, authenticated;
drop trigger if exists members_audit_supervisor on members;
create trigger members_audit_supervisor after update of supervisor on members
  for each row when (old.supervisor is distinct from new.supervisor) execute function audit_supervisor();

-- 5) Quien decide para otra persona sin estar en su grupo de trabajo (el supervisor del administrador):
--    decide el visto bueno desde Peticiones y puede abrir los documentos de lo que le han pedido aprobar.
create or replace function public.obra_vb_decidir(p_item bigint, p_factura text, p_si boolean, p_nota text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare yo text := public.app_usuario_actual(); emp text := public.app_empresa_actual(); it items; f jsonb; nf jsonb := '[]'::jsonb; ok boolean := false;
        ahora text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  select i.* into it from items i join boards b on b.id = i.board_id join spaces s on s.id = b.space_id
   where i.id = p_item and s.company_id = emp for update of i;
  if it.id is null then raise exception 'No existe'; end if;
  for f in select * from jsonb_array_elements(case when jsonb_typeof(it.data -> 'facturas') = 'array' then it.data -> 'facturas' else '[]'::jsonb end) loop
    if f ->> 'id' = p_factura and f -> 'vb_extra' ->> 'estado' = 'pedida' and lower(f -> 'vb_extra' ->> 'a') = yo then
      ok := true;
      f := jsonb_set(f, '{vb_extra}', (f -> 'vb_extra') || jsonb_build_object('estado', case when p_si then 'aprobada' else 'rechazada' end, 'decidida_at', ahora)
             || case when p_si then '{}'::jsonb else jsonb_build_object('nota', coalesce(p_nota, '')) end);
      if p_si then f := f || jsonb_build_object('validada_at', ahora, 'validada_por', yo); end if;
    end if;
    nf := nf || jsonb_build_array(f);
  end loop;
  if not ok then raise exception 'Ya está decidido o no te corresponde'; end if;
  update items set data = jsonb_set(data, '{facturas}', nf), updated_by = yo where id = p_item;
end $$;
revoke all on function public.obra_vb_decidir(bigint, text, boolean, text) from public, anon;
grant execute on function public.obra_vb_decidir(bigint, text, boolean, text) to authenticated, service_role;

create or replace function public.archivo_para_aprobar(p_ref text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from obra_aprobaciones a join obra_subcontratas s on s.id = any(a.subcontratas) and s.company_id = a.company_id
                  where a.company_id = public.app_empresa_actual() and lower(a.aprobador) = public.app_usuario_actual() and p_ref = any(s.archivos))
      or exists (select 1 from items i join boards b on b.id = i.board_id join spaces s on s.id = b.space_id
                   cross join lateral jsonb_array_elements(case when jsonb_typeof(i.data -> 'facturas') = 'array' then i.data -> 'facturas' else '[]'::jsonb end) f
                  where s.company_id = public.app_empresa_actual() and lower(f -> 'vb_extra' ->> 'a') = public.app_usuario_actual()
                    and jsonb_typeof(f -> 'archivos') = 'array' and f -> 'archivos' ? p_ref) $$;
revoke all on function public.archivo_para_aprobar(text) from public, anon, authenticated;
grant execute on function public.archivo_para_aprobar(text) to service_role;

-- 6) Ajustes mínimos en funciones que ya existen: se cambia solo la línea indicada sobre su versión actual
--    (otros cambios recientes en ellas se conservan) y, si esa línea no está, la migración se para.
create or replace function pg_temp.cambia(p_fn regprocedure, p_de text, p_a text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_a in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_de, ''))) / length(p_de) <> 1 then raise exception 'No encuentro la línea que hay que cambiar en %', p_fn; end if;
  execute replace(d, p_de, p_a);
end $$;

-- Un administrador con supervisor no se aprueba a sí mismo lo que ha pedido a otra persona
select pg_temp.cambia('acuerdo_decidir(bigint,text,text)',
  'if lower(coalesce(v_a.aprobador, '''')) <> me and not public.is_admin() then',
  'if lower(coalesce(v_a.aprobador, '''')) <> me and (not public.is_admin() or lower(coalesce(v_a.propuesto_por, '''')) = me) then');
select pg_temp.cambia('obra_decidir_aprobacion(bigint,text,text,text)',
  'if lower(a.aprobador) <> yo and not public.app_es_admin_empresa() then',
  'if lower(a.aprobador) <> yo and (not public.app_es_admin_empresa() or lower(a.pedida_por) = yo) then');
select pg_temp.cambia('obra_aprobacion_ver(bigint)',
  '(lower(a.aprobador) = yo or public.app_es_admin_empresa())',
  '(lower(a.aprobador) = yo or (public.app_es_admin_empresa() and lower(a.pedida_por) <> yo))');
-- Documentos de lo que te piden aprobar
-- (solo verlos: borrar o procesar sigue siendo de quien tiene el grupo)
select pg_temp.cambia('archivo_autorizar(text,text,text)', 'or not archivo_puede(m[1], m[2])',
  'or not (archivo_puede(m[1], m[2]) or (p_accion in (''ver'', ''miniatura'') and archivo_para_aprobar(p_ref)))');
-- Peticiones: el visto bueno lleva el motivo, sus documentos y si la persona puede abrir la ficha
select pg_temp.cambia('mis_pendientes()',
  'nullif(f ->> ''proveedor'', ''''), public.aviso_eur(nullif(f ->> ''importe'', '''')::numeric)),',
  'nullif(f ->> ''proveedor'', ''''), public.aviso_eur(nullif(f ->> ''importe'', '''')::numeric), nullif(nullif(f -> ''vb_extra'' ->> ''motivo'', ''''), ''presupuesto'')),
             ''archivos'', case when jsonb_typeof(f -> ''archivos'') = ''array'' then f -> ''archivos'' else ''[]''::jsonb end, ''ficha'', public.can_space(b.space_id),');
select pg_temp.cambia('seguridad_revisar_sesiones()', 'reinicia su acceso.', 'envíale una contraseña nueva desde Equipo y accesos: cierra sus sesiones.');
