-- Synqalia · Reseñas de Google, fase 2 (20/12/2026): gestionar la ficha de Google desde Synqalia, como Overall (Uberall).
--
-- 1) Casos de reseñas de 1 a 3 estrellas: marketing (o quien gestione las reseñas) los recibe, puede pedir la respuesta al
--    área manager del salón, el AM propone respuesta + qué pasó, y vuelve a marketing «lista para publicar».
--    Recordatorio al asignado a las 24 h y aviso a los administradores a las 48 h (horas configurables).
-- 2) Bandeja: borrador de respuesta (IA con el tono de la marca), respuesta en bloque y reglas automáticas.
-- 3) Datos de la ficha (horario, teléfono, web, descripción), festivos en bloque y cambios que hace Google o terceros.
-- 4) Fotos, publicaciones en Google y estadísticas diarias (Business Profile Performance API).
--
-- Permisos: el admin y los «gestores de reseñas» (google_gestores, rol marketing) ven y gestionan toda la red; el área
-- manager ve sus salones (pyg_locales) y puede proponer respuestas; publica directamente solo si es gestor con rol
-- am_publica o si el admin lo activa para todos (google_reglas.am_publica).
-- Portable: PostgreSQL estándar; las llamadas a Google las hace la función google-gestion (segundo plano con google_gestion_tick).

-- ---------- quién gestiona ----------
create table if not exists public.google_gestores (
  company_id text not null,
  email text not null,
  rol text not null default 'marketing' check (rol in ('marketing', 'am_publica')),
  created_at timestamptz not null default now(),
  created_by text,
  primary key (company_id, email)
);
alter table public.google_gestores enable row level security;

create or replace function public.google_es_gestor() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin()), false) or exists (
    select 1 from google_gestores g where g.company_id = app_empresa_actual() and g.email = me_email() and g.rol = 'marketing')
$$;
revoke all on function public.google_es_gestor() from public, anon;
grant execute on function public.google_es_gestor() to authenticated;

drop policy if exists ggest_ver on public.google_gestores;
create policy ggest_ver on public.google_gestores for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.is_admin()) or email = (select public.me_email())));

-- marketing necesita la lista de salones de toda la red aunque no los lleve (la tabla locales solo le enseña los suyos)
create or replace function public.google_locales()
returns table (id bigint, nombre text, marca text, propio boolean, responsable text, responsable_email text, estado text, ciudad text)
language sql stable security definer set search_path = public as $$
  select l.id, l.nombre, l.marca, l.propio, l.responsable, l.responsable_email, l.estado, l.ciudad
    from locales l where l.company_id = app_empresa_actual() and google_es_gestor()
$$;
revoke all on function public.google_locales() from public, anon;
grant execute on function public.google_locales() to authenticated;

-- marketing ve toda la red (además del admin y de cada AM con sus salones)
drop policy if exists gfic_ver on public.google_fichas;
create policy gfic_ver on public.google_fichas for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));
drop policy if exists gnot_ver on public.google_nota_dia;
create policy gnot_ver on public.google_nota_dia for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));
drop policy if exists gres_ver on public.google_resenas;
create policy gres_ver on public.google_resenas for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));
drop policy if exists gmen_ver on public.google_menciones;
create policy gmen_ver on public.google_menciones for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));
drop policy if exists galm_ver on public.google_alarmas;
create policy galm_ver on public.google_alarmas for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));

-- ---------- reglas, tono por marca ----------
create table if not exists public.google_reglas (
  company_id text primary key,
  auto_sin_texto boolean not null default false,   -- 4-5★ sin texto: se responden solas con la frase de la marca
  ia_con_texto boolean not null default true,      -- 4-5★ con texto: borrador IA listo para aprobar
  negativas_a text not null default 'marketing' check (negativas_a in ('marketing', 'am')),  -- a quién van los casos nuevos
  am_publica boolean not null default false,       -- todos los AM publican sin pasar por marketing
  horas_recordar int not null default 24,
  horas_escalar int not null default 48,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.google_reglas enable row level security;
drop policy if exists grgl_ver on public.google_reglas;
create policy grgl_ver on public.google_reglas for select to authenticated using (company_id = (select public.app_empresa_actual()));

create table if not exists public.google_tonos (
  company_id text not null,
  marca text not null,
  tono text,                                       -- cómo hablamos (instrucciones para la IA)
  firma text,                                      -- p. ej. «Equipo Nuevo Look {salon}»
  gracias text,                                    -- respuesta a 4-5★ sin texto
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (company_id, marca)
);
alter table public.google_tonos enable row level security;
drop policy if exists gton_ver on public.google_tonos;
create policy gton_ver on public.google_tonos for select to authenticated using (company_id = (select public.app_empresa_actual()));

-- borrador de respuesta en la propia reseña (IA o escrito a mano), antes de publicar
alter table public.google_resenas add column if not exists borrador text;
alter table public.google_resenas add column if not exists borrador_por text;      -- 'ia' o email
alter table public.google_resenas add column if not exists borrador_at timestamptz;
alter table public.google_resenas add column if not exists publicada_por text;     -- quién publicó la respuesta desde Synqalia

-- ---------- casos (reseñas de 1 a 3 estrellas) ----------
create table if not exists public.google_casos (
  id bigserial primary key,
  company_id text not null,
  resena_id bigint not null unique references public.google_resenas(id) on delete cascade,
  local_id bigint references public.locales(id) on delete set null,
  estado text not null default 'nuevo' check (estado in ('nuevo', 'pedido', 'propuesta', 'publicado', 'cerrado')),
  asignado_email text,                             -- quien tiene el caso ahora (marketing o AM)
  asignado_at timestamptz,
  pedido_por text,                                 -- quien pidió la respuesta al AM
  propuesta text,                                  -- respuesta propuesta por el AM
  propuesta_por text,
  propuesta_at timestamptz,
  nota_interna text,                               -- qué pasó (nunca se publica)
  publicado_por text,
  publicado_at timestamptz,
  recordado_at timestamptz,
  escalado_at timestamptz,
  historial jsonb not null default '[]'::jsonb,    -- [{at, por, accion, texto}]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists google_casos_estado_idx on public.google_casos(company_id, estado, asignado_email);
alter table public.google_casos enable row level security;
drop policy if exists gcas_ver on public.google_casos;
create policy gcas_ver on public.google_casos for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())
    or asignado_email = (select public.me_email())));

-- responsable (AM) de un salón: el de la etapa abierta o el de la ficha del local
create or replace function public.google_am_de(p_local bigint) returns text
language sql stable security definer set search_path = public as $$
  select lower(coalesce(
    (select e.responsable_email from local_etapas e where e.local_id = p_local and e.hasta is null and coalesce(e.responsable_email, '') <> '' order by e.desde desc nulls last limit 1),
    (select l.responsable_email from locales l where l.id = p_local)))
$$;
revoke all on function public.google_am_de(bigint) from public, anon, authenticated;

-- primer gestor de marketing (o el primer admin) de la empresa: a quien van los casos nuevos
create or replace function public.google_marketing_de(p_company text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select g.email from google_gestores g where g.company_id = p_company and g.rol = 'marketing' order by g.created_at limit 1),
    (select lower(m.email) from members m where m.company_id = p_company and m.role = 'admin' order by m.email limit 1))
$$;
revoke all on function public.google_marketing_de(text) from public, anon, authenticated;

create or replace function public.google_caso_hist(p_h jsonb, p_accion text, p_texto text default null) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(p_h, '[]'::jsonb) || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('at', now(), 'por', coalesce(me_email(), 'synqalia'), 'accion', p_accion, 'texto', p_texto)))
$$;

-- abre un caso con cada reseña reciente de 1 a 3 estrellas sin respuesta
create or replace function public.google_caso_abrir() returns trigger
language plpgsql security definer set search_path = public as $$
declare a text; r google_reglas; v_nombre text;
begin
  -- si la reseña ya tiene respuesta (desde Synqalia, desde Google o desde Overall), su caso queda publicado
  if new.respuesta is not null and (tg_op = 'INSERT' or old.respuesta is distinct from new.respuesta) then
    update google_casos set estado = 'publicado', publicado_por = coalesce(new.publicada_por, 'Google'), publicado_at = coalesce(new.respuesta_at, now()),
      historial = coalesce(historial, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 'por', coalesce(new.publicada_por, 'Google'), 'accion', 'publicado')), updated_at = now()
     where resena_id = new.id and estado in ('nuevo', 'pedido', 'propuesta');
    return new;
  end if;
  if new.local_id is null or new.estrellas is null or new.estrellas > 3 or new.respuesta is not null or new.borrada_at is not null then return new; end if;
  if new.creada is not null and new.creada < now() - interval '30 days' then return new; end if;
  if exists (select 1 from google_casos where resena_id = new.id) then return new; end if;
  select * into r from google_reglas where company_id = new.company_id;
  a := case when coalesce(r.negativas_a, 'marketing') = 'am' then coalesce(google_am_de(new.local_id), google_marketing_de(new.company_id)) else google_marketing_de(new.company_id) end;
  insert into google_casos (company_id, resena_id, local_id, estado, asignado_email, asignado_at, historial)
  values (new.company_id, new.id, new.local_id, case when coalesce(r.negativas_a, 'marketing') = 'am' then 'pedido' else 'nuevo' end, a, now(),
          jsonb_build_array(jsonb_build_object('at', now(), 'por', 'synqalia', 'accion', 'abierto', 'texto', new.estrellas || '★')))
  on conflict (resena_id) do nothing;
  select nombre into v_nombre from locales where id = new.local_id;
  perform aviso_crear(a, 'peticion', 'Reseña de ' || new.estrellas || '★ en ' || coalesce(v_nombre, 'un salón'),
    left(coalesce(new.texto, '(sin texto)'), 160), './#resenas-propios', 'synqalia', null, null, new.company_id);
  return new;
end $$;
drop trigger if exists google_resenas_caso on public.google_resenas;
create trigger google_resenas_caso after insert or update of estrellas, respuesta on public.google_resenas
  for each row execute function public.google_caso_abrir();

-- acciones sobre un caso
create or replace function public.google_caso_accion(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c google_casos; acc text := p->>'accion'; yo text := me_email(); gestor boolean := google_es_gestor();
  suyo boolean; para text; v_nombre text; tx text := nullif(trim(p->>'texto'), ''); nota text := nullif(trim(p->>'nota'), '');
begin
  select * into c from google_casos where id = (p->>'id')::bigint and company_id = app_empresa_actual() for update;
  if c.id is null then raise exception 'Caso no encontrado'; end if;
  suyo := c.asignado_email = yo or c.local_id in (select pyg_locales());
  select nombre into v_nombre from locales where id = c.local_id;
  if acc = 'pedir' then                                  -- marketing pide la respuesta al AM (u otra persona)
    if not gestor then raise exception 'Solo marketing o un administrador puede pedir la respuesta'; end if;
    para := lower(coalesce(nullif(p->>'para', ''), google_am_de(c.local_id)));
    if para is null then raise exception 'Este salón no tiene área manager: elige a quién pedírsela'; end if;
    update google_casos set estado = 'pedido', asignado_email = para, asignado_at = now(), pedido_por = yo, recordado_at = null, escalado_at = null,
      historial = google_caso_hist(historial, 'pedido a ' || para, nota), updated_at = now() where id = c.id;
    perform aviso_crear(para, 'peticion', 'Te piden responder una reseña de ' || coalesce(v_nombre, 'tu salón'), coalesce(nota, 'Propón la respuesta y cuéntanos qué pasó.'), './#resenas-propios', yo, null, null, c.company_id);
  elsif acc = 'proponer' then                            -- el AM (o marketing) deja la respuesta propuesta y qué pasó
    if not (gestor or suyo) then raise exception 'No puedes responder este caso'; end if;
    if tx is null then raise exception 'Escribe la respuesta'; end if;
    para := coalesce(c.pedido_por, google_marketing_de(c.company_id));
    update google_casos set estado = 'propuesta', propuesta = left(tx, 4000), propuesta_por = yo, propuesta_at = now(),
      nota_interna = coalesce(nota, nota_interna), asignado_email = para, asignado_at = now(), recordado_at = null, escalado_at = null,
      historial = google_caso_hist(historial, 'respuesta propuesta', nota), updated_at = now() where id = c.id;
    if coalesce((p->>'hablado')::boolean, false) then
      update google_alarmas set estado = 'hablada', nota = coalesce(nota, google_alarmas.nota), cerrada_por = yo, cerrada_at = now()
       where resena_id = c.resena_id and estado = 'abierta';
    end if;
    perform aviso_crear(para, 'decision', 'Respuesta lista para publicar · ' || coalesce(v_nombre, ''), left(tx, 160), './#resenas-propios', yo, null, null, c.company_id);
  elsif acc = 'devolver' then                            -- marketing la devuelve al AM con un comentario
    if not gestor then raise exception 'Solo marketing o un administrador puede devolverla'; end if;
    para := coalesce(c.propuesta_por, google_am_de(c.local_id));
    update google_casos set estado = 'pedido', asignado_email = para, asignado_at = now(), recordado_at = null, escalado_at = null,
      historial = google_caso_hist(historial, 'devuelto', nota), updated_at = now() where id = c.id;
    perform aviso_crear(para, 'peticion', 'Te devuelven la respuesta de una reseña · ' || coalesce(v_nombre, ''), coalesce(nota, ''), './#resenas-propios', yo, null, null, c.company_id);
  elsif acc = 'cerrar' then                              -- sin responder (p. ej. reseña falsa denunciada)
    if not gestor then raise exception 'Solo marketing o un administrador puede cerrar el caso'; end if;
    update google_casos set estado = 'cerrado', historial = google_caso_hist(historial, 'cerrado', nota), updated_at = now() where id = c.id;
  elsif acc = 'reabrir' then
    if not gestor then raise exception 'Solo marketing o un administrador puede reabrir el caso'; end if;
    update google_casos set estado = 'nuevo', asignado_email = yo, asignado_at = now(), historial = google_caso_hist(historial, 'reabierto', nota), updated_at = now() where id = c.id;
  else raise exception 'Acción no válida';
  end if;
  insert into audit_log (company_id, accion, detalle) values (c.company_id, 'google_caso_' || acc, jsonb_build_object('caso', c.id, 'por', yo, 'para', para));
end $$;
revoke all on function public.google_caso_accion(jsonb) from public, anon;
grant execute on function public.google_caso_accion(jsonb) to authenticated;

-- la función google-gestion marca el caso como publicado cuando sale la respuesta en Google
create or replace function public.google_caso_publicado(p_resena bigint, p_por text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update google_casos set estado = 'publicado', publicado_por = p_por, publicado_at = now(),
    historial = coalesce(historial, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 'por', p_por, 'accion', 'publicado')), updated_at = now()
   where resena_id = p_resena and estado <> 'publicado';
end $$;
revoke all on function public.google_caso_publicado(bigint, text) from public, anon, authenticated;

-- recordatorios (cada hora): al asignado a las N horas; a los administradores a las M horas
create or replace function public.google_casos_tick() returns int
language plpgsql security definer set search_path = public as $$
declare c record; n int := 0; adm record;
begin
  for c in select k.*, coalesce(r.horas_recordar, 24) hr, coalesce(r.horas_escalar, 48) he, l.nombre salon
             from google_casos k left join google_reglas r on r.company_id = k.company_id left join locales l on l.id = k.local_id
            where k.estado in ('nuevo', 'pedido', 'propuesta') loop
    if c.recordado_at is null and c.asignado_at < now() - make_interval(hours => c.hr) then
      perform aviso_crear(c.asignado_email, 'peticion', 'Recordatorio: reseña sin responder · ' || coalesce(c.salon, ''), 'Lleva más de ' || c.hr || ' h pendiente.', './#resenas-propios', 'synqalia', null, null, c.company_id);
      update google_casos set recordado_at = now() where id = c.id; n := n + 1;
    end if;
    if c.escalado_at is null and c.asignado_at < now() - make_interval(hours => c.he) then
      for adm in select lower(email) e from members where company_id = c.company_id and role = 'admin' loop
        perform aviso_crear(adm.e, 'peticion', 'Reseña sin responder en ' || c.he || ' h · ' || coalesce(c.salon, ''), 'La tiene ' || coalesce(c.asignado_email, 'nadie') || '.', './#resenas-propios', 'synqalia', null, null, c.company_id);
      end loop;
      update google_casos set escalado_at = now() where id = c.id; n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.google_casos_tick() from public, anon, authenticated;

-- ---------- ajustes (solo admin) ----------
create or replace function public.google_gestion_guardar(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); t text := p->>'tipo'; v_id bigint;
begin
  if t in ('reglas', 'gestor') and not coalesce(is_admin(), false) then raise exception 'Solo un administrador'; end if;
  if t in ('tono', 'festivo', 'post') and not google_es_gestor() then raise exception 'Solo marketing o un administrador'; end if;
  if t = 'reglas' then
    insert into google_reglas (company_id, auto_sin_texto, ia_con_texto, negativas_a, am_publica, horas_recordar, horas_escalar, updated_by)
    values (co, coalesce((p->>'auto_sin_texto')::boolean, false), coalesce((p->>'ia_con_texto')::boolean, true), coalesce(p->>'negativas_a', 'marketing'),
            coalesce((p->>'am_publica')::boolean, false), greatest(1, coalesce((p->>'horas_recordar')::int, 24)), greatest(1, coalesce((p->>'horas_escalar')::int, 48)), me_email())
    on conflict (company_id) do update set auto_sin_texto = excluded.auto_sin_texto, ia_con_texto = excluded.ia_con_texto, negativas_a = excluded.negativas_a,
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
    insert into google_festivos (company_id, dia, nombre, cerrado, abre, cierra, salones, created_by)
    values (co, (p->>'dia')::date, left(p->>'nombre', 80), coalesce((p->>'cerrado')::boolean, true), nullif(p->>'abre', ''), nullif(p->>'cierra', ''),
            array(select jsonb_array_elements_text(coalesce(p->'salones', '[]'::jsonb))::bigint), me_email())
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
  else raise exception 'Tipo no válido';
  end if;
  insert into audit_log (company_id, accion, detalle) values (co, 'google_gestion_' || t, p || jsonb_build_object('por', me_email(), 'id', v_id));
  return v_id;
end $$;
revoke all on function public.google_gestion_guardar(jsonb) from public, anon;
grant execute on function public.google_gestion_guardar(jsonb) to authenticated;

-- ---------- datos de la ficha y cambios que no hacemos nosotros ----------
alter table public.google_fichas add column if not exists datos jsonb;              -- última foto de la ficha (Business Information)
alter table public.google_fichas add column if not exists datos_at timestamptz;
alter table public.google_fichas add column if not exists resena_uri text;          -- enlace «Escribir una reseña» (metadata.newReviewUri)
alter table public.google_fichas add column if not exists fotos_at timestamptz;
alter table public.google_fichas add column if not exists stats_at timestamptz;

create table if not exists public.google_cambios (
  id bigserial primary key,
  company_id text not null,
  ficha_id bigint not null references public.google_fichas(id) on delete cascade,
  local_id bigint references public.locales(id) on delete set null,
  campo text not null,                             -- regularHours, phoneNumbers, websiteUri, title, openInfo…
  antes jsonb,
  ahora jsonb,
  origen text not null default 'google' check (origen in ('google', 'pendiente')),  -- ya aplicado por Google / propuesto
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aceptado', 'revertido')),
  resuelto_por text,
  resuelto_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists google_cambios_abierto_idx on public.google_cambios(ficha_id, campo) where estado = 'pendiente';
alter table public.google_cambios enable row level security;
drop policy if exists gcam_ver on public.google_cambios;
create policy gcam_ver on public.google_cambios for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));

-- festivos en bloque (horario especial para muchos salones)
create table if not exists public.google_festivos (
  id bigserial primary key,
  company_id text not null,
  dia date not null,
  nombre text,
  cerrado boolean not null default true,
  abre text,                                       -- 'HH:MM'
  cierra text,
  salones bigint[] not null default '{}',
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aplicado', 'con_errores')),
  resultado jsonb,                                 -- {local_id: 'ok' | error}
  created_by text,
  created_at timestamptz not null default now(),
  aplicado_at timestamptz
);
alter table public.google_festivos enable row level security;
drop policy if exists gfes_ver on public.google_festivos;
create policy gfes_ver on public.google_festivos for select to authenticated using (company_id = (select public.app_empresa_actual()) and (select public.google_es_gestor()));

-- ---------- fotos ----------
create table if not exists public.google_fotos (
  id bigserial primary key,
  company_id text not null,
  ficha_id bigint not null references public.google_fichas(id) on delete cascade,
  local_id bigint references public.locales(id) on delete set null,
  media_name text not null,                        -- accounts/x/locations/y/media/z
  origen text not null check (origen in ('propia', 'cliente')),
  categoria text,                                  -- COVER, LOGO, EXTERIOR, INTERIOR, TEAMS, ADDITIONAL…
  url text,                                        -- googleUrl (Google la sirve; no guardamos la imagen)
  miniatura text,
  creada timestamptz,
  vistas int,
  unique (company_id, media_name)
);
create index if not exists google_fotos_local_idx on public.google_fotos(company_id, local_id);
alter table public.google_fotos enable row level security;
drop policy if exists gfot_ver on public.google_fotos;
create policy gfot_ver on public.google_fotos for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));

-- ---------- publicaciones ----------
create table if not exists public.google_posts (
  id bigserial primary key,
  company_id text not null,
  tipo text not null default 'STANDARD' check (tipo in ('STANDARD', 'OFFER', 'EVENT')),
  titulo text,                                     -- obligatorio en oferta y evento
  texto text not null,
  boton text check (boton in ('BOOK', 'CALL', 'LEARN_MORE', 'ORDER', 'SHOP', 'SIGN_UP')),
  boton_url text,
  foto_ref text,                                   -- sq:google/… (lib/storage); a Google se le pasa un enlace firmado
  inicio date,
  fin date,
  cupon text,
  salones bigint[] not null default '{}',
  publicar_at timestamptz not null default now(),
  estado text not null default 'programada' check (estado in ('borrador', 'programada', 'publicada', 'con_errores', 'borrada')),
  resultado jsonb,                                 -- {local_id: {name, error}}
  created_by text,
  created_at timestamptz not null default now(),
  publicada_at timestamptz
);
alter table public.google_posts enable row level security;
drop policy if exists gpos_ver on public.google_posts;
create policy gpos_ver on public.google_posts for select to authenticated using (company_id = (select public.app_empresa_actual()) and (select public.google_es_gestor()));

-- ---------- estadísticas diarias ----------
create table if not exists public.google_stats_dia (
  company_id text not null,
  ficha_id bigint not null references public.google_fichas(id) on delete cascade,
  local_id bigint references public.locales(id) on delete set null,
  dia date not null,
  vistas_maps int, vistas_busqueda int, llamadas int, rutas int, web int, reservas int, mensajes int,
  primary key (ficha_id, dia)
);
create index if not exists google_stats_local_idx on public.google_stats_dia(company_id, local_id, dia);
alter table public.google_stats_dia enable row level security;
drop policy if exists gsta_ver on public.google_stats_dia;
create policy gsta_ver on public.google_stats_dia for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));

create table if not exists public.google_busquedas_mes (
  company_id text not null,
  ficha_id bigint not null references public.google_fichas(id) on delete cascade,
  local_id bigint references public.locales(id) on delete set null,
  mes date not null,
  busqueda text not null,
  veces int,                                       -- null si Google solo da «menos de N»
  menos_de int,
  primary key (ficha_id, mes, busqueda)
);
alter table public.google_busquedas_mes enable row level security;
drop policy if exists gbus_ver on public.google_busquedas_mes;
create policy gbus_ver on public.google_busquedas_mes for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or local_id in (select public.pyg_locales())));

grant select on public.google_gestores, public.google_reglas, public.google_tonos, public.google_casos, public.google_cambios, public.google_festivos,
  public.google_fotos, public.google_posts, public.google_stats_dia, public.google_busquedas_mes to authenticated;

-- ---------- archivos (fotos para Google): bucket privado «google», ruta <empresa>/… ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('google', 'google', false, 10485760)
on conflict (id) do nothing;
drop policy if exists google_files_read on storage.objects;
create policy google_files_read on storage.objects for select to authenticated
  using (bucket_id = 'google' and (storage.foldername(name))[1] = (select public.app_empresa_actual()) and (select public.google_es_gestor()));
drop policy if exists google_files_upload on storage.objects;
create policy google_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'google' and (storage.foldername(name))[1] = (select public.app_empresa_actual()) and (select public.google_es_gestor()));

-- ---------- segundo plano: función google-gestion cada 20 minutos de 7 a 21 (UTC) + recordatorios de casos ----------
create or replace function public.google_gestion_tick_llamar() returns bigint
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  perform public.google_casos_tick();
  select valor into u from google_ajustes where clave = 'gestion_url';
  select valor into s from google_ajustes where clave = 'cron_secret';
  return net.http_post(
    url := coalesce(u, 'https://bijxbyoahhbvvegvwrlu.supabase.co/functions/v1/google-gestion'),
    body := jsonb_build_object('op', 'tick'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', s),
    timeout_milliseconds := 150000);
end $$;
revoke all on function public.google_gestion_tick_llamar() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'google-gestion';
    perform cron.schedule('google-gestion', '*/20 7-20 * * *', 'select public.google_gestion_tick_llamar()');
  end if;
end $$;
