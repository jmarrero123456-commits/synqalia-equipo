-- Royalty que paga cada local, mes a mes (informativo en la ficha). Fuente: departamento financiero.
create table if not exists local_royalty (
  company_id text not null,
  local_id bigint not null references locales(id) on delete cascade,
  mes date not null,
  importe numeric not null,
  fuente text,
  updated_at timestamptz not null default now(),
  primary key (company_id, local_id, mes)
);
alter table local_royalty enable row level security;
drop policy if exists local_royalty_ver on local_royalty;
create policy local_royalty_ver on local_royalty for select using (
  company_id = (select app_empresa_actual()) and ((select is_admin()) or local_id in (select locales_visibles())));
drop policy if exists local_royalty_admin on local_royalty;
create policy local_royalty_admin on local_royalty for all using (company_id = (select app_empresa_actual()) and (select is_admin()))
  with check (company_id = (select app_empresa_actual()) and (select is_admin()));
grant select, insert, update, delete on local_royalty to authenticated;
create index if not exists local_royalty_local on local_royalty(local_id, mes);
