-- Los acuerdos de franquicia pendientes salen en «Te toca decidir» (sobre de la franja y Avisos de Inicio), junto a las
-- obras y las descargas, solo a quien los tiene que aprobar (Jaime, 22/12/2026). Mantiene los permisos de la función.
create or replace function public.mis_pendientes() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(x order by x ->> 'desde'), '[]'::jsonb) from (
    select jsonb_build_object('tipo', 'obra_aprobacion', 'id', a.id, 'titulo', 'Aprobar presupuesto de obra',
             'texto', a.proyecto || ' · ' || case a.alcance when 'obra' then 'obra completa' else 'partida' end || ' · ' || coalesce(public.aviso_eur(a.importe), ''),
             'de', public.obra_nombre(a.pedida_por), 'desde', a.created_at, 'enlace', 'obra-aprobar.html?id=' || a.id) x
      from obra_aprobaciones a
     where a.company_id = public.app_empresa_actual() and a.estado = 'pedida' and lower(a.aprobador) = public.app_usuario_actual()
    union all
    select jsonb_build_object('tipo', 'descarga', 'id', p.id, 'titulo', 'Permiso para descargar', 'texto', p.nombre || ' · ' || p.motivo,
             'de', persona_nombre(p.company_id, p.email), 'desde', p.created_at, 'enlace', 'seguridad.html')
      from descarga_peticiones p where p.company_id = public.app_empresa_actual() and p.estado = 'pendiente' and public.is_admin()
    union all
    select jsonb_build_object('tipo', 'acuerdo', 'id', a.id, 'titulo',
             case a.tipo when 'plan_pago' then 'Aprobar plan de pago' when 'gestion_google' then 'Aprobar gestión de ficha de Google' else 'Aprobar bonificación de royalty' end,
             'texto', concat_ws(' · ', nullif(a.franquiciado ->> 'sociedad', ''), nullif(a.local_nombre, '')),
             'de', persona_nombre(a.company_id, a.propuesto_por), 'desde', coalesce(a.propuesto_at, a.created_at), 'enlace', 'acuerdos.html?id=' || a.id)
      from acuerdos a
     where a.company_id = public.app_empresa_actual() and a.estado = 'pendiente' and lower(a.aprobador) = public.app_usuario_actual()) s $$;
