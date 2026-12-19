-- Catálogo de productos de Maxneo (19/12/2026): marca, familia y subfamilia de cada producto, para ver el stock de un salón
-- por familia → subfamilia → referencia. Fuente: tabla «Productos - Listado detalle» del informe 188 (correo diario de Maxneo),
-- que la función maxneo-correo carga con catalogo_cargar_servicio(). El stock (stock_actual) trae el nombre del producto, no su
-- código, así que se casa por nombre. PostgreSQL estándar.

create table if not exists public.maxneo_productos (
  id bigserial primary key,
  company_id text not null,
  producto text not null,                          -- nombre del producto en Maxneo (igual que stock_actual.producto)
  marca text,
  tipo text,
  eje text,
  familia text,
  subfamilia text,
  solucion text,
  tendencia text,
  tipo_cabello text,
  ean text,
  id_pos text,
  coste numeric(12,4),
  updated_at timestamptz not null default now(),
  unique (company_id, producto)
);
create index if not exists maxneo_productos_up on public.maxneo_productos(company_id, upper(producto));

alter table public.maxneo_productos enable row level security;
revoke all on public.maxneo_productos from anon, authenticated;
grant select on public.maxneo_productos to authenticated;
drop policy if exists maxneo_productos_ver on public.maxneo_productos;
create policy maxneo_productos_ver on public.maxneo_productos for select to authenticated
  using (company_id = app_empresa_actual());

-- Carga (en trozos) desde el lector del correo: p = { filas: [{producto, marca, tipo, eje, familia, subfamilia, solucion, tendencia, tipo_cabello, ean, id_pos, coste}] }
create or replace function public.catalogo_cargar_servicio(p_company text, p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into maxneo_productos(company_id, producto, marca, tipo, eje, familia, subfamilia, solucion, tendencia, tipo_cabello, ean, id_pos, coste, updated_at)
  select distinct on (trim(f->>'producto')) p_company, trim(f->>'producto'), nullif(trim(f->>'marca'), ''), nullif(trim(f->>'tipo'), ''),
         nullif(trim(f->>'eje'), ''), nullif(trim(f->>'familia'), ''), nullif(trim(f->>'subfamilia'), ''), nullif(trim(f->>'solucion'), ''),
         nullif(trim(f->>'tendencia'), ''), nullif(trim(f->>'tipo_cabello'), ''), nullif(trim(f->>'ean'), ''),
         nullif(trim(f->>'id_pos'), ''), (f->>'coste')::numeric, now()
    from jsonb_array_elements(coalesce(p->'filas', '[]'::jsonb)) f
   where coalesce(trim(f->>'producto'), '') <> ''
   order by trim(f->>'producto')
  on conflict (company_id, producto) do update set marca = excluded.marca, tipo = excluded.tipo, eje = excluded.eje,
      familia = excluded.familia, subfamilia = excluded.subfamilia, solucion = excluded.solucion,
      tendencia = excluded.tendencia, tipo_cabello = excluded.tipo_cabello, ean = excluded.ean, id_pos = excluded.id_pos,
      coste = excluded.coste, updated_at = now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.catalogo_cargar_servicio(text, jsonb) from public, anon, authenticated;
grant execute on function public.catalogo_cargar_servicio(text, jsonb) to service_role;

-- Stock con su familia (respeta los permisos de stock_actual: security_invoker).
create or replace view public.stock_actual_cat with (security_invoker = true) as
select s.company_id, s.local_id, s.almacen, s.producto, s.cantidad, s.valor, s.pmp, s.maximo, s.ult_venta,
       coalesce(p.marca, 'Sin marca') as marca, coalesce(p.familia, 'Sin familia') as familia,
       coalesce(p.subfamilia, 'Sin subfamilia') as subfamilia, p.tipo, p.ean
  from public.stock_actual s
  left join public.maxneo_productos p on p.company_id = s.company_id and upper(p.producto) = upper(s.producto);
grant select on public.stock_actual_cat to authenticated;
