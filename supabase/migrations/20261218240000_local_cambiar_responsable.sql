-- Ficha del local: cambiar quién lo lleva (área manager) desde la ficha (18/12/2026).
-- Cambia el responsable de la etapa abierta (el disparador local_etapa_foto actualiza el local) y deja
-- constancia en el historial del local. Solo administrador o quien pueda editar «etapas». Auditoría por red_auditar.
create or replace function public.local_cambiar_responsable(p_local bigint, p_email text, p_nombre text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_old text; v_new_nombre text; v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
  if not (is_admin() or local_puede(p_local, 'etapas')) then raise exception 'No puedes cambiar quién lleva este local'; end if;
  select responsable into v_old from locales where id = p_local and company_id = app_empresa_actual();
  if not found then raise exception 'Local no encontrado'; end if;
  v_new_nombre := coalesce(nullif(trim(p_nombre), ''), (select name from members where lower(email) = v_email limit 1), v_email);
  if exists (select 1 from local_etapas where local_id = p_local and hasta is null) then
    update local_etapas set responsable = v_new_nombre, responsable_email = v_email, updated_by = me_email()
     where local_id = p_local and hasta is null;
  else
    update locales set responsable = v_new_nombre, responsable_email = v_email, updated_by = me_email() where id = p_local;
  end if;
  insert into local_eventos(company_id, local_id, tipo, texto, datos, autor_email, autor)
  values (app_empresa_actual(), p_local, 'cambio',
          'Lo lleva: ' || coalesce(v_old, '—') || ' → ' || coalesce(v_new_nombre, '—'),
          jsonb_build_object('campo', 'responsable', 'antes', v_old, 'despues', v_new_nombre, 'email', v_email),
          me_email(), (select name from members where lower(email) = me_email() limit 1));
end $$;
grant execute on function public.local_cambiar_responsable(bigint, text, text) to authenticated;
