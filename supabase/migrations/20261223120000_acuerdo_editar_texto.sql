-- Jaime 23/12/2026: el documento de un acuerdo se puede ajustar a mano después de proponerlo (y tras aprobarlo, antes de enviarlo a firmar),
-- imprimir y enviar a firmar. Pueden hacerlo administradores, quien lo propone, quien lo aprueba y el área manager que lleva el salón.
-- Cada versión del texto queda en el registro del acuerdo (acuerdo_eventos, inmutable). Plantilla de bonificación v2.

create or replace function public.acuerdo_puede_editar(v_a acuerdos) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or lower(coalesce(v_a.propuesto_por, '')) = public.me_email()
      or lower(coalesce(v_a.aprobador, '')) = public.me_email()
      or exists (select 1 from locales l where l.id = v_a.local_id and l.company_id = v_a.company_id and lower(l.responsable_email) = public.me_email())
$$;
revoke all on function public.acuerdo_puede_editar(acuerdos) from public, anon;

create or replace function public.acuerdo_editar_texto(p_id bigint, p_texto text, p_nota text default null) returns int
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; v_n int; v_txt text := nullif(trim(coalesce(p_texto, '')), '');
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  if v_a.estado not in ('borrador', 'pendiente', 'devuelto', 'aprobado') then raise exception 'no_editable'; end if;
  if length(coalesce(v_txt, '')) > 60000 then raise exception 'texto_largo'; end if;
  select count(*) + 1 into v_n from acuerdo_eventos where acuerdo_id = p_id and tipo = 'texto_editado';
  update acuerdos set
    datos = case when v_txt is null then datos - 'texto' else datos || jsonb_build_object('texto', v_txt) end
            - case when tipo = 'renovacion' and estado = 'aprobado' then 'legal_ok' else '' end,
    -- Ya aprobado: el PDF se vuelve a generar con el texto nuevo
    pdf_ref = case when estado = 'aprobado' then null else pdf_ref end,
    pdf_sha256 = case when estado = 'aprobado' then null else pdf_sha256 end,
    updated_at = now()
  where id = p_id;
  perform public.acuerdo_evento(p_id, 'texto_editado', me, null, null, null,
    jsonb_build_object('version', v_n, 'nota', nullif(trim(coalesce(p_nota, '')), ''), 'plantilla', v_txt is null, 'texto', v_txt,
                       'sha256', encode(extensions.digest(coalesce(v_txt, ''), 'sha256'), 'hex')));
  if v_a.estado = 'aprobado' and not coalesce((v_a.datos->>'sin_firma')::boolean, false) then
    perform public.trabajo_encolar(v_a.company_id, 'acuerdos.generar', jsonb_build_object('acuerdo_id', p_id));
  end if;
  -- Si lo cambia otra persona después de aprobarlo, quien aprobó se entera
  if v_a.estado = 'aprobado' and lower(coalesce(v_a.aprobador, '')) <> me then
    perform public.aviso_crear(v_a.aprobador, 'decision', 'Han cambiado el texto de un acuerdo que aprobaste',
      coalesce(v_a.numero, '') || ' · ' || coalesce(v_a.franquiciado->>'sociedad', '') || coalesce(' · «' || nullif(trim(p_nota), '') || '»', ''),
      './acuerdos.html?id=' || p_id, me, null, null, v_a.company_id);
  end if;
  return v_n;
end $$;
revoke all on function public.acuerdo_editar_texto(bigint, text, text) from public, anon;
grant execute on function public.acuerdo_editar_texto(bigint, text, text) to authenticated;

-- Enviar a firmar: también el área manager que lleva el salón (Jaime 23/12)
create or replace function public.acuerdo_enviar_firma(p_id bigint, p_firmantes jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; f jsonb; i int := 0; v_aj acuerdo_ajustes;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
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

-- Plantilla de bonificación v2: mismas partes y contrato que el plan de pago (sociedad del grupo con domicilio, salón con su dirección),
-- el motivo del documento aparte de la justificación interna, y fuero. La v1 queda inactiva.
update public.acuerdo_plantillas set activa = false where company_id = 'provalliance' and tipo = 'bonificacion' and version = 1
  and not exists (select 1 from public.acuerdo_plantillas where company_id = 'provalliance' and tipo = 'bonificacion' and version = 2);
insert into public.acuerdo_plantillas (company_id, tipo, version, titulo, cuerpo, activa)
select 'provalliance', 'bonificacion', 2, 'Acuerdo de bonificación temporal de royalty', $t$# ACUERDO DE BONIFICACIÓN TEMPORAL DE ROYALTY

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

SEGUNDA. Condiciones. La bonificación se mantiene mientras el Franquiciado esté al corriente de sus pagos y cumpla las siguientes condiciones: {{condiciones}}. Si las incumple, la bonificación quedará sin efecto desde ese momento.

TERCERA. Carácter excepcional. Esta bonificación es excepcional y temporal. No modifica el royalty pactado en el Contrato, que se aplicará en su integridad al terminar el periodo, ni crea derecho a bonificaciones futuras.

CUARTA. Confidencialidad. Las PARTES mantendrán este acuerdo en reserva.

QUINTA. Ley y jurisdicción. Este acuerdo se rige por la ley española. Para cualquier controversia, las PARTES se someten a los Juzgados y Tribunales de {{jurisdiccion}}.

Y en prueba de conformidad, ambas PARTES firman este acuerdo electrónicamente.
$t$, true
where not exists (select 1 from public.acuerdo_plantillas where company_id = 'provalliance' and tipo = 'bonificacion' and version = 2);
