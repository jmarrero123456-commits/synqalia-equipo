-- Cuadro de Obras: columna «Presupuesto validado» con lo aprobado en Xima (16/12/2026, petición de Jaime)
-- items.data.xima_presupuesto = suma de las subcontratas elegidas y aprobadas del proyecto de Xima enlazado
-- (items.data.xima_id). Lo mantienen dos disparadores (PostgreSQL estándar). En el cuadro, pulsar la cifra abre
-- el proyecto en Xima, en Inversión. La columna del PDF («Presupuesto (doc)») se oculta: sigue en la ficha.

create or replace function public.obra_xima_presupuesto(p_xima text) returns numeric
language sql stable security definer set search_path = public as $$
  select sum(importe) from obra_subcontratas where xima_id = p_xima and elegida and estado = 'aprobada'
$$;

-- al cambiar subcontratas: actualiza la cifra en las obras enlazadas
create or replace function public.obra_xima_presupuesto_sync() returns trigger
language plpgsql security definer set search_path = public as $$
declare x text := coalesce(new.xima_id, old.xima_id); v numeric;
begin
  v := public.obra_xima_presupuesto(x);
  update items set data = case when v is null then data - 'xima_presupuesto' else jsonb_set(data, '{xima_presupuesto}', to_jsonb(v)) end
   where data->>'xima_id' = x and (data->'xima_presupuesto') is distinct from to_jsonb(v);
  return null;
end $$;
drop trigger if exists obra_xima_presupuesto_sync on public.obra_subcontratas;
create trigger obra_xima_presupuesto_sync after insert or update or delete on public.obra_subcontratas
  for each row execute function public.obra_xima_presupuesto_sync();

-- al enlazar o desenlazar una obra con Xima
create or replace function public.obra_item_xima_presupuesto() returns trigger
language plpgsql security definer set search_path = public as $$
declare v numeric;
begin
  if tg_op = 'UPDATE' and (new.data->>'xima_id') is not distinct from (old.data->>'xima_id') then return new; end if;
  v := case when new.data->>'xima_id' is not null then public.obra_xima_presupuesto(new.data->>'xima_id') end;
  new.data := case when v is null then new.data - 'xima_presupuesto' else jsonb_set(new.data, '{xima_presupuesto}', to_jsonb(v)) end;
  return new;
end $$;
drop trigger if exists obra_item_xima_presupuesto on public.items;
create trigger obra_item_xima_presupuesto before insert or update of data on public.items
  for each row execute function public.obra_item_xima_presupuesto();

revoke execute on function public.obra_xima_presupuesto(text) from public, anon;

-- columna nueva en el cuadro de Obras (después de «Siguiente paso») y el PDF oculto
do $$
declare b record; nc jsonb; c jsonb;
begin
  for b in select id, columns from boards where settings->>'tipo' = 'obras' and not columns @> '[{"key":"presupuesto_xima"}]' loop
    nc := '[]'::jsonb;
    for c in select x from jsonb_array_elements(b.columns) x loop
      nc := nc || jsonb_build_array(case when c->>'key' = 'presupuesto_doc' then c || '{"hidden": true}'::jsonb else c end);
      if c->>'key' = 'siguiente_paso' then
        nc := nc || '[{"key":"presupuesto_xima","type":"calc","calc":"xima","title":"Presupuesto validado"}]'::jsonb;
      end if;
    end loop;
    if not nc @> '[{"key":"presupuesto_xima"}]' then nc := nc || '[{"key":"presupuesto_xima","type":"calc","calc":"xima","title":"Presupuesto validado"}]'::jsonb; end if;
    update boards set columns = nc where id = b.id;
  end loop;
end $$;

-- cifra inicial de las obras ya enlazadas
update items set data = jsonb_set(data, '{xima_presupuesto}', to_jsonb(public.obra_xima_presupuesto(data->>'xima_id')))
 where data->>'xima_id' is not null and public.obra_xima_presupuesto(data->>'xima_id') is not null;
