-- Jaime 23/12/2026: al deshacer un envío a firma, el acuerdo no debe quedar anulado sino otra vez listo para enviar.
-- Los firmantes de un envío no se pueden borrar: el registro de evidencias (acuerdo_eventos, inmutable) los referencia.
-- Por eso la tabla pasa a llamarse acuerdo_firmantes_todos con retirado_at, y acuerdo_firmantes es una vista con
-- los firmantes vigentes. Borrar en la vista (lo que ya hace acuerdo_enviar_firma al reenviar) los marca como retirados.
-- Así el reenvío también funciona cuando el primer envío ya dejó evidencias.

alter table public.acuerdo_firmantes rename to acuerdo_firmantes_todos;
alter table public.acuerdo_firmantes_todos add column if not exists retirado_at timestamptz;
-- El orden solo es único entre los firmantes vigentes (los retirados se conservan)
alter table public.acuerdo_firmantes_todos drop constraint if exists acuerdo_firmantes_acuerdo_id_orden_key;
create unique index if not exists acuerdo_firmantes_vigentes_orden on public.acuerdo_firmantes_todos(acuerdo_id, orden) where retirado_at is null;

create view public.acuerdo_firmantes with (security_invoker = true) as
  select * from public.acuerdo_firmantes_todos where retirado_at is null;
create rule acuerdo_firmantes_retirar as on delete to public.acuerdo_firmantes do instead
  update public.acuerdo_firmantes_todos set retirado_at = now(), token_hash = null, otp_hash = null, sms_hash = null where id = old.id;
revoke all on public.acuerdo_firmantes from public, anon, authenticated;
grant select, insert, update, delete on public.acuerdo_firmantes to service_role;

create or replace function public.acuerdo_retirar_envio(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  if v_a.estado <> 'en_firma' or exists (select 1 from acuerdo_firmantes where acuerdo_id = p_id and estado = 'firmado') then raise exception 'no_retirable'; end if;
  delete from acuerdo_firmantes where acuerdo_id = p_id; -- quedan como retirados, no se borran
  update acuerdos set estado = 'aprobado', updated_at = now() where id = p_id;
  perform public.acuerdo_evento(p_id, 'envio_retirado', me, null, null, null, '{}'::jsonb);
end $$;
revoke all on function public.acuerdo_retirar_envio(bigint) from public, anon;
grant execute on function public.acuerdo_retirar_envio(bigint) to authenticated;

-- BR-2026-0001 se anuló tras enviarlo de prueba al correo de Jaime: vuelve a estar listo para enviar
do $m$ declare v_id bigint; begin
  select id into v_id from acuerdos where company_id = 'provalliance' and numero = 'BR-2026-0001' and estado = 'anulado' and prueba_de is null
     and not exists (select 1 from acuerdo_firmantes f where f.acuerdo_id = acuerdos.id and f.estado = 'firmado');
  if v_id is null then return; end if;
  delete from acuerdo_firmantes where acuerdo_id = v_id;
  update acuerdos set estado = 'aprobado', updated_at = now() where id = v_id;
  perform public.acuerdo_evento(v_id, 'reabierto', 'synqalia', null, null, null,
    jsonb_build_object('nota', 'Se anuló tras un envío de prueba al correo de Jaime; vuelve a estar listo para enviar (Jaime 23/12)'));
end $m$;

notify pgrst, 'reload schema';
