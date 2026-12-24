-- Jaime 23/12/2026: un acuerdo aprobado antes de que Synqalia rellenara solo los datos del franquiciado
-- salía con el representante, el correo y el móvil vacíos en el PDF y en «Enviar a firmar».
-- acuerdo_refrescar_franquiciado vuelve a generar el documento (la función completa lo que esté vacío
-- con la ficha del franquiciado y lo guarda en el acuerdo). Solo antes de enviarlo a firmar.

create or replace function public.acuerdo_refrescar_franquiciado(p_id bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  if v_a.estado <> 'aprobado' or coalesce((v_a.datos->>'sin_firma')::boolean, false) then return false; end if;
  if exists (select 1 from acuerdo_firmantes where acuerdo_id = p_id) then return false; end if;
  update acuerdos set pdf_ref = null, pdf_sha256 = null, updated_at = now() where id = p_id;
  perform public.acuerdo_evento(p_id, 'datos_actualizados', me, null, null, null,
    jsonb_build_object('motivo', 'Datos del franquiciado traídos de su ficha'));
  perform public.trabajo_encolar(v_a.company_id, 'acuerdos.generar', jsonb_build_object('acuerdo_id', p_id));
  return true;
end $$;
revoke all on function public.acuerdo_refrescar_franquiciado(bigint) from public, anon;
grant execute on function public.acuerdo_refrescar_franquiciado(bigint) to authenticated;
