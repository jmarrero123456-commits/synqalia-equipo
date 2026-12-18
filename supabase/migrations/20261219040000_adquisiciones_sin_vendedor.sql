-- Adquisiciones · se retira la página del vendedor (19/12/2026, decisión de Jaime).
-- El vendedor no entra en Synqalia: «Pedir al vendedor» es un correo normal y el equipo registra a mano lo recibido.
-- Se quitan los enlaces privados y las funciones que los servían (no había ningún enlace creado).
drop function if exists public.adq_v_responder(text, bigint, text);
drop function if exists public.adq_v_adjuntar(text, bigint, text);
drop function if exists public.adq_v_avisar(public.adq_enlaces, text, text, text);
drop function if exists public.adq_v_ruta(text, bigint);
drop function if exists public.adq_v_ver(text);
drop function if exists public.adq_v_enlace(text);
drop function if exists public.adq_enlace_anular(bigint);
drop function if exists public.adq_enlace_crear(bigint, int);
drop function if exists public.adq_hash(text);
drop table if exists public.adq_enlaces;
