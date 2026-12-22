-- Red › Locales: imprimir y exportar a Excel solo para quien tenga permiso, con registro en audit_log (22/12/2026).
-- El permiso es por persona (no por ser administrador). Las filas se dan de alta a mano en la base de datos:
-- los correos no van en el repositorio.
create table if not exists public.exportar_permisos (
  company_id text not null default 'provalliance',
  email      text not null check (email = lower(email)),
  recurso    text not null,
  created_at timestamptz not null default now(),
  primary key (company_id, email, recurso)
);
alter table public.exportar_permisos enable row level security;
revoke all on public.exportar_permisos from public, anon, authenticated;
grant select on public.exportar_permisos to authenticated;
drop policy if exists exportar_permisos_ver on public.exportar_permisos;
create policy exportar_permisos_ver on public.exportar_permisos for select to authenticated
  using (company_id = (select app_empresa_actual()) and email = (select me_email()));

-- Se llama antes de sacar los datos: sin permiso no hay exportación, y cada una queda apuntada.
create or replace function public.exportar_registrar(p_recurso text, p_formato text, p_filas int, p_filtros jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual();
begin
  if v_co is null or not exists (select 1 from exportar_permisos
      where company_id = v_co and email = me_email() and recurso = p_recurso) then
    raise exception 'No tienes permiso para exportar' using errcode = '42501';
  end if;
  if p_formato is null or p_formato not in ('excel', 'imprimir') then raise exception 'Formato desconocido'; end if;
  insert into audit_log(company_id, owner, accion, detalle)
  values (v_co, app_uid(), 'exportar.' || p_recurso,
          jsonb_build_object('formato', p_formato, 'filas', p_filas, 'filtros', coalesce(p_filtros, '{}'::jsonb), 'por', me_email()));
end $$;
revoke all on function public.exportar_registrar(text, text, int, jsonb) from public, anon;
grant execute on function public.exportar_registrar(text, text, int, jsonb) to authenticated;
