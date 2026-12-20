-- Sistema de comisión de cada trabajador y comprobación mes a mes «calculado frente a pagado» (20/12/2026).
-- Canarias (Dunasoft): tabla NLK. Ventas sin IGIC por estilista del informe «Comisión por empleado» de Dunasoft;
-- la comisión de un mes se paga en la nómina del mes siguiente. El cálculo lo hace comisiones.js (código propio,
-- portable); aquí solo se guardan las ventas, la variante aplicada y el resultado. Solo administrador (RLS).

alter table public.trabajadores
  add column if not exists sistema text,                         -- p. ej. 'nlk' (tabla exponencial Canarias)
  add column if not exists sistema_param jsonb not null default '{}'::jsonb,   -- {producto_pct: 0.10, fijo_responsable: 100, …}
  add column if not exists codigos_tpv jsonb not null default '[]'::jsonb;    -- [{tpv:'dunasoft', centro:'0015', codigo:'165', nombre:'GRIMANESA PELUQUERA'}]

create table if not exists public.trabajador_comision_mes (
  id bigserial primary key,
  company_id text not null,
  trabajador_id bigint not null references public.trabajadores(id) on delete cascade,
  mes date not null,                      -- mes de las ventas (se paga en la nómina del mes siguiente)
  servicios numeric(12,2),                -- ventas de servicios sin IGIC/IVA
  productos numeric(12,2),
  variante text,                          -- mes_completo | vac1 | vac2 | producto10
  calculado numeric(12,2),
  pagado numeric(12,2),                   -- comisión de tabla en la nómina (sin el fijo de responsable)
  fuente text,                            -- dunasoft_comision_empleado
  updated_at timestamptz not null default now(),
  unique (company_id, trabajador_id, mes)
);
create index if not exists trabajador_comision_mes_idx on public.trabajador_comision_mes(company_id, trabajador_id, mes);
alter table public.trabajador_comision_mes enable row level security;
drop policy if exists trabcom_admin on public.trabajador_comision_mes;
create policy trabcom_admin on public.trabajador_comision_mes for all to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.is_admin()))
  with check (company_id = (select public.app_empresa_actual()) and (select public.is_admin()));
grant select, insert, update, delete on public.trabajador_comision_mes to authenticated;
grant usage, select on sequence public.trabajador_comision_mes_id_seq to authenticated;

-- Carga de la comprobación (archivo comisiones-canarias-2026.json): p = {rows:[{d:dni,m:mes,s,p,v,c,g}], cod:{dni:[{tpv,centro,codigo,nombre}]}}
create or replace function public.trabajador_comisiones_cargar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int; nc int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar comisiones'; end if;
  insert into trabajador_comision_mes(company_id, trabajador_id, mes, servicios, productos, variante, calculado, pagado, fuente)
  select v_co, t.id, (r->>'m')::date, (r->>'s')::numeric, (r->>'p')::numeric, r->>'v', (r->>'c')::numeric, nullif(r->>'g', '')::numeric, coalesce(p->>'fuente', 'dunasoft_comision_empleado')
    from jsonb_array_elements(p->'rows') r join trabajadores t on t.company_id = v_co and t.dni = r->>'d'
  on conflict (company_id, trabajador_id, mes) do update set servicios = excluded.servicios, productos = excluded.productos, variante = excluded.variante,
     calculado = excluded.calculado, pagado = excluded.pagado, fuente = excluded.fuente, updated_at = now();
  get diagnostics n = row_count;
  update trabajadores t set codigos_tpv = c.value, sistema = coalesce(t.sistema, 'nlk'), updated_at = now()
    from jsonb_each(p->'cod') c where t.company_id = v_co and t.dni = c.key;
  get diagnostics nc = row_count;
  -- Producto al 10 % si en dos o más meses es la variante que cuadra.
  update trabajadores t set sistema_param = t.sistema_param || '{"producto_pct":0.10}'::jsonb
   where t.company_id = v_co and (select count(*) from trabajador_comision_mes m where m.trabajador_id = t.id and m.variante = 'producto10') >= 2;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'comisiones_cargar', jsonb_build_object('por', me_email(), 'filas', n, 'trabajadores', nc));
  return jsonb_build_object('filas', n, 'trabajadores', nc);
end $$;
revoke all on function public.trabajador_comisiones_cargar(jsonb) from public;
grant execute on function public.trabajador_comisiones_cargar(jsonb) to authenticated;
