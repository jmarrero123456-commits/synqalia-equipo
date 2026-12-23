-- Buzón de mejoras: recordar a quien pidió una mejora que conteste o que la pruebe (23/12/2026)
-- Solo el administrador, y solo mientras se espera a la persona. Le vuelve a salir como novedad. No cambia el estado.
-- Portable: PostgreSQL estándar. Solo añade una función.
create or replace function public.mejora_recordar(p_id bigint, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare co text := mejora_exige_dev(); m mejoras; e text; tx text := left(mejora_limpio(p_texto), 4000);
begin
  select * into m from mejoras where id = p_id and company_id = co for update;
  if not found then raise exception 'No existe esta propuesta' using errcode = '42501'; end if;
  e := case when m.estado = 'unida' then (select p.estado from mejoras p where p.id = m.unida_a) else m.estado end;
  if m.conforme_at is not null or not (m.estado = 'aclarar' or e = 'publicada') then raise exception 'Esta mejora ya no espera a la persona. Vuelve a abrirla.'; end if;
  if tx is null then raise exception 'Escribe algo'; end if;
  insert into mejora_mensajes(company_id, mejora_id, de_dev, email, accion, texto) values (co, p_id, true, me_email(), 'recordar', tx);
  update mejoras set sol_leido = false, updated_at = now() where id = p_id;
  perform mejora_registro(p_id, 'recordar');
end $$;
revoke all on function public.mejora_recordar(bigint, text) from public, anon;
grant execute on function public.mejora_recordar(bigint, text) to authenticated;
