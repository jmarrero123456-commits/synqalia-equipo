-- Works · facturas de la ficha de obra (18/12/2026, petición de Jaime).
-- 1) El presupuesto de proveedor lo acepta siempre el responsable (supervisor) de quien lo apunta.
-- 2) Quien tiene responsable (Olga) valida facturas y certificaciones mientras lo validado no pase del presupuesto
--    aceptado de la obra (presupuestos aceptados en la ficha o, si es mayor, el validado en Xima). Si se pasa, hace falta
--    un «visto bueno extraordinario» del responsable: se pide en la línea (vb_extra) y le llega un aviso.
-- La regla vive en SQL estándar (disparador), no solo en la pantalla. Quien no tiene responsable no tiene límite.
-- 3) Si la obra está enlazada con Xima, todo lo que pasa con sus facturas en la ficha de Works (alta, visto bueno,
--    envío y reenvío a financiero, reclamación, cambio de fecha de pago, baja) se apunta en el registro de la obra
--    (obra_registro), y se rellena lo que ya había.

create or replace function public.works_reg(p_xima text, p_company text, p_accion text, f jsonb, p_extra jsonb,
                                            p_actor text, p_at timestamptz) returns void
language sql security definer set search_path = public as $$
  insert into obra_registro (company_id, xima_id, accion, detalle, actor, created_at)
  select coalesce(p_company, public.app_empresa_actual()), p_xima, p_accion,
         jsonb_strip_nulls(jsonb_build_object('proveedor', f->>'proveedor', 'importe', nullif(f->>'importe', '')::numeric,
           'que', case coalesce(f->>'tipo', 'factura') when 'presupuesto' then 'Presupuesto' when 'certificacion' then 'Certificación' else 'Factura' end
                  || coalesce(' ' || nullif(f->>'concepto', ''), ''),
           'origen', 'ficha de Works')) || coalesce(p_extra, '{}'::jsonb),
         lower(coalesce(nullif(p_actor, ''), 'synqalia')), coalesce(p_at, now())
$$;
create or replace function public.works_fac_guarda() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor text := lower(coalesce(public.me_email(), ''));
  sup text; tipo_b text; nf jsonb; ofs jsonb; f jsonb; o jsonb; lim numeric; tot numeric;
  enlace text := './?z=equipo&item=' || new.id || '#board-' || new.board_id;
  ve text; vo text; xid text := nullif(new.data->>'xima_id', ''); comp text; e jsonb; i int; nold int;
begin
  if actor = '' or new.parent_id is not null then return new; end if;
  select settings->>'tipo' into tipo_b from boards where id = new.board_id;
  if coalesce(tipo_b, '') not in ('obras', 'mantenimiento', 'clima') then return new; end if;
  nf := coalesce(new.data->'facturas', '[]'::jsonb);
  ofs := case when tg_op = 'UPDATE' then coalesce(old.data->'facturas', '[]'::jsonb) else '[]'::jsonb end;
  if nf = ofs then return new; end if;
  if xid is not null then select company_id into comp from xima_docs where col = 'projects' and id = xid limit 1; end if;
  select lower(nullif(trim(supervisor), '')) into sup from members where lower(email) = actor limit 1;
  if sup = actor then sup := null; end if;

  select greatest(coalesce(sum((x->>'importe')::numeric) filter (where x->>'tipo' = 'presupuesto' and x->>'validada_at' is not null), 0),
                  coalesce(nullif(new.data->>'xima_presupuesto', '')::numeric, 0)),
         coalesce(sum((x->>'importe')::numeric) filter (where coalesce(x->>'tipo', 'factura') in ('factura', 'certificacion') and x->>'validada_at' is not null), 0)
    into lim, tot
    from jsonb_array_elements(nf) x;

  for f in select * from jsonb_array_elements(nf) loop
    o := null;
    select x into o from jsonb_array_elements(ofs) x where x->>'id' = f->>'id' limit 1;
    ve := f->'vb_extra'->>'estado'; vo := o->'vb_extra'->>'estado';
    -- el visto bueno extraordinario solo lo decide la persona a la que se pidió
    if ve is distinct from vo and ve in ('aprobada', 'rechazada') and lower(coalesce(f->'vb_extra'->>'a', '')) <> actor then
      raise exception 'El visto bueno extraordinario solo lo da %', public.obra_nombre(f->'vb_extra'->>'a');
    end if;
    if f->>'validada_at' is not null and o->>'validada_at' is null and sup is not null then
      if f->>'tipo' = 'presupuesto' and coalesce(ve, '') <> 'aprobada' then
        raise exception 'El presupuesto lo acepta tu responsable (%): usa «Pedir aceptación»', public.obra_nombre(sup);
      end if;
      if coalesce(f->>'tipo', 'factura') in ('factura', 'certificacion') and tot > lim and coalesce(ve, '') <> 'aprobada' then
        raise exception 'Con esta % lo validado (% €) pasa del presupuesto aceptado (% €): lo tiene que validar tu responsable (%)',
          case f->>'tipo' when 'certificacion' then 'certificación' else 'factura' end, round(tot, 2), round(lim, 2), public.obra_nombre(sup);
      end if;
    end if;
    -- registro de la obra en Xima
    if xid is not null then
      if o is null then perform public.works_reg(xid, comp, 'works.alta', f, jsonb_build_object('fecha_pago', f->>'fecha_pago'), actor, null); end if;
      if f->>'validada_at' is not null and o->>'validada_at' is null then
        perform public.works_reg(xid, comp, case when f->>'tipo' = 'presupuesto' then 'works.aceptado' else 'works.visto_bueno' end, f,
          jsonb_build_object('extraordinario', ve = 'aprobada'), actor, null);
      end if;
      if ve is distinct from vo and ve = 'pedida' then
        perform public.works_reg(xid, comp, 'works.vb_pedido', f, jsonb_build_object('aprobador_nombre', public.obra_nombre(f->'vb_extra'->>'a'), 'motivo', f->'vb_extra'->>'motivo'), actor, null);
      elsif ve is distinct from vo and ve = 'rechazada' then
        perform public.works_reg(xid, comp, 'works.vb_denegado', f, jsonb_build_object('nota', f->'vb_extra'->>'nota'), actor, null);
      end if;
      nold := coalesce(jsonb_array_length(o->'enviada'), 0);
      for i in nold .. coalesce(jsonb_array_length(f->'enviada'), 0) - 1 loop
        e := f->'enviada'->i;
        perform public.works_reg(xid, comp, case when i = 0 then 'works.enviada' else 'works.reenviada' end, f,
          jsonb_build_object('para', e->>'para', 'nota', nullif(e->>'nota', ''), 'manual', case when e ? 'draft' then null else true end), actor, null);
      end loop;
      nold := coalesce(jsonb_array_length(o->'reclamaciones'), 0);
      for i in nold .. coalesce(jsonb_array_length(f->'reclamaciones'), 0) - 1 loop
        e := f->'reclamaciones'->i;
        perform public.works_reg(xid, comp, 'works.reclamacion', f, jsonb_build_object('nota', nullif(e->>'nota', ''), 'comentario', e->>'quien'), actor, null);
      end loop;
      if o is not null and f->>'fecha_pago' is distinct from o->>'fecha_pago' and f->>'fecha_pago' is not null then
        perform public.works_reg(xid, comp, 'works.fecha_pago', f, jsonb_build_object('de', o->>'fecha_pago', 'a', f->>'fecha_pago'), actor, null);
      end if;
      if f->>'pagada_at' is not null and o->>'pagada_at' is null then
        perform public.works_reg(xid, comp, 'works.pagada', f, null, actor, null);
      end if;
    end if;
    -- avisos
    if ve is distinct from vo and ve = 'pedida' then
      perform public.aviso_crear(f->'vb_extra'->>'a', 'peticion',
        case f->>'tipo' when 'presupuesto' then 'Te piden aceptar un presupuesto de obra' else 'Te piden un visto bueno extraordinario' end,
        new.name || ' · ' || coalesce(f->>'proveedor', '') || ' · ' || coalesce(public.aviso_eur((f->>'importe')::numeric), '')
          || coalesce(' · ' || nullif(f->'vb_extra'->>'motivo', ''), ''),
        enlace, actor, new.id, new.board_id, null);
    elsif ve is distinct from vo and ve in ('aprobada', 'rechazada') then
      perform public.aviso_crear(f->'vb_extra'->>'por', 'decision',
        case when ve = 'aprobada' then 'Visto bueno extraordinario dado' else 'Visto bueno extraordinario denegado' end,
        new.name || ' · ' || coalesce(f->>'proveedor', '') || ' · ' || coalesce(public.aviso_eur((f->>'importe')::numeric), '')
          || coalesce(' · «' || nullif(f->'vb_extra'->>'nota', '') || '»', ''),
        enlace, actor, new.id, new.board_id, null);
    end if;
  end loop;
  -- líneas quitadas
  if xid is not null then
    for o in select x from jsonb_array_elements(ofs) x where not exists (select 1 from jsonb_array_elements(nf) y where y->>'id' = x->>'id') loop
      perform public.works_reg(xid, comp, 'works.baja', o, null, actor, null);
    end loop;
  end if;
  return new;
end $$;

drop trigger if exists works_fac_guarda on public.items;
create trigger works_fac_guarda before insert or update of data on public.items
  for each row execute function public.works_fac_guarda();

-- Relleno: lo que ya se hizo en las fichas de Works de obras enlazadas con Xima (con su fecha y su autor).
do $$
declare r record; f jsonb; e jsonb; i int; comp text;
begin
  for r in select id, data from items
            where nullif(data->>'xima_id', '') is not null and jsonb_typeof(data->'facturas') = 'array'
              and not exists (select 1 from obra_registro g where g.xima_id = items.data->>'xima_id' and g.accion like 'works.%') loop
    select company_id into comp from xima_docs where col = 'projects' and id = r.data->>'xima_id' limit 1;
    for f in select * from jsonb_array_elements(r.data->'facturas') loop
      perform public.works_reg(r.data->>'xima_id', comp, 'works.alta', f, jsonb_build_object('fecha_pago', f->>'fecha_pago'), f->>'creada_por', (f->>'creada_at')::timestamptz);
      if f->>'validada_at' is not null then
        perform public.works_reg(r.data->>'xima_id', comp, case when f->>'tipo' = 'presupuesto' then 'works.aceptado' else 'works.visto_bueno' end, f, null, f->>'validada_por', (f->>'validada_at')::timestamptz);
      end if;
      for i in 0 .. coalesce(jsonb_array_length(f->'enviada'), 0) - 1 loop
        e := f->'enviada'->i;
        perform public.works_reg(r.data->>'xima_id', comp, case when i = 0 then 'works.enviada' else 'works.reenviada' end, f,
          jsonb_build_object('nota', nullif(e->>'nota', ''), 'manual', true), e->>'por', (e->>'at')::timestamptz);
      end loop;
      for i in 0 .. coalesce(jsonb_array_length(f->'reclamaciones'), 0) - 1 loop
        e := f->'reclamaciones'->i;
        perform public.works_reg(r.data->>'xima_id', comp, 'works.reclamacion', f, jsonb_build_object('nota', nullif(e->>'nota', ''), 'comentario', e->>'quien'), e->>'por', (e->>'at')::timestamptz);
      end loop;
      if f->>'pagada_at' is not null then
        perform public.works_reg(r.data->>'xima_id', comp, 'works.pagada', f, null, f->>'pagada_por', (f->>'pagada_at')::timestamptz);
      end if;
    end loop;
  end loop;
end $$;
