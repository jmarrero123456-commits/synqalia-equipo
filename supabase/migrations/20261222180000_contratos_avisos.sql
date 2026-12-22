-- Avisos de fechas de contratos (22/12/2026).
-- Cada mañana se miran los contratos vigentes y se avisa en la campana a los administradores de la empresa cuando
-- faltan 90, 30 y 7 días para: el último día para avisar, la próxima fecha clave o el vencimiento (este último solo
-- si el contrato no tiene fecha límite de aviso). Los contratos con la misma fecha van en un solo aviso.
-- SQL estándar; pg_cron solo es el reloj de hoy: en otro servidor basta con llamar una vez al día a contratos_avisar().

create table if not exists public.contrato_avisos (
  company_id  text not null,
  contrato_id bigint not null references public.contratos(id) on delete cascade,
  clase       text not null check (clase in ('preaviso', 'clave', 'vencimiento')),
  fecha       date not null,
  hito        int not null,
  created_at  timestamptz not null default now(),
  primary key (contrato_id, clase, fecha, hito)
);
create index if not exists contrato_avisos_empresa on public.contrato_avisos(company_id);
alter table public.contrato_avisos enable row level security;
revoke all on public.contrato_avisos from public, anon, authenticated;

create or replace function public.contratos_avisar() returns int
language plpgsql security definer set search_path to 'public' as $$
declare g record; n int := 0; hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  for g in
    with fechas as (
      select c.company_id, c.id, c.local_id, c.titulo, f.clase, f.fecha, f.nota,
             case when f.fecha - hoy <= 7 then 7 when f.fecha - hoy <= 30 then 30 else 90 end as hito
        from contratos c
       cross join lateral (values
         ('preaviso', c.preaviso_limite, null::text),
         -- la fecha de salida o de prórroga no se repite si el contrato ya tiene su último día para avisar
         ('clave', case when c.prox_vencimiento is distinct from c.vencimiento
                         and not (c.preaviso_limite is not null and coalesce(c.prox_nota, 'Desistimiento') ~* '^(desistimiento|fin de la prórroga)')
                        then c.prox_vencimiento end, c.prox_nota),
         ('vencimiento', case when c.preaviso_limite is null then c.vencimiento end, null)
       ) f(clase, fecha, nota)
       where c.estado = 'vigente' and f.fecha between hoy and hoy + 90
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
      from members m where m.company_id = g.company_id and m.role = 'admin';
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.contratos_avisar() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('contratos-avisos', '0 7 * * *', 'select public.contratos_avisar()');
  end if;
end $$;
