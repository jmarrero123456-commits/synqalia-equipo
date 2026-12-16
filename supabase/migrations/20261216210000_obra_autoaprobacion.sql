-- Xima · aprobación de obra: quien no tiene supervisor puede pedirse la aprobación a sí mismo — 16/12/2026
-- (Petición de Jaime: él está arriba y aprueba lo suyo; Olga, que tiene supervisor, sigue sin poder aprobarse.)

create or replace function public.obra_pedir_aprobacion(p_xima text, p_sub bigint, p_aprobador text, p_comentario text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  yo text := public.app_usuario_actual(); emp text := public.app_empresa_actual();
  apr text := lower(nullif(trim(p_aprobador), ''));
  subs bigint[]; imp numeric; nom text; v_id bigint; alc text; txt text;
begin
  if not public.xima_puede() then raise exception 'Sin permiso en Xima'; end if;
  if apr is null then apr := lower((select supervisor from members where lower(email) = yo limit 1)); end if;
  if apr is null then raise exception 'No tienes supervisor: elige quién lo aprueba'; end if;
  -- a ti mismo solo si no tienes supervisor (quien está arriba, p. ej. el director de obras)
  if apr = yo and (select supervisor from members where lower(email) = yo limit 1) is not null then
    raise exception 'Tienes supervisor: pídesela a él o a otra persona'; end if;
  if not exists (select 1 from members where lower(email) = apr and company_id is not distinct from emp) then
    raise exception 'Esa persona no es de la empresa'; end if;
  nom := (select data->>'nombre' from xima_docs where company_id = emp and col = 'projects' and id = p_xima);
  if nom is null then raise exception 'Guarda el proyecto antes de pedir la aprobación'; end if;
  if p_sub is not null then
    select array_agg(id), sum(importe) into subs, imp from obra_subcontratas
     where company_id = emp and xima_id = p_xima and id = p_sub and estado in ('borrador', 'otra_oferta', 'rechazada');
    alc := 'partida';
  else
    select array_agg(id), sum(importe) into subs, imp from obra_subcontratas
     where company_id = emp and xima_id = p_xima and elegida and estado in ('borrador', 'otra_oferta', 'rechazada');
    alc := 'obra';
  end if;
  if subs is null then raise exception 'No hay nada pendiente de aprobar'; end if;
  insert into obra_aprobaciones (company_id, xima_id, proyecto, alcance, subcontratas, importe, aprobador, pedida_por, comentario)
  values (emp, p_xima, nom, alc, subs, coalesce(imp, 0), apr, yo, nullif(trim(p_comentario), '')) returning id into v_id;
  perform set_config('obra.decision', 'si', true);
  update obra_subcontratas set estado = 'pedida' where id = any(subs) and company_id = emp;
  perform set_config('obra.decision', '', true);
  txt := case alc when 'obra' then 'Obra completa' else (select capitulo || ' · ' || proveedor from obra_subcontratas where id = p_sub) end;
  insert into obra_registro (company_id, xima_id, accion, detalle, actor)
  values (emp, p_xima, 'aprobacion.pedida', jsonb_build_object('aprobacion', v_id, 'alcance', alc, 'que', txt, 'importe', imp, 'aprobador', apr, 'aprobador_nombre', public.obra_nombre(apr), 'comentario', p_comentario), yo);
  insert into audit_log (company_id, owner, accion, detalle)
  values (emp, auth.uid(), 'obra.aprobacion.pedida', jsonb_build_object('id', v_id, 'xima_id', p_xima, 'importe', imp, 'aprobador', apr, 'por', yo));
  perform public.aviso_crear(apr, 'peticion', 'Te piden aprobar un presupuesto de obra',
    nom || ' · ' || txt || ' · ' || coalesce(public.aviso_eur(imp), ''), 'obra-aprobar.html?id=' || v_id, yo, null, null, emp);
  return v_id;
end $$;

create or replace function public.obra_aprobadores() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'yo', public.app_usuario_actual(),
    'supervisor', (select lower(supervisor) from members where lower(email) = public.app_usuario_actual() limit 1),
    'personas', (select jsonb_agg(jsonb_build_object('email', lower(email), 'nombre', name, 'admin', role = 'admin') order by name)
                   from members where company_id is not distinct from public.app_empresa_actual() and coalesce(activated, true)
                     and (lower(email) <> public.app_usuario_actual()
                          or (select supervisor from members where lower(email) = public.app_usuario_actual() limit 1) is null)))
$$;
