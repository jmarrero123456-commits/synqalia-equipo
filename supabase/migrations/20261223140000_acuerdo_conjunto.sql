-- Acuerdo conjunto (Jaime 23/12/2026, «adelante» a la maqueta https://claude.ai/artifact/KWqgxN4nb1QPWF9wQBtS2U):
-- reconocimiento de deuda con quita (bonificación de deuda), plan de pago de lo que queda y bonificación de royalty opcional,
-- en un solo acuerdo AC-AAAA-NNNN, una aprobación, un documento y una firma. Si incumple una cuota, pierde la quita y la
-- bonificación (cláusula de vinculación, desactivable en cada acuerdo). Para la deuda cuenta como un plan de pago.

alter table public.acuerdos drop constraint if exists acuerdos_tipo_check;
alter table public.acuerdos add constraint acuerdos_tipo_check check (tipo in ('plan_pago','bonificacion','gestion_google','renovacion','conjunto'));
alter table public.acuerdo_plantillas drop constraint if exists acuerdo_plantillas_tipo_check;
alter table public.acuerdo_plantillas add constraint acuerdo_plantillas_tipo_check check (tipo in ('plan_pago','bonificacion','gestion_google','anexo_gestion_google','renovacion','conjunto'));

create or replace function public.acuerdo_tipo_txt(p_tipo text) returns text language sql immutable as $$
  select case p_tipo when 'plan_pago' then 'plan de pago' when 'bonificacion' then 'bonificación de royalty'
    when 'gestion_google' then 'gestión de la ficha de Google' when 'renovacion' then 'renovación del contrato de franquicia'
    when 'conjunto' then 'acuerdo conjunto de deuda, plan de pago y bonificación' else p_tipo end
$$;

create or replace function public.acuerdo_deuda(p_id bigint, p_valor text, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
declare v_a acuerdos;
begin
  select * into v_a from acuerdos where id = p_id;
  if v_a.tipo in ('plan_pago', 'conjunto') and v_a.tercero_x3 is not null and exists (select 1 from pg_proc where proname = 'deuda_en_manos_de') then
    execute 'select public.deuda_en_manos_de($1, $2, $3, $4)' using v_a.company_id, v_a.tercero_x3, p_valor, p_nota;
  end if;
end $$;

create or replace function public.deuda_planes_al_firmar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' and old.tipo in ('plan_pago', 'conjunto') then perform deuda_planes_recalcular(old.company_id);
  elsif tg_op <> 'DELETE' and new.tipo in ('plan_pago', 'conjunto') then perform deuda_planes_recalcular(new.company_id); end if;
  return null;
end $$;

create or replace function public.deuda_planes_recalcular(p_co text) returns void
language plpgsql security definer set search_path = public as $$
declare c record; a record; d record; resto numeric; q numeric;
begin
  update deuda_salon set plan_firmado = 0 where company_id = p_co and plan_firmado <> 0;
  select id, fecha_corte into c from deuda_cortes where company_id = p_co order by fecha_corte desc limit 1;
  if c.id is null then return; end if;
  for a in select x.importe, array_append(coalesce(x.locales, '{}'), x.local_id) locs from acuerdos x
            where x.company_id = p_co and x.tipo in ('plan_pago', 'conjunto') and coalesce(x.importe, 0) > 0
              and (x.estado = 'firmado' or (x.estado = 'aprobado' and coalesce((x.datos->>'sin_firma')::boolean, false)))
              and (coalesce(x.firmado_at, x.decidido_at) at time zone 'Europe/Madrid')::date > c.fecha_corte
            order by x.id loop
    resto := a.importe;
    for d in select s.id, s.deuda_neta from deuda_salon s where s.company_id = p_co and s.corte_id = c.id and s.local_id = any (a.locs) and s.deuda_neta > 0 order by s.deuda_neta desc, s.id loop
      exit when resto <= 0;
      q := least(resto, d.deuda_neta);
      update deuda_salon set plan_firmado = plan_firmado + q where id = d.id;
      resto := resto - q;
    end loop;
  end loop;
end $$;

-- Pendientes de Inicio: título de los tipos nuevos
do $m$ declare f text; begin
  f := pg_get_functiondef('public.mis_pendientes()'::regprocedure);
  if position('when ''conjunto''' in f) = 0 then
    f := replace(f, 'when ''gestion_google'' then ''Aprobar gestión de ficha de Google'' else',
      'when ''gestion_google'' then ''Aprobar gestión de ficha de Google'' when ''renovacion'' then ''Aprobar renovación de contrato'' when ''conjunto'' then ''Aprobar acuerdo conjunto'' else');
    execute f;
  end if;
end $m$;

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
  if v_tipo not in ('plan_pago','bonificacion','gestion_google','renovacion','conjunto') then raise exception 'tipo_no_valido'; end if;
  select * into v_pl from acuerdo_plantillas where company_id = comp and tipo = v_tipo and activa order by version desc limit 1;
  if v_pl.id is null then raise exception 'sin_plantilla'; end if;
  if v_tipo = 'plan_pago' then
    if v_n = 0 then raise exception 'calendario_vacio'; end if;
    if abs(coalesce(v_imp, 0) - (select coalesce(sum((c->>'importe')::numeric), 0) from jsonb_array_elements(p->'datos'->'calendario') c)
           - coalesce(nullif(p->'datos'->>'entrada', '')::numeric, 0)) > 0.05 then
      raise exception 'calendario_no_cuadra';
    end if;
  end if;
  if v_tipo = 'conjunto' then
    -- Acuerdo conjunto: deuda reconocida (importe) − quita = entrada + cuotas; la bonificación de royalty es opcional
    if v_n = 0 then raise exception 'calendario_vacio'; end if;
    if coalesce(v_imp, 0) <= 0 then raise exception 'falta_importe'; end if;
    if abs(coalesce(v_imp, 0) - coalesce(nullif(p->'datos'->>'quita', '')::numeric, 0)
           - (select coalesce(sum((c->>'importe')::numeric), 0) from jsonb_array_elements(p->'datos'->'calendario') c)
           - coalesce(nullif(p->'datos'->>'entrada', '')::numeric, 0)) > 0.05 then
      raise exception 'calendario_no_cuadra';
    end if;
    if (coalesce(nullif(p->'datos'->>'porcentaje', '')::numeric, 0) > 0 or coalesce(nullif(p->'datos'->>'importe_mes', '')::numeric, 0) > 0)
       and (nullif(p->>'desde', '') is null or nullif(p->>'hasta', '') is null) then raise exception 'falta_periodo'; end if;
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
  v_rev := (v_tipo in ('plan_pago', 'conjunto') and (v_n > (v_lim->>'max_cuotas')::int or coalesce((p->'datos'->>'quita')::numeric, 0) > 0))
        or (v_tipo in ('bonificacion', 'conjunto') and coalesce((p->'datos'->>'porcentaje')::numeric, 0) > (v_lim->>'max_bonif_pct')::numeric)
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
        when 'conjunto' then 'Te piden aprobar un acuerdo conjunto (deuda, plan y bonificación)'
        else 'Te piden aprobar una bonificación de royalty' end,
      coalesce(p->'franquiciado'->>'sociedad', '') || case when v_tipo = 'renovacion' then coalesce(' · ' || nullif(p->>'local_nombre', ''), '') || ' · ' || coalesce(p->'datos'->>'duracion', '?') || ' años'
        else coalesce(' · ' || public.aviso_eur(v_imp) || case when v_tipo = 'gestion_google' then ' al mes' else '' end, '') end,
      './acuerdos.html?id=' || v_a.id, me, null, null, comp);
    if v_tipo in ('plan_pago', 'conjunto') then perform public.acuerdo_deuda(v_a.id, 'Legal', case v_tipo when 'conjunto' then 'Acuerdo conjunto propuesto' else 'Plan de pago propuesto' end); end if;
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
    v_pref := case v_a.tipo when 'plan_pago' then 'PP' when 'gestion_google' then 'GG' when 'renovacion' then 'RC' when 'conjunto' then 'AC' else 'BR' end;
    if v_a.numero is not null then
      v_num := v_a.numero; -- vuelve a aprobarse tras cambiar cifras: conserva su número
    else
      insert into acuerdo_contadores(company_id, prefijo, anio, ultimo) values (v_a.company_id, v_pref, v_anio, 1)
        on conflict (company_id, prefijo, anio) do update set ultimo = acuerdo_contadores.ultimo + 1
        returning ultimo into v_ult;
      v_num := v_pref || '-' || v_anio || '-' || lpad(v_ult::text, 4, '0');
    end if;
    update acuerdos set numero = v_num where id = p_id;
    if v_a.tipo in ('plan_pago', 'conjunto') then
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
          when 'conjunto' then 'Acuerdo conjunto: deuda de ' || public.aviso_eur(v_a.importe)
               || coalesce(', quita de ' || public.aviso_eur(nullif(nullif(v_a.datos->>'quita', '')::numeric, 0)), '')
               || ', plan en ' || coalesce(jsonb_array_length(v_a.datos->'calendario'), 0) || ' cuotas'
               || coalesce(', bonificación de royalty ' || coalesce(nullif(v_a.datos->>'porcentaje', '') || ' %', public.aviso_eur(nullif(v_a.datos->>'importe_mes', '')::numeric) || ' al mes')
                           || ' del ' || to_char(v_a.desde, 'DD/MM/YYYY') || ' al ' || to_char(v_a.hasta, 'DD/MM/YYYY'), '')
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
    if v_a.tipo in ('plan_pago', 'conjunto') and coalesce((v_a.datos->>'sin_firma')::boolean, false) then
      perform public.acuerdo_deuda(p_id, 'En plan de pago', 'Aprobado ' || v_num || ' sin documento a firmar');
    end if;
  end if;
  update acuerdos set estado = p_decision, decidido_por = me, decidido_at = now(), nota_decision = nullif(p_nota, ''), updated_at = now()
   where id = p_id;
  perform public.acuerdo_evento(p_id, p_decision, me, null, null, null, jsonb_build_object('nota', nullif(p_nota, ''), 'numero', v_num));
  if p_decision = 'rechazado' and v_a.tipo in ('plan_pago', 'conjunto') then perform public.acuerdo_deuda(p_id, 'Franquicias', 'Plan de pago rechazado'); end if;
  perform public.aviso_crear(v_a.propuesto_por, 'decision',
    case p_decision when 'aprobado' then 'Acuerdo aprobado' when 'devuelto' then 'Te devuelven un acuerdo para cambiarlo' else 'Acuerdo rechazado' end,
    coalesce(v_num || ' · ', '') || coalesce(v_a.franquiciado->>'sociedad', '') || coalesce(' · «' || nullif(p_nota, '') || '»', ''),
    './acuerdos.html?id=' || p_id, me, null, null, v_a.company_id);
  return coalesce(v_num, p_decision);
end $function$;

create or replace function public.acuerdo_tras_firma(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_a acuerdos; d jsonb; v_ini date; v_fin date; v_soc text;
begin
  select * into v_a from acuerdos where id = p_id;
  if v_a.peticion_id is not null and exists (select 1 from pg_proc where proname = 'com_peticion_hecha') then
    execute 'select public.com_peticion_hecha($1::bigint, $2)' using v_a.peticion_id, 'Firmado ' || v_a.numero;
  end if;
  if v_a.tipo in ('plan_pago', 'conjunto') then perform public.acuerdo_deuda(p_id, 'En plan de pago', 'Firmado ' || v_a.numero); end if;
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

-- Plantilla v1 del acuerdo conjunto: sigue la del plan de pago (reconocimiento de deuda y pago aplazado) y añade la quita,
-- la bonificación de royalty y la vinculación. BORRADOR para que Legal lo revise.
insert into public.acuerdo_plantillas (company_id, tipo, version, titulo, cuerpo, activa)
select 'provalliance', 'conjunto', 1, 'Acuerdo de reconocimiento de deuda, pago aplazado y bonificaciones', $t$# ACUERDO DE RECONOCIMIENTO DE DEUDA, PAGO APLAZADO Y BONIFICACIONES

En {{ciudad}}, a {{fecha}}.

## REUNIDOS

De una parte, {{compania.intro}}. En adelante, «la Compañía».

Y de otra, {{franquiciado.intro}}. En adelante, «{{franquiciado.corto}}» o «el Franquiciado».

Denominadas en adelante, conjuntamente, las «PARTES». Ambas PARTES se reconocen mutuamente la capacidad legal necesaria para otorgar el presente Acuerdo y

## MANIFIESTAN

PRIMERO. Que las PARTES suscribieron, en fecha {{contrato.fecha}}, un contrato de franquicia para la instalación y explotación de un salón de peluquería en {{salon.direccion}} (en adelante, el «Contrato de Franquicia» y el «Salón»).

{{contrato.situacion}}

SEGUNDO. Que, en la fecha en que se suscribe el presente Acuerdo, el Franquiciado adeuda a la Compañía un importe total de {{importe_letras}} ({{importe}}) de principal, consistente en importes vencidos y no pagados, siendo, en consecuencia, deuda líquida, vencida y exigible, de acuerdo con el siguiente detalle:

{{tabla_facturas}}

{{detalle_deuda}}

El Franquiciado reconoce expresamente (i) adeudar los importes relacionados y (ii) que los servicios correspondientes a las facturas relacionadas han sido prestados.

TERCERO. Que, tras las negociaciones mantenidas entre las PARTES, acuerdan regular en un único documento la deuda existente, su pago y las bonificaciones que se indican, con arreglo a los siguientes

## PACTOS

PRIMERO. Condonación parcial de la deuda. {{quita_texto}}

SEGUNDO. Pago aplazado. La Compañía concede al Franquiciado la posibilidad de abonar {{importe_pagar_letras}} ({{importe_pagar}}) de forma aplazada y fraccionada: {{entrada_texto}}en {{num_cuotas}} cuotas mensuales, con vencimiento el día {{dia_pago}} de cada mes, comenzando el {{primera_cuota}} y finalizando el {{ultima_cuota}}.

{{cuotas_texto}}

{{tabla_cuotas}}

Las PARTES acuerdan expresamente que los pagos se imputarán a las cantidades debidas indicadas en el Manifiesto Segundo por orden de antigüedad de su fecha de vencimiento, comenzando por la factura cuyo vencimiento sea más antiguo.

TERCERO. Forma de pago. Los pagos se harán por {{forma_pago}}. El Franquiciado autoriza irrevocablemente a la Compañía para que domicilie la totalidad de los pagos identificados en el Pacto Segundo en la cuenta bancaria abierta a su nombre con IBAN {{franquiciado.iban}}.

CUARTO. Bonificación del royalty. {{bonif_texto}}

QUINTO. Vinculación. {{vinculacion_texto}}

SEXTO. Resolución anticipada en caso de impago. En caso de falta de pago de cualquiera de los importes estipulados en el Pacto Segundo en sus respectivos vencimientos, o de cualquier otra cantidad que, en el futuro, sea exigible a favor de la Compañía, así como en caso de incumplimiento por parte del Franquiciado de cualquier obligación derivada del Contrato de Franquicia, de sus documentos complementarios o del presente Acuerdo, la Compañía quedará facultada para resolver de pleno derecho el presente Acuerdo, sin necesidad de requerimiento previo, y exigir en un solo acto el pago íntegro de todas las cantidades pendientes, con los gastos e intereses de demora que correspondan. La Compañía hace expresa reserva de las acciones legales pertinentes.

SÉPTIMO. Contrato de Franquicia. El presente Acuerdo no modifica ni sustituye las obligaciones del Contrato de Franquicia que sigan vigentes, ni supone renuncia de la Compañía a ningún derecho o acción, salvo lo expresamente previsto en él.

OCTAVO. Condiciones particulares: {{condiciones}}.

NOVENO. Confidencialidad. El presente Acuerdo es confidencial. En caso de vulneración de dicha confidencialidad por parte del Franquiciado, la Compañía quedará facultada para aplicar las mismas consecuencias que las recogidas en el Pacto Sexto.

DÉCIMO. Firma electrónica y protección de datos. Las PARTES firman el presente Acuerdo por medios electrónicos a través de la plataforma Synqalia, que identifica a cada firmante mediante un enlace personal y un código de un solo uso enviado a su correo electrónico y conserva un registro de evidencias de cada paso de la firma, y le reconocen plena validez y eficacia conforme al Reglamento (UE) 910/2014 y la Ley 6/2020. Los datos personales se tratarán conforme al Reglamento (UE) 2016/679, con la única finalidad de gestionar la relación entre las PARTES, y se conservarán en servidores situados en la Unión Europea.

UNDÉCIMO. Jurisdicción y fuero. Las PARTES, con renuncia a su propio fuero, si lo tuvieren, se someten a los Juzgados y Tribunales de {{jurisdiccion}} para cualquier controversia relativa al presente Acuerdo.

Y en prueba de conformidad, las PARTES firman electrónicamente el presente Acuerdo en el lugar y fecha indicados en el encabezamiento.
$t$, true
where not exists (select 1 from public.acuerdo_plantillas where company_id = 'provalliance' and tipo = 'conjunto');
