-- Silaquia · activar Pulima sin ver ninguna clave (25/12/2026, Jaime): menú «Firma con Pulima», solo para el administrador de cada empresa.
-- El administrador pulsa «Activar», da permiso en Pulima y vuelve con un código de un solo uso; el servidor lo cambia por la clave y la guarda
-- donde siempre (firma_conexiones, cifrada). Pegar la clave a mano sigue funcionando. Sin activar, la empresa no ve nada nuevo.
-- PostgreSQL estándar. Necesita 20261225210000_firmar_con_pulima.sql.

-- 1) Permisos pedidos y todavía sin terminar. Del número que va y vuelve por el navegador solo se guarda la huella; el verificador, cifrado
create table if not exists public.firma_autorizaciones (
  estado_sha256 text primary key,
  company_id    text not null,
  email         text not null,
  verificador   text not null check (verificador like 'c1.%'),
  creada_at     timestamptz not null default now(),
  caduca_at     timestamptz not null default now() + interval '2 hours' -- da tiempo a crear la cuenta en Pulima
);
create index if not exists firma_autorizaciones_empresa on public.firma_autorizaciones (company_id, email);
alter table public.firma_autorizaciones enable row level security;
revoke all on public.firma_autorizaciones from public, anon, authenticated;

create or replace function public.firma_ext_autorizar(p_company text, p_email text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from firma_autorizaciones where caduca_at < now() or (company_id = p_company and email = p_email); -- solo vale el último intento
  insert into firma_autorizaciones(estado_sha256, company_id, email, verificador) values (p->>'estado_sha256', p_company, p_email, p->>'verificador');
  insert into audit_log(company_id, accion, detalle) values (p_company, 'firma_externa.autorizar', jsonb_build_object('por', p_email));
end $$;
-- Solo la persona que lo empezó, en su empresa y una vez: al leerlo se borra
create or replace function public.firma_ext_autorizacion_usar(p_company text, p_email text, p_estado text) returns text
language sql security definer set search_path = public as $$
  delete from firma_autorizaciones where estado_sha256 = p_estado and company_id = p_company and email = p_email and caduca_at > now() returning verificador
$$;

-- 2) Cómo se conectó: con el botón (la clave no se enseña nunca) o pegando la clave
alter table public.firma_conexiones add column if not exists con_permiso boolean not null default false;
create or replace function public.firma_ext_conectar(p_company text, p_email text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('firma_ext:' || p_company, 0));
  update firma_conexiones set activa = false, quitada_at = now() where company_id = p_company and activa;
  insert into firma_conexiones(id, company_id, clave, secreto, clave_final, cuenta, prueba, con_permiso, creada_por)
  values ((p->>'id')::uuid, p_company, p->>'clave', p->>'secreto', p->>'clave_final', left(p->>'cuenta', 200), coalesce((p->>'prueba')::boolean, false),
    coalesce((p->>'con_permiso')::boolean, false), p_email);
  insert into audit_log(company_id, accion, detalle) values (p_company, 'firma_externa.conectar',
    jsonb_build_object('por', p_email, 'cuenta', left(p->>'cuenta', 200), 'clave_final', p->>'clave_final', 'prueba', p->'prueba', 'con_permiso', coalesce(p->'con_permiso', 'false')));
  -- Al volver a activar la misma cuenta, Pulima cambia la clave y la anterior deja de valer: lo que sigue en firma pasa a la nueva
  if coalesce((p->>'con_permiso')::boolean, false) then
    perform trabajo_encolar(p_company, 'pulima.traspasar', jsonb_build_object('conexion_id', c.id)) from firma_conexiones c
     where c.company_id = p_company and not c.activa and c.con_permiso and c.clave is not null
       and exists (select 1 from firma_envios e where e.conexion_id = c.id and e.cerrado_at is null);
  end if;
end $$;
create or replace function public.firma_ext_estado() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('conectada', true, 'cuenta', c.cuenta, 'prueba', c.prueba, 'error', c.error, 'clave_final', c.clave_final,
      'con_permiso', c.con_permiso, 'desde', c.creada_at, 'por', c.creada_por)
    from firma_conexiones c where c.company_id = app_empresa_actual() and c.activa), '{"conectada": false}'::jsonb)
$$;
-- El aviso de clave anulada lleva a la pantalla nueva
create or replace function public.firma_ext_clave_mal(p_conexion uuid, p_error text) returns void
language plpgsql security definer set search_path = public as $$
declare c firma_conexiones;
begin
  update firma_conexiones set error = p_error where id = p_conexion and error is distinct from p_error returning * into c;
  if c.id is not null and p_error is not null then
    perform aviso_crear(c.creada_por, 'decision', 'Pulima ya no acepta la conexión', 'Vuelve a activarla en «Firma con Pulima».', './?z=equipo#firma-pulima', 'silaquia', null, null, c.company_id);
  end if;
end $$;

-- 3) Conexiones anteriores: pasar a la clave nueva lo que sigue en firma y, cuando no queda nada, decirle a Pulima que la clave ya no se usa
create or replace function public.firma_ext_conexion_leer(p_company text, p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('activa', c.activa, 'clave', c.clave,
      'abiertos', exists (select 1 from firma_envios e where e.conexion_id = c.id and e.cerrado_at is null),
      'externo', (select e.externo_id from firma_envios e where e.conexion_id = c.id and e.cerrado_at is null and e.externo_id is not null order by e.id desc limit 1),
      'nueva', (select jsonb_build_object('id', n.id, 'clave', n.clave) from firma_conexiones n where n.company_id = p_company and n.activa and n.con_permiso and n.id <> c.id))
    from firma_conexiones c where c.id = p_id and c.company_id = p_company
$$;
create or replace function public.firma_ext_traspasar(p_company text, p_de uuid, p_a uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update firma_envios set conexion_id = p_a, updated_at = now() where company_id = p_company and conexion_id = p_de and cerrado_at is null;
  get diagnostics n = row_count;
  insert into audit_log(company_id, accion, detalle) values (p_company, 'firma_externa.traspasar', jsonb_build_object('de', p_de, 'a', p_a, 'envios', n));
end $$;
create or replace function public.firma_ext_olvidar(p_company text, p_id uuid) returns void
language sql security definer set search_path = public as $$
  update firma_conexiones set clave = null, secreto = null where id = p_id and company_id = p_company and not activa
$$;
create or replace function public.pulima_repaso() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  insert into trabajos(company_id, tipo, payload)
  select e.company_id, 'pulima.consultar', jsonb_build_object('envio_id', e.id) from firma_envios e join firma_conexiones c on c.id = e.conexion_id
   where e.cerrado_at is null and e.externo_id is not null and c.clave is not null and coalesce(e.consultado_at, e.updated_at) < now() - interval '15 minutes'
     and not exists (select 1 from trabajos t where t.tipo like 'pulima.%' and t.estado in ('pendiente', 'en_curso') and (t.payload->>'envio_id')::bigint = e.id);
  -- Las conectadas con «Activar» se quitan también en Pulima, una vez cerrado todo lo que tenían en firma
  insert into trabajos(company_id, tipo, payload)
  select c.company_id, 'pulima.soltar', jsonb_build_object('conexion_id', c.id) from firma_conexiones c
   where not c.activa and c.con_permiso and c.clave is not null
     and not exists (select 1 from firma_envios e where e.conexion_id = c.id and e.cerrado_at is null)
     and not exists (select 1 from trabajos t where t.tipo = 'pulima.soltar' and t.estado <> 'hecho' and t.payload->>'conexion_id' = c.id::text);
  -- Las pegadas a mano se olvidan al día siguiente; las otras, solo si Pulima no ha contestado en ningún intento
  update firma_conexiones c set clave = null, secreto = null where not c.activa and c.clave is not null and c.quitada_at < now() - interval '1 day'
     and not exists (select 1 from firma_envios e where e.conexion_id = c.id and e.cerrado_at is null)
     and (not c.con_permiso or exists (select 1 from trabajos t where t.tipo = 'pulima.soltar' and t.estado = 'error' and t.payload->>'conexion_id' = c.id::text));
  return exists (select 1 from trabajos where tipo like 'pulima.%' and (estado = 'pendiente' or (estado = 'en_curso' and updated_at < now() - interval '10 minutes')) and programado_at <= now());
end $$;

-- 4) Permisos: las funciones internas, solo para el servidor
revoke all on function public.firma_ext_autorizar(text, text, jsonb), public.firma_ext_autorizacion_usar(text, text, text),
  public.firma_ext_conexion_leer(text, uuid), public.firma_ext_traspasar(text, uuid, uuid), public.firma_ext_olvidar(text, uuid) from public, anon, authenticated;
grant execute on function public.firma_ext_autorizar(text, text, jsonb), public.firma_ext_autorizacion_usar(text, text, text),
  public.firma_ext_conexion_leer(text, uuid), public.firma_ext_traspasar(text, uuid, uuid), public.firma_ext_olvidar(text, uuid) to service_role;
notify pgrst, 'reload schema';
