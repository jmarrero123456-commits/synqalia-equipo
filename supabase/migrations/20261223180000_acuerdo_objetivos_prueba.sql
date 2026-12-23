-- Jaime 23/12/2026 (por voz):
-- 1) Cláusula de objetivos de compra en la bonificación: si no los cumple, lo bonificado pasa a deuda.
--    Por defecto devuelve la parte proporcional a lo no alcanzado; en cada acuerdo se puede pedir la devolución total.
--    Plantilla de bonificación v3 (activa, pendiente de validar). Las bonificaciones sin enviar a firmar pasan a la v3.
-- 2) Quien edita plantillas puede darlas por validadas (nombre y fecha) sin crear versión nueva.
-- 3) Envío de prueba: copia oculta del acuerdo (prueba_de), sin salón ni deuda, documento marcado «PRUEBA - SIN VALIDEZ»,
--    sin pedir ni avisar a jurídico/financiero. El acuerdo real no cambia. Los eventos siguen siendo inmutables:
--    la copia se anula al terminar y queda oculta, no borrada.

alter table public.acuerdos add column if not exists prueba_de bigint references public.acuerdos(id);
create index if not exists acuerdos_prueba_de_idx on public.acuerdos(prueba_de) where prueba_de is not null;

create or replace function public.acuerdo_plantilla_validar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_p acuerdo_plantillas;
begin
  if not public.acuerdo_editor() then raise exception 'no_autorizado'; end if;
  select * into v_p from acuerdo_plantillas where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_p.id is null then raise exception 'no_existe'; end if;
  update acuerdo_plantillas set validada_por = me, validada_at = now() where id = p_id;
  insert into audit_log(company_id, accion, detalle)
  values (v_p.company_id, 'acuerdo.plantilla_validada', jsonb_build_object('tipo', v_p.tipo, 'version', v_p.version, 'por', me));
end $$;
revoke all on function public.acuerdo_plantilla_validar(bigint) from public, anon;
grant execute on function public.acuerdo_plantilla_validar(bigint) to authenticated;

create or replace function public.acuerdo_prueba_crear(p_id bigint) returns bigint
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; v_id bigint;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual();
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  if v_a.prueba_de is not null then raise exception 'ya_es_prueba'; end if;
  if v_a.estado <> 'aprobado' then raise exception 'no_listo'; end if;
  insert into acuerdos(company_id, tipo, estado, numero, local_id, locales, local_nombre, tercero_x3, franquiciado, datos, importe, desde, hasta,
                       plantilla_id, plantilla_version, nivel_firma, revision_juridica, aprobador, propuesto_por, propuesto_at,
                       decidido_por, decidido_at, prueba_de, updated_at)
  values (v_a.company_id, v_a.tipo, 'aprobado', 'PRUEBA-' || coalesce(v_a.numero, v_a.id::text), null, '{}', v_a.local_nombre, null,
          v_a.franquiciado, v_a.datos || '{"prueba": true}'::jsonb, v_a.importe, v_a.desde, v_a.hasta,
          v_a.plantilla_id, v_a.plantilla_version, v_a.nivel_firma, v_a.revision_juridica, v_a.aprobador, me, now(),
          v_a.decidido_por, now(), v_a.id, now())
  returning id into v_id;
  perform public.acuerdo_evento(v_id, 'prueba_creada', me, null, null, null, jsonb_build_object('de', v_a.id, 'numero', v_a.numero));
  perform public.trabajo_encolar(v_a.company_id, 'acuerdos.generar', jsonb_build_object('acuerdo_id', v_id));
  return v_id;
end $$;
revoke all on function public.acuerdo_prueba_crear(bigint) from public, anon;
grant execute on function public.acuerdo_prueba_crear(bigint) to authenticated;

create or replace function public.acuerdo_prueba_terminar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null or v_a.prueba_de is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  update acuerdo_firmantes set token_hash = null, token_caduca = now() where acuerdo_id = p_id and estado <> 'firmado';
  update acuerdos set estado = 'anulado', updated_at = now() where id = p_id;
  perform public.acuerdo_evento(p_id, 'anulado', me, null, null, null, jsonb_build_object('nota', 'Fin de la prueba'));
end $$;
revoke all on function public.acuerdo_prueba_terminar(bigint) from public, anon;
grant execute on function public.acuerdo_prueba_terminar(bigint) to authenticated;

-- Enviar a firmar: la prueba no necesita jurídico ni financiero
do $m$ declare f text; begin
  f := pg_get_functiondef('public.acuerdo_enviar_firma(bigint, jsonb)'::regprocedure);
  if position('v_a.prueba_de is null and (' in f) = 0 then
    f := replace(f, 'if v_aj.company_id is null or cardinality(v_aj.juridico) = 0 or cardinality(v_aj.financiero) = 0 then',
                    'if v_a.prueba_de is null and (v_aj.company_id is null or cardinality(v_aj.juridico) = 0 or cardinality(v_aj.financiero) = 0) then');
    if position('v_a.prueba_de is null and (' in f) = 0 then raise exception 'no se pudo adaptar acuerdo_enviar_firma'; end if;
    execute f;
  end if;
end $m$;

-- Motivo y objetivos de compra editables mientras no se haya enviado a firmar
create or replace function public.acuerdo_editar_bonif(p_id bigint, p_motivo text, p_objetivos text, p_devolucion text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; v_obj text := nullif(trim(coalesce(p_objetivos, '')), '');
        v_dev text := case when p_devolucion = 'total' then 'total' else 'proporcional' end;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if v_a.tipo <> 'bonificacion' then raise exception 'no_editable'; end if;
  if length(coalesce(v_obj, '')) > 1500 then raise exception 'texto_largo'; end if;
  -- Primero los objetivos, para que el documento que regenera acuerdo_editar_motivo ya los lleve
  update acuerdos set datos = datos || jsonb_build_object('objetivos', v_obj, 'devolucion', v_dev), updated_at = now() where id = p_id;
  perform public.acuerdo_editar_motivo(p_id, p_motivo); -- comprueba permisos y estado, guarda el motivo, regenera y avisa
  if coalesce(v_a.datos->>'objetivos', '') <> coalesce(v_obj, '') or coalesce(v_a.datos->>'devolucion', 'proporcional') <> v_dev then
    perform public.acuerdo_evento(p_id, 'motivo_editado', me, null, null, null, jsonb_build_object('objetivos', v_obj, 'devolucion', v_dev));
  end if;
end $$;
revoke all on function public.acuerdo_editar_bonif(bigint, text, text, text) from public, anon;
grant execute on function public.acuerdo_editar_bonif(bigint, text, text, text) to authenticated;

-- Plantilla de bonificación v3 con la cláusula de objetivos de compra (pendiente de validar)
insert into public.acuerdo_plantillas (company_id, tipo, version, titulo, cuerpo, activa)
select 'provalliance', 'bonificacion', 3, 'Acuerdo de bonificación temporal de royalty', $t$# ACUERDO DE BONIFICACIÓN TEMPORAL DE ROYALTY

En {{ciudad}}, a {{fecha}}.

## REUNIDOS

De una parte, {{compania.intro}}. En adelante, «la Compañía».

Y de otra, {{franquiciado.intro}}. En adelante, «{{franquiciado.corto}}» o «el Franquiciado».

Ambas PARTES se reconocen capacidad suficiente para otorgar este documento y

## MANIFIESTAN

PRIMERO. Que con fecha {{contrato.fecha}} las PARTES suscribieron un contrato de franquicia (en adelante, «el Contrato») para la explotación del salón situado en {{salon.direccion}} (en adelante, «el Salón»).

SEGUNDO. Que el Franquiciado ha solicitado una bonificación temporal del canon de explotación (royalty) del Salón, y la Compañía la concede con el fin de {{motivo_doc}}, por lo que las PARTES acuerdan las siguientes

## CLÁUSULAS

PRIMERA. Bonificación. La Compañía bonifica al Franquiciado {{bonificacion}} del royalty del Salón durante el periodo del {{desde}} al {{hasta}}, ambos incluidos.

SEGUNDA. Objetivos de compra. {{objetivos_texto}}

TERCERA. Condiciones. La bonificación se mantiene mientras el Franquiciado esté al corriente de sus pagos y cumpla las siguientes condiciones: {{condiciones}}. Si las incumple, la bonificación quedará sin efecto desde ese momento.

CUARTA. Carácter excepcional. Esta bonificación es excepcional y temporal. No modifica el royalty pactado en el Contrato, que se aplicará en su integridad al terminar el periodo, ni crea derecho a bonificaciones futuras.

QUINTA. Confidencialidad. Las PARTES mantendrán este acuerdo en reserva.

SEXTA. Ley y jurisdicción. Este acuerdo se rige por la ley española. Para cualquier controversia, las PARTES se someten a los Juzgados y Tribunales de {{jurisdiccion}}.

Y en prueba de conformidad, ambas PARTES firman este acuerdo electrónicamente.
$t$, false
where not exists (select 1 from public.acuerdo_plantillas where company_id = 'provalliance' and tipo = 'bonificacion' and version = 3);
update public.acuerdo_plantillas set activa = (version = 3) where company_id = 'provalliance' and tipo = 'bonificacion';

-- Las bonificaciones aún sin enviar a firmar pasan a la v3; las aprobadas se regeneran
do $m$ declare r record; v_pl acuerdo_plantillas; begin
  select * into v_pl from acuerdo_plantillas where company_id = 'provalliance' and tipo = 'bonificacion' and activa;
  for r in select a.* from acuerdos a
            where a.company_id = 'provalliance' and a.tipo = 'bonificacion' and a.prueba_de is null
              and a.estado in ('borrador', 'pendiente', 'devuelto', 'aprobado') and a.plantilla_id <> v_pl.id
              and not exists (select 1 from acuerdo_firmantes f where f.acuerdo_id = a.id) loop
    update acuerdos set plantilla_id = v_pl.id, plantilla_version = v_pl.version,
           pdf_ref = case when estado = 'aprobado' then null else pdf_ref end,
           pdf_sha256 = case when estado = 'aprobado' then null else pdf_sha256 end, updated_at = now()
     where id = r.id;
    perform public.acuerdo_evento(r.id, 'datos_actualizados', 'synqalia', null, null, null,
      jsonb_build_object('motivo', 'Plantilla v' || v_pl.version || ': cláusula de objetivos de compra'));
    if r.estado = 'aprobado' and not coalesce((r.datos->>'sin_firma')::boolean, false) then
      perform public.trabajo_encolar(r.company_id, 'acuerdos.generar', jsonb_build_object('acuerdo_id', r.id));
    end if;
  end loop;
end $m$;
