-- Buzón de mejoras: una mejora hecha se cierra con el «De acuerdo» de quien la pidió (23/12/2026)
-- Hecha no es cerrada: sigue en circulación hasta que la persona dice «De acuerdo» (mejora_conforme) o cuenta qué falla
-- (mejora_reabrir), y entonces vuelve a desarrollo en la misma mejora. Una vez cerrada, la persona tiene que proponer otra.
-- Portable: PostgreSQL estándar. Añade una columna vacía; no cambia datos existentes.
alter table public.mejoras add column if not exists conforme_at timestamptz;

-- Lo que pide el propio administrador queda conforme al marcarlo como hecho; si una mejora vuelve atrás, se pierde la conformidad
create or replace function public.mejora_conformidad() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.estado not in ('publicada', 'unida') then new.conforme_at := null;
  elsif new.estado = 'publicada' and old.estado <> 'publicada' and new.email = me_email() then new.conforme_at := coalesce(new.conforme_at, now()); end if;
  return new;
end $$;
revoke all on function public.mejora_conformidad() from public, anon, authenticated;
drop trigger if exists mejora_conformidad on public.mejoras;
create trigger mejora_conformidad before update of estado on public.mejoras for each row execute function public.mejora_conformidad();

create or replace function public.mejora_conforme(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); yo text := me_email(); m mejoras; e text;
begin
  if not mejora_acceso() then raise exception 'El buzón de mejoras todavía no está abierto' using errcode = '42501'; end if;
  select * into m from mejoras where id = p_id and company_id = co and email = yo for update;
  if not found then raise exception 'No existe esta propuesta' using errcode = '42501'; end if;
  if m.conforme_at is not null then return; end if;
  e := case when m.estado = 'unida' then (select p.estado from mejoras p where p.id = m.unida_a) else m.estado end;
  if e not in ('revisar', 'publicada') then raise exception 'Esta mejora todavía no está hecha. Vuelve a abrirla.'; end if;
  insert into mejora_mensajes(company_id, mejora_id, de_dev, email, accion, texto) values (co, p_id, false, yo, 'conforme', 'Comprobado: está bien.');
  update mejoras set estado = case when estado = 'unida' then estado else 'publicada' end, conforme_at = now(), sol_leido = true, dev_leido = false, updated_at = now() where id = p_id;
  perform mejora_registro(p_id, 'conforme', jsonb_build_object('antes', m.estado));
end $$;
revoke all on function public.mejora_conforme(bigint) from public, anon;
grant execute on function public.mejora_conforme(bigint) to authenticated;

-- «No, sigue fallando»: también mientras está en comprobación. Si iba unida a otra, sigue por su cuenta como pendiente.
create or replace function public.mejora_reabrir(p_id bigint, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); yo text := me_email(); m mejoras; e text; nuevo text; propia boolean; tx text := left(mejora_limpio(p_texto), 4000);
begin
  if not mejora_acceso() then raise exception 'El buzón de mejoras todavía no está abierto' using errcode = '42501'; end if;
  select * into m from mejoras where id = p_id and company_id = co for update;
  propia := m.email = yo;
  if m.id is null or not coalesce(propia, false) and not is_admin() then raise exception 'No existe esta propuesta' using errcode = '42501'; end if;
  if not propia then perform mejora_exige_dev(); end if;
  if m.conforme_at is not null and not is_admin() then raise exception 'Esta mejora ya está cerrada. Propón una nueva.'; end if;
  e := case when m.estado = 'unida' then (select p.estado from mejoras p where p.id = m.unida_a) else m.estado end;
  if e not in ('revisar', 'publicada') then raise exception 'Solo se puede reabrir una mejora que está hecha. Vuelve a abrirla.'; end if;
  if tx is null then raise exception 'Cuenta qué no ha quedado bien'; end if;
  if (select count(*) from mejora_mensajes where mejora_id = p_id and not de_dev and created_at > now() - interval '1 day') >= 30 then raise exception 'Demasiados mensajes hoy'; end if;
  nuevo := case when m.estado = 'unida' then 'pendiente' else 'desarrollo' end;
  insert into mejora_mensajes(company_id, mejora_id, de_dev, email, accion, texto) values (co, p_id, not propia, yo, 'reabrir', tx);
  update mejoras set estado = nuevo, unida_a = null, dev_leido = not propia, sol_leido = propia, updated_at = now() where id = p_id;
  perform mejora_registro(p_id, 'reabrir', jsonb_build_object('antes', m.estado, 'despues', nuevo));
end $$;

-- Lectura: igual que antes, con «conforme»
create or replace function public.mejoras_lista() returns jsonb
language sql stable security definer set search_path = public as $$
  with yo as (select app_empresa_actual() co, me_email() em, is_admin() dev),
  f as (
    select m.*, p.estado as estado_principal, yo.dev,
           (select x.texto from mejora_mensajes x where x.mejora_id = m.id and x.de_dev order by x.id desc limit 1) as respuesta,
           (select count(*) from mejoras h where h.unida_a = m.id) as unidas
      from yo join mejoras m on m.company_id = yo.co and (yo.dev or m.email = yo.em)
      left join mejoras p on p.id = m.unida_a
     order by m.updated_at desc limit 1000)
  select jsonb_build_object(
    'dev', (select dev from yo),
    'abierto', exists (select 1 from mejora_ajustes a, yo where a.company_id = yo.co and a.abierto),
    'lista', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'tipo', tipo, 'titulo', titulo, 'modulo', modulo, 'creada', created_at, 'cambio', updated_at,
        'estado', estado,
        'estado_principal', estado_principal,
        'conforme', conforme_at is not null,
        'nuevo', case when dev then not dev_leido else not sol_leido end,
        'respuesta', left(respuesta, 200))
      || case when dev then jsonb_build_object('de', persona_nombre(company_id, email), 'grupo', grupo, 'unida_a', unida_a, 'unidas', unidas, 'enlace', enlace) else '{}'::jsonb end
      order by updated_at desc) from f), '[]'::jsonb))
  where mejora_acceso() $$;

create or replace function public.mejora_detalle(p_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  with yo as (select app_empresa_actual() co, me_email() em, is_admin() dev),
  m as (select x.*, yo.dev from yo join mejoras x on x.id = p_id and x.company_id = yo.co and (yo.dev or x.email = yo.em))
  select jsonb_build_object(
      'id', m.id, 'tipo', m.tipo, 'titulo', m.titulo, 'problema', m.problema, 'deseo', m.deseo, 'impacto', m.impacto,
      'modulo', m.modulo, 'pantalla', m.pantalla, 'creada', m.created_at,
      'estado', m.estado,
      'conforme', m.conforme_at is not null,
      'estado_principal', (select p.estado from mejoras p where p.id = m.unida_a),
      'mensajes', coalesce((select jsonb_agg(jsonb_build_object('dev', x.de_dev, 'accion', x.accion, 'texto', x.texto, 'fecha', x.created_at) order by x.id)
                              from mejora_mensajes x where x.mejora_id = m.id), '[]'::jsonb),
      'archivos', coalesce((select jsonb_agg(jsonb_build_object('ref', a.ref, 'nombre', a.nombre) order by a.id)
                              from mejora_archivos a where a.mejora_id = m.id), '[]'::jsonb))
    || case when m.dev then jsonb_build_object(
      'de', persona_nombre(m.company_id, m.email), 'grupo', m.grupo, 'unida_a', m.unida_a, 'enlace', m.enlace,
      'unidas', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'titulo', h.titulo, 'de', persona_nombre(h.company_id, h.email)) order by h.id)
                            from mejoras h where h.unida_a = m.id), '[]'::jsonb),
      'encargo', (select jsonb_build_object('version', e.version, 'que', e.que, 'donde', e.donde, 'quien', e.quien, 'comprobar', e.comprobar, 'fecha', e.aprobado_at)
                    from mejora_encargos e where e.mejora_id = m.id order by e.version desc limit 1)) else '{}'::jsonb end
  from m where mejora_acceso() $$;
