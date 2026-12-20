# Servidor propio en la UE (robots de solo lectura)

Un servidor pequeño en la UE donde corren, de noche, robots que **leen** aplicaciones sin API (primero Maxneo) y
suben los informes a Synqalia. Synqalia los procesa después en segundo plano. El mismo servidor sirve para otros
proyectos: cada uno en su carpeta `/srv/<proyecto>` con su propio `docker compose`.

Nada aquí depende de Vercel ni de Supabase: es Ubuntu + Docker + systemd, y se puede mover a AWS (ECS/EC2) o a
cualquier otro proveedor copiando la carpeta y el `.env`.

## Seguridad

- **Solo lectura en Maxneo**: el navegador del robot bloquea toda petición que no sea de consulta (GET), salvo el
  inicio de sesión y los botones de exportar que se permitan uno a uno (`post_permitidos`). Además, el usuario de
  Maxneo del robot debe tener solo permiso de consulta.
- **Solo subida en Synqalia**: el robot tiene un token propio que solo sirve para subir archivos a un almacén privado
  (función `ingesta`). No puede leer ni cambiar ningún dato de Synqalia. Se da de baja desde Synqalia en un clic.
- **Secretos solo en `/srv/robots/.env`** (permisos 600), nunca en GitHub.
- **Servidor cerrado**: no se abre ningún puerto salvo SSH con clave (sin contraseñas ni root), cortafuegos,
  bloqueo de intentos fallidos y parches de seguridad automáticos.
- **Sin copias en el servidor**: los informes se borran del servidor tras subirlos.
- **Auditoría**: cada alta/baja de robot y cada archivo recibido queda en `audit_log` de Synqalia.

## Puesta en marcha (una sola vez)

1. **Contratar** un VPS en la UE (OVHcloud VPS-2, Ubuntu 24.04, centro de datos en Francia o Alemania).
2. **Clave SSH** en tu ordenador: `ssh-keygen -t ed25519` y copia el contenido de `~/.ssh/id_ed25519.pub`.
3. **Preparar el servidor**: entra con el usuario que te da OVH y ejecuta
   `curl -fsSL https://raw.githubusercontent.com/jmarrero123456-commits/synqalia-equipo/main/servidor/preparar.sh -o preparar.sh && sudo bash preparar.sh "<tu clave pública>"`.
   A partir de ahí entras con `ssh robots@<IP>`.
4. **Copiar los robots**: `git clone --depth 1 https://github.com/jmarrero123456-commits/synqalia-equipo /tmp/sq && cp -r /tmp/sq/servidor/robots/. /tmp/sq/servidor/systemd /srv/robots/`.
5. **Token del robot** en Synqalia (administrador): acción `nuevo_robot` de la función `ingesta`
   (`{ "accion": "nuevo_robot", "nombre": "Robot Maxneo", "origen": "maxneo" }`). El token sale una sola vez.
6. **Variables**: `cp .env.ejemplo .env && chmod 600 .env` y rellenar Maxneo y el token.
7. **Probar**: `docker compose build`, luego
   `docker compose run --rm maxneo node src/latido.js` (conexión con Synqalia) y
   `docker compose run --rm -e MODO=descubrir maxneo` (entra en Maxneo y guarda captura y menú en `datos/descubrir`).
8. **Programar**: `sudo cp systemd/robot-maxneo.* /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now robot-maxneo.timer`.

## Día a día

- Ver la última ejecución: `journalctl -u robot-maxneo -n 50`.
- Lanzar a mano: `sudo systemctl start robot-maxneo`.
- Recargar un mes concreto: `docker compose run --rm -e PERIODO=2026-11 maxneo`.
- Si Maxneo cambia sus pantallas, se ajustan los pasos en `maxneo-informes.json` (no hace falta tocar código).

## Dunasoft (salones de Canarias)

Nuevo Look, Llongueras y JLD Las Rotondas usan Dunasoft, no Maxneo. El robot `src/dunasoft.js` no usa navegador: llama a
la API JSON de la intranet de Dunasoft (solo consulta) y sube un JSON con las ventas del mes por salón, estilista y
familia (con el mismo periodo del año anterior), el stock de hoy y las salidas de producto de ayer. Synqalia lo carga al
momento (`dunasoft_cargar_servicio`): Equipo de salones y Stock de salones.

1. En Dunasoft, pedir un **usuario solo de consulta** para el robot y que la intranet vaya por **https** (hoy la clave
   viaja sin cifrar y en la propia dirección).
2. Token del robot: `{ "accion": "nuevo_robot", "nombre": "Robot Dunasoft", "origen": "dunasoft" }` en la función `ingesta`.
   Se guarda en `DUNASOFT_ROBOT_TOKEN` (cada robot tiene su token; el de Maxneo sigue en `SYNQALIA_ROBOT_TOKEN`).
3. Rellenar `DUNASOFT_URL`, `DUNASOFT_USUARIO` y `DUNASOFT_CLAVE`.
4. Probar: `docker compose run --rm -e FECHA=2026-12-18 dunasoft`. Recargar un mes: `-e MES=2026-11`.
5. Programar: `sudo cp systemd/robot-dunasoft.* /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now robot-dunasoft.timer`.

## Square (salones Mondame de Tenerife)

OMC! Añaza, La Laguna, Martiánez y Siam Mall cobran con Square. El robot `src/square.js` usa la **API oficial** de Square
con un permiso OAuth de **solo lectura** (pedidos, catálogo, citas, equipo y datos de la cuenta); no usa navegador ni la
contraseña de nadie. Sube un JSON con las ventas del mes por salón, estilista, familia y producto y Synqalia lo carga al
momento (`square_cargar_servicio`) en el Dashboard de salones.

La API no dice qué estilista hizo cada línea del ticket: el robot lo toma de la **cita** del cliente ese día en ese salón
(primero la cita con el mismo servicio). Lo que no casa queda «Sin asignar» (`extra.sin_cita` del salón). Para
comisiones exactas, al cierre de mes se puede releer el panel de Square con la sesión del dueño.

1. En https://developer.squareup.com (con la cuenta de Square de los salones) crear una aplicación «Synqalia robot».
   En **Producción › OAuth**, poner como dirección de retorno `https://app.synqalia.com/` y copiar el **Application ID**
   y el **Application secret** a `SQUARE_CLIENT_ID` y `SQUARE_CLIENT_SECRET`. No usar el «Access token» personal:
   da permiso total, también para cambiar y cobrar.
2. Autorizar una vez: `docker compose run --rm square node src/square-autorizar.js`. Abre la dirección que enseña,
   pulsa «Permitir», pega la dirección a la que vuelve y copia `SQUARE_REFRESH_TOKEN` al `.env`.
3. Token del robot: `{ "accion": "nuevo_robot", "nombre": "Robot Square", "origen": "square" }` en la función `ingesta`
   → `SQUARE_ROBOT_TOKEN`.
4. Probar: `docker compose run --rm -e FECHA=2026-12-18 square`. Recargar un mes: `-e MES=2026-11`.
5. Programar: `sudo cp systemd/robot-square.* /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now robot-square.timer`.
6. Quitar el permiso cuando se quiera: Square › Cuenta y configuración › Aplicaciones › Synqalia robot › Revocar.

## Pendiente

- Escribir los pasos de cada informe de Maxneo tras el modo `descubrir`.
- Procesar en Synqalia cada tipo de informe (de `ingestas` a las tablas de ventas y estilistas).
- Pantalla en Synqalia para crear/dar de baja robots y ver las cargas (hoy por la función `ingesta`).
- Antes de activarlo: confirmar que el contrato de Maxneo no prohíbe el acceso automatizado.
