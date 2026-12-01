-- Works · Obras: salones propios, presupuesto anual por salón y aprobación de obras.
-- SQL estándar de PostgreSQL. Seguridad: company_id + RLS en cada tabla nueva;
-- la decisión de aprobar una obra solo la toma un administrador y queda en audit_log.

-- ---------- Salones (lista de la red; hoy se carga desde Maxneo) ----------
create table if not exists public.salones (
  id          bigserial primary key,
  company_id  text not null default public.app_empresa_actual(),
  nombre      text not null,
  marca       text not null,
  sociedad    text,
  ciudad      text,
  zona        text,
  propio      boolean not null default true,
  activo      boolean not null default true,
  situacion   text not null default 'abierto'
              check (situacion in ('abierto','cierra','franquicia','fusiona','apertura')),
  situacion_nota text,
  origen      text,          -- p. ej. 'maxneo:180'
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (company_id, nombre)
);
alter table public.salones enable row level security;
drop policy if exists salones_ver on public.salones;
create policy salones_ver on public.salones for select
  using (company_id = public.app_empresa_actual());
drop policy if exists salones_editar on public.salones;
create policy salones_editar on public.salones for all
  using (company_id = public.app_empresa_actual() and public.can_space('works'))
  with check (company_id = public.app_empresa_actual() and public.can_space('works'));

-- ---------- Presupuesto anual de obras (cabecera por año) ----------
create table if not exists public.obras_presupuestos (
  id          bigserial primary key,
  company_id  text not null default public.app_empresa_actual(),
  space_id    text not null default 'works',
  anio        integer not null,
  estado      text not null default 'borrador'
              check (estado in ('borrador','enviado','aprobado')),
  reserva_pct numeric not null default 0,
  total_aprobado numeric,
  enviado_por text, enviado_at timestamptz,
  aprobado_por text, aprobado_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (company_id, space_id, anio)
);
alter table public.obras_presupuestos enable row level security;
drop policy if exists obras_pres_ver on public.obras_presupuestos;
create policy obras_pres_ver on public.obras_presupuestos for select
  using (company_id = public.app_empresa_actual() and public.can_space(space_id));
drop policy if exists obras_pres_crear on public.obras_presupuestos;
create policy obras_pres_crear on public.obras_presupuestos for insert
  with check (company_id = public.app_empresa_actual() and public.can_space(space_id) and estado = 'borrador');
-- Cambiar de estado (enviar, aprobar, reabrir) solo por la función obras_presupuesto_estado.

-- ---------- Partidas: una fila por salón y tipo de partida ----------
create table if not exists public.obras_partidas (
  id             bigserial primary key,
  company_id     text not null default public.app_empresa_actual(),
  presupuesto_id bigint not null references public.obras_presupuestos(id) on delete cascade,
  salon_id       bigint not null references public.salones(id) on delete cascade,
  partida        text not null check (partida in ('reforma','clima','imagen','mantenimiento','cierre')),
  importe        numeric not null default 0,
  nota           text,
  origen_item_id bigint,     -- obra de años anteriores que se arrastra
  updated_by     text,
  updated_at     timestamptz not null default now(),
  unique (presupuesto_id, salon_id, partida)
);
alter table public.obras_partidas enable row level security;
create or replace function public.obras_pres_editable(p bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from obras_presupuestos o
                 where o.id = p and o.company_id = public.app_empresa_actual()
                   and public.can_space(o.space_id)
                   and (o.estado = 'borrador' or public.is_admin()))
$$;
drop policy if exists obras_part_ver on public.obras_partidas;
create policy obras_part_ver on public.obras_partidas for select
  using (company_id = public.app_empresa_actual()
         and exists (select 1 from obras_presupuestos o where o.id = presupuesto_id and public.can_space(o.space_id)));
drop policy if exists obras_part_editar on public.obras_partidas;
create policy obras_part_editar on public.obras_partidas for all
  using (company_id = public.app_empresa_actual() and public.obras_pres_editable(presupuesto_id))
  with check (company_id = public.app_empresa_actual() and public.obras_pres_editable(presupuesto_id));

-- ---------- Cambiar el estado del presupuesto ----------
-- enviar: cualquiera del grupo Works (borrador → enviado)
-- aprobar / reabrir: solo administrador; al aprobar se congela el total.
create or replace function public.obras_presupuesto_estado(p_id bigint, p_estado text)
returns public.obras_presupuestos
language plpgsql security definer set search_path = public as $$
declare r obras_presupuestos; tot numeric;
begin
  select * into r from obras_presupuestos where id = p_id and company_id = public.app_empresa_actual();
  if not found or not public.can_space(r.space_id) then raise exception 'sin acceso'; end if;
  if p_estado = 'enviado' then
    if r.estado <> 'borrador' then raise exception 'solo se envía un borrador'; end if;
    update obras_presupuestos set estado = 'enviado', enviado_por = public.me_email(), enviado_at = now()
      where id = p_id returning * into r;
  elsif p_estado in ('aprobado','borrador') then
    if not public.is_admin() then raise exception 'solo un administrador'; end if;
    select coalesce(sum(importe),0) into tot from obras_partidas where presupuesto_id = p_id;
    update obras_presupuestos set estado = p_estado,
      total_aprobado = case when p_estado = 'aprobado' then round(tot * (1 + reserva_pct/100.0), 2) else null end,
      aprobado_por   = case when p_estado = 'aprobado' then public.me_email() end,
      aprobado_at    = case when p_estado = 'aprobado' then now() end
      where id = p_id returning * into r;
  else raise exception 'estado no válido'; end if;
  insert into audit_log(company_id, accion, detalle)
    values (r.company_id, 'obras_presupuesto_' || p_estado,
            jsonb_build_object('presupuesto', p_id, 'anio', r.anio, 'por', public.me_email(), 'total', r.total_aprobado));
  return r;
end $$;

-- ---------- Aprobación de obras ----------
-- La obra guarda en data.aprobacion {estado, importe, pedida_por, pedida_at, decision, nota, decidida_por, decidida_at}.
-- Pedirla lo hace cualquiera del grupo; decidir, solo un administrador con esta función.
create or replace function public.obra_decidir(p_item bigint, p_decision text, p_nota text default null)
returns public.items
language plpgsql security definer set search_path = public as $$
declare it items; grp text; ap jsonb; imp numeric;
begin
  if not public.is_admin() then raise exception 'solo un administrador puede decidir'; end if;
  if p_decision not in ('aprobada','otra_oferta','pospuesta','rechazada') then raise exception 'decisión no válida'; end if;
  select * into it from items where id = p_item for update;
  if not found or not public.can_space(public.board_space(it.board_id)) then raise exception 'sin acceso'; end if;
  imp := coalesce(nullif(it.data->'aprobacion'->>'importe','')::numeric, nullif(it.data->>'presupuesto_total','')::numeric);
  grp := case p_decision when 'aprobada' then 'aprobada' when 'otra_oferta' then 'presupuestando'
                         when 'pospuesta' then 'parada' else 'descartada' end;
  ap := coalesce(it.data->'aprobacion','{}'::jsonb) || jsonb_build_object(
          'estado', p_decision, 'nota', p_nota, 'decidida_por', public.me_email(), 'decidida_at', now());
  update items set group_id = grp,
    data = data || jsonb_build_object('aprobacion', ap)
                || case when p_decision = 'aprobada' and imp is not null then jsonb_build_object('importe_aprobado', imp) else '{}'::jsonb end
                || case when p_decision = 'pospuesta' then jsonb_build_object('motivo_parada', coalesce(p_nota, 'Pospuesta en la aprobación')) else '{}'::jsonb end,
    updated_by = public.me_email()
  where id = p_item returning * into it;
  insert into audit_log(company_id, accion, detalle)
    values (public.app_empresa_actual(), 'obra_' || p_decision,
            jsonb_build_object('item', p_item, 'nombre', it.name, 'importe', imp, 'nota', p_nota, 'por', public.me_email()));
  return it;
end $$;

-- Nadie puede marcar a mano una obra como aprobada/rechazada ni fijar el importe aprobado
-- saltándose obra_decidir (las peticiones sin usuario, como las migraciones, sí pueden).
create or replace function public.obra_guarda_aprobacion() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.me_email(), '') = '' or public.is_admin() then return new; end if;
  if coalesce(new.data->'aprobacion'->>'estado','') is distinct from coalesce(old.data->'aprobacion'->>'estado','')
     and coalesce(new.data->'aprobacion'->>'estado','') not in ('', 'pedida') then
    raise exception 'La decisión sobre una obra solo la toma un administrador';
  end if;
  if (new.data->'importe_aprobado') is distinct from (old.data->'importe_aprobado') then
    raise exception 'El importe aprobado solo lo fija la aprobación';
  end if;
  if new.group_id = 'aprobada' and old.group_id in ('nueva','presupuestando','pdte_aprobacion')
     and coalesce(new.data->'aprobacion'->>'estado','') <> 'aprobada' then
    raise exception 'Para pasar a «Aprobada» hace falta la aprobación';
  end if;
  return new;
end $$;
drop trigger if exists obra_guarda_aprobacion on public.items;
create trigger obra_guarda_aprobacion before update on public.items
  for each row execute function public.obra_guarda_aprobacion();

grant execute on function public.obra_decidir(bigint, text, text) to authenticated;
grant execute on function public.obras_presupuesto_estado(bigint, text) to authenticated;

-- Las obras pedidas desde Expansión entran en la fase «Nueva» (antes «Por presupuestar»).
create or replace function public.pedir_obra(p_op bigint) returns bigint
language plpgsql security definer set search_path to 'public' as $function$
declare op items; cfg jsonb; ob bigint; nueva bigint; nombre text; tipo text;
begin
  select * into op from items where id = p_op and parent_id is null;
  if op.id is null then raise exception 'La operación no existe'; end if;
  if not can_space(board_space(op.board_id)) then raise exception 'Sin acceso a esta operación'; end if;
  select settings into cfg from boards where id = op.board_id;
  ob := nullif(cfg->>'obras', '')::bigint;
  if ob is null then raise exception 'Este tablero no tiene tablero de obras configurado'; end if;
  select id into nueva from items where board_id = ob and parent_id is null and data->>'operacion' = p_op::text limit 1;
  if nueva is not null then return nueva; end if;
  select name into nombre from items where id = nullif(op.data->>'proyecto', '')::bigint;
  nombre := coalesce(nombre, nullif(op.data->>'titulo', ''), op.name);
  tipo := case when op.data->>'tipo' in ('Apertura', 'Adquisición', 'Traspaso') then 'Apertura' else 'Reforma / Restyling' end;
  insert into items (board_id, group_id, parent_id, name, data, position, updated_by)
  values (ob, case when exists (select 1 from boards b, jsonb_array_elements(b.groups) g where b.id = ob and g->>'id' = 'nueva') then 'nueva' else 'por_presupuestar' end,
          null, nombre,
          jsonb_build_object('operacion', p_op, 'origen', 'Expansión', 'tipo', tipo, 'comentarios', 'Pedida desde ' || op.name),
          coalesce((select min(position) from items where board_id = ob and parent_id is null), 0) - 1, me_email())
  returning id into nueva;
  return nueva;
end $function$;

-- Reserva para imprevistos (%): la cambia quien puede editar el presupuesto (borrador) o un administrador.
create or replace function public.obras_presupuesto_reserva(p_id bigint, p_pct numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_pct < 0 or p_pct > 50 then raise exception 'reserva entre 0 y 50 %%'; end if;
  if not public.obras_pres_editable(p_id) then raise exception 'sin permiso para cambiar este presupuesto'; end if;
  update obras_presupuestos set reserva_pct = p_pct where id = p_id;
end $$;
grant execute on function public.obras_presupuesto_reserva(bigint, numeric) to authenticated;
