-- Guía de alta e informe de la ficha de Google para el franquiciado (22/12/2026).
-- email_alta: la cuenta de la compañía a la que el franquiciado invita como Administrador de su Perfil de Empresa.
-- Va en la base de datos (la edita el administrador en Locations › Ajustes), nunca en el código.
alter table public.google_reglas add column if not exists email_alta text;

create or replace function public.google_email_alta_guardar(p_email text)
returns void language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual(); v_e text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
  if not coalesce(is_admin(), false) then raise exception 'Solo un administrador'; end if;
  if v_e is not null and v_e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Correo no válido'; end if;
  insert into google_reglas (company_id, email_alta, updated_by, updated_at) values (v_co, v_e, me_email(), now())
  on conflict (company_id) do update set email_alta = excluded.email_alta, updated_by = excluded.updated_by, updated_at = now();
  insert into audit_log(company_id, accion, detalle) values (v_co, 'google_email_alta', jsonb_build_object('por', me_email(), 'email', v_e));
end $$;
revoke all on function public.google_email_alta_guardar(text) from public, anon;
grant execute on function public.google_email_alta_guardar(text) to authenticated;
