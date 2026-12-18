-- Equipo de salones · base imponible (sin IVA) del salón, para cuadrar con el P&L (18/12/2026).
-- En Maxneo «Facturación total» lleva impuestos; el P&L va sin IVA. Maxneo es la fuente de verdad de la facturación.
alter table public.equipo_salon_mes add column if not exists facturacion_neta numeric(14,2);
alter table public.equipo_salon_mes add column if not exists facturacion_neta_py numeric(14,2);

create or replace function public.equipo_cargar_neto(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar los datos de Maxneo'; end if;
  update equipo_salon_mes t set facturacion_neta = (f->>'facturacion_neta')::numeric, facturacion_neta_py = (f->>'facturacion_neta_py')::numeric
    from jsonb_array_elements(coalesce(p->'salones', '[]'::jsonb)) f
   where t.company_id = v_co and t.mx_shop = f->>'mx_shop' and t.mes = (f->>'mes')::date;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.equipo_cargar_neto(jsonb) from public;
grant execute on function public.equipo_cargar_neto(jsonb) to authenticated;
