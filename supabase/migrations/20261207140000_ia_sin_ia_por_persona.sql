-- Synqalia · IA activada por persona (07/12/2026)
-- Decisión de Jaime: la IA de Synqalia va ligada a una suscripción; el administrador decide quién la tiene.
--   · ia_personas.nivel admite 'ninguno' (sin IA). ia_saldo.nivel_defecto es el nivel de quien no tiene fila propia
--     ('ninguno' = nadie usa IA hasta que el administrador se la active).
--   · ia_reservar rechaza a quien no tiene IA (código 'sin_ia'): no se llama al modelo ni se gasta nada.
--   · La bolsa por usuario (6 € al mes) cuenta solo a las personas activadas CON IA. Al activar la IA a alguien a mitad
--     de mes se suma su parte (movimiento «Alta de IA: email», una vez por mes).
--   · Al aplicar: el administrador de cada empresa queda con IA básica (si no tenía fila) y el mes en curso se recalcula
--     restando lo ya gastado.
-- Requiere 20261128020000_ia_bolsa_por_usuario.sql. PostgreSQL estándar; los cambios quedan en audit_log (triggers ya existentes).

alter table public.ia_personas drop constraint if exists ia_personas_nivel_check;
alter table public.ia_personas add constraint ia_personas_nivel_check check (nivel in ('ninguno', 'basico', 'avanzado'));
alter table public.ia_saldo add column if not exists nivel_defecto text not null default 'ninguno';
alter table public.ia_saldo drop constraint if exists ia_saldo_nivel_defecto_check;
alter table public.ia_saldo add constraint ia_saldo_nivel_defecto_check check (nivel_defecto in ('ninguno', 'basico'));

-- Auditoría: el cambio de nivel por defecto (quién tiene IA) también queda en audit_log
create or replace function public.ia_auditar_pantalla() returns trigger language plpgsql set search_path = public as $$
declare v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
begin
  if tg_table_name = 'ia_saldo' then
    if v_old->'al_tope' is not distinct from v_new->'al_tope' and v_old->'aviso_80' is not distinct from v_new->'aviso_80'
       and v_old->'aviso_100' is not distinct from v_new->'aviso_100' and v_old->'nivel_defecto' is not distinct from v_new->'nivel_defecto' then return new; end if;
    v_old := jsonb_build_object('al_tope', v_old->'al_tope', 'aviso_80', v_old->'aviso_80', 'aviso_100', v_old->'aviso_100', 'nivel_defecto', v_old->'nivel_defecto');
    v_new := jsonb_build_object('al_tope', v_new->'al_tope', 'aviso_80', v_new->'aviso_80', 'aviso_100', v_new->'aviso_100', 'nivel_defecto', v_new->'nivel_defecto', 'updated_by', v_new->'updated_by');
  end if;
  insert into public.audit_log (company_id, accion, detalle)
  values (coalesce(v_new->>'company_id', v_old->>'company_id', 'synqalia'), 'ia.' || tg_table_name || '.' || lower(tg_op),
          jsonb_build_object('por', coalesce(v_new->>'updated_by', v_new->>'resuelto_por', v_new->>'solicitado_por', v_old->>'updated_by'), 'antes', v_old, 'despues', v_new));
  return coalesce(new, old);
end $$;

-- Nivel efectivo de una persona en su empresa
create or replace function public.ia_nivel_persona(p_company text, p_email text) returns text
language sql stable set search_path = public as $$
  select coalesce((select nivel from public.ia_personas where company_id = p_company and email = lower(p_email)),
                  (select nivel_defecto from public.ia_saldo where company_id = p_company), 'ninguno')
$$;

-- Usuarios que cuentan para la bolsa: activados y con IA
create or replace function public.ia_usuarios_activos(p_company text) returns integer
language sql stable set search_path = public as $$
  select count(*)::int from public.members m
   where m.company_id = p_company and coalesce(m.activated, false)
     and public.ia_nivel_persona(p_company, m.email) <> 'ninguno'
$$;

-- Suma la parte de una persona a la bolsa del mes (una vez por mes y persona)
create or replace function public.ia_sumar_parte(p_company text, p_email text) returns void
language plpgsql set search_path = public as $$
declare v_x numeric;
begin
  select coalesce(p.bolsa_por_usuario_eur, 0) into v_x from public.empresas e join public.ia_planes p on p.id = e.plan_id where e.id = p_company;
  if coalesce(v_x, 0) <= 0 then return; end if;
  perform public.ia_renovar_mes(p_company);
  if exists (select 1 from public.ia_movimientos where company_id = p_company and tipo = 'bolsa_mensual'
             and created_at >= public.ia_inicio_mes()
             and motivo in ('Alta de usuario: ' || lower(p_email), 'Alta de IA: ' || lower(p_email))) then return; end if;
  update public.ia_saldo set bolsa_restante_eur = bolsa_restante_eur + v_x, actualizado = now() where company_id = p_company;
  insert into public.ia_movimientos (company_id, tipo, importe_eur, motivo, hecho_por)
  values (p_company, 'bolsa_mensual', v_x, 'Alta de IA: ' || lower(p_email), 'sistema');
end $$;

-- Alta o activación de un miembro: suma su parte solo si tiene IA
create or replace function public.ia_alta_usuario() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(new.activated, false) then return new; end if;
  if tg_op = 'UPDATE' and coalesce(old.activated, false) and old.company_id is not distinct from new.company_id then return new; end if;
  if public.ia_nivel_persona(new.company_id, new.email) = 'ninguno' then return new; end if;
  perform public.ia_sumar_parte(new.company_id, new.email);
  return new;
end $$;

-- El administrador activa la IA a una persona: suma su parte si está activada
create or replace function public.ia_persona_activada() returns trigger language plpgsql security definer set search_path = public as $$
declare v_antes text;
begin
  if new.nivel = 'ninguno' then return new; end if;
  v_antes := case when tg_op = 'UPDATE' then old.nivel
                  else coalesce((select nivel_defecto from public.ia_saldo where company_id = new.company_id), 'ninguno') end;
  if v_antes <> 'ninguno' then return new; end if;
  if not exists (select 1 from public.members where company_id = new.company_id and lower(email) = new.email and coalesce(activated, false)) then return new; end if;
  perform public.ia_sumar_parte(new.company_id, new.email);
  return new;
end $$;
drop trigger if exists ia_personas_activada on public.ia_personas;
create trigger ia_personas_activada after insert or update of nivel on public.ia_personas
  for each row execute function public.ia_persona_activada();

-- ia_reservar: sin IA → no se reserva ni se llama al modelo
do $$
declare d text; ancla text := '  v_lim_usr := coalesce(pe.limite_eur, s.limite_usuario_eur);';
begin
  d := pg_get_functiondef('public.ia_reservar(text,text,text,text,uuid,text,text,text,integer,integer)'::regprocedure);
  if position('sin_ia' in d) = 0 then
    if position(ancla in d) = 0 then raise exception 'ia_reservar: no se encuentra el punto de inserción'; end if;
    d := replace(d, ancla,
      '  if coalesce(pe.nivel, s.nivel_defecto, ''ninguno'') = ''ninguno'' then' || chr(10) ||
      '    return jsonb_build_object(''ok'', false, ''codigo'', ''sin_ia'');' || chr(10) ||
      '  end if;' || chr(10) || ancla);
    execute d;
  end if;
end $$;

-- Al aplicar: los administradores sin fila quedan con IA básica (sin sumar parte: el recálculo de abajo ya los cuenta)
alter table public.ia_personas disable trigger ia_personas_activada;
insert into public.ia_personas (company_id, email, nivel, updated_by)
select m.company_id, lower(m.email), 'basico', 'sistema'
  from public.members m join public.ia_saldo s on s.company_id = m.company_id
 where m.role = 'admin' and m.company_id is not null
on conflict (company_id, email) do nothing;
alter table public.ia_personas enable trigger ia_personas_activada;

-- Mes en curso: bolsa = 6 € × personas con IA, menos lo ya gastado
do $$
declare r record; v_gastado numeric; v_nueva numeric;
begin
  for r in select s.company_id, s.bolsa_restante_eur from public.ia_saldo s loop
    select coalesce(sum(importe_eur), 0) into v_gastado from public.ia_consumo
     where company_id = r.company_id and created_at >= public.ia_inicio_mes() and estado <> 'en_curso';
    v_nueva := greatest(coalesce(public.ia_bolsa_plan(r.company_id), 0) - v_gastado, 0);
    if v_nueva <> r.bolsa_restante_eur then
      update public.ia_saldo set bolsa_restante_eur = v_nueva, actualizado = now() where company_id = r.company_id;
      insert into public.ia_movimientos (company_id, tipo, importe_eur, motivo, hecho_por)
      values (r.company_id, 'ajuste', v_nueva - r.bolsa_restante_eur,
              'IA por persona: ' || public.ia_usuarios_activos(r.company_id) || ' personas con IA', 'sistema');
    end if;
  end loop;
end $$;

revoke execute on function public.ia_nivel_persona(text, text), public.ia_sumar_parte(text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ia_nivel_persona(text, text), public.ia_sumar_parte(text, text) to service_role;
  end if;
end $$;
