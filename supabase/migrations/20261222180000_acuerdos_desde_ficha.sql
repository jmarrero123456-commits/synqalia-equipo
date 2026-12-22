-- Peticiones de bonificación y planes de pago desde la ficha del salón (22/12/2026).
-- 1) Quien pide puede marcar «sin documento a firmar» (datos.sin_firma): al aprobar no se genera PDF ni se firma.
-- 2) Al aprobar, se anota en el historial de la ficha del salón (local_comentarios).
-- 3) El área manager que lleva el salón ve sus acuerdos en la ficha aunque los propusiera otro.
-- PostgreSQL estándar.

create or replace function public.acuerdo_decidir(p_id bigint, p_decision text, p_nota text default null) returns text
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; v_pref text; v_num text; v_anio int := extract(year from now())::int; v_ult int;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if v_a.estado <> 'pendiente' then raise exception 'ya_decidido'; end if;
  if lower(coalesce(v_a.aprobador, '')) <> me and not public.is_admin() then raise exception 'no_autorizado'; end if;
  if p_decision not in ('aprobado','devuelto','rechazado') then raise exception 'decision_no_valida'; end if;
  if p_decision = 'aprobado' then
    v_pref := case v_a.tipo when 'plan_pago' then 'PP' else 'BR' end;
    insert into acuerdo_contadores(company_id, prefijo, anio, ultimo) values (v_a.company_id, v_pref, v_anio, 1)
      on conflict (company_id, prefijo, anio) do update set ultimo = acuerdo_contadores.ultimo + 1
      returning ultimo into v_ult;
    v_num := v_pref || '-' || v_anio || '-' || lpad(v_ult::text, 4, '0');
    update acuerdos set numero = v_num where id = p_id;
    -- Cuotas del plan de pago
    if v_a.tipo = 'plan_pago' then
      delete from acuerdo_cuotas where acuerdo_id = p_id;
      insert into acuerdo_cuotas(company_id, acuerdo_id, n, vence, importe)
      select v_a.company_id, p_id, row_number() over (order by (c->>'vence')::date), (c->>'vence')::date, (c->>'importe')::numeric
        from jsonb_array_elements(v_a.datos->'calendario') c;
    end if;
    -- Sin documento a firmar (lo marca quien lo pide): queda aprobado y vigente, sin PDF ni firma
    if not coalesce((v_a.datos->>'sin_firma')::boolean, false) then
      perform public.trabajo_encolar(v_a.company_id, 'acuerdos.generar', jsonb_build_object('acuerdo_id', p_id));
    end if;
    -- Queda anotado en el historial de la ficha del salón
    if v_a.local_id is not null then
      insert into local_comentarios(company_id, local_id, autor_email, texto)
      values (v_a.company_id, v_a.local_id, me,
        v_num || ' aprobado · ' || case v_a.tipo
          when 'plan_pago' then 'Plan de pago de ' || public.aviso_eur(v_a.importe) || ' en ' || coalesce(jsonb_array_length(v_a.datos->'calendario'), 0) || ' cuotas'
          else 'Bonificación de royalty ' || coalesce(nullif(v_a.datos->>'porcentaje', '') || ' %', public.aviso_eur(nullif(v_a.datos->>'importe_mes', '')::numeric) || ' al mes', '')
               || ' del ' || to_char(v_a.desde, 'DD/MM/YYYY') || ' al ' || to_char(v_a.hasta, 'DD/MM/YYYY') end
        || case when coalesce((v_a.datos->>'sin_firma')::boolean, false) then ' (sin documento a firmar)' else ' (pendiente de firma)' end
        || coalesce('. Motivo: ' || nullif(v_a.datos->>'motivo', ''), '') || coalesce('. Comentario: ' || nullif(p_nota, ''), ''));
    end if;
    if v_a.tipo = 'plan_pago' and coalesce((v_a.datos->>'sin_firma')::boolean, false) then
      perform public.acuerdo_deuda(p_id, 'En plan de pago', 'Aprobado ' || v_num || ' sin documento a firmar');
    end if;
  end if;
  update acuerdos set estado = p_decision, decidido_por = me, decidido_at = now(), nota_decision = nullif(p_nota, ''), updated_at = now()
   where id = p_id;
  perform public.acuerdo_evento(p_id, p_decision, me, null, null, null, jsonb_build_object('nota', nullif(p_nota, ''), 'numero', v_num));
  if p_decision = 'rechazado' then perform public.acuerdo_deuda(p_id, 'Franquicias', 'Plan de pago rechazado'); end if;
  perform public.aviso_crear(v_a.propuesto_por, 'decision',
    case p_decision when 'aprobado' then 'Acuerdo aprobado' when 'devuelto' then 'Te devuelven un acuerdo para cambiarlo' else 'Acuerdo rechazado' end,
    coalesce(v_num || ' · ', '') || coalesce(v_a.franquiciado->>'sociedad', '') || coalesce(' · «' || nullif(p_nota, '') || '»', ''),
    './acuerdos.html?id=' || p_id, me, null, null, v_a.company_id);
  return coalesce(v_num, p_decision);
end $$;


create or replace function public.acuerdo_ve(p_id bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from acuerdos a where a.id = p_id and a.company_id = public.app_empresa_actual()
                 and (lower(a.propuesto_por) = public.me_email() or lower(coalesce(a.aprobador, '')) = public.me_email()
                      or public.acuerdo_lector(a.company_id)
                      or exists (select 1 from locales l where l.id = a.local_id and l.company_id = a.company_id
                                 and lower(coalesce(l.responsable_email, '')) = public.me_email())))
$$;
