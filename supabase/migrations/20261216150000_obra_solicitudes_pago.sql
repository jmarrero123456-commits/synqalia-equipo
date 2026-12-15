-- Xima · Control de obra (fase 2, parte 3): solicitud de pago a financiero — 16/12/2026
-- Con la subcontrata aprobada, Obras prepara la solicitud de pago: acuerdo de pago (forma, plazos, retención) y un
-- borrador en Outlook para facturas@ con los PDF adjuntos, que se envía desde Outlook. Cada paso queda en obra_registro
-- y en audit_log. «Reenviar» prepara otro borrador (recordatorio): cuenta como reclamación de pago.
-- PostgreSQL estándar. company_id + RLS; los cambios solo por funciones (security definer) que comprueban empresa y permiso.

create table if not exists public.obra_solicitudes_pago (
  id             bigint generated always as identity primary key,
  company_id     text not null default public.app_empresa_actual(),
  xima_id        text not null,
  subcontrata_id bigint references public.obra_subcontratas(id) on delete set null,
  capitulo       text,
  proveedor      text not null,
  importe        numeric(14,2) not null default 0,   -- sin IVA, lo aprobado
  acuerdo        jsonb not null default '{}'::jsonb, -- {forma, plazos:[{importe, pct, fecha, medio}], retencion_pct, notas}
  para           text not null,
  cc             text,
  asunto         text not null,
  adjuntos       text[] not null default '{}',       -- referencias de lib/storage (sq:obras/…)
  estado         text not null default 'preparada' check (estado in ('preparada', 'en_outlook', 'enviada')),
  envios         jsonb not null default '[]'::jsonb, -- [{tipo: solicitud|reenvio, draft, weblink, creado, enviado, por}]
  enviada_at     timestamptz,
  created_by     text default public.app_usuario_actual(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists obra_pago_proyecto_idx on public.obra_solicitudes_pago (company_id, xima_id);

alter table public.obra_solicitudes_pago enable row level security;
drop policy if exists obra_pago_ver on public.obra_solicitudes_pago;
create policy obra_pago_ver on public.obra_solicitudes_pago for select
  using (company_id = public.app_empresa_actual() and public.xima_puede());
grant select on public.obra_solicitudes_pago to authenticated;

-- ---------- apuntar en el registro de la obra y en auditoría ----------
create or replace function public.obra_pago_apuntar(s public.obra_solicitudes_pago, p_accion text, p_extra jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  d := jsonb_build_object('solicitud', s.id, 'subcontrata', s.subcontrata_id, 'capitulo', s.capitulo, 'proveedor', s.proveedor,
                          'importe', s.importe, 'forma', s.acuerdo->>'forma', 'para', s.para) || coalesce(p_extra, '{}'::jsonb);
  insert into obra_registro (company_id, xima_id, accion, detalle, actor)
  values (s.company_id, s.xima_id, p_accion, d, public.app_usuario_actual());
  insert into audit_log (company_id, owner, accion, detalle)
  values (s.company_id, auth.uid(), 'obra.' || p_accion, d || jsonb_build_object('xima_id', s.xima_id, 'por', public.app_usuario_actual()));
end $$;
revoke execute on function public.obra_pago_apuntar(public.obra_solicitudes_pago, text, jsonb) from public, anon, authenticated;

-- ---------- crear la solicitud (solo de una subcontrata aprobada) ----------
create or replace function public.obra_pago_crear(p_sub bigint, p_acuerdo jsonb, p_para text, p_cc text, p_asunto text, p_adjuntos text[])
returns bigint language plpgsql security definer set search_path = public as $$
declare r obra_subcontratas; s obra_solicitudes_pago; emp text := public.app_empresa_actual();
begin
  if not public.xima_puede() then raise exception 'Sin permiso de Xima'; end if;
  select * into r from obra_subcontratas where id = p_sub and company_id = emp;
  if not found then raise exception 'Subcontrata no encontrada'; end if;
  if r.estado <> 'aprobada' then raise exception 'La subcontrata aún no está aprobada'; end if;
  if coalesce(trim(p_para), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+' then raise exception 'Falta el correo de financiero'; end if;
  if exists (select 1 from unnest(coalesce(p_adjuntos, '{}')) a where a not like 'sq:obras/' || emp || '/' || r.xima_id || '/%') then
    raise exception 'Adjunto no válido';
  end if;
  insert into obra_solicitudes_pago (company_id, xima_id, subcontrata_id, capitulo, proveedor, importe, acuerdo, para, cc, asunto, adjuntos)
  values (emp, r.xima_id, r.id, r.capitulo, r.proveedor, r.importe, coalesce(p_acuerdo, '{}'::jsonb), trim(p_para), nullif(trim(p_cc), ''),
          coalesce(nullif(trim(p_asunto), ''), 'Solicitud de pago · ' || r.proveedor), coalesce(p_adjuntos, '{}'))
  returning * into s;
  perform public.obra_pago_apuntar(s, 'pago.solicitud', jsonb_build_object('acuerdo', s.acuerdo));
  return s.id;
end $$;

-- ---------- borrador preparado en Outlook (solicitud o reenvío) ----------
create or replace function public.obra_pago_borrador(p_id bigint, p_tipo text, p_draft text, p_weblink text)
returns void language plpgsql security definer set search_path = public as $$
declare s obra_solicitudes_pago;
begin
  if not public.xima_puede() then raise exception 'Sin permiso de Xima'; end if;
  if p_tipo not in ('solicitud', 'reenvio') then raise exception 'Tipo no válido'; end if;
  update obra_solicitudes_pago
     set envios = envios || jsonb_build_array(jsonb_build_object('tipo', p_tipo, 'draft', p_draft, 'weblink', p_weblink,
                                                                'creado', now(), 'por', public.app_usuario_actual())),
         estado = case when estado = 'preparada' then 'en_outlook' else estado end,
         updated_at = now()
   where id = p_id and company_id = public.app_empresa_actual()
  returning * into s;
  if not found then raise exception 'Solicitud no encontrada'; end if;
  perform public.obra_pago_apuntar(s, case p_tipo when 'reenvio' then 'pago.reenvio_preparado' else 'pago.borrador' end);
end $$;

-- ---------- enviada (Outlook la detecta en Enviados, o se marca a mano si se envió por otro medio) ----------
create or replace function public.obra_pago_enviado(p_id bigint, p_draft text, p_fecha timestamptz, p_tipo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare s obra_solicitudes_pago; e jsonb; i int; tipo text; out jsonb := '[]'::jsonb; hecho boolean := false;
begin
  if not public.xima_puede() then raise exception 'Sin permiso de Xima'; end if;
  select * into s from obra_solicitudes_pago where id = p_id and company_id = public.app_empresa_actual() for update;
  if not found then raise exception 'Solicitud no encontrada'; end if;
  for i in 0 .. jsonb_array_length(s.envios) - 1 loop
    e := s.envios -> i;
    if not hecho and p_draft is not null and e->>'draft' = p_draft then
      if e ? 'enviado' then return; end if;            -- ya estaba apuntada
      e := e || jsonb_build_object('enviado', coalesce(p_fecha, now()));
      tipo := e->>'tipo'; hecho := true;
    end if;
    out := out || jsonb_build_array(e);
  end loop;
  if not hecho then                                    -- enviada sin borrador de Outlook (p. ej. desde otro correo)
    tipo := case when p_tipo = 'reenvio' or s.estado = 'enviada' then 'reenvio' else 'solicitud' end;
    out := out || jsonb_build_array(jsonb_build_object('tipo', tipo, 'enviado', coalesce(p_fecha, now()), 'manual', true,
                                                       'por', public.app_usuario_actual()));
  end if;
  update obra_solicitudes_pago
     set envios = out, estado = 'enviada', enviada_at = coalesce(enviada_at, coalesce(p_fecha, now())), updated_at = now()
   where id = s.id
  returning * into s;
  perform public.obra_pago_apuntar(s, case tipo when 'reenvio' then 'pago.reenviada' else 'pago.enviada' end,
                                   jsonb_build_object('fecha', coalesce(p_fecha, now()), 'manual', p_draft is null));
end $$;

grant execute on function public.obra_pago_crear(bigint, jsonb, text, text, text, text[]) to authenticated;
grant execute on function public.obra_pago_borrador(bigint, text, text, text) to authenticated;
grant execute on function public.obra_pago_enviado(bigint, text, timestamptz, text) to authenticated;
