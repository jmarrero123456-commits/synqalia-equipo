-- Synqalia · Xima (estudios de apertura: obra, inversión, viabilidad y análisis IA) — 30/11/2026
-- Documentos compartidos por empresa: proyectos (col 'projects') y configuración (col 'config': brands, obra, agent).
-- Lo ven y editan quienes tienen acceso a los grupos de trabajo Expansión o Works, y los administradores.
-- La configuración (catálogos por marca, niveles de obra, criterios del agente) solo la cambian los administradores.
-- PostgreSQL estándar: las funciones app_* resuelven el usuario y la empresa (hoy desde el token de Supabase).

create table if not exists public.xima_docs (
  company_id text not null,
  col        text not null check (col in ('projects', 'config')),
  id         text not null,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (company_id, col, id)
);

create or replace function public.xima_puede() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_es_admin_empresa()
      or exists (select 1 from public.space_members sm
                 where lower(sm.email) = public.app_usuario_actual() and sm.space_id in ('expansion', 'works'))
$$;

create or replace function public.xima_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.company_id := coalesce(public.app_empresa_actual(), new.company_id);
  new.updated_at := now();
  new.updated_by := public.app_usuario_actual();
  return new;
end $$;

drop trigger if exists xima_touch on public.xima_docs;
create trigger xima_touch before insert or update on public.xima_docs
  for each row execute function public.xima_touch();

alter table public.xima_docs enable row level security;

drop policy if exists xima_leer on public.xima_docs;
create policy xima_leer on public.xima_docs for select
  using (company_id = public.app_empresa_actual() and public.xima_puede());

drop policy if exists xima_proyectos on public.xima_docs;
create policy xima_proyectos on public.xima_docs for all
  using (company_id = public.app_empresa_actual() and col = 'projects' and public.xima_puede())
  with check (company_id = public.app_empresa_actual() and col = 'projects' and public.xima_puede());

drop policy if exists xima_config on public.xima_docs;
create policy xima_config on public.xima_docs for all
  using (company_id = public.app_empresa_actual() and col = 'config' and public.app_es_admin_empresa())
  with check (company_id = public.app_empresa_actual() and col = 'config' and public.app_es_admin_empresa());

-- auditoría: altas, cambios y bajas de estudios y de la configuración
create or replace function public.xima_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  insert into public.audit_log (company_id, owner, accion, detalle)
  values (r.company_id, auth.uid(), 'xima.' || lower(tg_op),
          jsonb_build_object('col', r.col, 'id', r.id, 'nombre', r.data->>'nombre', 'por', public.app_usuario_actual()));
  return null;
end $$;

drop trigger if exists xima_auditar on public.xima_docs;
create trigger xima_auditar after insert or update or delete on public.xima_docs
  for each row execute function public.xima_auditar();

grant select, insert, update, delete on public.xima_docs to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.xima_docs;
exception when duplicate_object then null; end $$;
