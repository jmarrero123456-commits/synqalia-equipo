-- Directorio de la organización: personas con correo corporativo que se pueden elegir en las columnas de
-- personas (p. ej. «Pedido por») aunque no tengan cuenta en Synqalia. SQL estándar.
create table if not exists public.directorio (
  id bigint generated always as identity primary key,
  company_id text not null default public.app_empresa_actual(),
  email text not null,
  name text not null,
  color text,
  created_by text default public.me_email(),
  created_at timestamptz not null default now()
);
create unique index if not exists directorio_email_uq on public.directorio(company_id, lower(email));
alter table public.directorio enable row level security;

-- Dominios corporativos de una empresa = los de sus usuarios dados de alta
create or replace function public.dominio_corporativo(p_company text, p_email text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from members m where m.company_id = p_company
                and split_part(lower(m.email), '@', 2) = split_part(lower(p_email), '@', 2))
$$;

drop policy if exists directorio_read on public.directorio;
create policy directorio_read on public.directorio for select
  using (company_id = public.app_empresa_actual());
drop policy if exists directorio_ins on public.directorio;
create policy directorio_ins on public.directorio for insert
  with check (company_id = public.app_empresa_actual()
              and lower(email) ~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'
              and public.dominio_corporativo(company_id, email));
drop policy if exists directorio_upd on public.directorio;
create policy directorio_upd on public.directorio for update
  using (company_id = public.app_empresa_actual() and (public.is_admin() or lower(created_by) = public.me_email()))
  with check (company_id = public.app_empresa_actual() and public.dominio_corporativo(company_id, email));
drop policy if exists directorio_del on public.directorio;
create policy directorio_del on public.directorio for delete
  using (company_id = public.app_empresa_actual() and public.is_admin());
