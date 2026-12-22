-- Aviso en la campana del administrador cuando alguien del equipo abre una conversación, deja una nota o responde
-- en el historial de un local (Jaime, 22/12/2026). Lleva a esa conversación concreta.
--  * Solo avisa a los administradores de la empresa; nunca a los área managers. Quien escribe no se avisa a sí mismo.
--  * Un borrador no avisa: avisa al guardarse en el historial, y una sola vez (editarlo después no repite el aviso).
--  * Las cargas hechas desde la base de datos (sin una persona con la sesión abierta) no avisan.

create or replace function public.conversacion_avisar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_me text := me_email(); v_quien text; v_local text; v_titulo text; v_texto text; v_ancla text; r record;
begin
  if coalesce(v_me, '') = '' then return new; end if;
  if tg_table_name = 'local_visitas' then
    if new.tipo not in ('conversacion', 'visita') or new.estado <> 'cerrada' then return new; end if;
    if tg_op = 'UPDATE' and old.estado = 'cerrada' then return new; end if;
  end if;
  select coalesce(nullif(name, ''), email) into v_quien from members where lower(email) = v_me and company_id = new.company_id limit 1;
  v_quien := coalesce(v_quien, v_me);
  select nombre into v_local from locales where id = new.local_id and company_id = new.company_id;
  if tg_table_name = 'local_visitas' then
    v_titulo := 'Nueva conversación de ' || v_quien || ' · ' || coalesce(v_local, 'un local');
    v_texto := concat_ws(' · ', nullif(new.tema, ''), nullif(left(new.resumen, 160), ''));
    v_ancla := 'c' || new.id;
  elsif new.visita_id is not null then
    v_titulo := v_quien || ' ha respondido · ' || coalesce(v_local, 'un local');
    v_texto := left(new.texto, 160); v_ancla := 'c' || new.visita_id;
  else
    v_titulo := 'Nueva nota de ' || v_quien || ' · ' || coalesce(v_local, 'un local');
    v_texto := left(new.texto, 160); v_ancla := 'n' || new.id;
  end if;
  for r in select email from members where company_id = new.company_id and role = 'admin' loop
    perform aviso_crear(r.email, 'peticion', v_titulo, v_texto, './?z=equipo#local-' || new.local_id || '-' || v_ancla, v_me, null, null, new.company_id);
  end loop;
  return new;
end $$;
revoke all on function public.conversacion_avisar() from public, anon, authenticated;

drop trigger if exists conv_avisar on public.local_visitas;
create trigger conv_avisar after insert or update of estado on public.local_visitas for each row execute function public.conversacion_avisar();
drop trigger if exists conv_avisar on public.local_comentarios;
create trigger conv_avisar after insert on public.local_comentarios for each row execute function public.conversacion_avisar();
