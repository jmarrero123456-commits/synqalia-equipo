-- Synqalia · nota de Google de TODOS los salones aunque la ficha no esté conectada (Places API), 20/12/2026.
--
-- google_fichas ya guarda las fichas conectadas (Business Profile, origen 'gbp'). Ahora también las encontradas
-- buscando el salón en Google (origen 'places'): una por local, con el place_id (Google deja guardarlo sin límite).
-- De Places solo llegan la nota, el número de reseñas y 5 reseñas destacadas. Normas de Google Maps Platform:
-- la nota y las reseñas de Places no se guardan más de 30 días → resenas_places se sobrescribe en cada lectura y
-- la función borra la nota diaria y las reseñas de Places con más de 30 días.
-- Si un salón tiene ficha conectada, manda la conectada (las pantallas la prefieren; Places no la vuelve a leer).

alter table public.google_fichas add column if not exists origen text not null default 'gbp';
alter table public.google_fichas drop constraint if exists google_fichas_origen_chk;
alter table public.google_fichas add constraint google_fichas_origen_chk check (origen in ('gbp', 'places'));
alter table public.google_fichas alter column location drop not null;
alter table public.google_fichas drop constraint if exists google_fichas_location_chk;
alter table public.google_fichas add constraint google_fichas_location_chk check (origen = 'places' or location is not null);
-- búsqueda: 'casada' (un resultado claro o elegido), 'dudosa' (hay que elegir entre candidatos), 'sin_resultado', 'descartada'
alter table public.google_fichas add column if not exists busqueda text;
alter table public.google_fichas add column if not exists candidatos jsonb;      -- [{place_id, nombre, direccion, maps_uri}]
alter table public.google_fichas add column if not exists resenas_places jsonb;  -- 5 reseñas destacadas (máx. 30 días)
alter table public.google_fichas add column if not exists buscada_at timestamptz;

create unique index if not exists google_fichas_places_local_uq on public.google_fichas(company_id, local_id) where origen = 'places';
create index if not exists google_fichas_places_leer_idx on public.google_fichas(company_id, leida_at) where origen = 'places' and place_id is not null;

-- Pasada en segundo plano de la función google-places (misma clave de cron que google-resenas): de 03:00 a 03:45 UTC
-- cada 15 minutos busca un lote de salones sin ficha y lee un lote de notas (cada salón, una vez por semana).
create or replace function public.google_places_tick_llamar() returns bigint
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  select valor into u from google_ajustes where clave = 'places_url';
  select valor into s from google_ajustes where clave = 'cron_secret';
  return net.http_post(
    url := coalesce(u, 'https://bijxbyoahhbvvegvwrlu.supabase.co/functions/v1/google-places'),
    body := jsonb_build_object('op', 'tick'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', s),
    timeout_milliseconds := 150000);
end $$;
revoke all on function public.google_places_tick_llamar() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'google-places';
    perform cron.schedule('google-places', '*/15 3 * * *', 'select public.google_places_tick_llamar()');
  end if;
end $$;
