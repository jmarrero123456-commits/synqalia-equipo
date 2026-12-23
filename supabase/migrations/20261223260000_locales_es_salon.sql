-- Locations (Jaime 23/12/2026): «HQ Franquicias» es la central, no un salón, y no debe salir en el mapa.
-- es_salon = false saca una ficha de Locations (lista y mapa) sin cerrarla: sigue en Red, en compras y en la central de compras.
alter table public.locales add column if not exists es_salon boolean not null default true;
comment on column public.locales.es_salon is 'false: central u oficina. No sale en Locations (lista ni mapa), pero la ficha sigue abierta';
update public.locales set es_salon = false, updated_by = 'Claude por encargo de Jaime (23/12)' where dni = 'LC-01158' and company_id = 'provalliance';
update public.google_fichas set busqueda = 'descartada', updated_at = now()
 where company_id = 'provalliance' and place_id is null and local_id = (select id from public.locales where dni = 'LC-01158' and company_id = 'provalliance');

create or replace function public.google_locales()
returns table (id bigint, nombre text, marca text, propio boolean, responsable text, responsable_email text, estado text, ciudad text, dni text, franquiciado text, provincia text, pais text)
language sql stable security definer set search_path = public as $$
  select l.id, l.nombre, l.marca, l.propio, l.responsable, l.responsable_email, l.estado, l.ciudad, l.dni, l.franquiciado, l.provincia, l.pais
    from locales l where l.company_id = app_empresa_actual() and l.es_salon and google_es_gestor()
$$;

create or replace function public.mapa_salones()
returns table (id bigint, nombre text, marca text, propio boolean, ciudad text, provincia text, pais text, lat double precision, lng double precision, origen text)
language sql stable security definer set search_path = public as $$
  select l.id, l.nombre, l.marca, l.propio, l.ciudad, l.provincia, l.pais, p.lat, p.lng, p.origen
    from locales l
    left join lateral (
      select x.lat, x.lng, x.origen from local_posicion x where x.local_id = l.id and x.company_id = l.company_id
       order by case x.origen when 'manual' then 0 when 'google' then 1 else 2 end limit 1) p on true
   where l.company_id = (select app_empresa_actual()) and l.estado = 'explotacion' and l.es_salon and l.pais = 'España'
     and ((select google_es_gestor())
       or exists (select 1 from locales m where m.estado = 'explotacion' and m.company_id = l.company_id and m.id in (select pyg_locales())))
   order by l.id
$$;
