-- synqalia · chat interno: editar mis mensajes (02/12/2026)
-- Solo añade: columna edited_at y la función chat_edit_message (únicamente el autor puede editar su mensaje).
-- De paso, el resumen del chat para los documentos («📎 nombre») en vez de quedar vacío.

alter table public.chat_messages add column if not exists edited_at timestamptz;

create or replace function public.chat_edit_message(p_id bigint, p_body text)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); m record; b text := btrim(coalesce(p_body, '')); t timestamptz := now();
begin
  select id, chat_id, lower(from_email) as de, kind, created_at, media into m from chat_messages where id = p_id;
  if m.id is null or m.de <> me then raise exception 'Solo puedes editar tus mensajes'; end if;
  if m.kind not in ('texto', 'foto', 'archivo') then raise exception 'Este mensaje no se puede editar'; end if;
  if length(b) > 8000 then raise exception 'El mensaje es demasiado largo'; end if;
  if m.kind = 'texto' and length(b) = 0 then raise exception 'El mensaje no puede quedar vacío'; end if;
  update chat_messages set body = b, edited_at = t where id = p_id;
  -- si es el último mensaje del chat, se actualiza también la vista previa de la lista
  update chats set last_text = left(case m.kind when 'foto' then '📷 ' || coalesce(nullif(b, ''), 'Foto')
      when 'archivo' then '📎 ' || coalesce(nullif(b, ''), m.media ->> 'name', 'Archivo') else b end, 200)
    where id = m.chat_id and last_at = m.created_at;
  return t;
end $$;
revoke all on function public.chat_edit_message(bigint, text) from public;
grant execute on function public.chat_edit_message(bigint, text) to authenticated;

create or replace function public.chat_msg_touch()
returns trigger language plpgsql security definer set search_path = public as $$
declare t text;
begin
  t := case new.kind
    when 'foto' then '📷 ' || coalesce(nullif(new.body, ''), 'Foto')
    when 'audio' then '🎤 Nota de voz' || coalesce(' (' || (new.media->>'dur')::int / 60 || ':' || lpad(((new.media->>'dur')::int % 60)::text, 2, '0') || ')', '')
    when 'archivo' then '📎 ' || coalesce(nullif(new.body, ''), new.media->>'name', 'Archivo')
    else new.body end;
  update chats set last_at = new.created_at, last_text = left(t, 200), last_from = lower(new.from_email) where id = new.chat_id;
  update chat_members set last_read_at = new.created_at where chat_id = new.chat_id and lower(email) = lower(new.from_email);
  return new;
end $$;
