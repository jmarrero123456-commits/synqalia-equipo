-- Un área manager ve solo lo suyo (Jaime, 22/12/2026).
-- 1) Historial de cambios (activity): en los grupos de la red (Red, Franquicias, Salones propios) quien solo lleva
--    salones ve únicamente sus propios cambios. Obras (works), Expansión y el administrador siguen como estaban.
-- 2) «En manos de» de la deuda: solo de los salones cuya deuda puede ver (deuda_ve), no por estar en Franquicias.

drop policy if exists activity_read on public.activity;
create policy activity_read on public.activity for select using (
  public.can_space(public.board_space(board_id))
  and (
    lower(actor_email) = (select public.me_email())
    or (select public.is_admin())
    or (select public.can_space('works'))
    or (select public.can_space('expansion'))
    or public.board_space(board_id) not in ('agenda', 'franquicias', 'propios')
  )
);

drop policy if exists deuda_gestion_ver on public.deuda_gestion;
create policy deuda_gestion_ver on public.deuda_gestion for select using (
  company_id = (select public.app_empresa_actual())
  and ((select public.is_admin()) or exists (
    select 1 from public.deuda_salon d
     where d.company_id = deuda_gestion.company_id and d.codigo = deuda_gestion.tercero and public.deuda_ve(d.local_id)))
);

drop policy if exists deuda_gestion_local_ver on public.deuda_gestion_local;
create policy deuda_gestion_local_ver on public.deuda_gestion_local for select using (
  company_id = (select public.app_empresa_actual())
  and ((select public.is_admin()) or public.deuda_ve(local_id))
);
