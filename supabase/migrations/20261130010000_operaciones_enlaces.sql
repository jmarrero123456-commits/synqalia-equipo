-- Synqalia · Operaciones: columnas enlazadas (Lead, Proyecto) y nombre automático — 30/11/2026
-- Un tablero con settings.autonombre = true numera sus fichas (settings.prefijo + número: OP-26-001)
-- y forma el nombre: «código · proyecto (o título propio) · lead». El título propio se guarda en data.titulo.
-- Si se renombra una ficha enlazada (un lead o un proyecto), se recalcula el nombre de las operaciones que la enlazan.
-- PostgreSQL estándar.

create or replace function public.op_autonombre() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cfg jsonb; pref text; n int; lead_n text; proy_n text; base text;
begin
  if new.parent_id is not null then return new; end if;
  select settings into cfg from boards where id = new.board_id;
  if coalesce((cfg->>'autonombre')::boolean, false) is not true then return new; end if;
  pref := coalesce(cfg->>'prefijo', 'OP');

  -- código fijo
  if coalesce(new.data->>'codigo', '') = '' then
    select coalesce(max(nullif(regexp_replace(data->>'codigo', '^.*-', ''), '')::int), 0) + 1 into n
      from items where board_id = new.board_id and parent_id is null and data->>'codigo' like pref || '-%';
    new.data := jsonb_set(coalesce(new.data, '{}'::jsonb), '{codigo}', to_jsonb(pref || '-' || lpad(n::text, 3, '0')));
  end if;

  -- título propio: si alguien escribe el nombre a mano, pasa a ser el título
  if tg_op = 'INSERT' then
    if coalesce(new.data->>'titulo', '') = '' and new.name is not null and new.name not like pref || '-%' then
      new.data := jsonb_set(new.data, '{titulo}', to_jsonb(new.name));
    end if;
  elsif new.name is distinct from old.name and new.name not like pref || '-%' then
    new.data := jsonb_set(new.data, '{titulo}', to_jsonb(new.name));
  elsif coalesce(new.data->>'titulo', '') = '' and old.name is not null and old.name not like pref || '-%' then
    new.data := jsonb_set(new.data, '{titulo}', to_jsonb(old.name));   -- fichas que ya existían: su nombre pasa a título
  end if;

  select name into lead_n from items where id = nullif(new.data->>'lead', '')::bigint;
  select name into proy_n from items where id = nullif(new.data->>'proyecto', '')::bigint;
  base := coalesce(proy_n, nullif(new.data->>'titulo', ''));
  new.name := concat_ws(' · ', new.data->>'codigo', base, lead_n);
  return new;
end $$;

drop trigger if exists op_autonombre on public.items;
create trigger op_autonombre before insert or update on public.items
  for each row execute function public.op_autonombre();

create or replace function public.op_renombrar_enlazadas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.name is distinct from old.name and pg_trigger_depth() < 2 then
    update items o set updated_at = now()
      from boards b
     where o.board_id = b.id and coalesce((b.settings->>'autonombre')::boolean, false)
       and o.parent_id is null and o.id <> new.id
       and (o.data->>'lead' = new.id::text or o.data->>'proyecto' = new.id::text);
  end if;
  return null;
end $$;

drop trigger if exists op_renombrar_enlazadas on public.items;
create trigger op_renombrar_enlazadas after update of name on public.items
  for each row execute function public.op_renombrar_enlazadas();
