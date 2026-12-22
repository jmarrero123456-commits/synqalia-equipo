-- Compras de un proveedor repartidas por marca (L'Oréal vende varias: L'Oréal Professionnel, Kérastase, Redken…).
-- El total sigue en importe; marcas guarda el reparto y su suma es importe. Mismas reglas RLS que el resto de la fila.
alter table compras_mes add column if not exists marcas jsonb;
comment on column compras_mes.marcas is 'Reparto de importe por marca del proveedor. L''Oréal: lp (L''Oréal Professionnel), k (Kérastase), rk (Redken), su (Shu Uemura), cw (Color Wow). La suma es importe. Null = el fichero no traía marcas.';
