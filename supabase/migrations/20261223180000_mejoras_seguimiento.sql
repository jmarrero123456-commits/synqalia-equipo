-- Buzón de mejoras: seguir lo aprobado hasta que está hecho (23/12/2026)
-- Cada mejora guarda el enlace al trabajo (PR o hilo). Solo lo ve el administrador.
-- mejora_avance() la llama quien desarrolla, desde el servidor: ningún usuario de la web tiene permiso para usarla.
-- Al pasar a «revisar» (Lista para probar) la mejora vuelve a la campana del administrador.
-- Portable: PostgreSQL estándar. Solo añade: no cambia datos existentes.
alter table public.mejoras add column if not exists enlace text check (length(enlace) <= 500 and enlace ~ '^https://(github\.com|claude\.ai)/');

create or replace function public.mejora_avance(p_empresa text, p_id bigint, p_estado text, p_enlace text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m mejoras;
begin
  if p_estado is null or p_estado not in ('desarrollo', 'revisar') then raise exception 'Estado no válido: usa desarrollo o revisar'; end if;
  select * into m from mejoras where id = p_id and company_id = p_empresa for update;
  if not found then raise exception 'No existe esta propuesta'; end if;
  if m.estado not in ('aprobada', 'desarrollo', 'revisar') then raise exception 'Solo se puede avanzar una mejora aprobada (está %)', m.estado; end if;
  update mejoras set estado = p_estado, enlace = coalesce(p_enlace, enlace), dev_leido = (p_estado <> 'revisar'), updated_at = now() where id = p_id;
  insert into audit_log(company_id, owner, accion, detalle)
  values (p_empresa, null, 'mejoras.avance', jsonb_strip_nulls(jsonb_build_object('id', p_id, 'antes', m.estado, 'despues', p_estado, 'enlace', p_enlace)));
end $$;
revoke all on function public.mejora_avance(text, bigint, text, text) from public, anon, authenticated;

-- Las mismas funciones de siempre, con el enlace añadido para el administrador
create or replace function public.mejoras_lista() returns jsonb
language sql stable security definer set search_path = public as $$
  with yo as (select app_empresa_actual() co, me_email() em, is_admin() dev),
  f as (
    select m.*, p.estado as estado_principal, yo.dev,
           (select x.texto from mejora_mensajes x where x.mejora_id = m.id and x.de_dev order by x.id desc limit 1) as respuesta,
           (select count(*) from mejoras h where h.unida_a = m.id) as unidas
      from yo join mejoras m on m.company_id = yo.co and (yo.dev or m.email = yo.em)
      left join mejoras p on p.id = m.unida_a
     order by m.updated_at desc limit 1000)
  select jsonb_build_object(
    'dev', (select dev from yo),
    'abierto', exists (select 1 from mejora_ajustes a, yo where a.company_id = yo.co and a.abierto),
    'lista', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'tipo', tipo, 'titulo', titulo, 'modulo', modulo, 'creada', created_at, 'cambio', updated_at,
        'estado', case when not dev and estado = 'revisar' then 'desarrollo' else estado end,
        'estado_principal', case when not dev and estado_principal = 'revisar' then 'desarrollo' else estado_principal end,
        'nuevo', case when dev then not dev_leido else not sol_leido end,
        'respuesta', left(respuesta, 200))
      || case when dev then jsonb_build_object('de', persona_nombre(company_id, email), 'grupo', grupo, 'unida_a', unida_a, 'unidas', unidas, 'enlace', enlace) else '{}'::jsonb end
      order by updated_at desc) from f), '[]'::jsonb))
  where mejora_acceso() $$;

create or replace function public.mejora_detalle(p_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  with yo as (select app_empresa_actual() co, me_email() em, is_admin() dev),
  m as (select x.*, yo.dev from yo join mejoras x on x.id = p_id and x.company_id = yo.co and (yo.dev or x.email = yo.em))
  select jsonb_build_object(
      'id', m.id, 'tipo', m.tipo, 'titulo', m.titulo, 'problema', m.problema, 'deseo', m.deseo, 'impacto', m.impacto,
      'modulo', m.modulo, 'pantalla', m.pantalla, 'creada', m.created_at,
      'estado', case when not m.dev and m.estado = 'revisar' then 'desarrollo' else m.estado end,
      'estado_principal', (select case when not m.dev and p.estado = 'revisar' then 'desarrollo' else p.estado end from mejoras p where p.id = m.unida_a),
      'mensajes', coalesce((select jsonb_agg(jsonb_build_object('dev', x.de_dev, 'accion', x.accion, 'texto', x.texto, 'fecha', x.created_at) order by x.id)
                              from mejora_mensajes x where x.mejora_id = m.id), '[]'::jsonb),
      'archivos', coalesce((select jsonb_agg(jsonb_build_object('ref', a.ref, 'nombre', a.nombre) order by a.id)
                              from mejora_archivos a where a.mejora_id = m.id), '[]'::jsonb))
    || case when m.dev then jsonb_build_object(
      'de', persona_nombre(m.company_id, m.email), 'grupo', m.grupo, 'unida_a', m.unida_a, 'enlace', m.enlace,
      'unidas', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'titulo', h.titulo, 'de', persona_nombre(h.company_id, h.email)) order by h.id)
                            from mejoras h where h.unida_a = m.id), '[]'::jsonb),
      'encargo', (select jsonb_build_object('version', e.version, 'que', e.que, 'donde', e.donde, 'quien', e.quien, 'comprobar', e.comprobar, 'fecha', e.aprobado_at)
                    from mejora_encargos e where e.mejora_id = m.id order by e.version desc limit 1)) else '{}'::jsonb end
  from m where mejora_acceso() $$;
