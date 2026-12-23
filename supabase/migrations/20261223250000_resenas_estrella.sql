-- Estrella de reseñas negativas y control de respuestas automáticas (Jaime, 23/12/2026: «adelante»).
-- · google_negativas(): reseñas de 1 a 3★ por gestionar de MIS salones (el AM, los suyos; admin y marketing, todos).
--   Dos orígenes: casos de fichas conectadas (google_casos) y, en fichas leídas por Places, las de 1 a 3★ de los últimos
--   30 días que trae Google entre sus 5 reseñas. De Places no se guarda nada nuevo: solo una huella (md5) de la reseña gestionada.
-- · google_negativa_gestionar(): el AM anota que la ha hablado con el franquiciado o el salón; queda en el Historial del local.
-- · google_auto_resumen(): los lunes, aviso en la campana de admins y marketing con las respuestas automáticas de la semana.

create table if not exists public.google_neg_gestion (
  company_id text not null,
  local_id bigint not null references public.locales(id) on delete cascade,
  clave text not null,                 -- md5 de autor + fecha de la reseña: no guarda contenido de Google
  nota text,
  por text,
  at timestamptz not null default now(),
  visita_id bigint,
  primary key (local_id, clave)
);
alter table public.google_neg_gestion enable row level security;
revoke all on public.google_neg_gestion from anon, authenticated;
grant all on public.google_neg_gestion to service_role;

create or replace function public.google_neg_clave(p jsonb) returns text
language sql immutable set search_path = public as $$
  select md5(coalesce(p->>'autor', '') || '|' || coalesce(p->>'fecha', ''))
$$;

create or replace function public.google_negativas() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare co text := app_empresa_actual(); gestor boolean := google_es_gestor(); yo text := me_email(); r jsonb;
begin
  if co is null or yo is null then return jsonb_build_object('n', 0, 'items', '[]'::jsonb); end if;
  with mios as (select x as id from pyg_locales() x),
  casos as (
    select jsonb_build_object('tipo', 'caso', 'id', k.id, 'local_id', k.local_id, 'salon', l.nombre, 'propio', l.propio, 'estado', k.estado,
             'estrellas', g.estrellas, 'texto', left(g.texto, 600), 'autor', g.autor, 'fecha', coalesce(g.creada, k.created_at),
             'propuesta', left(k.propuesta, 600)) j, coalesce(g.creada, k.created_at) f
      from google_casos k join google_resenas g on g.id = k.resena_id join locales l on l.id = k.local_id
     where k.company_id = co and k.estado in ('nuevo', 'pedido', 'propuesta') and l.estado = 'explotacion'
       and (gestor or k.local_id in (select id from mios) or lower(k.asignado_email) = yo)),
  pl as (
    select jsonb_build_object('tipo', 'places', 'clave', google_neg_clave(e), 'local_id', f.local_id, 'salon', l.nombre, 'propio', l.propio,
             'estrellas', (e->>'estrellas')::int, 'texto', left(e->>'texto', 600), 'autor', e->>'autor', 'fecha', e->>'fecha', 'uri', e->>'uri') j,
           (e->>'fecha')::timestamptz f
      from google_fichas f join locales l on l.id = f.local_id cross join lateral jsonb_array_elements(case when jsonb_typeof(f.resenas_places) = 'array' then f.resenas_places else '[]'::jsonb end) e
     where f.company_id = co and f.origen = 'places' and l.estado = 'explotacion'
       and (e->>'estrellas') ~ '^[0-9]+$' and (e->>'estrellas')::int <= 3
       and (e->>'fecha') is not null and (e->>'fecha')::timestamptz > now() - interval '30 days'
       and (gestor or f.local_id in (select id from mios))
       and not exists (select 1 from google_fichas c where c.local_id = f.local_id and c.origen = 'gbp')
       and not exists (select 1 from google_neg_gestion n where n.local_id = f.local_id and n.clave = google_neg_clave(e))),
  todo as (select j, f from casos union all select j, f from pl)
  select jsonb_build_object('n', count(*), 'gestor', gestor, 'items', coalesce(jsonb_agg(j order by f desc), '[]'::jsonb)) into r from todo;
  return r;
end $$;
revoke all on function public.google_negativas() from public, anon;
grant execute on function public.google_negativas() to authenticated;

create or replace function public.google_negativa_gestionar(p_local bigint, p_clave text, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); yo text := me_email(); v_nom text; v_id bigint; n text := nullif(trim(p_nota), '');
begin
  if co is null or yo is null then raise exception 'Sin sesión'; end if;
  if not (google_es_gestor() or p_local in (select x from pyg_locales() x)) then raise exception 'Este salón no es tuyo'; end if;
  if not exists (select 1 from locales where id = p_local and company_id = co) then raise exception 'Salón no encontrado'; end if;
  if n is null then raise exception 'Cuenta qué se ha hecho'; end if;
  select name into v_nom from members where company_id = co and lower(email) = yo limit 1;
  insert into local_visitas (company_id, local_id, tipo, fecha, autor_email, autor, tema, estado, resumen)
  values (co, p_local, 'conversacion', current_date, yo, coalesce(v_nom, yo), 'Reseña negativa de Google', 'cerrada', left(n, 4000))
  returning id into v_id;
  insert into google_neg_gestion (company_id, local_id, clave, nota, por, visita_id) values (co, p_local, p_clave, left(n, 4000), yo, v_id)
  on conflict (local_id, clave) do update set nota = excluded.nota, por = excluded.por, at = now(), visita_id = excluded.visita_id;
  insert into audit_log (company_id, accion, detalle) values (co, 'google_negativa_gestionada', jsonb_build_object('local', p_local, 'por', yo, 'visita', v_id));
end $$;
revoke all on function public.google_negativa_gestionar(bigint, text, text) from public, anon;
grant execute on function public.google_negativa_gestionar(bigint, text, text) to authenticated;

-- Lunes: resumen de las respuestas automáticas de los últimos 7 días a admins y marketing
create or replace function public.google_auto_resumen() returns int
language plpgsql security definer set search_path = public as $$
declare e record; m record; n int := 0;
begin
  for e in select company_id, count(*) c, count(distinct local_id) s from google_resenas
            where publicada_por = 'synqalia (IA automática)' and respuesta_at > now() - interval '7 days' group by company_id loop
    for m in select distinct lower(x.email) email from (
               select email from members where company_id = e.company_id and role = 'admin'
               union select email from google_gestores where company_id = e.company_id and rol = 'marketing') x loop
      perform aviso_crear(m.email, 'comunicado', 'Respuestas automáticas de la semana: ' || e.c,
        e.c || ' reseñas de 4-5★ contestadas por la IA en ' || e.s || ' salones. Revísalas en Locations › Herramientas › Respuestas automáticas.',
        './?z=equipo#resenas-marketing', 'synqalia', null, null, e.company_id);
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function public.google_auto_resumen() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('google-auto-resumen', '0 7 * * 1', 'select public.google_auto_resumen()');
  end if;
end $$;
