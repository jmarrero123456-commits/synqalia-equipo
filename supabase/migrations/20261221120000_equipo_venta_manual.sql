-- synqalia · venta de salones sin conexión para el «Resumen» del Dashboard de salones (21/12/2026)
-- Pedido de Jaime: el resumen semanal (como el Weekly que va al controller y al fondo) lleva salones sin programa conectado
-- (hoy OMC! Open Mall). El administrador teclea su venta del periodo, sin IVA, y su tipo (LFL/OP/CL).
-- SQL estándar. company_id + RLS (admin o área manager del local, como equipo_venta_dia).

create table if not exists equipo_venta_manual (
  id bigserial primary key,
  company_id text not null default app_empresa_actual(),
  local_id bigint not null,
  desde date not null,
  hasta date not null,
  tipo text not null default 'OP' check (tipo in ('LFL', 'OP', 'CL')),
  total numeric not null default 0,        -- sin IVA, periodo desde–hasta
  total_py numeric,                        -- sin IVA, mismos días de la semana del año anterior
  nota text,
  updated_by text,
  updated_at timestamptz not null default now(),
  unique (company_id, local_id, desde, hasta)
);

alter table equipo_venta_manual enable row level security;
drop policy if exists equipo_venta_manual_ver on equipo_venta_manual;
create policy equipo_venta_manual_ver on equipo_venta_manual for select using (
  company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select pyg_locales())));
drop policy if exists equipo_venta_manual_admin on equipo_venta_manual;
create policy equipo_venta_manual_admin on equipo_venta_manual for all using (
  company_id = (select app_empresa_actual()) and (select is_admin()))
  with check (company_id = (select app_empresa_actual()) and (select is_admin()));
grant select, insert, update, delete on equipo_venta_manual to authenticated;
grant usage on sequence equipo_venta_manual_id_seq to authenticated;
