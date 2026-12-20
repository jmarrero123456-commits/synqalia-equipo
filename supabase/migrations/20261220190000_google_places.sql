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
