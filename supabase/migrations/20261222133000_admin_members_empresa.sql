-- La lista de accesos (con los códigos de invitación) solo muestra a la propia empresa.
drop function if exists public.invitaciones_pendientes();
create or replace function public.admin_members() returns setof members
language sql stable security definer set search_path to 'public' as $$
  select * from members where public.is_admin() and company_id = public.app_empresa_actual() order by role, name $$;
