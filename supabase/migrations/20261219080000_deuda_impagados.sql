-- Impagados por salón y corte (hoja «Impagados 2026» del reporte de deuda), para el mayor de la ficha.
alter table public.deuda_salon add column if not exists impagados jsonb not null default '[]'::jsonb;
