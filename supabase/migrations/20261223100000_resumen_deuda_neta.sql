-- Resumen de Franquicias: la deuda resta los saldos a favor, igual que Deuda › Situación (23/12/2026).
-- Antes solo llegaban los salones con deuda y el total no coincidía. Volver a ejecutarla no cambia nada.
do $$
declare d text := pg_get_functiondef('public.franq_resumen()'::regprocedure);
  viejo text := '(d.deuda_neta > 0 or d.mas_180_neta > 0 or d.plan_vencido > 0)';
  nuevo text := '(d.deuda_neta <> 0 or d.mas_180_neta <> 0 or d.plan_vencido <> 0)';
begin
  if position(nuevo in d) > 0 then return; end if;
  if position(viejo in d) = 0 then raise exception 'La función franq_resumen ha cambiado: revisa la migración'; end if;
  execute replace(d, viejo, nuevo);
end $$;
