-- synqalia · chat interno: recibido, visto, escuchado y abierto por mensaje y persona (02/12/2026)
-- Solo añade (tabla nueva y funciones); no cambia ni borra nada de lo existente.
--   recibido  → le ha llegado a su Synqalia (la app la abre o recibe el mensaje en tiempo real)
--   visto     → ha abierto ese chat con el mensaje dentro
--   escuchado → ha reproducido la nota de voz
--   abierto   → ha abierto la foto o el documento
-- Se escribe solo con las funciones de abajo (SECURITY DEFINER); se lee si eres integrante del chat (RLS).

create table if not exists public.chat_receipts (
  message_id bigint not null references public.chat_messages(id) on delete cascade,
  chat_id uuid not null references public.chats(id) on delete cascade,
  email text not null,
  kind text not null check (kind in ('recibido', 'visto', 'escuchado', 'abierto')),
  at timestamptz not null default now(),
  primary key (message_id, email, kind)
);
create index if not exists chat_receipts_chat_idx on public.chat_receipts (chat_id, at desc);

alter table public.chat_receipts enable row level security;
drop policy if exists chat_receipts_read on public.chat_receipts;
create policy chat_receipts_read on public.chat_receipts for select using (public.is_chat_member(chat_id));

-- visto (y por tanto recibido) de todo lo que te han escrito en ese chat; mantiene last_read_at como antes
create or replace function public.chat_mark_read(p_chat uuid)
returns void language plpgsql security definer set search_path = public as $$
declare me text := public.me_email();
begin
  update chat_members set last_read_at = now() where chat_id = p_chat and lower(email) = me;
  if not found then return; end if;
  insert into chat_receipts (message_id, chat_id, email, kind)
    select m.id, m.chat_id, me, k.kind
    from chat_messages m cross join (values ('recibido'), ('visto')) as k(kind)
    where m.chat_id = p_chat and lower(m.from_email) <> me and m.created_at > now() - interval '60 days'
  on conflict do nothing;
end $$;

-- recibido: lo que te ha llegado en todos tus chats (se llama al abrir Synqalia y al llegar un mensaje)
create or replace function public.chat_mark_delivered()
returns void language plpgsql security definer set search_path = public as $$
declare me text := public.me_email();
begin
  insert into chat_receipts (message_id, chat_id, email, kind)
    select m.id, m.chat_id, me, 'recibido'
    from chat_messages m join chat_members cm on cm.chat_id = m.chat_id and lower(cm.email) = me
    where lower(m.from_email) <> me and m.created_at > now() - interval '60 days'
  on conflict do nothing;
end $$;

-- escuchado / abierto: al reproducir una nota de voz o abrir una foto o un documento de otra persona
create or replace function public.chat_receipt(p_msg bigint, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); c uuid; de text;
begin
  if p_kind not in ('escuchado', 'abierto') then raise exception 'tipo no válido'; end if;
  select chat_id, lower(from_email) into c, de from chat_messages where id = p_msg;
  if c is null or de = me or not public.is_chat_member(c) then return; end if;
  insert into chat_receipts (message_id, chat_id, email, kind) values (p_msg, c, me, 'recibido'), (p_msg, c, me, 'visto'), (p_msg, c, me, p_kind)
  on conflict do nothing;
end $$;

revoke all on function public.chat_mark_delivered() from public;
revoke all on function public.chat_receipt(bigint, text) from public;
grant execute on function public.chat_mark_delivered() to authenticated;
grant execute on function public.chat_receipt(bigint, text) to authenticated;

-- avisos en tiempo real de los vistos (en otro servidor: sondeo periódico de chat_receipts)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'chat_receipts') then
    execute 'alter publication supabase_realtime add table public.chat_receipts';
  end if;
end $$;
