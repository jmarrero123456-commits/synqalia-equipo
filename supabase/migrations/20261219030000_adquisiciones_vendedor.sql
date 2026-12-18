-- Adquisiciones · enlace del vendedor (19/12/2026, «sigue adelante» de Jaime).
-- El equipo crea un enlace privado (vendedor.html?t=…) y lo manda al vendedor en el correo de «Pedir al vendedor».
-- Con él, el vendedor ve SOLO los documentos que se le han pedido de esa adquisición, sube archivos y contesta las
-- preguntas. No ve notas internas ni descarga nada.
-- Seguridad:
--   · El token (32 bytes aleatorios) solo se enseña una vez; en la base se guarda su resumen SHA-256.
--   · Caduca a los 60 días y se puede anular. Cada uso queda registrado (ultimo_uso_at, usos) y en audit_log.
--   · El vendedor no tiene sesión de base de datos: la función «adquisiciones» (rol de servicio) llama a las
--     funciones adq_v_* con el token; ninguna está abierta a anon ni a authenticated.
--   · Los archivos van al bucket privado «equipo» (ruta <tablero>/<ficha>/vendedor-…) con enlaces de subida firmados.
-- PostgreSQL estándar (pgcrypto para los bytes aleatorios; sha256() es nativo desde PostgreSQL 11).

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.adq_enlaces (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  item_id       bigint not null references public.items(id) on delete cascade,
  hash          text not null unique,
  creado_por    text not null,
  caduca_at     timestamptz not null,
  anulado_at    timestamptz,
  ultimo_uso_at timestamptz,
  usos          int not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists adq_enlaces_item_idx on public.adq_enlaces (company_id, item_id);
alter table public.adq_enlaces enable row level security;
drop policy if exists adq_enl_ver on public.adq_enlaces;
create policy adq_enl_ver on public.adq_enlaces for select to authenticated
  using (company_id = public.app_empresa_actual() and item_id in (select public.adq_mis_fichas()));
revoke all on public.adq_enlaces from anon;
revoke all on public.adq_enlaces from authenticated;
grant select (id, company_id, item_id, creado_por, caduca_at, anulado_at, ultimo_uso_at, usos, created_at) on public.adq_enlaces to authenticated;

create or replace function public.adq_hash(p_token text) returns text
language sql immutable as $$ select encode(sha256(convert_to('adq:' || coalesce(p_token, ''), 'UTF8')), 'hex') $$;

-- ============ equipo ============
-- Crea un enlace y devuelve el token (solo esta vez).
create or replace function public.adq_enlace_crear(p_item bigint, p_dias int default 60) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare it items; tok text;
begin
  it := public.adq_ficha_ok(p_item);
  tok := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into adq_enlaces (company_id, item_id, hash, creado_por, caduca_at)
  values (public.app_empresa_actual(), it.id, public.adq_hash(tok), public.app_usuario_actual(),
          now() + make_interval(days => greatest(1, least(coalesce(p_dias, 60), 180))));
  perform public.adq_audit('adquisicion.enlace_crear', jsonb_build_object('item', it.id));
  return tok;
end $$;

create or replace function public.adq_enlace_anular(p_item bigint) returns int
language plpgsql security definer set search_path = public as $$
declare it items; n int;
begin
  it := public.adq_ficha_ok(p_item);
  update adq_enlaces set anulado_at = now() where item_id = it.id and anulado_at is null and company_id = public.app_empresa_actual();
  get diagnostics n = row_count;
  perform public.adq_audit('adquisicion.enlace_anular', jsonb_build_object('item', it.id, 'enlaces', n));
  return n;
end $$;
do $$ begin
  revoke all on function public.adq_enlace_crear(bigint, int) from public, anon;
  grant execute on function public.adq_enlace_crear(bigint, int) to authenticated;
  revoke all on function public.adq_enlace_anular(bigint) from public, anon;
  grant execute on function public.adq_enlace_anular(bigint) to authenticated;
end $$;

-- ============ vendedor (solo rol de servicio) ============
create or replace function public.adq_v_enlace(p_token text) returns adq_enlaces
language plpgsql security definer set search_path = public as $$
declare e adq_enlaces;
begin
  select * into e from adq_enlaces where hash = public.adq_hash(p_token);
  if e.id is null or e.anulado_at is not null or e.caduca_at < now() then raise exception 'Enlace no válido o caducado'; end if;
  update adq_enlaces set ultimo_uso_at = now(), usos = usos + 1 where id = e.id;
  return e;
end $$;

-- Lo que ve el vendedor: nombre de la operación y las líneas pedidas (sin notas internas).
create or replace function public.adq_v_ver(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e adq_enlaces; it items;
begin
  e := public.adq_v_enlace(p_token);
  select * into it from items where id = e.item_id;
  return jsonb_build_object(
    'operacion', coalesce(nullif(it.data->>'titulo', ''), it.name),
    'vendedor', it.data->>'vendedor_nombre',
    'caduca', e.caduca_at::date,
    'docs', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'area', d.area, 'bloque', d.bloque, 'texto', d.texto, 'tipo', d.tipo, 'plazo', d.plazo,
        'estado', case when d.estado = 'pedido' then 'pendiente' when d.estado = 'incidencia' then 'corregir' else 'recibido' end,
        'respuesta', d.respuesta,
        'archivos', coalesce((select jsonb_agg(regexp_replace(a, '^.*/vendedor-\d+-', '')) from unnest(d.archivos) a where a ~ '/vendedor-\d+-'), '[]'::jsonb)
      ) order by d.area, d.orden, d.id)
      from adq_docs d where d.item_id = e.item_id and d.company_id = e.company_id
       and (d.estado in ('pedido', 'incidencia') or (d.estado in ('recibido', 'revisado') and d.pedido_at is not null))), '[]'::jsonb));
end $$;

-- Ruta donde subir (la usa la función antes de pedir el enlace de subida firmado).
create or replace function public.adq_v_ruta(p_token text, p_doc bigint) returns text
language plpgsql security definer set search_path = public as $$
declare e adq_enlaces; it items; d adq_docs;
begin
  e := public.adq_v_enlace(p_token);
  select * into d from adq_docs where id = p_doc and item_id = e.item_id and company_id = e.company_id;
  if d.id is null or d.estado not in ('pedido', 'incidencia', 'recibido', 'revisado') or d.pedido_at is null then raise exception 'Documento no pedido'; end if;
  if coalesce(array_length(d.archivos, 1), 0) >= 20 then raise exception 'Demasiados archivos en este documento'; end if;
  select * into it from items where id = e.item_id;
  return it.board_id || '/' || it.id || '/vendedor-' || (extract(epoch from clock_timestamp()) * 1000)::bigint || '-';
end $$;

-- Aviso al responsable, como mucho uno por día y motivo.
create or replace function public.adq_v_avisar(e adq_enlaces, p_clave text, p_titulo text, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare it items; dest text;
begin
  if exists (select 1 from adq_recordatorios where item_id = e.item_id and clave = p_clave and dia = current_date) then return; end if;
  insert into adq_recordatorios (item_id, clave) values (e.item_id, p_clave);
  select * into it from items where id = e.item_id;
  dest := lower(coalesce(nullif(it.data->>'adq_responsable', ''), e.creado_por));
  perform public.aviso_crear(dest, 'tablero', p_titulo || ' · ' || coalesce(nullif(it.data->>'titulo', ''), it.name), p_texto,
    './?z=equipo&item=' || it.id || '&tab=adq#board-' || it.board_id, 'vendedor', it.id, it.board_id, e.company_id);
end $$;

-- Archivo ya subido: se añade a la línea y pasa a «recibido».
create or replace function public.adq_v_adjuntar(p_token text, p_doc bigint, p_ref text) returns void
language plpgsql security definer set search_path = public as $$
declare e adq_enlaces; d adq_docs; it items;
begin
  e := public.adq_v_enlace(p_token);
  select * into d from adq_docs where id = p_doc and item_id = e.item_id and company_id = e.company_id for update;
  if d.id is null or d.pedido_at is null then raise exception 'Documento no pedido'; end if;
  select * into it from items where id = e.item_id;
  if p_ref not like 'sq:equipo/' || it.board_id || '/' || it.id || '/vendedor-%' then raise exception 'Archivo no válido'; end if;
  update adq_docs set archivos = array_append(archivos, p_ref),
         estado = case when estado in ('pedido', 'incidencia') then 'recibido' else estado end,
         recibido_at = coalesce(recibido_at, current_date), updated_at = now(), updated_by = 'vendedor'
   where id = d.id;
  insert into audit_log (company_id, accion, detalle)
  values (e.company_id, 'adquisicion.vendedor_subida', jsonb_build_object('item', e.item_id, 'doc', d.id, 'enlace', e.id, 'archivo', p_ref));
  perform public.adq_v_avisar(e, 'vendedor', 'El vendedor ha enviado documentos', 'Revisa la pestaña Adquisición: hay documentos nuevos del vendedor.');
end $$;

-- Respuesta a una pregunta.
create or replace function public.adq_v_responder(p_token text, p_doc bigint, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare e adq_enlaces; d adq_docs;
begin
  e := public.adq_v_enlace(p_token);
  if coalesce(trim(p_texto), '') = '' then raise exception 'Escriba la respuesta'; end if;
  select * into d from adq_docs where id = p_doc and item_id = e.item_id and company_id = e.company_id for update;
  if d.id is null or d.pedido_at is null then raise exception 'Pregunta no pedida'; end if;
  update adq_docs set respuesta = left(trim(p_texto), 4000),
         estado = case when estado in ('pedido', 'incidencia') then 'recibido' else estado end,
         recibido_at = coalesce(recibido_at, current_date), updated_at = now(), updated_by = 'vendedor'
   where id = d.id;
  insert into audit_log (company_id, accion, detalle)
  values (e.company_id, 'adquisicion.vendedor_respuesta', jsonb_build_object('item', e.item_id, 'doc', d.id, 'enlace', e.id));
  perform public.adq_v_avisar(e, 'vendedor', 'El vendedor ha enviado documentos', 'Revisa la pestaña Adquisición: hay respuestas o documentos nuevos del vendedor.');
end $$;

do $$ declare f text; begin
  foreach f in array array['adq_v_enlace(text)', 'adq_v_ver(text)', 'adq_v_ruta(text,bigint)', 'adq_v_avisar(adq_enlaces,text,text,text)',
    'adq_v_adjuntar(text,bigint,text)', 'adq_v_responder(text,bigint,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
