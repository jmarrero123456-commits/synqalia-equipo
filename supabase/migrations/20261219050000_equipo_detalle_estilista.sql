-- Equipo de salones · detalle por estilista desde Maxneo (18/12/2026, pedido por Jaime).
-- Por profesional y mes: servicio/producto del año anterior, horas ocupadas, tickets con producto, tickets por sexo
-- y, en extra, la evolución diaria (servicios, producto, año anterior, horas de turno y reservadas).
-- equipo_desglose_mes con prof_id guarda familias, servicios y productos más vendidos de cada profesional
-- (tipos familia_servicio, servicio, producto; extra: familia, % de tickets, marca, margen).
alter table public.equipo_prof_mes add column if not exists servicios_py numeric(14,2);
alter table public.equipo_prof_mes add column if not exists productos_py numeric(14,2);
alter table public.equipo_prof_mes add column if not exists ocupacion_py numeric(6,2);
alter table public.equipo_prof_mes add column if not exists horas_ocupadas numeric(10,2);
alter table public.equipo_prof_mes add column if not exists horas_py numeric(10,2);
alter table public.equipo_prof_mes add column if not exists horas_ocupadas_py numeric(10,2);
alter table public.equipo_prof_mes add column if not exists tickets_py integer;
alter table public.equipo_prof_mes add column if not exists tickets_producto integer;
alter table public.equipo_prof_mes add column if not exists tickets_producto_py integer;
alter table public.equipo_prof_mes add column if not exists unidades_producto numeric(10,2);
alter table public.equipo_prof_mes add column if not exists tickets_mujer integer;
alter table public.equipo_prof_mes add column if not exists tickets_hombre integer;
alter table public.equipo_prof_mes add column if not exists extra jsonb;
alter table public.equipo_desglose_mes add column if not exists extra jsonb;
create index if not exists equipo_desglose_prof_idx on public.equipo_desglose_mes(company_id, prof_id, mes) where prof_id <> '';

create or replace function public.equipo_cargar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_id bigint := nullif(p->>'carga', '')::bigint; v_sin int; n_s int; n_p int; n_d int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar los datos de Maxneo'; end if;
  if v_id is null then
    insert into equipo_cargas(company_id, fuente, archivo, desde, hasta)
    values (v_co, coalesce(p->>'fuente', 'maxneo_panel'), p->>'archivo', nullif(p->>'desde', '')::date, nullif(p->>'hasta', '')::date)
    returning id into v_id;
  elsif not exists (select 1 from equipo_cargas where id = v_id and company_id = v_co) then
    raise exception 'Carga desconocida';
  end if;

  insert into equipo_salon_mes(company_id, mx_shop, salon, marca, mes, facturacion, facturacion_py, tickets, tickets_py, carga_id, updated_at)
  select v_co, f->>'mx_shop', f->>'salon', f->>'marca', (f->>'mes')::date, (f->>'facturacion')::numeric, (f->>'facturacion_py')::numeric,
         (f->>'tickets')::int, (f->>'tickets_py')::int, v_id, now()
    from jsonb_array_elements(coalesce(p->'salones', '[]'::jsonb)) f
  on conflict (company_id, mx_shop, mes) do update set salon = excluded.salon, marca = excluded.marca,
      facturacion = excluded.facturacion, facturacion_py = excluded.facturacion_py, tickets = excluded.tickets,
      tickets_py = excluded.tickets_py, carga_id = excluded.carga_id, updated_at = now();
  get diagnostics n_s = row_count;

  -- Los profesionales de un salón y mes se sustituyen enteros (si alguien deja de salir, desaparece).
  delete from equipo_prof_mes t using (select distinct f->>'mx_shop' s, (f->>'mes')::date m from jsonb_array_elements(coalesce(p->'profesionales', '[]'::jsonb)) f) x
   where t.company_id = v_co and t.mx_shop = x.s and t.mes = x.m and t.carga_id is distinct from v_id;
  insert into equipo_prof_mes(company_id, mx_shop, mes, prof_id, nombre, categoria, servicios, productos, total_py, ocupacion, horas, tickets,
         servicios_py, productos_py, ocupacion_py, horas_ocupadas, horas_py, horas_ocupadas_py, tickets_py, tickets_producto, tickets_producto_py,
         unidades_producto, tickets_mujer, tickets_hombre, extra, carga_id)
  select v_co, f->>'mx_shop', (f->>'mes')::date, f->>'prof_id', f->>'nombre', f->>'categoria', (f->>'servicios')::numeric, (f->>'productos')::numeric,
         (f->>'total_py')::numeric, (f->>'ocupacion')::numeric, (f->>'horas')::numeric, (f->>'tickets')::int,
         (f->>'servicios_py')::numeric, (f->>'productos_py')::numeric, (f->>'ocupacion_py')::numeric, (f->>'horas_ocupadas')::numeric,
         (f->>'horas_py')::numeric, (f->>'horas_ocupadas_py')::numeric, (f->>'tickets_py')::int, (f->>'tickets_producto')::int,
         (f->>'tickets_producto_py')::int, (f->>'unidades_producto')::numeric, (f->>'tickets_mujer')::int, (f->>'tickets_hombre')::int,
         f->'extra', v_id
    from jsonb_array_elements(coalesce(p->'profesionales', '[]'::jsonb)) f
  on conflict (company_id, mx_shop, mes, prof_id) do update set nombre = excluded.nombre, categoria = excluded.categoria,
      servicios = excluded.servicios, productos = excluded.productos, total_py = excluded.total_py, ocupacion = excluded.ocupacion,
      horas = excluded.horas, tickets = excluded.tickets, servicios_py = excluded.servicios_py, productos_py = excluded.productos_py,
      ocupacion_py = excluded.ocupacion_py, horas_ocupadas = excluded.horas_ocupadas, horas_py = excluded.horas_py,
      horas_ocupadas_py = excluded.horas_ocupadas_py, tickets_py = excluded.tickets_py, tickets_producto = excluded.tickets_producto,
      tickets_producto_py = excluded.tickets_producto_py, unidades_producto = excluded.unidades_producto,
      tickets_mujer = excluded.tickets_mujer, tickets_hombre = excluded.tickets_hombre,
      extra = coalesce(excluded.extra, equipo_prof_mes.extra), carga_id = excluded.carga_id;
  get diagnostics n_p = row_count;

  insert into equipo_desglose_mes(company_id, mx_shop, mes, tipo, prof_id, etiqueta, importe, importe_py, unidades, extra, carga_id)
  select v_co, f->>'mx_shop', (f->>'mes')::date, f->>'tipo', coalesce(f->>'prof_id', ''), f->>'etiqueta', (f->>'importe')::numeric,
         (f->>'importe_py')::numeric, (f->>'unidades')::numeric, f->'extra', v_id
    from jsonb_array_elements(coalesce(p->'desgloses', '[]'::jsonb)) f
  on conflict (company_id, mx_shop, mes, tipo, prof_id, etiqueta) do update set importe = excluded.importe,
      importe_py = excluded.importe_py, unidades = excluded.unidades, extra = excluded.extra, carga_id = excluded.carga_id;
  get diagnostics n_d = row_count;

  v_sin := equipo_casar();
  update equipo_cargas set sin_local = v_sin,
         n_salones = (select count(distinct mx_shop) from equipo_salon_mes where company_id = v_co and carga_id = v_id)
   where id = v_id;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.equipo.carga', jsonb_build_object('carga', v_id, 'archivo', p->>'archivo', 'salones', n_s, 'profesionales', n_p, 'desgloses', n_d, 'sin_local', v_sin, 'por', me_email()));
  return jsonb_build_object('carga', v_id, 'salones', n_s, 'profesionales', n_p, 'desgloses', n_d, 'sin_local', v_sin);
end $$;
revoke all on function public.equipo_cargar(jsonb) from public;
grant execute on function public.equipo_cargar(jsonb) to authenticated;
