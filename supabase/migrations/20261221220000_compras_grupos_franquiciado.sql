-- Grupos de franquiciados en Compras.
-- Un franquiciado puede tener varias sociedades (p. ej. Pablo González Crende: Almasube, Burgos Estilistas,
-- Isla Azul, Beauty Gran Plaza) y comprar a L'Oréal desde la oficina del grupo, con códigos que no son de
-- ningún salón. Estas tablas dicen qué titulares forman un grupo y qué códigos de proveedor son del grupo,
-- para que Compras sume esas compras al grupo en vez de dejarlas «sin local».

create table if not exists franquiciado_grupos (
  company_id text not null,
  titular text not null,            -- franquiciado o sociedad tal como está en locales, en minúsculas y sin acentos
  grupo text not null,              -- nombre del grupo que se enseña
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (company_id, titular)
);

create table if not exists compras_codigo_grupo (
  company_id text not null,
  proveedor text not null,
  codigo text not null,
  grupo text not null,
  nota text,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (company_id, proveedor, codigo)
);

alter table franquiciado_grupos enable row level security;
alter table compras_codigo_grupo enable row level security;

drop policy if exists franq_grupos_ver on franquiciado_grupos;
create policy franq_grupos_ver on franquiciado_grupos for select using (company_id = (select app_empresa_actual()));
drop policy if exists franq_grupos_admin on franquiciado_grupos;
create policy franq_grupos_admin on franquiciado_grupos for all using (company_id = (select app_empresa_actual()) and (select is_admin()))
  with check (company_id = (select app_empresa_actual()) and (select is_admin()));

drop policy if exists compras_cod_grupo_ver on compras_codigo_grupo;
create policy compras_cod_grupo_ver on compras_codigo_grupo for select using (company_id = (select app_empresa_actual()) and (select is_admin()));
drop policy if exists compras_cod_grupo_admin on compras_codigo_grupo;
create policy compras_cod_grupo_admin on compras_codigo_grupo for all using (company_id = (select app_empresa_actual()) and (select is_admin()))
  with check (company_id = (select app_empresa_actual()) and (select is_admin()));

-- Grupo de Pablo González Crende (oficina en General Aranaz 63-67, Madrid). Confirmado por Jaime el 21/12/2026.
insert into franquiciado_grupos (company_id, titular, grupo, updated_by) values
  ('provalliance', 'almasube s.l.', 'Pablo González Crende', 'claude'),
  ('provalliance', 'beauty gran plaza s.l', 'Pablo González Crende', 'claude'),
  ('provalliance', 'burgos estilistas sl', 'Pablo González Crende', 'claude'),
  ('provalliance', 'isla azul peluqueros, s.l.', 'Pablo González Crende', 'claude'),
  ('provalliance', 'pablo gonzalez crende', 'Pablo González Crende', 'claude')
on conflict (company_id, titular) do update set grupo = excluded.grupo, updated_by = excluded.updated_by, updated_at = now();

insert into compras_codigo_grupo (company_id, proveedor, codigo, grupo, nota, updated_by) values
  ('provalliance', 'loreal', '10035824', 'Pablo González Crende', 'Almasube (oficina General Aranaz)', 'claude'),
  ('provalliance', 'loreal', '10007439', 'Pablo González Crende', 'Almasube', 'claude'),
  ('provalliance', 'loreal', '10001041', 'Pablo González Crende', 'Peluquería Jean Louis David (General Aranaz)', 'claude'),
  ('provalliance', 'loreal', '10037911', 'Pablo González Crende', 'Burgos Estilistas', 'claude'),
  ('provalliance', 'loreal', '10035287', 'Pablo González Crende', 'Isla Azul Peluqueros', 'claude'),
  ('provalliance', 'loreal', '10051236', 'Pablo González Crende', 'Isla Azul Peluqueros', 'claude'),
  ('provalliance', 'loreal', '10012960', 'Pablo González Crende', 'Isla Azul Peluqueros', 'claude'),
  ('provalliance', 'loreal', '10020373', 'Pablo González Crende', 'Isla Azul Peluqueros', 'claude'),
  ('provalliance', 'loreal', '10022468', 'Pablo González Crende', 'Isla Azul Peluqueros', 'claude'),
  ('provalliance', 'loreal', '10041093', 'Pablo González Crende', 'Beauty Gran Plaza', 'claude')
on conflict (company_id, proveedor, codigo) do update set grupo = excluded.grupo, nota = excluded.nota, updated_by = excluded.updated_by, updated_at = now();

insert into audit_log(company_id, accion, detalle)
values ('provalliance', 'red.compras.grupo', jsonb_build_object('grupo', 'Pablo González Crende', 'titulares', 5, 'codigos', 10, 'por', 'claude, pedido por Jaime 21/12/2026'));
