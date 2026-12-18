-- Adquisiciones de Expansión (18/12/2026, petición de Jaime).
-- Una adquisición es una operación de Operaciones 26 con Tipo «Adquisición», colgada del local (data.local_id).
-- Aquí vive lo que le falta a la ficha:
--   · adq_plantilla: la lista estándar de documentos y preguntas que se piden al vendedor (financiera, legal, laboral).
--   · adq_docs: la lista de cada adquisición (copia de la plantilla al empezar, editable), con estado, fechas y archivos.
--   · adq_interacciones: llamadas, reuniones, correos, ofertas y contraofertas con el vendedor, con su siguiente paso.
--   · adq_recordatorios: qué avisos diarios ya se dieron (documentos vencidos, días sin contacto), para no repetirlos.
-- El orden de trabajo (data.adq_orden), el responsable (data.adq_responsable) y los datos del vendedor
-- (data.vendedor_*) van en la propia ficha.
--
-- Seguridad: cada fila lleva company_id. Ver y cambiar = poder ver el tablero de la ficha (mis_tableros) y ser de la
-- misma empresa; las funciones adq_* lo comprueban además de las reglas RLS. Los archivos van por lib/storage
-- (bucket privado «equipo», ruta <tablero>/<ficha>/…, enlaces firmados que caducan). Todo cambio queda en audit_log.
-- PostgreSQL estándar; pg_cron solo para lanzar el repaso diario (en otro servidor, cualquier planificador).

-- ============ tablas ============
create table if not exists public.adq_plantilla (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  area        text not null check (area in ('Financiera', 'Legal', 'Laboral', 'Otros')),
  bloque      text not null,
  orden       int not null default 0,
  texto       text not null,
  tipo        text not null default 'documento' check (tipo in ('documento', 'pregunta')),
  prioritario boolean not null default false,
  quien       text,                     -- quién suele prepararlo (vendedor, gestoría, servicio de PRL…)
  formato     text,                     -- PDF, Excel, Texto
  activo      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists adq_plantilla_idx on public.adq_plantilla (company_id, area, orden);

create table if not exists public.adq_docs (
  id           bigint generated always as identity primary key,
  company_id   text not null,
  item_id      bigint not null references public.items(id) on delete cascade,
  plantilla_id bigint references public.adq_plantilla(id) on delete set null,
  area         text not null,
  bloque       text not null,
  orden        int not null default 0,
  texto        text not null,
  tipo         text not null default 'documento' check (tipo in ('documento', 'pregunta')),
  prioritario  boolean not null default false,
  quien        text,
  formato      text,
  estado       text not null default 'por_pedir'
               check (estado in ('por_pedir', 'pedido', 'recibido', 'revisado', 'incidencia', 'no_aplica')),
  pedido_at    date,
  plazo        date,
  recibido_at  date,
  archivos     text[] not null default '{}',   -- referencias sq:equipo/<tablero>/<ficha>/…
  respuesta    text,                           -- para las preguntas
  nota         text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by   text
);
create index if not exists adq_docs_item_idx on public.adq_docs (company_id, item_id, area, orden);

create table if not exists public.adq_interacciones (
  id               bigint generated always as identity primary key,
  company_id       text not null,
  item_id          bigint not null references public.items(id) on delete cascade,
  tipo             text not null check (tipo in ('llamada', 'reunion', 'visita', 'correo', 'whatsapp', 'oferta', 'contraoferta',
                                                 'documentos', 'nota')),
  fecha            timestamptz not null default now(),
  con              text,
  resumen          text not null,
  importe          numeric(14,2),             -- en ofertas y contraofertas
  siguiente        text,
  siguiente_fecha  date,
  siguiente_quien  text,
  autor            text not null,
  created_at       timestamptz not null default now()
);
create index if not exists adq_int_item_idx on public.adq_interacciones (company_id, item_id, fecha desc);

create table if not exists public.adq_recordatorios (
  item_id  bigint not null references public.items(id) on delete cascade,
  clave    text not null,
  dia      date not null default current_date,
  primary key (item_id, clave, dia)
);

-- ============ permisos ============
alter table public.adq_plantilla enable row level security;
alter table public.adq_docs enable row level security;
alter table public.adq_interacciones enable row level security;
alter table public.adq_recordatorios enable row level security;

-- Fichas que el usuario puede ver por su tablero (no por enlace: Obras ve la operación, no sus documentos).
create or replace function public.adq_mis_fichas() returns setof bigint
language sql stable security definer set search_path = public as $$
  select i.id from items i where i.parent_id is null and i.board_id in (select public.mis_tableros())
$$;
revoke all on function public.adq_mis_fichas() from public, anon;
grant execute on function public.adq_mis_fichas() to authenticated;

drop policy if exists adq_plantilla_ver on public.adq_plantilla;
create policy adq_plantilla_ver on public.adq_plantilla for select to authenticated using (company_id = public.app_empresa_actual());
drop policy if exists adq_docs_ver on public.adq_docs;
create policy adq_docs_ver on public.adq_docs for select to authenticated
  using (company_id = public.app_empresa_actual() and item_id in (select public.adq_mis_fichas()));
drop policy if exists adq_int_ver on public.adq_interacciones;
create policy adq_int_ver on public.adq_interacciones for select to authenticated
  using (company_id = public.app_empresa_actual() and item_id in (select public.adq_mis_fichas()));
revoke all on public.adq_plantilla, public.adq_docs, public.adq_interacciones, public.adq_recordatorios from anon;
revoke insert, update, delete on public.adq_plantilla, public.adq_docs, public.adq_interacciones from authenticated;
revoke all on public.adq_recordatorios from authenticated;
grant select on public.adq_plantilla, public.adq_docs, public.adq_interacciones to authenticated;

-- ============ utilidades ============
create or replace function public.adq_ficha_ok(p_item bigint) returns items
language plpgsql stable security definer set search_path = public as $$
declare it items;
begin
  if public.app_empresa_actual() is null then raise exception 'Sin empresa'; end if;
  select * into it from items where id = p_item and parent_id is null;
  if it.id is null or it.board_id not in (select public.mis_tableros()) then raise exception 'No tienes acceso a esta ficha'; end if;
  return it;
end $$;
revoke all on function public.adq_ficha_ok(bigint) from public, anon, authenticated;

create or replace function public.adq_audit(p_accion text, p_detalle jsonb) returns void
language sql security definer set search_path = public as $$
  insert into audit_log (company_id, owner, accion, detalle)
  values (coalesce(public.app_empresa_actual(), 'sistema'), auth.uid(), p_accion,
          coalesce(p_detalle, '{}'::jsonb) || jsonb_build_object('por', public.app_usuario_actual()))
$$;
revoke all on function public.adq_audit(text, jsonb) from public, anon, authenticated;

-- ============ funciones del equipo ============
-- Copia la plantilla activa a la ficha (solo las líneas que aún no tiene). Devuelve cuántas añadió.
create or replace function public.adq_iniciar(p_item bigint) returns int
language plpgsql security definer set search_path = public as $$
declare it items; emp text := public.app_empresa_actual(); n int;
begin
  it := public.adq_ficha_ok(p_item);
  insert into adq_docs (company_id, item_id, plantilla_id, area, bloque, orden, texto, tipo, prioritario, quien, formato, updated_by)
  select emp, it.id, p.id, p.area, p.bloque, p.orden, p.texto, p.tipo, p.prioritario, p.quien, p.formato, public.app_usuario_actual()
    from adq_plantilla p
   where p.company_id = emp and p.activo
     and not exists (select 1 from adq_docs d where d.item_id = it.id and d.plantilla_id = p.id);
  get diagnostics n = row_count;
  update items set data = data || jsonb_build_object('adq_iniciada', current_date)
                              || case when coalesce(data->>'adq_responsable', '') = '' then jsonb_build_object('adq_responsable', public.app_usuario_actual()) else '{}'::jsonb end,
                   updated_at = now(), updated_by = public.app_usuario_actual()
   where id = it.id;
  perform public.adq_audit('adquisicion.iniciar', jsonb_build_object('item', it.id, 'lineas', n));
  return n;
end $$;

-- Añade una línea propia de esta adquisición.
create or replace function public.adq_doc_nuevo(p_item bigint, p_area text, p_bloque text, p_texto text, p_tipo text default 'documento',
  p_prioritario boolean default false) returns bigint
language plpgsql security definer set search_path = public as $$
declare it items; v bigint;
begin
  it := public.adq_ficha_ok(p_item);
  if coalesce(trim(p_texto), '') = '' then raise exception 'Escribe qué documento o pregunta es'; end if;
  insert into adq_docs (company_id, item_id, area, bloque, orden, texto, tipo, prioritario, updated_by)
  values (public.app_empresa_actual(), it.id, coalesce(nullif(p_area, ''), 'Otros'), coalesce(nullif(trim(p_bloque), ''), 'Añadidos'),
          1000 + (select count(*) from adq_docs where item_id = it.id), trim(p_texto), coalesce(p_tipo, 'documento'), coalesce(p_prioritario, false),
          public.app_usuario_actual())
  returning id into v;
  perform public.adq_audit('adquisicion.doc_nuevo', jsonb_build_object('item', it.id, 'doc', v, 'texto', p_texto));
  return v;
end $$;

-- Cambia campos de una o varias líneas. p_cambios admite: estado, plazo, pedido_at, recibido_at, nota, respuesta,
-- prioritario, texto, archivos (lista completa). Al pasar a «pedido» se pone la fecha de hoy si no hay; al pasar a
-- recibido/revisado, la de recepción.
create or replace function public.adq_doc_cambiar(p_ids bigint[], p_cambios jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare d adq_docs; n int := 0; c jsonb := coalesce(p_cambios, '{}'::jsonb); est text;
begin
  for d in select * from adq_docs where id = any(p_ids) and company_id = public.app_empresa_actual() for update loop
    perform public.adq_ficha_ok(d.item_id);
    est := coalesce(c->>'estado', d.estado);
    update adq_docs set
      estado      = est,
      plazo       = case when c ? 'plazo' then nullif(c->>'plazo', '')::date else plazo end,
      pedido_at   = case when c ? 'pedido_at' then nullif(c->>'pedido_at', '')::date
                         when est = 'pedido' and pedido_at is null then current_date else pedido_at end,
      recibido_at = case when c ? 'recibido_at' then nullif(c->>'recibido_at', '')::date
                         when est in ('recibido', 'revisado', 'incidencia') and recibido_at is null then current_date
                         when est in ('por_pedir', 'pedido') then null else recibido_at end,
      nota        = case when c ? 'nota' then nullif(c->>'nota', '') else nota end,
      respuesta   = case when c ? 'respuesta' then nullif(c->>'respuesta', '') else respuesta end,
      prioritario = case when c ? 'prioritario' then (c->>'prioritario')::boolean else prioritario end,
      texto       = case when c ? 'texto' and coalesce(trim(c->>'texto'), '') <> '' then trim(c->>'texto') else texto end,
      archivos    = case when c ? 'archivos' then coalesce((select array_agg(x) from jsonb_array_elements_text(c->'archivos') x
                                                            where x like 'sq:equipo/%'), '{}') else archivos end,
      updated_at  = now(), updated_by = public.app_usuario_actual()
    where id = d.id;
    n := n + 1;
  end loop;
  if n > 0 then perform public.adq_audit('adquisicion.doc_cambiar', jsonb_build_object('docs', to_jsonb(p_ids), 'cambios', c - 'archivos'
       || case when c ? 'archivos' then jsonb_build_object('archivos', jsonb_array_length(c->'archivos')) else '{}'::jsonb end)); end if;
  return n;
end $$;

create or replace function public.adq_doc_borrar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare d adq_docs;
begin
  select * into d from adq_docs where id = p_id and company_id = public.app_empresa_actual();
  if d.id is null then raise exception 'Línea no encontrada'; end if;
  perform public.adq_ficha_ok(d.item_id);
  delete from adq_docs where id = d.id;
  perform public.adq_audit('adquisicion.doc_borrar', jsonb_build_object('item', d.item_id, 'doc', d.id, 'texto', d.texto, 'archivos', d.archivos));
end $$;

-- Interacción con el vendedor. Si trae siguiente paso con fecha y persona, crea una subtarea en la ficha.
create or replace function public.adq_interaccion_nueva(p_item bigint, p_datos jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare it items; v bigint; yo text := public.app_usuario_actual(); x jsonb := coalesce(p_datos, '{}'::jsonb);
begin
  it := public.adq_ficha_ok(p_item);
  if coalesce(trim(x->>'resumen'), '') = '' then raise exception 'Escribe qué se habló'; end if;
  insert into adq_interacciones (company_id, item_id, tipo, fecha, con, resumen, importe, siguiente, siguiente_fecha, siguiente_quien, autor)
  values (public.app_empresa_actual(), it.id, coalesce(nullif(x->>'tipo', ''), 'nota'), coalesce(nullif(x->>'fecha', '')::timestamptz, now()),
          nullif(trim(x->>'con'), ''), trim(x->>'resumen'), nullif(x->>'importe', '')::numeric, nullif(trim(x->>'siguiente'), ''),
          nullif(x->>'siguiente_fecha', '')::date, lower(nullif(x->>'siguiente_quien', '')), yo)
  returning id into v;
  update items set data = data || jsonb_build_object('adq_ultimo_contacto', (coalesce(nullif(x->>'fecha', '')::timestamptz, now()))::date)
                   || case when nullif(trim(x->>'siguiente'), '') is not null then jsonb_build_object('adq_siguiente', trim(x->>'siguiente'),
                        'adq_siguiente_fecha', nullif(x->>'siguiente_fecha', ''), 'adq_siguiente_quien', lower(nullif(x->>'siguiente_quien', ''))) else '{}'::jsonb end
                   || case when x->>'tipo' = 'oferta' and nullif(x->>'importe', '') is not null then jsonb_build_object('adq_oferta', (x->>'importe')::numeric)
                           when x->>'tipo' = 'contraoferta' and nullif(x->>'importe', '') is not null then jsonb_build_object('adq_pedido', (x->>'importe')::numeric)
                           else '{}'::jsonb end,
                   updated_at = now(), updated_by = yo
   where id = it.id;
  perform public.adq_audit('adquisicion.interaccion', jsonb_build_object('item', it.id, 'interaccion', v, 'tipo', x->>'tipo'));
  return v;
end $$;

create or replace function public.adq_interaccion_borrar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r adq_interacciones;
begin
  select * into r from adq_interacciones where id = p_id and company_id = public.app_empresa_actual();
  if r.id is null then raise exception 'Interacción no encontrada'; end if;
  perform public.adq_ficha_ok(r.item_id);
  if r.autor <> public.app_usuario_actual() and not public.is_admin() then raise exception 'Solo quien la registró puede borrarla'; end if;
  delete from adq_interacciones where id = r.id;
  perform public.adq_audit('adquisicion.interaccion_borrar', jsonb_build_object('item', r.item_id, 'interaccion', to_jsonb(r)));
end $$;

-- Resumen por ficha para la lista de adquisiciones (solo de las fichas que se ven).
create or replace function public.adq_resumen(p_items bigint[]) returns table (item_id bigint, total int, recibidos int, vencidos int,
  prioritarios_pend int, ultimo date)
language sql stable security definer set search_path = public as $$
  select i.id,
         count(d.id) filter (where d.estado <> 'no_aplica')::int,
         count(d.id) filter (where d.estado in ('recibido', 'revisado', 'incidencia'))::int,
         count(d.id) filter (where d.estado = 'pedido' and d.plazo < current_date)::int,
         count(d.id) filter (where d.prioritario and d.estado in ('por_pedir', 'pedido'))::int,
         (select max(x.fecha)::date from adq_interacciones x where x.item_id = i.id and x.company_id = public.app_empresa_actual())
    from items i left join adq_docs d on d.item_id = i.id and d.company_id = public.app_empresa_actual()
   where i.id = any(p_items) and i.id in (select public.adq_mis_fichas())
   group by i.id
$$;

-- Plantilla: solo administradores la cambian (desde la propia app).
create or replace function public.adq_plantilla_guardar(p_id bigint, p_datos jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint := p_id; x jsonb := coalesce(p_datos, '{}'::jsonb);
begin
  if not public.is_admin() then raise exception 'Solo un administrador cambia la lista estándar'; end if;
  if v is null then
    insert into adq_plantilla (company_id, area, bloque, orden, texto, tipo, prioritario, quien, formato)
    values (public.app_empresa_actual(), x->>'area', x->>'bloque', coalesce((x->>'orden')::int, 999), x->>'texto',
            coalesce(x->>'tipo', 'documento'), coalesce((x->>'prioritario')::boolean, false), x->>'quien', x->>'formato')
    returning id into v;
  else
    update adq_plantilla set
      area = coalesce(x->>'area', area), bloque = coalesce(x->>'bloque', bloque), texto = coalesce(x->>'texto', texto),
      tipo = coalesce(x->>'tipo', tipo), prioritario = coalesce((x->>'prioritario')::boolean, prioritario),
      quien = case when x ? 'quien' then x->>'quien' else quien end, formato = case when x ? 'formato' then x->>'formato' else formato end,
      activo = coalesce((x->>'activo')::boolean, activo)
    where id = v and company_id = public.app_empresa_actual();
  end if;
  perform public.adq_audit('adquisicion.plantilla', jsonb_build_object('id', v, 'datos', x));
  return v;
end $$;

do $$ declare f text; begin
  foreach f in array array['adq_iniciar(bigint)', 'adq_doc_nuevo(bigint,text,text,text,text,boolean)', 'adq_doc_cambiar(bigint[],jsonb)',
    'adq_doc_borrar(bigint)', 'adq_interaccion_nueva(bigint,jsonb)', 'adq_interaccion_borrar(bigint)', 'adq_resumen(bigint[])',
    'adq_plantilla_guardar(bigint,jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ============ repaso diario (segundo plano) ============
-- Avisa al responsable de cada adquisición abierta: documentos que vencen sin recibir y 7 días sin contacto.
-- Un aviso por motivo y día (adq_recordatorios). Lo lanza pg_cron a las 8:00 UTC.
create or replace function public.adq_repaso() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; dest text;
begin
  for r in
    select i.id, i.board_id, i.name, i.data, i.updated_by,
           (select count(*) from adq_docs d where d.item_id = i.id and d.estado = 'pedido' and d.plazo < current_date) venc,
           (select max(x.fecha)::date from adq_interacciones x where x.item_id = i.id) ult,
           (select m.company_id from members m where lower(m.email) = lower(coalesce(nullif(i.data->>'adq_responsable', ''), i.updated_by)) limit 1) comp
      from items i join boards b on b.id = i.board_id
     where i.parent_id is null and i.data->>'tipo' = 'Adquisición' and i.data ? 'adq_iniciada'
       and coalesce((select (g->>'closed')::boolean from jsonb_array_elements(b.groups) g where g->>'id' = i.group_id), false) = false
       and i.group_id <> 'seguimiento'
  loop
    dest := lower(coalesce(nullif(r.data->>'adq_responsable', ''), r.updated_by));
    if dest is null then continue; end if;
    if r.venc > 0 and not exists (select 1 from adq_recordatorios where item_id = r.id and clave = 'vencidos' and dia = current_date) then
      insert into adq_recordatorios (item_id, clave) values (r.id, 'vencidos');
      perform public.aviso_crear(dest, 'tablero', 'Documentos vencidos · ' || r.name,
        r.venc || case when r.venc = 1 then ' documento pedido ha pasado su plazo sin llegar.' else ' documentos pedidos han pasado su plazo sin llegar.' end,
        './?z=equipo&item=' || r.id || '&tab=adq#board-' || r.board_id, 'synqalia', r.id, r.board_id, r.comp);
      n := n + 1;
    end if;
    if coalesce(r.ult, (r.data->>'adq_iniciada')::date) <= current_date - 7
       and not exists (select 1 from adq_recordatorios where item_id = r.id and clave = 'contacto' and dia > current_date - 7) then
      insert into adq_recordatorios (item_id, clave) values (r.id, 'contacto');
      perform public.aviso_crear(dest, 'tablero', 'Sin contacto con el vendedor · ' || r.name,
        'Hace 7 días o más que no hay ninguna interacción registrada con el vendedor.',
        './?z=equipo&item=' || r.id || '&tab=adq#board-' || r.board_id, 'synqalia', r.id, r.board_id, r.comp);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.adq_repaso() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('adq-repaso') where exists (select 1 from cron.job where jobname = 'adq-repaso');
    perform cron.schedule('adq-repaso', '0 8 * * *', 'select public.adq_repaso()');
  end if;
end $$;
