-- Fin del contrato de franquicia por etapa (informativo; carga inicial desde «Próximos vencimientos contratos Franquicias 2026-2027»).
alter table public.local_etapas
  add column if not exists inicio_contrato date,
  add column if not exists fin_contrato date,
  add column if not exists contrato_nota text;
