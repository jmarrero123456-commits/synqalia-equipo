-- Jaime (20/12): no crear sistemas que no se hayan comprobado con nóminas. Se quitan los de partida que solo
-- venían de la presentación (propuesta) o estaban vacíos; quedan pendientes hasta tener la tabla vigente.
delete from public.comision_sistemas s
 where s.codigo in ('S10','S12','S13','S14','S15','S16','S17','S18','S19','S20','S21')
   and not exists (select 1 from public.trabajadores t where t.sistema_id = s.id)
   and not exists (select 1 from public.comision_sistemas x where x.basado_en = s.id);
