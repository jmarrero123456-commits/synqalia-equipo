-- Acuerdo «Autorización de gestión de la ficha de Google» (22/12/2026, pedido por Jaime).
-- El franquiciado autoriza a la compañía a gestionar su Perfil de Empresa de Google a cambio de una cuota mensual.
-- Numeración GG-AAAA-NNNN. Al firmarse, el correo va a Legal (acuerdo nuevo) y a Financiero (giro nuevo).

alter table public.acuerdos drop constraint if exists acuerdos_tipo_check;
alter table public.acuerdos add constraint acuerdos_tipo_check check (tipo in ('plan_pago','bonificacion','gestion_google'));
alter table public.acuerdo_plantillas drop constraint if exists acuerdo_plantillas_tipo_check;
alter table public.acuerdo_plantillas add constraint acuerdo_plantillas_tipo_check check (tipo in ('plan_pago','bonificacion','gestion_google'));

create or replace function public.acuerdo_tipo_txt(p_tipo text) returns text language sql immutable as $$
  select case p_tipo when 'plan_pago' then 'plan de pago' when 'bonificacion' then 'bonificación de royalty'
    when 'gestion_google' then 'gestión de la ficha de Google' else p_tipo end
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
  if v_tipo not in ('plan_pago','bonificacion','gestion_google') then raise exception 'tipo_no_valido'; end if;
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
  select limites into v_lim from acuerdo_ajustes where company_id = comp;
  v_lim := coalesce(v_lim, '{"max_cuotas": 24, "max_bonif_pct": 50}'::jsonb);
  v_rev := (v_tipo = 'plan_pago' and (v_n > (v_lim->>'max_cuotas')::int or coalesce((p->'datos'->>'quita')::numeric, 0) > 0))
        or (v_tipo = 'bonificacion' and coalesce((p->'datos'->>'porcentaje')::numeric, 0) > (v_lim->>'max_bonif_pct')::numeric);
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
        else 'Te piden aprobar una bonificación de royalty' end,
      coalesce(p->'franquiciado'->>'sociedad', '') || coalesce(' · ' || public.aviso_eur(v_imp) || case when v_tipo = 'gestion_google' then ' al mes' else '' end, ''),
      './acuerdos.html?id=' || v_a.id, me, null, null, comp);
    perform public.acuerdo_deuda(v_a.id, 'Legal', 'Plan de pago propuesto');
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
    v_pref := case v_a.tipo when 'plan_pago' then 'PP' when 'gestion_google' then 'GG' else 'BR' end;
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
    if not coalesce((v_a.datos->>'sin_firma')::boolean, false) or v_a.tipo = 'gestion_google' then
      perform public.trabajo_encolar(v_a.company_id, 'acuerdos.generar', jsonb_build_object('acuerdo_id', p_id));
    end if;
    if v_a.local_id is not null then
      insert into local_comentarios(company_id, local_id, autor_email, texto)
      values (v_a.company_id, v_a.local_id, me,
        v_num || ' aprobado · ' || case v_a.tipo
          when 'plan_pago' then 'Plan de pago de ' || public.aviso_eur(v_a.importe) || ' en ' || coalesce(jsonb_array_length(v_a.datos->'calendario'), 0) || ' cuotas'
          when 'gestion_google' then 'Gestión de la ficha de Google por ' || public.aviso_eur(v_a.importe) || ' al mes más IVA'
          else 'Bonificación de royalty ' || coalesce(nullif(v_a.datos->>'porcentaje', '') || ' %', public.aviso_eur(nullif(v_a.datos->>'importe_mes', '')::numeric) || ' al mes', '')
               || ' del ' || to_char(v_a.desde, 'DD/MM/YYYY') || ' al ' || to_char(v_a.hasta, 'DD/MM/YYYY') end
        || case when coalesce((v_a.datos->>'sin_firma')::boolean, false) and v_a.tipo <> 'gestion_google' then ' (sin documento a firmar)' else ' (pendiente de firma)' end
        || coalesce('. Motivo: ' || nullif(v_a.datos->>'motivo', ''), '') || coalesce('. Comentario: ' || nullif(p_nota, ''), ''));
    end if;
    if v_a.tipo = 'plan_pago' and coalesce((v_a.datos->>'sin_firma')::boolean, false) then
      perform public.acuerdo_deuda(p_id, 'En plan de pago', 'Aprobado ' || v_num || ' sin documento a firmar');
    end if;
  end if;
  update acuerdos set estado = p_decision, decidido_por = me, decidido_at = now(), nota_decision = nullif(p_nota, ''), updated_at = now()
   where id = p_id;
  perform public.acuerdo_evento(p_id, p_decision, me, null, null, null, jsonb_build_object('nota', nullif(p_nota, ''), 'numero', v_num));
  if p_decision = 'rechazado' then perform public.acuerdo_deuda(p_id, 'Franquicias', 'Plan de pago rechazado'); end if;
  perform public.aviso_crear(v_a.propuesto_por, 'decision',
    case p_decision when 'aprobado' then 'Acuerdo aprobado' when 'devuelto' then 'Te devuelven un acuerdo para cambiarlo' else 'Acuerdo rechazado' end,
    coalesce(v_num || ' · ', '') || coalesce(v_a.franquiciado->>'sociedad', '') || coalesce(' · «' || nullif(p_nota, '') || '»', ''),
    './acuerdos.html?id=' || p_id, me, null, null, v_a.company_id);
  return coalesce(v_num, p_decision);
end $function$;

-- Plantilla v1 (borrador para revisión de Legal; doc https://claude.ai/artifact/SiTsCZv39MhMGt5DwD8H3u)
insert into public.acuerdo_plantillas (company_id, tipo, version, titulo, cuerpo, activa)
select 'provalliance', 'gestion_google', 1, 'Autorización para la gestión del Perfil de Empresa de Google', $t$# AUTORIZACIÓN PARA LA GESTIÓN DEL PERFIL DE EMPRESA DE GOOGLE

En {{ciudad}}, a {{fecha}}.

## REUNIDOS

De una parte, {{compania.intro}}. En adelante, «la Compañía».

Y de otra, {{franquiciado.intro}}. En adelante, «{{franquiciado.corto}}» o «el Franquiciado».

Denominadas en adelante, conjuntamente, las «PARTES». Ambas PARTES se reconocen mutuamente la capacidad legal necesaria para otorgar la presente autorización y

## MANIFIESTAN

PRIMERO. Que las PARTES suscribieron, en fecha {{contrato.fecha}}, un contrato de franquicia para la explotación de un salón de peluquería en {{salon.direccion}} (en adelante, el «Salón»).

SEGUNDO. Que el Franquiciado es titular del Perfil de Empresa de Google del Salón, publicado con el nombre «{{ficha.nombre}}» ({{ficha.enlace}}) (en adelante, la «Ficha»).

TERCERO. Que la Compañía ofrece a los salones de su red un servicio de gestión de la Ficha, y que el Franquiciado desea contratarlo.

CUARTO. Que el Franquiciado ha sido informado de que Google ofrece el Perfil de Empresa de forma gratuita, y de que la cuota de este documento retribuye únicamente el servicio de gestión que presta la Compañía.

QUINTO. Que las políticas de Google exigen el consentimiento previo y por escrito del titular de la Ficha para que un tercero la gestione en su nombre, por lo que las PARTES acuerdan los siguientes

## PACTOS

PRIMERO. Autorización. El Franquiciado autoriza a la Compañía a acceder a la Ficha como administrador, a través de la cuenta corporativa {{cuenta_gestion}}, sin que ninguna de las PARTES tenga que facilitar contraseñas, y a realizar en su nombre las siguientes tareas:

a) Mantener los datos del Salón: nombre, dirección, teléfono, web, categorías, servicios, horarios y horarios especiales.

b) Publicar fotografías y publicaciones.

c) Leer las reseñas y responderlas en nombre del Salón, en los términos del Pacto Tercero.

d) Consultar las estadísticas de la Ficha y elaborar informes para el Franquiciado.

e) Informar al Franquiciado de los cambios relevantes que realice en la Ficha.

SEGUNDO. Titularidad. El Franquiciado conserva en todo momento la titularidad de la Ficha. La Compañía no solicitará la condición de propietario principal ni retirará el acceso de los propietarios, y el Franquiciado podrá revisar o revocar el acceso de la Compañía cuando lo desee.

TERCERO. Respuesta a reseñas. {{respuestas_auto}} Las reseñas de una, dos o tres estrellas no se responderán de forma automática: la Compañía preparará una propuesta de respuesta, la trasladará al Franquiciado a través de su área manager y la publicará una vez revisada. El Franquiciado podrá pedir por escrito que se desactiven las respuestas automáticas en cualquier momento.

CUARTO. Políticas de Google. Las PARTES se comprometen a cumplir las políticas de contenido y de reseñas de Google. En particular, no ofrecerán incentivos a cambio de reseñas, no pedirán reseñas solo a clientes satisfechos, no publicarán reseñas propias o falsas y mantendrán datos veraces del Salón.

QUINTO. Cuota. El Franquiciado abonará a la Compañía una cuota mensual de {{cuota_letras}} ({{cuota}}) más el IVA correspondiente, desde el {{inicio}}. La cuota figurará como concepto separado en la factura que la Compañía emita al Franquiciado y se cobrará mediante recibo domiciliado el día {{dia_pago}} de cada mes en la cuenta con IBAN {{franquiciado.iban}}, que el Franquiciado autoriza a tal efecto. La Compañía podrá actualizar la cuota comunicándolo con treinta (30) días de antelación; en ese plazo, el Franquiciado podrá dar por terminado este servicio sin coste.

SEXTO. Duración y terminación. Esta autorización es de duración indefinida. Cualquiera de las PARTES podrá darla por terminada en cualquier momento comunicándolo por escrito con quince (15) días de antelación. Terminará también, sin necesidad de aviso, si se extingue el contrato de franquicia o el Salón deja de estar en explotación. En cualquier caso, la Compañía dejará de gestionar la Ficha y retirará su acceso en un plazo máximo de siete (7) días hábiles, y dejará de girar la cuota a partir del mes siguiente.

SÉPTIMO. Protección de datos. Las reseñas y los mensajes de la Ficha contienen datos personales de terceros. La Compañía los tratará por cuenta del Franquiciado, solo para prestar este servicio, conforme al Reglamento (UE) 2016/679 y a las condiciones de uso de Google, y no los conservará más tiempo del que estas permitan. Los datos y las estadísticas de la Ficha no se compartirán con otros franquiciados.

OCTAVO. Responsabilidad. La Compañía no responde de las decisiones de Google sobre la Ficha, como suspensiones, cambios en su posicionamiento o retirada de reseñas, ni de las reseñas publicadas por terceros.

NOVENO. Confidencialidad. Las PARTES mantendrán en reserva el contenido de este documento.

DÉCIMO. Ley y jurisdicción. Este documento se rige por la ley española. Para cualquier controversia, las PARTES se someten a los Juzgados y Tribunales de {{jurisdiccion}}.

Y en prueba de conformidad, ambas PARTES firman este documento electrónicamente.
$t$, true
where not exists (select 1 from public.acuerdo_plantillas where company_id = 'provalliance' and tipo = 'gestion_google');
