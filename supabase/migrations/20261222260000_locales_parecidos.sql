-- Aviso de salón repetido (Jaime 22/12/2026, «visto bueno»).
--   local_parecidos(...): salones de la misma marca que se parecen por nombre o dirección; lo usan las pantallas al dar de alta.
--   Al cargar salones (cualquier origen que no sea la propia pantalla) o al casar una ficha de Google que ya tiene otro salón
--   abierto, aviso en la campana a los administradores. Solo avisa: no une ni bloquea nada.
create or replace function public.salon_palabras(t text) returns text[]
language sql immutable set search_path = public as $$
  select coalesce(array_agg(distinct w), '{}') from (
    -- «CCCHUECA», «CCNOVOCENTRO»: el «cc» va a veces pegado al nombre
    select regexp_replace(x, '^(cc)+(?=[a-z0-9]{3})', '') w from regexp_split_to_table(
      regexp_replace(regexp_replace(translate(lower(coalesce(t, '')), 'áéíóúàèìòùâêîôûäëïöüñç''´`’', 'aeiouaeiouaeiouaeiounc'),
        'el corte ingles', ' eci ', 'g'),
        'carlos ?conde|jean louis david|franck provost|oh my cut|nuevo ?look|the barber company|llongueras|loida|rasel', ' ', 'g'), '[^a-z0-9]+') x) z
   where length(w) >= 2
     and w !~ '^(cc|ll|jld|omc|nl|tbc|fp|de|del|la|el|los|las|les|en|sl|sa|sc|slu|gran|centro|comercial|plaza|calle|cl|avenida|avda|avd|av|avinguda|carrer|paseo|salon|peluqueria|barberia|bajo|bj|local|lc)$'
$$;

create or replace function public.salon_se_parece(n1 text, m1 text, c1 text, d1 text, cp1 text, n2 text, m2 text, c2 text, d2 text, cp2 text) returns text
language sql immutable set search_path = public as $$
  with a as (select salon_palabras(n1) p1, salon_palabras(n2) p2, salon_palabras(c1) q1, salon_palabras(c2) q2, salon_palabras(d1) e1, salon_palabras(d2) e2),
  b as (select *, array(select unnest(p1) except select unnest(q1 || q2)) r1, array(select unnest(p2) except select unnest(q1 || q2)) r2,
               (q1 = '{}' or q2 = '{}' or q1 && q2) misma from a)
  select case when m1 <> m2 then null
    when (cp1 = cp2 or misma) and exists (select 1 from unnest(e1) w where w = any(e2) and w ~ '^\d+$')
         and exists (select 1 from unnest(e1) w where w = any(e2) and w ~ '^[a-z]{4,}') then 'misma dirección'
    when misma and r1 <> '{}' and r2 <> '{}' and (r1 <@ r2 or r2 <@ r1) then 'nombre parecido' end from b
$$;

create or replace function public.local_parecidos(p_nombre text, p_marca text default null, p_ciudad text default null, p_direccion text default null, p_cp text default null)
returns table (id bigint, dni text, nombre text, marca text, ciudad text, estado text, motivo text)
language sql stable security definer set search_path = public as $$
  select l.id, l.dni, l.nombre, l.marca, l.ciudad, l.estado, s.motivo
    from locales l cross join lateral (select salon_se_parece(p_nombre, marca_normal(p_marca), p_ciudad, p_direccion, p_cp,
           l.nombre, l.marca, l.ciudad, l.direccion, l.cp) motivo) s
   where l.company_id = app_empresa_actual() and l.estado <> 'descartado' and s.motivo is not null
   order by (l.estado not in ('explotacion', 'apertura')), l.nombre limit 8
$$;

create or replace function public.locales_avisa_repetidos() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; a record;
begin
  for r in
    select x.company_id, count(*) n, min(x.id) id, string_agg(x.dni || ' ' || x.nombre || ' ↔ ' || x.otro, ' · ' order by x.id) texto
      from (select n.company_id, n.id, l.dni, l.nombre, o.dni || ' ' || o.nombre otro,
                   row_number() over (partition by n.id order by o.id) k
              from nuevos n join locales l on l.id = n.id
              join locales o on o.company_id = l.company_id and o.id <> l.id and o.estado in ('explotacion', 'apertura')
             where l.estado in ('explotacion', 'apertura') and coalesce(l.origen, '') <> 'synqalia'
               and not exists (select 1 from local_fusiones f where f.repetido_id = l.id)
               and salon_se_parece(l.nombre, l.marca, l.ciudad, l.direccion, l.cp, o.nombre, o.marca, o.ciudad, o.direccion, o.cp) is not null) x
     where x.k = 1 group by x.company_id
  loop
    for a in select email from members where company_id = r.company_id and role = 'admin' loop
      perform aviso_crear(a.email, 'peticion', case when r.n = 1 then 'Puede que hayas cargado un salón repetido' else 'Puede que hayas cargado ' || r.n || ' salones repetidos' end,
        left(r.texto, 400), 'index.html#local-' || r.id, 'synqalia', null, null, r.company_id);
    end loop;
  end loop;
  return null;
exception when others then
  raise warning 'locales_avisa_repetidos: %', sqlerrm;  -- un fallo del aviso nunca frena una carga
  return null;
end $$;
drop trigger if exists locales_avisa_repetidos on public.locales;
create trigger locales_avisa_repetidos after insert on public.locales
  referencing new table as nuevos for each statement execute function public.locales_avisa_repetidos();

create or replace function public.google_avisa_repetida() returns trigger
language plpgsql security definer set search_path = public as $$
declare l locales; o locales; a record;
begin
  if new.local_id is null or new.place_id is null then return null; end if;
  if tg_op = 'UPDATE' and old.local_id is not distinct from new.local_id and old.place_id is not distinct from new.place_id then return null; end if;
  select * into l from locales where id = new.local_id and estado in ('explotacion', 'apertura');
  if l.id is null then return null; end if;
  select x.* into o from google_fichas g join locales x on x.id = g.local_id and x.estado in ('explotacion', 'apertura')
   where g.company_id = new.company_id and g.place_id = new.place_id and g.local_id <> new.local_id order by x.id limit 1;
  if o.id is null then return null; end if;
  for a in select email from members where company_id = new.company_id and role = 'admin' loop
    perform aviso_crear(a.email, 'peticion', 'Dos salones con la misma ficha de Google',
      l.dni || ' ' || l.nombre || ' ↔ ' || o.dni || ' ' || o.nombre || '. O es el mismo salón repetido, o uno tiene la ficha equivocada.',
      'index.html#local-' || l.id, 'synqalia', null, null, new.company_id);
  end loop;
  return null;
exception when others then
  raise warning 'google_avisa_repetida: %', sqlerrm;
  return null;
end $$;
drop trigger if exists google_avisa_repetida on public.google_fichas;
create trigger google_avisa_repetida after insert or update of place_id, local_id on public.google_fichas
  for each row execute function public.google_avisa_repetida();

revoke all on function public.salon_palabras(text), public.salon_se_parece(text, text, text, text, text, text, text, text, text, text),
  public.local_parecidos(text, text, text, text, text), public.locales_avisa_repetidos(), public.google_avisa_repetida() from public, anon, authenticated;
grant execute on function public.local_parecidos(text, text, text, text, text) to authenticated;
