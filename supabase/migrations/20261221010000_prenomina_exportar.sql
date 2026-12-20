-- Prenómina para RRHH: deja constancia de cada descarga (registro de auditoría). Solo admin.
-- La prenómina se calcula en la app (comisiones.js) con trabajador_comision_mes, trabajador_incentivos y
-- trabajador_incidencias; aquí solo se registra quién la exportó, de qué mes y cuántas filas.
create or replace function public.prenomina_exportar(p_mes date, p_filas int, p_total numeric) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual();
begin
  if not is_admin() then raise exception 'Solo un administrador exporta la prenómina'; end if;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'prenomina_exportar', jsonb_build_object('por', me_email(), 'mes_nomina', p_mes, 'filas', p_filas, 'total', p_total));
end $$;
revoke all on function public.prenomina_exportar(date, int, numeric) from public;
grant execute on function public.prenomina_exportar(date, int, numeric) to authenticated;
