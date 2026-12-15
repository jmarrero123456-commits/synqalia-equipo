-- Xima · Control de obra (fase 2, parte 4): facturas y certificaciones con visto bueno — 16/12/2026
-- La factura (PDF) se sube a la obra en Xima con su fecha de pago acordada (obligatoria). «Visto bueno y pasar a pago»
-- genera en el navegador un PDF nuevo sellado («…_validado.pdf», el original no se toca) y prepara el borrador de Outlook
-- para facturas@ con ese PDF. Reenviar = reclamación. La copia en la carpeta de SharePoint del local se hace a mano
-- (descargar y arrastrar) y se apunta. Todo en obra_registro y audit_log.
-- PostgreSQL estándar. company_id + RLS; los pasos de estado solo por funciones (security definer).

create table if not exists public.obra_facturas (
  id             bigint generated always as identity primary key,
  company_id     text not null default public.app_empresa_actual(),
  xima_id        text not null,
  subcontrata_id bigint references public.obra_subcontratas(id) on delete set null,
  proveedor      text not null,
  tipo           text not null default 'factura' check (tipo in ('factura', 'certificacion')),
  numero         text,
  fecha_factura  date,
  importe        numeric(14,2) not null default 0 check (importe >= 0),   -- total a pagar
  fecha_pago     date not null,                                           -- fecha de pago acordada
  fecha_pago_cambios jsonb not null default '[]'::jsonb,                  -- [{de, a, motivo, por, at}]
  archivo        text not null,                                           -- original (sq:obras/…)
  validado       text,                                                    -- PDF sellado (sq:obras/…_validado.pdf)
  estado         text not null default 'recibida'
                 check (estado in ('recibida', 'validada', 'enviada', 'pagada')),
  validada_por   text,
  validada_at    timestamptz,
  para           text,
  cc             text,
  envios         jsonb not null default '[]'::jsonb,                      -- [{tipo: envio|reenvio, draft, weblink, creado, enviado, por}]
  enviada_at     timestamptz,
  pagada_at      date,
  sharepoint_at  timestamptz,
  notas          text,
  created_by     text default public.app_usuario_actual(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists obra_fac_proyecto_idx on public.obra_facturas (company_id, xima_id);

alter table public.obra_facturas enable row level security;
drop policy if exists obra_fac_todo on public.obra_facturas;
create policy obra_fac_todo on public.obra_facturas for all
  using (company_id = public.app_empresa_actual() and public.xima_puede())
  with check (company_id = public.app_empresa_actual() and public.xima_puede());
grant select, insert, update, delete on public.obra_facturas to authenticated;

-- ---------- apuntar en registro y auditoría ----------
create or replace function public.obra_fac_apuntar(f public.obra_facturas, p_accion text, p_extra jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  d := jsonb_build_object('factura', f.id, 'subcontrata', f.subcontrata_id, 'proveedor', f.proveedor, 'tipo', f.tipo,
                          'numero', f.numero, 'importe', f.importe, 'fecha_pago', f.fecha_pago) || coalesce(p_extra, '{}'::jsonb);
  insert into obra_registro (company_id, xima_id, accion, detalle, actor)
  values (f.company_id, f.xima_id, p_accion, d, public.app_usuario_actual());
  insert into audit_log (company_id, owner, accion, detalle)
  values (f.company_id, auth.uid(), 'obra.' || p_accion, d || jsonb_build_object('xima_id', f.xima_id, 'por', public.app_usuario_actual()));
end $$;
revoke execute on function public.obra_fac_apuntar(public.obra_facturas, text, jsonb) from public, anon, authenticated;

-- ---------- alta, cambios y baja: los campos de estado solo los cambian las funciones; la fecha de pago deja rastro ----------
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
  else
    new.company_id := old.company_id; new.xima_id := old.xima_id; new.created_by := old.created_by; new.created_at := old.created_at;
    if current_setting('obra.decision', true) is distinct from 'si' then
      new.estado := old.estado; new.validado := old.validado; new.validada_por := old.validada_por; new.validada_at := old.validada_at;
      new.envios := old.envios; new.enviada_at := old.enviada_at; new.pagada_at := old.pagada_at; new.sharepoint_at := old.sharepoint_at;
      new.fecha_pago_cambios := old.fecha_pago_cambios; new.archivo := old.archivo;
      -- con el visto bueno dado, el importe y el proveedor ya no se cambian (se sube otra factura)
      if old.estado <> 'recibida' then new.importe := old.importe; new.proveedor := old.proveedor; new.numero := old.numero; end if;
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
drop trigger if exists obra_fac_touch on public.obra_facturas;
create trigger obra_fac_touch before insert or update on public.obra_facturas
  for each row execute function public.obra_fac_touch();

create or replace function public.obra_fac_registrar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('obra.decision', true) = 'si' then return null; end if; -- lo apunta la función que lo cambia
  if tg_op = 'INSERT' then perform public.obra_fac_apuntar(new, 'factura.alta');
  elsif tg_op = 'DELETE' then
    if old.estado <> 'recibida' then raise exception 'Con el visto bueno dado no se puede quitar'; end if;
    perform public.obra_fac_apuntar(old, 'factura.baja');
  elsif new.fecha_pago is distinct from old.fecha_pago then
    perform public.obra_fac_apuntar(new, 'factura.fecha_pago', jsonb_build_object('de', old.fecha_pago, 'a', new.fecha_pago,
            'motivo', nullif(current_setting('obra.motivo', true), '')));
  elsif (new.importe, new.proveedor, new.numero, new.fecha_factura, new.tipo, new.notas, new.subcontrata_id)
        is distinct from (old.importe, old.proveedor, old.numero, old.fecha_factura, old.tipo, old.notas, old.subcontrata_id) then
    perform public.obra_fac_apuntar(new, 'factura.cambio');
  end if;
  return null;
end $$;
drop trigger if exists obra_fac_registrar on public.obra_facturas;
create trigger obra_fac_registrar after insert or update or delete on public.obra_facturas
  for each row execute function public.obra_fac_registrar();
-- el borrado se comprueba antes de borrar
create or replace function public.obra_fac_no_borrar() returns trigger
language plpgsql as $$
begin
  if old.estado <> 'recibida' then raise exception 'Con el visto bueno dado no se puede quitar'; end if;
  return old;
end $$;
drop trigger if exists obra_fac_no_borrar on public.obra_facturas;
create trigger obra_fac_no_borrar before delete on public.obra_facturas
  for each row execute function public.obra_fac_no_borrar();

-- ---------- cambiar la fecha de pago con motivo ----------
create or replace function public.obra_fac_fecha_pago(p_id bigint, p_fecha date, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.xima_puede() then raise exception 'Sin permiso de Xima'; end if;
  if p_fecha is null then raise exception 'Falta la fecha de pago acordada'; end if;
  perform set_config('obra.motivo', coalesce(p_motivo, ''), true);
  update obra_facturas set fecha_pago = p_fecha where id = p_id and company_id = public.app_empresa_actual();
  if not found then raise exception 'Factura no encontrada'; end if;
  perform set_config('obra.motivo', '', true);
end $$;

-- ---------- visto bueno: guarda el PDF sellado ----------
create or replace function public.obra_fac_validar(p_id bigint, p_validado text)
returns void language plpgsql security definer set search_path = public as $$
declare f obra_facturas;
begin
  if not public.xima_puede() then raise exception 'Sin permiso de Xima'; end if;
  select * into f from obra_facturas where id = p_id and company_id = public.app_empresa_actual() for update;
  if not found then raise exception 'Factura no encontrada'; end if;
  if f.estado <> 'recibida' then raise exception 'Esta factura ya tiene el visto bueno'; end if;
  if p_validado not like 'sq:obras/' || f.company_id || '/' || f.xima_id || '/%' then raise exception 'Archivo no válido'; end if;
  perform set_config('obra.decision', 'si', true);
  update obra_facturas set estado = 'validada', validado = p_validado, validada_por = public.app_usuario_actual(), validada_at = now()
   where id = f.id returning * into f;
  perform set_config('obra.decision', '', true);
  perform public.obra_fac_apuntar(f, 'factura.visto_bueno');
end $$;

-- ---------- borrador en Outlook (envío a facturas@ o reenvío) ----------
create or replace function public.obra_fac_borrador(p_id bigint, p_tipo text, p_draft text, p_weblink text, p_para text, p_cc text)
returns void language plpgsql security definer set search_path = public as $$
declare f obra_facturas;
begin
  if not public.xima_puede() then raise exception 'Sin permiso de Xima'; end if;
  if p_tipo not in ('envio', 'reenvio') then raise exception 'Tipo no válido'; end if;
  perform set_config('obra.decision', 'si', true);
  update obra_facturas
     set envios = envios || jsonb_build_array(jsonb_build_object('tipo', p_tipo, 'draft', p_draft, 'weblink', p_weblink,
                                                                'creado', now(), 'por', public.app_usuario_actual())),
         para = coalesce(nullif(trim(p_para), ''), para), cc = coalesce(nullif(trim(p_cc), ''), cc)
   where id = p_id and company_id = public.app_empresa_actual() and estado <> 'recibida'
  returning * into f;
  perform set_config('obra.decision', '', true);
  if f.id is null then raise exception 'Factura no encontrada o sin visto bueno'; end if;  -- (FOUND lo cambia el perform)
  perform public.obra_fac_apuntar(f, case p_tipo when 'reenvio' then 'factura.reenvio_preparado' else 'factura.borrador' end);
end $$;

-- ---------- enviada a facturas@ (detectada en Outlook o marcada a mano) ----------
create or replace function public.obra_fac_enviada(p_id bigint, p_draft text, p_fecha timestamptz, p_tipo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare f obra_facturas; e jsonb; i int; tipo text; out jsonb := '[]'::jsonb; hecho boolean := false;
begin
  if not public.xima_puede() then raise exception 'Sin permiso de Xima'; end if;
  select * into f from obra_facturas where id = p_id and company_id = public.app_empresa_actual() for update;
  if not found then raise exception 'Factura no encontrada'; end if;
  if f.estado = 'recibida' then raise exception 'Falta el visto bueno'; end if;
  for i in 0 .. jsonb_array_length(f.envios) - 1 loop
    e := f.envios -> i;
    if not hecho and p_draft is not null and e->>'draft' = p_draft then
      if e ? 'enviado' then return; end if;
      e := e || jsonb_build_object('enviado', coalesce(p_fecha, now()));
      tipo := e->>'tipo'; hecho := true;
    end if;
    out := out || jsonb_build_array(e);
  end loop;
  if not hecho then
    tipo := case when p_tipo = 'reenvio' or f.enviada_at is not null then 'reenvio' else 'envio' end;
    out := out || jsonb_build_array(jsonb_build_object('tipo', tipo, 'enviado', coalesce(p_fecha, now()), 'manual', true,
                                                       'por', public.app_usuario_actual()));
  end if;
  perform set_config('obra.decision', 'si', true);
  update obra_facturas
     set envios = out, estado = case when estado = 'pagada' then estado else 'enviada' end,
         enviada_at = coalesce(enviada_at, coalesce(p_fecha, now()))
   where id = f.id returning * into f;
  perform set_config('obra.decision', '', true);
  perform public.obra_fac_apuntar(f, case tipo when 'reenvio' then 'factura.reenviada' else 'factura.enviada' end,
                                  jsonb_build_object('fecha', coalesce(p_fecha, now()), 'manual', p_draft is null));
end $$;

-- ---------- pagada / copiada en SharePoint ----------
create or replace function public.obra_fac_marcar(p_id bigint, p_que text, p_fecha date default null)
returns void language plpgsql security definer set search_path = public as $$
declare f obra_facturas;
begin
  if not public.xima_puede() then raise exception 'Sin permiso de Xima'; end if;
  if p_que not in ('pagada', 'sharepoint') then raise exception 'Acción no válida'; end if;
  perform set_config('obra.decision', 'si', true);
  if p_que = 'pagada' then
    update obra_facturas set estado = 'pagada', pagada_at = coalesce(p_fecha, current_date)
     where id = p_id and company_id = public.app_empresa_actual() and estado <> 'recibida' returning * into f;
  else
    update obra_facturas set sharepoint_at = now()
     where id = p_id and company_id = public.app_empresa_actual() and validado is not null returning * into f;
  end if;
  perform set_config('obra.decision', '', true);
  if f.id is null then raise exception 'Factura no encontrada o sin visto bueno'; end if;  -- (FOUND lo cambia el perform)
  perform public.obra_fac_apuntar(f, 'factura.' || p_que, case when p_que = 'pagada' then jsonb_build_object('fecha', f.pagada_at) else '{}'::jsonb end);
end $$;

grant execute on function public.obra_fac_fecha_pago(bigint, date, text) to authenticated;
grant execute on function public.obra_fac_validar(bigint, text) to authenticated;
grant execute on function public.obra_fac_borrador(bigint, text, text, text, text, text) to authenticated;
grant execute on function public.obra_fac_enviada(bigint, text, timestamptz, text) to authenticated;
grant execute on function public.obra_fac_marcar(bigint, text, date) to authenticated;
