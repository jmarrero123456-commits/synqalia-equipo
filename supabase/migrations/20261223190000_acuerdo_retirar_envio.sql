-- Jaime 23/12/2026: al deshacer un envío a firma, el acuerdo no debe quedar anulado sino otra vez listo para enviar.
-- acuerdo_retirar_envio: en_firma → aprobado, cancela los enlaces y quita los firmantes (el registro de eventos se conserva).
-- Además se devuelve a «aprobado» el BR-2026-0001, que se anuló tras enviarlo de prueba al correo de Jaime.

create or replace function public.acuerdo_retirar_envio(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  if v_a.estado <> 'en_firma' or exists (select 1 from acuerdo_firmantes where acuerdo_id = p_id and estado = 'firmado') then raise exception 'no_retirable'; end if;
  delete from acuerdo_firmantes where acuerdo_id = p_id;
  update acuerdos set estado = 'aprobado', updated_at = now() where id = p_id;
  perform public.acuerdo_evento(p_id, 'envio_retirado', me, null, null, null, '{}'::jsonb);
end $$;
revoke all on function public.acuerdo_retirar_envio(bigint) from public, anon;
grant execute on function public.acuerdo_retirar_envio(bigint) to authenticated;

do $m$ declare v_id bigint; begin
  select id into v_id from acuerdos where company_id = 'provalliance' and numero = 'BR-2026-0001' and estado = 'anulado' and prueba_de is null
     and not exists (select 1 from acuerdo_firmantes f where f.acuerdo_id = acuerdos.id and f.estado = 'firmado');
  if v_id is null then return; end if;
  delete from acuerdo_firmantes where acuerdo_id = v_id;
  update acuerdos set estado = 'aprobado', updated_at = now() where id = v_id;
  perform public.acuerdo_evento(v_id, 'reabierto', 'synqalia', null, null, null,
    jsonb_build_object('nota', 'Se anuló tras un envío de prueba al correo de Jaime; vuelve a estar listo para enviar (Jaime 23/12)'));
end $m$;
