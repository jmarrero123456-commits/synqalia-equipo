-- Acuerdos: el registro de evidencias de firma (acuerdo_eventos) solo admite altas.
-- Cada evento lleva la huella del anterior; además, nadie (ni el servidor) puede modificarlo ni borrarlo.
-- SQL estándar (trigger de PostgreSQL), portable a RDS.
create or replace function public.acuerdo_eventos_inmutable() returns trigger
language plpgsql as $$
begin
  raise exception 'acuerdo_eventos es un registro de evidencias: no se puede modificar ni borrar';
end $$;

drop trigger if exists acuerdo_eventos_inmutable on public.acuerdo_eventos;
create trigger acuerdo_eventos_inmutable before update or delete on public.acuerdo_eventos
  for each row execute function public.acuerdo_eventos_inmutable();
drop trigger if exists acuerdo_eventos_inmutable_trunc on public.acuerdo_eventos;
create trigger acuerdo_eventos_inmutable_trunc before truncate on public.acuerdo_eventos
  for each statement execute function public.acuerdo_eventos_inmutable();

-- Las cuotas, firmantes y acuerdos firmados no se borran: se anulan (acuerdo_anular), así el registro nunca queda huérfano.
