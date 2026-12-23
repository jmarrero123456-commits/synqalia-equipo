-- Jaime 23/12/2026: en el acuerdo de bonificación no puede salir el comentario que el AM le manda a él.
-- Al pedirla se escribe el MOTIVO, editable en la solicitud, y es lo que aparece en el acuerdo (datos.motivo_doc).
-- El comentario interno (datos.motivo) solo lo ve quien aprueba.

-- 1. Motivo obligatorio al pedir una bonificación (o un acuerdo conjunto con bonificación de royalty)
do $m$ declare f text; begin
  f := pg_get_functiondef('public.acuerdo_proponer(jsonb)'::regprocedure);
  if position('falta_motivo' in f) = 0 then
    f := replace(f, '  if v_tipo = ''gestion_google'' then
    if coalesce(nullif(p->''datos''->>''cuota_mes''',
      '  if not coalesce((p->>''borrador'')::boolean, false)
     and (v_tipo = ''bonificacion'' or (v_tipo = ''conjunto'' and (coalesce(nullif(p->''datos''->>''porcentaje'', '''')::numeric, 0) > 0 or coalesce(nullif(p->''datos''->>''importe_mes'', '''')::numeric, 0) > 0)))
     and nullif(trim(coalesce(p->''datos''->>''motivo_doc'', '''')), '''') is null then raise exception ''falta_motivo''; end if;
  if v_tipo = ''gestion_google'' then
    if coalesce(nullif(p->''datos''->>''cuota_mes''');
    if position('falta_motivo' in f) = 0 then raise exception 'no se pudo añadir falta_motivo'; end if;
    execute f;
  end if;
end $m$;

-- 2. Las bonificaciones abiertas que seguían en la plantilla v1 (ponía el comentario interno como motivo)
--    pasan a la plantilla activa, que usa el motivo del acuerdo. Las aprobadas sin enviar se regeneran.
do $m$ declare r record; v_pl acuerdo_plantillas; begin
  for r in select a.* from acuerdos a
            where a.tipo = 'bonificacion' and a.estado in ('borrador', 'pendiente', 'devuelto', 'aprobado')
              and not exists (select 1 from acuerdo_firmantes f where f.acuerdo_id = a.id)
              and exists (select 1 from acuerdo_plantillas p where p.id = a.plantilla_id and position('{{motivo}}' in p.cuerpo) > 0) loop
    select * into v_pl from acuerdo_plantillas where company_id = r.company_id and tipo = 'bonificacion' and activa order by version desc limit 1;
    continue when v_pl.id is null or v_pl.id = r.plantilla_id;
    update acuerdos set plantilla_id = v_pl.id, plantilla_version = v_pl.version,
           pdf_ref = case when estado = 'aprobado' then null else pdf_ref end,
           pdf_sha256 = case when estado = 'aprobado' then null else pdf_sha256 end, updated_at = now()
     where id = r.id;
    perform public.acuerdo_evento(r.id, 'datos_actualizados', 'synqalia', null, null, null,
      jsonb_build_object('motivo', 'Plantilla v' || v_pl.version || ': el comentario interno ya no sale en el documento'));
    if r.estado = 'aprobado' and not coalesce((r.datos->>'sin_firma')::boolean, false) then
      perform public.trabajo_encolar(r.company_id, 'acuerdos.generar', jsonb_build_object('acuerdo_id', r.id));
    end if;
  end loop;
end $m$;
