-- Acuerdo de cambio de sociedad franquiciadora (Jaime 24/12/2026): la sociedad del grupo que hoy tiene el contrato
-- de franquicia lo cede a otra del grupo, para que esta facture y gire los recibos (royalty, publicidad y productos).
-- Tipo cambio_sociedad, numeración CS-AAAA-NNNN, plantilla v1 sin validar. Al firmarse, la ficha del salón pasa a la
-- sociedad nueva (local_etapas.franquiciador). datos.franquiciador = sociedad nueva (firma); datos.sociedad_anterior = la que cede.

alter table public.acuerdos drop constraint if exists acuerdos_tipo_check;
alter table public.acuerdos add constraint acuerdos_tipo_check check (tipo in ('plan_pago','bonificacion','gestion_google','renovacion','conjunto','cambio_sociedad'));
alter table public.acuerdo_plantillas drop constraint if exists acuerdo_plantillas_tipo_check;
alter table public.acuerdo_plantillas add constraint acuerdo_plantillas_tipo_check check (tipo in ('plan_pago','bonificacion','gestion_google','anexo_gestion_google','renovacion','conjunto','cambio_sociedad'));

create or replace function public.acuerdo_tipo_txt(p_tipo text) returns text language sql immutable as $$
  select case p_tipo when 'plan_pago' then 'plan de pago' when 'bonificacion' then 'bonificación de royalty'
    when 'gestion_google' then 'gestión de la ficha de Google' when 'renovacion' then 'renovación del contrato de franquicia'
    when 'conjunto' then 'acuerdo conjunto de deuda, plan de pago y bonificación'
    when 'cambio_sociedad' then 'cambio de sociedad franquiciadora' else p_tipo end
$$;

-- Se añaden los casos del tipo nuevo a las funciones existentes, sin reescribirlas enteras
do $m$
declare f text;
begin
  f := pg_get_functiondef('public.acuerdo_proponer(jsonb)'::regprocedure);
  if position('cambio_sociedad' in f) = 0 then
    f := replace(f, $a$if v_tipo not in ('plan_pago','bonificacion','gestion_google','renovacion','conjunto') then raise exception 'tipo_no_valido'; end if;$a$,
      $a$if v_tipo not in ('plan_pago','bonificacion','gestion_google','renovacion','conjunto','cambio_sociedad') then raise exception 'tipo_no_valido'; end if;
  if v_tipo = 'cambio_sociedad' and not coalesce((p->>'borrador')::boolean, false) then
    if nullif(p->>'local_id', '') is null then raise exception 'falta_salon'; end if;
    if nullif(p->'datos'->>'sociedad_anterior', '') is null or nullif(p->'datos'->>'franquiciador', '') is null
       or p->'datos'->>'sociedad_anterior' = p->'datos'->>'franquiciador' then raise exception 'faltan_sociedades'; end if;
    if nullif(p->'datos'->>'fecha_efecto', '') is null then raise exception 'falta_fecha_efecto'; end if;
  end if;$a$);
    f := replace(f, $a$when 'conjunto' then 'Te piden aprobar un acuerdo conjunto (deuda, plan y bonificación)'$a$,
      $a$when 'conjunto' then 'Te piden aprobar un acuerdo conjunto (deuda, plan y bonificación)'
        when 'cambio_sociedad' then 'Te piden aprobar un cambio de sociedad franquiciadora'$a$);
    execute f;
  end if;

  f := pg_get_functiondef('public.acuerdo_decidir(bigint,text,text)'::regprocedure);
  if position('cambio_sociedad' in f) = 0 then
    f := replace(f, $a$when 'conjunto' then 'AC' else 'BR' end;$a$, $a$when 'conjunto' then 'AC' when 'cambio_sociedad' then 'CS' else 'BR' end;$a$);
    f := replace(f, $a$          when 'gestion_google' then 'Gestión de la ficha de Google por '$a$,
      $a$          when 'cambio_sociedad' then 'Cambio de sociedad franquiciadora: el contrato pasa a '
               || coalesce((select g.nombre from grupo_sociedades g where g.company_id = v_a.company_id and g.codigo = v_a.datos->>'franquiciador'), v_a.datos->>'franquiciador', '?')
               || ' desde el ' || coalesce(to_char(nullif(v_a.datos->>'fecha_efecto', '')::date, 'DD/MM/YYYY'), '?')
          when 'gestion_google' then 'Gestión de la ficha de Google por '$a$);
    execute f;
  end if;

  f := pg_get_functiondef('public.acuerdo_tras_firma(bigint)'::regprocedure);
  if position('cambio_sociedad' in f) = 0 then
    f := replace(f, $a$  perform public.aviso_crear(v_a.propuesto_por, 'decision', 'Acuerdo firmado por todas las partes',$a$,
      $a$  if v_a.tipo = 'cambio_sociedad' and v_a.local_id is not null and nullif(v_a.datos->>'franquiciador', '') is not null then
    update local_etapas set franquiciador = v_a.datos->>'franquiciador', updated_at = now(), updated_by = 'synqalia'
     where local_id = v_a.local_id and company_id = v_a.company_id and hasta is null;
    insert into local_comentarios(company_id, local_id, autor_email, texto)
    values (v_a.company_id, v_a.local_id, v_a.propuesto_por, v_a.numero || ' firmado · el contrato de franquicia pasa a '
            || coalesce((select g.nombre from grupo_sociedades g where g.company_id = v_a.company_id and g.codigo = v_a.datos->>'franquiciador'), v_a.datos->>'franquiciador')
            || ' desde el ' || coalesce(to_char(nullif(v_a.datos->>'fecha_efecto', '')::date, 'DD/MM/YYYY'), '?') || '. Facturar y girar desde esa sociedad.');
  end if;
  perform public.aviso_crear(v_a.propuesto_por, 'decision', 'Acuerdo firmado por todas las partes',$a$);
    execute f;
  end if;

  f := pg_get_functiondef('public.mis_pendientes()'::regprocedure);
  if position('cambio_sociedad' in f) = 0 then
    f := replace(f, $a$when 'conjunto' then 'Aprobar acuerdo conjunto' else$a$, $a$when 'conjunto' then 'Aprobar acuerdo conjunto' when 'cambio_sociedad' then 'Aprobar cambio de sociedad franquiciadora' else$a$);
    execute f;
  end if;
end $m$;

-- Plantilla v1 (borrador: la valida Jaime o Legal)
insert into public.acuerdo_plantillas(company_id, tipo, version, titulo, cuerpo, activa)
select 'provalliance', 'cambio_sociedad', 1, 'Acuerdo de cesión de la posición de franquiciador', $t$# ACUERDO DE CESIÓN DE LA POSICIÓN CONTRACTUAL DEL FRANQUICIADOR

En {{ciudad}}, a {{fecha}}

## REUNIDOS

De una parte, {{anterior.intro}} (en adelante, el «Cedente»).

De otra parte, {{compania.intro}} (en adelante, el «Cesionario»).

Y de otra parte, {{franquiciado.intro}} (en adelante, el «Franquiciado»).

En adelante, conjuntamente, las «PARTES». Las PARTES se reconocen la capacidad legal necesaria para suscribir el presente Acuerdo y, a tal efecto,

## EXPONEN

PRIMERO. Que el Cedente y el Franquiciado suscribieron, con fecha {{contrato.fecha}}, un contrato de franquicia (en adelante, el «Contrato de Franquicia») para la explotación del salón sito en {{salon.direccion}} (en adelante, el «Salón»).

SEGUNDO. {{contrato.situacion}}

TERCERO. Que el Cedente y el Cesionario pertenecen al mismo grupo empresarial y que, por razones de organización interna, el grupo desea que sea el Cesionario quien ocupe la posición de franquiciador en el Contrato de Franquicia y quien facture y cobre al Franquiciado los importes que de él se derivan.

CUARTO. Que el Franquiciado está conforme con dicho cambio, por lo que las PARTES suscriben el presente Acuerdo con arreglo a los siguientes

## PACTOS

PRIMERO. Cesión. Con efectos desde el {{fecha_efecto}} (en adelante, la «Fecha de Efecto»), el Cedente cede al Cesionario su posición contractual de franquiciador en el Contrato de Franquicia, con todos los derechos y obligaciones que le corresponden, y el Cesionario la acepta y se subroga en ella. El Franquiciado presta su consentimiento expreso a esta cesión.

SEGUNDO. Mantenimiento de las condiciones. El Contrato de Franquicia continúa en vigor en sus mismos términos y condiciones (duración, royalty, canon de publicidad, suministro de productos y demás obligaciones de las PARTES), sin más modificación que la persona del franquiciador. Desde la Fecha de Efecto, toda referencia al Cedente en el Contrato de Franquicia se entenderá hecha al Cesionario.

TERCERO. Facturación y cobro. Desde la Fecha de Efecto, el Cesionario facturará al Franquiciado el royalty, el canon de publicidad, los productos y cualquier otro importe derivado del Contrato de Franquicia, y los cobrará mediante adeudo directo SEPA en la cuenta bancaria del Franquiciado. El Franquiciado autoriza al Cesionario a girar dichos recibos y se compromete a firmar la orden de domiciliación SEPA a favor del Cesionario que este le facilite.

CUARTO. Importes anteriores. Los importes devengados antes de la Fecha de Efecto que estén pendientes de pago podrán ser facturados o cobrados por el Cesionario, por cuenta del Cedente y por el mismo medio, a lo que el Franquiciado presta su conformidad. El pago hecho al Cesionario libera al Franquiciado frente al Cedente.

QUINTO. Garantías. Las garantías, fianzas o avales que el Franquiciado haya entregado en relación con el Contrato de Franquicia quedan, desde la Fecha de Efecto, a favor del Cesionario.

SEXTO. Protección de datos. Desde la Fecha de Efecto, el Cesionario será el responsable del tratamiento de los datos personales del Franquiciado necesarios para la ejecución del Contrato de Franquicia, en los mismos términos y con las mismas finalidades.

SÉPTIMO. Ley y jurisdicción. Este Acuerdo se rige por la ley española. Para cualquier controversia, las PARTES se someten a los juzgados y tribunales previstos en el Contrato de Franquicia o, en su defecto, a los de {{jurisdiccion}}.

Y en prueba de conformidad, las PARTES firman el presente Acuerdo en el lugar y la fecha indicados. Quien firma por la compañía lo hace en nombre y representación tanto del Cedente como del Cesionario.$t$, true
where not exists (select 1 from public.acuerdo_plantillas where company_id = 'provalliance' and tipo = 'cambio_sociedad');

notify pgrst, 'reload schema';
