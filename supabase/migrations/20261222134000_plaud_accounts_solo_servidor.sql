-- Los permisos de Plaud solo los usa el servidor (ya no había regla de lectura; se quita también el permiso de tabla).
revoke all on public.plaud_accounts from authenticated, anon;
