-- Synqalia · Locations › Web (Jaime, 24/12/2026): visitas de las webs de marca leídas de Google Analytics y Search Console.
--   web_conexion  cuenta de Google con permiso de SOLO LECTURA de Analytics y Search Console (token cifrado, nunca sale a la web)
--   web_sitios    cada web: propiedad de Analytics, su sitio de Search Console y qué página es de qué salón
--   web_lecturas  última respuesta de Google por web y periodo, para no pedirla en cada visita a la pantalla
-- Solo las usa la función «web-metricas», que filtra siempre por empresa. Sin acceso directo desde la web.
-- PostgreSQL estándar.

create table if not exists public.web_conexion (
  id            uuid primary key default gen_random_uuid(),
  company_id    text not null references public.empresas(id),
  email         text not null,
  refresh_token text not null,                       -- cifrado (AES-GCM con TOKEN_KEY)
  conectado_por text,
  connected_at  timestamptz not null default now(),
  last_error    text,
  unique (company_id)                                -- una cuenta por empresa
);
create table if not exists public.web_sitios (
  id           bigint generated always as identity primary key,
  company_id   text not null references public.empresas(id),
  nombre       text not null,
  dominio      text not null,
  ga_propiedad text not null check (ga_propiedad ~ '^[0-9]+$'),
  paginas      jsonb not null default '[]'::jsonb,   -- [{ruta, local_id, nombre, reserva}] · reserva = dominio donde se pide cita
  activo       boolean not null default true,
  unique (company_id, dominio)
);
create table if not exists public.web_lecturas (
  sitio_id bigint not null references public.web_sitios(id) on delete cascade,
  dias     int not null,
  datos    jsonb not null,
  leido_at timestamptz not null default now(),
  primary key (sitio_id, dias)
);

do $$ declare t text; begin
  foreach t in array array['web_conexion', 'web_sitios', 'web_lecturas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

insert into public.web_sitios (company_id, nombre, dominio, ga_propiedad, paginas)
select e.id, 'Nuevo Look', 'peluqueriasnuevolook.com', '375216794', '[
  {"ruta": "/nuevo-look-las-arenas/",   "local_id": 1203, "nombre": "Las Arenas",   "reserva": "nuevolooklasarenas.com"},
  {"ruta": "/nuevo-look-alisios/",      "local_id": 11,   "nombre": "Alisios",      "reserva": "nuevolookalisios.com"},
  {"ruta": "/nuevo-look-7palmas/",      "local_id": 12,   "nombre": "7 Palmas",     "reserva": "nuevolookpalmas.com"},
  {"ruta": "/nuevo-look-mirador/",      "local_id": 9,    "nombre": "El Mirador",   "reserva": "nuevolookmirador.com"},
  {"ruta": "/nuevo-look-las-terrazas/", "local_id": 7,    "nombre": "Las Terrazas", "reserva": "nuevolookterrazas.com"},
  {"ruta": "/nuevo-look-telde/",        "local_id": 8,    "nombre": "Alcampo",      "reserva": "nuevolookalcampo.com"},
  {"ruta": "/nuevo-look-vecindario/",   "local_id": 6,    "nombre": "Vecindario",   "reserva": "nuevolookvecindario.com"}]'::jsonb
from public.empresas e where e.id = 'provalliance'
on conflict (company_id, dominio) do nothing;
