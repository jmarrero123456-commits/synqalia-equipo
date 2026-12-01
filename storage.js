/* lib/storage de Equipo: TODO acceso a archivos de las fichas pasa por aquí.
   Hoy usa Supabase Storage (bucket privado «equipo»); mañana puede usar S3 cambiando solo este archivo.
   En la ficha se guarda una referencia «sq:equipo/<board>/<item>/<nombre>», nunca un enlace público.
   Para abrir se pide un enlace firmado que caduca. */
const BUCKET = 'equipo';
const PREFIX = 'sq:' + BUCKET + '/';
export const isRef = (v) => typeof v === 'string' && v.startsWith(PREFIX);
export const refName = (v) => decodeURIComponent(String(v).split('/').pop() || '').replace(/^\d+-/, '').replace(/_/g, ' ');
const safe = (n) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._()+-]+/g, '_').slice(-120) || 'archivo';
export function teamStorage(sb) {
  return {
    async upload(boardId, itemId, file) {
      const path = `${boardId}/${itemId}/${Date.now()}-${safe(file.name)}`;
      const { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (error) throw error;
      return PREFIX + path;
    },
    async url(ref, seconds = 600) {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(ref.slice(PREFIX.length), seconds);
      if (error) throw error;
      return data.signedUrl;
    },
    async remove(ref) { if (isRef(ref)) await sb.storage.from(BUCKET).remove([ref.slice(PREFIX.length)]); },
  };
}
