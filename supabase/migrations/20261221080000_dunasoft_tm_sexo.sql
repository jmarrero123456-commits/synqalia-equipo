-- Dunasoft · ticket medio mujer / hombre por estilista (21/12/2026, Jaime no lo veía en el Dashboard de salones).
-- El robot manda tm_m / tm_h (sin IGIC) por estilista y aquí se guardan en extra, como los de Maxneo.
create or replace function public.dunasoft_tickets_aplicar(v_co text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_s int := 0; n_p int := 0; x int; m jsonb;
begin
  for m in select * from jsonb_array_elements(coalesce(p->'meses', '[]')) loop
    update equipo_salon_mes s set
        tickets = nullif(t->>'tickets', '')::int,
        tickets_py = nullif(t->'py'->>'tickets', '')::int,
        extra = coalesce(s.extra, '{}'::jsonb) || jsonb_build_object('tickets', t - 'centro')
      from jsonb_array_elements(coalesce(m->'tickets', '[]')) t
     where s.company_id = v_co and s.mx_shop = 'dn-' || (t->>'centro') and s.mes = (m->>'mes')::date;
    get diagnostics x = row_count; n_s := n_s + x;

    update equipo_prof_mes f set
        tickets = nullif(t->>'tickets', '')::int,
        tickets_producto = nullif(t->>'tickets_producto', '')::int,
        tickets_mujer = nullif(t->>'tickets_mujer', '')::int,
        tickets_hombre = nullif(t->>'tickets_hombre', '')::int,
        horas = nullif(t->>'horas', '')::numeric,
        horas_ocupadas = nullif(t->>'horas_ocupadas', '')::numeric,
        ocupacion = case when (t->>'horas')::numeric > 0 then round(100 * (t->>'horas_ocupadas')::numeric / (t->>'horas')::numeric, 2) end,
        tickets_py = nullif(t->'py'->>'tickets', '')::int,
        tickets_producto_py = nullif(t->'py'->>'tickets_producto', '')::int,
        horas_py = nullif(t->'py'->>'horas', '')::numeric,
        horas_ocupadas_py = nullif(t->'py'->>'horas_ocupadas', '')::numeric,
        ocupacion_py = case when (t->'py'->>'horas')::numeric > 0
                            then round(100 * (t->'py'->>'horas_ocupadas')::numeric / (t->'py'->>'horas')::numeric, 2) end,
        extra = coalesce(f.extra, '{}'::jsonb) || jsonb_build_object('tickets_servicio', t->'tickets_servicio', 'sin_igic', t->'sin_igic',
                  'dias', t->'dias', 'tickets_py_detalle', t->'py',
                  'tm_m', t->'tm_m', 'tm_h', t->'tm_h', 'tm_m_py', t->'py'->'tm_m', 'tm_h_py', t->'py'->'tm_h')
      from jsonb_array_elements(coalesce(m->'prof_tickets', '[]')) t
     where f.company_id = v_co and f.mx_shop = 'dn-' || (t->>'centro') and f.mes = (m->>'mes')::date
       and f.prof_id = 'dn-' || (t->>'centro') || '-' || (t->>'codigo');
    get diagnostics x = row_count; n_p := n_p + x;
  end loop;
  return jsonb_build_object('salones', n_s, 'profesionales', n_p);
end $$;
revoke all on function public.dunasoft_tickets_aplicar(text, jsonb) from public, anon, authenticated;
