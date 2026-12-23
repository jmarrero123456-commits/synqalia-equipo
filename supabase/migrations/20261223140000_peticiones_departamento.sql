-- Peticiones por departamento (franja de arriba e Inicio): cada petición que espera una decisión lleva su «depto».
-- Elegido por Jaime el 23/12/2026: obras, franquicias, propios, expansion y otras; altas y aperturas de salón, a Expansión.
-- Solo añade ese dato a mis_pendientes() y tk_pendientes(): quién ve cada petición no cambia. No toca tablas ni datos.
-- Un módulo nuevo que no diga su departamento cae en «otras»: nunca se pierde.

create or replace function public.peticion_depto(p_tipo text, p_space text default null, p_propio boolean default null, p_clase text default null)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select case
    when p_tipo in ('obra_aprobacion', 'obra', 'visto_bueno', 'presupuesto') then case when p_space = 'expansion' then 'expansion' else 'obras' end
    when p_tipo = 'acuerdo' then 'franquicias'
    when p_tipo = 'salon' and p_clase in ('alta', 'apertura') then 'expansion'
    when p_tipo in ('salon', 'resena', 'ticket') then case p_propio when true then 'propios' when false then 'franquicias' else 'otras' end
    when p_space = 'works' then 'obras'
    when p_space in ('franquicias', 'propios', 'expansion') then p_space
    else 'otras' end $$;
revoke all on function public.peticion_depto(text, text, boolean, text) from public, anon;
grant execute on function public.peticion_depto(text, text, boolean, text) to authenticated;

create or replace function public.tk_pendientes(p_company text, p_mail text) returns setof jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('tipo', 'ticket', 'depto', public.peticion_depto('ticket', null, p.origen = 'propio'), 'grupo', 'Franquiciados', 'id', p.id, 'titulo', 'Responder ' || tk_codigo(p.numero) || ': ' || p.asunto,
           'texto', concat_ws(' · ', l.nombre, d.nombre, case when p.vence_at < now() then 'fuera de plazo' end), 'de', p.autor_nombre, 'desde', p.created_at, 'enlace', tk_enlace(p.id))
    from tk_peticiones p join tk_departamentos d on d.company_id = p.company_id and d.id = p.departamento left join locales l on l.id = p.local_id
   where p.company_id = p_company and p.vence_at is not null and p.estado <> 'resuelta' and p_mail in (select tk_destinatarios(p.id)) $$;
revoke all on function public.tk_pendientes(text, text) from public, anon, authenticated;

create or replace function public.mis_pendientes() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  with yo as (select public.app_usuario_actual() mail, public.app_empresa_actual() emp, coalesce(public.is_admin(), false) adm)
  select coalesce(jsonb_agg(x order by x ->> 'desde'), '[]'::jsonb) from (
    select jsonb_build_object('tipo', 'obra_aprobacion', 'depto', public.peticion_depto('obra_aprobacion', 'works'), 'grupo', 'Obras', 'id', a.id, 'titulo', 'Aprobar presupuesto de obra',
             'texto', a.proyecto || ' · ' || case a.alcance when 'obra' then 'obra completa' else 'partida' end || ' · ' || coalesce(public.aviso_eur(a.importe), ''),
             'de', public.obra_nombre(a.pedida_por), 'desde', a.created_at, 'enlace', 'obra-aprobar.html?id=' || a.id) x
      from yo, obra_aprobaciones a
     where a.company_id = yo.emp and a.estado = 'pedida' and lower(a.aprobador) = yo.mail
    union all
    -- obras de los tableros de Works
    select jsonb_build_object('tipo', 'obra', 'depto', public.peticion_depto('obra', b.space_id), 'grupo', 'Obras', 'id', i.id, 'titulo', 'Aprobar obra: ' || i.name,
             'texto', coalesce(public.aviso_eur(coalesce(nullif(i.data -> 'aprobacion' ->> 'importe', '')::numeric, nullif(i.data ->> 'presupuesto_total', '')::numeric)), 'Sin importe'),
             'de', case when i.data -> 'aprobacion' ->> 'pedida_por' like '%@%' then persona_nombre(yo.emp, i.data -> 'aprobacion' ->> 'pedida_por') end,
             'desde', coalesce(nullif(i.data -> 'aprobacion' ->> 'pedida_at', '')::timestamptz, i.updated_at),
             'enlace', './?z=equipo&item=' || i.id || '#board-' || i.board_id)
      from yo, items i join boards b on b.id = i.board_id join spaces s on s.id = b.space_id
     where yo.adm and s.company_id = yo.emp and i.parent_id is null and i.data -> 'aprobacion' ->> 'estado' = 'pedida'
    union all
    -- presupuestos y facturas que pasan de lo aceptado
    select jsonb_build_object('tipo', 'visto_bueno', 'depto', public.peticion_depto('visto_bueno', b.space_id), 'grupo', 'Obras', 'id', i.id || '-' || (f ->> 'id'),
             'titulo', case f ->> 'tipo' when 'presupuesto' then 'Aceptar presupuesto de obra' else 'Dar visto bueno extraordinario' end,
             'texto', concat_ws(' · ', i.name, nullif(f ->> 'proveedor', ''), public.aviso_eur(nullif(f ->> 'importe', '')::numeric)),
             'de', persona_nombre(yo.emp, f -> 'vb_extra' ->> 'por'), 'desde', coalesce(nullif(f -> 'vb_extra' ->> 'at', '')::timestamptz, i.updated_at),
             'enlace', './?z=equipo&item=' || i.id || '#board-' || i.board_id)
      from yo, items i join boards b on b.id = i.board_id join spaces s on s.id = b.space_id
           cross join lateral jsonb_array_elements(case when jsonb_typeof(i.data -> 'facturas') = 'array' then i.data -> 'facturas' else '[]'::jsonb end) f
     where s.company_id = yo.emp and f -> 'vb_extra' ->> 'estado' = 'pedida' and lower(f -> 'vb_extra' ->> 'a') = yo.mail
    union all
    select jsonb_build_object('tipo', 'presupuesto', 'depto', public.peticion_depto('presupuesto', p.space_id), 'grupo', 'Obras', 'id', p.id, 'titulo', 'Aprobar presupuesto de obras ' || p.anio, 'texto', 'Enviado a dirección',
             'de', persona_nombre(p.company_id, p.enviado_por), 'desde', coalesce(p.enviado_at, p.created_at), 'enlace', './?z=equipo#space-' || p.space_id)
      from yo, obras_presupuestos p where yo.adm and p.company_id = yo.emp and p.estado = 'enviado'
    union all
    select jsonb_build_object('tipo', 'acuerdo', 'depto', public.peticion_depto('acuerdo'), 'grupo', 'Acuerdos', 'id', a.id, 'titulo',
             case a.tipo when 'plan_pago' then 'Aprobar plan de pago' when 'gestion_google' then 'Aprobar gestión de ficha de Google' else 'Aprobar bonificación de royalty' end,
             'texto', concat_ws(' · ', nullif(a.franquiciado ->> 'sociedad', ''), nullif(a.local_nombre, '')),
             'de', persona_nombre(a.company_id, a.propuesto_por), 'desde', coalesce(a.propuesto_at, a.created_at), 'enlace', 'acuerdos.html?id=' || a.id)
      from yo, acuerdos a where a.company_id = yo.emp and a.estado = 'pendiente' and lower(a.aprobador) = yo.mail
    union all
    select jsonb_build_object('tipo', 'salon', 'depto', public.peticion_depto('salon', null, l.propio, p.tipo), 'grupo', 'Salones', 'id', p.id,
             'titulo', case p.tipo when 'alta' then 'Aprobar alta de salón' when 'apertura' then 'Aprobar apertura de salón' else 'Aprobar cierre de salón' end,
             'texto', concat_ws(' · ', coalesce(l.nombre, p.datos ->> 'nombre'), to_char(p.fecha, 'DD/MM/YYYY'), p.motivo),
             'de', persona_nombre(p.company_id, p.pedida_por), 'desde', p.created_at,
             'enlace', case when p.local_id is null then 'index.html#maestro-agenda' else 'index.html#local-' || p.local_id end)
      from yo, local_peticiones p left join locales l on l.id = p.local_id
     where yo.adm and p.company_id = yo.emp and p.estado = 'pendiente'
    union all
    select jsonb_build_object('tipo', 'equipo', 'depto', public.peticion_depto('equipo', p.space_id), 'grupo', 'Equipo', 'id', p.id, 'titulo', 'Aprobar: ' || c.nombre, 'texto', p.titulo,
             'de', persona_nombre(p.company_id, p.pide_email), 'desde', p.updated_at, 'enlace', public.com_enlace(p.space_id, 'q', p.id))
      from yo, com_peticiones p join com_circuitos c on c.id = p.circuito_id
     where p.company_id = yo.emp and p.estado = 'pedida' and yo.mail in (select public.com_aprobadores(p.circuito_id))
    union all
    select jsonb_build_object('tipo', 'validacion', 'depto', public.peticion_depto('validacion', p.space_id), 'grupo', 'Equipo', 'id', p.id, 'titulo', 'Validar: ' || p.titulo, 'texto', 'Apruébalo o pide cambios',
             'de', persona_nombre(p.company_id, p.autor_email), 'desde', coalesce(p.enviada_at, p.created_at), 'enlace', public.com_enlace(p.space_id, 'p', p.id))
      from yo, com_publicaciones p join com_destinatarios d on d.pub_id = p.id
     where p.company_id = yo.emp and p.tipo = 'validacion' and p.estado = 'enviada' and lower(d.email) = yo.mail and d.respondido_at is null
    union all
    select jsonb_build_object('tipo', 'resena', 'depto', public.peticion_depto('resena', null, l.propio), 'grupo', 'Reseñas', 'id', k.id,
             'titulo', case k.estado when 'propuesta' then 'Revisar y publicar la respuesta a una reseña' else 'Responder una reseña' end,
             'texto', concat_ws(' · ', l.nombre, nullif(left(k.propuesta, 120), '')),
             'de', persona_nombre(k.company_id, case k.estado when 'propuesta' then k.propuesta_por else k.pedido_por end),
             'desde', k.asignado_at, 'enlace', './#resenas-propios')
      from yo, google_casos k left join locales l on l.id = k.local_id
     where k.company_id = yo.emp and lower(k.asignado_email) = yo.mail
       and (k.estado = 'propuesta' or (k.estado = 'pedido' and coalesce(k.pedido_por, k.propuesta_por) is not null))
    union all
    select jsonb_build_object('tipo', 'publicacion', 'depto', public.peticion_depto('publicacion'), 'grupo', 'Reseñas', 'id', g.id, 'titulo', 'Aprobar publicación en Google',
             'texto', coalesce(nullif(g.titulo, ''), left(g.texto, 120)), 'de', persona_nombre(g.company_id, g.created_by), 'desde', g.created_at, 'enlace', './#resenas')
      from yo, google_posts g where g.company_id = yo.emp and g.estado = 'pendiente' and public.google_marketing_de(g.company_id) = yo.mail
    union all
    select jsonb_build_object('tipo', 'ia', 'depto', public.peticion_depto('ia'), 'grupo', 'Permisos', 'id', q.id, 'titulo', 'Aprobar saldo de IA',
             'texto', concat_ws(' · ', public.aviso_eur(q.importe_eur), nullif(q.nota, '')),
             'de', persona_nombre(q.company_id, q.solicitado_por), 'desde', q.created_at, 'enlace', 'mi.html#ia')
      from yo, ia_solicitudes q where yo.adm and q.company_id = yo.emp and q.tipo = 'solicitud' and q.estado = 'pendiente'
    union all
    select jsonb_build_object('tipo', 'descarga', 'depto', public.peticion_depto('descarga'), 'grupo', 'Permisos', 'id', p.id, 'titulo', 'Permiso para descargar', 'texto', p.nombre || ' · ' || p.motivo,
             'de', persona_nombre(p.company_id, p.email), 'desde', p.created_at, 'enlace', 'seguridad.html')
      from yo, descarga_peticiones p where yo.adm and p.company_id = yo.emp and p.estado = 'pendiente'
    union all
    -- peticiones del portal del franquiciado (y las demás del motor común) que esperan su respuesta
    select t from yo, lateral public.tk_pendientes(yo.emp, yo.mail) t) s $$;
revoke all on function public.mis_pendientes() from public, anon;
grant execute on function public.mis_pendientes() to authenticated;
