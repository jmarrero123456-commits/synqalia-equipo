-- synqalia · objetivos tecleados para el «Resumen» del Dashboard de salones (21/12/2026)
-- Pedido de Jaime: mientras financiero no pase el reforecast del Q4 por salón y día, el Resumen se compara con el
-- «F Q4» que trae el Weekly del controller (solo totales: LFL, OP, OMC, Mondame, Canarias, total y por línea).
-- Una fila por escenario, periodo y línea del Weekly. Importes SIN IVA, en euros.
-- SQL estándar. company_id + RLS: solo administración (son cifras de toda la red).

create table if not exists resumen_objetivo (
  id bigserial primary key,
  company_id text not null default app_empresa_actual(),
  escenario text not null default 'fq4',
  desde date not null,
  hasta date not null,
  linea text not null,                 -- pen_lfl, pen_lfl_s, …, can_tot, tot, rev_s, rev_t…
  importe numeric not null,
  fuente text,
  updated_by text,
  updated_at timestamptz not null default now(),
  unique (company_id, escenario, desde, hasta, linea)
);

alter table resumen_objetivo enable row level security;
drop policy if exists resumen_objetivo_admin on resumen_objetivo;
create policy resumen_objetivo_admin on resumen_objetivo for all using (
  company_id = (select app_empresa_actual()) and (select is_admin()))
  with check (company_id = (select app_empresa_actual()) and (select is_admin()));
grant select, insert, update, delete on resumen_objetivo to authenticated;
grant usage on sequence resumen_objetivo_id_seq to authenticated;
