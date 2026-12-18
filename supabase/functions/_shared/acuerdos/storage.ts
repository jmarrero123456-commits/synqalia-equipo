// lib/storage del servidor para acuerdos: TODO acceso a los PDF de acuerdos pasa por aquí.
// Hoy usa Supabase Storage (cubo privado «acuerdos»); para S3 solo cambia este archivo (PutObject + URL prefirmada).
// Ruta: <empresa>/<id del acuerdo>/<tipo>-<marca de tiempo>.pdf (sin nombres ni correos, que acaban en los enlaces).
// Referencia guardada en la tabla: «sq:acuerdos/<ruta>». Descargas siempre con enlaces firmados que caducan.
import { clienteServicio } from '../auth.ts';

const BUCKET = 'acuerdos';
const PREFIX = `sq:${BUCKET}/`;

export const almacenAcuerdos = {
  async guardar(empresa: string, acuerdoId: number, tipo: string, bytes: Uint8Array): Promise<string> {
    const path = `${empresa}/${acuerdoId}/${tipo}-${Date.now()}.pdf`;
    const { error } = await clienteServicio().storage.from(BUCKET).upload(path, bytes, { contentType: 'application/pdf', upsert: false });
    if (error) throw new Error('almacen: ' + error.message);
    return PREFIX + path;
  },
  async leer(ref: string): Promise<Uint8Array> {
    if (!ref?.startsWith(PREFIX)) throw new Error('referencia no válida');
    const { data, error } = await clienteServicio().storage.from(BUCKET).download(ref.slice(PREFIX.length));
    if (error || !data) throw new Error('almacen: ' + (error?.message || 'sin datos'));
    return new Uint8Array(await data.arrayBuffer());
  },
  async enlace(ref: string, segundos = 600, descarga?: string): Promise<string> {
    if (!ref?.startsWith(PREFIX)) throw new Error('referencia no válida');
    const { data, error } = await clienteServicio().storage.from(BUCKET)
      .createSignedUrl(ref.slice(PREFIX.length), segundos, descarga ? { download: descarga } : undefined);
    if (error || !data) throw new Error('almacen: ' + (error?.message || 'sin enlace'));
    return data.signedUrl;
  },
};

export async function sha256Hex(bytes: Uint8Array | string): Promise<string> {
  const b = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  const h = await crypto.subtle.digest('SHA-256', b);
  return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, '0')).join('');
}
