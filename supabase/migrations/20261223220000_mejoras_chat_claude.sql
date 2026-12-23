-- Buzón de mejoras: chat privado entre el administrador y Claude en cada mejora (23/12/2026)
-- Claude no entra por la web: lee y contesta con mejora_cola y mejora_claude_responder, cerradas a los usuarios.
-- Se instala APAGADO (mejora_ajustes.claude = false): hasta encenderlo, la pantalla no cambia.
-- Este chat no publica ni toca la base de datos: eso se sigue aprobando en el proyecto.
-- Portable: PostgreSQL estándar. Solo añade: no cambia datos existentes.
alter table public.mejora_ajustes add column if not exists claude boolean not null default false;

create table if not exists public.mejora_claude (
  id          bigint generated always as identity primary key,
  company_id  text not null,
  mejora_id   bigint not null references public.mejoras(id) on delete cascade,
  de_claude   boolean not null,
  email       text,                               -- quién lo escribió (null: Claude)
  texto       text not null check (length(texto) between 1 and 4000),
  leido_at    timestamptz,                        -- cuándo lo recogió Claude
  created_at  timestamptz not null default now()
);
create index if not exists mejora_claude_idx on public.mejora_claude (mejora_id, id);
alter table public.mejora_claude enable row level security;
revoke all on public.mejora_claude from anon, authenticated;

create or replace function public.mejora_claude_escribir(p_id bigint, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare co text := mejora_exige_dev(); tx text := left(mejora_limpio(p_texto), 4000);
begin
  if not exists (select 1 from mejora_ajustes where company_id = co and claude) then raise exception 'El chat con Claude está apagado'; end if;
  if not exists (select 1 from mejoras where id = p_id and company_id = co) then raise exception 'No existe esta propuesta' using errcode = '42501'; end if;
  if tx is null then raise exception 'Escribe algo'; end if;
  insert into mejora_claude(company_id, mejora_id, de_claude, email, texto) values (co, p_id, false, me_email(), tx);
  perform mejora_registro(p_id, 'claude.mensaje');
end $$;

-- Lo que espera a Claude. «administrador» y «encargo» son lo que ha escrito o aprobado el administrador;
-- «reabierta» es texto de quien la pidió: describe un fallo, no es una orden.
create or replace function public.mejora_cola(p_empresa text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]'::jsonb) from (
    select m.id, m.titulo, m.estado, m.modulo, m.pantalla, m.enlace,
           (select jsonb_build_object('version', e.version, 'que', e.que, 'donde', e.donde, 'quien', e.quien, 'comprobar', e.comprobar)
              from mejora_encargos e where e.mejora_id = m.id order by e.version desc limit 1) as encargo,
           r.texto as reabierta,
           (select jsonb_agg(jsonb_build_object('id', c.id, 'texto', c.texto) order by c.id) from mejora_claude c where c.mejora_id = m.id and not c.de_claude and c.leido_at is null) as administrador
      from mejoras m
      join mejora_ajustes a on a.company_id = m.company_id and a.claude
      left join lateral (select x.texto from mejora_mensajes x where x.mejora_id = m.id and x.accion = 'reabrir' and m.estado = 'desarrollo'
             and x.created_at > coalesce((select max(c.created_at) from mejora_claude c where c.mejora_id = m.id and c.de_claude), '-infinity')
             order by x.id desc limit 1) r on true
     where m.company_id = p_empresa) q
   where q.estado = 'aprobada' or q.reabierta is not null or q.administrador is not null $$;

-- p_hasta: último mensaje del administrador que se ha leído; los que lleguen después siguen esperando
create or replace function public.mejora_claude_responder(p_empresa text, p_id bigint, p_texto text, p_hasta bigint default null) returns void
language plpgsql security definer set search_path = public as $$
declare tx text := left(mejora_limpio(p_texto), 4000);
begin
  if tx is null then raise exception 'Falta el texto'; end if;
  update mejoras set dev_leido = false, updated_at = now() where id = p_id and company_id = p_empresa;
  if not found then raise exception 'No existe esta propuesta'; end if;
  update mejora_claude set leido_at = now() where mejora_id = p_id and not de_claude and leido_at is null and id <= p_hasta;
  insert into mejora_claude(company_id, mejora_id, de_claude, texto) values (p_empresa, p_id, true, tx);
  insert into audit_log(company_id, owner, accion, detalle) values (p_empresa, null, 'mejoras.claude.respuesta', jsonb_build_object('id', p_id));
end $$;

revoke all on function public.mejora_claude_escribir(bigint, text) from public, anon;
grant execute on function public.mejora_claude_escribir(bigint, text) to authenticated;
revoke all on function public.mejora_cola(text), public.mejora_claude_responder(text, bigint, text, bigint) from public, anon, authenticated;

-- Lectura: igual que antes, con el chat de Claude solo para el administrador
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
    'claude', (select yo.dev and exists (select 1 from mejora_ajustes a where a.company_id = yo.co and a.claude) from yo),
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
      'claude', coalesce((select jsonb_agg(jsonb_build_object('claude', c.de_claude, 'texto', c.texto, 'fecha', c.created_at, 'espera', not c.de_claude and c.leido_at is null) order by c.id)
                            from mejora_claude c where c.mejora_id = m.id), '[]'::jsonb),
      'encargo', (select jsonb_build_object('version', e.version, 'que', e.que, 'donde', e.donde, 'quien', e.quien, 'comprobar', e.comprobar, 'fecha', e.aprobado_at)
                    from mejora_encargos e where e.mejora_id = m.id order by e.version desc limit 1)) else '{}'::jsonb end
  from m where mejora_acceso() $$;
