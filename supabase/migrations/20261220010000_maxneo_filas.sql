-- Tabla de paso de los CSV del correo diario de Maxneo (20/12/2026).
-- maxneo-correo guarda aquí, fila a fila y con las cabeceras tal cual, los adjuntos que no son stock ni catálogo
-- (venta, cobros, turnos, reservas, compras). Los cargadores de cada módulo (p. ej. Dashboard de salones → equipo_*)
-- leen de aquí con SQL y marcan el adjunto como 'procesado'. El bucket «maxneo» sigue siendo solo del servicio.
create table if not exists public.maxneo_filas (
  id bigserial primary key,
  company_id text not null,
  adjunto_id bigint not null references public.maxneo_adjuntos(id) on delete cascade,
  tipo text not null,
  fecha date,
  n int not null,
  fila jsonb not null,
  created_at timestamptz not null default now(),
  unique (adjunto_id, n)
);
create index if not exists maxneo_filas_tipo_idx on public.maxneo_filas(company_id, tipo, fecha);
alter table public.maxneo_filas enable row level security;
drop policy if exists maxneo_filas_ver on public.maxneo_filas;
create policy maxneo_filas_ver on public.maxneo_filas for select to authenticated
  using (company_id = (select app_empresa_actual()) and (select is_admin()));
revoke insert, update, delete on public.maxneo_filas from anon, authenticated;

-- Estado nuevo 'filas' (copiado a maxneo_filas, pendiente del cargador de su módulo).
alter table public.maxneo_adjuntos drop constraint if exists maxneo_adjuntos_estado_check;
alter table public.maxneo_adjuntos add constraint maxneo_adjuntos_estado_check
  check (estado in ('recibido', 'procesando', 'procesado', 'error', 'ignorado', 'filas'));
