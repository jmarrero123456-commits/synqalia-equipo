-- Actualizaciones estilo Monday: hilos (respuestas), menciones (@persona y @tablero), «me gusta»,
-- «visto por» (lecturas por ficha) y avisos para la pantalla de Inicio.
-- SQL estándar de PostgreSQL. La única dependencia del proveedor es me_email(), que ya lee
-- app.user_email (servidor propio) o el JWT (Supabase).

-- 1) Comentarios: respuestas, edición, adjuntos, menciones y empresa
alter table public.comments add column if not exists parent_id bigint references public.comments(id) on delete cascade;
alter table public.comments add column if not exists edited_at timestamptz;
alter table public.comments add column if not exists files jsonb not null default '[]'::jsonb;
alter table public.comments add column if not exists mentions text[] not null default '{}';
alter table public.comments add column if not exists company_id text;
update public.comments c set company_id = m.company_id
  from public.members m where c.company_id is null and lower(m.email) = lower(c.author_email);
update public.comments set company_id = (select company_id from public.members where company_id is not null limit 1) where company_id is null;
alter table public.comments alter column company_id set default public.app_empresa_actual();
create index if not exists comments_item_idx on public.comments(item_id, created_at);
create index if not exists comments_parent_idx on public.comments(parent_id);

-- editar o borrar solo lo propio (borrar ya existía)
drop policy if exists comments_upd on public.comments;
create policy comments_upd on public.comments for update
  using (lower(author_email) = public.me_email())
  with check (lower(author_email) = public.me_email());

-- ¿Puede este correo ver el tablero? (para avisar solo a quien tiene acceso)
create or replace function public.email_ve_tablero(p_email text, p_board bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from members where lower(email) = lower(p_email) and role = 'admin')
      or exists(select 1 from space_members sm join boards b on b.space_id = sm.space_id
                where b.id = p_board and lower(sm.email) = lower(p_email))
$$;

-- 2) «Me gusta»
create table if not exists public.comment_likes (
  comment_id bigint not null references public.comments(id) on delete cascade,
  email text not null,
  company_id text not null default public.app_empresa_actual(),
  created_at timestamptz not null default now(),
  primary key (comment_id, email)
);
alter table public.comment_likes enable row level security;
drop policy if exists likes_read on public.comment_likes;
create policy likes_read on public.comment_likes for select
  using (company_id = public.app_empresa_actual()
         and exists (select 1 from public.comments c where c.id = comment_id));  -- hereda la visibilidad del comentario
drop policy if exists likes_ins on public.comment_likes;
create policy likes_ins on public.comment_likes for insert
  with check (lower(email) = public.me_email() and exists (select 1 from public.comments c where c.id = comment_id));
drop policy if exists likes_del on public.comment_likes;
create policy likes_del on public.comment_likes for delete using (lower(email) = public.me_email());

-- 3) Lecturas por ficha («visto por» y burbuja sin leer)
create table if not exists public.item_reads (
  email text not null,
  item_id bigint not null references public.items(id) on delete cascade,
  read_at timestamptz not null default now(),
  company_id text not null default public.app_empresa_actual(),
  primary key (email, item_id)
);
alter table public.item_reads enable row level security;
drop policy if exists reads_read on public.item_reads;
create policy reads_read on public.item_reads for select
  using (company_id = public.app_empresa_actual()
         and (can_space(board_space(item_board(item_id))) or item_id in (select public.items_enlazados_visibles())));
drop policy if exists reads_ins on public.item_reads;
create policy reads_ins on public.item_reads for insert with check (lower(email) = public.me_email());
drop policy if exists reads_upd on public.item_reads;
create policy reads_upd on public.item_reads for update using (lower(email) = public.me_email()) with check (lower(email) = public.me_email());

-- 4) Avisos (menciones, @tablero y respuestas). Solo los crea el disparador; cada uno ve y marca los suyos.
create table if not exists public.avisos (
  id bigint generated always as identity primary key,
  company_id text not null,
  email text not null,
  tipo text not null check (tipo in ('mencion', 'tablero', 'respuesta')),
  comment_id bigint not null references public.comments(id) on delete cascade,
  item_id bigint not null references public.items(id) on delete cascade,
  board_id bigint not null,
  actor_email text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (email, comment_id)
);
create index if not exists avisos_email_idx on public.avisos(lower(email), created_at desc);
alter table public.avisos enable row level security;
drop policy if exists avisos_read on public.avisos;
create policy avisos_read on public.avisos for select
  using (lower(email) = public.me_email() and company_id = public.app_empresa_actual());
drop policy if exists avisos_upd on public.avisos;
create policy avisos_upd on public.avisos for update
  using (lower(email) = public.me_email()) with check (lower(email) = public.me_email());

create or replace function public.comments_avisos()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_board bigint; v_space text; v_actor text := lower(new.author_email);
  v_company text := coalesce(new.company_id, public.app_empresa_actual(), 'sistema');
  r record;
begin
  select board_id into v_board from items where id = new.item_id;
  if v_board is null then return new; end if;
  select space_id into v_space from boards where id = v_board;

  -- @persona
  for r in select distinct lower(m) e from unnest(new.mentions) m where m <> '@tablero' loop
    if r.e <> v_actor and public.email_ve_tablero(r.e, v_board) then
      insert into avisos(company_id, email, tipo, comment_id, item_id, board_id, actor_email)
      values (v_company, r.e, 'mencion', new.id, new.item_id, v_board, v_actor) on conflict do nothing;
    end if;
  end loop;

  -- @tablero: todos los del grupo de trabajo
  if '@tablero' = any(new.mentions) then
    insert into avisos(company_id, email, tipo, comment_id, item_id, board_id, actor_email)
    select v_company, lower(sm.email), 'tablero', new.id, new.item_id, v_board, v_actor
      from space_members sm where sm.space_id = v_space and lower(sm.email) <> v_actor
    on conflict do nothing;
  end if;

  -- respuesta: avisa a quien escribió la actualización y a quienes ya respondieron en el hilo
  if new.parent_id is not null then
    insert into avisos(company_id, email, tipo, comment_id, item_id, board_id, actor_email)
    select v_company, e, 'respuesta', new.id, new.item_id, v_board, v_actor
      from (select lower(author_email) e from comments where id = new.parent_id
            union select lower(author_email) from comments where parent_id = new.parent_id) x
     where e <> v_actor and public.email_ve_tablero(e, v_board)
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists comments_avisos_trg on public.comments;
create trigger comments_avisos_trg after insert on public.comments
  for each row execute function public.comments_avisos();

-- 5) Burbujas: nº de actualizaciones por ficha, la última y si la he leído (respeta RLS: security invoker)
create or replace function public.mis_burbujas(p_board bigint default null)
returns table(item_id bigint, n int, last_at timestamptz, last_author text, read_at timestamptz)
language sql stable set search_path = public as $$
  select c.item_id, count(*)::int, max(c.created_at),
         (array_agg(lower(c.author_email) order by c.created_at desc))[1],
         (select r.read_at from item_reads r where r.item_id = c.item_id and lower(r.email) = public.me_email())
    from comments c join items i on i.id = c.item_id
   where p_board is null or i.board_id = p_board
   group by c.item_id
$$;

-- Marca la ficha como leída (y sus avisos)
create or replace function public.marcar_leido(p_item bigint)
returns void language sql security invoker set search_path = public as $$
  insert into item_reads(email, item_id, read_at) values (public.me_email(), p_item, now())
    on conflict (email, item_id) do update set read_at = excluded.read_at;
  update avisos set read_at = now() where lower(email) = public.me_email() and item_id = p_item and read_at is null;
$$;

-- tiempo real para la campanita / Inicio
do $$ begin
  begin execute 'alter publication supabase_realtime add table public.avisos'; exception when others then null; end;
end $$;
