-- Rendimiento: la lista de locales tardaba 8–17 s y, con «Ver como» o con carga, superaba el límite de 8 s
-- de PostgREST y salía vacía. La regla de lectura calculaba local_ve() fila a fila (463 veces, cada una con
-- is_admin, me_email, can_space y búsquedas en items). Ahora:
--  * locales_visibles(): calcula de una vez el conjunto de locales que ve la persona (subconsultas escalares
--    = un solo cálculo por petición) y la regla de lectura usa ese conjunto.
--  * local_ve(): misma lógica, con las comprobaciones caras evaluadas una sola vez y salida temprana.
--  * Índices para buscar obras y fichas de Expansión por local.
create index if not exists items_salon_idx on public.items ((data->>'salon')) where data ? 'salon';
create index if not exists items_local_id_idx on public.items ((data->>'local_id')) where data ? 'local_id';
create index if not exists local_etapas_abierta_idx on public.local_etapas (local_id) where hasta is null;
create index if not exists locales_resp_idx on public.locales (lower(responsable_email));

create or replace function public.locales_visibles() returns setof bigint
language sql stable security definer set search_path = public as $$
  select l.id from locales l
  where l.company_id = (select app_empresa_actual())
    and ( (select is_admin())
      or lower(coalesce(l.responsable_email, '')) = (select me_email())
      or l.id in (select e.local_id from local_etapas e where e.hasta is null and lower(coalesce(e.responsable_email, '')) = (select me_email()))
      or ( (select can_space('works')) and ( l.propio
            or l.id::text in (select i.data->>'salon' from items i join boards b on b.id = i.board_id where b.space_id = 'works' and i.data ? 'salon') ) )
      or ( (select can_space('expansion')) and ( l.estado in ('estudio', 'apertura', 'descartado')
            or l.id::text in (select i.data->>'local_id' from items i join boards b on b.id = i.board_id where b.space_id = 'expansion' and i.data ? 'local_id') ) ) )
$$;
revoke all on function public.locales_visibles() from public, anon;
grant execute on function public.locales_visibles() to authenticated;

create or replace function public.local_ve(p_id bigint) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare l record; yo text;
begin
  select id, company_id, responsable_email, propio, estado into l from locales where id = p_id;
  if not found or l.company_id is distinct from app_empresa_actual() then return false; end if;
  if is_admin() then return true; end if;
  yo := me_email();
  if lower(coalesce(l.responsable_email, '')) = yo then return true; end if;
  if exists (select 1 from local_etapas e where e.local_id = p_id and e.hasta is null and lower(coalesce(e.responsable_email, '')) = yo) then return true; end if;
  if can_space('works') and (l.propio or exists (select 1 from items i join boards b on b.id = i.board_id
      where b.space_id = 'works' and i.data ? 'salon' and i.data->>'salon' = p_id::text)) then return true; end if;
  if can_space('expansion') and (l.estado in ('estudio', 'apertura', 'descartado') or exists (select 1 from items i join boards b on b.id = i.board_id
      where b.space_id = 'expansion' and i.data ? 'local_id' and i.data->>'local_id' = p_id::text)) then return true; end if;
  return false;
end $$;

drop policy if exists locales_ver on public.locales;
create policy locales_ver on public.locales for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and id in (select public.locales_visibles()));

-- Última interacción por local (notas del historial y visitas/revisiones de seguimiento), para la lista.
create or replace function public.locales_ultima_interaccion() returns table (local_id bigint, fecha date)
language sql stable security definer set search_path = public as $$
  select x.local_id, max(x.fecha) from (
    select e.local_id, e.fecha from local_eventos e where e.tipo <> 'cambio' and e.local_id in (select public.locales_visibles())
    union all
    select v.local_id, v.fecha from local_visitas v where v.local_id in (select public.locales_visibles())
  ) x group by x.local_id
$$;
revoke all on function public.locales_ultima_interaccion() from public, anon;
grant execute on function public.locales_ultima_interaccion() to authenticated;
