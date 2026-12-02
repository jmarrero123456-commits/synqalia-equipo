-- synqalia · chat interno: fotos, notas de voz y documentos (02/12/2026)
-- Recoge en un archivo versionado el esquema de adjuntos del chat (aplicado el 19/11/2026 sin archivo) y añade «archivo».
-- Archivos en el cubo privado «chat», ruta <id del chat>/<uuid>.<ext>; solo los integrantes del chat pueden subir y leer
-- (políticas chat_media_upload / chat_media_read con is_chat_member_path). Se abren con enlaces firmados que caducan.

alter table public.chat_messages add column if not exists kind text not null default 'texto';
alter table public.chat_messages add column if not exists media jsonb;

alter table public.chat_messages drop constraint if exists chat_messages_kind_check;
alter table public.chat_messages add constraint chat_messages_kind_check
  check (kind in ('texto', 'foto', 'audio', 'archivo', 'llamada'));

alter table public.chat_messages drop constraint if exists chat_messages_body_check;
alter table public.chat_messages add constraint chat_messages_body_check
  check (length(body) <= 8000 and (length(body) >= 1 or (kind in ('foto', 'audio', 'archivo') and media is not null)));

-- el archivo tiene que estar en la carpeta de ese mismo chat
alter table public.chat_messages drop constraint if exists chat_messages_media_check;
alter table public.chat_messages add constraint chat_messages_media_check
  check (media is null or (kind in ('foto', 'audio', 'archivo') and (media ->> 'path') like (chat_id::text || '/%')));

insert into storage.buckets (id, name, public, file_size_limit)
values ('chat', 'chat', false, 26214400)
on conflict (id) do nothing;

create or replace function public.is_chat_member_path(p text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare f text := split_part(p, '/', 1);
begin
  if f !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return public.is_chat_member(f::uuid);
end $$;

drop policy if exists chat_media_read on storage.objects;
create policy chat_media_read on storage.objects for select to authenticated
  using (bucket_id = 'chat' and public.is_chat_member_path(name));
drop policy if exists chat_media_upload on storage.objects;
create policy chat_media_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and public.is_chat_member_path(name));
