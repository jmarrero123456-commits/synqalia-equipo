-- synqalia · ingestas (18/12/2026): archivos que traen los robots del servidor propio de la UE (primero Maxneo).
-- El robot solo puede SUBIR archivos crudos a un bucket privado y avisar de que están listos; no lee nada de Synqalia.
-- Synqalia los procesa después en segundo plano. PostgreSQL estándar salvo el bucket (que se cambia por S3 en lib/storage).

-- ---------- robots (una credencial por robot; solo se guarda el resumen SHA-256 del token) ----------
create table if not exists public.robots (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  nombre      text not null,
  origen      text not null,                 -- maxneo · (otros sistemas en el futuro)
  token_hash  text not null unique,
  activo      boolean not null default true,
  creado_por  text,
  ultimo_at   timestamptz,                   -- último contacto (latido o subida)
  ultimo_ip   text,
  created_at  timestamptz not null default now()
);
create index if not exists robots_company_idx on public.robots (company_id);
alter table public.robots enable row level security;
revoke all on public.robots from anon, authenticated;

-- ---------- ingestas (cada archivo recibido) ----------
create table if not exists public.ingestas (
  id           bigint generated always as identity primary key,
  company_id   text not null,
  robot_id     bigint references public.robots(id),
  origen       text not null,                -- maxneo
  tipo         text not null,                -- tipo de informe (p. ej. ventas_estilista)
  periodo      text,                         -- AAAA-MM o AAAA-MM-DD
  nombre       text not null,
  tamano       bigint,
  sha256       text,
  archivo_ref  text not null,                -- sq:ingestas/<empresa>/<origen>/<id>-<nombre>
  estado       text not null default 'subiendo'
               check (estado in ('subiendo', 'recibida', 'procesando', 'procesada', 'duplicada', 'error')),
  error        text,
  created_at   timestamptz not null default now(),
  recibida_at  timestamptz,
  procesada_at timestamptz
);
create index if not exists ingestas_cola_idx on public.ingestas (estado, created_at);
create index if not exists ingestas_company_idx on public.ingestas (company_id, origen, created_at desc);
alter table public.ingestas enable row level security;
revoke all on public.ingestas from anon, authenticated;
-- Los administradores de la empresa pueden ver el estado de las cargas (solo lectura).
grant select on public.ingestas to authenticated;
drop policy if exists ingestas_ver on public.ingestas;
create policy ingestas_ver on public.ingestas for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.app_es_admin_empresa()));

-- Auditoría: cada cambio de estado de una ingesta y cada alta/baja de robot queda en audit_log.
create or replace function public.ingestas_auditar() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'robots' then
    if tg_op = 'INSERT' or new.activo is distinct from old.activo then
      insert into public.audit_log (company_id, accion, detalle)
      values (new.company_id, case when new.activo then 'robot.alta' else 'robot.baja' end,
              jsonb_build_object('robot', new.id, 'nombre', new.nombre, 'origen', new.origen, 'por', new.creado_por));
    end if;
  elsif tg_op = 'INSERT' or new.estado is distinct from old.estado then
    insert into public.audit_log (company_id, accion, detalle)
    values (new.company_id, 'ingesta.' || new.estado,
            jsonb_build_object('ingesta', new.id, 'robot', new.robot_id, 'origen', new.origen, 'tipo', new.tipo,
                               'periodo', new.periodo, 'nombre', new.nombre, 'error', new.error));
  end if;
  return null;
end $$;
drop trigger if exists robots_auditar on public.robots;
create trigger robots_auditar after insert or update on public.robots for each row execute function public.ingestas_auditar();
drop trigger if exists ingestas_auditar on public.ingestas;
create trigger ingestas_auditar after insert or update on public.ingestas for each row execute function public.ingestas_auditar();

-- ---------- archivos: bucket privado, solo el backend escribe y lee (enlaces firmados) ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('ingestas', 'ingestas', false, 104857600)
on conflict (id) do update set public = false, file_size_limit = 104857600;
