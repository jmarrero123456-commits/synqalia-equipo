-- Synqalia · al cerrar un salón se da de baja su ficha de Google (Jaime, 20/12/2026).
-- Un salón que se cierra o deja de ser franquicia nuestra puede seguir abierto con la misma ficha de Google: no queremos
-- seguir leyéndolo. En cuanto el local deja de estar «en explotación»:
--  · la ficha encontrada por búsqueda (Places) se borra (con su nota diaria) y no se vuelve a buscar;
--  · la ficha conectada (Business Profile) se desengancha del salón y deja de leerse (queda «sin salón» en Conexión);
--    las reseñas y la nota ya leídas se quedan en el historial del salón; las alarmas abiertas se descartan.
-- Si el local vuelve a estar en explotación, la búsqueda nocturna lo encuentra de nuevo solo.
create or replace function public.google_baja_al_cerrar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.estado = 'explotacion' and new.estado is distinct from 'explotacion' then
    delete from google_fichas where company_id = new.company_id and local_id = new.id and origen = 'places';
    update google_fichas set local_id = null, casado = null, verificado = true, updated_at = now()  -- verificado: no se vuelve a casar sola
     where company_id = new.company_id and local_id = new.id and origen = 'gbp';
    update google_alarmas set estado = 'descartada', nota = coalesce(nota, 'Salón cerrado'), cerrada_at = now()
     where company_id = new.company_id and local_id = new.id and estado = 'abierta';
    insert into audit_log(company_id, accion, detalle)
    values (new.company_id, 'google_baja_al_cerrar', jsonb_build_object('local', new.id, 'estado', new.estado, 'por', coalesce(me_email(), 'sistema')));
  end if;
  return new;
end $$;

drop trigger if exists locales_google_baja on public.locales;
create trigger locales_google_baja after update of estado on public.locales
  for each row execute function public.google_baja_al_cerrar();
