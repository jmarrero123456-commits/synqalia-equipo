-- Portal de proveedores · envío automático de correos (18/12/2026).
-- Cada minuto se llama a la función «proveedores» (acción tick): manda la cola prov_correos y limpia códigos y
-- sesiones caducados. El secreto de la llamada se genera aquí y se guarda en prov_ajustes (tabla estándar que solo
-- lee el rol de servicio), así no hay que copiarlo a mano. En un servidor propio, el mismo tick lo llama cualquier
-- programador de tareas (cron del sistema, EventBridge) con ese secreto; pg_cron y pg_net solo son el transporte de hoy.

create table if not exists public.prov_ajustes (
  clave text primary key,
  valor text not null,
  updated_at timestamptz not null default now()
);
alter table public.prov_ajustes enable row level security;
revoke all on public.prov_ajustes from anon, authenticated;
grant select on public.prov_ajustes to service_role;

insert into public.prov_ajustes (clave, valor)
values ('cron_secret', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (clave) do nothing;

-- Llama al tick (asíncrono; la respuesta queda en net._http_response).
create or replace function public.prov_tick_llamar() returns bigint
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  select valor into u from prov_ajustes where clave = 'funcion_url';
  select valor into s from prov_ajustes where clave = 'cron_secret';
  return net.http_post(
    url := coalesce(u, 'https://bijxbyoahhbvvegvwrlu.supabase.co/functions/v1/proveedores'),
    body := jsonb_build_object('action', 'tick'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', s),
    timeout_milliseconds := 55000);
end $$;
revoke all on function public.prov_tick_llamar() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'prov-tick';
    perform cron.schedule('prov-tick', '* * * * *', 'select public.prov_tick_llamar()');
  end if;
end $$;

-- Las funciones de disparador no se llaman desde la API.
revoke all on function public.prov_sync() from public, anon, authenticated;
revoke all on function public.prov_guarda() from public, anon, authenticated;
