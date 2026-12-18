-- Ficha del local · fase 2: enlazar operaciones, obras y estudios de Xima al local (18/12/2026).
--  * Columna «Local» (tipo salon, clave local_id) en Proyectos y Operaciones de Expansión.
--  * Los proyectos de Xima guardan data.local_id. Si vienen de una obra de Works, lo toman del salón de la obra
--    y lo siguen al cambiar el salón. Xima guarda el documento entero desde el navegador, así que un guardado
--    que no traiga local_id conserva el que había.
--  * local_xima_enlazar(): enlaza a mano un estudio de Xima a un local desde la ficha.

-- 1) Columna «Local» en los tableros de Expansión que aún no la tienen
update public.boards b
   set columns = jsonb_insert(b.columns, '{1}', '{"key":"local_id","type":"salon","title":"Local"}'::jsonb)
 where b.space_id = 'expansion'
   and b.name ~* '^(proyectos|operaciones)'
   and not exists (select 1 from jsonb_array_elements(b.columns) c where c->>'key' = 'local_id');

-- 2) Xima conserva local_id si un guardado del navegador no lo trae
create or replace function public.xima_conserva_local() returns trigger
language plpgsql as $$
begin
  if new.col = 'projects' and old.data ? 'local_id' and not (new.data ? 'local_id') then
    new.data := new.data || jsonb_build_object('local_id', old.data->'local_id');
  end if;
  return new;
end $$;
drop trigger if exists xima_conserva_local on public.xima_docs;
create trigger xima_conserva_local before update on public.xima_docs
  for each row execute function public.xima_conserva_local();

-- 3) El salón de una obra de Works pasa a su proyecto de Xima
create or replace function public.obra_local_a_xima() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.data ? 'xima_id' and coalesce(new.data->>'salon', '') <> ''
     and (tg_op = 'INSERT' or new.data->'salon' is distinct from old.data->'salon' or new.data->'xima_id' is distinct from old.data->'xima_id') then
    update public.xima_docs x
       set data = x.data || jsonb_build_object('local_id', (new.data->>'salon')::bigint)
     where x.company_id = coalesce(app_empresa_actual(), x.company_id) and x.col = 'projects' and x.id = new.data->>'xima_id'
       and x.data->'local_id' is distinct from to_jsonb((new.data->>'salon')::bigint);
  end if;
  return new;
end $$;
drop trigger if exists obra_local_a_xima on public.items;
create trigger obra_local_a_xima after insert or update of data on public.items
  for each row execute function public.obra_local_a_xima();

-- Relleno inicial desde las obras que ya tienen salón
update public.xima_docs x
   set data = x.data || jsonb_build_object('local_id', (i.data->>'salon')::bigint)
  from public.items i
 where x.col = 'projects' and x.id = i.data->>'xima_id'
   and coalesce(i.data->>'salon', '') ~ '^\d+$';

-- 4) Enlazar un estudio de Xima a un local desde la ficha
create or replace function public.local_xima_enlazar(p_doc text, p_local bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual();
begin
  if not (xima_puede() and local_puede(p_local, 'expedientes')) then
    raise exception 'No puedes enlazar estudios a este local';
  end if;
  update public.xima_docs
     set data = data || jsonb_build_object('local_id', p_local), updated_at = now(), updated_by = me_email()
   where company_id = v_co and col = 'projects' and id = p_doc;
  if not found then raise exception 'No encuentro ese estudio de Xima'; end if;
  insert into audit_log(company_id, accion, detalle)
  values (v_co, 'red.xima.enlazar', jsonb_build_object('doc', p_doc, 'local_id', p_local, 'por', me_email()));
end $$;
revoke all on function public.local_xima_enlazar(text, bigint) from public;
grant execute on function public.local_xima_enlazar(text, bigint) to authenticated;
