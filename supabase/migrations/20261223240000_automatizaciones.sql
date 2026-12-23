-- Automatizaciones, fase 1: ver y ajustar (23/12/2026)
-- Pantalla del administrador con todo lo que Synqalia hace solo: lista, estado, plazos, versiones y registro.
-- Portable: PostgreSQL estándar. El estado de las tareas con horario se lee de pg_cron (también en AWS RDS) y, si no está, se omite.
-- Seguridad: solo administrador, comprobado aquí; cada fila lleva company_id; ninguna función devuelve claves ni secretos.

-- 1) Catálogo: igual para todas las empresas. nivel: ajuste (se cambia aquí) · enlace (se cambia en su pantalla) · ver
create table if not exists public.automatizacion_catalogo (
  clave      text primary key check (clave ~ '^[a-z0-9_]{2,40}$'),
  orden      int  not null,
  area       text not null,
  nombre     text not null,
  cuando     text not null,
  a_quien    text not null,
  nivel      text not null check (nivel in ('ajuste', 'enlace', 'ver')),
  nota       text,
  enlace     text,
  enlace_txt text,
  tarea      text,                                   -- nombre de la tarea con horario
  pausable   boolean not null default false,
  tambien    boolean not null default false,         -- admite «avisar también a»
  campos     jsonb   not null default '[]'::jsonb    -- [{k, t, u, min, max, def, tipo}]
);
alter table public.automatizacion_catalogo enable row level security;

-- 2) Ajustes por empresa. Reseñas, descargas y peticiones de franquiciados siguen en sus tablas de siempre.
create table if not exists public.automatizacion_ajustes (
  company_id text not null,
  clave      text not null references public.automatizacion_catalogo(clave),
  activa     boolean not null default true,
  valores    jsonb not null default '{}'::jsonb,
  tambien    text[] not null default '{}',
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (company_id, clave)
);
create table if not exists public.automatizacion_versiones (
  id         bigint generated always as identity primary key,
  company_id text not null,
  clave      text not null references public.automatizacion_catalogo(clave),
  antes      jsonb not null,
  ahora      jsonb not null,
  por        text not null,
  created_at timestamptz not null default now()
);
create index if not exists automatizacion_versiones_idx on public.automatizacion_versiones (company_id, clave, id desc);
create table if not exists public.automatizacion_ejecuciones (
  id         bigint generated always as identity primary key,
  company_id text not null,
  clave      text not null references public.automatizacion_catalogo(clave),
  avisos     int  not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists automatizacion_ejecuciones_idx on public.automatizacion_ejecuciones (company_id, clave, id desc);
alter table public.automatizacion_ajustes     enable row level security;
alter table public.automatizacion_versiones   enable row level security;
alter table public.automatizacion_ejecuciones enable row level security;
drop policy if exists auto_aj_admin on public.automatizacion_ajustes;
create policy auto_aj_admin on public.automatizacion_ajustes for select to authenticated using (company_id = (select app_empresa_actual()) and (select is_admin()));
drop policy if exists auto_ver_admin on public.automatizacion_versiones;
create policy auto_ver_admin on public.automatizacion_versiones for select to authenticated using (company_id = (select app_empresa_actual()) and (select is_admin()));
drop policy if exists auto_eje_admin on public.automatizacion_ejecuciones;
create policy auto_eje_admin on public.automatizacion_ejecuciones for select to authenticated using (company_id = (select app_empresa_actual()) and (select is_admin()));
revoke all on public.automatizacion_catalogo, public.automatizacion_ajustes, public.automatizacion_versiones, public.automatizacion_ejecuciones from public, anon, authenticated;
grant select on public.automatizacion_ajustes, public.automatizacion_versiones, public.automatizacion_ejecuciones to authenticated;

insert into public.automatizacion_catalogo (clave, orden, area, nombre, cuando, a_quien, nivel, nota, enlace, enlace_txt, tarea, pausable, tambien, campos) values
('contratos_vencen', 10, 'Red', 'Contrato de local que vence', 'Cada día, tres veces antes de la fecha', 'Administradores', 'ajuste', 'Cuenta el último día para avisar, las fechas clave y el vencimiento. Cambiar los plazos no repite avisos ya enviados.', null, null, 'contratos-avisos', true, true,
  '[{"k":"d1","t":"Primer aviso","u":"días antes","min":8,"max":365,"def":90},{"k":"d2","t":"Segundo aviso","u":"días antes","min":2,"max":180,"def":30},{"k":"d3","t":"Último aviso","u":"días antes","min":1,"max":90,"def":7}]'),
('adq_docs', 20, 'Expansión', 'Adquisición: documento fuera de plazo', 'Cada día', 'Responsable de la adquisición', 'ajuste', null, null, null, 'adq-repaso', true, true, '[]'),
('adq_contacto', 21, 'Expansión', 'Adquisición: vendedor sin contacto', 'Cada día', 'Responsable de la adquisición', 'ajuste', null, null, null, 'adq-repaso', true, true,
  '[{"k":"dias","t":"Días sin contacto","u":"días","min":1,"max":90,"def":7}]'),
('formacion_recordar', 30, 'Educación', 'Recordatorio de formación', 'La semana antes, 2 días antes y el día antes', 'Inscritos, por correo', 'ajuste', 'Envía correos fuera de Synqalia. Al pausarla, los recordatorios de esos días no se envían.', null, null, 'educacion', true, false, '[]'),
('resena_ia', 40, 'Marketing', 'Publicar sola la respuesta de la IA a reseñas de 4 y 5 estrellas con texto', 'Pasadas las horas elegidas', 'Público, en Google', 'ajuste', 'Se publica fuera de la empresa. En pausa, las respuestas esperan en la bandeja de Locations.', null, null, 'google-gestion', true, false,
  '[{"k":"horas_auto","t":"Esperar","u":"horas","min":0,"max":72,"def":2}]'),
('resena_recordar', 41, 'Marketing', 'Reseña de 3 estrellas o menos sin responder', 'Durante el día', 'Quien la tiene asignada y, después, administradores', 'ajuste', null, null, null, 'google-gestion', false, false,
  '[{"k":"horas_recordar","t":"Recordar a las","u":"horas","min":1,"max":240,"def":24},{"k":"horas_escalar","t":"Avisar al administrador a las","u":"horas","min":1,"max":480,"def":48}]'),
('resena_mala', 42, 'Marketing', 'Reseña de 3 estrellas o menos', 'Al recibirla', 'Marketing o el área manager del salón', 'ajuste', null, null, null, 'google-resenas', false, false,
  '[{"k":"negativas_a","t":"Le llega a","tipo":"lista","op":[["marketing","Marketing"],["am","El área manager del salón"]],"def":"marketing"}]'),
('portal_plazo', 50, 'Franquicias', 'Petición de franquiciado fuera de plazo', 'Al vencer su plazo', 'Responsable del departamento y, después, administradores', 'ajuste', 'Cuenta solo minutos laborables. El plazo de cada tema se cambia en el Portal del franquiciado.', 'peticiones.html', 'Plazos por tema', 'portal-tick', false, false,
  '[{"k":"escalar_min","t":"Avisar al administrador tras","u":"min","min":15,"max":6000,"def":240}]'),
('descargas', 60, 'Seguridad', 'Muchas descargas en una hora', 'Al descargar', 'Administradores', 'ajuste', 'Al llegar al segundo límite, las descargas de esa persona se cortan.', 'seguridad.html', 'Seguridad y descargas', null, false, false,
  '[{"k":"avisar_hora","t":"Avisar a partir de","u":"descargas","min":1,"max":10000,"def":25},{"k":"cortar_hora","t":"Cortar a partir de","u":"descargas","min":1,"max":10000,"def":100}]'),
('com_programado', 70, 'Comunicaciones', 'Comunicado programado', 'A la hora elegida', 'Destinatarios del comunicado', 'ver', 'La hora se elige al escribir cada comunicado.', null, null, 'com-tick', false, false, '[]'),
('com_recordar', 71, 'Comunicaciones', 'Recordar un comunicado sin leer', 'A las 24 horas, una sola vez', 'Quien no lo ha leído', 'ver', 'Se marca al escribir cada comunicado.', null, null, 'com-tick', false, false, '[]'),
('com_encuesta', 72, 'Comunicaciones', 'Cerrar encuestas al llegar su fecha', 'En la fecha de cierre', 'Nadie', 'ver', 'La fecha se elige en cada encuesta.', null, null, 'com-tick', false, false, '[]'),
('menciones', 73, 'Comunicaciones', 'Mención o respuesta en una ficha', 'Al comentar', 'Personas mencionadas', 'ver', null, null, null, null, false, false, '[]'),
('notas_salon', 74, 'Comunicaciones', 'Nota o conversación de un salón', 'Al guardarla', 'Área manager, participantes y administradores', 'ver', 'Solo llega a quien puede ver ese salón.', null, null, null, false, false, '[]'),
('retro_tareas', 80, 'Red', 'Tareas de apertura, cierre, traspaso y adquisición', 'Al asignar cada tarea', 'Responsable de la tarea', 'ver', 'Las tareas salen de una plantilla que se cambia dentro de cada proyecto, en Retroplanning.', null, null, null, false, false, '[]'),
('salon_peticion', 81, 'Red', 'Alta, apertura o cierre de salón', 'Al pedirlo', 'Administradores', 'ver', null, null, null, null, false, false, '[]'),
('repetidos', 82, 'Red', 'Salón o ficha de Google repetidos', 'Al detectarlo', 'Administradores', 'ver', null, null, null, null, false, false, '[]'),
('obra_pedir', 90, 'Works', 'Petición de obra', 'Al pedir la aprobación', 'Administradores', 'ver', 'Solo un administrador puede decidir una obra.', null, null, null, false, false, '[]'),
('obra_presupuesto', 91, 'Works', 'Presupuesto anual de obras', 'Al enviarlo y al decidirlo', 'Administradores y quien lo envió', 'ver', null, null, null, null, false, false, '[]'),
('obra_decidida', 92, 'Works', 'Respuesta a quien pidió una obra', 'Al decidir', 'Quien la pidió', 'ver', null, null, null, null, false, false, '[]'),
('factura_limite', 93, 'Works', 'Bloquear facturas por encima del presupuesto aceptado', 'Al validar una factura', 'Responsable de quien la valida', 'ver', 'Protege dinero: solo se cambia programando y con pruebas.', null, null, null, false, false, '[]'),
('proveedores', 94, 'Works', 'Presupuestos de proveedores', 'Al recibirlos o decidirlos', 'Quien los pidió y el proveedor', 'ver', 'Envía correos fuera de la empresa.', null, null, 'prov-tick', false, false, '[]'),
('acuerdo_firma', 100, 'Franquicias', 'Recordar un acuerdo sin firmar', 'Cada 7 días', 'Firmante pendiente', 'ver', 'A los 30 días el envío caduca.', 'acuerdos.html', 'Acuerdos y firmas', 'acuerdos-mantenimiento', false, false, '[]'),
('acuerdo_plan', 101, 'Franquicias', 'Acuerdo firmado: actualizar el plan de pago', 'Al firmarse', 'Nadie', 'ver', 'Afecta a la deuda del franquiciado.', null, null, null, false, false, '[]'),
('google_cerrado', 110, 'Marketing', 'Salón cerrado con la ficha de Google abierta', 'Al detectarlo', 'Administradores', 'ver', null, null, null, null, false, false, '[]'),
('entradas', 120, 'Seguridad', 'Entrada de una persona o desde un dispositivo nuevo', 'Cada 2 minutos', 'Administradores', 'ver', 'No se puede apagar.', 'seguridad.html', 'Seguridad y descargas', 'seguridad', false, false, '[]'),
('auditoria', 121, 'Seguridad', 'Registro de cambios de permisos y facturas', 'En cada cambio', 'Queda en el registro', 'ver', 'No se puede apagar.', null, null, null, false, false, '[]'),
('ia_saldo', 130, 'Administración', 'Respuesta a una solicitud de saldo de IA', 'Al decidirla', 'Quien la pidió', 'ver', null, null, null, null, false, false, '[]'),
('con_m365', 140, 'Conexiones', 'Correo y agenda de Microsoft 365', 'Cada 10 minutos', 'Nadie', 'ver', null, null, null, 'graph-sync', false, false, '[]'),
('con_plaud', 141, 'Conexiones', 'Grabaciones de Plaud', 'Cada 5 minutos', 'Nadie', 'ver', null, null, null, 'plaud-sync', false, false, '[]'),
('con_maxneo', 142, 'Conexiones', 'Informes de Maxneo por correo', 'Cada noche', 'Nadie', 'ver', null, null, null, 'maxneo-correo', false, false, '[]'),
('con_google', 143, 'Conexiones', 'Reseñas y fichas de Google', 'Cada noche', 'Nadie', 'ver', null, null, null, 'google-resenas', false, false, '[]')
on conflict (clave) do update set orden = excluded.orden, area = excluded.area, nombre = excluded.nombre, cuando = excluded.cuando, a_quien = excluded.a_quien,
  nivel = excluded.nivel, nota = excluded.nota, enlace = excluded.enlace, enlace_txt = excluded.enlace_txt, tarea = excluded.tarea, pausable = excluded.pausable,
  tambien = excluded.tambien, campos = excluded.campos;

-- 3) Lectura de un ajuste, con sus valores de siempre si nadie lo ha tocado (la usan también las tareas con horario)
create or replace function public.auto_cfg(p_company text, p_clave text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c automatizacion_catalogo; a automatizacion_ajustes; v jsonb; act boolean; g google_reglas; s seguridad_ajustes; m int;
begin
  select * into c from automatizacion_catalogo where clave = p_clave;
  if c.clave is null then return null; end if;
  select coalesce(jsonb_object_agg(f->>'k', f->'def'), '{}'::jsonb) into v from jsonb_array_elements(c.campos) f;
  if p_clave in ('resena_ia', 'resena_recordar', 'resena_mala') then
    select * into g from google_reglas where company_id = p_company;
    act := case when p_clave = 'resena_ia' then coalesce(g.auto_con_texto, false) else true end;
    if g.company_id is not null then
      v := case p_clave when 'resena_ia' then jsonb_build_object('horas_auto', g.horas_auto)
                        when 'resena_mala' then jsonb_build_object('negativas_a', coalesce(g.negativas_a, 'marketing'))
                        else jsonb_build_object('horas_recordar', g.horas_recordar, 'horas_escalar', g.horas_escalar) end;
    end if;
    return jsonb_build_object('activa', act, 'valores', v, 'tambien', '[]'::jsonb);
  elsif p_clave = 'descargas' then
    select * into s from seguridad_ajustes where company_id = p_company;
    if s.company_id is not null then v := jsonb_build_object('avisar_hora', s.avisar_hora, 'cortar_hora', s.cortar_hora); end if;
  elsif p_clave = 'portal_plazo' then
    select escalar_min into m from tk_ajustes where company_id = p_company;
    if m is not null then v := jsonb_build_object('escalar_min', m); end if;
  else
    select * into a from automatizacion_ajustes where company_id = p_company and clave = p_clave;
    if a.clave is not null then
      return jsonb_build_object('activa', a.activa, 'valores', v || a.valores, 'tambien', to_jsonb(a.tambien));
    end if;
  end if;
  return jsonb_build_object('activa', true, 'valores', v, 'tambien', '[]'::jsonb);
end $$;

-- 4) Quién puede recibir copia: nunca alguien que no pueda ver ya esa información
create or replace function public.auto_puede_recibir(p_company text, p_clave text, p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.company_id = p_company and lower(m.email) = lower(p_email)
    and (m.role = 'admin'
      or (p_clave = 'contratos_vencen' and exists (select 1 from contrato_permisos c where c.company_id = p_company and c.email = lower(p_email)))
      or (p_clave in ('adq_docs', 'adq_contacto') and exists (select 1 from space_members sm join spaces s on s.id = sm.space_id
            where s.company_id = p_company and sm.space_id = 'expansion' and lower(sm.email) = lower(p_email))))) $$;

-- 5) Guardar: valida, aplica en su tabla, guarda la versión y lo apunta en la auditoría
create or replace function public.auto_guardar(p_clave text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); yo text := me_email(); c automatizacion_catalogo; antes jsonb; ahora jsonb;
  v jsonb := '{}'::jsonb; f jsonb; x text; n numeric; act boolean; tam text[] := '{}'; e text;
begin
  if co is null or not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  select * into c from automatizacion_catalogo where clave = p_clave;
  if c.clave is null or c.nivel <> 'ajuste' then raise exception 'Esta automatización no se cambia aquí'; end if;
  perform pg_advisory_xact_lock(hashtext('auto:' || co || ':' || p_clave));
  antes := auto_cfg(co, p_clave);
  act := case when c.pausable then coalesce((p->>'activa')::boolean, (antes->>'activa')::boolean) else true end;
  for f in select * from jsonb_array_elements(c.campos) loop
    x := coalesce(p->'valores'->>(f->>'k'), antes->'valores'->>(f->>'k'));
    if f->>'tipo' = 'lista' then
      if not exists (select 1 from jsonb_array_elements(f->'op') o where o->>0 = x) then raise exception '%: opción no válida', f->>'t'; end if;
      v := v || jsonb_build_object(f->>'k', x);
    else
      if x is null or x !~ '^[0-9]{1,6}$' then raise exception '%: escribe un número entero', f->>'t'; end if;
      n := x::numeric;
      if n < (f->>'min')::numeric or n > (f->>'max')::numeric then raise exception '%: tiene que estar entre % y %', f->>'t', f->>'min', f->>'max'; end if;
      v := v || jsonb_build_object(f->>'k', n::int);
    end if;
  end loop;
  if p_clave = 'contratos_vencen' and not ((v->>'d1')::int > (v->>'d2')::int and (v->>'d2')::int > (v->>'d3')::int) then
    raise exception 'Cada aviso tiene que ir más cerca de la fecha que el anterior'; end if;
  if p_clave = 'resena_recordar' and (v->>'horas_escalar')::int < (v->>'horas_recordar')::int then raise exception 'El aviso al administrador tiene que ir después del recordatorio'; end if;
  if p_clave = 'descargas' and (v->>'cortar_hora')::int < (v->>'avisar_hora')::int then raise exception 'El corte tiene que ser mayor que el aviso'; end if;
  if c.tambien then
    select coalesce(array_agg(distinct lower(q)), '{}') into tam from jsonb_array_elements_text(coalesce(p->'tambien', antes->'tambien')) q;
    foreach e in array tam loop
      if not auto_puede_recibir(co, p_clave, e) then raise exception '% no tiene permiso para ver esta información', coalesce((select name from members where lower(email) = e and company_id = co), e); end if;
    end loop;
  end if;
  ahora := jsonb_build_object('activa', act, 'valores', v, 'tambien', to_jsonb(tam));
  if ahora = antes then return; end if;

  if p_clave in ('resena_ia', 'resena_recordar', 'resena_mala') then
    insert into google_reglas(company_id) values (co) on conflict (company_id) do nothing;
    if p_clave = 'resena_ia' then update google_reglas set auto_con_texto = act, ia_con_texto = ia_con_texto or act, horas_auto = (v->>'horas_auto')::int, updated_at = now(), updated_by = yo where company_id = co;
    elsif p_clave = 'resena_mala' then update google_reglas set negativas_a = v->>'negativas_a', updated_at = now(), updated_by = yo where company_id = co;
    else update google_reglas set horas_recordar = (v->>'horas_recordar')::int, horas_escalar = (v->>'horas_escalar')::int, updated_at = now(), updated_by = yo where company_id = co; end if;
  elsif p_clave = 'descargas' then
    insert into seguridad_ajustes(company_id) values (co) on conflict (company_id) do nothing;
    update seguridad_ajustes set avisar_hora = (v->>'avisar_hora')::int, cortar_hora = (v->>'cortar_hora')::int where company_id = co;
  elsif p_clave = 'portal_plazo' then
    insert into tk_ajustes(company_id) values (co) on conflict (company_id) do nothing;
    update tk_ajustes set escalar_min = (v->>'escalar_min')::int where company_id = co;
  else
    insert into automatizacion_ajustes(company_id, clave, activa, valores, tambien, updated_by) values (co, p_clave, act, v, tam, yo)
    on conflict (company_id, clave) do update set activa = excluded.activa, valores = excluded.valores, tambien = excluded.tambien, updated_by = excluded.updated_by, updated_at = now();
  end if;
  insert into automatizacion_versiones(company_id, clave, antes, ahora, por) values (co, p_clave, antes, ahora, yo);
  insert into audit_log(company_id, owner, accion, detalle) values (co, auth.uid(), 'automatizacion.guardar', jsonb_build_object('clave', p_clave, 'por', yo, 'antes', antes, 'ahora', ahora));
end $$;

-- Volver a como estaba antes de un cambio (queda como un cambio más)
create or replace function public.auto_volver(p_version bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r automatizacion_versiones;
begin
  if not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  select * into r from automatizacion_versiones where id = p_version and company_id = app_empresa_actual();
  if r.id is null then raise exception 'No existe esa versión'; end if;
  perform auto_guardar(r.clave, r.antes);
end $$;

-- 6) Todo lo que pinta la pantalla, en una sola lectura
create or replace function public.auto_panel() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare co text := app_empresa_actual(); est jsonb := '{}'::jsonb;
begin
  if co is null or not coalesce(is_admin(), false) then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if to_regclass('cron.job_run_details') is not null then
    execute $q$ select coalesce(jsonb_object_agg(j.jobname, jsonb_build_object('activa', j.active, 'ultima', d.ultima, 'bien', d.bien, 'fallos', coalesce(d.fallos, 0))), '{}'::jsonb)
      from cron.job j left join (select jobid, max(start_time) ultima, (array_agg(status order by runid desc))[1] <> 'failed' bien, count(*) filter (where status = 'failed') fallos
        from cron.job_run_details where start_time > now() - interval '7 days' group by jobid) d on d.jobid = j.jobid $q$ into est;
  end if;
  return jsonb_build_object(
    'lista', (select jsonb_agg(to_jsonb(c) - 'orden' || jsonb_build_object('cfg', auto_cfg(co, c.clave), 'estado', est->c.tarea,
        'ultima', (select jsonb_build_object('at', e.created_at, 'avisos', e.avisos) from automatizacion_ejecuciones e where e.company_id = co and e.clave = c.clave order by e.id desc limit 1)) order by c.orden)
      from automatizacion_catalogo c),
    'circuitos', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'space_id', q.space_id, 'grupo', s.name, 'nombre', q.nombre, 'aprobador', q.aprobador, 'ejecutor', q.ejecutor, 'activo', q.activo,
        'pendientes', (select count(*) from com_peticiones p where p.circuito_id = q.id and p.estado = 'pedida'), 'total', (select count(*) from com_peticiones p where p.circuito_id = q.id)) order by s.name, q.nombre), '[]'::jsonb)
      from com_circuitos q join spaces s on s.id = q.space_id where q.company_id = co),
    'reciben', (select jsonb_object_agg(c.clave, (select coalesce(jsonb_agg(jsonb_build_object('email', lower(m.email), 'nombre', m.name) order by m.name), '[]'::jsonb)
        from members m where m.company_id = co and m.role <> 'admin' and auto_puede_recibir(co, c.clave, m.email))) from automatizacion_catalogo c where c.tambien),
    'versiones', (select coalesce(jsonb_agg(to_jsonb(v) - 'company_id' order by v.id desc), '[]'::jsonb) from (select v.*, m.name as nombre from automatizacion_versiones v
        left join members m on lower(m.email) = v.por and m.company_id = co where v.company_id = co order by v.id desc limit 200) v));
end $$;

-- 7) Las tareas con horario leen los ajustes. Mismo comportamiento que hasta ahora mientras nadie cambie nada.
create or replace function public.contratos_avisar() returns integer
language plpgsql security definer set search_path = public as $$
declare g record; n int := 0; hoy date := (now() at time zone 'Europe/Madrid')::date; r record;
begin
  create temp table if not exists _auto_n (company_id text, avisos int) on commit drop;
  truncate _auto_n;
  for g in
    with emp as (
      select q.company_id, (cfg->'valores'->>'d1')::int d1, (cfg->'valores'->>'d2')::int d2, (cfg->'valores'->>'d3')::int d3
        from (select distinct c.company_id, auto_cfg(c.company_id, 'contratos_vencen') cfg from contratos c) q where (cfg->>'activa')::boolean
    ), fechas as (
      select c.company_id, c.id, c.local_id, c.titulo, f.clase, f.fecha, f.nota,
             -- 7, 30 y 90 son solo el nombre de cada tramo (último, segundo y primer aviso): cambiar los días no repite lo ya avisado
             case when f.fecha - hoy <= e.d3 then 7 when f.fecha - hoy <= e.d2 then 30 else 90 end as hito
        from contratos c join emp e on e.company_id = c.company_id
       cross join lateral (values
         ('preaviso', c.preaviso_limite, null::text),
         -- la fecha de salida o de prórroga no se repite si el contrato ya tiene su último día para avisar
         ('clave', case when c.prox_vencimiento is distinct from c.vencimiento
                         and not (c.preaviso_limite is not null and coalesce(c.prox_nota, 'Desistimiento') ~* '^(desistimiento|fin de la prórroga)')
                        then c.prox_vencimiento end, c.prox_nota),
         ('vencimiento', case when c.preaviso_limite is null then c.vencimiento end, null)
       ) f(clase, fecha, nota)
       where c.estado = 'vigente' and f.fecha between hoy and hoy + e.d1
    ), nuevas as (
      insert into contrato_avisos(company_id, contrato_id, clase, fecha, hito)
      select company_id, id, clase, fecha, hito from fechas
      on conflict do nothing
      returning contrato_id, clase, fecha, hito
    )
    select f.company_id, f.clase, f.fecha, f.nota, count(*) as cuantos, min(f.local_id) as local_id,
           string_agg(f.titulo, ', ' order by f.titulo) as nombres
      from nuevas v join fechas f on f.id = v.contrato_id and f.clase = v.clase and f.fecha = v.fecha
     group by f.company_id, f.clase, f.fecha, f.nota
     order by f.fecha desc
  loop
    insert into avisos(company_id, email, tipo, actor_email, titulo, texto, enlace)
    select g.company_id, lower(m.email), 'comunicado', 'sistema',
           case g.clase when 'preaviso' then 'Último día para avisar: ' when 'clave' then 'Fecha clave de contrato: ' else 'Vence el contrato: ' end
             || to_char(g.fecha, 'DD/MM/YYYY') || case when g.cuantos > 1 then ' (' || g.cuantos || ' contratos)' else '' end,
           g.nombres || coalesce(' · ' || g.nota, '') || case g.fecha - hoy when 0 then ' · es hoy' when 1 then ' · falta 1 día' else ' · faltan ' || (g.fecha - hoy) || ' días' end,
           case when g.cuantos = 1 and g.local_id is not null then './?z=equipo#local-' || g.local_id end
      from members m where m.company_id = g.company_id
       and (m.role = 'admin' or (auto_cfg(g.company_id, 'contratos_vencen')->'tambien' ? lower(m.email) and auto_puede_recibir(g.company_id, 'contratos_vencen', m.email)));
    insert into _auto_n values (g.company_id, 1);
    n := n + 1;
  end loop;
  for r in select distinct company_id from contratos loop
    if (auto_cfg(r.company_id, 'contratos_vencen')->>'activa')::boolean then
      insert into automatizacion_ejecuciones(company_id, clave, avisos) values (r.company_id, 'contratos_vencen', (select coalesce(sum(avisos), 0) from _auto_n x where x.company_id = r.company_id));
    end if;
  end loop;
  delete from automatizacion_ejecuciones where created_at < now() - interval '180 days';
  return n;
end $$;

create or replace function public.adq_repaso() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; dest text; cd jsonb; cc jsonb; d text; e record; nd jsonb := '{}'::jsonb; nc jsonb := '{}'::jsonb; dias int;
begin
  for r in
    select i.id, i.board_id, i.name, i.data, i.updated_by,
           (select count(*) from adq_docs d where d.item_id = i.id and d.estado = 'pedido' and d.plazo < current_date) venc,
           (select max(x.fecha)::date from adq_interacciones x where x.item_id = i.id) ult,
           (select m.company_id from members m where lower(m.email) = lower(coalesce(nullif(i.data->>'adq_responsable', ''), i.updated_by)) limit 1) comp
      from items i join boards b on b.id = i.board_id
     where i.parent_id is null and i.data->>'tipo' = 'Adquisición' and i.data ? 'adq_iniciada'
       and coalesce((select (g->>'closed')::boolean from jsonb_array_elements(b.groups) g where g->>'id' = i.group_id), false) = false
       and i.group_id <> 'seguimiento'
  loop
    dest := lower(coalesce(nullif(r.data->>'adq_responsable', ''), r.updated_by));
    if dest is null then continue; end if;
    cd := auto_cfg(r.comp, 'adq_docs'); cc := auto_cfg(r.comp, 'adq_contacto'); dias := (cc->'valores'->>'dias')::int;
    if (cd->>'activa')::boolean and r.venc > 0 and not exists (select 1 from adq_recordatorios where item_id = r.id and clave = 'vencidos' and dia = current_date) then
      insert into adq_recordatorios (item_id, clave) values (r.id, 'vencidos');
      for d in select dest union select q from jsonb_array_elements_text(cd->'tambien') q where auto_puede_recibir(r.comp, 'adq_docs', q) and email_ve_tablero(q, r.board_id) loop
        perform public.aviso_crear(d, 'tablero', 'Documentos vencidos · ' || r.name,
          r.venc || case when r.venc = 1 then ' documento pedido ha pasado su plazo sin llegar.' else ' documentos pedidos han pasado su plazo sin llegar.' end,
          './?z=equipo&item=' || r.id || '&tab=adq#board-' || r.board_id, 'synqalia', r.id, r.board_id, r.comp);
      end loop;
      n := n + 1; if r.comp is not null then nd := nd || jsonb_build_object(r.comp, coalesce((nd->>r.comp)::int, 0) + 1); end if;
    end if;
    if (cc->>'activa')::boolean and coalesce(r.ult, (r.data->>'adq_iniciada')::date) <= current_date - dias
       and not exists (select 1 from adq_recordatorios where item_id = r.id and clave = 'contacto' and dia > current_date - dias) then
      insert into adq_recordatorios (item_id, clave) values (r.id, 'contacto');
      for d in select dest union select q from jsonb_array_elements_text(cc->'tambien') q where auto_puede_recibir(r.comp, 'adq_contacto', q) and email_ve_tablero(q, r.board_id) loop
        perform public.aviso_crear(d, 'tablero', 'Sin contacto con el vendedor · ' || r.name,
          'Hace ' || dias || case when dias = 1 then ' día' else ' días' end || ' o más que no hay ninguna interacción registrada con el vendedor.',
          './?z=equipo&item=' || r.id || '&tab=adq#board-' || r.board_id, 'synqalia', r.id, r.board_id, r.comp);
      end loop;
      n := n + 1; if r.comp is not null then nc := nc || jsonb_build_object(r.comp, coalesce((nc->>r.comp)::int, 0) + 1); end if;
    end if;
  end loop;
  for e in select distinct company_id from spaces where company_id is not null loop
    if (auto_cfg(e.company_id, 'adq_docs')->>'activa')::boolean then insert into automatizacion_ejecuciones(company_id, clave, avisos) values (e.company_id, 'adq_docs', coalesce((nd->>e.company_id)::int, 0)); end if;
    if (auto_cfg(e.company_id, 'adq_contacto')->>'activa')::boolean then insert into automatizacion_ejecuciones(company_id, clave, avisos) values (e.company_id, 'adq_contacto', coalesce((nc->>e.company_id)::int, 0)); end if;
  end loop;
  return n;
end $$;

create or replace function public.edu_programar_recordatorios() returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- rec7: faltan de 3 a 7 días · rec2: faltan 2 · rec1: falta 1 (el índice único evita repetir)
  insert into edu_envios(company_id, tipo, sesion_id, inscripcion_id, para, desde)
  select e.company_id, case when s.inicio - current_date >= 3 then 'rec7' when s.inicio - current_date = 2 then 'rec2' else 'rec1' end,
         e.sesion_id, e.id, lower(e.email), s.created_by
  from edu_inscripciones e join edu_sesiones s on s.id = e.sesion_id
  where e.estado = 'inscrito' and s.estado = 'abierta' and s.tipo = 'formacion'
    and s.inicio - current_date between 1 and 7
    and e.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    and (auto_cfg(e.company_id, 'formacion_recordar')->>'activa')::boolean
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- 8) Tipos de petición: la acción al decidir sale de una lista cerrada (antes se podía escribir cualquiera)
create or replace function public.com_circuito_accion_ok() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select 1 from unnest(array[new.al_aprobar, new.al_rechazar, new.al_devolver]) a where a is not null and a <> 'com.tarea_crear') then
    raise exception 'Esa acción automática no existe'; end if;
  return new;
end $$;
drop trigger if exists com_circuito_accion on public.com_circuitos;
create trigger com_circuito_accion before insert or update on public.com_circuitos for each row execute function public.com_circuito_accion_ok();

revoke all on function public.auto_cfg(text, text), public.auto_puede_recibir(text, text, text), public.auto_guardar(text, jsonb), public.auto_volver(bigint), public.auto_panel(),
  public.contratos_avisar(), public.adq_repaso(), public.edu_programar_recordatorios(), public.com_circuito_accion_ok() from public, anon, authenticated;
grant execute on function public.auto_guardar(text, jsonb), public.auto_volver(bigint), public.auto_panel() to authenticated;
