-- Silaquia · buzones de otros proveedores por IMAP/SMTP (25/12/2026)
-- PostgreSQL estándar. La contraseña se guarda CIFRADA por la aplicación (AES-GCM, variable TOKEN_KEY); la base de datos nunca
-- la ve en claro. La web no lee esta tabla: todo pasa por la función «correo-imap», que filtra por empresa y dueño.
create table if not exists public.correo_buzones (
  id            uuid primary key default gen_random_uuid(),
  company_id    text not null,
  owner         uuid not null references auth.users(id) on delete cascade,
  email         text not null check (email = lower(email)),
  nombre        text,
  usuario       text not null,
  clave         text not null check (clave like 'c1.%'), -- cifrada; sin cifrar no entra
  imap_host     text not null,
  imap_puerto   integer not null default 993 check (imap_puerto = 993),
  smtp_host     text not null,
  smtp_puerto   integer not null default 465 check (smtp_puerto in (465, 587)),
  alias         jsonb not null default '[]'::jsonb,      -- [{email, nombre}]: direcciones que entran en el mismo buzón
  firma         text,
  color         text,
  connected_at  timestamptz not null default now(),
  last_ok       timestamptz,
  last_error    text,
  unique (company_id, owner, email)
);
alter table public.correo_buzones enable row level security;
-- Sin políticas para anon/authenticated: solo el backend (rol de servicio) lee y escribe.
revoke all on public.correo_buzones from anon, authenticated;
