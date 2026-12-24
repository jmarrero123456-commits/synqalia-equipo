-- El bloqueo por inactividad pasa a ser opcional por empresa y queda apagado (Jaime, 24/12/2026).
-- No cambia la doble verificación al entrar, la huella para nóminas y contratos ni los permisos de descarga.
-- Para volver a encenderlo: update public.seguridad_ajustes set bloqueo_activo = true where company_id = '…';
alter table public.seguridad_ajustes add column if not exists bloqueo_activo boolean not null default false;

create or replace function public.bloqueo_aplica(p_user uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from auth.users u join members m on lower(m.email) = lower(u.email) join seguridad_ajustes a on a.company_id = m.company_id
                  where u.id = p_user and a.bloqueo_activo
                    and (m.role = 'admin' or m.exige_2fa or a.doble_todos
                         or exists (select 1 from auth.mfa_factors f where f.user_id = p_user and f.status = 'verified'))) $$;
