// Servidor intermedio de @firma (StorageService + RetrieveService en uno) para firmar desde el móvil.
// Protocolo del Cliente móvil @firma / autoscript.js:
//   op=check            → «OK» (la web comprueba que el servicio responde)
//   op=put&v=..&id&dat  → guarda el dato (cifrado por la web o por la app) → «OK»
//   op=get&v=..&id      → devuelve el dato y lo borra; si no está, «ERR-06:=…» (la web sigue esperando)
// Solo Request/Response estándar: el mismo código sirve en Supabase (Deno) y en un servidor Node propio.
// La app del móvil no tiene sesión de synqalia, así que el servicio es público; por eso solo guarda datos cifrados
// (la clave no pasa por aquí), con un tamaño máximo, 2 minutos de vida y borrado al leer.

export interface AlmacenAfirma {
  put(id: string, dat: string): Promise<void>;
  get(id: string): Promise<string | null>;
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const MAX = 30 * 1024 * 1024;
const ERR: Record<string, string> = {
  '00': 'No se ha indicado código de operación',
  '01': 'Código de operación no soportado',
  '02': 'No se han proporcionado los datos de la operación',
  '05': 'No se ha proporcionado un identificador para los datos',
  '06': 'El identificador para los datos es inválido',
  '07': 'Los datos solicitados o enviados son inválidos',
  '18': 'No se ha podido enviar la firma generada a la Web de origen',
  '20': 'No se ha indicado la versión de la sintaxis de la operación',
};
const err = (n: string) => `ERR-${n}:=${ERR[n]}`;
const txt = (b: string, s = 200) => new Response(b, { status: s, headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

// Igual que el servicio oficial: parámetros «a=b&c=d» sin tocar (dat ya viene en base64 «url-safe»),
// y dat se decodifica como java.net.URLDecoder (+ → espacio, %xx).
function params(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of s.split('&')) { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i)] = p.slice(i + 1); }
  return out;
}
function urlDecode(s: string): string {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; }
}
const idOk = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id);

export async function manejarAfirma(req: Request, almacen: AlmacenAfirma): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url);
  let p = params(url.search.replace(/^\?/, ''));
  if (req.method === 'POST') {
    const len = Number(req.headers.get('content-length') || 0);
    if (len > MAX + 4096) return txt(err('07'));
    const body = await req.text();
    if (body.length > MAX + 4096) return txt(err('07'));
    p = { ...p, ...params(body) };
  } else if (req.method !== 'GET') return txt(err('01'), 405);

  const op = (p.op || '').toLowerCase();
  if (!op) return txt(err('00'));
  if (op === 'check') return txt('OK');
  if (!p.v) return txt(err('20'));
  const id = p.id;
  if (op === 'put') {
    if (!id) return txt(err('05'));
    if (!idOk(id)) return txt(err('06'));
    let dat = p.dat ? urlDecode(p.dat) : err('02'); // sin datos: se deja el error para quien lo recoja (como el oficial)
    if (dat.length > MAX) dat = err('07');
    try { await almacen.put(id, dat); } catch { return txt(err('18')); }
    return txt('OK');
  }
  if (op === 'get') {
    if (!id) return txt(err('05'));
    if (!idOk(id)) return txt(err('06'));
    let v: string | null = null;
    try { v = await almacen.get(id); } catch { v = null; }
    return txt(v == null ? err('06') : v);
  }
  return txt(err('01'));
}
