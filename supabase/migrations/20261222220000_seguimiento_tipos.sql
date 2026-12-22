-- Seguimiento con tipos y cuestionarios (Jaime, 22/12/2026).
--  * local_visitas guarda todos los seguimientos: 'revision' (mensual), 'anual', 'conversacion' (y 'visita', de antes).
--    Las respuestas llevan copia de la pregunta: cambiar el cuestionario no altera lo ya hecho.
--  * seg_preguntas: el cuestionario de la visita anual; las marcadas «mensual» forman el corto. Las preguntas son datos
--    del negocio y se cargan en la base de datos, no en este repositorio (es público).
--  * La nota la calcula el servidor: media de los bloques, cada bloque con la media de sus preguntas puntuadas.
--  * Un borrador solo lo ve quien lo escribe (y el administrador).

alter table public.local_visitas drop constraint if exists local_visitas_tipo_check;
alter table public.local_visitas add constraint local_visitas_tipo_check check (tipo in ('visita', 'revision', 'anual', 'conversacion'));
alter table public.local_visitas add column if not exists como text;
alter table public.local_visitas add column if not exists tema text;
alter table public.local_visitas add column if not exists respuestas jsonb not null default '[]'::jsonb; -- [{p, num, bloque, texto, clase, nota, na, dato, comentario}]
alter table public.local_visitas add column if not exists nota numeric(3,2);
alter table public.local_visitas add column if not exists pendiente jsonb;  -- solo en borradores: acciones aún sin crear
alter table public.local_acciones add column if not exists pregunta_id bigint;

create table if not exists public.seg_preguntas (
  id bigserial primary key,
  company_id text not null default public.app_empresa_actual(),
  num text,
  bloque text not null,
  orden_bloque int not null default 0,
  orden numeric not null default 0,
  texto text not null,
  clase text not null default 'nota' check (clase in ('nota', 'dato')),
  mensual boolean not null default false,
  activa boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text default public.me_email()
);
create index if not exists seg_preguntas_idx on public.seg_preguntas(company_id, orden_bloque, orden);
alter table public.seg_preguntas enable row level security;
drop policy if exists sp_ver on public.seg_preguntas;
create policy sp_ver on public.seg_preguntas for select to authenticated using (company_id = (select app_empresa_actual()));
drop policy if exists sp_admin on public.seg_preguntas;
create policy sp_admin on public.seg_preguntas for all to authenticated
  using (company_id = (select app_empresa_actual()) and (select is_admin()))
  with check (company_id = (select app_empresa_actual()) and (select is_admin()));
grant select, insert, update, delete on public.seg_preguntas to authenticated;
grant usage, select on sequence public.seg_preguntas_id_seq to authenticated;

create or replace function public.seg_preguntas_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(company_id, accion, detalle)
  values (coalesce(new.company_id, old.company_id), 'red.seg_preguntas.' || lower(tg_op),
          jsonb_build_object('id', coalesce(new.id, old.id), 'antes', old.texto, 'ahora', new.texto, 'por', me_email()));
  return coalesce(new, old);
end $$;
revoke all on function public.seg_preguntas_auditar() from public, anon;
drop trigger if exists sp_auditar on public.seg_preguntas;
create trigger sp_auditar after insert or update or delete on public.seg_preguntas for each row execute function public.seg_preguntas_auditar();

create or replace function public.seguimiento_nota() returns trigger
language plpgsql set search_path = public as $$
begin
  if jsonb_typeof(new.respuestas) <> 'array' then raise exception 'Respuestas no válidas'; end if;
  if exists (select 1 from jsonb_array_elements(new.respuestas) r where r->>'nota' is not null and r->>'nota' !~ '^[1-5]$') then
    raise exception 'Las notas van de 1 a 5';
  end if;
  select round(avg(m), 2) into new.nota from (
    select avg((r->>'nota')::numeric) m from jsonb_array_elements(new.respuestas) r
     where r->>'nota' is not null and coalesce(r->>'clase', 'nota') = 'nota' group by r->>'bloque') b;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.seguimiento_nota() from public, anon;
drop trigger if exists seg_nota on public.local_visitas;
create trigger seg_nota before insert or update on public.local_visitas for each row execute function public.seguimiento_nota();

-- Los guardados automáticos de un borrador no llenan la auditoría; crear, cerrar, cambiar y borrar, sí.
create or replace function public.seguimiento_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and tg_table_name = 'local_visitas' and to_jsonb(new)->>'estado' = 'borrador' then return new; end if;
  insert into audit_log(company_id, accion, detalle)
  values (coalesce(new.company_id, old.company_id), 'red.' || tg_table_name || '.' || lower(tg_op),
          jsonb_build_object('id', coalesce(new.id, old.id), 'local', coalesce(new.local_id, old.local_id), 'por', me_email()));
  return coalesce(new, old);
end $$;

drop policy if exists lv_ver on public.local_visitas;
create policy lv_ver on public.local_visitas for select to authenticated
  using (company_id = (select app_empresa_actual()) and local_id in (select locales_visibles())
         and (estado = 'cerrada' or autor_email = (select me_email()) or (select is_admin())));
drop policy if exists lv_editar on public.local_visitas;
create policy lv_editar on public.local_visitas for update to authenticated
  using (company_id = (select app_empresa_actual()) and ((select is_admin()) or (autor_email = (select me_email()) and local_puede(local_id, 'historial'))))
  with check (company_id = (select app_empresa_actual()) and ((select is_admin()) or (autor_email = (select me_email()) and local_puede(local_id, 'historial'))));

create or replace function public.locales_ultima_interaccion() returns table (local_id bigint, fecha date)
language sql stable security definer set search_path = public as $$
  select x.local_id, max(x.fecha) from (
    select e.local_id, e.fecha from local_eventos e where e.tipo <> 'cambio' and e.local_id in (select public.locales_visibles())
    union all
    select v.local_id, v.fecha from local_visitas v where v.estado = 'cerrada' and v.local_id in (select public.locales_visibles())
  ) x group by x.local_id
$$;
