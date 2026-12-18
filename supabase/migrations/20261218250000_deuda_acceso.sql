-- Deuda: quién ve la deuda de quién (18/12/2026).
-- Cada área manager ve la deuda de los salones que lleva (deuda_salon_ver). Jaime puede dar a una persona
-- la deuda de otro AM (ve = email de ese AM) o la de toda la red (ve = 'todo'). Solo el administrador lo cambia.
create table if not exists public.deuda_acceso (
  company_id text not null default public.app_empresa_actual(),
  email text not null,
  ve text not null,                -- 'todo' o el email del área manager cuya deuda puede ver
  dado_por text default public.me_email(),
  created_at timestamptz not null default now(),
  primary key (company_id, email, ve)
);
alter table public.deuda_acceso enable row level security;
drop policy if exists deuda_acceso_ver on public.deuda_acceso;
create policy deuda_acceso_ver on public.deuda_acceso for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or lower(email) = me_email()));
drop policy if exists deuda_acceso_admin on public.deuda_acceso;
create policy deuda_acceso_admin on public.deuda_acceso for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());
grant select, insert, update, delete on public.deuda_acceso to authenticated;

create or replace function public.deuda_ve(p_local bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select p_local is not null and (
    is_admin()
    or (local_ve(p_local) and local_puede(p_local, 'deuda'))
    or exists (select 1 from deuda_acceso a
                where a.company_id = app_empresa_actual() and lower(a.email) = me_email()
                  and (a.ve = 'todo' or lower(a.ve) = (select lower(coalesce(l.responsable_email, '')) from locales l where l.id = p_local)))) $$;
grant execute on function public.deuda_ve(bigint) to authenticated;

drop policy if exists deuda_salon_ver on public.deuda_salon;
create policy deuda_salon_ver on public.deuda_salon for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or deuda_ve(local_id)
         or (local_id is null and exists (select 1 from deuda_acceso a where a.company_id = app_empresa_actual() and lower(a.email) = me_email() and a.ve = 'todo'))));

drop policy if exists deuda_gestion_ver on public.deuda_gestion;
create policy deuda_gestion_ver on public.deuda_gestion for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or can_space('franquicias')
         or exists (select 1 from deuda_salon d where d.company_id = deuda_gestion.company_id and d.codigo = deuda_gestion.tercero and deuda_ve(d.local_id))));

-- Auditoría de los cambios de permiso.
create or replace function public.deuda_acceso_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(company_id, accion, detalle)
  values (coalesce(case when tg_op = 'DELETE' then old.company_id else new.company_id end, 'sistema'), 'red.deuda_acceso.' || lower(tg_op),
          jsonb_build_object('por', me_email(), 'antes', case when tg_op <> 'INSERT' then to_jsonb(old) end, 'despues', case when tg_op <> 'DELETE' then to_jsonb(new) end));
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists deuda_acceso_auditar on public.deuda_acceso;
create trigger deuda_acceso_auditar after insert or update or delete on public.deuda_acceso for each row execute function public.deuda_acceso_auditar();
