-- Acuerdos (22/12/2026, Jaime): quién firma por la compañía según el tipo de acuerdo y quién puede ver y editar las plantillas.
-- · firmantes: {"plan_pago": {"nombre","email","cargo"}, "bonificacion": {...}, "gestion_google": {...}}. Firma por todas las sociedades del grupo.
-- · editores: correos que, sin ser administradores, pueden ver y editar las plantillas (p. ej. alguien de Legal).
-- Las plantillas ya no las lee cualquiera de la empresa: solo administradores y editores (los área managers no las ven).

alter table public.acuerdo_ajustes add column if not exists firmantes jsonb not null default '{}'::jsonb;
alter table public.acuerdo_ajustes add column if not exists editores text[] not null default '{}';

create or replace function public.acuerdo_editor() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from acuerdo_ajustes
    where company_id = public.app_empresa_actual() and public.me_email() = any(editores))
$$;

drop policy if exists acuerdo_plantillas_sel on public.acuerdo_plantillas;
create policy acuerdo_plantillas_sel on public.acuerdo_plantillas for select
  using (company_id = public.app_empresa_actual() and public.acuerdo_editor());

CREATE OR REPLACE FUNCTION public.acuerdo_plantilla_guardar(p_tipo text, p_titulo text, p_cuerpo text, p_nivel text, p_validada boolean)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare comp text := public.app_empresa_actual(); me text := public.me_email(); v int;
begin
  if not public.acuerdo_editor() then raise exception 'no_autorizado'; end if;
  select coalesce(max(version), 0) + 1 into v from acuerdo_plantillas where company_id = comp and tipo = p_tipo;
  update acuerdo_plantillas set activa = false where company_id = comp and tipo = p_tipo;
  insert into acuerdo_plantillas(company_id, tipo, version, titulo, cuerpo, nivel_firma, validada_por, validada_at, activa, created_by)
  values (comp, p_tipo, v, p_titulo, p_cuerpo, coalesce(p_nivel, 'basica'),
          case when p_validada then me end, case when p_validada then now() end, true, me);
  insert into audit_log(company_id, accion, detalle) values (comp, 'acuerdo.plantilla', jsonb_build_object('tipo', p_tipo, 'version', v, 'por', me, 'validada', p_validada));
  return v;
end $function$;

CREATE OR REPLACE FUNCTION public.acuerdo_guardar_ajustes(p jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare comp text := public.app_empresa_actual(); me text := public.me_email(); x text;
begin
  if not public.is_admin() then raise exception 'no_autorizado'; end if;
  for x in select lower(v) from jsonb_array_elements_text(coalesce(p->'juridico', '[]') || coalesce(p->'financiero', '[]') || coalesce(p->'editores', '[]')) v loop
    if not exists (select 1 from members where company_id = comp and lower(email) = x)
       and not exists (select 1 from directorio where company_id = comp and lower(email) = x) then
      raise exception 'contacto_no_valido: %', x;
    end if;
  end loop;
  insert into acuerdo_ajustes(company_id, juridico, financiero, remitente, compania, limites, firmantes, editores, updated_by, updated_at)
  values (comp,
          coalesce((select array_agg(distinct lower(v)) from jsonb_array_elements_text(p->'juridico') v), '{}'),
          coalesce((select array_agg(distinct lower(v)) from jsonb_array_elements_text(p->'financiero') v), '{}'),
          nullif(lower(p->>'remitente'), ''), coalesce(p->'compania', '{}'::jsonb), coalesce(p->'limites', '{"max_cuotas": 24, "max_bonif_pct": 50}'::jsonb),
          coalesce(p->'firmantes', '{}'::jsonb),
          coalesce((select array_agg(distinct lower(v)) from jsonb_array_elements_text(p->'editores') v), '{}'), me, now())
  on conflict (company_id) do update set juridico = excluded.juridico, financiero = excluded.financiero,
    remitente = coalesce(excluded.remitente, acuerdo_ajustes.remitente),
    compania = coalesce(p->'compania', acuerdo_ajustes.compania),
    limites = coalesce(p->'limites', acuerdo_ajustes.limites),
    firmantes = coalesce(p->'firmantes', acuerdo_ajustes.firmantes),
    editores = case when p ? 'editores' then excluded.editores else acuerdo_ajustes.editores end,
    updated_by = me, updated_at = now();
  insert into audit_log(company_id, accion, detalle) values (comp, 'acuerdo.ajustes', p || jsonb_build_object('por', me));
end $function$;

-- Los editores de plantillas también leen los acuerdos (como jurídico y financiero)
create or replace function public.acuerdo_lector(p_company text) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select public.is_admin()
      or exists (select 1 from acuerdo_ajustes a where a.company_id = p_company
                 and public.me_email() = any (select lower(x) from unnest(a.juridico || a.financiero || a.editores) x))
$function$;
