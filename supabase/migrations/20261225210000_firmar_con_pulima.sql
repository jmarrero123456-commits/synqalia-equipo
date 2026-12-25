-- Silaquia · firmar con Pulima (25/12/2026, Jaime): cada empresa puede conectar su cuenta de Pulima pegando su clave. Es opcional: sin
-- clave no cambia nada y los acuerdos se siguen firmando con Silaquia.
-- · Desde la ficha del local (franquicias y expansión): mandar a firmar cualquier PDF y guardar allí el firmado, el certificado y el rastro.
-- · Desde un acuerdo aprobado: elegir Pulima en lugar de la firma de Silaquia. El cierre (correos, deuda, contrato) es el de siempre.
-- PostgreSQL estándar. La clave y el secreto de los avisos llegan ya cifrados por la aplicación (AES-GCM, TOKEN_KEY). Las llamadas a Pulima
-- las hace la función «pulima» en segundo plano (tabla trabajos, tipos «pulima.*»). pg_cron y pg_net son solo el reloj de hoy.

-- 1) Conexiones: una activa por empresa. Las anteriores se conservan mientras les queden envíos abiertos, porque Pulima solo enseña
--    cada envío a la clave que lo mandó; después se borra su clave.
create table if not exists public.firma_conexiones (
  id          uuid primary key default gen_random_uuid(),
  company_id  text not null,
  activa      boolean not null default true,
  clave       text check (clave like 'c1.%'),
  secreto     text check (secreto like 'c1.%'),
  clave_final text not null,
  cuenta      text,                              -- nombre de la empresa en Pulima
  prueba      boolean not null default false,    -- con clave de pruebas, lo firmado no tiene validez
  error       text,
  creada_por  text not null,
  creada_at   timestamptz not null default now(),
  quitada_at  timestamptz,
  unique (company_id, id)
);
create unique index if not exists firma_conexiones_activa on public.firma_conexiones (company_id) where activa;
alter table public.firma_conexiones enable row level security;
revoke all on public.firma_conexiones from public, anon, authenticated;

-- 2) Envíos
create table if not exists public.firma_envios (
  id                 bigint generated always as identity primary key,
  company_id         text not null,
  conexion_id        uuid not null,
  local_id           bigint references public.locales(id),
  acuerdo_id         bigint references public.acuerdos(id),
  nombre             text not null check (btrim(nombre) <> '' and length(nombre) <= 150),
  prueba             boolean not null default false,
  estado             text not null default 'pendiente' check (estado in ('pendiente', 'preparando', 'en_firma', 'completado', 'rechazado', 'caducado', 'retirado', 'fallido')),
  motivo             text,
  firmantes          jsonb not null check (jsonb_typeof(firmantes) = 'array'),
  historial          jsonb not null default '[]'::jsonb,
  externo_id         text,
  peticion           uuid not null default gen_random_uuid(), -- número de la petición: repetirla no duplica el envío
  original_ref       text not null,
  original_sha256    text not null,
  firmado_ref        text,
  firmado_sha256     text,
  certificado_ref    text,
  certificado_sha256 text,
  caduca_at          timestamptz,
  cerrado_at         timestamptz,
  retirar_at         timestamptz,                -- se ha pedido retirarlo; lo confirma Pulima
  consultado_at      timestamptz,
  creado_por         text not null,
  creado_at          timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  foreign key (company_id, conexion_id) references public.firma_conexiones (company_id, id),
  unique (conexion_id, externo_id),
  check (local_id is not null or acuerdo_id is not null),
  check (estado <> 'completado' or (firmado_ref is not null and certificado_ref is not null))
);
create index if not exists firma_envios_local on public.firma_envios (company_id, local_id, id desc);
create index if not exists firma_envios_acuerdo on public.firma_envios (acuerdo_id) where acuerdo_id is not null;
create index if not exists firma_envios_abiertos on public.firma_envios (consultado_at) where estado in ('pendiente', 'preparando', 'en_firma');
-- Un acuerdo no puede estar dos veces en firma
create unique index if not exists firma_envios_acuerdo_abierto on public.firma_envios (acuerdo_id) where acuerdo_id is not null and estado in ('pendiente', 'preparando', 'en_firma');
alter table public.firma_envios enable row level security;
revoke all on public.firma_envios from public, anon, authenticated;

create table if not exists public.firma_secretos (clave text primary key, valor text not null);
alter table public.firma_secretos enable row level security;
revoke all on public.firma_secretos from public, anon, authenticated;
insert into public.firma_secretos values ('cron_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict do nothing;

-- 3) Quién manda y ve documentos de un local: el administrador, quien lo lleva y Expansión. Solo franquicias y locales en estudio o apertura
create or replace function public.firma_ext_puede(p_local bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from locales l where l.id = p_local and l.company_id = app_empresa_actual() and local_ve(l.id)
    and (not coalesce(l.propio, false) or l.estado in ('estudio', 'apertura'))
    and (is_admin() or can_space('expansion') or lower(coalesce(l.responsable_email, '')) = me_email()
         or exists (select 1 from local_etapas e where e.local_id = l.id and e.hasta is null and lower(coalesce(e.responsable_email, '')) = me_email())))
$$;
create or replace function public.firma_ext_ve(p_company text, p_local bigint, p_acuerdo bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select p_company = app_empresa_actual() and case when p_acuerdo is null then firma_ext_puede(p_local) else acuerdo_ve(p_acuerdo) end
$$;
grant select on public.firma_envios to authenticated;
drop policy if exists firma_envios_sel on public.firma_envios;
create policy firma_envios_sel on public.firma_envios for select to authenticated using (public.firma_ext_ve(company_id, local_id, acuerdo_id));

-- Lo que la pantalla necesita saber de la conexión: nunca la clave
create or replace function public.firma_ext_estado() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('conectada', true, 'cuenta', c.cuenta, 'prueba', c.prueba, 'error', c.error, 'clave_final', c.clave_final,
      'desde', c.creada_at, 'por', c.creada_por)
    from firma_conexiones c where c.company_id = app_empresa_actual() and c.activa), '{"conectada": false}'::jsonb)
$$;

-- 4) Conectar y desconectar (los llama la función «pulima», que comprueba que es un administrador)
create or replace function public.firma_ext_conectar(p_company text, p_email text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('firma_ext:' || p_company, 0));
  update firma_conexiones set activa = false, quitada_at = now() where company_id = p_company and activa;
  insert into firma_conexiones(id, company_id, clave, secreto, clave_final, cuenta, prueba, creada_por)
  values ((p->>'id')::uuid, p_company, p->>'clave', p->>'secreto', p->>'clave_final', left(p->>'cuenta', 200), coalesce((p->>'prueba')::boolean, false), p_email);
  insert into audit_log(company_id, accion, detalle) values (p_company, 'firma_externa.conectar',
    jsonb_build_object('por', p_email, 'cuenta', left(p->>'cuenta', 200), 'clave_final', p->>'clave_final', 'prueba', p->'prueba'));
end $$;
create or replace function public.firma_ext_desconectar(p_company text, p_email text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update firma_conexiones set activa = false, quitada_at = now() where company_id = p_company and activa;
  if found then insert into audit_log(company_id, accion, detalle) values (p_company, 'firma_externa.desconectar', jsonb_build_object('por', p_email)); end if;
end $$;
-- Pulima ya no acepta la clave: se enseña en Ajustes y se avisa una vez a quien la puso
create or replace function public.firma_ext_clave_mal(p_conexion uuid, p_error text) returns void
language plpgsql security definer set search_path = public as $$
declare c firma_conexiones;
begin
  update firma_conexiones set error = p_error where id = p_conexion and error is distinct from p_error returning * into c;
  if c.id is not null and p_error is not null then
    perform aviso_crear(c.creada_por, 'decision', 'Pulima ya no acepta la clave', 'Crea otra en Pulima y pégala en los ajustes de acuerdos.', './acuerdos.html?ajustes=1', 'silaquia', null, null, c.company_id);
  end if;
end $$;

-- 5) Crear un envío desde la ficha. El archivo lo guarda antes la función «pulima», que comprueba el permiso con firma_ext_puede
create or replace function public.firma_ext_crear(p_company text, p_email text, p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare c firma_conexiones; v_id bigint;
begin
  select * into c from firma_conexiones where company_id = p_company and activa for share;
  if c.id is null then raise exception 'sin_conexion'; end if;
  if not exists (select 1 from locales where id = (p->>'local_id')::bigint and company_id = p_company) then raise exception 'no_existe'; end if;
  insert into firma_envios(company_id, conexion_id, local_id, nombre, prueba, firmantes, original_ref, original_sha256, creado_por)
  values (p_company, c.id, (p->>'local_id')::bigint, p->>'nombre', c.prueba, p->'firmantes', p->>'original_ref', p->>'original_sha256', p_email) returning id into v_id;
  insert into audit_log(company_id, accion, detalle) values (p_company, 'firma_externa.enviar', jsonb_build_object('envio', v_id, 'local', p->'local_id', 'por', p_email, 'sha256', p->>'original_sha256'));
  perform trabajo_encolar(p_company, 'pulima.enviar', jsonb_build_object('envio_id', v_id));
  return v_id;
end $$;

-- 6) Mandar un acuerdo aprobado. Mismas condiciones que acuerdo_enviar_firma; los firmantes no entran en acuerdo_firmantes hasta que firman
--    todos, para que nadie pueda firmarlo a la vez en Silaquia ni le lleguen dos recordatorios.
create or replace function public.firma_ext_acuerdo(p_id bigint, p_firmantes jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare me text := me_email(); v_a acuerdos; c firma_conexiones; f jsonb; v_fs jsonb := '[]'; v_parte text; v_id bigint; i int := 0;
begin
  select * into v_a from acuerdos where id = p_id and company_id = app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  if v_a.estado <> 'aprobado' or v_a.pdf_ref is null then raise exception 'no_listo'; end if;
  if v_a.tipo = 'renovacion' and v_a.datos->'legal_ok' is null then raise exception 'falta_legal'; end if;
  if v_a.nivel_firma = 'reforzada' then raise exception 'pulima_sin_sms'; end if;
  select * into c from firma_conexiones where company_id = v_a.company_id and activa for share;
  if c.id is null then raise exception 'sin_conexion'; end if;
  -- Lo firmado con una clave de pruebas no tiene validez: solo para las copias de prueba
  if c.prueba and v_a.prueba_de is null then raise exception 'clave_de_prueba'; end if;
  if jsonb_array_length(coalesce(p_firmantes, '[]'::jsonb)) < 2 then raise exception 'faltan_firmantes'; end if;
  for f in select * from jsonb_array_elements(p_firmantes) loop
    i := i + 1;
    if coalesce(f->>'email', '') !~ '^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$' or coalesce(trim(f->>'nombre'), '') = '' then raise exception 'firmante_no_valido'; end if;
    if exists (select 1 from jsonb_array_elements(v_fs) x where x->>'correo' = lower(trim(f->>'email'))) then raise exception 'correo_repetido'; end if;
    v_parte := case when f->>'parte' = 'compania' then 'compania' else 'franquiciado' end;
    v_fs := v_fs || jsonb_build_object('orden', i, 'parte', v_parte, 'nombre', left(trim(f->>'nombre'), 120), 'correo', lower(trim(f->>'email')), 'cargo', nullif(f->>'cargo', ''),
      'en_calidad_de', case v_parte when 'compania' then 'Por la compañía' else 'Por el franquiciado' end, 'estado', 'pendiente',
      -- El hueco de su firma en el documento. Aquí las páginas se cuentan desde 0 y en Pulima, desde 1
      'cajas', coalesce((select jsonb_agg(jsonb_build_object('pagina', (k->>'pag')::int + 1, 'x', k->'x', 'y', k->'y', 'ancho', k->'w', 'alto', k->'h'))
        from jsonb_array_elements(v_a.firma_cajas->'cajas') k where k->>'parte' = v_parte), '[]'::jsonb));
  end loop;
  if (select count(distinct x->>'parte') <> count(*) from jsonb_array_elements(v_fs) x) then raise exception 'firmante_no_valido'; end if;
  delete from acuerdo_firmantes where acuerdo_id = p_id; -- vista: los de un envío anterior quedan como retirados
  insert into firma_envios(company_id, conexion_id, local_id, acuerdo_id, nombre, prueba, firmantes, original_ref, original_sha256, creado_por)
  values (v_a.company_id, c.id, v_a.local_id, p_id, left(upper(left(acuerdo_tipo_txt(v_a.tipo), 1)) || substr(acuerdo_tipo_txt(v_a.tipo), 2) || coalesce(' ' || v_a.numero, ''), 150), c.prueba, v_fs, v_a.pdf_ref, v_a.pdf_sha256, me) returning id into v_id;
  update acuerdos set estado = 'en_firma', proveedor = 'pulima', proveedor_ref = v_id::text, updated_at = now() where id = p_id;
  perform acuerdo_evento(p_id, 'enviado_firma', me, null, null, null, jsonb_build_object('firmantes', i, 'proveedor', 'pulima', 'envio', v_id));
  perform trabajo_encolar(v_a.company_id, 'pulima.enviar', jsonb_build_object('envio_id', v_id));
  return v_id;
end $$;

-- 7) Retirar. Si todavía no ha salido se cierra aquí; si ya está en Pulima, lo anula el trabajador y lo confirma Pulima
create or replace function public.firma_ext_anular(p_envio bigint, p_por text) returns void
language plpgsql security definer set search_path = public as $$
declare e firma_envios;
begin
  select * into e from firma_envios where id = p_envio for update;
  if e.estado not in ('pendiente', 'preparando', 'en_firma') or e.retirar_at is not null then return; end if;
  update firma_envios set retirar_at = now(), updated_at = now(), estado = case when externo_id is null then 'retirado' else estado end,
    cerrado_at = case when externo_id is null then now() end where id = p_envio;
  insert into audit_log(company_id, accion, detalle) values (e.company_id, 'firma_externa.retirar', jsonb_build_object('envio', p_envio, 'por', p_por));
  if e.externo_id is not null then perform trabajo_encolar(e.company_id, 'pulima.retirar', jsonb_build_object('envio_id', p_envio)); end if;
end $$;
create or replace function public.firma_ext_retirar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare e firma_envios;
begin
  select * into e from firma_envios where id = p_id and company_id = app_empresa_actual();
  if e.id is null or e.acuerdo_id is not null or not firma_ext_puede(e.local_id) then raise exception 'no_autorizado'; end if;
  if e.estado not in ('pendiente', 'preparando', 'en_firma') then raise exception 'ya_cerrado'; end if;
  perform firma_ext_anular(p_id, me_email());
end $$;
-- Retirar o anular un acuerdo en Silaquia retira también su envío en Pulima
create or replace function public.firma_ext_acuerdo_sale() returns trigger
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if new.estado <> 'firmado' then
    for v in select id from firma_envios where acuerdo_id = new.id and estado in ('pendiente', 'preparando', 'en_firma') loop perform firma_ext_anular(v, me_email()); end loop;
    update acuerdos set proveedor = default, proveedor_ref = null where id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists firma_ext_acuerdo_sale on public.acuerdos;
create trigger firma_ext_acuerdo_sale after update of estado on public.acuerdos for each row
  when (old.estado = 'en_firma' and new.estado <> 'en_firma' and new.proveedor = 'pulima') execute function public.firma_ext_acuerdo_sale();

-- 8) Lo que usa el trabajador
create or replace function public.firma_ext_leer(p_company text, p_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(e) || jsonb_build_object('clave', c.clave, 'conexion_error', c.error, 'referencia', coalesce(a.numero, 'silaquia-' || e.id))
    from firma_envios e join firma_conexiones c on c.id = e.conexion_id left join acuerdos a on a.id = e.acuerdo_id
   where e.id = p_id and e.company_id = p_company
$$;
create or replace function public.firma_ext_conexion(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('company_id', company_id, 'secreto', secreto) from firma_conexiones where id = p_id and secreto is not null
$$;
-- Ha llegado un aviso: se pregunta por ese envío en segundo plano. Varios avisos seguidos se juntan en una sola consulta
create or replace function public.firma_ext_avisado(p_company text, p_externo text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  select id into v from firma_envios where company_id = p_company and externo_id = p_externo and cerrado_at is null;
  if v is null then return false; end if;
  if not exists (select 1 from trabajos where tipo = 'pulima.consultar' and estado = 'pendiente' and programado_at <= now() and (payload->>'envio_id')::bigint = v) then
    perform trabajo_encolar(p_company, 'pulima.consultar', jsonb_build_object('envio_id', v));
  end if;
  return true;
end $$;
-- Pulima lo ha recibido. Devuelve cómo está aquí: si mientras tanto se ha retirado, hay que retirarlo también allí
create or replace function public.firma_ext_recibido(p_company text, p_id bigint, p_externo text) returns text
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  update firma_envios set externo_id = p_externo, estado = case when estado = 'pendiente' then 'preparando' else estado end, updated_at = now()
   where id = p_id and company_id = p_company returning estado into v;
  return v;
end $$;

-- Pone el envío al día con lo que contesta Pulima. Todo lo que pasa al cerrarse va en la misma transacción y ocurre una sola vez.
-- Devuelve true si lo ha cerrado esta llamada.
create or replace function public.firma_ext_sync(p_company text, p_id bigint, p jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare e firma_envios; v_a acuerdos; v_est text := p->>'estado'; v_fs jsonb; f jsonb; v_f bigint; v_tit text; v_txt text; v_cierra boolean;
begin
  -- Mismo orden de bloqueo que retirar desde el acuerdo: primero el acuerdo y después el envío
  select a.* into v_a from acuerdos a join firma_envios x on x.acuerdo_id = a.id where x.id = p_id and x.company_id = p_company for update of a;
  select * into e from firma_envios where id = p_id and company_id = p_company for update;
  if e.id is null or e.cerrado_at is not null then return false; end if;
  if v_est is null or v_est not in ('preparando', 'en_firma', 'completado', 'rechazado', 'caducado', 'retirado', 'fallido') then v_est := e.estado; end if;
  -- Una respuesta antigua que llega tarde no lo devuelve atrás
  if e.estado = 'en_firma' and v_est = 'preparando' then return false; end if;
  v_cierra := v_est not in ('pendiente', 'preparando', 'en_firma');
  -- Se conserva lo que solo sabe Silaquia (parte, cargo, hueco) y se añade cómo va cada uno
  select coalesce(jsonb_agg(x || coalesce((select jsonb_build_object('estado', y->'estado', 'enviado', y->'enviado', 'abierto', y->'abierto', 'firmado', y->'firmado', 'motivo_rechazo', y->'motivo_rechazo')
      from jsonb_array_elements(coalesce(p->'firmantes', '[]'::jsonb)) y where lower(y->>'correo') = x->>'correo' limit 1), '{}'::jsonb) order by (x->>'orden')::int), '[]'::jsonb)
    into v_fs from jsonb_array_elements(e.firmantes) x;
  update firma_envios set estado = v_est, motivo = coalesce(p->>'mensaje', motivo), firmantes = v_fs, historial = coalesce(p->'historial', historial),
    prueba = prueba or coalesce((p->>'prueba')::boolean, false), caduca_at = coalesce((p->>'caduca')::timestamptz, caduca_at),
    firmado_ref = p->>'firmado_ref', firmado_sha256 = p->>'firmado_sha256', certificado_ref = p->>'certificado_ref', certificado_sha256 = p->>'certificado_sha256',
    consultado_at = now(), cerrado_at = case when v_cierra then now() end, updated_at = now()
   where id = p_id returning * into e;
  if not v_cierra then return false; end if;
  insert into audit_log(company_id, accion, detalle) values (p_company, 'firma_externa.' || v_est,
    jsonb_strip_nulls(jsonb_build_object('envio', p_id, 'acuerdo', e.acuerdo_id, 'motivo', e.motivo, 'sha256', e.firmado_sha256, 'sha256_certificado', e.certificado_sha256)));
  v_txt := (select x->>'nombre' || coalesce(': «' || (x->>'motivo_rechazo') || '»', '') from jsonb_array_elements(e.firmantes) x where x->>'estado' = 'rechazado' limit 1);

  if v_a.id is not null and v_a.estado = 'en_firma' and v_a.proveedor = 'pulima' and v_a.proveedor_ref = p_id::text then
    if v_est = 'completado' and (not e.prueba or v_a.prueba_de is not null) then
      for f in select * from jsonb_array_elements(e.firmantes) loop
        insert into acuerdo_firmantes(company_id, acuerdo_id, orden, parte, nombre, cargo, email, estado, enviado_at, abierto_at, firmado_at)
        values (p_company, v_a.id, (f->>'orden')::int, f->>'parte', f->>'nombre', f->>'cargo', f->>'correo', 'firmado', (f->>'enviado')::timestamptz, (f->>'abierto')::timestamptz, coalesce((f->>'firmado')::timestamptz, now()));
        select id into v_f from acuerdo_firmantes where acuerdo_id = v_a.id and orden = (f->>'orden')::int;
        perform acuerdo_evento(v_a.id, 'firmado', null, v_f, null, null, jsonb_build_object('proveedor', 'pulima', 'at', f->'firmado', 'email', f->>'correo', 'sha256', e.original_sha256));
      end loop;
      update acuerdos set firmado_ref = e.firmado_ref, firmado_sha256 = e.firmado_sha256, certificado_ref = e.certificado_ref, certificado_sha256 = e.certificado_sha256,
        firmado_at = now(), updated_at = now() where id = v_a.id;
      -- Desde aquí, lo mismo que con la firma de Silaquia: correos, contrato, deuda y aviso
      perform trabajo_encolar(p_company, 'acuerdos.cerrar', jsonb_build_object('acuerdo_id', v_a.id));
      return true;
    end if;
    update acuerdos set estado = case when v_est = 'caducado' then 'caducado' else 'aprobado' end, updated_at = now() where id = v_a.id;
    perform acuerdo_evento(v_a.id, case v_est when 'rechazado' then 'firma_rechazada' when 'caducado' then 'caducado' else 'envio_retirado' end, null, null, null, null,
      jsonb_strip_nulls(jsonb_build_object('proveedor', 'pulima', 'motivo', case when v_est = 'completado' then 'Se firmó con una clave de pruebas: no tiene validez' else coalesce(v_txt, e.motivo) end)));
  end if;
  if v_est = 'retirado' and e.retirar_at is not null then return true; end if; -- lo ha pedido alguien de aquí: ya lo sabe
  v_tit := case v_est when 'completado' then 'Han firmado todos' when 'rechazado' then 'No han firmado un documento' when 'caducado' then 'Un envío a firmar ha caducado'
    when 'retirado' then 'Han retirado un envío desde Pulima' else 'Un documento no ha salido a firmar' end;
  perform aviso_crear(e.creado_por, 'decision', v_tit, e.nombre || coalesce(' · ' || (select nombre from locales where id = e.local_id), '') || coalesce(' · ' || case when v_est = 'completado' then null else coalesce(v_txt, e.motivo) end, ''),
    case when e.acuerdo_id is null then './?z=equipo#local-' || e.local_id else './acuerdos.html?id=' || e.acuerdo_id end, 'silaquia', null, null, p_company);
  return true;
end $$;

create or replace function public.pulima_tomar_trabajos(p_max int default 10) returns setof public.trabajos
language sql security definer set search_path = public as $$
  update trabajos t set estado = 'en_curso', intentos = t.intentos + 1, updated_at = now()
   where t.id in (select id from trabajos where tipo like 'pulima.%' and (estado = 'pendiente' or (estado = 'en_curso' and updated_at < now() - interval '10 minutes'))
                     and programado_at <= now() order by programado_at limit p_max for update skip locked)
  returning t.*
$$;
-- Reintentos cada vez más espaciados (2, 4, 8… minutos, como mucho 2 horas). El trabajador decide cuándo es el último
create or replace function public.pulima_trabajo_fin(p_id bigint, p_error text, p_repetir boolean) returns void
language sql security definer set search_path = public as $$
  update trabajos set estado = case when p_error is null then 'hecho' when p_repetir then 'pendiente' else 'error' end, error = p_error, updated_at = now(),
         programado_at = case when p_error is not null and p_repetir then now() + least(interval '1 minute' * (2 ^ least(intentos, 7)), interval '2 hours') else programado_at end
   where id = p_id
$$;
create or replace function public.pulima_check_cron(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from firma_secretos where clave = 'cron_secret' and valor = p)
$$;
-- Cada minuto: por si se pierde un aviso, pregunta cada 15 minutos por lo que sigue abierto; olvida las claves que ya no hacen falta
create or replace function public.pulima_repaso() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  insert into trabajos(company_id, tipo, payload)
  select e.company_id, 'pulima.consultar', jsonb_build_object('envio_id', e.id) from firma_envios e join firma_conexiones c on c.id = e.conexion_id
   where e.cerrado_at is null and e.externo_id is not null and c.clave is not null and coalesce(e.consultado_at, e.updated_at) < now() - interval '15 minutes'
     and not exists (select 1 from trabajos t where t.tipo like 'pulima.%' and t.estado in ('pendiente', 'en_curso') and (t.payload->>'envio_id')::bigint = e.id);
  update firma_conexiones c set clave = null, secreto = null where not c.activa and c.clave is not null and c.quitada_at < now() - interval '1 day'
     and not exists (select 1 from firma_envios e where e.conexion_id = c.id and e.cerrado_at is null);
  return exists (select 1 from trabajos where tipo like 'pulima.%' and (estado = 'pendiente' or (estado = 'en_curso' and updated_at < now() - interval '10 minutes')) and programado_at <= now());
end $$;
create or replace function public.pulima_tick_llamar() returns bigint
language plpgsql security definer set search_path = public as $$
begin
  if not pulima_repaso() then return null; end if;
  return net.http_post(
    url := coalesce((select valor from firma_secretos where clave = 'url'), 'https://bijxbyoahhbvvegvwrlu.supabase.co/functions/v1/pulima'),
    body := '{"op": "tick"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select valor from firma_secretos where clave = 'cron_secret')),
    timeout_milliseconds := 10000);
end $$;

-- 9) Archivos: cubo privado «firmas», solo lo escribe el servidor. Se abren por la puerta de siempre (función «archivos»)
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('firmas', 'firmas', false) on conflict (id) do nothing;
  end if;
end $$;
create or replace function public.firma_ext_archivo(p_ref text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from firma_envios e where p_ref in (e.original_ref, e.firmado_ref, e.certificado_ref) and e.acuerdo_id is null and firma_ext_ve(e.company_id, e.local_id, null))
$$;
do $$
declare d text := pg_get_functiondef('public.archivo_puede(text, text)'::regprocedure);
begin
  if position('firma_ext_archivo' in d) = 0 then
    if position('else false end, false)' in d) = 0 then raise exception 'no se pudo adaptar archivo_puede'; end if;
    execute replace(d, 'else false end, false)', E'when ''firmas'' then firma_ext_archivo(''sq:firmas/'' || p_ruta)\n    else false end, false)');
  end if;
end $$;

-- 10) Permisos de ejecución
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'firma\_ext\_%' or p.proname like 'pulima\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
grant execute on function public.firma_ext_puede(bigint), public.firma_ext_ve(text, bigint, bigint), public.firma_ext_estado(),
  public.firma_ext_acuerdo(bigint, jsonb), public.firma_ext_retirar(bigint) to authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.schedule('pulima-tick', '* * * * *', 'select public.pulima_tick_llamar()');
  end if;
end $$;
notify pgrst, 'reload schema';
