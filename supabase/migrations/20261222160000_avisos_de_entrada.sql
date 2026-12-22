-- Aviso al administrador cuando una persona entra en Synqalia (pedido por Jaime, 22/12/2026).
-- «Entrar» = iniciar sesión, o volver a usar la aplicación después de 4 horas sin actividad: las sesiones quedan abiertas
-- y casi nadie escribe la contraseña a diario. Los administradores no se avisan a sí mismos (su dispositivo nuevo sí avisa).
create table if not exists public.seguridad_actividad (
  user_id uuid primary key, ultima timestamptz not null, sesion_at timestamptz not null
);
alter table public.seguridad_actividad enable row level security;
revoke all on public.seguridad_actividad from public, anon, authenticated;

-- Actividad por persona: última renovación de sesión y último inicio. Junto con seguridad_revisar_sesiones, único sitio
-- que lee las sesiones de Supabase Auth: al migrar, cambiar solo estas dos funciones.
create or replace function public.seguridad_ultima_actividad() returns table (user_id uuid, email text, company_id text, ultima timestamptz, sesion_at timestamptz)
language sql stable security definer set search_path to 'public' as $$
  select s.user_id, lower(u.email), m.company_id, max(greatest(s.created_at, s.refreshed_at at time zone 'UTC')), max(s.created_at)
    from auth.sessions s join auth.users u on u.id = s.user_id join members m on lower(m.email) = lower(u.email)
   where m.role is distinct from 'admin' group by 1, 2, 3 $$;

create or replace function public.seguridad_revisar_entradas() returns int
language plpgsql security definer set search_path to 'public' as $$
declare r record; n int := 0;
begin
  for r in select a.*, p.ultima antes, p.sesion_at sesion_antes from seguridad_ultima_actividad() a left join seguridad_actividad p on p.user_id = a.user_id
            where p.user_id is null or a.ultima > p.ultima or a.sesion_at > p.sesion_at loop
    insert into seguridad_actividad(user_id, ultima, sesion_at) values (r.user_id, r.ultima, r.sesion_at)
      on conflict (user_id) do update set ultima = greatest(seguridad_actividad.ultima, excluded.ultima), sesion_at = excluded.sesion_at;
    if (r.antes is null or r.sesion_at > r.sesion_antes or r.ultima > r.antes + interval '4 hours')
       -- la entrada desde un dispositivo nuevo ya tiene su propio aviso
       and not exists (select 1 from seguridad_alertas where company_id = r.company_id and tipo = 'dispositivo_nuevo' and persona = r.email and created_at > now() - interval '5 minutes') then
      insert into seguridad_alertas(company_id, tipo, persona, titulo, texto)
      values (r.company_id, 'entrada', r.email, persona_nombre(r.company_id, r.email) || ' ha entrado en Synqalia',
        persona_nombre(r.company_id, r.email) || case when r.antes is null or r.sesion_at > r.sesion_antes then ' ha iniciado sesión el ' else ' ha vuelto a entrar el ' end
        || to_char(r.ultima at time zone 'Europe/Madrid', 'DD/MM "a las" HH24:MI') || '.');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
-- lo anterior a hoy no genera avisos
insert into public.seguridad_actividad(user_id, ultima, sesion_at) select user_id, ultima, sesion_at from public.seguridad_ultima_actividad() on conflict do nothing;

create or replace function public.seguridad_tick() returns bigint
language plpgsql security definer set search_path to 'public' as $$
begin
  perform seguridad_revisar_sesiones();
  perform seguridad_revisar_entradas();
  if not exists (select 1 from seguridad_correos()) then return null; end if;
  return net.http_post(
    url := coalesce((select valor from seguridad_secretos where clave = 'funcion_url'), 'https://bijxbyoahhbvvegvwrlu.supabase.co/functions/v1/archivos'),
    body := jsonb_build_object('op', 'tick'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select valor from seguridad_secretos where clave = 'cron')),
    timeout_milliseconds := 60000);
end $$;

do $$ declare f text; begin
  foreach f in array array['seguridad_ultima_actividad()','seguridad_revisar_entradas()','seguridad_tick()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
end $$;
