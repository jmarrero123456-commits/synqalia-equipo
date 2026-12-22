-- Teléfono y correo del salón, aparte de los de la persona franquiciada (Jaime 22/12/2026).
-- Los ve quien ve el local (RLS de locales). Los datos se cargan aparte: aquí no va ninguno (repositorio público).
alter table public.locales
  add column if not exists telefono text,
  add column if not exists email text;
comment on column public.locales.telefono is 'Teléfono del salón (el de la persona franquiciada va en su ficha de Personas)';
comment on column public.locales.email is 'Correo del salón (el de la persona franquiciada va en su ficha de Personas)';
