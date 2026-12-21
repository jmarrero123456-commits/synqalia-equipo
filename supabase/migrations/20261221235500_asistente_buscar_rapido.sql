-- El buscador del Asistente y de Vera quitaba acentos a todo el texto de correos y fichas, varias veces por fila (~4,5 s de
-- procesador por búsqueda; Vera lanza hasta 5 por reunión y dejaba sin aire a la base de datos). Ahora filtra primero por fecha
-- y busca con una expresión regular que admite acentos: mismos resultados, unas 10 veces menos trabajo.
create or replace function public.sq_patron(t text) returns text language sql immutable parallel safe set search_path to 'public' as $f$
  select replace(replace(replace(replace(replace(replace(replace(
    regexp_replace(sq_norm(t), '([][\\.^$*+?(){}|/-])', '\\\1', 'g'),
    'a', '[aáàâ]'), 'e', '[eéèê]'), 'i', '[iíìî]'), 'o', '[oóòô]'), 'u', '[uúùûü]'), 'n', '[nñ]'), 'c', '[cç]')
$f$;
revoke all on function public.sq_patron(text) from public, anon;
grant execute on function public.sq_patron(text) to authenticated, service_role;

create or replace function public.asistente_buscar(p_cols text[] default null, p_terms text[] default null, p_modo text default 'todas', p_persona text default null, p_desde text default null, p_hasta text default null, p_limit integer default 25, p_equipo boolean default false)
 returns jsonb language plpgsql stable set search_path to 'public'
as $function$
declare
  v_terms text[] := array(select sq_patron(x) from unnest(coalesce(p_terms, '{}')) x where length(trim(x)) > 0);
  v_alguna text := array_to_string(v_terms, '|');
  -- Lo que tiene que cumplir cada texto: una sola expresión si vale cualquiera, o todas ellas
  v_pide text[] := case when cardinality(v_terms) = 0 then '{}' when p_modo = 'alguna' then array[v_alguna] else v_terms end;
  v_cols text[] := coalesce(nullif(p_cols, '{}'), array['correos','teams','catchups','tareas','agenda','lb_notas','respuestas','decisiones','equipo','brief','invitaciones']);
  v_lim int := least(greatest(coalesce(p_limit, 25), 1), 60);
  v_per text := sq_patron(nullif(trim(coalesce(p_persona, '')), ''));
  v_out jsonb;
  v_eq jsonb := '[]'::jsonb;
begin
  v_per := nullif(v_per, '');
  with base as materialized (
    select d.col, d.id,
      coalesce(d.data->>'fecha', d.data->>'creada', d.data->>'actualizado', d.data->>'capturado', d.data->>'creado', to_char(d.updated_at, 'YYYY-MM-DD"T"HH24:MI')) as fecha
    from personal_docs d
    where d.owner = (select public.app_uid()) and d.col = any(v_cols)
  ), f as (
    select b.col, b.id, b.fecha, d.data,
      coalesce(d.data->>'cuerpo', d.data->>'notas', d.data->>'detalle', d.data->>'ultimo', d.data->>'texto', d.data->>'resumen', d.data::text) as txt
    from base b join personal_docs d on d.owner = (select public.app_uid()) and d.col = b.col and d.id = b.id
    where (p_desde is null or left(b.fecha, 10) >= p_desde)
      and (p_hasta is null or left(b.fecha, 10) <= p_hasta)
      and (v_per is null or concat_ws(' ', d.data->>'de', d.data->>'para', d.data->>'persona', d.data->>'nombre', d.data->'asignadaA'->>'nombre', d.data->>'esperaA') ~* v_per)
      and (cardinality(v_pide) = 0 or d.data::text ~* all (v_pide))
    order by b.fecha desc nulls last
    limit v_lim
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'col', f.col, 'id', f.id, 'fecha', f.fecha,
    'titulo', coalesce(f.data->>'asunto', f.data->>'titulo', f.data->>'persona', f.data->>'nombre', f.data->>'decision'),
    'de', f.data->>'de', 'para', left(f.data->>'para', 200),
    'categoria', f.data->>'categoria', 'estado', f.data->>'estado', 'prioridad', f.data->>'prioridad',
    'resumen', left(coalesce(f.data->>'resumen', f.data->>'accion'), 300),
    'largo', length(f.txt),
    'fragmento', (select case when p > 0 then substr(f.txt, greatest(p - 220, 1), 600) else left(f.txt, 450) end
                  from (select case when v_alguna = '' then 0 else regexp_instr(f.txt, v_alguna, 1, 1, 0, 'i') end as p) q)
  ))), '[]'::jsonb) into v_out from f;

  if p_equipo then
    with it as (
      select i.id, i.name, i.updated_at, b.name as tablero, s.name as grupo, i.group_id, b.groups,
        concat_ws(' · ', i.name, i.data::text, c.coms) as txt
      from items i join boards b on b.id = i.board_id left join spaces s on s.id = b.space_id
      left join (select c.item_id, string_agg(c.body, ' | ' order by c.created_at desc) as coms from comments c group by c.item_id) c on c.item_id = i.id
      where (p_desde is null or to_char(i.updated_at, 'YYYY-MM-DD') >= p_desde)
        and (p_hasta is null or to_char(i.updated_at, 'YYYY-MM-DD') <= p_hasta)
    )
    select coalesce(jsonb_agg(jsonb_build_object('col', 'ficha', 'id', f2.id::text, 'titulo', f2.name, 'tablero', f2.tablero, 'grupo', f2.grupo,
        'fase', (select g->>'title' from jsonb_array_elements(case when jsonb_typeof(f2.groups) = 'array' then f2.groups else '[]'::jsonb end) g where g->>'id' = f2.group_id limit 1),
        'fecha', to_char(f2.updated_at, 'YYYY-MM-DD'),
        'fragmento', left(f2.txt, 500))), '[]'::jsonb) into v_eq
    from (select * from it
      where (cardinality(v_pide) = 0 or concat_ws(' ', it.txt, it.tablero, it.grupo) ~* all (v_pide))
        and (v_per is null or concat_ws(' ', it.txt, it.tablero, it.grupo) ~* v_per)
      order by it.updated_at desc limit v_lim) f2;
  end if;

  return v_out || v_eq;
end $function$;
