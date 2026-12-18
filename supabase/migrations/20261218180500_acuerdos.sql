-- Acuerdos de franquicia con firma (18/12/2026): plan de pago de deuda y bonificación de royalty.
-- Circuito: el área manager propone → su responsable aprueba → se genera el PDF con la plantilla vigente →
-- firman el franquiciado y la compañía con código por correo (firma propia de Synqalia, lib/firma) →
-- el firmado, con su hoja de evidencias, va a los firmantes, a jurídico y a financiero.
-- PostgreSQL estándar: la lógica de negocio (numeración, estados, permisos, cuotas, evidencias encadenadas)
-- está aquí o en el código propio; solo me_email()/app_empresa_actual() leen la identidad de la sesión.
-- Cola genérica «trabajos» compartida con Comunicaciones (tipos «com.*» → com_tick(); «acuerdos.*» → función acuerdos).

-- 0) Cola de trabajos en segundo plano (misma forma que Comunicaciones)
create table if not exists public.trabajos (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  tipo          text not null,
  payload       jsonb not null default '{}'::jsonb,
  estado        text not null default 'pendiente' check (estado in ('pendiente','en_curso','hecho','error')),
  intentos      int not null default 0,
  programado_at timestamptz not null default now(),
  error         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists trabajos_pend_idx on public.trabajos (estado, programado_at) where estado in ('pendiente','en_curso');
alter table public.trabajos enable row level security;
revoke all on public.trabajos from anon, authenticated;

do $$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'trabajo_encolar') then
    execute $f$
      create function public.trabajo_encolar(p_company text, p_tipo text, p_payload jsonb) returns bigint
      language sql security definer set search_path = public as $q$
        insert into trabajos(company_id, tipo, payload) values (p_company, p_tipo, coalesce(p_payload, '{}'::jsonb)) returning id
      $q$;
      revoke all on function public.trabajo_encolar(text, text, jsonb) from public;
    $f$;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute 'revoke all on function public.trabajo_encolar(text, text, jsonb) from anon, authenticated';
    end if;
  end if;
end $$;

-- Tomar trabajos «acuerdos.*» (solo el trabajador, con el rol de servicio). FOR UPDATE SKIP LOCKED: varios trabajadores no chocan.
create or replace function public.acuerdos_tomar_trabajos(p_max int default 10) returns setof public.trabajos
language sql security definer set search_path = public as $$
  update trabajos t set estado = 'en_curso', intentos = t.intentos + 1, updated_at = now()
   where t.id in (select id from trabajos
                   where tipo like 'acuerdos.%'
                     and (estado = 'pendiente' or (estado = 'en_curso' and updated_at < now() - interval '10 minutes'))
                     and programado_at <= now() and intentos < 5
                   order by programado_at limit p_max for update skip locked)
  returning t.*
$$;
create or replace function public.acuerdos_trabajo_fin(p_id bigint, p_error text default null) returns void
language sql security definer set search_path = public as $$
  update trabajos set estado = case when p_error is null then 'hecho' when intentos >= 5 then 'error' else 'pendiente' end,
         error = p_error, updated_at = now(),
         programado_at = case when p_error is null then programado_at else now() + (intentos * interval '2 minutes') end
   where id = p_id
$$;

-- 1) Ajustes por empresa: destinatarios del firmado (de members/directorio), remitente y límites de jurídico
create table if not exists public.acuerdo_ajustes (
  company_id   text primary key,
  juridico     text[] not null default '{}',
  financiero   text[] not null default '{}',
  remitente    text,                      -- buzón desde el que salen los correos (hoy, cuenta Microsoft conectada)
  compania     jsonb not null default '{}'::jsonb,  -- nombre, cif, ciudad para las plantillas
  limites      jsonb not null default '{"max_cuotas": 24, "max_bonif_pct": 50}'::jsonb,
  updated_by   text,
  updated_at   timestamptz not null default now()
);
alter table public.acuerdo_ajustes enable row level security;

-- 2) Plantillas versionadas (jurídico/administradores las editan; cada acuerdo guarda con qué versión se hizo)
create table if not exists public.acuerdo_plantillas (
  id          bigint generated always as identity primary key,
  company_id  text not null default public.app_empresa_actual(),
  tipo        text not null check (tipo in ('plan_pago','bonificacion')),
  version     int not null,
  titulo      text not null,
  cuerpo      text not null,
  nivel_firma text not null default 'basica' check (nivel_firma in ('basica','reforzada','proveedor')),
  validada_por text,
  validada_at timestamptz,
  activa      boolean not null default true,
  created_by  text default public.me_email(),
  created_at  timestamptz not null default now(),
  unique (company_id, tipo, version)
);
alter table public.acuerdo_plantillas enable row level security;

-- 3) Numeración por empresa, tipo y año (PP-2026-0001 / BR-2026-0001), con bloqueo de fila
create table if not exists public.acuerdo_contadores (
  company_id text not null,
  prefijo    text not null,
  anio       int not null,
  ultimo     int not null default 0,
  primary key (company_id, prefijo, anio)
);
alter table public.acuerdo_contadores enable row level security;
revoke all on public.acuerdo_contadores from anon, authenticated;

-- 4) Acuerdos
create table if not exists public.acuerdos (
  id               bigint generated always as identity primary key,
  company_id       text not null default public.app_empresa_actual(),
  tipo             text not null check (tipo in ('plan_pago','bonificacion')),
  numero           text,
  estado           text not null default 'borrador' check (estado in
                    ('borrador','pendiente','devuelto','rechazado','aprobado','en_firma','firmado','anulado','caducado')),
  local_id         bigint,                 -- ficha única del local (tabla locales, cuando exista)
  locales          bigint[] not null default '{}',
  local_nombre     text,
  tercero_x3       text,                   -- tercero facturado del franquiciado en X3 (casa con la deuda)
  franquiciado     jsonb not null default '{}'::jsonb,  -- sociedad, cif, domicilio, representante, dni, email, movil
  datos            jsonb not null default '{}'::jsonb,  -- importes, calendario, periodo, motivo, condiciones
  importe          numeric(14,2),
  desde            date,
  hasta            date,
  plantilla_id     bigint references public.acuerdo_plantillas(id),
  plantilla_version int,
  nivel_firma      text not null default 'basica' check (nivel_firma in ('basica','reforzada','proveedor')),
  revision_juridica boolean not null default false,
  propuesto_por    text not null default public.me_email(),
  propuesto_at     timestamptz,
  aprobador        text,
  decidido_por     text,
  decidido_at      timestamptz,
  nota_decision    text,
  peticion_id      text,                   -- com_peticiones.id cuando exista el circuito de Comunicaciones
  pdf_ref          text,                   -- «sq:acuerdos/…» documento para firmar
  pdf_sha256       text,
  firmado_ref      text,                   -- PDF final con hoja de evidencias
  firmado_sha256   text,
  firmado_at       timestamptz,
  enviado_a        text[] not null default '{}',
  proveedor        text not null default 'synqalia',
  proveedor_ref    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists acuerdos_numero_uq on public.acuerdos (company_id, numero) where numero is not null;
create index if not exists acuerdos_company_idx on public.acuerdos (company_id, estado, created_at desc);
create index if not exists acuerdos_tercero_idx on public.acuerdos (company_id, tercero_x3);
create index if not exists acuerdos_local_idx on public.acuerdos (company_id, local_id);
alter table public.acuerdos enable row level security;

-- 5) Firmantes (los tokens y códigos se guardan solo como hash)
create table if not exists public.acuerdo_firmantes (
  id            bigint generated always as identity primary key,
  company_id    text not null,
  acuerdo_id    bigint not null references public.acuerdos(id) on delete cascade,
  orden         int not null,
  parte         text not null check (parte in ('franquiciado','compania')),
  nombre        text not null,
  cargo         text,
  dni           text,
  email         text not null,
  movil         text,
  estado        text not null default 'pendiente' check (estado in ('pendiente','enviado','abierto','firmado','rechazado')),
  token_hash    text unique,
  token_caduca  timestamptz,
  otp_hash      text, otp_caduca timestamptz, otp_intentos int not null default 0, otp_ok_at timestamptz,
  sms_hash      text, sms_caduca timestamptz, sms_intentos int not null default 0, sms_ok_at timestamptz,
  enviado_at    timestamptz, abierto_at timestamptz, firmado_at timestamptz, recordado_at timestamptz,
  ip            text,
  user_agent    text,
  motivo_rechazo text,
  unique (acuerdo_id, orden)
);
alter table public.acuerdo_firmantes enable row level security;
revoke all on public.acuerdo_firmantes from anon, authenticated;

-- 6) Evidencias: registro solo de añadir, encadenado por hash (si se toca una fila, la cadena deja de cuadrar)
create table if not exists public.acuerdo_eventos (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  acuerdo_id  bigint not null references public.acuerdos(id) on delete cascade,
  firmante_id bigint references public.acuerdo_firmantes(id) on delete set null,
  tipo        text not null,
  actor       text,
  ip          text,
  user_agent  text,
  detalle     jsonb not null default '{}'::jsonb,
  at          timestamptz not null default clock_timestamp(),
  hash_prev   text,
  hash        text not null
);
create index if not exists acuerdo_eventos_idx on public.acuerdo_eventos (acuerdo_id, id);
alter table public.acuerdo_eventos enable row level security;
revoke insert, update, delete on public.acuerdo_eventos from anon, authenticated;

create or replace function public.acuerdo_evento(p_acuerdo bigint, p_tipo text, p_actor text default null,
  p_firmante bigint default null, p_ip text default null, p_ua text default null, p_detalle jsonb default '{}'::jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_prev text; v_comp text; v_at timestamptz := clock_timestamp(); v_hash text; v_id bigint;
begin
  select company_id into v_comp from acuerdos where id = p_acuerdo for update;
  select hash into v_prev from acuerdo_eventos where acuerdo_id = p_acuerdo order by id desc limit 1;
  v_hash := encode(sha256(convert_to(concat_ws('|', coalesce(v_prev, ''), p_acuerdo, p_tipo, coalesce(p_actor, ''),
              coalesce(p_firmante::text, ''), coalesce(p_ip, ''), coalesce(p_ua, ''), coalesce(p_detalle, '{}'::jsonb)::text,
              to_char(v_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')), 'UTF8')), 'hex');
  insert into acuerdo_eventos(company_id, acuerdo_id, firmante_id, tipo, actor, ip, user_agent, detalle, at, hash_prev, hash)
  values (v_comp, p_acuerdo, p_firmante, p_tipo, p_actor, p_ip, left(p_ua, 300), coalesce(p_detalle, '{}'::jsonb), v_at, v_prev, v_hash)
  returning id into v_id;
  insert into audit_log(company_id, accion, detalle)
  values (v_comp, 'acuerdo.' || p_tipo, jsonb_build_object('acuerdo', p_acuerdo, 'actor', p_actor, 'firmante', p_firmante) || coalesce(p_detalle, '{}'::jsonb));
  return v_id;
end $$;
revoke all on function public.acuerdo_evento(bigint, text, text, bigint, text, text, jsonb) from public;

-- 7) Cuotas del plan de pago
create table if not exists public.acuerdo_cuotas (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  acuerdo_id  bigint not null references public.acuerdos(id) on delete cascade,
  n           int not null,
  vence       date not null,
  importe     numeric(14,2) not null,
  pagada      boolean not null default false,
  pagada_at   timestamptz,
  marcada_por text,
  nota        text,
  unique (acuerdo_id, n)
);
alter table public.acuerdo_cuotas enable row level security;

-- 8) Quién ve qué (además, el servidor filtra siempre por empresa)
create or replace function public.acuerdo_lector(p_company text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from acuerdo_ajustes a where a.company_id = p_company
                 and public.me_email() = any (select lower(x) from unnest(a.juridico || a.financiero) x))
$$;
create or replace function public.acuerdo_ve(p_id bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from acuerdos a where a.id = p_id and a.company_id = public.app_empresa_actual()
                 and (lower(a.propuesto_por) = public.me_email() or lower(coalesce(a.aprobador, '')) = public.me_email()
                      or public.acuerdo_lector(a.company_id)))
$$;

drop policy if exists acuerdos_sel on public.acuerdos;
create policy acuerdos_sel on public.acuerdos for select using (public.acuerdo_ve(id));
drop policy if exists acuerdo_cuotas_sel on public.acuerdo_cuotas;
create policy acuerdo_cuotas_sel on public.acuerdo_cuotas for select using (public.acuerdo_ve(acuerdo_id));
drop policy if exists acuerdo_eventos_sel on public.acuerdo_eventos;
create policy acuerdo_eventos_sel on public.acuerdo_eventos for select using (public.acuerdo_ve(acuerdo_id));
drop policy if exists acuerdo_plantillas_sel on public.acuerdo_plantillas;
create policy acuerdo_plantillas_sel on public.acuerdo_plantillas for select using (company_id = public.app_empresa_actual());
drop policy if exists acuerdo_ajustes_sel on public.acuerdo_ajustes;
create policy acuerdo_ajustes_sel on public.acuerdo_ajustes for select using (company_id = public.app_empresa_actual());
-- Escrituras solo por funciones (abajo)
revoke insert, update, delete on public.acuerdos, public.acuerdo_cuotas, public.acuerdo_plantillas, public.acuerdo_ajustes from anon, authenticated;

-- Firmantes vistos desde Synqalia (sin hashes ni códigos)
create or replace function public.acuerdo_firmantes_de(p_id bigint) returns table (
  id bigint, orden int, parte text, nombre text, cargo text, email text, movil text, estado text,
  enviado_at timestamptz, abierto_at timestamptz, firmado_at timestamptz, motivo_rechazo text)
language sql stable security definer set search_path = public as $$
  select f.id, f.orden, f.parte, f.nombre, f.cargo, f.email,
         case when f.movil is null then null else '•••• ' || right(regexp_replace(f.movil, '\D', '', 'g'), 4) end,
         f.estado, f.enviado_at, f.abierto_at, f.firmado_at, f.motivo_rechazo
    from acuerdo_firmantes f where f.acuerdo_id = p_id and public.acuerdo_ve(p_id) order by f.orden
$$;

-- Deuda de la ficha del local («En manos de»): se mueve solo si la función de la ficha ya existe
create or replace function public.acuerdo_deuda(p_id bigint, p_valor text, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
declare v_a acuerdos;
begin
  select * into v_a from acuerdos where id = p_id;
  if v_a.tipo = 'plan_pago' and v_a.tercero_x3 is not null and exists (select 1 from pg_proc where proname = 'deuda_en_manos_de') then
    execute 'select public.deuda_en_manos_de($1, $2, $3, $4)' using v_a.company_id, v_a.tercero_x3, p_valor, p_nota;
  end if;
end $$;
revoke all on function public.acuerdo_deuda(bigint, text, text) from public;

-- 9) Proponer (crea o actualiza un borrador y lo pasa a «pendiente» de aprobación)
create or replace function public.acuerdo_proponer(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  me text := public.me_email(); comp text := public.app_empresa_actual();
  v_id bigint := nullif(p->>'id', '')::bigint; v_tipo text := p->>'tipo';
  v_pl acuerdo_plantillas; v_ap text; v_lim jsonb; v_rev boolean := false; v_a acuerdos;
  v_imp numeric := nullif(p->>'importe', '')::numeric;
  v_n int := coalesce(jsonb_array_length(p->'datos'->'calendario'), 0);
begin
  if comp is null then raise exception 'sin_empresa'; end if;
  if v_tipo not in ('plan_pago','bonificacion') then raise exception 'tipo_no_valido'; end if;
  select * into v_pl from acuerdo_plantillas where company_id = comp and tipo = v_tipo and activa order by version desc limit 1;
  if v_pl.id is null then raise exception 'sin_plantilla'; end if;
  if v_tipo = 'plan_pago' then
    if v_n = 0 then raise exception 'calendario_vacio'; end if;
    if abs(coalesce(v_imp, 0) - (select coalesce(sum((c->>'importe')::numeric), 0) from jsonb_array_elements(p->'datos'->'calendario') c)
           - coalesce(nullif(p->'datos'->>'entrada', '')::numeric, 0)) > 0.05 then
      raise exception 'calendario_no_cuadra';
    end if;
  end if;
  select limites into v_lim from acuerdo_ajustes where company_id = comp;
  v_lim := coalesce(v_lim, '{"max_cuotas": 24, "max_bonif_pct": 50}'::jsonb);
  v_rev := (v_tipo = 'plan_pago' and (v_n > (v_lim->>'max_cuotas')::int or coalesce((p->'datos'->>'quita')::numeric, 0) > 0))
        or (v_tipo = 'bonificacion' and coalesce((p->'datos'->>'porcentaje')::numeric, 0) > (v_lim->>'max_bonif_pct')::numeric);
  -- Aprueba su responsable (members.supervisor); si no tiene, un administrador
  select lower(nullif(supervisor, '')) into v_ap from members where lower(email) = me and company_id = comp;
  if v_ap is null or v_ap = me then
    select lower(email) into v_ap from members where company_id = comp and role = 'admin' and lower(email) <> me order by created_at limit 1;
  end if;
  if v_ap is null then v_ap := me; end if;
  if v_id is not null then
    select * into v_a from acuerdos where id = v_id and company_id = comp for update;
    if v_a.id is null or (lower(v_a.propuesto_por) <> me and not public.is_admin()) then raise exception 'no_autorizado'; end if;
    if v_a.estado not in ('borrador','devuelto') then raise exception 'no_editable'; end if;
  else
    insert into acuerdos(company_id, tipo, propuesto_por) values (comp, v_tipo, me) returning * into v_a;
  end if;
  update acuerdos set
    tipo = v_tipo, estado = case when coalesce((p->>'borrador')::boolean, false) then 'borrador' else 'pendiente' end,
    local_id = nullif(p->>'local_id', '')::bigint,
    locales = coalesce((select array_agg(x::bigint) from jsonb_array_elements_text(p->'locales') x), '{}'),
    local_nombre = nullif(p->>'local_nombre', ''), tercero_x3 = nullif(p->>'tercero_x3', ''),
    franquiciado = coalesce(p->'franquiciado', '{}'::jsonb), datos = coalesce(p->'datos', '{}'::jsonb),
    importe = v_imp, desde = nullif(p->>'desde', '')::date, hasta = nullif(p->>'hasta', '')::date,
    plantilla_id = v_pl.id, plantilla_version = v_pl.version, nivel_firma = v_pl.nivel_firma,
    revision_juridica = v_rev, aprobador = v_ap, propuesto_at = now(), updated_at = now()
  where id = v_a.id;
  if not coalesce((p->>'borrador')::boolean, false) then
    perform public.acuerdo_evento(v_a.id, 'propuesto', me, null, null, null,
      jsonb_build_object('aprobador', v_ap, 'importe', v_imp, 'revision_juridica', v_rev));
    perform public.aviso_crear(v_ap, 'peticion',
      case v_tipo when 'plan_pago' then 'Te piden aprobar un plan de pago' else 'Te piden aprobar una bonificación de royalty' end,
      coalesce(p->'franquiciado'->>'sociedad', '') || coalesce(' · ' || public.aviso_eur(v_imp), ''),
      './acuerdos.html?id=' || v_a.id, me, null, null, comp);
    perform public.acuerdo_deuda(v_a.id, 'Legal', 'Plan de pago propuesto');
  end if;
  return v_a.id;
end $$;

-- 10) Decidir (aprobar, devolver con comentarios o rechazar)
create or replace function public.acuerdo_decidir(p_id bigint, p_decision text, p_nota text default null) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; v_pref text; v_num text; v_anio int := extract(year from now())::int; v_ult int;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if v_a.estado <> 'pendiente' then raise exception 'ya_decidido'; end if;
  if lower(coalesce(v_a.aprobador, '')) <> me and not public.is_admin() then raise exception 'no_autorizado'; end if;
  if p_decision not in ('aprobado','devuelto','rechazado') then raise exception 'decision_no_valida'; end if;
  if p_decision = 'aprobado' then
    v_pref := case v_a.tipo when 'plan_pago' then 'PP' else 'BR' end;
    insert into acuerdo_contadores(company_id, prefijo, anio, ultimo) values (v_a.company_id, v_pref, v_anio, 1)
      on conflict (company_id, prefijo, anio) do update set ultimo = acuerdo_contadores.ultimo + 1
      returning ultimo into v_ult;
    v_num := v_pref || '-' || v_anio || '-' || lpad(v_ult::text, 4, '0');
    update acuerdos set numero = v_num where id = p_id;
    -- Cuotas del plan de pago
    if v_a.tipo = 'plan_pago' then
      delete from acuerdo_cuotas where acuerdo_id = p_id;
      insert into acuerdo_cuotas(company_id, acuerdo_id, n, vence, importe)
      select v_a.company_id, p_id, row_number() over (order by (c->>'vence')::date), (c->>'vence')::date, (c->>'importe')::numeric
        from jsonb_array_elements(v_a.datos->'calendario') c;
    end if;
    perform public.trabajo_encolar(v_a.company_id, 'acuerdos.generar', jsonb_build_object('acuerdo_id', p_id));
  end if;
  update acuerdos set estado = p_decision, decidido_por = me, decidido_at = now(), nota_decision = nullif(p_nota, ''), updated_at = now()
   where id = p_id;
  perform public.acuerdo_evento(p_id, p_decision, me, null, null, null, jsonb_build_object('nota', nullif(p_nota, ''), 'numero', v_num));
  if p_decision = 'rechazado' then perform public.acuerdo_deuda(p_id, 'Franquicias', 'Plan de pago rechazado'); end if;
  perform public.aviso_crear(v_a.propuesto_por, 'decision',
    case p_decision when 'aprobado' then 'Acuerdo aprobado' when 'devuelto' then 'Te devuelven un acuerdo para cambiarlo' else 'Acuerdo rechazado' end,
    coalesce(v_num || ' · ', '') || coalesce(v_a.franquiciado->>'sociedad', '') || coalesce(' · «' || nullif(p_nota, '') || '»', ''),
    './acuerdos.html?id=' || p_id, me, null, null, v_a.company_id);
  return coalesce(v_num, p_decision);
end $$;

-- 11) Enviar a firmar: fija los firmantes (orden: franquiciado y después la compañía) y encola el envío
create or replace function public.acuerdo_enviar_firma(p_id bigint, p_firmantes jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; f jsonb; i int := 0; v_aj acuerdo_ajustes;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if lower(v_a.propuesto_por) <> me and lower(coalesce(v_a.aprobador, '')) <> me and not public.is_admin() then raise exception 'no_autorizado'; end if;
  if v_a.estado <> 'aprobado' or v_a.pdf_ref is null then raise exception 'no_listo'; end if;
  select * into v_aj from acuerdo_ajustes where company_id = v_a.company_id;
  if v_aj.company_id is null or cardinality(v_aj.juridico) = 0 or cardinality(v_aj.financiero) = 0 then raise exception 'faltan_destinatarios'; end if;
  if jsonb_array_length(coalesce(p_firmantes, '[]'::jsonb)) < 2 then raise exception 'faltan_firmantes'; end if;
  delete from acuerdo_firmantes where acuerdo_id = p_id;
  for f in select * from jsonb_array_elements(p_firmantes) loop
    i := i + 1;
    if coalesce(f->>'email', '') !~ '^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$' or coalesce(trim(f->>'nombre'), '') = '' then raise exception 'firmante_no_valido'; end if;
    if v_a.nivel_firma = 'reforzada' and coalesce(f->>'movil', '') = '' then raise exception 'falta_movil'; end if;
    insert into acuerdo_firmantes(company_id, acuerdo_id, orden, parte, nombre, cargo, dni, email, movil)
    values (v_a.company_id, p_id, i, case when f->>'parte' = 'compania' then 'compania' else 'franquiciado' end,
            trim(f->>'nombre'), nullif(f->>'cargo', ''), nullif(f->>'dni', ''), lower(trim(f->>'email')), nullif(f->>'movil', ''));
  end loop;
  update acuerdos set estado = 'en_firma', updated_at = now() where id = p_id;
  perform public.acuerdo_evento(p_id, 'enviado_firma', me, null, null, null, jsonb_build_object('firmantes', i));
  perform public.trabajo_encolar(v_a.company_id, 'acuerdos.enviar', jsonb_build_object('acuerdo_id', p_id));
end $$;

-- 12) Anular (antes de que esté firmado)
create or replace function public.acuerdo_anular(p_id bigint, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if lower(v_a.propuesto_por) <> me and lower(coalesce(v_a.aprobador, '')) <> me and not public.is_admin() then raise exception 'no_autorizado'; end if;
  if v_a.estado in ('firmado','anulado') then raise exception 'no_anulable'; end if;
  update acuerdos set estado = 'anulado', updated_at = now() where id = p_id;
  update acuerdo_firmantes set token_hash = null, token_caduca = null where acuerdo_id = p_id;
  perform public.acuerdo_evento(p_id, 'anulado', me, null, null, null, jsonb_build_object('nota', p_nota));
  perform public.acuerdo_deuda(p_id, 'Franquicias', 'Plan de pago anulado');
end $$;

-- 13) Cuotas: marcar pagada (financiero, administradores)
create or replace function public.acuerdo_cuota_pagada(p_cuota bigint, p_pagada boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_c acuerdo_cuotas;
begin
  select * into v_c from acuerdo_cuotas where id = p_cuota and company_id = public.app_empresa_actual();
  if v_c.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_lector(v_c.company_id) then raise exception 'no_autorizado'; end if;
  update acuerdo_cuotas set pagada = p_pagada, pagada_at = case when p_pagada then now() end, marcada_por = public.me_email() where id = p_cuota;
  perform public.acuerdo_evento(v_c.acuerdo_id, case when p_pagada then 'cuota_pagada' else 'cuota_pendiente' end, public.me_email(), null, null, null,
    jsonb_build_object('cuota', v_c.n, 'importe', v_c.importe));
end $$;

-- 14) Ajustes y plantillas (administradores)
create or replace function public.acuerdo_guardar_ajustes(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare comp text := public.app_empresa_actual(); me text := public.me_email(); x text;
begin
  if not public.is_admin() then raise exception 'no_autorizado'; end if;
  -- Solo contactos de la organización: usuarios o directorio
  for x in select lower(v) from jsonb_array_elements_text(coalesce(p->'juridico', '[]') || coalesce(p->'financiero', '[]')) v loop
    if not exists (select 1 from members where company_id = comp and lower(email) = x)
       and not exists (select 1 from directorio where company_id = comp and lower(email) = x) then
      raise exception 'contacto_no_valido: %', x;
    end if;
  end loop;
  insert into acuerdo_ajustes(company_id, juridico, financiero, remitente, compania, limites, updated_by, updated_at)
  values (comp,
          coalesce((select array_agg(distinct lower(v)) from jsonb_array_elements_text(p->'juridico') v), '{}'),
          coalesce((select array_agg(distinct lower(v)) from jsonb_array_elements_text(p->'financiero') v), '{}'),
          nullif(lower(p->>'remitente'), ''), coalesce(p->'compania', '{}'::jsonb), coalesce(p->'limites', '{"max_cuotas": 24, "max_bonif_pct": 50}'::jsonb), me, now())
  on conflict (company_id) do update set juridico = excluded.juridico, financiero = excluded.financiero,
    remitente = coalesce(excluded.remitente, acuerdo_ajustes.remitente),
    compania = coalesce(p->'compania', acuerdo_ajustes.compania),
    limites = coalesce(p->'limites', acuerdo_ajustes.limites), updated_by = me, updated_at = now();
  insert into audit_log(company_id, accion, detalle) values (comp, 'acuerdo.ajustes', p || jsonb_build_object('por', me));
end $$;

create or replace function public.acuerdo_plantilla_guardar(p_tipo text, p_titulo text, p_cuerpo text, p_nivel text, p_validada boolean)
returns int language plpgsql security definer set search_path = public as $$
declare comp text := public.app_empresa_actual(); me text := public.me_email(); v int;
begin
  if not public.is_admin() then raise exception 'no_autorizado'; end if;
  select coalesce(max(version), 0) + 1 into v from acuerdo_plantillas where company_id = comp and tipo = p_tipo;
  update acuerdo_plantillas set activa = false where company_id = comp and tipo = p_tipo;
  insert into acuerdo_plantillas(company_id, tipo, version, titulo, cuerpo, nivel_firma, validada_por, validada_at, activa, created_by)
  values (comp, p_tipo, v, p_titulo, p_cuerpo, coalesce(p_nivel, 'basica'),
          case when p_validada then me end, case when p_validada then now() end, true, me);
  insert into audit_log(company_id, accion, detalle) values (comp, 'acuerdo.plantilla', jsonb_build_object('tipo', p_tipo, 'version', v, 'por', me, 'validada', p_validada));
  return v;
end $$;

-- 15) Contactos de la organización para elegir destinatarios (usuarios + directorio)
create or replace function public.acuerdo_contactos() returns table (email text, nombre text)
language sql stable security definer set search_path = public as $$
  select lower(email), name from members where company_id = public.app_empresa_actual()
  union
  select lower(email), name from directorio where company_id = public.app_empresa_actual()
  order by 2
$$;

-- 16) Permisos de ejecución
do $$ declare f text; begin
  foreach f in array array[
    'public.acuerdos_tomar_trabajos(int)', 'public.acuerdos_trabajo_fin(bigint, text)',
    'public.acuerdo_evento(bigint, text, text, bigint, text, text, jsonb)',
    'public.acuerdo_deuda(bigint, text, text)', 'public.acuerdos_check_cron(text)'] loop
    begin
      execute 'revoke all on function ' || f || ' from public';
      if exists (select 1 from pg_roles where rolname = 'authenticated') then
        execute 'revoke all on function ' || f || ' from anon, authenticated';
      end if;
    exception when undefined_function then null;
    end;
  end loop;
end $$;

-- 17) Cubo privado «acuerdos» (lib/storage): solo el servidor sube y firma enlaces que caducan
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('acuerdos', 'acuerdos', false) on conflict (id) do nothing;
  end if;
end $$;

-- 18) Comprobación del secreto del cron (vault) para el trabajador
create or replace function public.acuerdos_check_cron(p text) returns boolean
language sql security definer set search_path = '' as $$
  select exists(select 1 from vault.decrypted_secrets where name = 'acuerdos_cron_secret' and decrypted_secret = p);
$$;
revoke all on function public.acuerdos_check_cron(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.acuerdos_check_cron(text) from anon, authenticated;
  end if;
end $$;

-- 19) Plantillas iniciales (borrador para que jurídico las valide)
insert into public.acuerdo_plantillas(company_id, tipo, version, titulo, cuerpo, nivel_firma, created_by)
select 'provalliance', 'plan_pago', 1, 'Acuerdo de reconocimiento de deuda y plan de pago', $t$# ACUERDO DE RECONOCIMIENTO DE DEUDA Y PLAN DE PAGO

En {{ciudad}}, a {{fecha}}.

## REUNIDOS

De una parte, {{compania.nombre}}, con CIF {{compania.cif}}, representada por {{compania.firmante}} (en adelante, «la Compañía»).

De otra parte, {{franquiciado.sociedad}}, con CIF {{franquiciado.cif}} y domicilio en {{franquiciado.domicilio}}, representada por {{franquiciado.representante}}, con DNI {{franquiciado.dni}} (en adelante, «el Franquiciado»), titular del salón {{local}}.

Ambas partes se reconocen capacidad suficiente para este acto y

## EXPONEN

Que el Franquiciado mantiene con la Compañía un contrato de franquicia en vigor y, a la fecha de este acuerdo, tiene pendientes de pago las cantidades que se detallan a continuación. Ambas partes desean fijar un calendario para su pago.

## CLÁUSULAS

PRIMERA. Reconocimiento de deuda. El Franquiciado reconoce adeudar a la Compañía la cantidad de {{importe}}, correspondiente a: {{detalle_deuda}}.

SEGUNDA. Plan de pago. El Franquiciado abonará la deuda con una entrada de {{entrada}} y el resto según este calendario:

{{tabla_cuotas}}

Los pagos se harán por {{forma_pago}}.

TERCERA. Intereses. {{intereses}}

CUARTA. Vencimiento anticipado. El impago de cualquiera de las cuotas en su fecha permitirá a la Compañía dar por vencido el plan y reclamar de inmediato la totalidad de la deuda pendiente, más los intereses de demora legales.

QUINTA. Contrato de franquicia. Este acuerdo no modifica ni sustituye el contrato de franquicia, cuyas obligaciones siguen vigentes, ni supone renuncia de la Compañía a ninguna acción.

SEXTA. Condiciones particulares. {{condiciones}}

SÉPTIMA. Protección de datos. Los datos personales de este acuerdo se tratan para gestionar la relación de franquicia, conforme a la normativa vigente.

Y en prueba de conformidad, ambas partes firman este acuerdo electrónicamente.
$t$, 'basica', 'sistema'
where not exists (select 1 from public.acuerdo_plantillas where company_id = 'provalliance' and tipo = 'plan_pago');

insert into public.acuerdo_plantillas(company_id, tipo, version, titulo, cuerpo, nivel_firma, created_by)
select 'provalliance', 'bonificacion', 1, 'Acuerdo de bonificación temporal de royalty', $t$# ACUERDO DE BONIFICACIÓN TEMPORAL DE ROYALTY

En {{ciudad}}, a {{fecha}}.

## REUNIDOS

De una parte, {{compania.nombre}}, con CIF {{compania.cif}}, representada por {{compania.firmante}} (en adelante, «la Compañía»).

De otra parte, {{franquiciado.sociedad}}, con CIF {{franquiciado.cif}} y domicilio en {{franquiciado.domicilio}}, representada por {{franquiciado.representante}}, con DNI {{franquiciado.dni}} (en adelante, «el Franquiciado»), titular del salón {{local}}.

## EXPONEN

Que el Franquiciado ha solicitado una bonificación temporal del royalty por el siguiente motivo: {{motivo}}.

## CLÁUSULAS

PRIMERA. Bonificación. La Compañía bonifica al Franquiciado {{bonificacion}} del royalty del salón {{local}} durante el periodo del {{desde}} al {{hasta}}, ambos incluidos.

SEGUNDA. Condiciones. La bonificación se mantiene mientras el Franquiciado esté al corriente de sus pagos y cumpla estas condiciones: {{condiciones}}. Si las incumple, la bonificación queda sin efecto desde ese momento.

TERCERA. Carácter excepcional. Esta bonificación es excepcional y temporal. No modifica el royalty pactado en el contrato de franquicia, que se aplicará en su integridad al terminar el periodo, ni crea derecho a bonificaciones futuras.

CUARTA. Confidencialidad. Las partes mantendrán este acuerdo en reserva.

Y en prueba de conformidad, ambas partes firman este acuerdo electrónicamente.
$t$, 'basica', 'sistema'
where not exists (select 1 from public.acuerdo_plantillas where company_id = 'provalliance' and tipo = 'bonificacion');

-- 20) Ayudas solo para el servidor (rol de servicio)
-- Usuario de un correo (para enviar desde su Microsoft conectado). Única lectura de auth.users: al migrar, se cambia aquí.
create or replace function public.acuerdo_uid_de_email(p_email text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from auth.users where lower(email) = lower(p_email) limit 1
$$;
-- Aviso en la campana desde el servidor
create or replace function public.acuerdo_aviso_sistema(p_id bigint, p_email text, p_titulo text, p_texto text) returns void
language sql security definer set search_path = public as $$
  select public.aviso_crear(p_email, 'decision', p_titulo, p_texto, './acuerdos.html?id=' || p_id, 'synqalia', null, null,
                            (select company_id from acuerdos where id = p_id))
$$;
-- Tras la firma de todos: cerrar la petición de Comunicaciones y mover la deuda de la ficha, si ya existen
create or replace function public.acuerdo_tras_firma(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_a acuerdos;
begin
  select * into v_a from acuerdos where id = p_id;
  if v_a.peticion_id is not null and exists (select 1 from pg_proc where proname = 'com_peticion_hecha') then
    execute 'select public.com_peticion_hecha($1::bigint, $2)' using v_a.peticion_id, 'Firmado ' || v_a.numero;
  end if;
  perform public.acuerdo_deuda(p_id, 'En plan de pago', 'Firmado ' || v_a.numero);
  perform public.aviso_crear(v_a.propuesto_por, 'decision', 'Acuerdo firmado por todas las partes',
    v_a.numero || ' · ' || coalesce(v_a.franquiciado->>'sociedad', ''), './acuerdos.html?id=' || p_id, 'synqalia', null, null, v_a.company_id);
end $$;
do $$ declare f text; begin
  foreach f in array array['public.acuerdo_uid_de_email(text)', 'public.acuerdo_aviso_sistema(bigint, text, text, text)', 'public.acuerdo_tras_firma(bigint)'] loop
    execute 'revoke all on function ' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute 'revoke all on function ' || f || ' from anon, authenticated';
    end if;
  end loop;
end $$;

-- 21) Ficha única del local (tabla locales, ya en producción): FK y buscador para elegir el salón
do $$ begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'locales')
     and not exists (select 1 from pg_constraint where conname = 'acuerdos_local_fk') then
    alter table public.acuerdos add constraint acuerdos_local_fk foreign key (local_id) references public.locales(id);
  end if;
end $$;
-- Locales de la empresa con el titular y el tercero X3 de la etapa abierta (franquiciado actual)
create or replace function public.acuerdo_buscar_locales(p_q text) returns table (
  id bigint, dni text, nombre text, ciudad text, sociedad text, cif text, tercero_x3 text)
language sql stable security definer set search_path = public as $$
  select l.id, l.dni, l.nombre, l.ciudad, coalesce(e.titular, l.franquiciado, l.sociedad), e.cif, e.tercero_x3
    from locales l
    left join lateral (select * from local_etapas e where e.local_id = l.id and e.hasta is null order by e.desde desc nulls last limit 1) e on true
   where l.company_id = public.app_empresa_actual()
     and (coalesce(p_q, '') = '' or l.nombre ilike '%' || p_q || '%' or l.dni ilike '%' || p_q || '%'
          or coalesce(e.titular, l.franquiciado, '') ilike '%' || p_q || '%' or coalesce(e.tercero_x3, '') ilike '%' || p_q || '%')
   order by l.nombre limit 20
$$;
