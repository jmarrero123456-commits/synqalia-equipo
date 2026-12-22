-- APLICAR DESPUÉS de publicar la web de «descargas con permiso»: la versión anterior abre los archivos directamente.
-- Desde aquí, quien no es administrador solo llega a los archivos de empresa por la función «archivos» (permiso, límite, marca y registro).
drop policy if exists archivos_por_la_puerta on storage.objects;
create policy archivos_por_la_puerta on storage.objects as restrictive for select to authenticated
  using (bucket_id not in ('equipo', 'obras', 'comunicaciones', 'red', 'nominas', 'contratos') or (select public.is_admin()));
