-- Revisión de seguridad de la base de datos. No cambia nada; sin filas = sin problemas.
-- Ejecutar después de cada migración que cree tablas o funciones.
select * from seguridad_revision();
