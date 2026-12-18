-- Red · Ficha única del local (fase 1).
-- Cada local físico tiene un DNI fijo (LC-00001) y su historial de etapas (marca, propio/franquicia,
-- titular, quién lo lleva). La tabla `salones` pasa a llamarse `locales` y se deja una vista `salones`
-- para que Works siga funcionando igual. SQL estándar de PostgreSQL; permisos en funciones propias.

create table if not exists public.backup_salones_20261218 as select * from public.salones;
alter table public.backup_salones_20261218 enable row level security;

alter table public.salones rename to locales;
alter sequence public.salones_id_seq rename to locales_id_seq;

alter table public.locales
  add column if not exists dni text,
  add column if not exists estado text not null default 'explotacion',
  add column if not exists direccion text,
  add column if not exists num_local text,
  add column if not exists centro_comercial text,
  add column if not exists cp text,
  add column if not exists provincia text,
  add column if not exists pais text default 'España',
  add column if not exists m2 numeric,
  add column if not exists carpeta text,
  add column if not exists franquiciado text,
  add column if not exists responsable text,
  add column if not exists responsable_email text,
  add column if not exists revisar boolean not null default false,
  add column if not exists revisar_nota text,
  add column if not exists datos jsonb not null default '{}'::jsonb,
  add column if not exists updated_by text;

alter table public.locales drop constraint if exists locales_estado_chk;
alter table public.locales add constraint locales_estado_chk
  check (estado in ('explotacion','estudio','apertura','cerrado','descartado'));

update public.locales set dni = 'LC-' || lpad(id::text, 5, '0') where dni is null;
update public.locales set estado = 'cerrado' where activo = false and estado = 'explotacion';
create unique index if not exists locales_dni_uk on public.locales(company_id, dni);
create index if not exists locales_resp_idx on public.locales(lower(responsable_email));

create or replace function public.locales_dni() returns trigger language plpgsql as $$
begin
  if new.dni is null or new.dni = '' then new.dni := 'LC-' || lpad(new.id::text, 5, '0'); end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists locales_dni on public.locales;
create trigger locales_dni before insert or update on public.locales for each row execute function public.locales_dni();

-- Etapas: cada tramo de vida del local (marca, modelo, titular, quién lo lleva). La abierta (hasta null) es la actual.
create table if not exists public.local_etapas (
  id bigserial primary key,
  company_id text not null default public.app_empresa_actual(),
  local_id bigint not null references public.locales(id) on delete cascade,
  desde date,
  hasta date,
  marca text,
  modelo text check (modelo in ('propio','franquicia')),
  titular text,                -- sociedad propia o franquiciado
  tercero_x3 text,             -- tercero X3 facturado (el cliente en contabilidad)
  sage200 text,
  cif text,
  responsable text,            -- área manager / gestor que lo lleva
  responsable_email text,
  renta numeric,
  notas text,
  origen text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);
create index if not exists local_etapas_local_idx on public.local_etapas(local_id);
create index if not exists local_etapas_resp_idx on public.local_etapas(lower(responsable_email)) where hasta is null;

-- Códigos del local en otros sistemas (contabilidad, L'Oréal, Wella, GHD, central de compras, Maxneo…).
create table if not exists public.local_codigos (
  id bigserial primary key,
  company_id text not null default public.app_empresa_actual(),
  local_id bigint not null references public.locales(id) on delete cascade,
  sistema text not null,       -- cco_x3 · tercero_pedido · loreal · wella · ghd · maxneo · otro
  codigo text not null,
  nombre text,                 -- cómo lo llama ese sistema
  verificado boolean not null default false,
  desde date,
  hasta date,
  nota text,
  created_at timestamptz not null default now(),
  updated_by text,
  unique (company_id, sistema, codigo, local_id)
);
create index if not exists local_codigos_cod_idx on public.local_codigos(sistema, codigo);
create index if not exists local_codigos_local_idx on public.local_codigos(local_id);

-- Historial de interacciones: visitas, llamadas, comentarios, acuerdos, cambios.
create table if not exists public.local_eventos (
  id bigserial primary key,
  company_id text not null default public.app_empresa_actual(),
  local_id bigint not null references public.locales(id) on delete cascade,
  tipo text not null default 'comentario',
  fecha date not null default current_date,
  texto text,
  datos jsonb not null default '{}'::jsonb,
  autor_email text default public.me_email(),
  autor text,
  created_at timestamptz not null default now()
);
create index if not exists local_eventos_local_idx on public.local_eventos(local_id, fecha desc);

-- Qué sección puede editar cada perfil (lo cambia el administrador).
create table if not exists public.red_permisos (
  company_id text not null default public.app_empresa_actual(),
  perfil text not null,        -- am · works · expansion
  seccion text not null,       -- datos · etapas · codigos · historial · obras · expedientes · deuda · compras · mantenimiento
  editar boolean not null default false,
  primary key (company_id, perfil, seccion)
);
insert into public.red_permisos(company_id, perfil, seccion, editar) values
  ('provalliance','am','datos',false), ('provalliance','am','etapas',false), ('provalliance','am','codigos',false),
  ('provalliance','am','historial',true), ('provalliance','am','obras',false), ('provalliance','am','expedientes',false),
  ('provalliance','am','deuda',true), ('provalliance','am','compras',false), ('provalliance','am','mantenimiento',true),
  ('provalliance','works','datos',true), ('provalliance','works','etapas',false), ('provalliance','works','codigos',false),
  ('provalliance','works','historial',true), ('provalliance','works','obras',true), ('provalliance','works','mantenimiento',true),
  ('provalliance','expansion','datos',true), ('provalliance','expansion','etapas',true), ('provalliance','expansion','codigos',false),
  ('provalliance','expansion','historial',true), ('provalliance','expansion','expedientes',true)
on conflict do nothing;

-- ¿Quién ve el local?
--  · administrador: todos
--  · quien lo lleva hoy (responsable del local o de su etapa abierta)
--  · Works: todos los propios y los franquiciados con alguna obra
--  · Expansión: los que estudia o abre y los que tienen una ficha de Expansión enlazada (lectura tras la firma)
create or replace function public.local_ve(p_id bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from locales l
    where l.id = p_id and l.company_id = app_empresa_actual()
      and ( is_admin()
        or lower(coalesce(l.responsable_email,'')) = me_email()
        or exists (select 1 from local_etapas e where e.local_id = l.id and e.hasta is null and lower(coalesce(e.responsable_email,'')) = me_email())
        or ( can_space('works') and ( l.propio
              or exists (select 1 from items i join boards b on b.id = i.board_id
                         where b.space_id = 'works' and i.data->>'salon' = l.id::text) ) )
        or ( can_space('expansion') and ( l.estado in ('estudio','apertura','descartado')
              or exists (select 1 from items i join boards b on b.id = i.board_id
                         where b.space_id = 'expansion' and i.data->>'local_id' = l.id::text) ) ) )
  ) $$;

-- Perfil con el que la persona actúa sobre ese local (el más amplio que tenga).
create or replace function public.local_perfiles(p_id bigint) returns text[]
language sql stable security definer set search_path = public as $$
  select array_remove(array[
    case when exists (select 1 from locales l where l.id = p_id and (lower(coalesce(l.responsable_email,'')) = me_email()
         or exists (select 1 from local_etapas e where e.local_id = l.id and e.hasta is null and lower(coalesce(e.responsable_email,'')) = me_email()))) then 'am' end,
    case when can_space('works') then 'works' end,
    case when can_space('expansion') then 'expansion' end ], null) $$;

create or replace function public.local_puede(p_id bigint, p_seccion text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or ( local_ve(p_id) and exists (
    select 1 from red_permisos r
    where r.company_id = app_empresa_actual() and r.seccion = p_seccion and r.editar
      and r.perfil = any (local_perfiles(p_id)) ) ) $$;

-- Secciones de la ficha que la persona puede cambiar en ese local (para la pantalla).
create or replace function public.local_secciones(p_id bigint) returns text[]
language sql stable security definer set search_path = public as $$
  select case when is_admin() then array['datos','etapas','codigos','historial','obras','expedientes','deuda','compras','mantenimiento']
    when not local_ve(p_id) then array[]::text[]
    else coalesce((select array_agg(distinct r.seccion) from red_permisos r
      where r.company_id = app_empresa_actual() and r.editar and r.perfil = any (local_perfiles(p_id))), array[]::text[]) end $$;

-- Ids de los locales que lleva una persona hoy (para comunicaciones, visitas y avisos).
create or replace function public.locales_de(p_email text) returns setof bigint
language sql stable security definer set search_path = public as $$
  select l.id from locales l
  where l.company_id = app_empresa_actual()
    and ( lower(coalesce(l.responsable_email,'')) = lower(p_email)
       or exists (select 1 from local_etapas e where e.local_id = l.id and e.hasta is null and lower(coalesce(e.responsable_email,'')) = lower(p_email)) ) $$;

-- Buscador para enlazar fichas con un local aunque no se vea su ficha (solo datos mínimos).
create or replace function public.buscar_locales(q text, lim int default 30)
returns table (id bigint, dni text, nombre text, marca text, ciudad text, estado text, propio boolean)
language sql stable security definer set search_path = public as $$
  select l.id, l.dni, l.nombre, l.marca, l.ciudad, l.estado, l.propio from locales l
  where l.company_id = app_empresa_actual() and exists (select 1 from members m where lower(m.email) = me_email())
    and (q is null or q = '' or l.nombre ilike '%' || q || '%' or l.dni ilike '%' || q || '%' or l.ciudad ilike '%' || q || '%'
         or exists (select 1 from local_codigos c where c.local_id = l.id and c.codigo = q))
  order by l.nombre limit least(coalesce(lim, 30), 100) $$;

-- La etapa abierta mantiene la foto actual del local (marca, modelo, titular, quién lo lleva).
create or replace function public.local_etapa_foto() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.hasta is null then
    update local_etapas set hasta = coalesce(new.desde, current_date)
      where local_id = new.local_id and id <> new.id and hasta is null and coalesce(desde, '1900-01-01') <= coalesce(new.desde, current_date);
    update locales set
      marca = coalesce(new.marca, marca),
      propio = coalesce(new.modelo = 'propio', propio),
      franquiciado = case when new.modelo = 'franquicia' then new.titular else null end,
      sociedad = case when new.modelo = 'propio' then coalesce(new.titular, sociedad) else sociedad end,
      responsable = new.responsable,
      responsable_email = lower(new.responsable_email)
    where id = new.local_id;
  end if;
  return new;
end $$;
drop trigger if exists local_etapa_foto on public.local_etapas;
create trigger local_etapa_foto after insert or update on public.local_etapas for each row execute function public.local_etapa_foto();

-- Registro de cambios (auditoría) de locales, etapas y códigos.
create or replace function public.red_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_local bigint;
begin
  v_id := case when tg_op = 'DELETE' then old.id else new.id end;
  if tg_table_name = 'locales' then v_local := v_id;
  elsif tg_op = 'DELETE' then v_local := old.local_id; else v_local := new.local_id; end if;
  insert into audit_log(company_id, accion, detalle)
  values (coalesce(app_empresa_actual(), case when tg_op = 'DELETE' then old.company_id else new.company_id end, 'sistema'),
          'red.' || tg_table_name || '.' || lower(tg_op),
          jsonb_build_object('local', v_local, 'id', v_id, 'por', me_email(),
            'antes', case when tg_op <> 'INSERT' then to_jsonb(old) end,
            'despues', case when tg_op <> 'DELETE' then to_jsonb(new) end));
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists red_auditar on public.locales;
create trigger red_auditar after insert or update or delete on public.locales for each row execute function public.red_auditar();
drop trigger if exists red_auditar on public.local_etapas;
create trigger red_auditar after insert or update or delete on public.local_etapas for each row execute function public.red_auditar();
drop trigger if exists red_auditar on public.local_codigos;
create trigger red_auditar after insert or update or delete on public.local_codigos for each row execute function public.red_auditar();

-- Reglas de acceso (además, la pantalla filtra siempre por empresa).
alter table public.locales enable row level security;
drop policy if exists salones_ver on public.locales;
drop policy if exists salones_editar on public.locales;
drop policy if exists locales_ver on public.locales;
drop policy if exists locales_alta on public.locales;
drop policy if exists locales_editar on public.locales;
drop policy if exists locales_borrar on public.locales;
create policy locales_ver on public.locales for select using (company_id = app_empresa_actual() and local_ve(id));
create policy locales_alta on public.locales for insert with check (company_id = app_empresa_actual() and (is_admin() or can_space('works') or can_space('expansion')));
create policy locales_editar on public.locales for update using (company_id = app_empresa_actual() and local_puede(id, 'datos'))
  with check (company_id = app_empresa_actual());
create policy locales_borrar on public.locales for delete using (company_id = app_empresa_actual() and is_admin());

alter table public.local_etapas enable row level security;
drop policy if exists local_etapas_ver on public.local_etapas;
drop policy if exists local_etapas_editar on public.local_etapas;
create policy local_etapas_ver on public.local_etapas for select using (company_id = app_empresa_actual() and local_ve(local_id));
create policy local_etapas_editar on public.local_etapas for all using (company_id = app_empresa_actual() and local_puede(local_id, 'etapas'))
  with check (company_id = app_empresa_actual() and local_puede(local_id, 'etapas'));

alter table public.local_codigos enable row level security;
drop policy if exists local_codigos_ver on public.local_codigos;
drop policy if exists local_codigos_editar on public.local_codigos;
create policy local_codigos_ver on public.local_codigos for select using (company_id = app_empresa_actual() and local_ve(local_id));
create policy local_codigos_editar on public.local_codigos for all using (company_id = app_empresa_actual() and local_puede(local_id, 'codigos'))
  with check (company_id = app_empresa_actual() and local_puede(local_id, 'codigos'));

alter table public.local_eventos enable row level security;
drop policy if exists local_eventos_ver on public.local_eventos;
drop policy if exists local_eventos_alta on public.local_eventos;
drop policy if exists local_eventos_editar on public.local_eventos;
create policy local_eventos_ver on public.local_eventos for select using (company_id = app_empresa_actual() and local_ve(local_id));
create policy local_eventos_alta on public.local_eventos for insert with check (company_id = app_empresa_actual() and local_puede(local_id, 'historial') and lower(coalesce(autor_email,'')) = me_email());
create policy local_eventos_editar on public.local_eventos for update using (company_id = app_empresa_actual() and (is_admin() or lower(coalesce(autor_email,'')) = me_email()))
  with check (company_id = app_empresa_actual());
create policy local_eventos_borrar on public.local_eventos for delete using (company_id = app_empresa_actual() and (is_admin() or lower(coalesce(autor_email,'')) = me_email()));

alter table public.red_permisos enable row level security;
drop policy if exists red_permisos_ver on public.red_permisos;
drop policy if exists red_permisos_editar on public.red_permisos;
create policy red_permisos_ver on public.red_permisos for select using (company_id = app_empresa_actual());
create policy red_permisos_editar on public.red_permisos for all using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

-- Works sigue leyendo y escribiendo en `salones` (misma tabla, mismas reglas).
create or replace view public.salones with (security_invoker = true) as select * from public.locales;

-- El grupo Agenda pasa a llamarse Red (Locales, Empresas y Personas). Nuevos grupos para la red.
update public.spaces set name = 'Red', description = 'Locales, empresas y personas de toda la red' where id = 'agenda';
insert into public.spaces(id, name, description, icon, sort, settings) values
  ('franquicias', 'Franquicias', 'Salones franquiciados: ficha, visitas, deuda y compras', 'franquicias', 4, '{"familia":"red","vista":"franquicia"}'),
  ('propios', 'Salones propios', 'Salones propios: ficha, cierre mensual y revisión con área managers', 'propios', 5, '{"familia":"red","vista":"propio"}')
on conflict (id) do nothing;

grant select, insert, update, delete on public.locales, public.salones, public.local_etapas, public.local_codigos, public.local_eventos, public.red_permisos to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Área managers: ven el grupo Salones propios; quien lleva franquicias, también Franquicias.
insert into public.space_members(space_id, email)
select 'propios', lower(email) from public.members
where lower(email) in ('i.hurtado@correo-provalliance.es','a.revilla@correo-provalliance.es','m.berenguer@correo-provalliance.es','j.devillepin@correo-provalliance.es','d.santana@correo-provalliance.es')
on conflict do nothing;
insert into public.space_members(space_id, email)
select 'franquicias', lower(email) from public.members where lower(email) in ('j.devillepin@correo-provalliance.es')
on conflict do nothing;
