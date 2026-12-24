-- Buzón de mejoras: reabrir una mejora hecha que no quedó bien (23/12/2026)
-- La reabre quien la pidió (o el administrador), siempre explicando qué falla. Vuelve a «En desarrollo» y avisa a la otra parte.
-- Portable: PostgreSQL estándar. Solo añade una función: no cambia datos existentes.
create or replace function public.mejora_reabrir(p_id bigint, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare co text := app_empresa_actual(); yo text := me_email(); m mejoras; propia boolean; tx text := left(mejora_limpio(p_texto), 4000);
begin
  if not mejora_acceso() then raise exception 'El buzón de mejoras todavía no está abierto' using errcode = '42501'; end if;
  select * into m from mejoras where id = p_id and company_id = co for update;
  propia := m.email = yo;
  if m.id is null or not coalesce(propia, false) and not is_admin() then raise exception 'No existe esta propuesta' using errcode = '42501'; end if;
  if not propia then perform mejora_exige_dev(); end if;
  if m.estado <> 'publicada' then raise exception 'Solo se puede reabrir una mejora que está hecha. Vuelve a abrirla.'; end if;
  if tx is null then raise exception 'Cuenta qué no ha quedado bien'; end if;
  if (select count(*) from mejora_mensajes where mejora_id = p_id and not de_dev and created_at > now() - interval '1 day') >= 30 then raise exception 'Demasiados mensajes hoy'; end if;
  insert into mejora_mensajes(company_id, mejora_id, de_dev, email, accion, texto) values (co, p_id, not propia, yo, 'reabrir', tx);
  update mejoras set estado = 'desarrollo', dev_leido = not propia, sol_leido = propia, updated_at = now() where id = p_id;
  perform mejora_registro(p_id, 'reabrir', jsonb_build_object('antes', m.estado, 'despues', 'desarrollo'));
end $$;
revoke all on function public.mejora_reabrir(bigint, text) from public, anon;
grant execute on function public.mejora_reabrir(bigint, text) to authenticated;
