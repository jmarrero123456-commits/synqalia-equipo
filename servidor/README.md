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

## Pendiente

- Escribir los pasos de cada informe de Maxneo tras el modo `descubrir`.
- Procesar en Synqalia cada tipo de informe (de `ingestas` a las tablas de ventas y estilistas).
- Pantalla en Synqalia para crear/dar de baja robots y ver las cargas (hoy por la función `ingesta`).
- Antes de activarlo: confirmar que el contrato de Maxneo no prohíbe el acceso automatizado.
