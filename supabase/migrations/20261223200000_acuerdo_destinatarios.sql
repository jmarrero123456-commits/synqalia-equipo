-- Jaime 23/12/2026: al enviar a firmar se eligen, en cada acuerdo, a quién de jurídico y financiero llega el firmado
-- (varios, opcional; por defecto los de Ajustes). Vale cualquier correo, esté o no en los contactos (Elena Cao y Tania
-- no lo están). «Guardar para siguientes ocasiones» (solo administradores) los deja en Ajustes.

create or replace function public.acuerdo_destinatarios(p_id bigint, p jsonb, p_guardar boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare comp text := public.app_empresa_actual(); me text := public.me_email(); v_a acuerdos; x text; j text[]; f text[];
begin
  select * into v_a from acuerdos where id = p_id and company_id = comp for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  if v_a.estado not in ('aprobado', 'en_firma') then raise exception 'no_listo'; end if;
  for x in select lower(trim(v)) from jsonb_array_elements_text(coalesce(p->'juridico', '[]') || coalesce(p->'financiero', '[]')) v loop
    if x !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then raise exception 'correo_no_valido: %', x; end if;
  end loop;
  j := coalesce((select array_agg(distinct lower(trim(v))) from jsonb_array_elements_text(p->'juridico') v), '{}');
  f := coalesce((select array_agg(distinct lower(trim(v))) from jsonb_array_elements_text(p->'financiero') v), '{}');
  update acuerdos set datos = coalesce(datos, '{}'::jsonb) || jsonb_build_object('destinatarios', jsonb_build_object('juridico', to_jsonb(j), 'financiero', to_jsonb(f))),
    updated_at = now() where id = p_id;
  if p_guardar then
    if not public.is_admin() then raise exception 'no_autorizado'; end if;
    insert into acuerdo_ajustes(company_id, juridico, financiero, updated_by, updated_at) values (comp, j, f, me, now())
    on conflict (company_id) do update set juridico = excluded.juridico, financiero = excluded.financiero, updated_by = me, updated_at = now();
  end if;
  insert into audit_log(company_id, accion, detalle) values (comp, 'acuerdo.destinatarios', jsonb_build_object('acuerdo_id', p_id, 'juridico', j, 'financiero', f, 'guardado', p_guardar, 'por', me));
end $$;
revoke all on function public.acuerdo_destinatarios(bigint, jsonb, boolean) from public, anon;
grant execute on function public.acuerdo_destinatarios(bigint, jsonb, boolean) to authenticated;

-- Jurídico y financiero pasan a ser opcionales: ya no se exige tenerlos en Ajustes para enviar a firmar
create or replace function public.acuerdo_enviar_firma(p_id bigint, p_firmantes jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.me_email(); v_a acuerdos; f jsonb; i int := 0;
begin
  select * into v_a from acuerdos where id = p_id and company_id = public.app_empresa_actual() for update;
  if v_a.id is null then raise exception 'no_existe'; end if;
  if not public.acuerdo_puede_editar(v_a) then raise exception 'no_autorizado'; end if;
  if v_a.estado <> 'aprobado' or v_a.pdf_ref is null then raise exception 'no_listo'; end if;
  if v_a.tipo = 'renovacion' and v_a.datos->'legal_ok' is null then raise exception 'falta_legal'; end if;
  if jsonb_array_length(coalesce(p_firmantes, '[]'::jsonb)) < 2 then raise exception 'faltan_firmantes'; end if;
  delete from acuerdo_firmantes where acuerdo_id = p_id; -- vista: los anteriores quedan como retirados
  for f in select * from jsonb_array_elements(p_firmantes) loop
    i := i + 1;
    if coalesce(f->>'email', '') !~ '^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$' or coalesce(trim(f->>'nombre'), '') = '' then raise exception 'firmante_no_valido'; end if;
    if v_a.nivel_firma = 'reforzada' and coalesce(f->>'movil', '') = '' then raise exception 'falta_movil'; end if;
    insert into acuerdo_firmantes(company_id, acuerdo_id, orden, parte, nombre, cargo, dni, email, movil)
    values (v_a.company_id, p_id, i, case when f->>'parte' = 'compania' then 'compania' else 'franquiciado' end,
            trim(f->>'nombre'), nullif(f->>'cargo', ''), nullif(f->>'dni', ''), lower(trim(f->>'email')), nullif(f->>'movil', ''));
  end loop;
  update acuerdos set estado = 'en_firma', updated_at = now() where id = p_id;
  perform public.acuerdo_evento(p_id, 'enviado_firma', me, null, null, null, jsonb_build_object('firmantes', i));
  perform public.trabajo_encolar(v_a.company_id, 'acuerdos.enviar', jsonb_build_object('acuerdo_id', p_id));
end $$;

notify pgrst, 'reload schema';
