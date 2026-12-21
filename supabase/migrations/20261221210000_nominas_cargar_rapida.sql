-- Carga de nóminas: actualización del centro solo para los trabajadores del lote.
-- Carga de nóminas de toda la empresa (PDF «TODA LA EMPRESA» de RRHH, península y Canarias).
-- Cambios frente a la versión de Canarias:
--  · guarda las líneas de la nómina (devengos y deducciones) si vienen en la fila;
--  · si la nómina no trae local (centro de península), NO borra el local que ya tenía la ficha;
--  · el nombre de la ficha solo se pone si la ficha es nueva o aún tiene el DNI provisional de Maxneo.
create or replace function public.nominas_cargar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); n int;
begin
  if not is_admin() then raise exception 'Solo un administrador puede cargar nóminas'; end if;
  insert into trabajadores(company_id, dni, nombre, empresa_cif)
  select distinct on (f->>'dni') v_co, f->>'dni', f->>'nombre', f->>'cif'
    from jsonb_array_elements(p->'filas') f
  on conflict (company_id, dni) do update set empresa_cif = coalesce(excluded.empresa_cif, trabajadores.empresa_cif), updated_at = now();

  insert into trabajador_nominas(company_id, trabajador_id, mes, correo, estado, liquido, comision, conceptos, centro, local_id, origen, archivo_ref, lineas)
  select v_co, t.id, (f->>'mes')::date, (f->>'correo')::date, f->>'estado', nullif(f->>'liquido', '')::numeric, nullif(f->>'comision', '')::numeric,
         coalesce(f->'conceptos', '[]'::jsonb), nullif(f->>'centro', ''), nullif(f->>'local_id', '')::bigint, f->>'origen', f->>'archivo_ref',
         case when jsonb_typeof(f->'lineas') = 'array' then f->'lineas' end
    from jsonb_array_elements(p->'filas') f
    join trabajadores t on t.company_id = v_co and t.dni = f->>'dni'
  on conflict (company_id, trabajador_id, mes, correo) do update set estado = excluded.estado, liquido = excluded.liquido, comision = excluded.comision,
     conceptos = excluded.conceptos, centro = excluded.centro, local_id = coalesce(excluded.local_id, trabajador_nominas.local_id), origen = excluded.origen,
     archivo_ref = excluded.archivo_ref, lineas = coalesce(excluded.lineas, trabajador_nominas.lineas);
  get diagnostics n = row_count;

  -- Centro y local del trabajador = los de su última nómina final (el local solo si la nómina lo trae).
  -- Solo para los trabajadores de este lote (antes recorría todas las nóminas y cortaba por tiempo).
  update trabajadores t set centro = u.centro, local_id = coalesce(u.local_id, t.local_id), updated_at = now()
    from (select distinct on (n2.trabajador_id) n2.trabajador_id, n2.centro, n2.local_id
            from trabajador_nominas n2
           where n2.company_id = v_co and n2.estado = 'final' and n2.centro is not null
             and n2.trabajador_id in (select t2.id from trabajadores t2
                                       where t2.company_id = v_co and t2.dni in (select distinct f->>'dni' from jsonb_array_elements(p->'filas') f))
           order by n2.trabajador_id, n2.mes desc, n2.correo desc) u
   where t.company_id = v_co and t.id = u.trabajador_id;

  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'nominas_cargar', jsonb_build_object('por', me_email(), 'fuente', p->>'fuente', 'filas', n));
  return jsonb_build_object('nominas', n);
end $$;

revoke all on function public.nominas_cargar(jsonb) from public;
grant execute on function public.nominas_cargar(jsonb) to authenticated;
