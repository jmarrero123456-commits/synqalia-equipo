-- Locations › Mapa (Jaime 22/12/2026): los área managers, de propios y de franquicias, ven en el mapa todos los salones abiertos de
-- España, pero siguen sin poder abrir los que no llevan. No se toca ningún permiso: las tablas siguen devolviendo solo sus salones
-- y esta función entrega de los demás lo justo para pintar el punto: ni ID de salón, ni responsable, ni franquiciado, ni datos de Google.
-- Solo responde a quien lleva algún salón abierto y al admin o marketing; a cualquier otro usuario no le da filas.
create or replace function public.mapa_salones()
returns table (id bigint, nombre text, marca text, propio boolean, ciudad text, provincia text, pais text, lat double precision, lng double precision, origen text)
language sql stable security definer set search_path = public as $$
  select l.id, l.nombre, l.marca, l.propio, l.ciudad, l.provincia, l.pais, p.lat, p.lng, p.origen
    from locales l
    left join lateral (
      select x.lat, x.lng, x.origen from local_posicion x where x.local_id = l.id and x.company_id = l.company_id
       order by case x.origen when 'manual' then 0 when 'google' then 1 else 2 end limit 1) p on true
   where l.company_id = (select app_empresa_actual()) and l.estado = 'explotacion' and l.pais = 'España'
     and ((select google_es_gestor())
       or exists (select 1 from locales m where m.estado = 'explotacion' and m.company_id = l.company_id and m.id in (select pyg_locales())))
   order by l.id
$$;
revoke all on function public.mapa_salones() from public, anon;
grant execute on function public.mapa_salones() to authenticated;
