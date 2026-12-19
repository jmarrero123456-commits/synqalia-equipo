-- Productos del año anterior (2025) por salón y mes, leídos del ranking de productos de Maxneo.
-- Maxneo solo da el año anterior de los productos vendidos también este año; esta tabla guarda todo 2025
-- y sirve para el margen del año anterior (extra.margen_py en equipo_desglose_mes).
create table if not exists public.equipo_producto_py (
  id bigint generated always as identity primary key,
  company_id text not null,
  mx_shop text not null,
  mes date not null,
  etiqueta text not null,
  marca text,
  familia text,
  unidades numeric,
  importe numeric,
  margen numeric,
  etiqueta_n text generated always as (lower(regexp_replace(etiqueta, '\s+', ' ', 'g'))) stored,
  created_at timestamptz not null default now()
);
create index if not exists equipo_producto_py_k on public.equipo_producto_py (company_id, mx_shop, mes);
alter table public.equipo_producto_py enable row level security;
drop policy if exists equipo_producto_py_ver on public.equipo_producto_py;
create policy equipo_producto_py_ver on public.equipo_producto_py for select to authenticated
  using (company_id = (select app_empresa_actual()) and ((select is_admin()) or mx_shop in (
    select m.mx_shop from equipo_salon_mes m where m.company_id = (select app_empresa_actual()) and m.local_id in (select pyg_locales()))));

-- Margen del año anterior en cada fila de producto de este año (mismo salón, mes y producto).
create or replace function public.equipo_margen_py_casar() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update equipo_desglose_mes d
     set extra = d.extra || jsonb_build_object('margen_py', y.margen, 'venta_py', y.importe)
    from equipo_producto_py y
   where d.tipo = 'producto' and d.prof_id = '' and d.company_id = y.company_id and d.mx_shop = y.mx_shop
     and y.mes = (d.mes - interval '1 year')::date
     and y.etiqueta_n = lower(regexp_replace(d.etiqueta, '\s+', ' ', 'g'))
     and y.margen is not null and y.importe > 0;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.equipo_margen_py_casar() from public, authenticated, anon;

-- Carga desde la app (Red › Carga de Maxneo, solo admin): p = { nuevo: bool, filas: [[shop, 'AAAA-MM-01', etiqueta, marca, familia, uds, importe, margen], ...] }.
create or replace function public.equipo_cargar_py(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int;
begin
  if not is_admin() then raise exception 'Solo el administrador'; end if;
  if coalesce((p->>'nuevo')::boolean, false) then
    delete from equipo_producto_py y where y.company_id = v_co
       and y.mes in (select distinct (x->>1)::date from jsonb_array_elements(p->'filas') x);
  end if;
  insert into equipo_producto_py (company_id, mx_shop, mes, etiqueta, marca, familia, unidades, importe, margen)
  select v_co, x->>0, (x->>1)::date, x->>2, x->>3, x->>4, (x->>5)::numeric, (x->>6)::numeric, (x->>7)::numeric
    from jsonb_array_elements(p->'filas') x where coalesce(x->>2, '') <> '';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.equipo_cargar_py(jsonb) from public, anon;
grant execute on function public.equipo_cargar_py(jsonb) to authenticated;

-- Tras la carga, la app llama a equipo_margen_py(): casa el margen del año anterior (solo admin).
create or replace function public.equipo_margen_py() returns int
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Solo el administrador'; end if;
  return equipo_margen_py_casar();
end $$;
revoke all on function public.equipo_margen_py() from public, anon;
grant execute on function public.equipo_margen_py() to authenticated;
