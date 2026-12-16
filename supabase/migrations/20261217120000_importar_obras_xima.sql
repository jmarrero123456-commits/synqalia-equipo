-- Importación única (16/12/2026, petición de Jaime): un proyecto «Sólo obra» en Xima por cada obra del tablero Obras
-- (pendientes, en proceso, estancadas y finalizadas 2025 y 2026), con el mismo nombre y enlazado (items.data.xima_id).
-- Presupuesto por subcontratas leído de los documentos de SharePoint (hojas «Seguimiento costes» y PDF de presupuesto);
-- sin documento, se usa la cifra «Presupuesto (oferta)» como una sola partida. Lo ejecutado (en proceso y finalizadas)
-- entra APROBADO, como pidió Jaime; lo pendiente y estancado, sin pedir. El enlace al PDF queda en las notas.
-- Plantilla del proyecto: el «Llongueras Puerto Pi» creado desde Xima (mismos valores por defecto). PostgreSQL estándar.

do $$
declare
  tpl jsonb; emp text; o record; l record; xid text; sid bigint; tot numeric; partidas jsonb; aprob boolean; n_proy int := 0; n_sub int := 0;
begin
  select data, company_id into tpl, emp from xima_docs where col = 'projects' and id = 'hsrmbrhcxvyx';
  if tpl is null then raise exception 'Falta la plantilla de proyecto'; end if;

  create temp table imp_lineas (item bigint, capitulo text, proveedor text, importe numeric, nota text) on commit drop;
  insert into imp_lineas values
   (50,'Pavimento','Unsaga',8019.34,null),(50,'Obra civil','Airvema',23229,null),(50,'Ingeniería','Inascan (J. Conde)',2000,null),
   (70,'Carpintería','Corten Instalaciones',24490,null),(70,'Mobiliario','Maletti',7544,null),(70,'Ingeniería','Incober (Julio)',1200,null),
   (78,'Carpintería','Corten Instalaciones',8405,null),(78,'Mobiliario','Maletti',3800,null),(78,'Imagen y rotulación','Top Visual',3000,null),(78,'Obra civil','Smart Project',78271,null),(78,'Clima','Clima Work',19827.42,null),(78,'Ingeniería','Projectconsortium',4269,null),
   (116,'Carpintería','Corten Instalaciones',8870,null),(116,'Imagen y rotulación','Luminosos Imagen',950,null),(116,'Carpintería','CN Jose Luis',800,null),(116,'Obra civil','Airvema',34719,null),(116,'Ingeniería','Inascan (J. Conde)',1959.24,null),
   (218,'Carpintería','Corten Instalaciones',6755,null),(218,'Obra civil','Globalcons',15431,null),
   (247,'Carpintería','Corten Instalaciones',19429,null),(247,'Mobiliario','Maletti',8948,null),(247,'Imagen y rotulación','Luminosos Imagen',2877.6,null),(247,'Otros','Atlantida Julian (aduanas)',2689.2,null),(247,'Pavimento','Forbo',2560.04,null),(247,'Imagen y rotulación','Jordi Abril',2155,null),
   (278,'Carpintería','Corten Instalaciones',3336,null),(278,'Imagen y rotulación','Top Visual',3092,null),(278,'Obra civil','Globalcons',24743.84,null),(278,'Otros','Pico & Pala (transporte)',364,null),(278,'Ingeniería','Incober (Julio)',1400,null),
   (317,'Carpintería','Corten Instalaciones',9065,null),(317,'Mobiliario','Maletti',24571,null),(317,'Imagen y rotulación','Top Visual',2408,null),(317,'Obra civil','Globalcons',47894,null),(317,'Ingeniería','Incober',1400,null),
   (361,'Mobiliario','Maletti',14454,null),(361,'Imagen y rotulación','Top Visual',2800,null),(361,'Obra civil','Globalcons',5650,null),
   (367,'Imagen y rotulación','Top Visual',400,null),(367,'Obra civil','Globalcons',3850,null),(367,'Clima','ClimaWork',2965.58,null),
   (455,'Carpintería','Corten Instalaciones',14236,null),(455,'Mobiliario','Maletti',49383.1,null),(455,'Imagen y rotulación','Top Visual',8700,null),(455,'Obra civil','Globalcons',65349,null),(455,'Ingeniería','Incober (Julio)',1200,null),
   (473,'Carpintería','Corten Instalaciones',1704,null),(473,'Mobiliario','Maletti',4163,null),(473,'Imagen y rotulación','Top Visual',879,null),(473,'Obra civil','Globalcons',14236,null),(473,'Ingeniería','Incober (Julio)',800,null),
   (537,'Carpintería','Corten Instalaciones',10280,null),(537,'Mobiliario','Maletti',7090,null),(537,'Imagen y rotulación','Luminosos Imagen',1841.3,null),(537,'Obra civil','Airvema Insular',21646.75,null),(537,'Ingeniería','Jorge Conde',2153.78,null),(537,'Imagen y rotulación','Top Visual (Jordi Abril)',2491,null),(537,'Pavimento','Forbo',2052.37,null),(537,'Otros','Julian Vicente (aduana)',1860.48,null),
   (550,'Carpintería','Corten Instalaciones',1528,null),(550,'Obra civil','Pico & Pala',19950.18,null),(550,'Imagen y rotulación','Top Visual',1240,null),
   (10,'Imagen y rotulación','Varios (cambio de marca)',null,'hoja de costes del cambio de marca'),(11,'Imagen y rotulación','Varios (cambio de marca)',null,'hoja de costes del cambio de marca'),(337,'Imagen y rotulación','Varios (cambio de marca)',null,'hoja de costes del cambio de marca'),
   (26,'Imagen y rotulación','Luminosos Imagen',1300,null),(37,null,'Globalcons',null,null),(205,null,'Globalcons',null,null),(63,null,'Pico & Pala',null,null),
   (195,null,'Globalcons',20483.58,null),(196,'Clima','ClimaWork',null,null),(267,null,'Globalcons',null,null),(272,null,'Globalcons',null,null),
   (296,null,'Globalcons',null,null),(308,null,'Globalcons',null,null),(328,null,'Globalcons',null,null),(357,null,'Globalcons',null,null),
   (399,null,'Globalcons',null,null),(406,null,'Globalcons',null,null),(425,null,'Globalcons',null,null),(432,null,'Globalcons',null,null),
   (433,null,'Globalcons',null,null),(449,null,'Globalcons',null,null),(375,null,'Oferser',null,null),(405,null,'Oferser / Globalcons',null,'dos presupuestos: revisar el reparto'),
   (1091,null,'Airvema Insular',15376.93,null);

  for o in select i.id, i.name, i.group_id, i.data from items i
            where i.board_id = 1 and i.parent_id is null and i.group_id in ('pendiente','en_proceso','estancado','fin_2025','fin_2026')
              and i.data->>'xima_id' is null and coalesce(i.data->>'tipo','') <> 'Facturas'
            order by i.id loop
    xid := 'obra' || o.id;
    if exists (select 1 from xima_docs where col = 'projects' and id = xid) then continue; end if;
    aprob := o.group_id in ('en_proceso','fin_2025','fin_2026');
    -- líneas: las leídas del documento; si no, la cifra de la oferta
    for l in
      select coalesce(x.capitulo, c.cap) capitulo, coalesce(nullif(x.proveedor,''), nullif(o.data->>'proveedor',''), 'Sin indicar') proveedor,
             coalesce(x.importe, nullif(o.data->>'presupuesto_total','')::numeric) importe, x.nota
        from (select case o.data->>'tipo' when 'Clima' then 'Clima' when 'Imagen / Rótulo' then 'Imagen y rotulación'
                     when 'Licencia' then 'Proyecto, licencias y tasas' when 'Mobiliario / Instalaciones' then 'Mobiliario' else 'Obra civil' end cap) c
        left join imp_lineas x on x.item = o.id
       where coalesce(x.importe, nullif(o.data->>'presupuesto_total','')::numeric, 0) > 0
    loop
      insert into obra_subcontratas (company_id, xima_id, capitulo, proveedor, importe, elegida, notas)
      values (emp, xid, l.capitulo, l.proveedor, l.importe, true,
              'Importado el 16/12/2026' || coalesce(' de ' || (o.data->'presupuesto_doc'->>0), ' (cifra «Presupuesto (oferta)» de Works)') || coalesce(' · ' || l.nota, ''))
      returning id into sid;
      n_sub := n_sub + 1;
      if aprob then
        perform set_config('obra.decision', 'si', true);
        update obra_subcontratas set estado = 'aprobada' where id = sid;
        perform set_config('obra.decision', '', true);
      end if;
    end loop;
    select coalesce(sum(importe), 0), coalesce(jsonb_agg(jsonb_build_array(capitulo, s)), '[]'::jsonb) into tot, partidas
      from (select capitulo, sum(importe) s, sum(importe) importe from obra_subcontratas where xima_id = xid group by capitulo) t;
    insert into xima_docs (company_id, col, id, data, updated_by)
    values (emp, 'projects', xid,
      (tpl - 'kpis') || jsonb_build_object(
        'id', xid, 'nombre', o.name, 'centroNombre', o.name, 'tipo', 'propio', 'modo', 'inversion', 'responsable', 'Obras',
        'marca', case when o.name ~* '^(LLU?|Llongueras)\M' then 'LLG' when o.name ~* '^JLD' then 'JLD' when o.name ~* '^(FP|LOIDA)\M' then 'FPR'
                      when o.name ~* '^(TBC|CAC)\M' then 'TBC' when o.name ~* '^OMC' then 'OMC' else 'LLG' end,
        'estado', case when aprob then 'aprobado' else 'estudio' end, 'saved', true,
        'createdAt', (extract(epoch from now()) * 1000)::bigint, 'updatedAt', (extract(epoch from now()) * 1000)::bigint,
        'inversion', coalesce(tpl->'inversion', '{}'::jsonb) || '{"fuente":"subcontratas"}'::jsonb,
        'inv', jsonb_build_object('bruta', tot, 'neta', tot, 'cont', 0, 'fuente', 'subcontratas', 'partidas', partidas, 'at', (extract(epoch from now()) * 1000)::bigint),
        'carpeta', null, 'obra_item', o.id),
      'importacion');
    insert into obra_registro (company_id, xima_id, accion, detalle, actor)
    values (emp, xid, 'nota', jsonb_build_object('texto', 'Proyecto creado al importar la obra de Works «' || o.name || '» (16/12/2026). ' ||
            case when aprob then 'Presupuesto ya ejecutado: entra aprobado.' else 'Presupuesto sin pedir aprobación.' end), 'importacion');
    update items set data = data || jsonb_build_object('xima_id', xid) where id = o.id;
    n_proy := n_proy + 1;
  end loop;
  insert into audit_log (company_id, owner, accion, detalle)
  values (emp, null, 'obra.importacion_xima', jsonb_build_object('proyectos', n_proy, 'subcontratas', n_sub, 'por', 'Jaime (petición 16/12/2026)'));
  raise notice 'Proyectos: %, subcontratas: %', n_proy, n_sub;
end $$;
