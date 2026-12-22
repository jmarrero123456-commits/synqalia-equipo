-- «Ver como franquiciado» (Jaime, 22/12/2026): el administrador recorre el portal de cualquier franquiciado con su propia sesión
-- de Synqalia, tenga o no usuario ese franquiciado. Solo lectura: no marca leídos, no crea nada y no sale ningún correo.
-- Las funciones de lectura del portal aceptan -persona como «propietario de vista»; solo las llama el servidor o pf_ver().
-- Requiere 20261222271000_portal_franquiciado.sql.

-- Quién mira: un usuario del portal (positivo) o la vista de una persona franquiciada (negativo), que no existe en pf_usuarios
create or replace function public.pf_quien(p_u bigint) returns setof pf_usuarios
language sql stable security definer set search_path = public as $$
  select * from pf_usuarios where p_u > 0 and id = p_u and activo
  union all
  select v.* from items i
    join lateral (select e.company_id from local_etapas e where e.franq_persona_id = i.id and e.hasta is null and e.modelo = 'franquicia' limit 1) c on true
    cross join lateral jsonb_populate_record(null::pf_usuarios, jsonb_build_object('id', p_u, 'company_id', c.company_id, 'email', coalesce(i.data ->> 'email', ''),
      'nombre', i.name, 'rol', 'propietario', 'persona_id', i.id, 'activo', true)) v
   where p_u < 0 and i.id = -p_u $$;

create or replace function public.pf_locales(p_u bigint) returns setof bigint
language sql stable security definer set search_path = public as $$
  select distinct l.id from pf_quien(p_u) u join local_etapas e on e.franq_persona_id = u.persona_id and e.company_id = u.company_id and e.hasta is null and e.modelo = 'franquicia'
    join locales l on l.id = e.local_id and l.company_id = u.company_id
   where u.rol <> 'salon' or l.id = u.local_id $$;
create or replace function public.pf_peticiones(p_u bigint) returns setof bigint
language sql stable security definer set search_path = public as $$
  select p.id from pf_quien(p_u) u join tk_peticiones p on p.company_id = u.company_id and p.origen = 'franquiciado' and p.autor_grupo = u.persona_id
   where p.local_id in (select pf_locales(p_u))
     and (u.rol <> 'salon' or exists (select 1 from pf_usuarios a where a.id = p.autor_ref and a.rol = 'salon')) $$;
create or replace function public.pf_contenidos_de(p_u bigint) returns setof bigint
language sql stable security definer set search_path = public as $$
  select c.id from pf_quien(p_u) u join pf_contenidos c on c.company_id = u.company_id and c.estado = 'publicado'
   where c.marca is null or c.marca in (select l.marca from locales l where l.id in (select pf_locales(p_u))) $$;

create or replace function public.pf_inicio(p_u bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  with u as (select * from pf_quien(p_u)), ls as (select pf_locales(p_u) id)
  select jsonb_build_object(
    'yo', jsonb_build_object('nombre', u.nombre, 'email', u.email, 'rol', u.rol),
    'salones', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'nombre', l.nombre, 'marca', l.marca, 'ciudad', l.ciudad,
        'area_manager', (select m.name from members m where m.company_id = u.company_id and lower(m.email) = tk_area_manager(u.company_id, l.id))) order by l.nombre), '[]') from locales l where l.id in (select id from ls)),
    'temas', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'clave', t.clave, 'nombre', t.nombre, 'descripcion', t.descripcion, 'campo', t.campo, 'campo_ayuda', t.campo_ayuda,
        'texto_ayuda', t.texto_ayuda, 'urgencia', t.urgencia, 'departamento', pf_dep_nombre(t.company_id, t.departamento),
        'plazo', tk_plazo_txt(t.company_id, tk_plazo_min(t.id, 2)), 'plazo_urgente', case when t.urgencia is not null then tk_plazo_txt(t.company_id, tk_plazo_min(t.id, 1)) end) order by t.orden), '[]')
        from tk_temas t where t.company_id = u.company_id and t.origen = 'franquiciado' and t.activo),
    'peticiones', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'codigo', tk_codigo(p.numero), 'asunto', p.asunto, 'estado', p.estado, 'local_id', p.local_id,
        'departamento', pf_dep_nombre(p.company_id, p.departamento), 'creada', p.created_at, 'actualizada', p.updated_at, 'autor', p.autor_nombre) order by p.updated_at desc), '[]')
        from (select * from tk_peticiones where id in (select pf_peticiones(p_u)) order by updated_at desc limit 300) p),
    'contenidos', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'tipo', c.tipo, 'categoria', c.categoria, 'marca', c.marca, 'mes', c.mes, 'titulo', c.titulo,
        'publicado', c.publicado_at, 'leido', exists (select 1 from pf_lecturas r where r.contenido_id = c.id and r.usuario_id = p_u)) order by coalesce(c.mes, c.publicado_at::date) desc, c.id desc), '[]')
        from pf_contenidos c where c.id in (select pf_contenidos_de(p_u))),
    'marcas', (select coalesce(jsonb_agg(jsonb_build_object('marca', m.marca, 'web', m.web, 'instagram', m.instagram, 'material', m.material,
        'mia', m.marca in (select l.marca from locales l where l.id in (select id from ls))) order by m.orden, m.marca), '[]') from pf_marcas m where m.company_id = u.company_id),
    'usuarios', case when u.rol <> 'salon' then (select coalesce(jsonb_agg(jsonb_build_object('nombre', x.nombre, 'email', x.email, 'rol', x.rol, 'local_id', x.local_id, 'ultimo', x.ultimo_acceso) order by x.id), '[]')
        from pf_usuarios x where x.persona_id = u.persona_id and x.company_id = u.company_id and x.activo) end)
  from u $$;

-- Escribir y resolver: nunca desde una vista
create or replace function public.pf_escribir(p_u bigint, p_id bigint, p_texto text, p_adjuntos text[]) returns void
language plpgsql security definer set search_path = public as $$
declare u pf_usuarios;
begin
  if p_u is null or p_u <= 0 then raise exception 'Es una vista de solo lectura'; end if;
  select * into u from pf_usuarios where id = p_u and activo;
  if p_id not in (select pf_peticiones(p_u)) then raise exception 'Petición no encontrada'; end if;
  perform tk_autor_escribe(p_id, u.nombre, u.email, p_texto, pf_adj_ok(p_u, p_adjuntos));
end $$;
create or replace function public.pf_resolver(p_u bigint, p_id bigint, p_valoracion int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_u is null or p_u <= 0 then raise exception 'Es una vista de solo lectura'; end if;
  if p_id not in (select pf_peticiones(p_u)) then raise exception 'Petición no encontrada'; end if;
  perform tk_autor_resuelve(p_id, (select nombre from pf_usuarios where id = p_u), p_valoracion);
end $$;

-- Lo que pide la vista. Solo el administrador, y solo franquiciados de su empresa. Al abrirla queda registrado.
create or replace function public.pf_ver(p_persona bigint, p_que text default 'inicio', p_id bigint default null, p_i int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual();
begin
  if not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if not exists (select 1 from local_etapas e where e.franq_persona_id = p_persona and e.company_id = co and e.hasta is null and e.modelo = 'franquicia') then
    raise exception 'Franquiciado no encontrado'; end if;
  case p_que
    when 'inicio' then
      insert into audit_log (company_id, owner, accion, detalle) values (co, app_uid(), 'portal.ver_como', jsonb_build_object('persona', p_persona));
      return pf_inicio(-p_persona);
    when 'peticion' then return pf_peticion(-p_persona, p_id);
    when 'leer' then return pf_contenido(-p_persona, p_id);
    when 'archivo_mensaje' then return to_jsonb(pf_archivo(-p_persona, p_id, p_i, null));
    when 'archivo_contenido' then return to_jsonb(pf_archivo(-p_persona, null, null, p_id));
    else raise exception 'Es una vista de solo lectura';
  end case;
end $$;

revoke all on function public.pf_quien(bigint), public.pf_ver(bigint, text, bigint, int) from public, anon, authenticated;
grant execute on function public.pf_quien(bigint), public.pf_ver(bigint, text, bigint, int) to service_role;
grant execute on function public.pf_ver(bigint, text, bigint, int) to authenticated;
