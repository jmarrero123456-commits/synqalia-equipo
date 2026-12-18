-- Portal de proveedores (18/12/2026, petición de Jaime).
-- Al pedir presupuesto desde una ficha de Works (obra, mantenimiento o clima), Obras invita a proveedores de la Agenda
-- (Empresas). El proveedor entra en proveedores.html con su correo y un código de un solo uso, ve SOLO las solicitudes a
-- las que se le invitó, sube su presupuesto (versiones hasta la fecha límite) y ve si se acepta, se rechaza o se le pide un
-- cambio. Con el presupuesto aceptado sube sus facturas, ve cuándo pasan a financiero y la fecha de pago prevista, y puede
-- reclamar el pago; la reclamación llega a Obras, que la reenvía a financiero desde la ficha.
--
-- Seguridad:
--   · El proveedor NO es usuario de Supabase Auth ni miembro de la empresa: no tiene sesión de base de datos. Todo lo
--     suyo pasa por la función «proveedores» (rol de servicio) filtrando siempre por su correo y sus invitaciones.
--     Sus códigos y sesiones van en prov_codigos / prov_sesiones (solo el resumen SHA-256, nunca el valor).
--   · El equipo lee con RLS (company_id + tablero visible) y escribe solo por las funciones prov_* de abajo, que además
--     comprueban empresa y acceso al tablero (no se confía solo en RLS).
--   · Presupuestos y facturas del proveedor entran como líneas de la ficha (items.data.facturas) con origen 'portal':
--     el circuito de aceptación y visto bueno es el de siempre. El portal nunca escribe validada_at, vb_extra, enviada
--     ni reclamaciones.
--   · Todo queda en audit_log (proveedor.*) y, si la obra está en Xima, en su registro.
-- PostgreSQL estándar (sin funciones exclusivas de Supabase salvo auth.uid() en la auditoría, que en otro servidor es null).

-- ============ tablas ============
create table if not exists public.prov_solicitudes (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  item_id       bigint not null references public.items(id) on delete cascade,
  board_id      bigint not null,
  obra          text,                     -- nombre de la ficha al pedirla (lo ve el proveedor)
  poblacion     text,
  capitulo      text,
  descripcion   text not null,
  fecha_limite  date not null,
  adjuntos      text[] not null default '{}',   -- referencias sq:equipo/… (planos, fotos)
  estado        text not null default 'abierta' check (estado in ('abierta', 'adjudicada', 'cerrada')),
  creada_por    text not null,
  created_at    timestamptz not null default now()
);
create index if not exists prov_sol_item_idx on public.prov_solicitudes (company_id, item_id);

create table if not exists public.prov_invitaciones (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  solicitud_id  bigint not null references public.prov_solicitudes(id) on delete cascade,
  empresa_id    bigint,                   -- empresa de la Agenda (Proveedor de obra)
  empresa       text not null,
  email         text not null,
  estado        text not null default 'invitada' check (estado in ('invitada', 'vista', 'retirada')),
  enviada_at    timestamptz,
  vista_at      timestamptz,
  caduca_at     timestamptz,              -- se pone 30 días tras «no adjudicado» o «rechazado»
  creada_por    text not null,
  created_at    timestamptz not null default now(),
  unique (solicitud_id, email)
);
create index if not exists prov_inv_email_idx on public.prov_invitaciones (lower(email));

create table if not exists public.prov_ofertas (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  solicitud_id  bigint not null references public.prov_solicitudes(id) on delete cascade,
  invitacion_id bigint not null references public.prov_invitaciones(id) on delete cascade,
  version       int not null default 1,
  importe       numeric(14,2) not null check (importe >= 0),     -- sin IVA
  plazo         text,
  validez       date,
  numero        text,
  plan          jsonb not null default '[]'::jsonb,              -- [{pct, importe, cuando}] hasta 4 pagos
  notas         text,
  archivo       text not null,                                   -- sq:equipo/…
  estado        text not null default 'enviada'
                check (estado in ('enviada', 'sustituida', 'elegida', 'aceptada', 'cambio', 'rechazada', 'no_adjudicada')),
  comentario    text,                     -- lo ve el proveedor (cambio o rechazo)
  linea_id      text,                     -- línea de items.data.facturas al elegirla
  decidida_por  text,
  decidida_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists prov_of_sol_idx on public.prov_ofertas (solicitud_id, invitacion_id, version desc);

create table if not exists public.prov_facturas (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  invitacion_id bigint not null references public.prov_invitaciones(id) on delete cascade,
  oferta_id     bigint not null references public.prov_ofertas(id) on delete cascade,
  item_id       bigint not null,
  tipo          text not null default 'factura' check (tipo in ('factura', 'certificacion')),
  numero        text not null,
  concepto      text,
  importe       numeric(14,2) not null check (importe >= 0),     -- con IVA, como en la ficha
  fecha_factura date,
  vencimiento   date,
  archivo       text not null,
  linea_id      text not null,
  estado        text not null default 'recibida'
                check (estado in ('recibida', 'validada', 'enviada', 'cambio', 'rechazada', 'anulada')),
  comentario    text,
  fecha_pago    date,                     -- fecha de pago prevista (la de la ficha)
  enviada_at    timestamptz,
  decidida_por  text,
  decidida_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists prov_fac_inv_idx on public.prov_facturas (invitacion_id);
create index if not exists prov_fac_item_idx on public.prov_facturas (item_id, linea_id);

create table if not exists public.prov_reclamaciones (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  factura_id    bigint not null references public.prov_facturas(id) on delete cascade,
  nota          text not null,
  estado        text not null default 'abierta' check (estado in ('abierta', 'reenviada', 'respondida')),
  respuesta     text,                     -- lo ve el proveedor
  atendida_por  text,
  atendida_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists prov_rec_fac_idx on public.prov_reclamaciones (factura_id);

-- lib/auth del proveedor: códigos de un solo uso y sesiones (solo resúmenes SHA-256)
create table if not exists public.prov_codigos (
  id          bigint generated always as identity primary key,
  email       text not null,
  hash        text not null,
  intentos    int not null default 0,
  usado       boolean not null default false,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
create index if not exists prov_cod_email_idx on public.prov_codigos (lower(email), created_at desc);
create table if not exists public.prov_sesiones (
  hash        text primary key,
  email       text not null,
  expires_at  timestamptz not null,
  ultimo_at   timestamptz not null default now(),
  created_at  timestamptz not null default now()
);

-- Cola de correos a proveedores (la envía la función «proveedores» por lib/correo; nunca dentro de una petición web
-- del equipo). {PORTAL} se sustituye por la dirección del portal (variable de entorno PORTAL_URL).
create table if not exists public.prov_correos (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  para        text not null,
  responder_a text,
  asunto      text not null,
  texto       text not null,
  estado      text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'error')),
  intentos    int not null default 0,
  tomado_at   timestamptz,
  error       text,
  enviado_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists prov_correos_pend_idx on public.prov_correos (estado, created_at) where estado = 'pendiente';

-- ============ permisos (RLS) ============
-- Equipo: solo lectura, de su empresa y de fichas de tableros que puede ver. Escritura: solo por funciones.
-- El proveedor no tiene sesión de base de datos (anon no ve nada).
alter table public.prov_solicitudes enable row level security;
alter table public.prov_invitaciones enable row level security;
alter table public.prov_ofertas enable row level security;
alter table public.prov_facturas enable row level security;
alter table public.prov_reclamaciones enable row level security;
alter table public.prov_codigos enable row level security;
alter table public.prov_sesiones enable row level security;
alter table public.prov_correos enable row level security;

create or replace function public.prov_mis_solicitudes() returns setof bigint
language sql stable security definer set search_path = public as $$
  select s.id from prov_solicitudes s
   where s.company_id = public.app_empresa_actual() and s.board_id in (select public.mis_tableros())
$$;
revoke all on function public.prov_mis_solicitudes() from public, anon;
grant execute on function public.prov_mis_solicitudes() to authenticated;

drop policy if exists prov_sol_ver on public.prov_solicitudes;
create policy prov_sol_ver on public.prov_solicitudes for select to authenticated using (id in (select public.prov_mis_solicitudes()));
drop policy if exists prov_inv_ver on public.prov_invitaciones;
create policy prov_inv_ver on public.prov_invitaciones for select to authenticated using (solicitud_id in (select public.prov_mis_solicitudes()));
drop policy if exists prov_of_ver on public.prov_ofertas;
create policy prov_of_ver on public.prov_ofertas for select to authenticated using (solicitud_id in (select public.prov_mis_solicitudes()));
drop policy if exists prov_fac_ver on public.prov_facturas;
create policy prov_fac_ver on public.prov_facturas for select to authenticated
  using (invitacion_id in (select i.id from prov_invitaciones i where i.solicitud_id in (select public.prov_mis_solicitudes())));
drop policy if exists prov_rec_ver on public.prov_reclamaciones;
create policy prov_rec_ver on public.prov_reclamaciones for select to authenticated
  using (factura_id in (select f.id from prov_facturas f join prov_invitaciones i on i.id = f.invitacion_id
                         where i.solicitud_id in (select public.prov_mis_solicitudes())));
revoke all on public.prov_solicitudes, public.prov_invitaciones, public.prov_ofertas, public.prov_facturas,
              public.prov_reclamaciones from anon;
grant select on public.prov_solicitudes, public.prov_invitaciones, public.prov_ofertas, public.prov_facturas,
               public.prov_reclamaciones to authenticated;
revoke all on public.prov_codigos, public.prov_sesiones, public.prov_correos from anon, authenticated;

-- ============ utilidades ============
-- La ficha (tablero de Works) es visible para quien llama y de su empresa. Lanza error si no.
create or replace function public.prov_ficha_ok(p_item bigint) returns items
language plpgsql stable security definer set search_path = public as $$
declare it items; t text;
begin
  if public.app_empresa_actual() is null then raise exception 'Sin empresa'; end if;
  select * into it from items where id = p_item and parent_id is null;
  if it.id is null or it.board_id not in (select public.mis_tableros()) then raise exception 'No tienes acceso a esta ficha'; end if;
  select settings->>'tipo' into t from boards where id = it.board_id;
  if coalesce(t, '') not in ('obras', 'mantenimiento', 'clima') then raise exception 'Solo en fichas de Works'; end if;
  return it;
end $$;
revoke all on function public.prov_ficha_ok(bigint) from public, anon, authenticated;

create or replace function public.prov_sol_ok(p_sol bigint) returns prov_solicitudes
language plpgsql stable security definer set search_path = public as $$
declare s prov_solicitudes;
begin
  select * into s from prov_solicitudes where id = p_sol and company_id = public.app_empresa_actual();
  if s.id is null or s.board_id not in (select public.mis_tableros()) then raise exception 'Solicitud no encontrada'; end if;
  return s;
end $$;
revoke all on function public.prov_sol_ok(bigint) from public, anon, authenticated;

create or replace function public.prov_audit(p_company text, p_accion text, p_detalle jsonb) returns void
language sql security definer set search_path = public as $$
  insert into audit_log (company_id, owner, accion, detalle) values (p_company, auth.uid(), p_accion, coalesce(p_detalle, '{}'::jsonb))
$$;
revoke all on function public.prov_audit(text, text, jsonb) from public, anon, authenticated;

create or replace function public.prov_correo(p_company text, p_para text, p_asunto text, p_texto text, p_responder text default null)
returns void language sql security definer set search_path = public as $$
  insert into prov_correos (company_id, para, responder_a, asunto, texto) values (p_company, lower(p_para), lower(p_responder), p_asunto, p_texto)
$$;
revoke all on function public.prov_correo(text, text, text, text, text) from public, anon, authenticated;

-- Quién recibe en Synqalia lo que hace un proveedor: quien pidió el presupuesto y el equipo del espacio del tablero
-- (Obras para obras; en mantenimiento, el mismo equipo y quien lo pidió, p. ej. el área manager).
create or replace function public.prov_destinatarios(p_sol bigint) returns setof text
language sql stable security definer set search_path = public as $$
  select distinct lower(e) from (
    select s.creada_por e from prov_solicitudes s where s.id = p_sol
    union all
    select sm.email from prov_solicitudes s join boards b on b.id = s.board_id join space_members sm on sm.space_id = b.space_id
     where s.id = p_sol
  ) x where coalesce(e, '') <> ''
$$;
revoke all on function public.prov_destinatarios(bigint) from public, anon, authenticated;

create or replace function public.prov_avisar(p_sol bigint, p_titulo text, p_texto text, p_actor text) returns void
language plpgsql security definer set search_path = public as $$
declare s prov_solicitudes; e text;
begin
  select * into s from prov_solicitudes where id = p_sol;
  for e in select * from public.prov_destinatarios(p_sol) loop
    perform public.aviso_crear(e, 'peticion', p_titulo, p_texto,
      './?z=equipo&item=' || s.item_id || '#board-' || s.board_id, p_actor, s.item_id, s.board_id, s.company_id);
  end loop;
end $$;
revoke all on function public.prov_avisar(bigint, text, text, text) from public, anon, authenticated;

-- Añade una línea a items.data.facturas de forma atómica (la usa la función del portal con el rol de servicio).
-- Sin sesión de usuario el disparador works_fac_guarda no actúa; el registro de Xima lo apuntamos aquí.
create or replace function public.prov_linea_agregar(p_item bigint, p_linea jsonb, p_actor text, p_accion text) returns void
language plpgsql security definer set search_path = public as $$
declare it items; comp text;
begin
  update items set data = jsonb_set(coalesce(data, '{}'::jsonb), '{facturas}', coalesce(data->'facturas', '[]'::jsonb) || jsonb_build_array(p_linea)),
                   updated_at = now()
   where id = p_item returning * into it;
  if it.id is null then raise exception 'Ficha no encontrada'; end if;
  if nullif(it.data->>'xima_id', '') is not null then
    select company_id into comp from xima_docs where col = 'projects' and id = it.data->>'xima_id' limit 1;
    perform public.works_reg(it.data->>'xima_id', comp, p_accion, p_linea, jsonb_build_object('origen', 'portal de proveedores'), p_actor, null);
  end if;
end $$;
revoke all on function public.prov_linea_agregar(bigint, jsonb, text, text) from public, anon, authenticated;

-- Quita una línea (rechazo o cambio pedido al proveedor) como la persona que llama: el disparador lo registra.
create or replace function public.prov_linea_quitar(p_item bigint, p_linea text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('prov.quitar', 'si', true);
  update items set data = jsonb_set(data, '{facturas}',
         coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(data->'facturas', '[]'::jsonb)) x where x->>'id' <> p_linea), '[]'::jsonb)),
         updated_at = now(), updated_by = public.me_email()
   where id = p_item;
  perform set_config('prov.quitar', '', true);
end $$;
revoke all on function public.prov_linea_quitar(bigint, text) from public, anon, authenticated;

-- La función de envío toma correos pendientes sin pisarse con otra ejecución (solo rol de servicio).
create or replace function public.prov_correos_tomar(p_n int) returns setof prov_correos
language sql security definer set search_path = public as $$
  update prov_correos c set tomado_at = now(), intentos = c.intentos + 1
   where c.id in (select id from prov_correos where estado = 'pendiente' and (tomado_at is null or tomado_at < now() - interval '5 minutes')
                  order by id limit greatest(1, least(p_n, 50)) for update skip locked)
  returning c.*
$$;
revoke all on function public.prov_correos_tomar(int) from public, anon, authenticated;

-- ============ funciones del equipo ============
-- Panel de la ficha: solicitudes, invitados, ofertas (todas las versiones), facturas y reclamaciones.
create or replace function public.prov_panel(p_item bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare it items;
begin
  it := public.prov_ficha_ok(p_item);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'capitulo', s.capitulo, 'descripcion', s.descripcion, 'fecha_limite', s.fecha_limite, 'adjuntos', s.adjuntos,
      'estado', s.estado, 'creada_por', s.creada_por, 'created_at', s.created_at,
      'invitados', coalesce((select jsonb_agg(jsonb_build_object(
          'id', i.id, 'empresa', i.empresa, 'empresa_id', i.empresa_id, 'email', i.email, 'estado', i.estado,
          'enviada_at', i.enviada_at, 'vista_at', i.vista_at, 'caduca_at', i.caduca_at,
          'correo_pendiente', exists (select 1 from prov_correos c where c.para = i.email and c.estado = 'pendiente'),
          'correo_error', (select c.error from prov_correos c where c.para = i.email and c.estado = 'error' order by c.id desc limit 1),
          'ofertas', coalesce((select jsonb_agg(to_jsonb(o) order by o.version desc) from prov_ofertas o where o.invitacion_id = i.id), '[]'::jsonb),
          'facturas', coalesce((select jsonb_agg(to_jsonb(f) || jsonb_build_object('reclamaciones',
                coalesce((select jsonb_agg(to_jsonb(r) order by r.id) from prov_reclamaciones r where r.factura_id = f.id), '[]'::jsonb)) order by f.id)
              from prov_facturas f where f.invitacion_id = i.id), '[]'::jsonb)
        ) order by i.id) from prov_invitaciones i where i.solicitud_id = s.id), '[]'::jsonb)
    ) order by s.id desc) from prov_solicitudes s where s.item_id = it.id and s.company_id = public.app_empresa_actual()), '[]'::jsonb);
end $$;

-- Invitados: [{empresa_id, empresa, email}]
create or replace function public.prov_invitar(p_sol bigint, p_invitados jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare s prov_solicitudes; x jsonb; n int := 0; em text; yo text := public.app_usuario_actual();
begin
  s := public.prov_sol_ok(p_sol);
  if s.estado <> 'abierta' then raise exception 'La solicitud ya no está abierta'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_invitados, '[]'::jsonb)) loop
    em := lower(trim(x->>'email'));
    if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Correo no válido para %', coalesce(x->>'empresa', '?'); end if;
    if exists (select 1 from members where lower(email) = em) then raise exception '% es de la empresa, no un proveedor', em; end if;
    insert into prov_invitaciones (company_id, solicitud_id, empresa_id, empresa, email, creada_por)
    values (s.company_id, s.id, nullif(x->>'empresa_id', '')::bigint, coalesce(nullif(trim(x->>'empresa'), ''), em), em, yo)
    on conflict (solicitud_id, email) do update set estado = case when prov_invitaciones.estado = 'retirada' then 'invitada' else prov_invitaciones.estado end,
       caduca_at = null;
    perform public.prov_correo(s.company_id, em,
      'Solicitud de presupuesto · ' || coalesce(s.obra, '') || coalesce(' · ' || nullif(s.capitulo, ''), ''),
      'Hola,' || chr(10) || chr(10) || 'Provalliance os pide presupuesto para «' || coalesce(s.obra, '') || '»'
        || coalesce(' (' || nullif(s.capitulo, '') || ')', '') || '.' || chr(10)
        || 'Fecha límite para enviarlo: ' || to_char(s.fecha_limite, 'DD/MM/YYYY') || '.' || chr(10) || chr(10)
        || 'Ver la solicitud y enviar el presupuesto: {PORTAL}?email=' || em || chr(10) || chr(10)
        || 'Entraréis con este correo (' || em || ') y un código que os llegará al momento. No hace falta contraseña.' || chr(10) || chr(10)
        || 'Obras Provalliance', yo);
    perform public.prov_audit(s.company_id, 'proveedor.invitado', jsonb_build_object('solicitud', s.id, 'email', em, 'por', yo));
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.prov_solicitud_crear(p_item bigint, p_capitulo text, p_descripcion text, p_fecha_limite date,
                                                       p_adjuntos text[], p_invitados jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare it items; v bigint; a text;
begin
  it := public.prov_ficha_ok(p_item);
  if coalesce(trim(p_descripcion), '') = '' then raise exception 'Escribe qué se pide'; end if;
  if p_fecha_limite is null or p_fecha_limite < current_date then raise exception 'La fecha límite tiene que ser hoy o después'; end if;
  if jsonb_array_length(coalesce(p_invitados, '[]'::jsonb)) = 0 then raise exception 'Elige al menos un proveedor'; end if;
  foreach a in array coalesce(p_adjuntos, '{}') loop
    if a not like 'sq:equipo/' || it.board_id || '/' || it.id || '/%' then raise exception 'Adjunto no válido'; end if;
  end loop;
  insert into prov_solicitudes (company_id, item_id, board_id, obra, poblacion, capitulo, descripcion, fecha_limite, adjuntos, creada_por)
  values (public.app_empresa_actual(), it.id, it.board_id, it.name,
          (select s.ciudad from salones s where s.id = nullif(it.data->>'salon', '')::bigint limit 1),
          nullif(trim(p_capitulo), ''), trim(p_descripcion), p_fecha_limite, coalesce(p_adjuntos, '{}'), public.app_usuario_actual())
  returning id into v;
  perform public.prov_audit(public.app_empresa_actual(), 'proveedor.solicitud', jsonb_build_object('solicitud', v, 'item', it.id, 'por', public.app_usuario_actual()));
  perform public.prov_invitar(v, p_invitados);
  return v;
end $$;

create or replace function public.prov_retirar(p_inv bigint) returns void
language plpgsql security definer set search_path = public as $$
declare i prov_invitaciones;
begin
  select * into i from prov_invitaciones where id = p_inv;
  perform public.prov_sol_ok(i.solicitud_id);
  update prov_invitaciones set estado = 'retirada', caduca_at = now() where id = p_inv;
  perform public.prov_audit(i.company_id, 'proveedor.acceso_retirado', jsonb_build_object('invitacion', p_inv, 'email', i.email, 'por', public.app_usuario_actual()));
end $$;

create or replace function public.prov_ampliar(p_sol bigint, p_fecha date) returns void
language plpgsql security definer set search_path = public as $$
declare s prov_solicitudes; i record;
begin
  s := public.prov_sol_ok(p_sol);
  if p_fecha is null or p_fecha < current_date then raise exception 'Fecha no válida'; end if;
  update prov_solicitudes set fecha_limite = p_fecha where id = s.id;
  for i in select * from prov_invitaciones where solicitud_id = s.id and estado <> 'retirada' loop
    perform public.prov_correo(s.company_id, i.email, 'Nueva fecha límite · ' || coalesce(s.obra, ''),
      'Hola,' || chr(10) || chr(10) || 'La fecha límite para el presupuesto de «' || coalesce(s.obra, '') || '» pasa al '
      || to_char(p_fecha, 'DD/MM/YYYY') || '.' || chr(10) || chr(10) || '{PORTAL}' || chr(10) || chr(10) || 'Obras Provalliance', s.creada_por);
  end loop;
  perform public.prov_audit(s.company_id, 'proveedor.fecha_limite', jsonb_build_object('solicitud', s.id, 'fecha', p_fecha, 'por', public.app_usuario_actual()));
end $$;

-- Recordatorio a quien aún no ha enviado presupuesto
create or replace function public.prov_recordar(p_sol bigint) returns int
language plpgsql security definer set search_path = public as $$
declare s prov_solicitudes; i record; n int := 0;
begin
  s := public.prov_sol_ok(p_sol);
  for i in select * from prov_invitaciones v where v.solicitud_id = s.id and v.estado <> 'retirada'
            and not exists (select 1 from prov_ofertas o where o.invitacion_id = v.id) loop
    perform public.prov_correo(s.company_id, i.email, 'Recordatorio · presupuesto para ' || coalesce(s.obra, ''),
      'Hola,' || chr(10) || chr(10) || 'Os recordamos que la fecha límite para el presupuesto de «' || coalesce(s.obra, '') || '» es el '
      || to_char(s.fecha_limite, 'DD/MM/YYYY') || '.' || chr(10) || chr(10) || '{PORTAL}' || chr(10) || chr(10) || 'Obras Provalliance', s.creada_por);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Elegir una oferta: pasa a la ficha como «Presupuesto de proveedor» (sin aceptar). Se acepta con el circuito de
-- siempre (responsable). Al aceptarse, el disparador prov_sync avisa al proveedor y cierra la solicitud.
create or replace function public.prov_elegir(p_oferta bigint) returns text
language plpgsql security definer set search_path = public as $$
declare o prov_ofertas; s prov_solicitudes; i prov_invitaciones; lid text; it items;
begin
  select * into o from prov_ofertas where id = p_oferta;
  s := public.prov_sol_ok(o.solicitud_id);
  if o.estado not in ('enviada') then raise exception 'Esta oferta no se puede elegir (%).', o.estado; end if;
  if exists (select 1 from prov_ofertas where solicitud_id = s.id and estado in ('elegida', 'aceptada')) then
    raise exception 'Ya hay una oferta elegida en esta solicitud';
  end if;
  select * into i from prov_invitaciones where id = o.invitacion_id;
  it := public.prov_ficha_ok(s.item_id);
  lid := 'p' || substr(md5(random()::text || clock_timestamp()::text), 1, 10);
  update items set data = jsonb_set(data, '{facturas}', coalesce(data->'facturas', '[]'::jsonb) || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'id', lid, 'tipo', 'presupuesto', 'proveedor', i.empresa, 'proveedor_id', i.empresa_id, 'categoria', s.capitulo,
        'concepto', nullif(trim(both ' ·' from coalesce(o.numero, '') || case when o.plazo is not null then ' · plazo ' || o.plazo else '' end), ''),
        'importe', o.importe, 'archivos', jsonb_build_array(o.archivo),
        'plan', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('importe', round(coalesce((h->>'importe')::numeric, o.importe * (h->>'pct')::numeric / 100), 2),
                                                                      'fecha', nullif(h->>'fecha', ''))))
                   from jsonb_array_elements(o.plan) h),
        'origen', 'portal', 'oferta_id', o.id, 'creada_at', now(), 'creada_por', public.app_usuario_actual())))),
        updated_at = now(), updated_by = public.app_usuario_actual()
   where id = it.id;
  update prov_ofertas set estado = 'elegida', linea_id = lid, decidida_por = public.app_usuario_actual(), decidida_at = now() where id = o.id;
  perform public.prov_audit(s.company_id, 'proveedor.oferta_elegida', jsonb_build_object('oferta', o.id, 'importe', o.importe, 'por', public.app_usuario_actual()));
  return lid;
end $$;

-- Pedir un cambio o rechazar una oferta, con comentario para el proveedor.
create or replace function public.prov_oferta_decidir(p_oferta bigint, p_decision text, p_comentario text) returns void
language plpgsql security definer set search_path = public as $$
declare o prov_ofertas; s prov_solicitudes; i prov_invitaciones; it items;
begin
  select * into o from prov_ofertas where id = p_oferta;
  s := public.prov_sol_ok(o.solicitud_id);
  if p_decision not in ('cambio', 'rechazada') then raise exception 'Decisión no válida'; end if;
  if o.estado not in ('enviada', 'elegida') then raise exception 'Esta oferta ya está decidida (%).', o.estado; end if;
  if coalesce(trim(p_comentario), '') = '' then raise exception 'Escribe el comentario para el proveedor'; end if;
  select * into i from prov_invitaciones where id = o.invitacion_id;
  if o.linea_id is not null then
    select * into it from items where id = s.item_id;
    if exists (select 1 from jsonb_array_elements(coalesce(it.data->'facturas', '[]'::jsonb)) x where x->>'id' = o.linea_id and x->>'validada_at' is not null) then
      raise exception 'El presupuesto ya está aceptado en la ficha';
    end if;
    perform public.prov_linea_quitar(s.item_id, o.linea_id);
  end if;
  update prov_ofertas set estado = p_decision, comentario = trim(p_comentario), decidida_por = public.app_usuario_actual(), decidida_at = now() where id = o.id;
  if p_decision = 'rechazada' then
    update prov_invitaciones set caduca_at = now() + interval '30 days' where id = i.id
       and not exists (select 1 from prov_ofertas x where x.invitacion_id = i.id and x.estado in ('aceptada', 'elegida'));
  end if;
  perform public.prov_correo(s.company_id, i.email,
    case p_decision when 'cambio' then 'Os piden un cambio en el presupuesto · ' else 'Presupuesto no aceptado · ' end || coalesce(s.obra, ''),
    'Hola,' || chr(10) || chr(10) || case p_decision when 'cambio' then 'Provalliance os pide un cambio en el presupuesto de «' || coalesce(s.obra, '') || '»:'
       else 'Provalliance no acepta el presupuesto de «' || coalesce(s.obra, '') || '»:' end || chr(10) || chr(10) || '«' || trim(p_comentario) || '»' || chr(10) || chr(10)
    || case p_decision when 'cambio' then 'Podéis enviar una versión nueva aquí: ' else 'Detalle: ' end || '{PORTAL}' || chr(10) || chr(10) || 'Obras Provalliance',
    public.app_usuario_actual());
  perform public.prov_audit(s.company_id, 'proveedor.oferta_' || p_decision, jsonb_build_object('oferta', o.id, 'por', public.app_usuario_actual(), 'comentario', p_comentario));
end $$;

-- Factura del portal: pedir cambio o rechazarla (sale de la ficha), con comentario para el proveedor.
create or replace function public.prov_factura_decidir(p_factura bigint, p_decision text, p_comentario text) returns void
language plpgsql security definer set search_path = public as $$
declare f prov_facturas; i prov_invitaciones; s prov_solicitudes; it items;
begin
  select * into f from prov_facturas where id = p_factura;
  select * into i from prov_invitaciones where id = f.invitacion_id;
  s := public.prov_sol_ok(i.solicitud_id);
  if p_decision not in ('cambio', 'rechazada') then raise exception 'Decisión no válida'; end if;
  if f.estado <> 'recibida' then raise exception 'Solo se puede rechazar o pedir cambio antes del visto bueno'; end if;
  if coalesce(trim(p_comentario), '') = '' then raise exception 'Escribe el comentario para el proveedor'; end if;
  select * into it from items where id = f.item_id;
  if exists (select 1 from jsonb_array_elements(coalesce(it.data->'facturas', '[]'::jsonb)) x where x->>'id' = f.linea_id and x->>'validada_at' is not null) then
    raise exception 'La factura ya tiene el visto bueno';
  end if;
  update prov_facturas set estado = p_decision, comentario = trim(p_comentario), decidida_por = public.app_usuario_actual(), decidida_at = now() where id = f.id;
  perform public.prov_linea_quitar(f.item_id, f.linea_id);
  perform public.prov_correo(s.company_id, i.email,
    case p_decision when 'cambio' then 'Os piden un cambio en la factura ' else 'Factura rechazada ' end || f.numero || ' · ' || coalesce(s.obra, ''),
    'Hola,' || chr(10) || chr(10) || case p_decision when 'cambio' then 'Provalliance os pide un cambio en la factura ' else 'Provalliance rechaza la factura ' end
    || f.numero || ':' || chr(10) || chr(10) || '«' || trim(p_comentario) || '»' || chr(10) || chr(10) || '{PORTAL}' || chr(10) || chr(10) || 'Obras Provalliance',
    public.app_usuario_actual());
  perform public.prov_audit(s.company_id, 'proveedor.factura_' || p_decision, jsonb_build_object('factura', f.id, 'por', public.app_usuario_actual(), 'comentario', p_comentario));
end $$;

-- Reclamación atendida: reenviada a financiero (desde la ficha, con el correo de siempre) o solo respondida.
create or replace function public.prov_reclamacion_atender(p_rec bigint, p_reenviada boolean, p_respuesta text) returns void
language plpgsql security definer set search_path = public as $$
declare r prov_reclamaciones; f prov_facturas; i prov_invitaciones; s prov_solicitudes;
begin
  select * into r from prov_reclamaciones where id = p_rec;
  select * into f from prov_facturas where id = r.factura_id;
  select * into i from prov_invitaciones where id = f.invitacion_id;
  s := public.prov_sol_ok(i.solicitud_id);
  update prov_reclamaciones set estado = case when p_reenviada then 'reenviada' else 'respondida' end,
         respuesta = nullif(trim(p_respuesta), ''), atendida_por = public.app_usuario_actual(), atendida_at = now()
   where id = r.id;
  perform public.prov_correo(s.company_id, i.email, 'Vuestra reclamación de pago · factura ' || f.numero,
    'Hola,' || chr(10) || chr(10) || case when p_reenviada then 'Hemos trasladado vuestra reclamación de la factura ' || f.numero || ' al departamento financiero.'
       else 'Respuesta a vuestra reclamación de la factura ' || f.numero || '.' end
    || coalesce(chr(10) || chr(10) || '«' || nullif(trim(p_respuesta), '') || '»', '') || chr(10) || chr(10) || '{PORTAL}' || chr(10) || chr(10) || 'Obras Provalliance',
    public.app_usuario_actual());
  perform public.prov_audit(s.company_id, 'proveedor.reclamacion_atendida', jsonb_build_object('reclamacion', r.id, 'reenviada', p_reenviada, 'por', public.app_usuario_actual()));
end $$;

-- Reclamaciones abiertas que ve quien llama (Resumen de Works)
create or replace function public.prov_reclamaciones_abiertas() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'item_id', f.item_id, 'board_id', s.board_id, 'obra', s.obra, 'empresa', i.empresa,
           'numero', f.numero, 'importe', f.importe, 'nota', r.nota, 'created_at', r.created_at) order by r.created_at), '[]'::jsonb)
    from prov_reclamaciones r join prov_facturas f on f.id = r.factura_id join prov_invitaciones i on i.id = f.invitacion_id
    join prov_solicitudes s on s.id = i.solicitud_id
   where r.estado = 'abierta' and s.id in (select public.prov_mis_solicitudes())
$$;

do $$ declare fn text; begin
  foreach fn in array array['prov_panel(bigint)', 'prov_invitar(bigint, jsonb)', 'prov_solicitud_crear(bigint, text, text, date, text[], jsonb)',
    'prov_retirar(bigint)', 'prov_ampliar(bigint, date)', 'prov_recordar(bigint)', 'prov_elegir(bigint)', 'prov_oferta_decidir(bigint, text, text)',
    'prov_factura_decidir(bigint, text, text)', 'prov_reclamacion_atender(bigint, boolean, text)', 'prov_reclamaciones_abiertas()'] loop
    execute 'revoke all on function public.' || fn || ' from public, anon';
    execute 'grant execute on function public.' || fn || ' to authenticated';
  end loop;
end $$;

-- ============ la ficha manda: aceptación, visto bueno, envío a financiero y fecha de pago ============
create or replace function public.prov_sync() returns trigger
language plpgsql security definer set search_path = public as $$
declare f jsonb; o prov_ofertas; s prov_solicitudes; i prov_invitaciones; pf prov_facturas; x record; n int;
begin
  if new.data->'facturas' is not distinct from old.data->'facturas' then return new; end if;
  for f in select * from jsonb_array_elements(coalesce(new.data->'facturas', '[]'::jsonb)) loop
    continue when f->>'origen' is distinct from 'portal';
    -- presupuesto aceptado → aceptada; el resto «no adjudicado»
    if f->>'tipo' = 'presupuesto' and f->>'validada_at' is not null then
      select * into o from prov_ofertas where id = nullif(f->>'oferta_id', '')::bigint;
      if o.id is not null and o.estado = 'elegida' then
        select * into s from prov_solicitudes where id = o.solicitud_id;
        update prov_ofertas set estado = 'aceptada', decidida_at = now() where id = o.id;
        select * into i from prov_invitaciones where id = o.invitacion_id;
        perform public.prov_correo(s.company_id, i.email, 'Presupuesto aceptado · ' || coalesce(s.obra, ''),
          'Hola,' || chr(10) || chr(10) || 'Provalliance acepta vuestro presupuesto para «' || coalesce(s.obra, '') || '» ('
          || replace(to_char(o.importe, 'FM999G999G990D00'), ',', '.') || ' € sin IVA).' || chr(10)
          || 'Desde el portal podréis subir las facturas de esta obra: {PORTAL}' || chr(10) || chr(10) || 'Obras Provalliance', s.creada_por);
        for x in select ov.id, iv.id inv, iv.email from prov_ofertas ov join prov_invitaciones iv on iv.id = ov.invitacion_id
                  where ov.solicitud_id = s.id and ov.id <> o.id and ov.estado in ('enviada', 'cambio') loop
          update prov_ofertas set estado = 'no_adjudicada', decidida_at = now() where id = x.id;
        end loop;
        for x in select iv.id, iv.email from prov_invitaciones iv where iv.solicitud_id = s.id and iv.id <> i.id and iv.estado <> 'retirada' loop
          update prov_invitaciones set caduca_at = now() + interval '30 days' where id = x.id;
          if exists (select 1 from prov_ofertas where invitacion_id = x.id) then
            perform public.prov_correo(s.company_id, x.email, 'Presupuesto no adjudicado · ' || coalesce(s.obra, ''),
              'Hola,' || chr(10) || chr(10) || 'Gracias por vuestro presupuesto para «' || coalesce(s.obra, '') || '». En esta ocasión no ha sido adjudicado.'
              || chr(10) || chr(10) || 'Obras Provalliance', s.creada_por);
          end if;
        end loop;
        update prov_solicitudes set estado = 'adjudicada' where id = s.id;
        perform public.prov_audit(s.company_id, 'proveedor.oferta_aceptada', jsonb_build_object('oferta', o.id, 'por', f->>'validada_por'));
      end if;
    end if;
    -- factura: visto bueno, envío a financiero y fecha de pago prevista
    if f->>'tipo' in ('factura', 'certificacion') and f ? 'prov_factura_id' then
      select * into pf from prov_facturas where id = (f->>'prov_factura_id')::bigint;
      continue when pf.id is null or pf.estado in ('cambio', 'rechazada', 'anulada');
      n := coalesce(jsonb_array_length(f->'enviada'), 0);
      update prov_facturas set
        estado = case when n > 0 then 'enviada' when f->>'validada_at' is not null then 'validada' else 'recibida' end,
        enviada_at = case when n > 0 then coalesce(enviada_at, (f->'enviada'->0->>'at')::timestamptz) else enviada_at end,
        fecha_pago = nullif(f->>'fecha_pago', '')::date
       where id = pf.id;
      if n > 0 and pf.estado <> 'enviada' then
        select iv.* into i from prov_invitaciones iv where iv.id = pf.invitacion_id;
        perform public.prov_correo(pf.company_id, i.email, 'Factura ' || pf.numero || ' enviada a financiero',
          'Hola,' || chr(10) || chr(10) || 'Vuestra factura ' || pf.numero || ' ya tiene el visto bueno de Obras y está en el departamento financiero para su pago.'
          || coalesce(chr(10) || 'Fecha de pago prevista: ' || to_char(nullif(f->>'fecha_pago', '')::date, 'DD/MM/YYYY') || '.', '')
          || chr(10) || chr(10) || '{PORTAL}' || chr(10) || chr(10) || 'Obras Provalliance', null);
      end if;
    end if;
  end loop;
  -- líneas del portal quitadas de la ficha sin pasar por «rechazar» o «pedir cambio»
  for f in select * from jsonb_array_elements(coalesce(old.data->'facturas', '[]'::jsonb)) loop
    continue when f->>'origen' is distinct from 'portal';
    continue when exists (select 1 from jsonb_array_elements(coalesce(new.data->'facturas', '[]'::jsonb)) y where y->>'id' = f->>'id');
    if f ? 'prov_factura_id' then
      update prov_facturas set estado = 'anulada', comentario = coalesce(comentario, 'Retirada de la ficha por Provalliance')
       where id = (f->>'prov_factura_id')::bigint and estado in ('recibida', 'validada', 'enviada');
    elsif f ? 'oferta_id' then
      update prov_ofertas set estado = 'enviada', linea_id = null, decidida_por = null, decidida_at = null
       where id = (f->>'oferta_id')::bigint and estado = 'elegida';
    end if;
  end loop;
  return new;
end $$;
-- Las líneas del portal no se pierden si una pantalla con datos viejos guarda la lista de facturas entera (las fichas
-- se guardan completas): solo salen de la ficha por «Rechazar» o «Pedir cambio» (prov_linea_quitar).
create or replace function public.prov_guarda() returns trigger
language plpgsql set search_path = public as $$
declare f jsonb; add jsonb := '[]'::jsonb;
begin
  if new.parent_id is not null or coalesce(current_setting('prov.quitar', true), '') = 'si' then return new; end if;
  if new.data->'facturas' is not distinct from old.data->'facturas' then return new; end if;
  for f in select * from jsonb_array_elements(coalesce(old.data->'facturas', '[]'::jsonb)) loop
    if f->>'origen' = 'portal' and not exists (select 1 from jsonb_array_elements(coalesce(new.data->'facturas', '[]'::jsonb)) y where y->>'id' = f->>'id') then
      add := add || jsonb_build_array(f);
    end if;
  end loop;
  if jsonb_array_length(add) > 0 then
    new.data := jsonb_set(coalesce(new.data, '{}'::jsonb), '{facturas}', coalesce(new.data->'facturas', '[]'::jsonb) || add);
  end if;
  return new;
end $$;
drop trigger if exists prov_guarda on public.items;
create trigger prov_guarda before update of data on public.items for each row execute function public.prov_guarda();

drop trigger if exists prov_sync on public.items;
create trigger prov_sync after update of data on public.items
  for each row when (new.parent_id is null) execute function public.prov_sync();
