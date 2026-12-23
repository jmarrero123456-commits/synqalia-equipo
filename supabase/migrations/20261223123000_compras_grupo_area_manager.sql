-- Compras: el área manager ve también lo que el franquiciado compra desde la oficina de su grupo.
-- Hasta ahora las compras hechas con un código del grupo (compras_codigo_grupo), que no son de ningún salón,
-- solo las veía el administrador. Regla: las ve quien lleva algún salón franquiciado abierto de ese grupo.
-- Los códigos sin salón que no son de ningún grupo siguen siendo solo del administrador. No cambia ningún dato.

create or replace function public.compras_grupos_visibles()
returns setof text
language sql
stable security definer
set search_path to 'public'
as $$
  select distinct g.grupo
    from franquiciado_grupos g
    join locales l on l.company_id = g.company_id and franq_clave(l.franquiciado) = franq_clave(g.titular)
   where g.company_id = (select app_empresa_actual())
     and (select me_email()) <> ''
     and l.propio is not true and l.estado = 'explotacion'
     and ( lower(l.responsable_email) = (select me_email())
        or exists (select 1 from local_etapas e
                    where e.local_id = l.id and e.company_id = l.company_id and e.hasta is null
                      and lower(e.responsable_email) = (select me_email())) )
$$;
revoke all on function public.compras_grupos_visibles() from public, anon;
grant execute on function public.compras_grupos_visibles() to authenticated;

drop policy if exists compras_cod_grupo_ver on public.compras_codigo_grupo;
create policy compras_cod_grupo_ver on public.compras_codigo_grupo for select to authenticated
  using (company_id = (select app_empresa_actual())
    and ((select is_admin()) or grupo in (select compras_grupos_visibles())));

-- Política aparte: se suma a compras_mes_ver (salones propios de cada uno), que no se toca.
drop policy if exists compras_mes_ver_grupo on public.compras_mes;
create policy compras_mes_ver_grupo on public.compras_mes for select to authenticated
  using (company_id = (select app_empresa_actual())
    and local_id is null
    and (proveedor, codigo) in (select c.proveedor, c.codigo from public.compras_codigo_grupo c
                                 where c.company_id = (select app_empresa_actual())
                                   and c.grupo in (select compras_grupos_visibles())));
