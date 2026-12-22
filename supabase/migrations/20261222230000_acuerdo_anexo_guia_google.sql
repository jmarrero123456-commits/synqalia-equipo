-- Guía de alta en Google (22/12/2026, validada por Jaime a las 21:11): última página del PDF del acuerdo de gestión
-- de la ficha de Google. Plantilla aparte (tipo anexo_gestion_google) que se edita en Acuerdos › Ajustes y plantillas.
-- {{email_alta}} = google_reglas.email_alta (lo edita el admin en Locations › Ajustes); vacío → «la dirección que te indique tu área manager».

alter table public.acuerdo_plantillas drop constraint if exists acuerdo_plantillas_tipo_check;
alter table public.acuerdo_plantillas add constraint acuerdo_plantillas_tipo_check
  check (tipo in ('plan_pago','bonificacion','gestion_google','anexo_gestion_google'));

insert into public.acuerdo_plantillas (company_id, tipo, version, titulo, cuerpo, activa, validada_por, validada_at)
select 'provalliance', 'anexo_gestion_google', 1, 'Guía de alta en Google', $t$# CÓMO DARNOS ACCESO A LA FICHA DE GOOGLE DE TU SALÓN

Tú sigues siendo el propietario de la ficha. Nosotros entramos como administradores para responder reseñas, mantener el horario y publicar novedades. Puedes quitarnos el acceso cuando quieras.

1. Entra en Google con la cuenta que administra la ficha de tu salón.

2. Busca el nombre de tu salón en Google o en Google Maps. Arriba te aparecerá tu Perfil de Empresa.

3. Pulsa los tres puntos verticales o «Más» y elige «Configuración del Perfil de Empresa».

4. Entra en «Personas y acceso».

5. Pulsa «Añadir» (el icono de una persona con +).

6. Escribe nuestra dirección: {{email_alta}}.

7. En «Acceso», elige «Administrador» (no Propietario).

8. Pulsa «Invitar».

9. Avisa a tu área manager. Aceptamos la invitación y en un día la ficha aparece como gestionada.

Si no ves la opción, seguramente tu cuenta no es la propietaria. Pídeselo a quien lo sea, o llama a tu área manager y lo hacemos contigo por teléfono.
$t$, true, 'j.marrero@correo-provalliance.es', now()
where not exists (select 1 from public.acuerdo_plantillas where company_id = 'provalliance' and tipo = 'anexo_gestion_google');
