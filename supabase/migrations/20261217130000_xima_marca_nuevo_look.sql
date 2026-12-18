-- Marca Nuevo Look (NLK) en Xima: los proyectos de obra importados el 16/12/2026
-- cuyo nombre empieza por «NL», «NLK» o «Nuevo Look» entraron como Llongueras (LLG).
-- Solo datos; SQL estándar.
update xima_docs
   set data = jsonb_set(data, '{marca}', '"NLK"'),
       updated_at = now(),
       updated_by = 'importacion'
 where col = 'projects'
   and coalesce(data->>'marca','') <> 'NLK'
   and data->>'nombre' ~* '^\s*(NLK?|Nuevo ?Look)\M';

insert into audit_log (company_id, owner, accion, detalle)
values ('provalliance', null, 'xima.marca_nuevo_look',
        jsonb_build_object('marca', 'NLK', 'motivo', 'Proyectos Nuevo Look importados como LLG', 'por', 'Jaime (petición 16/12/2026)'));
