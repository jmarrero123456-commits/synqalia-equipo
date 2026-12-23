-- Renovación del contrato de franquicia (Jaime 23/12/2026). Maqueta: https://claude.ai/artifact/4oVRw6xrBiiJHxiEy3bYvT
-- Tipo «renovacion» (RC-AAAA-NNNN): el AM propone condiciones nuevas (royalty, publicidad, cuota de renovación, duración, bonificación,
-- contraoferta), Jaime aprueba, Legal da el visto bueno (o lo devuelve), se firma y la ficha del salón toma el contrato nuevo.
-- Sin datos de franquiciados en este archivo (repositorio público).

alter table public.acuerdos drop constraint if exists acuerdos_tipo_check;
alter table public.acuerdos add constraint acuerdos_tipo_check check (tipo in ('plan_pago','bonificacion','gestion_google','renovacion'));
alter table public.acuerdo_plantillas drop constraint if exists acuerdo_plantillas_tipo_check;
alter table public.acuerdo_plantillas add constraint acuerdo_plantillas_tipo_check check (tipo in ('plan_pago','bonificacion','gestion_google','anexo_gestion_google','renovacion'));

create or replace function public.acuerdo_tipo_txt(p_tipo text) returns text language sql immutable as $$
  select case p_tipo when 'plan_pago' then 'plan de pago' when 'bonificacion' then 'bonificación de royalty'
    when 'gestion_google' then 'gestión de la ficha de Google' when 'renovacion' then 'renovación del contrato de franquicia' else p_tipo end
$$;

CREATE OR REPLACE FUNCTION public.acuerdo_proponer(p jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  me text := public.me_email(); comp text := public.app_empresa_actual();
  v_id bigint := nullif(p->>'id', '')::bigint; v_tipo text := p->>'tipo';
  v_pl acuerdo_plantillas; v_ap text; v_lim jsonb; v_rev boolean := false; v_a acuerdos;
  v_imp numeric := nullif(p->>'importe', '')::numeric;
  v_n int := coalesce(jsonb_array_length(p->'datos'->'calendario'), 0);
begin
  if comp is null then raise exception 'sin_empresa'; end if;
  if v_tipo not in ('plan_pago','bonificacion','gestion_google','renovacion') then raise exception 'tipo_no_valido'; end if;
  select * into v_pl from acuerdo_plantillas where company_id = comp and tipo = v_tipo and activa order by version desc limit 1;
  if v_pl.id is null then raise exception 'sin_plantilla'; end if;
  if v_tipo = 'plan_pago' then
    if v_n = 0 then raise exception 'calendario_vacio'; end if;
    if abs(coalesce(v_imp, 0) - (select coalesce(sum((c->>'importe')::numeric), 0) from jsonb_array_elements(p->'datos'->'calendario') c)
           - coalesce(nullif(p->'datos'->>'entrada', '')::numeric, 0)) > 0.05 then
      raise exception 'calendario_no_cuadra';
    end if;
  end if;
  if v_tipo = 'gestion_google' then
    if coalesce(nullif(p->'datos'->>'cuota_mes', '')::numeric, 0) <= 0 then raise exception 'falta_cuota'; end if;
    if nullif(p->>'local_id', '') is null then raise exception 'falta_salon'; end if;
    v_imp := (p->'datos'->>'cuota_mes')::numeric;
  end if;
  if v_tipo = 'renovacion' then
    -- Renovación del contrato de franquicia: siempre de un salón, con duración e inicio; el importe es la cuota de renovación
    if nullif(p->>'local_id', '') is null then raise exception 'falta_salon'; end if;
    if coalesce(nullif(p->'datos'->>'duracion', '')::numeric, 0) <= 0 or nullif(p->'datos'->>'inicio', '') is null then raise exception 'falta_duracion'; end if;
    if nullif(p->'datos'->>'royalty', '') is null then raise exception 'falta_royalty'; end if;
    v_imp := coalesce(nullif(p->'datos'->>'cuota_renovacion', '')::numeric, 0);
  end if;
  select limites into v_lim from acuerdo_ajustes where company_id = comp;
  v_lim := coalesce(v_lim, '{"max_cuotas": 24, "max_bonif_pct": 50}'::jsonb);
  v_rev := (v_tipo = 'plan_pago' and (v_n > (v_lim->>'max_cuotas')::int or coalesce((p->'datos'->>'quita')::numeric, 0) > 0))
        or (v_tipo = 'bonificacion' and coalesce((p->'datos'->>'porcentaje')::numeric, 0) > (v_lim->>'max_bonif_pct')::numeric)
        or v_tipo = 'renovacion'; -- Legal revisa siempre las renovaciones antes de la firma
  select lower(nullif(supervisor, '')) into v_ap from members where lower(email) = me and company_id = comp;
  if v_ap is null or v_ap = me then
    select lower(email) into v_ap from members where company_id = comp and role = 'admin' and lower(email) <> me order by created_at limit 1;
  end if;
  if v_ap is null then v_ap := me; end if;
  if v_id is not null then
    select * into v_a from acuerdos where id = v_id and company_id = comp for update;
    if v_a.id is null or (lower(v_a.propuesto_por) <> me and not public.is_admin()) then raise exception 'no_autorizado'; end if;
    if v_a.estado not in ('borrador','devuelto') then raise exception 'no_editable'; end if;
  else
    insert into acuerdos(company_id, tipo, propuesto_por) values (comp, v_tipo, me) returning * into v_a;
  end if;
  update acuerdos set
    tipo = v_tipo, estado = case when coalesce((p->>'borrador')::boolean, false) then 'borrador' else 'pendiente' end,
    local_id = nullif(p->>'local_id', '')::bigint,
    locales = coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(p->'locales') x), '{}'),
    local_nombre = nullif(p->>'local_nombre', ''), tercero_x3 = nullif(p->>'tercero_x3', ''),
    franquiciado = coalesce(p->'franquiciado', '{}'::jsonb), datos = coalesce(p->'datos', '{}'::jsonb),
    importe = v_imp, desde = nullif(p->>'desde', '')::date, hasta = nullif(p->>'hasta', '')::date,
    plantilla_id = v_pl.id, plantilla_version = v_pl.version, nivel_firma = v_pl.nivel_firma,
    revision_juridica = v_rev, aprobador = v_ap, propuesto_at = now(), updated_at = now()
  where id = v_a.id;
  if not coalesce((p->>'borrador')::boolean, false) then
    perform public.acuerdo_evento(v_a.id, 'propuesto', me, null, null, null,
      jsonb_build_object('aprobador', v_ap, 'importe', v_imp, 'revision_juridica', v_rev));
    perform public.aviso_crear(v_ap, 'peticion',
      case v_tipo when 'plan_pago' then 'Te piden aprobar un plan de pago'
        when 'gestion_google' then 'Te piden aprobar la gestión de una ficha de Google'
        when 'renovacion' then 'Te piden aprobar una renovación de contrato de franquicia'
        else 'Te piden aprobar una bonificación de royalty' end,
      coalesce(p->'franquiciado'->>'sociedad', '') || case when v_tipo = 'renovacion' then coalesce(' · ' || nullif(p->>'local_nombre', ''), '') || ' · ' || coalesce(p->'datos'->>'duracion', '?') || ' años'
        else coalesce(' · ' || public.aviso_eur(v_imp) || case when v_tipo = 'gestion_google' then ' al mes' else '' end, '') end,
      './acuerdos.html?id=' || v_a.id, me, null, null, comp);
    if v_tipo = 'plan_pago' then perform public.acuerdo_deuda(v_a.id, 'Legal', 'Plan de pago propuesto'); end if;
  end if;
  return v_a.id;
end $function$;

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
    insert into acuerdo_contadores(company_id, prefijo, anio, ultimo) values (v_a.company_id, v_pref, v_anio, 1)
      on conflict (company_id, prefijo, anio) do update set ultimo = acuerdo_contadores.ultimo + 1
      returning ultimo into v_ult;
    v_num := v_pref || '-' || v_anio || '-' || lpad(v_ult::text, 4, '0');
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

create or replace function public.acuerdo_enviar_firma(p_id bigint, p_firmantes jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; f jsonb; i int := 0; v_aj acuerdo_ajustes;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if lower(v_a.propuesto_por) <> me and lower(coalesce(v_a.aprobador, '')) <> me and not public.is_admin() then raise exception 'no_autorizado'; end if;
  if v_a.estado <> 'aprobado' or v_a.pdf_ref is null then raise exception 'no_listo'; end if;
  if v_a.tipo = 'renovacion' and v_a.datos->'legal_ok' is null then raise exception 'falta_legal'; end if;
  select * into v_aj from acuerdo_ajustes where company_id = v_a.company_id;
  if v_aj.company_id is null or cardinality(v_aj.juridico) = 0 or cardinality(v_aj.financiero) = 0 then raise exception 'faltan_destinatarios'; end if;
  if jsonb_array_length(coalesce(p_firmantes, '[]'::jsonb)) < 2 then raise exception 'faltan_firmantes'; end if;
  delete from acuerdo_firmantes where acuerdo_id = p_id;
  for f in select * from jsonb_array_elements(p_firmantes) loop
    i := i + 1;
    if coalesce(f->>'email', '') !~ '^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$' or coalesce(trim(f->>'nombre'), '') = '' then raise exception 'firmante_no_valido'; end if;
    if v_a.nivel_firma = 'reforzada' and coalesce(f->>'movil', '') = '' then raise exception 'falta_movil'; end if;
    insert into acuerdo_firmantes(company_id, acuerdo_id, orden, parte, nombre, cargo, dni, email, movil)
    values (v_a.company_id, p_id, i, case when f->>'parte' = 'compania' then 'compania' else 'franquiciado' end,
            trim(f->>'nombre'), nullif(f->>'cargo', ''), nullif(f->>'dni', ''), lower(trim(f->>'email')), nullif(f->>'movil', ''));
  end loop;
  update acuerdos set estado = 'en_firma', updated_at = now() where id = p_id;
  perform public.acuerdo_evento(p_id, 'enviado_firma', me, null, null, null, jsonb_build_object('firmantes', i));
  perform public.trabajo_encolar(v_a.company_id, 'acuerdos.enviar', jsonb_build_object('acuerdo_id', p_id));
end $$;

-- Visto bueno de Legal (o devolución para cambios) de una renovación aprobada, antes de enviarla a firmar.
-- Pueden darlo jurídico (Ajustes), editores de plantillas y administradores.
create or replace function public.acuerdo_legal(p_id bigint, p_ok boolean, p_nota text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; v_aj acuerdo_ajustes;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  select * into v_aj from acuerdo_ajustes where company_id = v_a.company_id;
  if not (public.is_admin() or me = any(select lower(x) from unnest(coalesce(v_aj.juridico, '{}') || coalesce(v_aj.editores, '{}')) x)) then
    raise exception 'no_autorizado'; end if;
  if v_a.tipo <> 'renovacion' or v_a.estado <> 'aprobado' then raise exception 'no_listo'; end if;
  if not p_ok and coalesce(trim(p_nota), '') = '' then raise exception 'falta_nota'; end if;
  if p_ok then
    update acuerdos set datos = datos || jsonb_build_object('legal_ok', jsonb_build_object('por', me, 'at', now(), 'nota', nullif(trim(p_nota), ''))), updated_at = now() where id = p_id;
    perform public.acuerdo_evento(p_id, 'legal_ok', me, null, null, null, jsonb_build_object('nota', nullif(trim(p_nota), '')));
  else
    -- Vuelve a quien la propuso para cambiarla; al pedir aprobación otra vez pasa de nuevo por Jaime y por Legal
    update acuerdos set estado = 'devuelto', datos = datos - 'legal_ok', pdf_ref = null, pdf_sha256 = null, nota_decision = trim(p_nota),
      decidido_por = me, decidido_at = now(), updated_at = now() where id = p_id;
    perform public.acuerdo_evento(p_id, 'legal_devuelve', me, null, null, null, jsonb_build_object('nota', trim(p_nota)));
  end if;
  perform public.aviso_crear(x, 'decision', case when p_ok then 'Legal da el visto bueno a la renovación' else 'Legal pide cambios en la renovación' end,
    coalesce(v_a.numero, '') || ' · ' || coalesce(v_a.local_nombre, '') || coalesce(' · «' || nullif(trim(p_nota), '') || '»', ''),
    './acuerdos.html?id=' || p_id, me, null, null, v_a.company_id)
  from (select distinct lower(y) x from unnest(array[v_a.propuesto_por, v_a.aprobador]) y where y is not null) q where x <> me;
end $$;
revoke all on function public.acuerdo_legal(bigint, boolean, text) from public, anon;
grant execute on function public.acuerdo_legal(bigint, boolean, text) to authenticated;

-- Tras la firma: la renovación pasa a ser el contrato de la franquicia en la ficha del salón
create or replace function public.acuerdo_tras_firma(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_a acuerdos; d jsonb; v_ini date; v_fin date; v_soc text;
begin
  select * into v_a from acuerdos where id = p_id;
  if v_a.peticion_id is not null and exists (select 1 from pg_proc where proname = 'com_peticion_hecha') then
    execute 'select public.com_peticion_hecha($1::bigint, $2)' using v_a.peticion_id, 'Firmado ' || v_a.numero;
  end if;
  if v_a.tipo = 'plan_pago' then perform public.acuerdo_deuda(p_id, 'En plan de pago', 'Firmado ' || v_a.numero); end if;
  if v_a.tipo = 'renovacion' and v_a.local_id is not null then
    d := v_a.datos; v_ini := (d->>'inicio')::date;
    v_fin := coalesce(nullif(d->>'fin', '')::date, (v_ini + make_interval(years => greatest(1, round((d->>'duracion')::numeric)::int)) - 1)::date);
    select nombre into v_soc from grupo_sociedades where company_id = v_a.company_id and codigo = d->>'franquiciador';
    -- El contrato anterior queda vencido; el nuevo, vigente, con sus condiciones
    update contratos set estado = 'vencido', updated_at = now(), updated_by = 'synqalia'
     where company_id = v_a.company_id and local_id = v_a.local_id and clase = 'franquicia' and estado in ('vigente', 'sin_confirmar');
    insert into contratos(company_id, local_id, clase, titulo, contraparte, sociedad, fecha_firma, inicio, vencimiento, renovacion, renta,
                          condiciones, atencion, estado, revisado, fuente, updated_by)
    values (v_a.company_id, v_a.local_id, 'franquicia', 'Renovación ' || v_a.numero, v_a.franquiciado->>'sociedad', v_soc,
            coalesce(v_a.firmado_at, now())::date, v_ini, v_fin, 'Renovado con ' || v_a.numero || ' (firmado en Synqalia)',
            'Royalty ' || coalesce(d->>'royalty', '?') || ' %' || coalesce(' · publicidad ' || nullif(d->>'publicidad', '') || ' %', ''),
            (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(jsonb_build_array(
              jsonb_build_object('t', 'Duración', 'v', coalesce(d->>'duracion', '') || ' años'),
              case when coalesce(v_a.importe, 0) > 0 then jsonb_build_object('t', 'Cuota de renovación', 'v', public.aviso_eur(v_a.importe) || ' más IVA') end,
              case when nullif(d->>'bonif_pct', '') is not null then jsonb_build_object('t', 'Bonificación del royalty',
                'v', (d->>'bonif_pct') || ' %' || coalesce(' hasta el ' || to_char(nullif(d->>'bonif_hasta', '')::date, 'DD/MM/YYYY'), '')) end,
              jsonb_build_object('t', 'Acuerdo', 'v', v_a.numero))) x where x <> 'null'::jsonb),
            nullif(d->>'condiciones', ''), 'vigente', true, 'synqalia', 'synqalia');
    update local_etapas set inicio_contrato = v_ini, fin_contrato = v_fin,
           contrato_nota = 'Renovado con ' || v_a.numero, updated_at = now(), updated_by = 'synqalia'
     where local_id = v_a.local_id and company_id = v_a.company_id and hasta is null;
    insert into local_comentarios(company_id, local_id, autor_email, texto)
    values (v_a.company_id, v_a.local_id, v_a.propuesto_por, v_a.numero || ' firmado · contrato de franquicia renovado del '
            || to_char(v_ini, 'DD/MM/YYYY') || ' al ' || to_char(v_fin, 'DD/MM/YYYY') || ', royalty ' || coalesce(d->>'royalty', '?') || ' %.');
  end if;
  perform public.aviso_crear(v_a.propuesto_por, 'decision', 'Acuerdo firmado por todas las partes',
    v_a.numero || ' · ' || coalesce(v_a.franquiciado->>'sociedad', ''), './acuerdos.html?id=' || p_id, 'synqalia', null, null, v_a.company_id);
end $$;

-- Contratos de franquicia que vencen (12 meses por defecto, y los ya vencidos), con su última renovación en curso.
-- Cada uno ve los salones que ve (locales_visibles): un área manager, los suyos.
create or replace function public.acuerdo_renovaciones(p_meses int default 12) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'fin_contrato'), '[]'::jsonb) from (
    select jsonb_build_object('local_id', l.id, 'dni', l.dni, 'nombre', l.nombre, 'marca', l.marca,
      'franquiciado', coalesce(e.titular, l.franquiciado), 'responsable', coalesce(l.responsable, e.responsable),
      'inicio_contrato', e.inicio_contrato, 'fin_contrato', e.fin_contrato, 'franquiciador', e.franquiciador,
      'acuerdo', (select jsonb_build_object('id', a.id, 'estado', a.estado, 'numero', a.numero, 'legal_ok', a.datos ? 'legal_ok')
                    from acuerdos a where a.company_id = l.company_id and a.local_id = l.id and a.tipo = 'renovacion' and a.estado not in ('anulado', 'rechazado')
                     and (a.estado <> 'firmado' or a.firmado_at > now() - interval '60 days')
                   order by a.created_at desc limit 1)) x
      from locales l join lateral (select * from local_etapas z where z.local_id = l.id and z.hasta is null order by z.desde desc nulls last limit 1) e on true
     where l.company_id = public.app_empresa_actual() and e.modelo = 'franquicia' and e.fin_contrato is not null
       and e.fin_contrato <= current_date + make_interval(months => greatest(1, least(p_meses, 60)))
       and coalesce(l.estado, 'explotacion') = 'explotacion'
       and (public.is_admin() or l.id in (select public.locales_visibles()))) s
$$;
revoke all on function public.acuerdo_renovaciones(int) from public, anon;
grant execute on function public.acuerdo_renovaciones(int) to authenticated;

-- Plantilla v1: anexo de renovación del contrato de franquicia. BORRADOR para que Legal lo revise o lo sustituya por su modelo
-- (Acuerdos › Ajustes › Plantillas). Mantiene el contrato vigente en todo lo que no cambia.
insert into public.acuerdo_plantillas (company_id, tipo, version, titulo, cuerpo, activa)
select 'provalliance', 'renovacion', 1, 'Anexo de renovación del contrato de franquicia', $t$# ANEXO DE RENOVACIÓN DEL CONTRATO DE FRANQUICIA

En {{ciudad}}, a {{fecha}}.

## REUNIDOS

De una parte, {{compania.intro}}. En adelante, «el Franquiciador».

Y de otra, {{franquiciado.intro}}. En adelante, «{{franquiciado.corto}}» o «el Franquiciado».

Ambas PARTES se reconocen capacidad suficiente para otorgar este documento y

## MANIFIESTAN

PRIMERO. Que con fecha {{contrato.fecha}} las PARTES suscribieron un contrato de franquicia (en adelante, «el Contrato») para la explotación del salón situado en {{salon.direccion}} (en adelante, «el Salón»).

SEGUNDO. Que el Contrato llega a su vencimiento y que las PARTES desean renovarlo en las condiciones que se recogen a continuación, por lo que acuerdan los siguientes

## PACTOS

PRIMERO. Renovación. Las PARTES renuevan el Contrato por un periodo de {{duracion}}, desde el {{inicio}} hasta el {{fin}}, ambos incluidos.

SEGUNDO. Canon de explotación. Durante la renovación, el Franquiciado abonará un canon de explotación (royalty) del {{royalty}} sobre la facturación neta del Salón{{publicidad_texto}}, en los plazos y la forma previstos en el Contrato.

TERCERO. Cuota de renovación. {{cuota_texto}}

CUARTO. Bonificación. {{bonificacion_texto}}

QUINTO. Condiciones particulares: {{condiciones}}.

SEXTO. Vigencia del Contrato. En todo lo no modificado por este Anexo, el Contrato sigue en vigor en sus propios términos, y este Anexo forma parte inseparable de él.

SÉPTIMO. Ley y jurisdicción. Este Anexo se rige por la ley española. Para cualquier controversia, las PARTES se someten a los Juzgados y Tribunales de {{jurisdiccion}}.

Y en prueba de conformidad, ambas PARTES firman este documento electrónicamente.
$t$, true
where not exists (select 1 from public.acuerdo_plantillas where company_id = 'provalliance' and tipo = 'renovacion');
