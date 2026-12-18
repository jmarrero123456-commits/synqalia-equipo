-- Ficha del local · fase 4: seguimiento (18/12/2026).
--  * local_visitas: visitas del área manager (con fotos y valoración por apartados) y revisión mensual por salón
--    (resumen, próximos pasos, objetivos). Las acciones se siguen aparte (local_acciones) hasta que se hacen.
--  * local_comentarios: conversación sobre una visita o revisión.
--  * local_cierres: cierre mensual de cada salón (cifras de Maxneo, importadas de Excel) con el comentario del AM.
--  * Fotos en el bucket privado «red» (<empresa>/<local>/<marca>-<nombre>), enlaces firmados que caducan.
-- Ver: quien ve el local (local_ve). Escribir: sección «historial» de red_permisos (AM, Works, Expansión) o admin.

create table if not exists public.local_visitas (
  id bigserial primary key,
  company_id text not null,
  local_id bigint not null references public.locales(id) on delete cascade,
  tipo text not null default 'visita' check (tipo in ('visita', 'revision')),
  fecha date not null default current_date,
  mes date,                                  -- revisión: día 1 del mes revisado
  autor_email text not null default public.me_email(),
  autor text,
  resumen text,
  valoracion jsonb not null default '[]'::jsonb,  -- [{apartado, nota: ok|mejorar|mal, comentario}]
  proximos_pasos text,
  objetivos text,
  fotos jsonb not null default '[]'::jsonb,       -- [{ref, nombre}]
  estado text not null default 'cerrada' check (estado in ('borrador', 'cerrada')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists local_visitas_local_idx on public.local_visitas(company_id, local_id, fecha desc);
create unique index if not exists local_visitas_revision_mes on public.local_visitas(company_id, local_id, mes) where tipo = 'revision';

create table if not exists public.local_acciones (
  id bigserial primary key,
  company_id text not null,
  local_id bigint not null references public.locales(id) on delete cascade,
  visita_id bigint references public.local_visitas(id) on delete set null,
  texto text not null,
  responsable text,
  responsable_email text,
  fecha_limite date,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'hecha', 'descartada')),
  hecha_at timestamptz,
  nota text,
  created_by text not null default public.me_email(),
  created_at timestamptz not null default now()
);
create index if not exists local_acciones_local_idx on public.local_acciones(company_id, local_id, estado);

create table if not exists public.local_comentarios (
  id bigserial primary key,
  company_id text not null,
  local_id bigint not null references public.locales(id) on delete cascade,
  visita_id bigint references public.local_visitas(id) on delete cascade,
  autor_email text not null default public.me_email(),
  texto text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.cierres_cargas (
  id bigserial primary key,
  company_id text not null,
  archivo text,
  desde date,
  hasta date,
  filas int,
  sin_local int,
  cargado_por text default public.me_email(),
  created_at timestamptz not null default now()
);

create table if not exists public.local_cierres (
  id bigserial primary key,
  company_id text not null,
  local_id bigint references public.locales(id) on delete cascade,
  nombre_origen text,                         -- nombre del salón en el fichero (si no casa)
  mes date not null,
  ventas numeric(14,2),
  ventas_servicios numeric(14,2),
  ventas_producto numeric(14,2),
  clientes numeric(14,2),
  ticket_medio numeric(14,2),
  horas numeric(14,2),
  datos jsonb not null default '{}'::jsonb,   -- el resto de columnas del fichero
  carga_id bigint references public.cierres_cargas(id) on delete set null,
  comentario text,
  comentario_por text,
  comentario_at timestamptz,
  unique (company_id, local_id, mes)
);

-- Comentario del AM al cierre del mes
create or replace function public.cierre_comentar(p_id bigint, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare v_local bigint;
begin
  select local_id into v_local from local_cierres where id = p_id and company_id = app_empresa_actual();
  if v_local is null or not local_puede(v_local, 'historial') then raise exception 'No puedes comentar este cierre'; end if;
  update local_cierres set comentario = p_texto, comentario_por = me_email(), comentario_at = now() where id = p_id;
end $$;

-- Asignar a mano un salón del fichero de cierres a su local (guarda el nombre como código Maxneo)
create or replace function public.cierres_asignar(p_nombre text, p_local bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual();
begin
  if not is_admin() then raise exception 'Solo un administrador puede asignar'; end if;
  insert into local_codigos(company_id, local_id, sistema, codigo, verificado, nota)
  values (v_co, p_local, 'maxneo', p_nombre, true, 'Asignado desde Cierres') on conflict do nothing;
  update local_cierres c set local_id = p_local
   where company_id = v_co and local_id is null and nombre_origen = p_nombre
     and not exists (select 1 from local_cierres x where x.company_id = v_co and x.local_id = p_local and x.mes = c.mes);
end $$;

-- Auditoría
create or replace function public.seguimiento_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(company_id, accion, detalle)
  values (coalesce(new.company_id, old.company_id), 'red.' || tg_table_name || '.' || lower(tg_op),
          jsonb_build_object('id', coalesce(new.id, old.id), 'local', coalesce(new.local_id, old.local_id), 'por', me_email()));
  return coalesce(new, old);
end $$;
drop trigger if exists seg_auditar on public.local_visitas;
create trigger seg_auditar after insert or update or delete on public.local_visitas for each row execute function public.seguimiento_auditar();
drop trigger if exists seg_auditar on public.local_acciones;
create trigger seg_auditar after insert or update or delete on public.local_acciones for each row execute function public.seguimiento_auditar();

alter table public.local_visitas enable row level security;
alter table public.local_acciones enable row level security;
alter table public.local_comentarios enable row level security;
alter table public.local_cierres enable row level security;
alter table public.cierres_cargas enable row level security;

drop policy if exists lv_ver on public.local_visitas;
create policy lv_ver on public.local_visitas for select to authenticated using (company_id = app_empresa_actual() and local_ve(local_id));
drop policy if exists lv_alta on public.local_visitas;
create policy lv_alta on public.local_visitas for insert to authenticated
  with check (company_id = app_empresa_actual() and local_puede(local_id, 'historial') and autor_email = me_email());
drop policy if exists lv_editar on public.local_visitas;
create policy lv_editar on public.local_visitas for update to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or (autor_email = me_email() and local_puede(local_id, 'historial'))))
  with check (company_id = app_empresa_actual());
drop policy if exists lv_borrar on public.local_visitas;
create policy lv_borrar on public.local_visitas for delete to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or autor_email = me_email()));

drop policy if exists la_ver on public.local_acciones;
create policy la_ver on public.local_acciones for select to authenticated using (company_id = app_empresa_actual() and local_ve(local_id));
drop policy if exists la_escribir on public.local_acciones;
create policy la_escribir on public.local_acciones for all to authenticated
  using (company_id = app_empresa_actual() and (local_puede(local_id, 'historial') or lower(coalesce(responsable_email, '')) = me_email()))
  with check (company_id = app_empresa_actual() and (local_puede(local_id, 'historial') or lower(coalesce(responsable_email, '')) = me_email()));

drop policy if exists lc_ver on public.local_comentarios;
create policy lc_ver on public.local_comentarios for select to authenticated using (company_id = app_empresa_actual() and local_ve(local_id));
drop policy if exists lc_alta on public.local_comentarios;
create policy lc_alta on public.local_comentarios for insert to authenticated
  with check (company_id = app_empresa_actual() and local_ve(local_id) and autor_email = me_email());

drop policy if exists lci_ver on public.local_cierres;
create policy lci_ver on public.local_cierres for select to authenticated
  using (company_id = app_empresa_actual() and (is_admin() or (local_id is not null and local_ve(local_id))));
drop policy if exists lci_admin on public.local_cierres;
create policy lci_admin on public.local_cierres for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());
drop policy if exists cc_admin on public.cierres_cargas;
create policy cc_admin on public.cierres_cargas for all to authenticated
  using (company_id = app_empresa_actual() and is_admin()) with check (company_id = app_empresa_actual() and is_admin());

grant select, insert, update, delete on public.local_visitas, public.local_acciones, public.local_comentarios, public.local_cierres, public.cierres_cargas to authenticated;
grant usage, select on sequence public.local_visitas_id_seq, public.local_acciones_id_seq, public.local_comentarios_id_seq, public.local_cierres_id_seq, public.cierres_cargas_id_seq to authenticated;
revoke all on function public.cierre_comentar(bigint, text) from public;
grant execute on function public.cierre_comentar(bigint, text) to authenticated;
revoke all on function public.cierres_asignar(text, bigint) from public;
grant execute on function public.cierres_asignar(text, bigint) to authenticated;

-- Fotos de visitas: bucket privado «red», ruta <empresa>/<local>/<marca>-<nombre>
insert into storage.buckets (id, name, public, file_size_limit)
values ('red', 'red', false, 26214400)
on conflict (id) do nothing;
drop policy if exists red_files_read on storage.objects;
create policy red_files_read on storage.objects for select to authenticated
  using (bucket_id = 'red' and split_part(name, '/', 1) = public.app_empresa_actual()
         and split_part(name, '/', 2) ~ '^\d+$' and public.local_ve(split_part(name, '/', 2)::bigint));
drop policy if exists red_files_upload on storage.objects;
create policy red_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'red' and split_part(name, '/', 1) = public.app_empresa_actual()
              and split_part(name, '/', 2) ~ '^\d+$' and public.local_puede(split_part(name, '/', 2)::bigint, 'historial'));
