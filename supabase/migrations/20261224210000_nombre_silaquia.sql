-- Nombre nuevo de la app en los avisos que escribe la base de datos (Jaime, 24/12/2026: «Solo correos y mensajes»).
-- Solo cambia el texto «Synqalia» dentro de estas funciones; permisos, direcciones y claves internas siguen igual.
-- No incluye acuerdo_tras_firma (la firma sigue como Synqalia).
do $$
declare f record;
begin
  for f in
    select p.oid from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosrc like '%Synqalia%'
       and p.proname in ('alta_usuario_permitida', 'google_cerrado_avisar', 'llave_guardar', 'pf_remitente_guardar',
                         'seguridad_correos', 'seguridad_revisar_entradas', 'send_list', 'tk_dep_guardar')
  loop
    execute replace(pg_get_functiondef(f.oid), 'Synqalia', 'Silaquia');
  end loop;
end $$;
