-- Reseñas de Google, mejoras (22/12/2026, «adelante con todo el desarrollo» de Jaime):
--  · plantillas de publicaciones por marca ({salon} = nombre del salón en Google)
--  · horario especial por fechas en cada salón: festivos con fecha de fin (rango) y «quitar»
--  · competencia cercana: las 5 peluquerías más cercanas de cada salón (Places API, se borra a los 30 días)
--    y por mes solo nuestro cálculo (puesto y medias de la zona)
create table if not exists public.google_plantillas (
  id bigint generated always as identity primary key,
  company_id text not null,
  marca text,                                   -- null = para todas las marcas
  nombre text not null,
  tipo text not null default 'STANDARD' check (tipo in ('STANDARD', 'OFFER', 'EVENT')),
  titulo text, texto text not null, boton text, boton_url text, foto_ref text,
  created_by text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists google_plantillas_co_idx on public.google_plantillas(company_id);
alter table public.google_plantillas enable row level security;
drop policy if exists gpla_ver on public.google_plantillas;
create policy gpla_ver on public.google_plantillas for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.google_es_gestor()));
grant select on public.google_plantillas to authenticated;

alter table public.google_festivos add column if not exists fin date;
alter table public.google_festivos add column if not exists quitar boolean not null default false;

create table if not exists public.google_competencia (
  company_id text not null,
  local_id bigint not null references public.locales(id) on delete cascade,
  place_id text not null,
  nombre text, nota numeric(2,1), total int, distancia_m int, maps_uri text,
  leida_at timestamptz not null default now(),
  primary key (local_id, place_id)
);
create index if not exists google_competencia_co_idx on public.google_competencia(company_id, local_id);
alter table public.google_competencia enable row level security;
drop policy if exists gcom_ver on public.google_competencia;
create policy gcom_ver on public.google_competencia for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));

create table if not exists public.google_competencia_mes (
  company_id text not null,
  local_id bigint not null references public.locales(id) on delete cascade,
  mes date not null,
  nota numeric(3,2), total int,                 -- nuestro salón
  n int, nota_zona numeric(3,2), total_zona int, puesto int,   -- media de los cercanos y nuestro puesto por nota (1 = el mejor)
  leida_at timestamptz not null default now(),
  primary key (local_id, mes)
);
create index if not exists google_competencia_mes_co_idx on public.google_competencia_mes(company_id, mes);
alter table public.google_competencia_mes enable row level security;
drop policy if exists gcmm_ver on public.google_competencia_mes;
create policy gcmm_ver on public.google_competencia_mes for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));
grant select on public.google_competencia, public.google_competencia_mes to authenticated;

create or replace function public.google_gestion_guardar(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); t text := p->>'tipo'; v_id bigint;
begin
  if t in ('reglas', 'gestor') and not coalesce(is_admin(), false) then raise exception 'Solo un administrador'; end if;
  if t in ('tono', 'festivo', 'post', 'plantilla') and not google_es_gestor() then raise exception 'Solo marketing o un administrador'; end if;
  if t = 'reglas' then
    insert into google_reglas (company_id, auto_sin_texto, ia_con_texto, auto_con_texto, horas_auto, negativas_a, am_publica, horas_recordar, horas_escalar, updated_by)
    values (co, coalesce((p->>'auto_sin_texto')::boolean, false), coalesce((p->>'ia_con_texto')::boolean, true), coalesce((p->>'auto_con_texto')::boolean, false),
            least(72, greatest(0, coalesce((p->>'horas_auto')::int, 2))), coalesce(p->>'negativas_a', 'marketing'),
            coalesce((p->>'am_publica')::boolean, false), greatest(1, coalesce((p->>'horas_recordar')::int, 24)), greatest(1, coalesce((p->>'horas_escalar')::int, 48)), me_email())
    on conflict (company_id) do update set auto_sin_texto = excluded.auto_sin_texto, ia_con_texto = excluded.ia_con_texto, auto_con_texto = excluded.auto_con_texto,
      horas_auto = excluded.horas_auto, negativas_a = excluded.negativas_a,
      am_publica = excluded.am_publica, horas_recordar = excluded.horas_recordar, horas_escalar = excluded.horas_escalar, updated_at = now(), updated_by = excluded.updated_by;
  elsif t = 'tono' then
    insert into google_tonos (company_id, marca, tono, firma, gracias, updated_by)
    values (co, p->>'marca', left(p->>'tono', 2000), left(p->>'firma', 200), left(p->>'gracias', 500), me_email())
    on conflict (company_id, marca) do update set tono = excluded.tono, firma = excluded.firma, gracias = excluded.gracias, updated_at = now(), updated_by = excluded.updated_by;
  elsif t = 'gestor' then
    if coalesce((p->>'borrar')::boolean, false) then delete from google_gestores where company_id = co and email = lower(p->>'email');
    else insert into google_gestores (company_id, email, rol, created_by) values (co, lower(trim(p->>'email')), coalesce(p->>'rol', 'marketing'), me_email())
         on conflict (company_id, email) do update set rol = excluded.rol; end if;
  elsif t = 'festivo' then
    if nullif(p->>'fin', '') is not null and ((p->>'fin')::date < (p->>'dia')::date or (p->>'fin')::date > (p->>'dia')::date + 30) then
      raise exception 'El rango de fechas tiene que ser de 1 a 31 días'; end if;
    insert into google_festivos (company_id, dia, fin, quitar, nombre, cerrado, abre, cierra, salones, created_by)
    values (co, (p->>'dia')::date, nullif(p->>'fin', '')::date, coalesce((p->>'quitar')::boolean, false), left(p->>'nombre', 80), coalesce((p->>'cerrado')::boolean, true),
            nullif(p->>'abre', ''), nullif(p->>'cierra', ''), array(select jsonb_array_elements_text(coalesce(p->'salones', '[]'::jsonb))::bigint), me_email())
    returning id into v_id;
  elsif t = 'post' then
    if coalesce((p->>'borrar')::boolean, false) then
      update google_posts set estado = 'borrada' where company_id = co and id = (p->>'id')::bigint and estado in ('borrador', 'programada') returning id into v_id;
    else
      insert into google_posts (company_id, tipo, titulo, texto, boton, boton_url, foto_ref, inicio, fin, cupon, salones, publicar_at, estado, created_by)
      values (co, coalesce(p->>'tipo_post', 'STANDARD'), left(p->>'titulo', 58), left(p->>'texto', 1500), nullif(p->>'boton', ''), nullif(p->>'boton_url', ''),
              nullif(p->>'foto_ref', ''), nullif(p->>'inicio', '')::date, nullif(p->>'fin', '')::date, nullif(p->>'cupon', ''),
              array(select jsonb_array_elements_text(coalesce(p->'salones', '[]'::jsonb))::bigint),
              coalesce(nullif(p->>'publicar_at', '')::timestamptz, now()), 'programada', me_email())
      returning id into v_id;
    end if;
  elsif t = 'plantilla' then
    if coalesce((p->>'borrar')::boolean, false) then
      delete from google_plantillas where company_id = co and id = (p->>'id')::bigint returning id into v_id;
    elsif nullif(p->>'id', '') is not null then
      update google_plantillas set marca = nullif(p->>'marca', ''), nombre = left(p->>'nombre', 80), tipo = coalesce(p->>'tipo_post', 'STANDARD'), titulo = left(p->>'titulo', 58),
        texto = left(p->>'texto', 1500), boton = nullif(p->>'boton', ''), boton_url = nullif(p->>'boton_url', ''), foto_ref = nullif(p->>'foto_ref', ''), updated_at = now()
       where company_id = co and id = (p->>'id')::bigint returning id into v_id;
    else
      insert into google_plantillas (company_id, marca, nombre, tipo, titulo, texto, boton, boton_url, foto_ref, created_by)
      values (co, nullif(p->>'marca', ''), left(p->>'nombre', 80), coalesce(p->>'tipo_post', 'STANDARD'), left(p->>'titulo', 58), left(p->>'texto', 1500),
              nullif(p->>'boton', ''), nullif(p->>'boton_url', ''), nullif(p->>'foto_ref', ''), me_email())
      returning id into v_id;
    end if;
  else raise exception 'Tipo no válido';
  end if;
  insert into audit_log (company_id, accion, detalle) values (co, 'google_gestion_' || t, p || jsonb_build_object('por', me_email(), 'id', v_id));
  return v_id;
end $$;
revoke all on function public.google_gestion_guardar(jsonb) from public, anon;
grant execute on function public.google_gestion_guardar(jsonb) to authenticated;

-- ---------- grupo de trabajo «Marketing» (Jaime 22/12): Synqalia Local (presencia de cada salón en Google,
-- reseñas, publicaciones, competencia) y, más adelante, webs de marca, redes y tareas de marketing ----------
insert into public.spaces (id, name, description, sort, company_id)
values ('marketing', 'Marketing', 'Synqalia Local: fichas de Google, reseñas, publicaciones y presencia de cada salón; webs de marca y campañas', 7, 'provalliance')
on conflict (id) do nothing;
