-- Synqalia · Coste de la IA por ficha de Google (23/12/2026)
-- 1) ia_consumo anota para qué salón era cada consulta, de qué franquiciado, qué se hizo y si la pidió una persona o fue sola.
-- 2) Lo de las fichas de Google (bolsa «locations») va aparte del bono de la empresa: no gasta la bolsa ni los límites
--    por persona, y tiene su aviso y su tope por ficha y mes.
-- 3) Tarifa de Synqalia a la empresa, situación de cada ficha (Uberall o solo Synqalia), informe y cierre mensual.
-- Todo es privado del propietario de Synqalia: tablas con RLS sin políticas y funciones solo para el rol de servicio
-- (las llama la función «ia-saldo», que comprueba quién es). PostgreSQL estándar.

alter table public.ia_consumo
  add column if not exists bolsa text not null default 'empresa',
  add column if not exists local_id bigint,
  add column if not exists franquiciado text,
  add column if not exists accion text,
  add column if not exists origen text not null default 'persona';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ia_consumo_bolsa_check') then
    alter table public.ia_consumo add constraint ia_consumo_bolsa_check check (bolsa in ('empresa', 'locations'));
    alter table public.ia_consumo add constraint ia_consumo_origen_check check (origen in ('persona', 'automatico'));
  end if;
end $$;
create index if not exists ia_consumo_local_idx on public.ia_consumo (company_id, local_id, created_at desc) where bolsa = 'locations';

create table if not exists public.ia_locations_config (
  company_id text primary key references public.empresas(id),
  tarifa_eur numeric not null default 6 check (tarifa_eur >= 0),        -- lo que Synqalia cobra a la empresa por ficha y mes
  uberall_eur numeric not null default 10 check (uberall_eur >= 0),     -- lo que cobra el proveedor anterior por ficha y mes
  aviso_eur numeric not null default 0.5 check (aviso_eur >= 0),
  tope_eur numeric not null default 1.5 check (tope_eur >= 0),
  bolsa_ficha_eur numeric not null default 0.5 check (bolsa_ficha_eur >= 0),
  personas text[] not null default '{}',                                -- con IA solo para las fichas (sin IA general)
  avisar_a text,
  updated_at timestamptz not null default now(),
  updated_by text
);
create table if not exists public.ia_locations_fichas (
  company_id text not null references public.empresas(id),
  local_id bigint not null references public.locales(id),
  uberall boolean,          -- true: sigue en Uberall · false: solo Synqalia · null: sin confirmar
  tarifa_desde date,        -- mes desde el que se cobra la tarifa de Synqalia
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (company_id, local_id),
  check (tarifa_desde is null or uberall is false)
);
create table if not exists public.ia_locations_avisos (
  company_id text not null, local_id bigint not null, periodo date not null, tipo text not null check (tipo in ('aviso', 'tope')),
  created_at timestamptz not null default now(), primary key (company_id, local_id, periodo, tipo)
);
create table if not exists public.ia_locations_cierres (
  company_id text not null, mes date not null, datos jsonb not null, created_at timestamptz not null default now(), primary key (company_id, mes)
);
insert into public.ia_locations_config (company_id) select distinct company_id from public.google_conexion on conflict do nothing;

do $$ declare t text; begin
  foreach t in array array['ia_locations_config', 'ia_locations_fichas', 'ia_locations_avisos', 'ia_locations_cierres'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
drop trigger if exists ia_locations_config_audit on public.ia_locations_config;
create trigger ia_locations_config_audit after insert or update on public.ia_locations_config for each row execute function public.ia_auditar_pantalla();
drop trigger if exists ia_locations_fichas_audit on public.ia_locations_fichas;
create trigger ia_locations_fichas_audit after insert or update on public.ia_locations_fichas for each row execute function public.ia_auditar_pantalla();

-- Gasto de IA de una ficha en el mes en curso (sin la lectura inicial del histórico)
create or replace function public.ia_locations_gasto(p_company text, p_local bigint) returns numeric
language sql stable set search_path = public as $$
  select coalesce(sum(coste_real_eur), 0) from ia_consumo
   where company_id = p_company and bolsa = 'locations' and local_id = p_local and coalesce(accion, '') <> 'historico' and created_at >= ia_inicio_mes()
$$;

-- Consumo agregado: con p_bolsa se separa el bono de la empresa de las fichas de Google
drop function if exists public.ia_agregado(text, timestamptz, timestamptz);
create or replace function public.ia_agregado(p_company text, p_desde timestamptz, p_hasta timestamptz default null, p_bolsa text default null)
returns table(company_id text, usuario text, funcion text, usos bigint, importe_eur numeric, coste_eur numeric)
language sql stable set search_path = public as $$
  select c.company_id, c.usuario, c.funcion, count(*), coalesce(sum(c.importe_eur), 0), coalesce(sum(c.coste_real_eur), 0)
  from public.ia_consumo c
  where (p_company is null or c.company_id = p_company) and c.estado = 'ok' and (p_bolsa is null or c.bolsa = p_bolsa)
    and c.created_at >= p_desde and (p_hasta is null or c.created_at < p_hasta)
  group by 1, 2, 3
$$;

-- Reserva. p_contexto (opcional): { bolsa: 'locations', local_id, accion, origen: 'persona'|'automatico', protegida }
drop function if exists public.ia_reservar(text, text, text, text, uuid, text, text, text, integer, integer);
create or replace function public.ia_reservar(p_company text, p_usuario text, p_funcion text, p_nivel text, p_peticion uuid, p_proveedor text,
  p_modelo_basico text, p_modelo_avanzado text, p_tokens_entrada integer, p_tokens_salida integer, p_contexto jsonb default null)
returns jsonb language plpgsql set search_path = public as $$
declare
  s public.ia_saldo; p public.ia_planes; e public.empresas; pe public.ia_personas; lc public.ia_locations_config;
  v_mult numeric; v_est_b numeric; v_est_a numeric; v_reservado numeric; v_mes_total numeric; v_mes_consumo numeric; v_usr_consumo numeric;
  v_disponible numeric; v_nivel text := case when p_nivel = 'avanzado' then 'avanzado' else 'basico' end; v_motivo text; v_modelo text; v_id uuid;
  v_lim_usr numeric;
  v_loc boolean := coalesce(p_contexto->>'bolsa', '') = 'locations';
  v_auto boolean := coalesce(p_contexto->>'origen', '') = 'automatico';
  v_local bigint; v_franq text;
begin
  if not exists (select 1 from public.members where lower(email) = lower(p_usuario) and company_id = p_company) then
    return jsonb_build_object('ok', false, 'codigo', 'no_autorizado');
  end if;
  if p_funcion like 'asistente%' and not public.puede_modulo(p_usuario, 'asistente') then
    return jsonb_build_object('ok', false, 'codigo', 'no_autorizado', 'detalle', 'sin_permiso_asistente');
  end if;
  select * into e from public.empresas where id = p_company;
  if not found or not e.activa then return jsonb_build_object('ok', false, 'codigo', 'no_autorizado'); end if;
  select * into p from public.ia_planes where id = e.plan_id;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'sin_plan'); end if;
  v_mult := p.multiplicador;
  select * into pe from public.ia_personas where company_id = p_company and email = lower(p_usuario);

  perform public.ia_renovar_mes(p_company);
  select * into s from public.ia_saldo where company_id = p_company for update;
  if v_loc then
    select * into lc from public.ia_locations_config where company_id = p_company;
    select l.id, l.franquiciado into v_local, v_franq from public.locales l
     where l.company_id = p_company and l.id = (p_contexto->>'local_id')::bigint;
  end if;
  if coalesce(pe.nivel, s.nivel_defecto, 'ninguno') = 'ninguno'
     and not (v_loc and (v_auto or lower(p_usuario) = any(coalesce(lc.personas, '{}')))) then
    return jsonb_build_object('ok', false, 'codigo', 'sin_ia');
  end if;
  v_lim_usr := coalesce(pe.limite_eur, s.limite_usuario_eur);

  update public.ia_consumo set estado = 'caducada', terminado = now()
   where company_id = p_company and estado = 'en_curso' and created_at < now() - interval '15 minutes';

  v_est_b := public.ia_coste(p_proveedor, p_modelo_basico, p_tokens_entrada, p_tokens_salida);
  v_est_a := public.ia_coste(p_proveedor, p_modelo_avanzado, p_tokens_entrada, p_tokens_salida);
  if v_est_b is null or (v_nivel = 'avanzado' and v_est_a is null) then
    return jsonb_build_object('ok', false, 'codigo', 'configuracion', 'detalle', 'Falta la tarifa del modelo en ia_tarifas');
  end if;
  v_est_b := v_est_b * v_mult; v_est_a := coalesce(v_est_a, 0) * v_mult;

  -- El techo de seguridad del plan cuenta todo; la bolsa y los límites, solo lo de la empresa
  select coalesce(sum(importe_eur + case when estado = 'en_curso' then importe_estimado_eur else 0 end), 0) into v_mes_total from public.ia_consumo
   where company_id = p_company and created_at >= public.ia_inicio_mes();
  if p.tope_seguridad_eur is not null and v_mes_total + v_est_b > p.tope_seguridad_eur then
    return jsonb_build_object('ok', false, 'codigo', 'tope');
  end if;

  if v_loc then
    -- Fichas de Google: siempre IA básica. El tope para solo lo que se pide a mano; lo automático y las reseñas de 1 a 3★ siguen.
    if v_nivel = 'avanzado' then v_nivel := 'basico'; v_motivo := 'nivel'; end if;
    if not v_auto and not coalesce((p_contexto->>'protegida')::boolean, false) and v_local is not null and lc.company_id is not null
       and public.ia_locations_gasto(p_company, v_local) >= lc.tope_eur then
      return jsonb_build_object('ok', false, 'codigo', 'tope_ficha');
    end if;
  else
    select coalesce(sum(importe_estimado_eur), 0) into v_reservado from public.ia_consumo where company_id = p_company and estado = 'en_curso' and bolsa = 'empresa';
    select coalesce(sum(importe_eur), 0) into v_mes_consumo from public.ia_consumo where company_id = p_company and created_at >= public.ia_inicio_mes() and estado <> 'en_curso' and bolsa = 'empresa';
    select coalesce(sum(importe_eur + case when estado = 'en_curso' then importe_estimado_eur else 0 end), 0) into v_usr_consumo
      from public.ia_consumo where company_id = p_company and usuario = lower(p_usuario) and created_at >= public.ia_inicio_mes() and bolsa = 'empresa';

    if v_nivel = 'avanzado' then
      v_disponible := s.bolsa_restante_eur + s.extra_eur - v_reservado;
      if not p.avanzado then v_nivel := 'basico'; v_motivo := 'plan';
      elsif coalesce(pe.nivel, 'basico') <> 'avanzado' then v_nivel := 'basico'; v_motivo := 'nivel';
      elsif s.limite_mensual_eur is not null and v_mes_consumo + v_reservado + v_est_a > s.limite_mensual_eur then v_nivel := 'basico'; v_motivo := 'limite_empresa';
      elsif v_disponible < v_est_a then v_nivel := 'basico'; v_motivo := 'sin_saldo';
      elsif v_lim_usr is not null and v_usr_consumo + v_est_a > v_lim_usr then v_nivel := 'basico'; v_motivo := 'limite_usuario';
      end if;
    end if;

    if s.al_tope = 'pausar' then
      if s.bolsa_restante_eur + s.extra_eur - v_reservado <= 0
         or (s.limite_mensual_eur is not null and v_mes_consumo + v_reservado >= s.limite_mensual_eur) then
        return jsonb_build_object('ok', false, 'codigo', 'tope');
      end if;
      if v_lim_usr is not null and v_usr_consumo >= v_lim_usr then
        return jsonb_build_object('ok', false, 'codigo', 'limite_usuario');
      end if;
    end if;
  end if;
  v_modelo := case when v_nivel = 'avanzado' then p_modelo_avanzado else p_modelo_basico end;

  insert into public.ia_consumo (company_id, usuario, peticion_id, funcion, nivel_pedido, nivel, motivo_nivel, proveedor, modelo, importe_estimado_eur,
                                 bolsa, local_id, franquiciado, accion, origen)
  values (p_company, lower(p_usuario), p_peticion, left(coalesce(p_funcion, 'general'), 40),
          case when p_nivel = 'avanzado' then 'avanzado' else 'basico' end, v_nivel, v_motivo, p_proveedor, v_modelo,
          case when v_nivel = 'avanzado' then v_est_a else v_est_b end,
          case when v_loc then 'locations' else 'empresa' end, v_local, v_franq, left(p_contexto->>'accion', 40),
          case when v_auto then 'automatico' else 'persona' end)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'consumo_id', v_id, 'nivel', v_nivel, 'modelo', v_modelo,
                            'degradado', v_nivel <> case when p_nivel = 'avanzado' then 'avanzado' else 'basico' end, 'motivo', v_motivo);
end $$;

-- Liquidación: lo de las fichas de Google no toca la bolsa de la empresa; avisa al llegar al aviso o al tope de la ficha
create or replace function public.ia_liquidar(p_consumo uuid, p_company text, p_estado text, p_codigo text, p_modelo text, p_in integer, p_out integer,
  p_cache_r integer, p_cache_w integer, p_duracion integer, p_busquedas integer default 0)
returns jsonb language plpgsql set search_path = public as $$
declare
  c public.ia_consumo; s public.ia_saldo; lc public.ia_locations_config; v_mult numeric; v_coste numeric; v_importe numeric;
  v_bolsa numeric; v_extra numeric; v_resto numeric; v_mes_consumo numeric; v_pct numeric; v_pct_lim numeric;
  v_umbral integer; v_admins text[]; v_avisos jsonb := '[]'::jsonb; v_aviso_id bigint; v_busq numeric := 0;
  v_tipo text; v_gasto numeric; v_n integer;
begin
  select * into c from public.ia_consumo where id = p_consumo and company_id = p_company for update;
  if not found then return jsonb_build_object('ok', false, 'codigo', 'no_encontrado'); end if;
  if c.estado in ('ok', 'error') then return jsonb_build_object('ok', true, 'repetido', true); end if;

  select coalesce(pl.multiplicador, 1) into v_mult from public.empresas e left join public.ia_planes pl on pl.id = e.plan_id where e.id = p_company;
  perform public.ia_renovar_mes(p_company);
  select * into s from public.ia_saldo where company_id = p_company for update;

  v_coste := coalesce(public.ia_coste(c.proveedor, coalesce(p_modelo, c.modelo), p_in, p_out, p_cache_r, p_cache_w), 0);
  -- búsquedas en internet: precio por búsqueda de la tarifa del modelo (por defecto 10 $ por cada 1.000)
  if coalesce(p_busquedas, 0) > 0 then
    select coalesce(t.usd_por_busqueda_web, 0.01) * t.eur_por_usd into v_busq from public.ia_tarifas t
     where position(t.patron in lower(coalesce(p_modelo, c.modelo))) > 0 and (t.proveedor is null or t.proveedor = c.proveedor) and t.vigente_desde <= now()
     order by (t.proveedor is null), length(t.patron) desc, t.vigente_desde desc limit 1;
    v_coste := v_coste + round(p_busquedas * coalesce(v_busq, 0.0089), 6);
  end if;
  v_importe := round(v_coste * v_mult, 6);

  update public.ia_consumo set
    estado = case when p_estado = 'ok' then 'ok' else 'error' end, codigo_error = p_codigo, modelo = coalesce(p_modelo, modelo),
    tokens_entrada = coalesce(p_in, 0), tokens_salida = coalesce(p_out, 0), tokens_cache_lectura = coalesce(p_cache_r, 0), tokens_cache_escritura = coalesce(p_cache_w, 0), busquedas_web = coalesce(p_busquedas, 0),
    coste_real_eur = v_coste, importe_eur = v_importe, importe_estimado_eur = 0, duracion_ms = p_duracion, terminado = now()
  where id = p_consumo;

  if c.bolsa = 'locations' then
    if v_coste > 0 and c.local_id is not null and coalesce(c.accion, '') <> 'historico' then
      select * into lc from public.ia_locations_config where company_id = p_company;
      v_gasto := public.ia_locations_gasto(p_company, c.local_id);
      foreach v_tipo in array array['aviso', 'tope'] loop
        if lc.company_id is not null and v_gasto >= (case v_tipo when 'aviso' then lc.aviso_eur else lc.tope_eur end) then
          insert into public.ia_locations_avisos (company_id, local_id, periodo, tipo) values (p_company, c.local_id, public.ia_mes_actual(), v_tipo) on conflict do nothing;
          get diagnostics v_n = row_count;
          if v_n > 0 then
            insert into public.avisos (company_id, email, tipo, actor_email, titulo, texto, enlace)
            select p_company, lower(d.a), 'comunicado', 'sistema',
                   case v_tipo when 'aviso' then 'IA de una ficha de Google por encima de lo normal' else 'Una ficha de Google ha llegado al tope de IA' end,
                   coalesce((select nombre from public.locales where id = c.local_id), 'Ficha') || ' · ' || replace(to_char(v_gasto, 'FM999990.00'), '.', ',') || ' € este mes'
                     || case v_tipo when 'tope' then ' · parado lo que se pide a mano' else '' end,
                   './mi.html#ia'
              from (select coalesce(lc.avisar_a, (select conectado_por from public.google_conexion where company_id = p_company and conectado_por is not null order by connected_at limit 1)) as a) d
             where d.a is not null;
          end if;
        end if;
      end loop;
    end if;
    return jsonb_build_object('ok', true, 'coste_eur', v_coste, 'importe_eur', v_importe, 'avisos', v_avisos);
  end if;

  -- descontar: primero la bolsa del mes, luego el extra, y lo que sobre queda como exceso (solo nivel básico)
  v_bolsa := least(v_importe, greatest(s.bolsa_restante_eur, 0));
  v_resto := v_importe - v_bolsa;
  v_extra := least(v_resto, greatest(s.extra_eur, 0));
  v_resto := v_resto - v_extra;
  update public.ia_saldo set bolsa_restante_eur = bolsa_restante_eur - v_bolsa, extra_eur = extra_eur - v_extra,
         exceso_mes_eur = exceso_mes_eur + v_resto, actualizado = now()
   where company_id = p_company returning * into s;

  -- porcentaje gastado del mes: lo consumido frente a lo que había (consumido + lo que queda)
  select coalesce(sum(importe_eur), 0) into v_mes_consumo from public.ia_consumo where company_id = p_company and created_at >= public.ia_inicio_mes() and estado <> 'en_curso' and bolsa = 'empresa';
  v_pct := case when s.bolsa_restante_eur + s.extra_eur <= 0 then case when v_mes_consumo > 0 then 100 else 0 end
                else 100 * v_mes_consumo / (v_mes_consumo + s.bolsa_restante_eur + s.extra_eur) end;
  if s.limite_mensual_eur is not null and s.limite_mensual_eur > 0 then
    v_pct_lim := 100 * v_mes_consumo / s.limite_mensual_eur;
    v_pct := greatest(v_pct, v_pct_lim);
  end if;

  if v_importe > 0 then
    foreach v_umbral in array array[80, 100] loop
      if v_pct >= v_umbral then
        select coalesce(array_agg(lower(email)), '{}') into v_admins from public.members where company_id = p_company and role = 'admin';
        insert into public.ia_avisos (company_id, periodo, umbral, porcentaje, destinatarios)
        values (p_company, s.periodo, v_umbral, round(least(v_pct, 999), 2), v_admins)
        on conflict (company_id, periodo, umbral) do nothing
        returning id into v_aviso_id;
        if v_aviso_id is not null then
          v_avisos := v_avisos || jsonb_build_object('umbral', v_umbral, 'porcentaje', round(least(v_pct, 999), 1));
          v_aviso_id := null;
        end if;
      end if;
    end loop;
  end if;

  return jsonb_build_object('ok', true, 'coste_eur', v_coste, 'importe_eur', v_importe, 'porcentaje', round(least(v_pct, 999), 1), 'avisos', v_avisos);
end $$;

-- Cálculo del mes: una línea por ficha (cuota del acuerdo firmado, tarifa, Uberall e IA) y otra por persona
create or replace function public.ia_locations_calcular(p_company text, p_mes date) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v_mes date := date_trunc('month', p_mes)::date; v_fin date := (date_trunc('month', p_mes) + interval '1 month')::date;
  t0 timestamptz := v_mes::timestamp at time zone 'Europe/Madrid'; t1 timestamptz := v_fin::timestamp at time zone 'Europe/Madrid';
  lc public.ia_locations_config; v_fichas jsonb; v_personas jsonb; v_sin numeric; v_antes numeric;
begin
  select * into lc from ia_locations_config where company_id = p_company;
  with uso as (
    select c.local_id, count(*) n, sum(c.coste_real_eur) ia, max(c.franquiciado) franq,
           coalesce(sum(c.coste_real_eur) filter (where c.accion = 'historico'), 0) historico,
           coalesce(sum(c.coste_real_eur) filter (where c.origen = 'persona'), 0) a_mano
      from ia_consumo c where c.company_id = p_company and c.bolsa = 'locations' and c.estado = 'ok' and c.local_id is not null and c.created_at >= t0 and c.created_at < t1
     group by 1
  ), firmados as (
    select l.id as local_id, a.numero, case when a.datos->>'cuota_mes' ~ '^\d+([.,]\d+)?$' then replace(a.datos->>'cuota_mes', ',', '.')::numeric else 0 end as cuota,
           row_number() over (partition by l.id order by a.firmado_at desc nulls last, a.id desc) as r
      from acuerdos a join locales l on l.company_id = a.company_id and (l.id = a.local_id or l.id = any(a.locales))
     where a.company_id = p_company and a.tipo = 'gestion_google' and a.estado = 'firmado' and a.prueba_de is null
       and (a.desde is null or a.desde < v_fin) and (a.hasta is null or a.hasta >= v_mes) and (a.firmado_at is null or a.firmado_at < t1)
  ), base as (
    select l.id, l.nombre, l.dni, coalesce(u.franq, nullif(l.franquiciado, '')) franquiciado, l.propio, l.responsable, l.estado,
           coalesce(f.cuota, 0) cuota, f.numero acuerdo, i.uberall, i.tarifa_desde,
           case when i.uberall is false and i.tarifa_desde < v_fin then coalesce(lc.tarifa_eur, 0) else 0 end tarifa,
           case when i.uberall then coalesce(lc.uberall_eur, 0) else 0 end uberall_eur,
           coalesce(u.n, 0) consultas, coalesce(u.ia, 0) ia, coalesce(u.historico, 0) historico, coalesce(u.a_mano, 0) a_mano
      from locales l
      left join uso u on u.local_id = l.id
      left join firmados f on f.local_id = l.id and f.r = 1
      left join ia_locations_fichas i on i.company_id = l.company_id and i.local_id = l.id
     where l.company_id = p_company and (u.local_id is not null or f.local_id is not null
        or (l.estado = 'explotacion' and (i.local_id is not null
            or exists (select 1 from google_fichas g where g.company_id = p_company and g.local_id = l.id and g.origen = 'gbp' and g.conexion_id is not null))))
  )
  select coalesce(jsonb_agg(to_jsonb(b) order by b.nombre), '[]') into v_fichas from base b;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.ia desc), '[]') into v_personas from (
    select case when c.origen = 'automatico' then null else c.usuario end usuario, count(*) consultas,
           count(*) filter (where c.accion in ('leer', 'historico')) lecturas, count(*) filter (where c.accion = 'borrador') borradores,
           sum(c.coste_real_eur) ia
      from ia_consumo c where c.company_id = p_company and c.bolsa = 'locations' and c.estado = 'ok' and c.created_at >= t0 and c.created_at < t1 group by 1) x;
  select coalesce(sum(coste_real_eur), 0) into v_sin from ia_consumo where company_id = p_company and bolsa = 'locations' and local_id is null and created_at >= t0 and created_at < t1;
  select coalesce(sum(coste_real_eur), 0) into v_antes from ia_consumo where company_id = p_company and bolsa = 'empresa' and funcion = 'resenas' and created_at >= t0 and created_at < t1;
  return jsonb_build_object('mes', to_char(v_mes, 'YYYY-MM'), 'config', to_jsonb(lc) - 'company_id' - 'avisar_a', 'fichas', v_fichas, 'personas', v_personas, 'sin_ficha', v_sin, 'antes', v_antes);
end $$;

-- Informe: el mes cerrado sale tal como se cerró; el mes en curso se calcula al momento
create or replace function public.ia_locations_informe(p_company text, p_mes date) returns jsonb
language sql stable set search_path = public as $$
  select coalesce((select datos || jsonb_build_object('cerrado', created_at) from ia_locations_cierres where company_id = p_company and mes = date_trunc('month', p_mes)::date),
                  ia_locations_calcular(p_company, p_mes))
$$;

-- Cierre del mes anterior de todas las empresas (trabajo en segundo plano; no pisa un cierre hecho)
create or replace function public.ia_locations_cerrar() returns integer
language plpgsql security definer set search_path = public as $$
declare v_mes date := (ia_mes_actual() - interval '1 month')::date; n integer;
begin
  insert into ia_locations_cierres (company_id, mes, datos)
  select c.company_id, v_mes, ia_locations_calcular(c.company_id, v_mes) from ia_locations_config c
   where exists (select 1 from ia_consumo x where x.company_id = c.company_id and x.bolsa = 'locations' and x.created_at < ia_inicio_mes())
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure s from pg_proc p join pg_namespace x on x.oid = p.pronamespace
            where x.nspname = 'public' and (p.proname like 'ia\_locations\_%' or p.proname in ('ia_reservar', 'ia_liquidar', 'ia_agregado')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    execute format('grant execute on function %s to service_role', f.s);
  end loop;
end $$;

-- Día 1 de cada mes. En un servidor propio, cualquier programador que ejecute la misma línea SQL.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'ia-locations-cierre';
    perform cron.schedule('ia-locations-cierre', '30 3 1 * *', 'select public.ia_locations_cerrar()');
  end if;
end $$;
