/* lib/storage de Equipo: TODO acceso a archivos de las fichas pasa por aquí.
   Hoy usa Supabase Storage (bucket privado «equipo»); mañana puede usar S3 cambiando solo este archivo.
   En la ficha se guarda una referencia «sq:equipo/<board>/<item>/<nombre>», nunca un enlace público.
   Para abrir se usa ver(ref): el visor pasa por la función «archivos» (permiso, límite, marca de agua y registro, archivos.js).
   url(ref) es solo para que la aplicación use el archivo por dentro (fotos, sellar una factura). */
import { urlInterna, borrar, verUrl } from './archivos.js?v=20261224sil';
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
    async url(ref) {
      return urlInterna(ref);
    },
    ver(ref, nombre) { return verUrl(ref, nombre); },
    async remove(ref) { if (isRef(ref)) await borrar(ref); },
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
    async url(ref) {
      return urlInterna(ref);
    },
    ver(ref, nombre) { return verUrl(ref, nombre); },
    async remove(ref) { if (isObraRef(ref)) await borrar(ref); },
  };
}

/* Archivos de Comunicaciones (adjuntos de comunicados, documentos a validar, peticiones).
   Bucket privado «comunicaciones», ruta <empresa>/<grupo>/<marca de tiempo>-<nombre> (las reglas del bucket
   comprueban empresa y acceso al grupo). Referencia «sq:comunicaciones/…»; se abren con enlace firmado que caduca. */
const CM_BUCKET = 'comunicaciones';
const CM_PREFIX = 'sq:' + CM_BUCKET + '/';
export const isComRef = (v) => typeof v === 'string' && v.startsWith(CM_PREFIX);
export function comStorage(sb) {
  return {
    async upload(company, spaceId, file) {
      const path = `${safe(String(company))}/${safe(String(spaceId))}/${Date.now()}-${safe(file.name)}`;
      const { error } = await sb.storage.from(CM_BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (error) throw error;
      return CM_PREFIX + path;
    },
    async url(ref) {
      if (!isComRef(ref)) throw new Error('referencia no válida');
      return urlInterna(ref);
    },
    ver(ref, nombre) { return verUrl(ref, nombre); },
  };
}

/* Fotos y archivos de la ficha del local (visitas). Bucket privado «red», ruta <empresa>/<local>/<marca>-<nombre>.
   Las reglas del bucket comprueban que quien sube o abre ve el local. Referencia «sq:red/…»; enlace firmado que caduca. */
const RED_BUCKET = 'red';
const RED_PREFIX = 'sq:' + RED_BUCKET + '/';
export const isRedRef = (v) => typeof v === 'string' && v.startsWith(RED_PREFIX);
export function redStorage(sb) {
  return {
    async upload(company, localId, file) {
      const path = `${safe(String(company))}/${+localId}/${Date.now()}-${safe(file.name)}`;
      const { error } = await sb.storage.from(RED_BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (error) throw error;
      return RED_PREFIX + path;
    },
    async url(ref) {
      if (!isRedRef(ref)) throw new Error('referencia no válida');
      return urlInterna(ref);
    },
    ver(ref, nombre) { return verUrl(ref, nombre); },
    async remove(ref) { if (isRedRef(ref)) await borrar(ref); },
  };
}

/* Nóminas de los trabajadores (datos personales). Bucket privado «nominas», ruta <empresa>/<dni>/<marca>-<nombre>.
   Solo el administrador sube y firma enlaces (reglas del bucket); el enlace caduca en 2 minutos.
   Para abrir una nómina se pasa antes por la función nomina_abrir(), que comprueba el permiso y deja constancia. */
const NM_BUCKET = 'nominas';
const NM_PREFIX = 'sq:' + NM_BUCKET + '/';
export const isNominaRef = (v) => typeof v === 'string' && v.startsWith(NM_PREFIX);
export function nominasStorage(sb) {
  return {
    async upload(company, dni, name, file) {
      const path = `${safe(String(company))}/${safe(String(dni))}/${safe(name)}`;
      const { error } = await sb.storage.from(NM_BUCKET).upload(path, file, { contentType: 'application/pdf', upsert: false });
      // misma ruta = mismo mes y mismo correo de RRHH: ya estaba subida
      if (error && !/exists|duplicate/i.test(error.message)) throw error;
      return NM_PREFIX + path;
    },
    async url(ref) {
      if (!isNominaRef(ref)) throw new Error('referencia no válida');
      return urlInterna(ref);
    },
    ver(ref, nombre) { return verUrl(ref, nombre); },
  };
}

/* Fotos para Google (fichas y publicaciones de Reseñas de Google). Bucket privado «google», ruta <empresa>/<marca>-<nombre>.
   Las sube marketing o el admin; a Google se le pasa un enlace firmado que caduca (lo firma la función google-gestion). */
const GG_BUCKET = 'google';
const GG_PREFIX = 'sq:' + GG_BUCKET + '/';
export const isGoogleRef = (v) => typeof v === 'string' && v.startsWith(GG_PREFIX);
export function googleStorage(sb) {
  return {
    async upload(company, file) {
      const path = `${safe(String(company))}/${Date.now()}-${safe(file.name)}`;
      const { error } = await sb.storage.from(GG_BUCKET).upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
      if (error) throw error;
      return GG_PREFIX + path;
    },
    async url(ref, seconds = 600) {
      if (!isGoogleRef(ref)) throw new Error('referencia no válida');
      const { data, error } = await sb.storage.from(GG_BUCKET).createSignedUrl(ref.slice(GG_PREFIX.length), seconds);
      if (error) throw error;
      return data.signedUrl;
    },
  };
}

/* Capturas y PDF del buzón de mejoras. Bucket privado «mejoras», ruta <empresa>/<persona>/<marca>-<nombre>.
   Solo se sube: para abrirlos se pasa por la función «archivos», que comprueba que la propuesta es suya o es el administrador. */
const MJ_BUCKET = 'mejoras';
export function mejorasStorage(sb) {
  return {
    async upload(file) {
      const [{ data: emp, error: e1 }, { data: s }] = await Promise.all([sb.rpc('app_empresa_actual'), sb.auth.getSession()]);
      if (e1 || !emp || !s?.session) throw e1 || new Error('Vuelve a entrar en Silaquia');
      const path = `${emp}/${s.session.user.id}/${Date.now()}-${safe(file.name)}`;
      const { error } = await sb.storage.from(MJ_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      return 'sq:' + MJ_BUCKET + '/' + path;
    },
  };
}

/* Portal del franquiciado: adjuntos de las peticiones y PDF de los comunicados. Bucket privado «portal». El equipo sube a
   <empresa>/m/<su id>/…; lo que manda un franquiciado (<empresa>/u/…) lo sube él por su portal. Leer: quien ve la petición. */
const PT_PREFIX = 'sq:portal/';
export const isPortalRef = (v) => typeof v === 'string' && v.startsWith(PT_PREFIX);
export function portalStorage(sb) {
  return {
    async upload(company, uid, file) {
      const path = `${safe(String(company))}/m/${uid}/${Date.now()}-${safe(file.name)}`;
      const { error } = await sb.storage.from('portal').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (error) throw error;
      return PT_PREFIX + path;
    },
    ver(ref, nombre) { return verUrl(ref, nombre); },
  };
}

/* Plantillas de la hoja de menú de cada marca (Cuenta de explotación). Bucket privado «plantillas», ruta <empresa>/<marca>-<nombre>.
   Las sube el administrador; se abren y se borran por la función «archivos». */
export function plantillasStorage(sb) {
  return {
    async upload(company, file) {
      const path = `${safe(String(company))}/${Date.now()}-${safe(file.name)}`;
      const { error } = await sb.storage.from('plantillas').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (error) throw error;
      return 'sq:plantillas/' + path;
    },
    async url(ref) { return urlInterna(ref); },
    async remove(ref) { if (String(ref || '').startsWith('sq:plantillas/')) await borrar(ref); },
  };
}
