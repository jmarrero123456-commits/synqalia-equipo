-- Equipo (index.html) lee members.company_id desde la pestaña Comunicaciones (PR #267).
-- La lectura de members está limitada por columnas desde 20261116181351; faltaba company_id,
-- así que la carga de Equipo fallaba con "permission denied for table members".
grant select (company_id) on public.members to authenticated;
