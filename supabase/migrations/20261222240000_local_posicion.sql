-- Locations › Mapa (Jaime 22/12/2026): posición de cada salón.
--   origen 'manual' : la pone una persona en el mapa (dato propio, sin caducidad). Manda sobre las demás.
--   origen 'google' : la de su ficha de Google. Normas de Google Maps Platform: máximo 30 días guardada; la función
--                     google-places la vuelve a leer antes y borra la que caduca. place_id = ficha de la que salió.
--   origen 'ciudad' : centro de su ciudad, aproximada, mientras no haya otra.
create table if not exists public.local_posicion (
  company_id text not null,
  local_id bigint not null references public.locales(id) on delete cascade,
  origen text not null check (origen in ('manual', 'google', 'ciudad')),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  place_id text,
  leida_at timestamptz not null default now(),
  updated_by text,
  primary key (local_id, origen)
);
create index if not exists local_posicion_empresa on public.local_posicion (company_id, origen, leida_at);
alter table public.local_posicion enable row level security;
revoke all on public.local_posicion from public, anon, authenticated;
grant select on public.local_posicion to authenticated;
grant all on public.local_posicion to service_role;
-- cada área manager, solo sus salones; el admin y marketing, todos
drop policy if exists lpos_ver on public.local_posicion;
create policy lpos_ver on public.local_posicion for select to authenticated
  using (company_id = (select public.app_empresa_actual())
    and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));

-- situar o corregir un salón a mano
create or replace function public.local_situar(p_local bigint, p_lat double precision, p_lng double precision) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual();
begin
  if co is null or not exists (select 1 from locales l where l.id = p_local and l.company_id = co)
     or not (google_es_gestor() or p_local in (select pyg_locales())) then
    raise exception 'Solo puedes situar tus salones' using errcode = '42501';
  end if;
  insert into local_posicion (company_id, local_id, origen, lat, lng, updated_by) values (co, p_local, 'manual', p_lat, p_lng, me_email())
  on conflict (local_id, origen) do update set lat = excluded.lat, lng = excluded.lng, leida_at = now(), updated_by = excluded.updated_by;
  insert into audit_log (company_id, accion, detalle) values (co, 'local_situar', jsonb_build_object('por', me_email(), 'local', p_local, 'lat', p_lat, 'lng', p_lng));
end $$;
revoke all on function public.local_situar(bigint, double precision, double precision) from public, anon;
grant execute on function public.local_situar(bigint, double precision, double precision) to authenticated;

-- marketing: los mismos datos de cada salón que ve el admin en Locations (ID de salón, franquiciado, provincia y país)
drop function if exists public.google_locales();
create function public.google_locales()
returns table (id bigint, nombre text, marca text, propio boolean, responsable text, responsable_email text, estado text, ciudad text, dni text, franquiciado text, provincia text, pais text)
language sql stable security definer set search_path = public as $$
  select l.id, l.nombre, l.marca, l.propio, l.responsable, l.responsable_email, l.estado, l.ciudad, l.dni, l.franquiciado, l.provincia, l.pais
    from locales l where l.company_id = app_empresa_actual() and google_es_gestor()
$$;
revoke all on function public.google_locales() from public, anon;
grant execute on function public.google_locales() to authenticated;
