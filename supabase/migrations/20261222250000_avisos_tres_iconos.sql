-- Avisos en tres sitios, sin repetir ninguno (Jaime, 22/12/2026):
--   Peticiones: lo que espera una decisión de la persona. Sale de los datos vivos (mis_pendientes), no de los avisos:
--               en cuanto se decide, desaparece. Es lo único en rojo.
--   Mensajes:   lo que cuenta o contesta alguien (comunicados, respuestas, menciones, notas, decisiones sobre lo que pediste).
--   Alarmas:    vencimientos y lo suyo con fecha (tareas, notas), solo lo de hoy y lo vencido, agrupado.
--   Los de seguridad (permisos, entradas) siguen solo en Seguridad y descargas.
-- Para una petición nueva: su aviso se titula «Te piden …» y lo pendiente se añade a mis_pendientes.

-- A qué sitio va cada aviso guardado. 'peticion' y 'resena' no se enseñan: su versión viva sale en Peticiones o Alarmas.
create or replace function public.aviso_clase(p_tipo text, p_titulo text, p_enlace text, p_actor text) returns text
language sql immutable set search_path to 'public' as $$
  select case
    when p_tipo = 'comunicado' and p_enlace = 'seguridad.html' then 'seguridad'
    when p_titulo ~ '^(Te piden |Corregida: |Para validar: |Te devuelven la respuesta de una reseña|Respuesta lista para publicar|Publicación para aprobar)' then 'peticion'
    when p_titulo ~ '^(Reseña de \d|Recordatorio: reseña sin responder)' then 'resena'
    when coalesce(p_actor, '') not like '%@%' and (p_tipo in ('comunicado', 'tablero') or p_titulo ~ '^Reseña sin responder') then 'alarma'
    else 'mensaje' end $$;

-- Todo lo que espera una decisión de quien pregunta, venga del módulo que venga
create or replace function public.mis_pendientes() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  with yo as (select public.app_usuario_actual() mail, public.app_empresa_actual() emp, coalesce(public.is_admin(), false) adm)
  select coalesce(jsonb_agg(x order by x ->> 'desde'), '[]'::jsonb) from (
    select jsonb_build_object('tipo', 'obra_aprobacion', 'grupo', 'Obras', 'id', a.id, 'titulo', 'Aprobar presupuesto de obra',
             'texto', a.proyecto || ' · ' || case a.alcance when 'obra' then 'obra completa' else 'partida' end || ' · ' || coalesce(public.aviso_eur(a.importe), ''),
             'de', public.obra_nombre(a.pedida_por), 'desde', a.created_at, 'enlace', 'obra-aprobar.html?id=' || a.id) x
      from yo, obra_aprobaciones a
     where a.company_id = yo.emp and a.estado = 'pedida' and lower(a.aprobador) = yo.mail
    union all
    -- obras de los tableros de Works
    select jsonb_build_object('tipo', 'obra', 'grupo', 'Obras', 'id', i.id, 'titulo', 'Aprobar obra: ' || i.name,
             'texto', coalesce(public.aviso_eur(coalesce(nullif(i.data -> 'aprobacion' ->> 'importe', '')::numeric, nullif(i.data ->> 'presupuesto_total', '')::numeric)), 'Sin importe'),
             'de', case when i.data -> 'aprobacion' ->> 'pedida_por' like '%@%' then persona_nombre(yo.emp, i.data -> 'aprobacion' ->> 'pedida_por') end,
             'desde', coalesce(nullif(i.data -> 'aprobacion' ->> 'pedida_at', '')::timestamptz, i.updated_at),
             'enlace', './?z=equipo&item=' || i.id || '#board-' || i.board_id)
      from yo, items i join boards b on b.id = i.board_id join spaces s on s.id = b.space_id
     where yo.adm and s.company_id = yo.emp and i.parent_id is null and i.data -> 'aprobacion' ->> 'estado' = 'pedida'
    union all
    -- presupuestos y facturas que pasan de lo aceptado
    select jsonb_build_object('tipo', 'visto_bueno', 'grupo', 'Obras', 'id', i.id || '-' || (f ->> 'id'),
             'titulo', case f ->> 'tipo' when 'presupuesto' then 'Aceptar presupuesto de obra' else 'Dar visto bueno extraordinario' end,
             'texto', concat_ws(' · ', i.name, nullif(f ->> 'proveedor', ''), public.aviso_eur(nullif(f ->> 'importe', '')::numeric)),
             'de', persona_nombre(yo.emp, f -> 'vb_extra' ->> 'por'), 'desde', coalesce(nullif(f -> 'vb_extra' ->> 'at', '')::timestamptz, i.updated_at),
             'enlace', './?z=equipo&item=' || i.id || '#board-' || i.board_id)
      from yo, items i join boards b on b.id = i.board_id join spaces s on s.id = b.space_id
           cross join lateral jsonb_array_elements(case when jsonb_typeof(i.data -> 'facturas') = 'array' then i.data -> 'facturas' else '[]'::jsonb end) f
     where s.company_id = yo.emp and f -> 'vb_extra' ->> 'estado' = 'pedida' and lower(f -> 'vb_extra' ->> 'a') = yo.mail
    union all
    select jsonb_build_object('tipo', 'presupuesto', 'grupo', 'Obras', 'id', p.id, 'titulo', 'Aprobar presupuesto de obras ' || p.anio, 'texto', 'Enviado a dirección',
             'de', persona_nombre(p.company_id, p.enviado_por), 'desde', coalesce(p.enviado_at, p.created_at), 'enlace', './?z=equipo#space-' || p.space_id)
      from yo, obras_presupuestos p where yo.adm and p.company_id = yo.emp and p.estado = 'enviado'
    union all
    select jsonb_build_object('tipo', 'acuerdo', 'grupo', 'Acuerdos', 'id', a.id, 'titulo',
             case a.tipo when 'plan_pago' then 'Aprobar plan de pago' when 'gestion_google' then 'Aprobar gestión de ficha de Google' else 'Aprobar bonificación de royalty' end,
             'texto', concat_ws(' · ', nullif(a.franquiciado ->> 'sociedad', ''), nullif(a.local_nombre, '')),
             'de', persona_nombre(a.company_id, a.propuesto_por), 'desde', coalesce(a.propuesto_at, a.created_at), 'enlace', 'acuerdos.html?id=' || a.id)
      from yo, acuerdos a where a.company_id = yo.emp and a.estado = 'pendiente' and lower(a.aprobador) = yo.mail
    union all
    select jsonb_build_object('tipo', 'salon', 'grupo', 'Salones', 'id', p.id,
             'titulo', case p.tipo when 'alta' then 'Aprobar alta de salón' when 'apertura' then 'Aprobar apertura de salón' else 'Aprobar cierre de salón' end,
             'texto', concat_ws(' · ', coalesce(l.nombre, p.datos ->> 'nombre'), to_char(p.fecha, 'DD/MM/YYYY'), p.motivo),
             'de', persona_nombre(p.company_id, p.pedida_por), 'desde', p.created_at,
             'enlace', case when p.local_id is null then 'index.html#maestro-agenda' else 'index.html#local-' || p.local_id end)
      from yo, local_peticiones p left join locales l on l.id = p.local_id
     where yo.adm and p.company_id = yo.emp and p.estado = 'pendiente'
    union all
    select jsonb_build_object('tipo', 'equipo', 'grupo', 'Equipo', 'id', p.id, 'titulo', 'Aprobar: ' || c.nombre, 'texto', p.titulo,
             'de', persona_nombre(p.company_id, p.pide_email), 'desde', p.updated_at, 'enlace', public.com_enlace(p.space_id, 'q', p.id))
      from yo, com_peticiones p join com_circuitos c on c.id = p.circuito_id
     where p.company_id = yo.emp and p.estado = 'pedida' and yo.mail in (select public.com_aprobadores(p.circuito_id))
    union all
    select jsonb_build_object('tipo', 'validacion', 'grupo', 'Equipo', 'id', p.id, 'titulo', 'Validar: ' || p.titulo, 'texto', 'Apruébalo o pide cambios',
             'de', persona_nombre(p.company_id, p.autor_email), 'desde', coalesce(p.enviada_at, p.created_at), 'enlace', public.com_enlace(p.space_id, 'p', p.id))
      from yo, com_publicaciones p join com_destinatarios d on d.pub_id = p.id
     where p.company_id = yo.emp and p.tipo = 'validacion' and p.estado = 'enviada' and lower(d.email) = yo.mail and d.respondido_at is null
    union all
    select jsonb_build_object('tipo', 'resena', 'grupo', 'Reseñas', 'id', k.id,
             'titulo', case k.estado when 'propuesta' then 'Revisar y publicar la respuesta a una reseña' else 'Responder una reseña' end,
             'texto', concat_ws(' · ', l.nombre, nullif(left(k.propuesta, 120), '')),
             'de', persona_nombre(k.company_id, case k.estado when 'propuesta' then k.propuesta_por else k.pedido_por end),
             'desde', k.asignado_at, 'enlace', './#resenas-propios')
      from yo, google_casos k left join locales l on l.id = k.local_id
     where k.company_id = yo.emp and lower(k.asignado_email) = yo.mail
       and (k.estado = 'propuesta' or (k.estado = 'pedido' and coalesce(k.pedido_por, k.propuesta_por) is not null))
    union all
    select jsonb_build_object('tipo', 'publicacion', 'grupo', 'Reseñas', 'id', g.id, 'titulo', 'Aprobar publicación en Google',
             'texto', coalesce(nullif(g.titulo, ''), left(g.texto, 120)), 'de', persona_nombre(g.company_id, g.created_by), 'desde', g.created_at, 'enlace', './#resenas')
      from yo, google_posts g where g.company_id = yo.emp and g.estado = 'pendiente' and public.google_marketing_de(g.company_id) = yo.mail
    union all
    select jsonb_build_object('tipo', 'ia', 'grupo', 'Permisos', 'id', q.id, 'titulo', 'Aprobar saldo de IA',
             'texto', concat_ws(' · ', public.aviso_eur(q.importe_eur), nullif(q.nota, '')),
             'de', persona_nombre(q.company_id, q.solicitado_por), 'desde', q.created_at, 'enlace', 'mi.html#ia')
      from yo, ia_solicitudes q where yo.adm and q.company_id = yo.emp and q.tipo = 'solicitud' and q.estado = 'pendiente'
    union all
    select jsonb_build_object('tipo', 'descarga', 'grupo', 'Permisos', 'id', p.id, 'titulo', 'Permiso para descargar', 'texto', p.nombre || ' · ' || p.motivo,
             'de', persona_nombre(p.company_id, p.email), 'desde', p.created_at, 'enlace', 'seguridad.html')
      from yo, descarga_peticiones p where yo.adm and p.company_id = yo.emp and p.estado = 'pendiente') s $$;

-- Lo de la red con fecha que lleva la persona: tareas de apertura o traspaso y reseñas malas sin atender
create or replace function public.mis_alarmas_red(p_hoy date) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  with yo as (select public.app_usuario_actual() mail, public.app_empresa_actual() emp),
  t as (select r.local_id, r.tarea, r.fecha_limite, l.nombre from yo, retro_tareas r left join locales l on l.id = r.local_id
         where r.company_id = yo.emp and lower(r.responsable_email) = yo.mail and r.estado in ('pendiente', 'en_curso') and r.fecha_limite <= p_hoy),
  k as (select c.asignado_at, l.nombre from yo, google_casos c left join locales l on l.id = c.local_id
         where c.company_id = yo.emp and lower(c.asignado_email) = yo.mail
           and (c.estado = 'nuevo' or (c.estado = 'pedido' and coalesce(c.pedido_por, c.propuesta_por) is null)))
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select jsonb_build_object('tipo', 'red', 'titulo', count(*) || case when count(*) = 1 then ' tarea de salón vencida o para hoy' else ' tareas de salones vencidas o para hoy' end,
             'texto', (select string_agg(coalesce(q.nombre || ': ', '') || q.tarea, ' · ') from (select * from t order by fecha_limite limit 3) q),
             'desde', min(fecha_limite), 'enlace', './?z=equipo#local-' || (array_agg(local_id order by fecha_limite))[1]) x
      from t having count(*) > 0
    union all
    select jsonb_build_object('tipo', 'resenas', 'titulo', count(*) || case when count(*) = 1 then ' reseña sin responder' else ' reseñas sin responder' end,
             'texto', string_agg(distinct nombre, ', '), 'desde', min(asignado_at), 'enlace', './#resenas-propios')
      from k having count(*) > 0) s $$;

-- Los tres sitios de una vez. Con los permisos de quien pregunta: cada persona lee solo lo suyo (RLS).
create or replace function public.mis_avisos(p_hoy date default null) returns jsonb
language sql stable set search_path to 'public' as $$
  with h as (select coalesce(p_hoy, (now() at time zone 'Europe/Madrid')::date) hoy),
  pend as (select public.mis_pendientes() j),
  enl as (select ltrim(e ->> 'enlace', './') e from pend, jsonb_array_elements(j) e),
  av as (select a.*, public.aviso_clase(a.tipo, a.titulo, a.enlace, a.actor_email) clase from avisos a where lower(a.email) = (select public.me_email())),
  men as (select * from av where clase = 'mensaje' and not (tipo = 'comunicado' and ltrim(coalesce(enlace, ''), './') in (select e from enl))),
  ult as (select * from men order by created_at desc limit 25),
  tar as (select d.id, d.data ->> 'titulo' titulo, d.data ->> 'vence' vence from h, personal_docs d
           where d.owner = (select public.app_uid()) and d.col = 'tareas' and coalesce(d.data ->> 'estado', '') <> 'hecha'
             and coalesce(d.data ->> 'espera', 'mia') not in ('tercero', 'vercon') and d.data ->> 'vence' ~ '^\d{4}-\d\d-\d\d' and d.data ->> 'vence' <= h.hoy::text
             -- igual que en Mi trabajo: con un avance posterior a la fecha y sin nuevo seguimiento, ya está gestionada
             and not coalesce(d.data ->> 'vence' < h.hoy::text and jsonb_typeof(d.data -> 'avances') = 'array' and jsonb_array_length(d.data -> 'avances') > 0
                      and coalesce(d.data -> 'avances' -> -1 ->> 'seguimiento', '') in ('', 'false') and left(d.data -> 'avances' -> -1 ->> 'fecha', 10) >= d.data ->> 'vence', false)),
  nota as (select d.id, coalesce(nullif(d.data ->> 'titulo', ''), 'Nota sin título') titulo, d.data ->> 'aviso' aviso from h, personal_docs d
            where d.owner = (select public.app_uid()) and d.col = 'lb_notas' and coalesce(d.data ->> 'archivada', '') <> 'true'
              and d.data ->> 'aviso' ~ '^\d{4}-\d\d-\d\d$' and d.data ->> 'aviso' <= h.hoy::text),
  mias as (
    select 1 o, jsonb_build_object('tipo', 'tareas', 'titulo', count(*) || case when count(*) = 1 then ' tarea vencida' else ' tareas vencidas' end,
             'texto', (select string_agg(q.titulo, ' · ') from (select titulo from tar, h where vence < hoy::text order by vence desc limit 3) q),
             'desde', max(vence), 'enlace', 'mi.html#tareas') x from tar, h where vence < hoy::text having count(*) > 0
    union all
    select 0, jsonb_build_object('tipo', 'tareas', 'titulo', count(*) || case when count(*) = 1 then ' tarea para hoy' else ' tareas para hoy' end,
             'texto', (select string_agg(q.titulo, ' · ') from (select titulo from tar, h where vence >= hoy::text limit 3) q),
             'desde', max(vence), 'enlace', 'mi.html#tareas') from tar, h where vence >= hoy::text having count(*) > 0
    union all
    select 2, jsonb_build_object('tipo', 'nota', 'titulo', 'Nota: ' || titulo, 'texto', 'Pediste que te avisara', 'desde', aviso, 'nota', id, 'enlace', 'mi.html#notas') from nota
    union all
    select 3, e from h, jsonb_array_elements(public.mis_alarmas_red(h.hoy)) e
    union all
    select 4, jsonb_build_object('tipo', 'aviso', 'id', id, 'titulo', titulo, 'texto', texto, 'desde', created_at, 'leido', read_at is not null, 'enlace', enlace)
      from (select * from av where clase = 'alarma' and (read_at is null or created_at > now() - interval '30 days') order by created_at desc limit 20) q)
  select jsonb_build_object(
    'peticiones', (select j from pend),
    'mensajes', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'tipo', u.tipo, 'titulo', u.titulo, 'texto', u.texto, 'enlace', u.enlace, 'item_id', u.item_id,
                  'board_id', u.board_id, 'actor_email', u.actor_email, 'created_at', u.created_at, 'read_at', u.read_at,
                  'comentario', (select left(c.body, 300) from comments c where c.id = u.comment_id), 'ficha', (select i.name from items i where i.id = u.item_id))
                  order by u.created_at desc) from ult u), '[]'::jsonb),
    'sin_leer', coalesce((select jsonb_agg(id) from (select id from men where read_at is null order by created_at desc limit 500) q), '[]'::jsonb),
    'alarmas', coalesce((select jsonb_agg(x order by o, x ->> 'desde' desc) from mias), '[]'::jsonb),
    'seguridad', (select count(*) from av where clase = 'seguridad' and read_at is null)) $$;

revoke all on function public.aviso_clase(text, text, text, text), public.mis_pendientes(), public.mis_alarmas_red(date), public.mis_avisos(date) from public, anon;
grant execute on function public.aviso_clase(text, text, text, text), public.mis_pendientes(), public.mis_alarmas_red(date), public.mis_avisos(date) to authenticated, service_role;
