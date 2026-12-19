-- Políticas de equipo_* con las funciones en subconsulta: se evalúan una vez por consulta, no fila a fila
-- (con 243.000 desgloses cada página pasaba de 8 s y el Dashboard de salones no cargaba).
alter policy equipo_desglose_ver on public.equipo_desglose_mes using (company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select pyg_locales())));
alter policy equipo_desglose_admin on public.equipo_desglose_mes using (company_id = (select app_empresa_actual()) and (select is_admin()));
alter policy equipo_prof_mes_ver on public.equipo_prof_mes using (company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select pyg_locales())));
alter policy equipo_prof_mes_admin on public.equipo_prof_mes using (company_id = (select app_empresa_actual()) and (select is_admin()));
alter policy equipo_salon_mes_ver on public.equipo_salon_mes using (company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select pyg_locales())));
alter policy equipo_salon_mes_admin on public.equipo_salon_mes using (company_id = (select app_empresa_actual()) and (select is_admin()));
create index if not exists equipo_desglose_salon_idx on public.equipo_desglose_mes(company_id, prof_id, tipo, mes);
