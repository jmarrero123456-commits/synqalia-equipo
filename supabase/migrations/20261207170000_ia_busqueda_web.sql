-- Synqalia · Asistente ampliado: búsqueda en internet (07/12/2026)
-- El Asistente puede buscar en internet (herramienta de búsqueda del proveedor de IA). Cada búsqueda tiene un precio
-- propio, aparte de los tokens: se apunta en ia_consumo.busquedas_web y se cobra en ia_liquidar con la tarifa del modelo
-- (ia_tarifas.usd_por_busqueda_web; si está vacía, 0,01 $ por búsqueda = 10 $ por cada 1.000, precio de Anthropic).
-- ia_liquidar gana el parámetro p_busquedas (por defecto 0), así que el motor antiguo sigue funcionando hasta desplegar el nuevo.
-- PostgreSQL estándar. Aplicar ANTES de desplegar las funciones que usan el motor nuevo.

alter table public.ia_consumo add column if not exists busquedas_web integer not null default 0;
alter table public.ia_tarifas add column if not exists usd_por_busqueda_web numeric(12,6);

drop function if exists public.ia_liquidar(uuid, text, text, text, text, integer, integer, integer, integer, integer);

create or replace function public.ia_liquidar(
  p_consumo uuid, p_company text, p_estado text, p_codigo text, p_modelo text,
  p_in integer, p_out integer, p_cache_r integer, p_cache_w integer, p_duracion integer,
  p_busquedas integer default 0
) returns jsonb language plpgsql set search_path = public as $$
declare
  c public.ia_consumo; s public.ia_saldo; v_mult numeric; v_coste numeric; v_importe numeric;
  v_bolsa numeric; v_extra numeric; v_resto numeric; v_mes_consumo numeric; v_pct numeric; v_pct_lim numeric;
  v_umbral integer; v_admins text[]; v_avisos jsonb := '[]'::jsonb; v_aviso_id bigint; v_busq numeric := 0;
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

  -- descontar: primero la bolsa del mes, luego el extra, y lo que sobre queda como exceso (solo nivel básico)
  v_bolsa := least(v_importe, greatest(s.bolsa_restante_eur, 0));
  v_resto := v_importe - v_bolsa;
  v_extra := least(v_resto, greatest(s.extra_eur, 0));
  v_resto := v_resto - v_extra;
  update public.ia_saldo set bolsa_restante_eur = bolsa_restante_eur - v_bolsa, extra_eur = extra_eur - v_extra,
         exceso_mes_eur = exceso_mes_eur + v_resto, actualizado = now()
   where company_id = p_company returning * into s;

  -- porcentaje gastado del mes: lo consumido frente a lo que había (consumido + lo que queda)
  select coalesce(sum(importe_eur), 0) into v_mes_consumo from public.ia_consumo where company_id = p_company and created_at >= public.ia_inicio_mes() and estado <> 'en_curso';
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

revoke execute on function public.ia_liquidar(uuid, text, text, text, text, integer, integer, integer, integer, integer, integer) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ia_liquidar(uuid, text, text, text, text, integer, integer, integer, integer, integer, integer) to service_role;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select (busquedas_web) on public.ia_consumo to authenticated;
  end if;
end $$;
