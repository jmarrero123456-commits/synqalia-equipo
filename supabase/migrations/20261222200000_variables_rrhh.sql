-- Variables de RRHH por sociedad (22/12/2026).
-- Cada mes Elena (RRHH) prepara, sociedad por sociedad, el Excel de A3 «importación de conceptos» que va a la asesoría:
-- una fila por trabajador (código A3) y una columna por concepto de nómina (060 comisión servicios, 066 producto, 245 Total 2…).
-- 1) a3_plantillas: el formato de cada sociedad (sin datos de personas) para generar ese mismo Excel desde nuestros datos.
-- 2) trabajador_variables_rrhh: los importes que RRHH ha puesto, para verificar el cálculo de Synqalia trabajador a trabajador.
-- Solo administrador (RLS). Mes = mes de la NÓMINA (las comisiones de noviembre van en la nómina de diciembre).

create table if not exists public.a3_plantillas (
  id bigserial primary key,
  company_id text not null,
  empresa_cif text not null,
  nombre_archivo text,                 -- p. ej. «PROV CANARIAS» (el archivo es MMAAAA + nombre)
  empresa_codigo int not null,         -- código de empresa en A3 (celda D2)
  empresa_nombre text not null,        -- celda E2
  a1_prefijo text not null,            -- clave de A1 sin la fecha: '07502005560' + fecha DDMMAAAA + sufijo
  a1_sufijo text not null,             -- 'CT          1'
  conceptos jsonb not null,            -- [{codigo:'060', literal:'060 - COM INC  (I)'}] en el orden de las columnas
  anchos jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (company_id, empresa_cif, nombre_archivo)
);
alter table public.a3_plantillas enable row level security;
drop policy if exists a3_plantillas_admin on public.a3_plantillas;
create policy a3_plantillas_admin on public.a3_plantillas for all to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.is_admin()))
  with check (company_id = (select public.app_empresa_actual()) and (select public.is_admin()));
grant select, insert, update, delete on public.a3_plantillas to authenticated;
grant usage, select on sequence public.a3_plantillas_id_seq to authenticated;

create table if not exists public.trabajador_variables_rrhh (
  id bigserial primary key,
  company_id text not null,
  mes date not null,                   -- mes de la nómina
  empresa_cif text not null,
  nombre_archivo text,
  codigo_a3 int not null,              -- código del trabajador en A3 (columna B)
  nombre_a3 text not null,
  trabajador_id bigint references public.trabajadores(id) on delete set null,
  concepto text not null,              -- '060', '066', '245'…
  importe numeric(12,2) not null,
  fuente text,                         -- nombre del archivo de RRHH
  cargado_por text,
  created_at timestamptz not null default now(),
  unique (company_id, mes, empresa_cif, codigo_a3, concepto)
);
create index if not exists trabajador_variables_rrhh_t on public.trabajador_variables_rrhh(company_id, trabajador_id, mes);
alter table public.trabajador_variables_rrhh enable row level security;
drop policy if exists trabvar_admin on public.trabajador_variables_rrhh;
create policy trabvar_admin on public.trabajador_variables_rrhh for all to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.is_admin()))
  with check (company_id = (select public.app_empresa_actual()) and (select public.is_admin()));
grant select, insert, update, delete on public.trabajador_variables_rrhh to authenticated;
grant usage, select on sequence public.trabajador_variables_rrhh_id_seq to authenticated;

-- El código A3 de cada trabajador en cada sociedad, para generar el Excel de la asesoría.
alter table public.trabajadores add column if not exists codigos_a3 jsonb not null default '{}'::jsonb;  -- {cif: código}

-- Verificación manual (Jaime o RRHH): «verificado» aunque no coincida, con nota.
create table if not exists public.trabajador_comision_verif (
  id bigserial primary key,
  company_id text not null,
  trabajador_id bigint not null references public.trabajadores(id) on delete cascade,
  mes date not null,                   -- mes de la nómina
  estado text not null check (estado in ('verificado', 'revisar')),
  nota text,
  por text,
  updated_at timestamptz not null default now(),
  unique (company_id, trabajador_id, mes)
);
alter table public.trabajador_comision_verif enable row level security;
drop policy if exists trabverif_admin on public.trabajador_comision_verif;
create policy trabverif_admin on public.trabajador_comision_verif for all to authenticated
  using (company_id = (select public.app_empresa_actual()) and (select public.is_admin()))
  with check (company_id = (select public.app_empresa_actual()) and (select public.is_admin()));
grant select, insert, update, delete on public.trabajador_comision_verif to authenticated;
grant usage, select on sequence public.trabajador_comision_verif_id_seq to authenticated;

create or replace function public.trabajador_comision_verificar(p_trabajador bigint, p_mes date, p_estado text, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare v_co text := app_empresa_actual();
begin
  if not is_admin() then raise exception 'Solo un administrador'; end if;
  if p_estado is null then
    delete from trabajador_comision_verif where company_id = v_co and trabajador_id = p_trabajador and mes = p_mes;
  else
    insert into trabajador_comision_verif(company_id, trabajador_id, mes, estado, nota, por)
    values (v_co, p_trabajador, p_mes, p_estado, p_nota, me_email())
    on conflict (company_id, trabajador_id, mes) do update set estado = excluded.estado, nota = excluded.nota, por = excluded.por, updated_at = now();
  end if;
  insert into audit_log(company_id, accion, detalle) values (v_co, 'comision_verificar',
    jsonb_build_object('por', me_email(), 'trabajador', p_trabajador, 'mes', p_mes, 'estado', p_estado, 'nota', p_nota));
end $$;
revoke all on function public.trabajador_comision_verificar(bigint, date, text, text) from public;
grant execute on function public.trabajador_comision_verificar(bigint, date, text, text) to authenticated;

-- 22/12: texto de «Selección» de la cabecera A3 (salón o «Todos los trabajadores»).
alter table public.a3_plantillas add column if not exists seleccion text;
