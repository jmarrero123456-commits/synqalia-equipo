-- Ajustes aplicados durante la carga inicial de la red (18/12/2026).
-- Un mismo nombre puede existir como propio y como franquicia, y algunos
-- locales de Expansión aún no tienen marca.
alter table public.locales drop constraint if exists salones_company_id_nombre_key;
create index if not exists locales_nombre_idx on public.locales(company_id, nombre);
alter table public.locales alter column marca drop not null;
-- Nota: la carga de datos (locales, etapas y códigos) NO se versiona aquí
-- porque contiene datos de negocio; se cargó directamente en la base.
