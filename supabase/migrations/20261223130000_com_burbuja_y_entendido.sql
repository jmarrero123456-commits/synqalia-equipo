-- Burbuja de «Comunicaciones» en el menú lateral de Equipo: cuántas novedades tiene pendientes la persona en cada grupo.
-- com  = comunicados sin leer (o sin «Entendido»), encuestas y validaciones sin responder, y peticiones que esperan algo suyo.
-- chat = mensajes del chat del equipo que no ha leído. Solo lee; no cambia ningún dato.

create or replace function public.com_contadores()
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $$
  with yo as materialized (select me_email() mail, app_empresa_actual() emp, coalesce(is_admin(), false) adm),
  mios as materialized (
    select s.id from yo, spaces s
     where s.company_id = yo.emp
       and (yo.adm or exists (select 1 from space_members m where m.space_id = s.id and lower(m.email) = yo.mail))
  ),
  n as (
    select p.space_id, 1 com, 0 chat
      from yo, com_destinatarios d join com_publicaciones p on p.id = d.pub_id
     where lower(d.email) = yo.mail and p.company_id = yo.emp and p.estado = 'enviada' and lower(p.autor_email) <> yo.mail
       and case when p.tipo <> 'comunicado' then d.respondido_at is null
                when p.pide_entendido then d.entendido_at is null
                else d.leido_at is null end
    union all
    select x.space_id, 1, 0
      from yo, com_peticiones x
     where x.company_id = yo.emp
       and ((x.estado = 'pedida' and (yo.adm or yo.mail in (select com_aprobadores(x.circuito_id))))
         or (x.estado = 'aprobada' and lower(x.ejecutor_email) = yo.mail))
    union all
    select c.space_id, 0, 1
      from yo, chat_members me join chats c on c.id = me.chat_id
           join chat_messages m on m.chat_id = c.id and m.created_at > me.last_read_at
     where lower(me.email) = yo.mail and c.company_id = yo.emp and c.space_id is not null and lower(m.from_email) <> yo.mail
  )
  select coalesce(jsonb_object_agg(q.space_id, jsonb_build_object('com', q.com, 'chat', q.chat)), '{}'::jsonb)
    from (select mios.id space_id, coalesce(sum(n.com), 0) com, coalesce(sum(n.chat), 0) chat
            from mios left join n on n.space_id = mios.id group by mios.id) q
$$;
revoke all on function public.com_contadores() from public, anon;
grant execute on function public.com_contadores() to authenticated;

-- «Entendido» solo después de abrir el comunicado. Antes, confirmar sin haberlo abierto lo daba también por leído.
create or replace function public.com_entendido(p_id bigint)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_space text; v_leido timestamptz; v_ya timestamptz;
begin
  select p.space_id, d.leido_at, d.entendido_at into v_space, v_leido, v_ya
    from com_destinatarios d join com_publicaciones p on p.id = d.pub_id and p.company_id = d.company_id
   where d.pub_id = p_id and lower(d.email) = me_email() and d.company_id = app_empresa_actual()
     for update of d;
  if not found then raise exception 'No eres destinatario de este comunicado'; end if;
  if v_leido is null then raise exception 'Abre y lee el comunicado antes de marcar «Entendido»'; end if;
  if v_ya is not null then return; end if;
  update com_destinatarios set entendido_at = now()
   where pub_id = p_id and lower(email) = me_email() and company_id = app_empresa_actual();
  perform com_evento(v_space, 'publicacion', p_id, 'entendido');
end $$;
revoke all on function public.com_entendido(bigint) from public, anon;
grant execute on function public.com_entendido(bigint) to authenticated;
