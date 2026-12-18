-- Xima · proyecto cerrado = solo lectura (Jaime, 18/12/2026): mientras está abierto lo trabajan quien lo creó, con quien se
-- comparte y, si es «Sólo obra», el equipo de obras; al cerrarse (data.cierre) todos lo siguen viendo, pero solo lo
-- edita quien lo creó (y los administradores). Vale para el proyecto, sus subcontratas y sus facturas. SQL estándar.

create or replace function public.xima_edita(p_company text, p_data jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select public.xima_ve(p_company, p_data) and (
           p_data->'cierre' is null or jsonb_typeof(p_data->'cierre') = 'null'
        or public.app_es_admin_empresa()
        or lower(coalesce(p_data->>'creado_por', '')) = public.app_usuario_actual())
$$;

create or replace function public.xima_edita_id(p_company text, p_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from xima_docs d where d.company_id = p_company and d.col = 'projects' and d.id = p_id
                    and public.xima_edita(d.company_id, d.data))
$$;

-- proyectos: se ven con xima_leer; crear y editar con xima_edita (se mira el proyecto tal y como estaba)
drop policy if exists xima_proyectos on public.xima_docs;
drop policy if exists xima_proyectos_crear on public.xima_docs;
create policy xima_proyectos_crear on public.xima_docs for insert
  with check (company_id = public.app_empresa_actual() and col = 'projects' and public.xima_ve(company_id, data));
drop policy if exists xima_proyectos_editar on public.xima_docs;
create policy xima_proyectos_editar on public.xima_docs for update
  using (company_id = public.app_empresa_actual() and col = 'projects' and public.xima_edita(company_id, data))
  with check (company_id = public.app_empresa_actual() and col = 'projects' and public.xima_ve(company_id, data));
drop policy if exists xima_proyectos_borrar on public.xima_docs;
create policy xima_proyectos_borrar on public.xima_docs for delete
  using (company_id = public.app_empresa_actual() and col = 'projects' and public.xima_edita(company_id, data));

-- subcontratas y facturas de obra: se ven si se ve el proyecto; se cambian si se puede editar
drop policy if exists obra_sub_todo on public.obra_subcontratas;
drop policy if exists obra_sub_ver on public.obra_subcontratas;
create policy obra_sub_ver on public.obra_subcontratas for select
  using (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_ve_id(company_id, xima_id));
drop policy if exists obra_sub_crear on public.obra_subcontratas;
create policy obra_sub_crear on public.obra_subcontratas for insert
  with check (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_edita_id(company_id, xima_id));
drop policy if exists obra_sub_editar on public.obra_subcontratas;
create policy obra_sub_editar on public.obra_subcontratas for update
  using (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_edita_id(company_id, xima_id))
  with check (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_edita_id(company_id, xima_id));
drop policy if exists obra_sub_borrar on public.obra_subcontratas;
create policy obra_sub_borrar on public.obra_subcontratas for delete
  using (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_edita_id(company_id, xima_id));

drop policy if exists obra_fac_todo on public.obra_facturas;
drop policy if exists obra_fac_ver on public.obra_facturas;
create policy obra_fac_ver on public.obra_facturas for select
  using (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_ve_id(company_id, xima_id));
drop policy if exists obra_fac_crear on public.obra_facturas;
create policy obra_fac_crear on public.obra_facturas for insert
  with check (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_edita_id(company_id, xima_id));
drop policy if exists obra_fac_editar on public.obra_facturas;
create policy obra_fac_editar on public.obra_facturas for update
  using (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_edita_id(company_id, xima_id))
  with check (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_edita_id(company_id, xima_id));
drop policy if exists obra_fac_borrar on public.obra_facturas;
create policy obra_fac_borrar on public.obra_facturas for delete
  using (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_edita_id(company_id, xima_id));
