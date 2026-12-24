-- Icono «Firmas» de la franja de arriba (Jaime, 24/12/2026): los documentos que esperan la firma de quien ha entrado.
--  * Solo cuando es su turno: el acuerdo está en firma, ya se le ha enviado y han firmado los de delante.
--  * Sale del estado real, no de un aviso: desaparece al firmar, rechazar, retirar el envío, anular o caducar.
--  * El enlace no lleva la clave del correo: firmar.html identifica a la persona por su sesión y pide igual el código.
-- mis_avisos es la misma de antes más la clave «firmas». SQL estándar.

create or replace function public.mis_firmas() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'tipo', a.tipo,
           'titulo', case a.tipo when 'plan_pago' then 'Plan de pago' when 'bonificacion' then 'Bonificación de royalty' when 'gestion_google' then 'Gestión de la ficha de Google'
                       when 'renovacion' then 'Renovación de contrato' when 'conjunto' then 'Acuerdo conjunto' when 'cambio_sociedad' then 'Cambio de sociedad franquiciadora' else 'Acuerdo' end
                     || coalesce(' ' || a.numero, '') || case when a.prueba_de is not null then ' (prueba)' else '' end,
           'texto', concat_ws(' · ', nullif(a.franquiciado ->> 'sociedad', ''), nullif(a.local_nombre, '')),
           'desde', f.enviado_at, 'enlace', 'firmar.html?acuerdo=' || a.id) order by f.enviado_at), '[]'::jsonb)
    from acuerdos a
    join lateral (select x.* from acuerdo_firmantes x where x.acuerdo_id = a.id and x.estado <> 'firmado' order by x.orden limit 1) f on true
   where a.company_id = public.app_empresa_actual() and a.estado = 'en_firma' and f.estado in ('enviado', 'abierto')
     and lower(f.email) = public.app_usuario_actual() and (f.token_caduca is null or f.token_caduca > now()) $$;
revoke all on function public.mis_firmas() from public, anon;
grant execute on function public.mis_firmas() to authenticated;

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
    'firmas', public.mis_firmas(),
    'mensajes', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'tipo', u.tipo, 'titulo', u.titulo, 'texto', u.texto, 'enlace', u.enlace, 'item_id', u.item_id,
                  'board_id', u.board_id, 'actor_email', u.actor_email, 'created_at', u.created_at, 'read_at', u.read_at,
                  'comentario', (select left(c.body, 300) from comments c where c.id = u.comment_id), 'ficha', (select i.name from items i where i.id = u.item_id))
                  order by u.created_at desc) from ult u), '[]'::jsonb),
    'sin_leer', coalesce((select jsonb_agg(id) from (select id from men where read_at is null order by created_at desc limit 500) q), '[]'::jsonb),
    'alarmas', coalesce((select jsonb_agg(x order by o, x ->> 'desde' desc) from mias), '[]'::jsonb),
    'seguridad', (select count(*) from av where clase = 'seguridad' and read_at is null)) $$;
