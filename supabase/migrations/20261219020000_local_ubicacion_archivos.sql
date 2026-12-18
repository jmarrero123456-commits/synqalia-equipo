-- Ficha del local: centro comercial o calle, plano base acotado (PDF) y fotos del local.
-- Archivos en el bucket privado «red» (<empresa>/<local>/…) con enlaces firmados; aquí solo la referencia.

alter table public.locales add column if not exists ubicacion text;
alter table public.locales drop constraint if exists locales_ubicacion_chk;
alter table public.locales add constraint locales_ubicacion_chk check (ubicacion is null or ubicacion in ('centro_comercial', 'calle'));
-- Los que ya tienen nombre de centro comercial quedan como «centro comercial».
update public.locales set ubicacion = 'centro_comercial' where ubicacion is null and nullif(trim(centro_comercial), '') is not null;

create table if not exists public.local_archivos (
  id bigserial primary key,
  company_id text not null,
  local_id bigint not null references public.locales(id) on delete cascade,
  tipo text not null check (tipo in ('plano', 'foto')),
  ref text not null,
  nombre text,
  nota text,
  subido_por text,
  created_at timestamptz not null default now()
);
create index if not exists local_archivos_local on public.local_archivos (company_id, local_id, tipo, created_at desc);

alter table public.local_archivos enable row level security;
drop policy if exists la_ver on public.local_archivos;
create policy la_ver on public.local_archivos for select to authenticated
  using (company_id = public.app_empresa_actual() and public.local_ve(local_id));
drop policy if exists la_alta on public.local_archivos;
create policy la_alta on public.local_archivos for insert to authenticated
  with check (company_id = public.app_empresa_actual() and ref like 'sq:red/%'
              and (public.local_puede(local_id, 'datos') or public.local_puede(local_id, 'historial')));
drop policy if exists la_baja on public.local_archivos;
create policy la_baja on public.local_archivos for delete to authenticated
  using (company_id = public.app_empresa_actual() and (public.is_admin() or public.local_puede(local_id, 'datos')));

create or replace function public.local_archivos_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(company_id, accion, detalle)
  values (coalesce(new.company_id, old.company_id), 'red.local_archivos.' || lower(tg_op),
          jsonb_build_object('local', coalesce(new.local_id, old.local_id), 'tipo', coalesce(new.tipo, old.tipo),
                             'nombre', coalesce(new.nombre, old.nombre), 'por', public.me_email()));
  return coalesce(new, old);
end $$;
drop trigger if exists la_auditar on public.local_archivos;
create trigger la_auditar after insert or delete on public.local_archivos for each row execute function public.local_archivos_auditar();
grant select, insert, delete on public.local_archivos to authenticated;
grant usage on sequence public.local_archivos_id_seq to authenticated;
