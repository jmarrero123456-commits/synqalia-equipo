-- Ficha del local · fase 3a: deuda de franquiciados (18/12/2026).
-- Cada mes se carga el «Reporte de deuda» de contabilidad (cartera Sage X3, hoja «Deuda por Salón»).
--  * deuda_cortes: una carga por fecha de corte (volver a cargar el mismo corte lo sustituye).
--  * deuda_salon: una fila por salón y corte con sus importes y el detalle de facturas (jsonb).
--    Se casa con el local por el código del salón (tercero pedido X3) de local_codigos.
--  * deuda_gestion: «En manos de» (Financiero, Legal, Franquicias, En plan de pago) por tercero, con nota.
--  * deuda_en_manos_de(): la usan la ficha y el circuito de acuerdos/planes de pago.
-- SQL estándar; la lectura del Excel se hace en el navegador y aquí solo se guardan los datos.

create table if not exists public.deuda_cortes (
  id bigserial primary key,
  company_id text not null,
  fecha_corte date not null,
  archivo text,
  n_salones int,
  total_vencido numeric(14,2),
  total_pendiente numeric(14,2),
  cargado_por text default public.me_email(),
  created_at timestamptz not null default now(),
  unique (company_id, fecha_corte)
);

create table if not exists public.deuda_salon (
  id bigserial primary key,
  company_id text not null,
  corte_id bigint not null references public.deuda_cortes(id) on delete cascade,
  fecha_corte date not null,
  codigo text not null,              -- código del salón (tercero pedido X3)
  local_id bigint references public.locales(id) on delete set null,
  area_manager text,
  categoria text,
  marca text,
  salon text,
  franquiciado text,
  razon_social text,
  sociedad text,
  deuda_vencida numeric(14,2) not null default 0,
  royalty numeric(14,2) not null default 0,
  producto numeric(14,2) not null default 0,
  otros numeric(14,2) not null default 0,
  plan_vencido numeric(14,2) not null default 0,
  no_vencido numeric(14,2) not null default 0,
  total_pendiente numeric(14,2) not null default 0,
  mas_180 numeric(14,2) not null default 0,
  plan_pagos text,
  alerta text,
  n_facturas int not null default 0,
  facturas jsonb not null default '[]'::jsonb,
  unique (corte_id, codigo)
);
create index if not exists deuda_salon_local_idx on public.deuda_salon(company_id, local_id, fecha_corte);
create index if not exists deuda_salon_corte_idx on public.deuda_salon(corte_id);

create table if not exists public.deuda_gestion (
  company_id text not null,
  tercero text not null,             -- código X3 (salón o franquiciado)
  en_manos_de text check (en_manos_de in ('Financiero', 'Legal', 'Franquicias', 'En plan de pago')),
  nota text,
  updated_by text default public.me_email(),
  updated_at timestamptz not null default now(),
  primary key (company_id, tercero)
);

-- Casa las filas de un corte con su local por el código del salón (y, si no, por el tercero X3 de la etapa abierta, si es único).
create or replace function public.deuda_casar(p_corte bigint) returns int
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar la deuda'; end if;
  update deuda_salon d set local_id = c.local_id
    from (select distinct on (codigo) codigo, local_id from local_codigos
           where company_id = v_co and sistema in ('tercero_pedido', 'tercero_x3') order by codigo, verificado desc, local_id) c
   where d.corte_id = p_corte and d.company_id = v_co and d.local_id is null and ltrim(c.codigo, '0') = ltrim(d.codigo, '0');
  update deuda_salon d set local_id = e.local_id
    from (select tercero_x3, min(local_id) local_id from local_etapas
           where company_id = v_co and hasta is null and coalesce(tercero_x3, '') <> '' group by tercero_x3 having count(*) = 1) e
   where d.corte_id = p_corte and d.company_id = v_co and d.local_id is null and ltrim(e.tercero_x3, '0') = ltrim(d.codigo, '0');
  select count(*) into n from deuda_salon where corte_id = p_corte and local_id is null;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.deuda.carga', jsonb_build_object('corte', p_corte, 'sin_local', n, 'por', me_email()));
  return n;
end $$;

-- «En manos de» de un tercero. Desde la app: administrador o quien lleva Franquicias.
-- Sin sesión de usuario (función de servidor con la clave de servicio) también se admite.
create or replace function public.deuda_en_manos_de(p_company text, p_tercero_x3 text, p_valor text, p_nota text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_yo text := me_email();
begin
  if v_yo <> '' and not (app_empresa_actual() = p_company and (is_admin() or can_space('franquicias'))) then
    raise exception 'No puedes cambiar quién lleva esta deuda';
  end if;
  if coalesce(p_tercero_x3, '') = '' then raise exception 'Falta el tercero'; end if;
  insert into deuda_gestion(company_id, tercero, en_manos_de, nota, updated_by, updated_at)
  values (p_company, p_tercero_x3, nullif(p_valor, ''), p_nota, coalesce(nullif(v_yo, ''), 'sistema'), now())
  on conflict (company_id, tercero) do update
    set en_manos_de = excluded.en_manos_de, nota = coalesce(excluded.nota, deuda_gestion.nota),
        updated_by = excluded.updated_by, updated_at = now();
  insert into audit_log(company_id, accion, detalle)
  values (p_company, 'red.deuda.en_manos_de', jsonb_build_object('tercero', p_tercero_x3, 'valor', p_valor, 'nota', p_nota, 'por', coalesce(nullif(v_yo, ''), 'sistema')));
end $$;

alter table public.deuda_cortes enable row level security;
alter table public.deuda_salon enable row level security;
alter table public.deuda_gestion enable row level security;

drop policy if exists deuda_cortes_ver on public.deuda_cortes;
create policy deuda_cortes_ver on public.deuda_cortes for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or can_space('franquicias') or can_space('propios')));
drop policy if exists deuda_cortes_admin on public.deuda_cortes;
create policy deuda_cortes_admin on public.deuda_cortes for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

drop policy if exists deuda_salon_ver on public.deuda_salon;
create policy deuda_salon_ver on public.deuda_salon for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or (local_id is not null and local_ve(local_id) and local_puede(local_id, 'deuda'))));
drop policy if exists deuda_salon_admin on public.deuda_salon;
create policy deuda_salon_admin on public.deuda_salon for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

drop policy if exists deuda_gestion_ver on public.deuda_gestion;
create policy deuda_gestion_ver on public.deuda_gestion for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or can_space('franquicias')
         or exists (select 1 from deuda_salon d where d.company_id = deuda_gestion.company_id and d.codigo = deuda_gestion.tercero
                    and d.local_id is not null and local_ve(d.local_id))));

grant select, insert, update, delete on public.deuda_cortes, public.deuda_salon to authenticated;
grant select on public.deuda_gestion to authenticated;
grant usage, select on sequence public.deuda_cortes_id_seq, public.deuda_salon_id_seq to authenticated;
revoke all on function public.deuda_casar(bigint) from public;
grant execute on function public.deuda_casar(bigint) to authenticated;
revoke all on function public.deuda_en_manos_de(text, text, text, text) from public;
grant execute on function public.deuda_en_manos_de(text, text, text, text) to authenticated, service_role;
