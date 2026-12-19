-- Compras y Deuda con la misma lista por local (ID de salón) que Locales.
-- 1) Lectura rápida: las políticas usan locales_visibles() en vez de local_ve fila a fila.
-- 2) Central de compras casada por CCO (un código por salón); el código cliente es del franquiciado.
-- 3) Borrar una carga de compras (solo administrador, con auditoría).
-- 4) «En manos de» de la deuda por local.

-- 1) lectura
drop policy if exists compras_mes_ver on compras_mes;
create policy compras_mes_ver on compras_mes for select using (
  company_id = (select app_empresa_actual())
  and ((select is_admin()) or local_id in (select locales_visibles())));

drop policy if exists compras_obj_ver on compras_objetivos;
create policy compras_obj_ver on compras_objetivos for select using (
  company_id = (select app_empresa_actual())
  and ((select is_admin()) or local_id in (select locales_visibles())));

-- 2) casar la central: códigos de 7 cifras con ceros delante = tercero pedido (franquiciado);
--    el resto = CCO X3 del salón.
create or replace function compras_sistema(p_proveedor text, p_codigo text) returns text
language sql immutable as $$
  select case when p_proveedor <> 'central' then p_proveedor
              when p_codigo ~ '^0\d{6}$' then 'tercero_pedido'
              else 'cco_x3' end
$$;

create or replace function compras_casar(p_carga bigint) returns integer
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_prov text; n int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar compras'; end if;
  select proveedor into v_prov from compras_cargas where id = p_carga and company_id = v_co;
  update compras_mes m set local_id = c.local_id
    from (select distinct on (sistema, ltrim(codigo, '0')) sistema, ltrim(codigo, '0') cod, local_id from local_codigos
           where company_id = v_co
           order by sistema, ltrim(codigo, '0'), verificado desc, local_id) c
   where m.carga_id = p_carga and m.company_id = v_co
     and c.sistema = compras_sistema(v_prov, m.codigo) and c.cod = ltrim(m.codigo, '0');
  select count(distinct codigo) into n from compras_mes where carga_id = p_carga and local_id is null;
  update compras_cargas set sin_local = n where id = p_carga;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.compras.carga', jsonb_build_object('carga', p_carga, 'proveedor', v_prov, 'sin_local', n, 'por', me_email()));
  return n;
end $$;

create or replace function compras_asignar(p_proveedor text, p_codigo text, p_local bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_sis text := compras_sistema(p_proveedor, p_codigo);
begin
  if not is_admin() then raise exception 'Solo un administrador puede asignar códigos'; end if;
  if not exists (select 1 from locales where id = p_local and company_id = v_co) then raise exception 'No encuentro ese local'; end if;
  insert into local_codigos(company_id, local_id, sistema, codigo, verificado, nota)
  values (v_co, p_local, v_sis, p_codigo, true, 'Asignado desde Compras')
  on conflict do nothing;
  update compras_mes set local_id = p_local
   where company_id = v_co and proveedor = p_proveedor and ltrim(codigo, '0') = ltrim(p_codigo, '0');
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.compras.asignar', jsonb_build_object('proveedor', p_proveedor, 'codigo', p_codigo, 'local', p_local, 'por', me_email()));
end $$;

-- 3) borrar una carga
create or replace function compras_borrar_carga(p_carga bigint) returns integer
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_prov text; n int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede borrar cargas'; end if;
  select proveedor into v_prov from compras_cargas where id = p_carga and company_id = v_co;
  if v_prov is null then raise exception 'No encuentro esa carga'; end if;
  delete from compras_mes where carga_id = p_carga and company_id = v_co;
  get diagnostics n = row_count;
  delete from compras_cargas where id = p_carga and company_id = v_co;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.compras.borrar_carga', jsonb_build_object('carga', p_carga, 'proveedor', v_prov, 'filas', n, 'por', me_email()));
  return n;
end $$;
revoke all on function compras_borrar_carga(bigint) from public, anon;
grant execute on function compras_borrar_carga(bigint) to authenticated;

-- 4) «En manos de» por local
create table if not exists deuda_gestion_local (
  company_id text not null,
  local_id bigint not null references locales(id) on delete cascade,
  en_manos_de text,
  nota text,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (company_id, local_id)
);
alter table deuda_gestion_local enable row level security;
drop policy if exists deuda_gestion_local_ver on deuda_gestion_local;
create policy deuda_gestion_local_ver on deuda_gestion_local for select using (
  company_id = (select app_empresa_actual())
  and ((select is_admin()) or (select can_space('franquicias')) or deuda_ve(local_id)));
grant select on deuda_gestion_local to authenticated;

-- lo que ya se había marcado por código pasa a su local
insert into deuda_gestion_local(company_id, local_id, en_manos_de, nota, updated_by, updated_at)
select distinct on (g.company_id, d.local_id) g.company_id, d.local_id, g.en_manos_de, g.nota, g.updated_by, g.updated_at
  from deuda_gestion g join deuda_salon d on d.company_id = g.company_id and d.codigo = g.tercero and d.local_id is not null
 order by g.company_id, d.local_id, g.updated_at desc
on conflict do nothing;

create or replace function deuda_en_manos_local(p_local bigint, p_valor text, p_nota text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_yo text := me_email();
begin
  if not (is_admin() or can_space('franquicias')) then raise exception 'No puedes cambiar quién lleva esta deuda'; end if;
  if not exists (select 1 from locales where id = p_local and company_id = v_co) then raise exception 'No encuentro ese local'; end if;
  insert into deuda_gestion_local(company_id, local_id, en_manos_de, nota, updated_by, updated_at)
  values (v_co, p_local, nullif(p_valor, ''), p_nota, v_yo, now())
  on conflict (company_id, local_id) do update
    set en_manos_de = excluded.en_manos_de, nota = coalesce(excluded.nota, deuda_gestion_local.nota),
        updated_by = excluded.updated_by, updated_at = now();
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.deuda.en_manos_de', jsonb_build_object('local', p_local, 'valor', p_valor, 'nota', p_nota, 'por', v_yo));
end $$;
revoke all on function deuda_en_manos_local(bigint, text, text) from public, anon;
grant execute on function deuda_en_manos_local(bigint, text, text) to authenticated;
