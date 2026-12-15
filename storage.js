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

/* Archivos de obra de Xima (presupuestos de subcontratas, facturas…). Bucket privado «obras»,
   ruta <empresa>/<proyecto>/<marca de tiempo>-<nombre>. Referencia «sq:obras/…»; se abren con enlace firmado que caduca.
   (Parte 4: además se copiarán a la carpeta del local en SharePoint; este módulo es el único sitio que cambia.) */
const OB_BUCKET = 'obras';
const OB_PREFIX = 'sq:' + OB_BUCKET + '/';
export const isObraRef = (v) => typeof v === 'string' && v.startsWith(OB_PREFIX);
export function obrasStorage(sb) {
  let emp = null;
  const empresa = async () => { if (!emp) { const { data, error } = await sb.rpc('app_empresa_actual'); if (error || !data) throw error || new Error('sin empresa'); emp = data; } return emp; };
  return {
    async upload(ximaId, file) {
      const path = `${await empresa()}/${safe(String(ximaId))}/${Date.now()}-${safe(file.name)}`;
      const { error } = await sb.storage.from(OB_BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (error) throw error;
      return OB_PREFIX + path;
    },
    async url(ref, seconds = 600) {
      const { data, error } = await sb.storage.from(OB_BUCKET).createSignedUrl(ref.slice(OB_PREFIX.length), seconds);
      if (error) throw error;
      return data.signedUrl;
    },
    async remove(ref) { if (isObraRef(ref)) await sb.storage.from(OB_BUCKET).remove([ref.slice(OB_PREFIX.length)]); },
  };
}
