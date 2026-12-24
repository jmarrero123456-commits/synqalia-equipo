-- Jaime 23/12/2026: poder cambiar el motivo que sale en el acuerdo de las bonificaciones ya pedidas.
-- Mientras no se haya enviado a firmar. No cambia cifras, así que no vuelve a aprobación; si lo cambia
-- otra persona después de aprobarlo, quien aprobó se entera. Si estaba aprobado, el PDF se vuelve a generar.

create or replace function public.acuerdo_editar_motivo(p_id bigint, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; v_m text := nullif(trim(coalesce(p_motivo, '')), '');
        v_ant text; v_txt text;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  if v_a.tipo not in ('bonificacion', 'conjunto') or v_a.estado not in ('borrador', 'pendiente', 'devuelto', 'aprobado')
     or exists (select 1 from acuerdo_firmantes where acuerdo_id = p_id) then raise exception 'no_editable'; end if;
  if v_m is null then raise exception 'falta_motivo'; end if;
  if length(v_m) > 600 then raise exception 'texto_largo'; end if;
  v_m := regexp_replace(v_m, '[.\s]+$', '');
  -- Texto ajustado a mano: se cambia el motivo anterior (o el genérico) dentro del texto
  v_ant := coalesce(nullif(regexp_replace(trim(coalesce(v_a.datos->>'motivo_doc', '')), '[.\s]+$', ''), ''), 'apoyar la actividad del Salón durante este periodo');
  v_txt := v_a.datos->>'texto';
  if v_txt is not null then v_txt := replace(v_txt, v_ant, v_m); end if;
  update acuerdos set
    datos = (datos || jsonb_build_object('motivo_doc', v_m)) || case when v_txt is null then '{}'::jsonb else jsonb_build_object('texto', v_txt) end,
    pdf_ref = case when estado = 'aprobado' then null else pdf_ref end,
    pdf_sha256 = case when estado = 'aprobado' then null else pdf_sha256 end,
    updated_at = now()
  where id = p_id;
  perform public.acuerdo_evento(p_id, 'motivo_editado', me, null, null, null, jsonb_build_object('antes', v_ant, 'motivo', v_m));
  if v_a.estado = 'aprobado' and not coalesce((v_a.datos->>'sin_firma')::boolean, false) then
    perform public.trabajo_encolar(v_a.company_id, 'acuerdos.generar', jsonb_build_object('acuerdo_id', p_id));
  end if;
  if v_a.estado = 'aprobado' and lower(coalesce(v_a.aprobador, '')) <> me then
    perform public.aviso_crear(v_a.aprobador, 'decision', 'Han cambiado el motivo de un acuerdo que aprobaste',
      coalesce(v_a.numero, '') || ' · ' || coalesce(v_a.franquiciado->>'sociedad', '') || ' · «' || v_m || '»',
      './acuerdos.html?id=' || p_id, me, null, null, v_a.company_id);
  end if;
end $$;
revoke all on function public.acuerdo_editar_motivo(bigint, text) from public, anon;
grant execute on function public.acuerdo_editar_motivo(bigint, text) to authenticated;
