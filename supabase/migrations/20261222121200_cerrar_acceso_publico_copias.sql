-- Cierra el acceso público a 10 tablas de copia y 4 funciones internas (OK de Jaime, 22/12/2026). No borra datos.
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['backup_board10_20261201_firmada','backup_ops_20261201_firmada','backup_ops_20261201_agenda',
    'backup_board10_20261201_agenda','backup_board2_20261201_leads','backup_leads_20261201','backup_works_20261204',
    'backup_works_comments_20261204','backup_ops_20261204','backup_board10_20261204'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('stock_cargar_empresa','stock_casar_empresa','works_reg','com_evento') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
