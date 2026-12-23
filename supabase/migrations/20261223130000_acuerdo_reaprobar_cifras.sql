-- Jaime 23/12/2026 (tarjeta): si alguien cambia el texto de un acuerdo YA APROBADO y cambian cifras (importes, porcentajes,
-- fechas, plazos), vuelve a su aprobación. Si solo cambia redacción, se regenera el PDF y se le avisa.
-- Se comparan las cifras del texto guardado con las del texto de partida (el anterior ajustado a mano o, la primera vez,
-- el de la plantilla que cargó quien edita). Al volver a aprobarlo conserva su número.

create or replace function public.acuerdo_cifras(p text) returns text[]
language sql immutable set search_path = public as $$
  select coalesce(array_agg(m[1] order by m[1]), '{}') from regexp_matches(coalesce(p, ''), '(\d+)', 'g') m
$$;

drop function if exists public.acuerdo_editar_texto(bigint, text, text);
create or replace function public.acuerdo_editar_texto(p_id bigint, p_texto text, p_nota text default null, p_base text default null) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; v_n int; v_txt text := nullif(trim(coalesce(p_texto, '')), '');
  v_base text; v_cifras boolean := false; v_reaprobar boolean := false;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  if v_a.estado not in ('borrador', 'pendiente', 'devuelto', 'aprobado') then raise exception 'no_editable'; end if;
  if length(coalesce(v_txt, '')) > 60000 then raise exception 'texto_largo'; end if;
  -- Texto de partida: el ajustado a mano que ya tenía o, si no, el de la plantilla que cargó quien edita
  v_base := coalesce(nullif(v_a.datos->>'texto', ''), p_base);
  v_cifras := v_txt is not null and v_base is not null and public.acuerdo_cifras(v_txt) is distinct from public.acuerdo_cifras(v_base);
  v_reaprobar := v_a.estado = 'aprobado' and v_cifras and lower(coalesce(v_a.aprobador, '')) <> me and not public.is_admin();
  select count(*) + 1 into v_n from acuerdo_eventos where acuerdo_id = p_id and tipo = 'texto_editado';
  update acuerdos set
    datos = case when v_txt is null then datos - 'texto' else datos || jsonb_build_object('texto', v_txt) end
            - case when tipo = 'renovacion' and estado = 'aprobado' then 'legal_ok' else '' end,
    estado = case when v_reaprobar then 'pendiente' else estado end,
    pdf_ref = case when estado = 'aprobado' then null else pdf_ref end,
    pdf_sha256 = case when estado = 'aprobado' then null else pdf_sha256 end,
    updated_at = now()
  where id = p_id;
  perform public.acuerdo_evento(p_id, 'texto_editado', me, null, null, null,
    jsonb_build_object('version', v_n, 'nota', nullif(trim(coalesce(p_nota, '')), ''), 'plantilla', v_txt is null, 'texto', v_txt,
                       'cambia_cifras', v_cifras, 'vuelve_a_aprobacion', v_reaprobar,
                       'sha256', encode(extensions.digest(coalesce(v_txt, ''), 'sha256'), 'hex')));
  if v_reaprobar then
    perform public.aviso_crear(v_a.aprobador, 'peticion', 'Te piden aprobar otra vez un acuerdo: han cambiado cifras',
      coalesce(v_a.numero, '') || ' · ' || coalesce(v_a.franquiciado->>'sociedad', '') || coalesce(' · «' || nullif(trim(p_nota), '') || '»', ''),
      './acuerdos.html?id=' || p_id, me, null, null, v_a.company_id);
    return 'reaprobar';
  end if;
  if v_a.estado = 'aprobado' and not coalesce((v_a.datos->>'sin_firma')::boolean, false) then
    perform public.trabajo_encolar(v_a.company_id, 'acuerdos.generar', jsonb_build_object('acuerdo_id', p_id));
  end if;
  if v_a.estado = 'aprobado' and lower(coalesce(v_a.aprobador, '')) <> me then
    perform public.aviso_crear(v_a.aprobador, 'decision', 'Han cambiado el texto de un acuerdo que aprobaste',
      coalesce(v_a.numero, '') || ' · ' || coalesce(v_a.franquiciado->>'sociedad', '') || ' · solo redacción' || coalesce(' · «' || nullif(trim(p_nota), '') || '»', ''),
      './acuerdos.html?id=' || p_id, me, null, null, v_a.company_id);
  end if;
  return 'ok';
end $$;
revoke all on function public.acuerdo_editar_texto(bigint, text, text, text) from public, anon;
grant execute on function public.acuerdo_editar_texto(bigint, text, text, text) to authenticated;

-- Al volver a aprobar un acuerdo que ya tenía número, lo conserva
CREATE OR REPLACE FUNCTION public.acuerdo_decidir(p_id bigint, p_decision text, p_nota text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me text := public.me_email(); v_a acuerdos; v_pref text; v_num text; v_anio int := extract(year from now())::int; v_ult int;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if v_a.estado <> 'pendiente' then raise exception 'ya_decidido'; end if;
  if lower(coalesce(v_a.aprobador, '')) <> me and not public.is_admin() then raise exception 'no_autorizado'; end if;
  if p_decision not in ('aprobado','devuelto','rechazado') then raise exception 'decision_no_valida'; end if;
  if p_decision = 'aprobado' then
    v_pref := case v_a.tipo when 'plan_pago' then 'PP' when 'gestion_google' then 'GG' when 'renovacion' then 'RC' else 'BR' end;
    if v_a.numero is not null then
      v_num := v_a.numero; -- vuelve a aprobarse tras cambiar cifras: conserva su número
    else
      insert into acuerdo_contadores(company_id, prefijo, anio, ultimo) values (v_a.company_id, v_pref, v_anio, 1)
        on conflict (company_id, prefijo, anio) do update set ultimo = acuerdo_contadores.ultimo + 1
        returning ultimo into v_ult;
      v_num := v_pref || '-' || v_anio || '-' || lpad(v_ult::text, 4, '0');
    end if;
    update acuerdos set numero = v_num where id = p_id;
    if v_a.tipo = 'plan_pago' then
      delete from acuerdo_cuotas where acuerdo_id = p_id;
      insert into acuerdo_cuotas(company_id, acuerdo_id, n, vence, importe)
      select v_a.company_id, p_id, row_number() over (order by (c->>'vence')::date), (c->>'vence')::date, (c->>'importe')::numeric
        from jsonb_array_elements(v_a.datos->'calendario') c;
    end if;
    if not coalesce((v_a.datos->>'sin_firma')::boolean, false) or v_a.tipo in ('gestion_google', 'renovacion') then
      perform public.trabajo_encolar(v_a.company_id, 'acuerdos.generar', jsonb_build_object('acuerdo_id', p_id));
    end if;
    if v_a.local_id is not null then
      insert into local_comentarios(company_id, local_id, autor_email, texto)
      values (v_a.company_id, v_a.local_id, me,
        v_num || ' aprobado · ' || case v_a.tipo
          when 'plan_pago' then 'Plan de pago de ' || public.aviso_eur(v_a.importe) || ' en ' || coalesce(jsonb_array_length(v_a.datos->'calendario'), 0) || ' cuotas'
          when 'gestion_google' then 'Gestión de la ficha de Google por ' || public.aviso_eur(v_a.importe) || ' al mes más IVA'
          when 'renovacion' then 'Renovación del contrato de franquicia por ' || coalesce(v_a.datos->>'duracion', '?') || ' años desde el ' || to_char((v_a.datos->>'inicio')::date, 'DD/MM/YYYY')
               || ', royalty ' || coalesce(v_a.datos->>'royalty', '?') || ' %' || coalesce(', bonificación ' || nullif(v_a.datos->>'bonif_pct', '') || ' %', '')
               || case when coalesce(v_a.importe, 0) > 0 then ', cuota de renovación ' || public.aviso_eur(v_a.importe) || ' más IVA' else '' end || '. Pasa a Legal'
          else 'Bonificación de royalty ' || coalesce(nullif(v_a.datos->>'porcentaje', '') || ' %', public.aviso_eur(nullif(v_a.datos->>'importe_mes', '')::numeric) || ' al mes', '')
               || ' del ' || to_char(v_a.desde, 'DD/MM/YYYY') || ' al ' || to_char(v_a.hasta, 'DD/MM/YYYY') end
        || case when v_a.tipo = 'renovacion' then '' when coalesce((v_a.datos->>'sin_firma')::boolean, false) and v_a.tipo <> 'gestion_google' then ' (sin documento a firmar)' else ' (pendiente de firma)' end
        || coalesce('. Motivo: ' || nullif(v_a.datos->>'motivo', ''), '') || coalesce('. Comentario: ' || nullif(p_nota, ''), ''));
    end if;
    if v_a.tipo = 'renovacion' then
      -- Aviso a Legal (jurídico de Ajustes; si no hay nadie, a los editores de plantillas) para que revise antes de la firma
      perform public.aviso_crear(x, 'peticion', 'Legal: revisa una renovación de contrato de franquicia',
        v_num || ' · ' || coalesce(v_a.local_nombre, '') || ' · ' || coalesce(v_a.franquiciado->>'sociedad', ''), './acuerdos.html?id=' || p_id, me, null, null, v_a.company_id)
      from (select distinct lower(unnest(case when cardinality(j.juridico) > 0 then j.juridico else j.editores end)) x
              from acuerdo_ajustes j where j.company_id = v_a.company_id) q where x <> me;
    end if;
    if v_a.tipo = 'plan_pago' and coalesce((v_a.datos->>'sin_firma')::boolean, false) then
      perform public.acuerdo_deuda(p_id, 'En plan de pago', 'Aprobado ' || v_num || ' sin documento a firmar');
    end if;
  end if;
  update acuerdos set estado = p_decision, decidido_por = me, decidido_at = now(), nota_decision = nullif(p_nota, ''), updated_at = now()
   where id = p_id;
  perform public.acuerdo_evento(p_id, p_decision, me, null, null, null, jsonb_build_object('nota', nullif(p_nota, ''), 'numero', v_num));
  if p_decision = 'rechazado' and v_a.tipo = 'plan_pago' then perform public.acuerdo_deuda(p_id, 'Franquicias', 'Plan de pago rechazado'); end if;
  perform public.aviso_crear(v_a.propuesto_por, 'decision',
    case p_decision when 'aprobado' then 'Acuerdo aprobado' when 'devuelto' then 'Te devuelven un acuerdo para cambiarlo' else 'Acuerdo rechazado' end,
    coalesce(v_num || ' · ', '') || coalesce(v_a.franquiciado->>'sociedad', '') || coalesce(' · «' || nullif(p_nota, '') || '»', ''),
    './acuerdos.html?id=' || p_id, me, null, null, v_a.company_id);
  return coalesce(v_num, p_decision);
end $function$;
