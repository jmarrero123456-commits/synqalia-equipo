-- Avisos de aprobación de obra (16/12/2026, petición de Jaime):
--  1) Si te pides la aprobación a ti mismo, también te llega el aviso (aviso_crear se salta al propio autor).
--  2) mis_pendientes(): lo que te toca decidir y sigue abierto (no se va al leer el aviso). Lo enseñan la campana
--     de arriba y el Inicio de Mi trabajo hasta que lo decides.
--  3) Aviso que faltó para la aprobación ya pedida a uno mismo.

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
    nom || ' · ' || txt || ' · ' || coalesce(public.aviso_eur(imp), ''), 'obra-aprobar.html?id=' || v_id,
    case when apr = yo then 'synqalia' else yo end, null, null, emp);  -- a uno mismo también avisa
  return v_id;
end $$;

create or replace function public.mis_pendientes() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'tipo', 'obra_aprobacion', 'id', a.id,
           'titulo', 'Aprobar presupuesto de obra',
           'texto', a.proyecto || ' · ' || case a.alcance when 'obra' then 'obra completa' else 'partida' end || ' · ' || coalesce(public.aviso_eur(a.importe), ''),
           'de', public.obra_nombre(a.pedida_por), 'desde', a.created_at,
           'enlace', 'obra-aprobar.html?id=' || a.id) order by a.created_at), '[]'::jsonb)
    from obra_aprobaciones a
   where a.company_id = public.app_empresa_actual() and a.estado = 'pedida' and lower(a.aprobador) = public.app_usuario_actual()
$$;
revoke all on function public.mis_pendientes() from public, anon;
grant execute on function public.mis_pendientes() to authenticated;

insert into avisos (company_id, email, tipo, actor_email, titulo, texto, enlace)
select a.company_id, lower(a.aprobador), 'peticion', 'synqalia', 'Te piden aprobar un presupuesto de obra',
       a.proyecto || ' · ' || case a.alcance when 'obra' then 'Obra completa' else 'Partida' end || ' · ' || coalesce(public.aviso_eur(a.importe), ''),
       'obra-aprobar.html?id=' || a.id
  from obra_aprobaciones a
 where a.estado = 'pedida' and lower(a.aprobador) = lower(a.pedida_por)
   and not exists (select 1 from avisos v where v.enlace = 'obra-aprobar.html?id=' || a.id);
