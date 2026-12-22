-- Reseñas de Google (22/12/2026, Jaime): las de 4 y 5★ se contestan solas; las de 1 a 3★ siguen yendo a Casos.
-- auto_con_texto: la respuesta que prepara la IA para una 4-5★ con texto se publica sola pasadas horas_auto horas
-- (tiempo para revisarla o cambiarla en la bandeja). Las de 1 a 3★ nunca se publican solas.
alter table public.google_reglas add column if not exists auto_con_texto boolean not null default false;
alter table public.google_reglas add column if not exists horas_auto int not null default 2;

create or replace function public.google_gestion_guardar(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); t text := p->>'tipo'; v_id bigint;
begin
  if t in ('reglas', 'gestor') and not coalesce(is_admin(), false) then raise exception 'Solo un administrador'; end if;
  if t in ('tono', 'festivo', 'post') and not google_es_gestor() then raise exception 'Solo marketing o un administrador'; end if;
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
    insert into google_festivos (company_id, dia, nombre, cerrado, abre, cierra, salones, created_by)
    values (co, (p->>'dia')::date, left(p->>'nombre', 80), coalesce((p->>'cerrado')::boolean, true), nullif(p->>'abre', ''), nullif(p->>'cierra', ''),
            array(select jsonb_array_elements_text(coalesce(p->'salones', '[]'::jsonb))::bigint), me_email())
    returning id into v_id;
  elsif t = 'post' then
    if coalesce((p->>'borrar')::boolean, false) then
      update google_posts set estado = 'borrada' where company_id = co and id = (p->>'id')::bigint and estado in ('borrador', 'programada') returning id into v_id;
    else
      insert into google_posts (company_id, tipo, titulo, texto, boton, boton_url, foto_ref, inicio, fin, cupon, salones, publicar_at, estado, created_by)
      values (co, coalesce(p->>'tipo_post', 'STANDARD'), left(p->>'titulo', 58), left(p->>'texto', 1500), nullif(p->>'boton', ''), nullif(p->>'boton_url', ''),
              nullif(p->>'foto_ref', ''), nullif(p->>'inicio', '')::date, nullif(p->>'fin', '')::date, nullif(p->>'cupon', ''),
              array(select jsonb_array_elements_text(coalesce(p->'salones', '[]'::jsonb))::bigint),
              coalesce(nullif(p->>'publicar_at', '')::timestamptz, now()), 'programada', me_email())
      returning id into v_id;
    end if;
  else raise exception 'Tipo no válido';
  end if;
  insert into audit_log (company_id, accion, detalle) values (co, 'google_gestion_' || t, p || jsonb_build_object('por', me_email(), 'id', v_id));
  return v_id;
end $$;
