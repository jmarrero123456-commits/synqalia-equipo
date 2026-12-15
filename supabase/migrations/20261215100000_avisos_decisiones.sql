-- Avisos de decisiones: cuando alguien pide una aprobación y un administrador la decide,
-- a quien la pidió le llega un aviso (campana de arriba y tarjeta «Avisos» de Inicio).
-- También avisa a los administradores cuando les piden aprobar algo.
-- Cubre: aprobación de obras (Works), presupuesto anual de obras y solicitudes de saldo de IA.
-- SQL estándar de PostgreSQL (disparadores); la única dependencia es me_email()/app_empresa_actual(),
-- que ya funcionan igual en un servidor propio.

-- 1) La tabla avisos deja de ser solo de comentarios
alter table public.avisos alter column comment_id drop not null;
alter table public.avisos alter column item_id drop not null;
alter table public.avisos alter column board_id drop not null;
alter table public.avisos add column if not exists titulo text;
alter table public.avisos add column if not exists texto text;
alter table public.avisos add column if not exists enlace text;
alter table public.avisos drop constraint if exists avisos_tipo_check;
alter table public.avisos add constraint avisos_tipo_check
  check (tipo in ('mencion', 'tablero', 'respuesta', 'decision', 'peticion'));
alter table public.avisos drop constraint if exists avisos_origen_check;
alter table public.avisos add constraint avisos_origen_check
  check (comment_id is not null or titulo is not null);

-- Crear un aviso de decisión/petición (solo desde los disparadores; nadie más inserta en avisos)
create or replace function public.aviso_crear(p_email text, p_tipo text, p_titulo text, p_texto text,
  p_enlace text, p_actor text, p_item bigint default null, p_board bigint default null, p_company text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_company text;
begin
  if coalesce(p_email, '') = '' or lower(p_email) = lower(coalesce(p_actor, '')) then return; end if;
  v_company := coalesce(p_company,
    (select company_id from members where lower(email) = lower(p_email) limit 1),
    public.app_empresa_actual(), 'sistema');
  insert into avisos(company_id, email, tipo, item_id, board_id, actor_email, titulo, texto, enlace)
  values (v_company, lower(p_email), p_tipo, p_item, p_board, lower(coalesce(p_actor, 'synqalia')), p_titulo, p_texto, p_enlace);
end $$;
revoke all on function public.aviso_crear(text, text, text, text, text, text, bigint, bigint, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.aviso_crear(text, text, text, text, text, text, bigint, bigint, text) from anon, authenticated;
  end if;
end $$;

create or replace function public.aviso_eur(n numeric) returns text language sql immutable as $$
  select case when n is null then null else replace(to_char(round(n), 'FM999G999G999'), ',', '.') || ' €' end
$$;

-- 2) Obras: pedir aprobación → administradores; decisión → quien la pidió
create or replace function public.avisos_obra_aprobacion() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a_old text := coalesce(old.data->'aprobacion'->>'estado', '');
  ap jsonb := coalesce(new.data->'aprobacion', '{}'::jsonb);
  a_new text := coalesce(ap->>'estado', '');
  pide text := lower(nullif(ap->>'pedida_por', ''));
  decide text := lower(coalesce(nullif(ap->>'decidida_por', ''), public.me_email()));
  imp numeric := coalesce(nullif(ap->>'importe','')::numeric, nullif(new.data->>'presupuesto_total','')::numeric);
  enlace text := './?z=equipo&item=' || new.id || '#board-' || new.board_id;
  tit text; r record;
begin
  if a_new = a_old then return new; end if;
  if a_new = 'pedida' then
    for r in select lower(email) e from members
              where role = 'admin' and company_id is not distinct from (select company_id from members where lower(email) = pide limit 1) loop
      perform public.aviso_crear(r.e, 'peticion', 'Te piden aprobar una obra',
        new.name || coalesce(' · ' || public.aviso_eur(imp), ''), enlace, pide, new.id, new.board_id);
    end loop;
  elsif a_old = 'pedida' and a_new in ('aprobada', 'otra_oferta', 'pospuesta', 'rechazada') and pide is not null then
    tit := case a_new when 'aprobada' then 'Obra aprobada' when 'otra_oferta' then 'Piden otra oferta'
                      when 'pospuesta' then 'Obra pospuesta' else 'Obra rechazada' end;
    if public.email_ve_tablero(pide, new.board_id) then
      perform public.aviso_crear(pide, 'decision', tit,
        new.name || coalesce(' · ' || public.aviso_eur(case when a_new = 'aprobada' then coalesce(nullif(new.data->>'importe_aprobado','')::numeric, imp) else imp end), '')
          || coalesce(' · «' || nullif(ap->>'nota', '') || '»', ''),
        enlace, decide, new.id, new.board_id);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists avisos_obra_aprobacion on public.items;
create trigger avisos_obra_aprobacion after update on public.items
  for each row when ((old.data->'aprobacion'->>'estado') is distinct from (new.data->'aprobacion'->>'estado'))
  execute function public.avisos_obra_aprobacion();

-- 3) Presupuesto anual de obras: enviar → administradores; aprobar o devolver → quien lo envió
create or replace function public.avisos_obras_presupuesto() returns trigger
language plpgsql security definer set search_path = public as $$
declare enlace text := './?z=equipo#space-' || new.space_id; r record;
begin
  if new.estado = old.estado then return new; end if;
  if new.estado = 'enviado' then
    for r in select lower(email) e from members where role = 'admin' and company_id is not distinct from new.company_id loop
      perform public.aviso_crear(r.e, 'peticion', 'Te piden aprobar el presupuesto de obras ' || new.anio,
        'Enviado a dirección', enlace, new.enviado_por, null, null, new.company_id);
    end loop;
  elsif old.estado = 'enviado' and new.estado in ('aprobado', 'borrador') and old.enviado_por is not null then
    perform public.aviso_crear(old.enviado_por, 'decision',
      case when new.estado = 'aprobado' then 'Presupuesto de obras ' || new.anio || ' aprobado'
           else 'Presupuesto de obras ' || new.anio || ' devuelto para revisar' end,
      case when new.estado = 'aprobado' then coalesce('Total aprobado ' || public.aviso_eur(new.total_aprobado), 'Aprobado y congelado')
           else 'Puedes cambiarlo y volver a enviarlo' end,
      enlace, coalesce(new.aprobado_por, public.me_email()), null, null, new.company_id);
  end if;
  return new;
end $$;
drop trigger if exists avisos_obras_presupuesto on public.obras_presupuestos;
create trigger avisos_obras_presupuesto after update on public.obras_presupuestos
  for each row execute function public.avisos_obras_presupuesto();

-- 4) Solicitudes de saldo de IA: aprobada o rechazada → quien la pidió
create or replace function public.avisos_ia_solicitud() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'solicitud' and old.estado = 'pendiente' and new.estado in ('aprobada', 'rechazada')
     and new.solicitado_por is not null then
    perform public.aviso_crear(new.solicitado_por, 'decision',
      case when new.estado = 'aprobada' then 'Saldo de IA aprobado' else 'Solicitud de saldo de IA rechazada' end,
      public.aviso_eur(new.importe_eur) || coalesce(' · «' || nullif(new.nota, '') || '»', ''),
      'mi.html#ia', new.resuelto_por, null, null, new.company_id);
  end if;
  return new;
end $$;
drop trigger if exists avisos_ia_solicitud on public.ia_solicitudes;
create trigger avisos_ia_solicitud after update on public.ia_solicitudes
  for each row execute function public.avisos_ia_solicitud();
