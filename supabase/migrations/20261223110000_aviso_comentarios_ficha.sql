-- Los comentarios del historial de un local avisan también a quien lo lleva y a quien participa en esa conversación
-- (Jaime, 23/12/2026). Hasta ahora solo avisaban a los administradores (20261222230000_aviso_conversaciones.sql).
--  * Reciben el aviso: administradores, responsable del local (ficha y etapa abierta), autor de la conversación y quien ha
--    comentado en ella. Nunca quien escribe, y solo personas de la misma empresa que pueden ver ese local (local_ve).
--  * Sale en Mensajes (sobre), con enlace a la conversación. Mientras esté sin leer, los siguientes comentarios de la misma
--    conversación actualizan ese aviso («3 mensajes sin leer») en vez de crear otro.
--  * Igual que antes: un borrador no avisa, editar no repite el aviso y las cargas hechas desde la base de datos no avisan.

alter table public.avisos add column if not exists veces int not null default 1;

create or replace function public.conversacion_avisar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_me text := me_email(); v_quien text; v_local text; v_titulo text; v_texto text; v_ancla text; v_enlace text;
  v_visita bigint; v_antes text := coalesce(current_setting('app.user_email', true), ''); v_ve boolean; r record;
begin
  if coalesce(v_me, '') = '' then return new; end if;
  if tg_table_name = 'local_visitas' then
    if new.tipo not in ('conversacion', 'visita') or new.estado <> 'cerrada' then return new; end if;
    if tg_op = 'UPDATE' and old.estado = 'cerrada' then return new; end if;
  end if;
  select coalesce(nullif(name, ''), email) into v_quien from members where lower(email) = v_me and company_id = new.company_id limit 1;
  v_quien := coalesce(v_quien, v_me);
  select nombre into v_local from locales where id = new.local_id and company_id = new.company_id;
  v_local := coalesce(v_local, 'un local');
  if tg_table_name = 'local_visitas' then
    v_visita := new.id;
    v_titulo := 'Nueva conversación de ' || v_quien || ' · ' || v_local;
    v_texto := concat_ws(' · ', nullif(new.tema, ''), nullif(left(new.resumen, 160), ''));
    v_ancla := 'c' || new.id;
  elsif new.visita_id is not null then
    v_visita := new.visita_id;
    v_titulo := v_quien || ' ha respondido · ' || v_local;
    v_texto := left(new.texto, 160); v_ancla := 'c' || new.visita_id;
  else
    v_titulo := 'Nueva nota de ' || v_quien || ' · ' || v_local;
    v_texto := left(new.texto, 160); v_ancla := 'n' || new.id;
  end if;
  v_enlace := './?z=equipo#local-' || new.local_id || '-' || v_ancla;

  for r in
    select distinct lower(m.email) email from members m
     where m.company_id = new.company_id and lower(m.email) <> v_me
       and ( m.role = 'admin'
          or lower(m.email) in (
               select lower(l.responsable_email) from locales l where l.id = new.local_id and l.company_id = new.company_id
               union select lower(e.responsable_email) from local_etapas e where e.local_id = new.local_id and e.company_id = new.company_id and e.hasta is null
               union select lower(v.autor_email) from local_visitas v where v.id = v_visita and v.company_id = new.company_id
               union select lower(c.autor_email) from local_comentarios c where c.visita_id = v_visita and c.company_id = new.company_id) )
  loop
    -- quien participó pero ya no puede ver el local no recibe su contenido: se pregunta a local_ve como esa persona
    perform set_config('app.user_email', r.email, true);
    v_ve := local_ve(new.local_id);
    perform set_config('app.user_email', v_antes, true);
    continue when not coalesce(v_ve, false);

    update avisos a set veces = a.veces + 1, titulo = (a.veces + 1) || ' mensajes sin leer · ' || v_local,
           texto = left(v_quien || ': ' || v_texto, 200), actor_email = v_me, created_at = now()
     where a.id = (select x.id from avisos x where lower(x.email) = r.email and x.company_id = new.company_id
                      and x.enlace = v_enlace and x.read_at is null order by x.created_at desc limit 1);
    if not found then
      perform aviso_crear(r.email, 'peticion', v_titulo, v_texto, v_enlace, v_me, null, null, new.company_id);
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.conversacion_avisar() from public, anon, authenticated;
