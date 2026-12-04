-- synqalia · Firma desde el móvil (Cliente móvil @firma) · 02/12/2026
-- «Servidor intermedio» de @firma: la web deja el PDF CIFRADO para la app del móvil y la app deja la firma CIFRADA
-- para la web. La clave de cifrado viaja solo entre la web y la app (en el enlace afirma://), nunca llega aquí.
-- Cada dato vive como mucho 2 minutos y se borra al leerlo. Solo lo usa la función «afirma» con el rol de servicio.
-- PostgreSQL estándar (sin funciones exclusivas de Supabase). No es dato de cliente: no lleva company_id.

create table if not exists public.afirma_intercambio (
  id         text primary key check (id ~ '^[A-Za-z0-9_-]{1,128}$'),
  dat        text not null check (length(dat) <= 31457280),
  created_at timestamptz not null default now()
);
alter table public.afirma_intercambio enable row level security;
revoke all on public.afirma_intercambio from public, anon, authenticated;

create or replace function public.afirma_put(p_id text, p_dat text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.afirma_intercambio where created_at < now() - interval '2 minutes';
  insert into public.afirma_intercambio (id, dat) values (p_id, p_dat)
  on conflict (id) do update set dat = excluded.dat, created_at = now();
end $$;

create or replace function public.afirma_get(p_id text)
returns text language plpgsql security definer set search_path = public as $$
declare v text;
begin
  delete from public.afirma_intercambio where created_at < now() - interval '2 minutes';
  delete from public.afirma_intercambio where id = p_id returning dat into v;
  return v;
end $$;

revoke all on function public.afirma_put(text, text) from public, anon, authenticated;
revoke all on function public.afirma_get(text) from public, anon, authenticated;
