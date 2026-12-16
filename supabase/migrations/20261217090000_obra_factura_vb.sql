-- Xima · facturas y certificaciones: pedir el visto bueno a otra persona — 16/12/2026 (petición de Jaime)
-- Olga valida ella misma lo que se ajusta al presupuesto (y asume la responsabilidad). Si hay una partida nueva,
-- un exceso o la certificación final, pide el visto bueno a su supervisor (o a quien elija). Quien aprueba lo ve en
-- la campana («Te toca decidir»), abre el PDF y decide; después Olga pasa la factura a pago y el sello lleva su nombre.
-- Reutiliza obra_aprobaciones (alcance 'factura'). PostgreSQL estándar; los estados solo por funciones.

alter table public.obra_aprobaciones add column if not exists factura_id bigint references public.obra_facturas(id) on delete set null;
alter table public.obra_aprobaciones drop constraint if exists obra_aprobaciones_alcance_check;
alter table public.obra_aprobaciones add constraint obra_aprobaciones_alcance_check check (alcance in ('partida', 'obra', 'factura'));

alter table public.obra_facturas add column if not exists vb_estado text check (vb_estado in ('pedida', 'aprobada', 'rechazada'));
alter table public.obra_facturas add column if not exists vb_aprobacion bigint;
alter table public.obra_facturas add column if not exists vb_aprobador text;
alter table public.obra_facturas add column if not exists vb_por text;
alter table public.obra_facturas add column if not exists vb_at timestamptz;
alter table public.obra_facturas add column if not exists vb_nota text;

-- los campos del visto bueno pedido tampoco se cambian a mano; si cambia el importe o el proveedor, hay que pedirlo otra vez
create or replace function public.obra_fac_touch() returns trigger
language plpgsql security definer set search_path = public as $$
declare emp text := public.app_empresa_actual();
begin
  if tg_op = 'INSERT' then
    new.company_id := coalesce(emp, new.company_id);
    if new.archivo not like 'sq:obras/' || new.company_id || '/' || new.xima_id || '/%' then raise exception 'Archivo no válido'; end if;
    new.created_by := public.app_usuario_actual();
    new.estado := 'recibida'; new.validado := null; new.validada_por := null; new.validada_at := null;
    new.envios := '[]'::jsonb; new.enviada_at := null; new.pagada_at := null; new.sharepoint_at := null;
    new.fecha_pago_cambios := '[]'::jsonb;
    new.vb_estado := null; new.vb_aprobacion := null; new.vb_aprobador := null; new.vb_por := null; new.vb_at := null; new.vb_nota := null;
  else
    new.company_id := old.company_id; new.xima_id := old.xima_id; new.created_by := old.created_by; new.created_at := old.created_at;
    if current_setting('obra.decision', true) is distinct from 'si' then
      new.estado := old.estado; new.validado := old.validado; new.validada_por := old.validada_por; new.validada_at := old.validada_at;
      new.envios := old.envios; new.enviada_at := old.enviada_at; new.pagada_at := old.pagada_at; new.sharepoint_at := old.sharepoint_at;
      new.fecha_pago_cambios := old.fecha_pago_cambios; new.archivo := old.archivo;
      new.vb_estado := old.vb_estado; new.vb_aprobacion := old.vb_aprobacion; new.vb_aprobador := old.vb_aprobador;
      new.vb_por := old.vb_por; new.vb_at := old.vb_at; new.vb_nota := old.vb_nota;
      if old.estado <> 'recibida' then new.importe := old.importe; new.proveedor := old.proveedor; new.numero := old.numero; end if;
      if old.vb_estado in ('pedida', 'aprobada') and (new.importe, new.proveedor) is distinct from (old.importe, old.proveedor) then
        update public.obra_aprobaciones set estado = 'rechazada', nota = 'Factura cambiada después de pedir el visto bueno', decidida_at = now()
         where id = old.vb_aprobacion and estado = 'pedida';
        new.vb_estado := null; new.vb_aprobacion := null; new.vb_aprobador := null; new.vb_por := null; new.vb_at := null;
        new.vb_nota := 'Cambiada después de pedir el visto bueno: hay que pedirlo otra vez';
      end if;
      if new.fecha_pago is distinct from old.fecha_pago then
        new.fecha_pago_cambios := old.fecha_pago_cambios || jsonb_build_array(jsonb_build_object(
          'de', old.fecha_pago, 'a', new.fecha_pago, 'por', public.app_usuario_actual(), 'at', now(),
          'motivo', nullif(current_setting('obra.motivo', true), '')));
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---------- pedir el visto bueno de una factura ----------
create or replace function public.obra_fac_pedir_vb(p_id bigint, p_aprobador text, p_comentario text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  yo text := public.app_usuario_actual(); emp text := public.app_empresa_actual();
  apr text := lower(nullif(trim(p_aprobador), '')); f obra_facturas; nom text; v_id bigint; txt text;
begin
  if not public.xima_puede() then raise exception 'Sin permiso en Xima'; end if;
  select * into f from obra_facturas where id = p_id and company_id = emp for update;
  if f.id is null then raise exception 'Factura no encontrada'; end if;
  if f.estado <> 'recibida' then raise exception 'Esta factura ya tiene el visto bueno'; end if;
  if f.vb_estado = 'pedida' then raise exception 'Ya está pedido a %', public.obra_nombre(f.vb_aprobador); end if;
  if apr is null then apr := lower((select supervisor from members where lower(email) = yo limit 1)); end if;
  if apr is null then raise exception 'No tienes supervisor: elige quién lo aprueba'; end if;
  if apr = yo and (select supervisor from members where lower(email) = yo limit 1) is not null then
    raise exception 'Tienes supervisor: pídeselo a él o a otra persona'; end if;
  if not exists (select 1 from members where lower(email) = apr and company_id is not distinct from emp) then
    raise exception 'Esa persona no es de la empresa'; end if;
  nom := coalesce((select data->>'nombre' from xima_docs where company_id = emp and col = 'projects' and id = f.xima_id), 'Obra');
  insert into obra_aprobaciones (company_id, xima_id, proyecto, alcance, subcontratas, importe, aprobador, pedida_por, comentario, factura_id)
  values (emp, f.xima_id, nom, 'factura', '{}', f.importe, apr, yo, nullif(trim(p_comentario), ''), f.id) returning id into v_id;
  perform set_config('obra.decision', 'si', true);
  update obra_facturas set vb_estado = 'pedida', vb_aprobacion = v_id, vb_aprobador = apr, vb_por = null, vb_at = null, vb_nota = null
   where id = f.id returning * into f;
  perform set_config('obra.decision', '', true);
  perform public.obra_fac_apuntar(f, 'factura.vb_pedido', jsonb_build_object('aprobacion', v_id, 'aprobador', apr,
          'aprobador_nombre', public.obra_nombre(apr), 'comentario', p_comentario));
  txt := case f.tipo when 'certificacion' then 'Certificación' else 'Factura' end || coalesce(' ' || f.numero, '') || ' · ' || f.proveedor;
  perform public.aviso_crear(apr, 'peticion', 'Te piden el visto bueno de una ' || case f.tipo when 'certificacion' then 'certificación' else 'factura' end,
    nom || ' · ' || txt || ' · ' || coalesce(public.aviso_eur(f.importe), ''), 'obra-aprobar.html?id=' || v_id,
    case when apr = yo then 'synqalia' else yo end, null, null, emp);
  return v_id;
end $$;

-- ---------- decidir: también facturas ----------
create or replace function public.obra_decidir_aprobacion(p_id bigint, p_decision text, p_nota text, p_pasar_a text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  yo text := public.app_usuario_actual(); emp text := public.app_empresa_actual();
  a obra_aprobaciones%rowtype; nuevo text; tit text; est_sub text; f obra_facturas; que text;
begin
  select * into a from obra_aprobaciones where id = p_id and company_id = emp for update;
  if a.id is null then raise exception 'No existe'; end if;
  if a.estado <> 'pedida' then raise exception 'Ya está decidida'; end if;
  if lower(a.aprobador) <> yo and not public.app_es_admin_empresa() then raise exception 'No te corresponde decidir'; end if;
  que := case a.alcance when 'factura' then 'el visto bueno de una factura' else 'aprobar un presupuesto de obra' end;
  if p_decision = 'pasar' then
    nuevo := lower(nullif(trim(p_pasar_a), ''));
    if nuevo is null or nuevo = lower(a.aprobador) or not exists (select 1 from members where lower(email) = nuevo and company_id is not distinct from emp) then
      raise exception 'Elige otra persona de la empresa'; end if;
    update obra_aprobaciones set aprobador = nuevo,
      historial = historial || jsonb_build_array(jsonb_build_object('at', now(), 'de', a.aprobador, 'a', nuevo, 'por', yo, 'nota', p_nota))
     where id = p_id;
    if a.factura_id is not null then
      perform set_config('obra.decision', 'si', true);
      update obra_facturas set vb_aprobador = nuevo where id = a.factura_id;
      perform set_config('obra.decision', '', true);
    end if;
    insert into obra_registro (company_id, xima_id, accion, detalle, actor)
    values (emp, a.xima_id, 'aprobacion.pasada', jsonb_build_object('aprobacion', p_id, 'alcance', a.alcance, 'de', public.obra_nombre(a.aprobador), 'a', public.obra_nombre(nuevo), 'nota', p_nota, 'importe', a.importe), yo);
    perform public.aviso_crear(nuevo, 'peticion', 'Te piden ' || que,
      a.proyecto || ' · ' || coalesce(public.aviso_eur(a.importe), '') || ' · te lo pasa ' || public.obra_nombre(yo), 'obra-aprobar.html?id=' || p_id, yo, null, null, emp);
    perform public.aviso_crear(a.pedida_por, 'decision', 'Aprobación pasada a ' || public.obra_nombre(nuevo),
      a.proyecto || coalesce(' · «' || nullif(p_nota, '') || '»', ''), 'xima.html#proyecto-' || a.xima_id, yo, null, null, emp);
    return;
  end if;
  if a.alcance = 'factura' and p_decision = 'otra_oferta' then p_decision := 'rechazada'; end if;
  if p_decision not in ('aprobada', 'otra_oferta', 'rechazada') then raise exception 'Decisión no válida'; end if;
  update obra_aprobaciones set estado = p_decision, nota = nullif(trim(p_nota), ''), decidida_por = yo, decidida_at = now() where id = p_id;
  if a.alcance = 'factura' then
    perform set_config('obra.decision', 'si', true);
    update obra_facturas set vb_estado = p_decision, vb_por = yo, vb_at = now(), vb_nota = nullif(trim(p_nota), '')
     where id = a.factura_id and vb_aprobacion = p_id returning * into f;
    perform set_config('obra.decision', '', true);
    if f.id is not null then
      perform public.obra_fac_apuntar(f, case p_decision when 'aprobada' then 'factura.vb_aprobado' else 'factura.vb_rechazado' end,
              jsonb_build_object('aprobacion', p_id, 'nota', p_nota, 'pedida_por', public.obra_nombre(a.pedida_por)));
    end if;
    tit := case p_decision when 'aprobada' then 'Visto bueno dado: ya puedes pasarla a pago' else 'Visto bueno denegado' end;
  else
    est_sub := p_decision;
    perform set_config('obra.decision', 'si', true);
    update obra_subcontratas set estado = est_sub where id = any(a.subcontratas) and company_id = emp and estado = 'pedida';
    perform set_config('obra.decision', '', true);
    insert into obra_registro (company_id, xima_id, accion, detalle, actor)
    values (emp, a.xima_id, 'aprobacion.' || p_decision, jsonb_build_object('aprobacion', p_id, 'alcance', a.alcance, 'importe', a.importe, 'nota', p_nota, 'pedida_por', public.obra_nombre(a.pedida_por)), yo);
    tit := case p_decision when 'aprobada' then 'Presupuesto de obra aprobado' when 'otra_oferta' then 'Piden otra oferta' else 'Presupuesto de obra rechazado' end;
  end if;
  insert into audit_log (company_id, owner, accion, detalle)
  values (emp, auth.uid(), 'obra.aprobacion.' || p_decision, jsonb_build_object('id', p_id, 'alcance', a.alcance, 'factura', a.factura_id, 'xima_id', a.xima_id, 'importe', a.importe, 'por', yo));
  perform public.aviso_crear(a.pedida_por, 'decision', tit,
    a.proyecto || ' · ' || coalesce(public.aviso_eur(a.importe), '') || coalesce(' · «' || nullif(p_nota, '') || '»', ''),
    'xima.html#proyecto-' || a.xima_id, case when lower(a.pedida_por) = yo then 'synqalia' else yo end, null, null, emp);
end $$;

-- ---------- ver: con los datos de la factura ----------
create or replace function public.obra_aprobacion_ver(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a obra_aprobaciones%rowtype; emp text := public.app_empresa_actual(); yo text := public.app_usuario_actual(); f obra_facturas;
begin
  select * into a from obra_aprobaciones where id = p_id and company_id = emp;
  if a.id is null then return null; end if;
  if not (public.xima_puede() or lower(a.aprobador) = yo or lower(a.pedida_por) = yo) then return null; end if;
  if a.factura_id is not null then select * into f from obra_facturas where id = a.factura_id; end if;
  return to_jsonb(a) || jsonb_build_object(
    'aprobador_nombre', public.obra_nombre(a.aprobador), 'pedida_por_nombre', public.obra_nombre(a.pedida_por),
    'decidida_por_nombre', case when a.decidida_por is not null then public.obra_nombre(a.decidida_por) end,
    'puedo_decidir', a.estado = 'pedida' and (lower(a.aprobador) = yo or public.app_es_admin_empresa()),
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'capitulo', s.capitulo, 'proveedor', s.proveedor, 'importe', s.importe, 'archivos', s.archivos, 'plan', s.plan, 'notas', s.notas) order by s.capitulo)
                         from obra_subcontratas s where s.id = any(a.subcontratas)), '[]'::jsonb),
    'factura', case when f.id is not null then jsonb_build_object('id', f.id, 'tipo', f.tipo, 'numero', f.numero, 'proveedor', f.proveedor,
                 'importe', f.importe, 'fecha_factura', f.fecha_factura, 'fecha_pago', f.fecha_pago, 'archivo', f.archivo, 'notas', f.notas,
                 'presupuesto', (select s.importe from obra_subcontratas s where s.id = f.subcontrata_id),
                 'capitulo', (select s.capitulo from obra_subcontratas s where s.id = f.subcontrata_id),
                 'facturado_antes', (select coalesce(sum(x.importe), 0) from obra_facturas x where x.company_id = emp and x.xima_id = f.xima_id
                                       and x.id <> f.id and f.subcontrata_id is not null and x.subcontrata_id = f.subcontrata_id)) end,
    'proyecto_total', (select sum(importe) from obra_subcontratas where company_id = emp and xima_id = a.xima_id and elegida),
    'proyecto_aprobado', (select sum(importe) from obra_subcontratas where company_id = emp and xima_id = a.xima_id and elegida and estado = 'aprobada'),
    'proyecto_facturado', (select coalesce(sum(importe), 0) from obra_facturas where company_id = emp and xima_id = a.xima_id),
    'personas', (select jsonb_agg(jsonb_build_object('email', lower(email), 'nombre', name) order by name) from members where company_id is not distinct from emp and coalesce(activated, true)));
end $$;

-- ---------- validar: no si está pendiente del visto bueno de otro ----------
create or replace function public.obra_fac_validar(p_id bigint, p_validado text)
returns void language plpgsql security definer set search_path = public as $$
declare f obra_facturas;
begin
  if not public.xima_puede() then raise exception 'Sin permiso de Xima'; end if;
  select * into f from obra_facturas where id = p_id and company_id = public.app_empresa_actual() for update;
  if f.id is null then raise exception 'Factura no encontrada'; end if;
  if f.estado <> 'recibida' then raise exception 'Esta factura ya tiene el visto bueno'; end if;
  if f.vb_estado = 'pedida' then raise exception 'Está pendiente del visto bueno de %', public.obra_nombre(f.vb_aprobador); end if;
  if p_validado not like 'sq:obras/' || f.company_id || '/' || f.xima_id || '/%' then raise exception 'Archivo no válido'; end if;
  perform set_config('obra.decision', 'si', true);
  update obra_facturas set estado = 'validada', validado = p_validado, validada_por = public.app_usuario_actual(), validada_at = now()
   where id = f.id returning * into f;
  perform set_config('obra.decision', '', true);
  perform public.obra_fac_apuntar(f, 'factura.visto_bueno', case when f.vb_estado = 'aprobada'
          then jsonb_build_object('vb_de', public.obra_nombre(f.vb_por)) else '{}'::jsonb end);
end $$;

-- ---------- pendientes de decidir (campana): también facturas ----------
create or replace function public.mis_pendientes() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'tipo', 'obra_aprobacion', 'id', a.id,
           'titulo', case a.alcance when 'factura' then 'Visto bueno de factura' else 'Aprobar presupuesto de obra' end,
           'texto', a.proyecto || ' · ' || case a.alcance when 'obra' then 'obra completa' when 'factura' then coalesce((select proveedor from obra_facturas where id = a.factura_id), 'factura') else 'partida' end || ' · ' || coalesce(public.aviso_eur(a.importe), ''),
           'de', public.obra_nombre(a.pedida_por), 'desde', a.created_at,
           'enlace', 'obra-aprobar.html?id=' || a.id) order by a.created_at), '[]'::jsonb)
    from obra_aprobaciones a
   where a.company_id = public.app_empresa_actual() and a.estado = 'pedida' and lower(a.aprobador) = public.app_usuario_actual()
$$;

revoke all on function public.obra_fac_pedir_vb(bigint, text, text) from public, anon;
grant execute on function public.obra_fac_pedir_vb(bigint, text, text) to authenticated;
