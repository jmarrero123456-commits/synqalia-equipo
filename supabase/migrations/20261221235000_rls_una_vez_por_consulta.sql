-- Reglas RLS: quién es el usuario, su empresa y si es administrador se calculan una vez por consulta, no una vez por fila.
-- Mismas reglas y mismos permisos; solo cambia cuántas veces se evalúan (stock_actual: de 2.300 ms a 10 ms).
alter policy avisos_read on public.avisos
  using (lower(email) = (select me_email()) and company_id = (select app_empresa_actual()));
alter policy avisos_upd on public.avisos
  using (lower(email) = (select me_email()))
  with check (lower(email) = (select me_email()));
alter policy compras_mes_admin on public.compras_mes
  using (company_id = (select app_empresa_actual()) and (select is_admin()))
  with check (company_id = (select app_empresa_actual()) and (select is_admin()));
alter policy fresha_lineas_admin on public.fresha_lineas
  using (company_id = (select app_empresa_actual()) and (select is_admin()));
alter policy local_comisiones_admin on public.local_comisiones_mes
  using (company_id = (select app_empresa_actual()) and (select is_admin()))
  with check (company_id = (select app_empresa_actual()) and (select is_admin()));
alter policy local_comisiones_ver on public.local_comisiones_mes
  using (company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select pyg_locales())));
alter policy local_pyg_mes_admin on public.local_pyg_mes
  using (company_id = (select app_empresa_actual()) and (select is_admin()))
  with check (company_id = (select app_empresa_actual()) and (select is_admin()));
alter policy local_pyg_mes_ver on public.local_pyg_mes
  using (company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select pyg_locales())));
alter policy locales_alta on public.locales
  with check (company_id = (select app_empresa_actual()) and ((select is_admin()) or can_space('works'::text) or can_space('expansion'::text)));
alter policy locales_borrar on public.locales
  using (company_id = (select app_empresa_actual()) and (select is_admin()));
alter policy locales_editar on public.locales
  using (company_id = (select app_empresa_actual()) and local_puede(id, 'datos'::text))
  with check (company_id = (select app_empresa_actual()));
alter policy maxneo_productos_ver on public.maxneo_productos
  using (company_id = (select app_empresa_actual()));
alter policy obra_reg_apuntar on public.obra_registro
  with check (company_id = (select app_empresa_actual()) and (select xima_puede()) and actor = app_usuario_actual() and xima_ve_id(company_id, xima_id));
alter policy obra_reg_leer on public.obra_registro
  using (company_id = (select app_empresa_actual()) and (select xima_puede()) and xima_ve_id(company_id, xima_id));
alter policy pd_own on public.personal_docs
  using (owner = (select app_uid()))
  with check (owner = (select app_uid()));
alter policy stock_actual_ver on public.stock_actual
  using (company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select pyg_locales())));
alter policy stock_movs_ver on public.stock_movs
  using (company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select pyg_locales())));

-- Los locales que ve una persona se calculan en bloque (locales_visibles) en lugar de local a local (local_ve)
alter policy local_codigos_ver on public.local_codigos
  using (company_id = (select app_empresa_actual()) and local_id in (select locales_visibles()));
alter policy local_etapas_ver on public.local_etapas
  using (company_id = (select app_empresa_actual()) and local_id in (select locales_visibles()));
alter policy local_codigos_editar on public.local_codigos
  using (company_id = (select app_empresa_actual()) and local_id in (select locales_visibles()) and local_puede(local_id, 'codigos'::text))
  with check (company_id = (select app_empresa_actual()) and local_puede(local_id, 'codigos'::text));
alter policy local_etapas_editar on public.local_etapas
  using (company_id = (select app_empresa_actual()) and local_id in (select locales_visibles()) and local_puede(local_id, 'etapas'::text))
  with check (company_id = (select app_empresa_actual()) and local_puede(local_id, 'etapas'::text));
