-- Normas de la API de Perfil de Empresa de Google (22/12/2026, Jaime: «hacer lo que Google exige»): el contenido
-- de Google se guarda como mucho 30 días. google-resenas relee cada ficha entera cada 25 días (completa_at) y borra
-- texto y autor de las reseñas que Google no devuelve desde hace 30 días. Lo nuestro (respuestas, casos, temas) se queda.
alter table public.google_fichas add column if not exists completa_at timestamptz;
