-- Permisos de los área managers en la ficha de Google de SUS salones (Jaime 22/12/2026, opción «Mixto»):
--   · horario, horario especial por fecha, datos y fotos: el AM los cambia directamente (solo sus salones, pyg_locales);
--   · publicaciones: el AM las propone y quedan «pendiente» hasta que marketing (o el admin) las aprueba;
--   · reseñas de 1 a 3★: sin cambios (Casos; marketing publica salvo am_publica).
-- Marketing (google_gestores) y el admin siguen con toda la red.

-- todos los salones pedidos son del usuario (o es gestor)
create or replace function public.google_puede_salones(p_salones bigint[]) returns boolean
language sql stable security definer set search_path = public as $$
  select google_es_gestor()
      or (coalesce(array_length(p_salones, 1), 0) > 0
          and not exists (select 1 from unnest(p_salones) s where s not in (select pyg_locales())))
$$;
revoke all on function public.google_puede_salones(bigint[]) from public, anon;
grant execute on function public.google_puede_salones(bigint[]) to authenticated;

-- publicaciones: estado «pendiente» (propuesta de un AM) y quién la aprueba
alter table public.google_posts drop constraint if exists google_posts_estado_check;
alter table public.google_posts add constraint google_posts_estado_check
  check (estado in ('pendiente', 'borrador', 'programada', 'publicada', 'con_errores', 'borrada'));
alter table public.google_posts add column if not exists aprobada_por text;
alter table public.google_posts add column if not exists aprobada_at timestamptz;

-- lectura: el AM ve las publicaciones y festivos que tocan alguno de sus salones, y las plantillas
drop policy if exists gpos_ver on public.google_posts;
create policy gpos_ver on public.google_posts for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or salones && array(select public.pyg_locales())));
drop policy if exists gfes_ver on public.google_festivos;
create policy gfes_ver on public.google_festivos for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or salones && array(select public.pyg_locales())));
drop policy if exists gpla_ver on public.google_plantillas;
create policy gpla_ver on public.google_plantillas for select to authenticated
  using (company_id = (select public.app_empresa_actual()) and ((select public.google_es_gestor()) or exists (select 1 from public.pyg_locales())));

-- archivos del cubo «google» (fotos para la ficha y las publicaciones): también quien lleva algún salón
drop policy if exists google_files_read on storage.objects;
create policy google_files_read on storage.objects for select to authenticated
  using (bucket_id = 'google' and (storage.foldername(name))[1] = (select public.app_empresa_actual())
         and ((select public.google_es_gestor()) or exists (select 1 from public.pyg_locales())));
drop policy if exists google_files_upload on storage.objects;
create policy google_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'google' and (storage.foldername(name))[1] = (select public.app_empresa_actual())
              and ((select public.google_es_gestor()) or exists (select 1 from public.pyg_locales())));

create or replace function public.google_gestion_guardar(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); t text := p->>'tipo'; v_id bigint; gestor boolean := google_es_gestor();
        sal bigint[] := array(select jsonb_array_elements_text(coalesce(p->'salones', '[]'::jsonb))::bigint);
        po google_posts; v_nombre text; a text;
begin
  if t in ('reglas', 'gestor') and not coalesce(is_admin(), false) then raise exception 'Solo un administrador'; end if;
  if t in ('tono', 'plantilla', 'post_aprobar', 'post_rechazar') and not gestor then raise exception 'Solo marketing o un administrador'; end if;
  if t = 'festivo' and not google_puede_salones(sal) then raise exception 'Solo puedes cambiar el horario de tus salones'; end if;
  if t = 'post' and not coalesce((p->>'borrar')::boolean, false) and not google_puede_salones(sal) then raise exception 'Solo puedes publicar en tus salones'; end if;
  if t = 'reglas' then
    insert into google_reglas (company_id, auto_sin_texto, ia_con_texto, auto_con_texto, horas_auto, negativas_a, am_publica, horas_recordar, horas_escalar, updated_by)
    values (co, coalesce((p->>'auto_sin_texto')::boolean, false), coalesce((p->>'ia_con_texto')::boolean, true), coalesce((p->>'auto_con_texto')::boolean, false),
            least(72, greatest(0, coalesce((p->>'horas_auto')::int, 2))), coalesce(p->>'negativas_a', 'marketing'),
            coalesce((p->>'am_publica')::boolean, false), greatest(1, coalesce((p->>'horas_recordar')::int, 24)), greatest(1, coalesce((p->>'horas_escalar')::int, 48)), me_email())
    on conflict (company_id) do update set auto_sin_texto = excluded.auto_sin_texto, ia_con_texto = excluded.ia_con_texto, auto_con_texto = excluded.auto_con_texto,
      horas_auto = excluded.horas_auto, negativas_a = excluded.negativas_a,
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
    if nullif(p->>'fin', '') is not null and ((p->>'fin')::date < (p->>'dia')::date or (p->>'fin')::date > (p->>'dia')::date + 30) then
      raise exception 'El rango de fechas tiene que ser de 1 a 31 días'; end if;
    insert into google_festivos (company_id, dia, fin, quitar, nombre, cerrado, abre, cierra, salones, created_by)
    values (co, (p->>'dia')::date, nullif(p->>'fin', '')::date, coalesce((p->>'quitar')::boolean, false), left(p->>'nombre', 80), coalesce((p->>'cerrado')::boolean, true),
            nullif(p->>'abre', ''), nullif(p->>'cierra', ''), sal, me_email())
    returning id into v_id;
  elsif t = 'post' then
    if coalesce((p->>'borrar')::boolean, false) then
      -- el gestor anula cualquiera sin publicar; el AM solo las suyas
      update google_posts set estado = 'borrada' where company_id = co and id = (p->>'id')::bigint and estado in ('pendiente', 'borrador', 'programada')
         and (gestor or created_by = me_email()) returning id into v_id;
    else
      insert into google_posts (company_id, tipo, titulo, texto, boton, boton_url, foto_ref, inicio, fin, cupon, salones, publicar_at, estado, created_by, aprobada_por, aprobada_at)
      values (co, coalesce(p->>'tipo_post', 'STANDARD'), left(p->>'titulo', 58), left(p->>'texto', 1500), nullif(p->>'boton', ''), nullif(p->>'boton_url', ''),
              nullif(p->>'foto_ref', ''), nullif(p->>'inicio', '')::date, nullif(p->>'fin', '')::date, nullif(p->>'cupon', ''), sal,
              coalesce(nullif(p->>'publicar_at', '')::timestamptz, now()), case when gestor then 'programada' else 'pendiente' end, me_email(),
              case when gestor then me_email() end, case when gestor then now() end)
      returning id into v_id;
      if not gestor then
        select nombre into v_nombre from locales where id = sal[1];
        a := google_marketing_de(co);
        perform aviso_crear(a, 'decision', 'Publicación para aprobar · ' || coalesce(v_nombre, 'un salón') || case when array_length(sal, 1) > 1 then ' y ' || (array_length(sal, 1) - 1) || ' más' else '' end,
          left(coalesce(nullif(p->>'titulo', ''), p->>'texto'), 160), './#resenas', me_email(), null, null, co);
      end if;
    end if;
  elsif t in ('post_aprobar', 'post_rechazar') then
    select * into po from google_posts where company_id = co and id = (p->>'id')::bigint and estado = 'pendiente';
    if po.id is null then raise exception 'La publicación ya no está pendiente'; end if;
    update google_posts set estado = case when t = 'post_aprobar' then 'programada' else 'borrada' end,
           publicar_at = case when t = 'post_aprobar' then greatest(publicar_at, now()) else publicar_at end,
           aprobada_por = me_email(), aprobada_at = now(),
           resultado = case when t = 'post_rechazar' then jsonb_build_object('rechazada', coalesce(nullif(p->>'nota', ''), 'sin motivo')) else resultado end
     where id = po.id returning id into v_id;
    perform aviso_crear(po.created_by, 'respuesta', case when t = 'post_aprobar' then 'Publicación aprobada' else 'Publicación no aprobada' end,
      coalesce(nullif(p->>'nota', ''), left(coalesce(po.titulo, po.texto), 160)), './#resenas', me_email(), null, null, co);
  elsif t = 'plantilla' then
    if coalesce((p->>'borrar')::boolean, false) then
      delete from google_plantillas where company_id = co and id = (p->>'id')::bigint returning id into v_id;
    elsif nullif(p->>'id', '') is not null then
      update google_plantillas set marca = nullif(p->>'marca', ''), nombre = left(p->>'nombre', 80), tipo = coalesce(p->>'tipo_post', 'STANDARD'), titulo = left(p->>'titulo', 58),
        texto = left(p->>'texto', 1500), boton = nullif(p->>'boton', ''), boton_url = nullif(p->>'boton_url', ''), foto_ref = nullif(p->>'foto_ref', ''), updated_at = now()
       where company_id = co and id = (p->>'id')::bigint returning id into v_id;
    else
      insert into google_plantillas (company_id, marca, nombre, tipo, titulo, texto, boton, boton_url, foto_ref, created_by)
      values (co, nullif(p->>'marca', ''), left(p->>'nombre', 80), coalesce(p->>'tipo_post', 'STANDARD'), left(p->>'titulo', 58), left(p->>'texto', 1500),
              nullif(p->>'boton', ''), nullif(p->>'boton_url', ''), nullif(p->>'foto_ref', ''), me_email())
      returning id into v_id;
    end if;
  else raise exception 'Tipo no válido';
  end if;
  insert into audit_log (company_id, accion, detalle) values (co, 'google_gestion_' || t, p || jsonb_build_object('por', me_email(), 'id', v_id, 'gestor', gestor));
  return v_id;
end $$;
revoke all on function public.google_gestion_guardar(jsonb) from public, anon;
grant execute on function public.google_gestion_guardar(jsonb) to authenticated;
