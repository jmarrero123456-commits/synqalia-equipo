-- Xima · quién ve cada proyecto (Jaime, 18/12/2026). Antes, todo el que tenía Xima veía todos los proyectos.
--  · Administradores de la empresa: todo.
--  · Proyectos «Sólo obra» (data.modo = 'inversion'): el equipo de Works (miembros de un espacio con tableros de
--    obras, mantenimiento o clima), además de quien lo creó y con quien se comparta.
--  · Resto (Expansión): quien lo creó (data.creado_por) y las personas de data.compartido.
-- Lo aplica el servidor (RLS) en los proyectos, en sus tablas de obra y en sus archivos. SQL estándar.

create or replace function public.xima_equipo_obras() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from space_members sm join boards b on b.space_id = sm.space_id
                  where b.settings->>'tipo' in ('obras', 'mantenimiento', 'clima')
                    and lower(sm.email) = public.app_usuario_actual())
$$;

create or replace function public.xima_ve(p_company text, p_data jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select p_company = public.app_empresa_actual() and public.xima_puede() and (
           public.app_es_admin_empresa()
        or lower(coalesce(p_data->>'creado_por', '')) = public.app_usuario_actual()
        or exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(p_data->'compartido') = 'array' then p_data->'compartido' else '[]'::jsonb end) c
                    where lower(c) = public.app_usuario_actual())
        or (p_data->>'modo' = 'inversion' and public.xima_equipo_obras()))
$$;

create or replace function public.xima_ve_id(p_company text, p_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from xima_docs d where d.company_id = p_company and d.col = 'projects' and d.id = p_id
                    and public.xima_ve(d.company_id, d.data))
$$;

-- quién creó el proyecto: se pone al crearlo y no se cambia después
create or replace function public.xima_creador() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.col <> 'projects' then return new; end if;
  if tg_op = 'INSERT' then
    if coalesce(new.data->>'creado_por', '') = '' and public.app_usuario_actual() is not null then
      new.data := jsonb_set(coalesce(new.data, '{}'::jsonb), '{creado_por}', to_jsonb(public.app_usuario_actual()));
    end if;
  elsif old.data ? 'creado_por' then
    new.data := jsonb_set(coalesce(new.data, '{}'::jsonb), '{creado_por}', old.data->'creado_por');
  end if;
  return new;
end $$;
drop trigger if exists xima_creador on public.xima_docs;
create trigger xima_creador before insert or update on public.xima_docs for each row execute function public.xima_creador();

-- proyectos
drop policy if exists xima_leer on public.xima_docs;
create policy xima_leer on public.xima_docs for select
  using (company_id = public.app_empresa_actual() and public.xima_puede() and (col <> 'projects' or public.xima_ve(company_id, data)));
drop policy if exists xima_proyectos on public.xima_docs;
create policy xima_proyectos on public.xima_docs for all
  using (company_id = public.app_empresa_actual() and col = 'projects' and public.xima_ve(company_id, data))
  with check (company_id = public.app_empresa_actual() and col = 'projects' and public.xima_ve(company_id, data));

-- tablas de obra: solo de proyectos que se ven
drop policy if exists obra_sub_todo on public.obra_subcontratas;
create policy obra_sub_todo on public.obra_subcontratas for all
  using (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_ve_id(company_id, xima_id))
  with check (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_ve_id(company_id, xima_id));
drop policy if exists obra_fac_todo on public.obra_facturas;
create policy obra_fac_todo on public.obra_facturas for all
  using (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_ve_id(company_id, xima_id))
  with check (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_ve_id(company_id, xima_id));
drop policy if exists obra_reg_leer on public.obra_registro;
create policy obra_reg_leer on public.obra_registro for select
  using (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_ve_id(company_id, xima_id));
drop policy if exists obra_reg_apuntar on public.obra_registro;
create policy obra_reg_apuntar on public.obra_registro for insert
  with check (company_id = public.app_empresa_actual() and public.xima_puede() and actor = public.app_usuario_actual()
              and public.xima_ve_id(company_id, xima_id));
drop policy if exists obra_pago_ver on public.obra_solicitudes_pago;
create policy obra_pago_ver on public.obra_solicitudes_pago for select
  using (company_id = public.app_empresa_actual() and public.xima_puede() and public.xima_ve_id(company_id, xima_id));
drop policy if exists obra_aprob_ver on public.obra_aprobaciones;
create policy obra_aprob_ver on public.obra_aprobaciones for select
  using (company_id = public.app_empresa_actual()
         and ((public.xima_puede() and public.xima_ve_id(company_id, xima_id))
              or lower(aprobador) = public.app_usuario_actual() or lower(pedida_por) = public.app_usuario_actual()));

-- archivos de obra
create or replace function public.obras_file_ok(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select split_part(p, '/', 1) = public.app_empresa_actual()
     and ((public.xima_puede() and public.xima_ve_id(split_part(p, '/', 1), split_part(p, '/', 2)))
          or exists (select 1 from public.obra_aprobaciones a
                      where a.company_id = split_part(p, '/', 1) and a.xima_id = split_part(p, '/', 2)
                        and lower(a.aprobador) = public.app_usuario_actual()))
$$;

-- personas con Xima para «Compartir con…»
create or replace function public.xima_personas() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('email', lower(email), 'nombre', name) order by name), '[]'::jsonb)
    from members
   where company_id is not distinct from public.app_empresa_actual() and coalesce(activated, true)
     and lower(email) <> coalesce(public.app_usuario_actual(), '')
     and (role = 'admin' or coalesce((modulos->>'xima')::boolean, false))
$$;
grant execute on function public.xima_personas() to authenticated;
