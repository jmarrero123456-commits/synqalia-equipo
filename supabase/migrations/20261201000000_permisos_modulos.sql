-- Permisos por persona y módulo (Mi trabajo, Xima). Equipo sigue con space_members.
-- members.modulos = {"mi": ["tareas","notas","lista","mensajes","asistente", ...], "xima": true|false}
--   · administradores: todo, siempre.
--   · sin modulos (null): Hoy + Tareas, Notas, Listas y Mensajes; sin Asistente ni Xima.
-- Claves de Mi trabajo (= vistas de mi.html): correo, mensajes, reuniones (Agenda), tareas, catchups (Reuniones),
--   grabaciones, notas, lista, asistente, ia (IA y saldo). «hoy» siempre.
-- Se comprueba en el servidor: Xima (xima_puede, RLS de xima_docs) y Asistente (ia_reservar). SQL estándar.

alter table public.members add column if not exists modulos jsonb;

create or replace function public.puede_modulo(p_email text, p_mod text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((
    select case
      when m.role = 'admin' then true
      when p_mod = 'hoy' then true
      when p_mod = 'xima' then coalesce((m.modulos->>'xima')::boolean, false)
      else coalesce(m.modulos->'mi', '["tareas","notas","lista","mensajes"]'::jsonb) ? p_mod
    end
    from public.members m where lower(m.email) = lower(p_email) limit 1), false)
$$;

create or replace function public.app_puede(p_mod text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.puede_modulo(public.app_usuario_actual(), p_mod)
$$;

-- Lo que puede ver la persona que ha entrado (para pintar menús)
create or replace function public.mis_modulos()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when m.role = 'admin' then jsonb_build_object('admin', true)
    else jsonb_build_object('admin', false,
      'mi', coalesce(m.modulos->'mi', '["tareas","notas","lista","mensajes"]'::jsonb),
      'xima', coalesce((m.modulos->>'xima')::boolean, false)) end
  from public.members m where lower(m.email) = public.app_usuario_actual() limit 1
$$;
grant execute on function public.puede_modulo(text, text) to authenticated;
grant execute on function public.app_puede(text) to authenticated;
grant execute on function public.mis_modulos() to authenticated;

-- Xima: ya no por estar en Works/Expansión, sino por permiso explícito
create or replace function public.xima_puede()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.app_es_admin_empresa() or public.app_puede('xima')
$$;

-- Asistente: el motor de IA lo rechaza si la persona no tiene el módulo
do $$
declare d text; ancla text := '  select * into e from public.empresas where id = p_company;';
begin
  d := pg_get_functiondef('public.ia_reservar(text,text,text,text,uuid,text,text,text,integer,integer)'::regprocedure);
  if position('sin_permiso_asistente' in d) = 0 then
    if position(ancla in d) = 0 then raise exception 'ia_reservar: no se encuentra el punto de inserción'; end if;
    d := replace(d, ancla,
      '  if p_funcion like ''asistente%'' and not public.puede_modulo(p_usuario, ''asistente'') then' || chr(10) ||
      '    return jsonb_build_object(''ok'', false, ''codigo'', ''no_autorizado'', ''detalle'', ''sin_permiso_asistente'');' || chr(10) ||
      '  end if;' || chr(10) || ancla);
    execute d;
  end if;
end $$;

-- Auditoría de cambios de permisos (módulos, rol y grupos de trabajo)
create or replace function public.audit_permisos()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_table_name = 'members' then
    if new.modulos is distinct from old.modulos or new.role is distinct from old.role then
      insert into public.audit_log (company_id, owner, accion, detalle)
      values (coalesce(new.company_id, 'provalliance'), auth.uid(), 'permisos.modulos',
              jsonb_build_object('email', new.email, 'por', public.app_usuario_actual(),
                                 'antes', jsonb_build_object('role', old.role, 'modulos', old.modulos),
                                 'despues', jsonb_build_object('role', new.role, 'modulos', new.modulos)));
    end if;
    return new;
  else
    insert into public.audit_log (company_id, owner, accion, detalle)
    values ('provalliance', auth.uid(), case when tg_op = 'INSERT' then 'permisos.grupo_alta' else 'permisos.grupo_baja' end,
            jsonb_build_object('email', coalesce(new.email, old.email), 'grupo', coalesce(new.space_id, old.space_id), 'por', public.app_usuario_actual()));
    return coalesce(new, old);
  end if;
end $$;
create trigger members_audit_permisos after update on public.members for each row execute function public.audit_permisos();
create trigger space_members_audit after insert or delete on public.space_members for each row execute function public.audit_permisos();

-- Olga (Works), Belén y Andrea (Expansión 26): Tareas, Notas, Listas, Mensajes y Asistente; Xima sí
update public.members set modulos = '{"mi": ["tareas","notas","lista","mensajes","asistente"], "xima": true}'::jsonb
 where lower(email) in ('olga.valladolid@provalliance.es', 'b.mahiques@correo-provalliance.es', 'a.bravo@correo-provalliance.es');

-- Registro de cada vez que un administrador usa «Ver como» (solo administradores)
create or replace function public.audit_ver_como(p_email text)
returns void language sql volatile security definer set search_path to 'public' as $$
  insert into public.audit_log (company_id, owner, accion, detalle)
  select coalesce(public.app_empresa_actual(), 'provalliance'), auth.uid(), 'permisos.ver_como',
         jsonb_build_object('email', lower(p_email), 'por', public.app_usuario_actual())
  where public.app_es_admin_empresa()
$$;
grant execute on function public.audit_ver_como(text) to authenticated;
