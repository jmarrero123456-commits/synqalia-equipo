// Cliente de la función «ingesta» de Synqalia. El robot solo puede subir archivos y avisar de que están listos.
// Variables: SYNQALIA_INGESTA_URL (https://<proyecto>.supabase.co/functions/v1/ingesta) y SYNQALIA_ROBOT_TOKEN.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

function config() {
  const url = process.env.SYNQALIA_INGESTA_URL, token = process.env.SYNQALIA_ROBOT_TOKEN;
  if (!url || !token) throw new Error('Faltan SYNQALIA_INGESTA_URL o SYNQALIA_ROBOT_TOKEN en las variables de entorno');
  return { url, token };
}

async function llamar(accion, cuerpo = {}) {
  const { url, token } = config();
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-robot-token': token },
    body: JSON.stringify({ accion, ...cuerpo }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Synqalia (${accion}): ${j.error || r.status}`);
  return j;
}

export const latido = () => llamar('latido');

// Sube un archivo como ingesta. Devuelve { id, duplicada }.
export async function subirArchivo(ruta, { tipo, periodo }) {
  const datos = await readFile(ruta);
  const sha256 = createHash('sha256').update(datos).digest('hex');
  const nombre = basename(ruta);
  const s = await llamar('subida', { tipo, periodo, nombre, tamano: datos.length, sha256 });
  if (s.duplicada) return { id: s.id, duplicada: true };
  const fd = new FormData();
  fd.append('cacheControl', '3600');
  fd.append('', new Blob([datos]), nombre);
  const up = await fetch(s.url, { method: 'PUT', body: fd, headers: { 'x-upsert': 'false' } });
  if (!up.ok) throw new Error(`No se pudo subir ${nombre} (${up.status})`);
  await llamar('listo', { id: s.id });
  return { id: s.id, duplicada: false };
}
