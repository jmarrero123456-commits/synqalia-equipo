-- Equipo de salones · clúster de precio del salón (Maxneo clusterName), para comparar la mezcla de familias
-- de un salón con la media de su marca y de su clúster (18/12/2026, pedido por Jaime).
alter table public.equipo_salon_mes add column if not exists cluster text;

create or replace function public.equipo_cargar_neto(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar los datos de Maxneo'; end if;
  update equipo_salon_mes t set facturacion_neta = (f->>'facturacion_neta')::numeric, facturacion_neta_py = (f->>'facturacion_neta_py')::numeric,
         cluster = coalesce(nullif(f->>'cluster', ''), t.cluster)
    from jsonb_array_elements(coalesce(p->'salones', '[]'::jsonb)) f
   where t.company_id = v_co and t.mx_shop = f->>'mx_shop' and t.mes = (f->>'mes')::date;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.equipo_cargar_neto(jsonb) from public;
grant execute on function public.equipo_cargar_neto(jsonb) to authenticated;
