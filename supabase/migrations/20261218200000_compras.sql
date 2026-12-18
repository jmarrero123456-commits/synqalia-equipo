-- Ficha del local · fase 3b: compras mensuales y objetivos por proveedor (18/12/2026).
-- Proveedores: central (central de compras, cód. cliente = tercero X3 pedido), wella (ship-to), loreal (SoldTo), ghd.
--  * compras_cargas: cada fichero cargado (qué proveedor, qué meses, quién).
--  * compras_mes: importe por código, proveedor y mes. Cargar otra vez un mes lo sustituye (unique).
--  * compras_objetivos: objetivo anual por local y proveedor.
-- El Excel se lee en el navegador; aquí solo SQL estándar.

create table if not exists public.compras_cargas (
  id bigserial primary key,
  company_id text not null,
  proveedor text not null check (proveedor in ('central', 'wella', 'loreal', 'ghd')),
  archivo text,
  desde date,
  hasta date,
  filas int,
  importe numeric(14,2),
  sin_local int,
  cargado_por text default public.me_email(),
  created_at timestamptz not null default now()
);

create table if not exists public.compras_mes (
  id bigserial primary key,
  company_id text not null,
  carga_id bigint references public.compras_cargas(id) on delete set null,
  proveedor text not null check (proveedor in ('central', 'wella', 'loreal', 'ghd')),
  codigo text not null,
  nombre text,
  local_id bigint references public.locales(id) on delete set null,
  mes date not null,                    -- día 1 del mes
  importe numeric(14,2) not null default 0,   -- neto
  bruto numeric(14,2),
  unidades numeric(14,2),
  unique (company_id, proveedor, codigo, mes)
);
create index if not exists compras_mes_local_idx on public.compras_mes(company_id, local_id, mes);

create table if not exists public.compras_objetivos (
  company_id text not null,
  local_id bigint not null references public.locales(id) on delete cascade,
  proveedor text not null check (proveedor in ('central', 'wella', 'loreal', 'ghd')),
  anio int not null,
  importe numeric(14,2) not null,
  nota text,
  updated_by text default public.me_email(),
  updated_at timestamptz not null default now(),
  primary key (company_id, local_id, proveedor, anio)
);

-- Casa los códigos de una carga con su local (local_codigos; los sugeridos también, los confirmados primero).
create or replace function public.compras_casar(p_carga bigint) returns int
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_prov text; n int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar compras'; end if;
  select proveedor into v_prov from compras_cargas where id = p_carga and company_id = v_co;
  update compras_mes m set local_id = c.local_id
    from (select distinct on (codigo) codigo, local_id from local_codigos
           where company_id = v_co and sistema = any (case v_prov when 'central' then array['tercero_pedido', 'cco_x3'] else array[v_prov] end)
           order by codigo, verificado desc, local_id) c
   where m.carga_id = p_carga and m.company_id = v_co and ltrim(c.codigo, '0') = ltrim(m.codigo, '0');
  select count(distinct codigo) into n from compras_mes where carga_id = p_carga and local_id is null;
  update compras_cargas set sin_local = n where id = p_carga;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.compras.carga', jsonb_build_object('carga', p_carga, 'proveedor', v_prov, 'sin_local', n, 'por', me_email()));
  return n;
end $$;

alter table public.compras_cargas enable row level security;
alter table public.compras_mes enable row level security;
alter table public.compras_objetivos enable row level security;

drop policy if exists compras_cargas_ver on public.compras_cargas;
create policy compras_cargas_ver on public.compras_cargas for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or can_space('franquicias') or can_space('propios')));
drop policy if exists compras_cargas_admin on public.compras_cargas;
create policy compras_cargas_admin on public.compras_cargas for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

drop policy if exists compras_mes_ver on public.compras_mes;
create policy compras_mes_ver on public.compras_mes for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or (local_id is not null and local_ve(local_id))));
drop policy if exists compras_mes_admin on public.compras_mes;
create policy compras_mes_admin on public.compras_mes for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

drop policy if exists compras_obj_ver on public.compras_objetivos;
create policy compras_obj_ver on public.compras_objetivos for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or local_ve(local_id)));
drop policy if exists compras_obj_editar on public.compras_objetivos;
create policy compras_obj_editar on public.compras_objetivos for all to authenticated
  using (company_id = app_empresa_actual() and local_puede(local_id, 'compras'))
  with check (company_id = app_empresa_actual() and local_puede(local_id, 'compras'));

-- Auditoría de objetivos
create or replace function public.compras_obj_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(company_id, accion, detalle)
  values (coalesce(new.company_id, old.company_id), 'red.compras.objetivo.' || lower(tg_op),
          jsonb_build_object('por', me_email(), 'antes', case when tg_op <> 'INSERT' then to_jsonb(old) end, 'despues', case when tg_op <> 'DELETE' then to_jsonb(new) end));
  return coalesce(new, old);
end $$;
drop trigger if exists compras_obj_auditar on public.compras_objetivos;
create trigger compras_obj_auditar after insert or update or delete on public.compras_objetivos
  for each row execute function public.compras_obj_auditar();

grant select, insert, update, delete on public.compras_cargas, public.compras_mes, public.compras_objetivos to authenticated;
grant usage, select on sequence public.compras_cargas_id_seq, public.compras_mes_id_seq to authenticated;
revoke all on function public.compras_casar(bigint) from public;
grant execute on function public.compras_casar(bigint) to authenticated;

-- Asignar a mano un código sin local: lo guarda como código confirmado del local y casa sus compras.
create or replace function public.compras_asignar(p_proveedor text, p_codigo text, p_local bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_sis text := case p_proveedor when 'central' then 'tercero_pedido' else p_proveedor end;
begin
  if not is_admin() then raise exception 'Solo un administrador puede asignar códigos'; end if;
  if not exists (select 1 from locales where id = p_local and company_id = v_co) then raise exception 'No encuentro ese local'; end if;
  insert into local_codigos(company_id, local_id, sistema, codigo, verificado, nota)
  values (v_co, p_local, v_sis, p_codigo, true, 'Asignado desde Compras')
  on conflict do nothing;
  update compras_mes set local_id = p_local
   where company_id = v_co and proveedor = p_proveedor and ltrim(codigo, '0') = ltrim(p_codigo, '0');
end $$;
revoke all on function public.compras_asignar(text, text, bigint) from public;
grant execute on function public.compras_asignar(text, text, bigint) to authenticated;
