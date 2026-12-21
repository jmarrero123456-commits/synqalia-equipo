-- Desglose de ventas del P&L por línea (hojas «Revenue services» y «Revenue Estetica» del archivo de Actuals):
-- servicios de peluquería y estética, en € sin IVA. Producto ya estaba en la columna producto. SQL estándar.
-- Aplicada el 21/12/2026. Cargado el budget de diciembre de 2026 (80 salones) desde «2026 ACTUALS 1126.xlsx».
alter table local_pyg_mes add column if not exists servicios numeric;
alter table local_pyg_mes add column if not exists estetica numeric;
comment on column local_pyg_mes.servicios is 'Ventas de servicios de peluquería (€ sin IVA), hoja Revenue services de Actuals';
comment on column local_pyg_mes.estetica is 'Ventas de estética (€ sin IVA), hoja Revenue Estetica de Actuals';
