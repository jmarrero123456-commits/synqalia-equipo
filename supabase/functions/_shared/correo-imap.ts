// lib/correo-imap: buzones de cualquier proveedor por IMAP (leer y ordenar) y SMTP (enviar). Módulo portable: funciona igual
// en Deno (Supabase) y en Node (servidor propio); no sabe nada de la base de datos ni de sesiones, eso va en quien lo llama.
// No guarda nada: cada operación va en directo contra el buzón. Devuelve la misma forma de datos que «buzon» y «gmail».
//
// Identificadores hacia la web: «i~<idBuzón>~<resto>», donde <resto> es
//   INBOX o f<carpeta>                      carpetas          (carpeta en base64url)
//   m<carpeta>.<uidvalidity>.<uid>          mensajes
//   c<Message-ID raíz>.<carpeta>            conversaciones    (por References / In-Reply-To)
import { Buffer } from 'node:buffer';
import { ImapFlow } from 'npm:imapflow@2.15.1';
import nodemailer from 'npm:nodemailer@10.6.11';
import { escH, htmlATexto, htmlSinCita, limpiarHtml, textoAHtml, textoSinCita } from './correo-texto.ts';

export interface Servidor { host: string; ip?: string; puerto: number }
export interface Identidad { email: string; nombre: string }
export interface Buzon {
  id: string; email: string; nombre: string; usuario: string; clave: string;
  imap: Servidor; smtp: Servidor; alias: Identidad[]; firma?: string; color?: string | null;
}
// deno-lint-ignore no-explicit-any
type Any = any;
export interface Adjunto { nombre: string; tipo: string; b64: string; inline?: boolean; cid?: string }

export class ErrorBuzon extends Error {
  constructor(m: string, public motivo: 'clave' | 'conexion' | 'dato' = 'dato') { super(m); }
}

const MAX_ADJUNTOS = 10 * 1024 * 1024; // lo que se envía de una vez
const MAX_BAJADA = 12 * 1024 * 1024;
const PAGINA = 40;

/* ---------- conexión ---------- */
const opcionesTls = (s: Servidor, ca?: string) => ({ host: s.ip || s.host, port: s.puerto, servername: s.host, ca });
let _ca: string | undefined; // solo para pruebas con un servidor local: autoridad propia, nunca «aceptar cualquiera»
export const usarAutoridad = (pem?: string) => { _ca = pem; };

export function identidades(b: Buzon): Identidad[] {
  return [{ email: b.email, nombre: b.nombre }, ...b.alias];
}
function nuevo(b: Buzon): Any {
  const s = opcionesTls(b.imap);
  const c = new ImapFlow({
    host: s.host, port: s.port, secure: true, servername: s.servername, logger: false, disableAutoIdle: true,
    auth: { user: b.usuario, pass: b.clave }, tls: { servername: s.servername, minVersion: 'TLSv1.2', ...(_ca ? { ca: _ca } : {}) },
    connectionTimeout: 12000, greetingTimeout: 12000, socketTimeout: 60000,
  } as Any);
  c.on('error', () => { /* el fallo llega también por la operación en curso */ });
  return c;
}
function traducir(e: Any, que: 'entrada' | 'salida'): ErrorBuzon {
  if (e instanceof ErrorBuzon) return e;
  if (e?.authenticationFailed || e?.code === 'EAUTH') return new ErrorBuzon('El proveedor no acepta la dirección o la contraseña de este buzón.', 'clave');
  const t = `${e?.code || ''} ${e?.message || ''}`;
  if (/CERT|certificate|self.signed|altname/i.test(t)) return new ErrorBuzon(`El certificado del servidor de ${que} no es válido, así que no se envía la contraseña. Revisa el nombre del servidor.`, 'conexion');
  if (/TIMEOUT|ECONN|ENOTFOUND|EHOST|ENET|ESOCKET|EDNS|NoConnection|closed|timed? ?out/i.test(t)) return new ErrorBuzon(`El servidor de ${que} del proveedor no responde. Prueba otra vez en un momento.`, 'conexion');
  return new ErrorBuzon(String(e?.responseText || e?.response || e?.message || 'Error del servidor de correo').slice(0, 200), 'conexion');
}

// La conexión se queda abierta unos segundos: abrir una lista y sus primeros correos no obliga a entrar una vez por cada uno.
const libres = new Map<string, { c: Any; reloj: Any }[]>();
const llave = (b: Buzon) => `${b.id}|${b.imap.host}|${b.usuario}|${b.clave}`;
export async function conBuzon<T>(b: Buzon, fn: (c: Any) => Promise<T>): Promise<T> {
  const k = llave(b);
  let c: Any = null;
  for (let l = libres.get(k)?.pop(); l; l = libres.get(k)?.pop()) {
    clearTimeout(l.reloj);
    if (l.c.usable && await Promise.race([l.c.noop().then(() => l!.c.usable, () => false), new Promise((r) => setTimeout(() => r(false), 2500))])) { c = l.c; break; }
    try { l.c.close(); } catch { /* ya cerrada */ }
  }
  let bien = false;
  try {
    if (!c) { c = nuevo(b); await c.connect(); }
    const r = await fn(c);
    bien = true;
    return r;
  } catch (e) { throw traducir(e, 'entrada'); } finally {
    if (bien && c.usable) {
      const l = { c, reloj: setTimeout(() => {
        const xs = libres.get(k) || []; const i = xs.indexOf(l); if (i >= 0) xs.splice(i, 1); if (!xs.length) libres.delete(k);
        c.logout().catch(() => { try { c.close(); } catch { /* ya cerrada */ } });
      }, 15000) };
      libres.set(k, [...(libres.get(k) || []), l]);
    } else { try { c?.close(); } catch { /* ya cerrada */ } }
  }
}
export function cerrarBuzones(): void {
  for (const xs of libres.values()) for (const l of xs) { clearTimeout(l.reloj); try { l.c.close(); } catch { /* ya cerrada */ } }
  libres.clear();
}
async function enCarpeta<T>(c: Any, path: string, fn: () => Promise<T>, soloLeer = false): Promise<T> {
  let lock: Any;
  try { lock = await c.getMailboxLock(path, { readOnly: soloLeer }); } catch (e) {
    if ((e as Any)?.mailboxMissing || /NONEXISTENT|TRYCREATE/i.test(String((e as Any)?.serverResponseCode || ''))) throw new ErrorBuzon('Esa carpeta ya no existe');
    throw e;
  }
  try { return await fn(); } finally { lock.release(); }
}
function smtp(b: Buzon): Any {
  const s = opcionesTls(b.smtp);
  return nodemailer.createTransport({
    host: s.host, port: s.port, secure: b.smtp.puerto !== 587, requireTLS: true,
    auth: { user: b.usuario, pass: b.clave }, tls: { servername: s.servername, minVersion: 'TLSv1.2', ...(_ca ? { ca: _ca } : {}) },
    connectionTimeout: 12000, greetingTimeout: 12000, socketTimeout: 60000,
  } as Any);
}
// Comprueba entrada y salida con la contraseña, sin enviar ningún correo.
export async function comprobar(b: Buzon): Promise<void> {
  await conBuzon(b, async () => null);
  const t = smtp(b);
  try { await t.verify(); } catch (e) { throw traducir(e, 'salida'); } finally { t.close(); }
}

/* ---------- identificadores ---------- */
const b64u = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const deB64u = (s: string) => Buffer.from(s, 'base64url').toString('utf8');
export function partirRef(v: unknown): { buzon: string; id: string } | null {
  const m = /^i~([0-9a-f-]{36})~(.+)$/i.exec(String(v || ''));
  return m ? { buzon: m[1], id: m[2] } : null;
}
const PFX = (b: Buzon, id: string) => `i~${b.id}~${id}`;
const idDe = (b: Buzon, v: unknown): string => {
  const r = partirRef(v);
  if (!r || r.buzon !== b.id) throw new ErrorBuzon('Referencia de correo no válida');
  return r.id;
};
const refCarpeta = (b: Buzon, path: string) => PFX(b, path.toUpperCase() === 'INBOX' ? 'INBOX' : 'f' + b64u(path));
const pathDe = (b: Buzon, v: unknown): string => {
  const id = idDe(b, v);
  if (id === 'INBOX') return 'INBOX';
  if (!/^f[\w-]+$/.test(id)) throw new ErrorBuzon('Carpeta no válida');
  return deB64u(id.slice(1));
};
const refMsg = (b: Buzon, path: string, uidv: Any, uid: number) => PFX(b, `m${b64u(path)}.${uidv}.${uid}`);
const msgDe = (b: Buzon, v: unknown): { path: string; uidv: string; uid: number } => {
  const m = /^m([\w-]+)\.(\d+)\.(\d+)$/.exec(idDe(b, v));
  if (!m) throw new ErrorBuzon('Referencia de correo no válida');
  return { path: deB64u(m[1]), uidv: m[2], uid: Number(m[3]) };
};
const YA_NO = 'Ese correo ya no está ahí (quizá se movió o se borró)';
const mismaCarpeta = (c: Any, uidv: string) => { if (String(c.mailbox?.uidValidity) !== uidv) throw new ErrorBuzon(YA_NO); };

/* ---------- carpetas ---------- */
const USO: Record<string, [string, string, number]> = {
  '\\Inbox': ['inbox', 'Recibidos', 0], '\\Sent': ['sentitems', 'Enviados', 1], '\\Drafts': ['drafts', 'Borradores', 2],
  '\\Archive': ['archive', 'Archivo', 3], '\\Junk': ['junkemail', 'Spam', 4], '\\Trash': ['deleteditems', 'Papelera', 5],
};
async function listar(c: Any, estado = false): Promise<Any[]> {
  const xs = await c.list(estado ? { statusQuery: { messages: true, unseen: true } } : undefined);
  return xs.filter((f: Any) => !f.flags?.has?.('\\Noselect') && !f.flags?.has?.('\\NonExistent'))
    .map((f: Any) => ({ ...f, uso: f.path.toUpperCase() === 'INBOX' ? '\\Inbox' : USO[f.specialUse] ? f.specialUse : null }));
}
async function porUso(c: Any, uso: string, crear?: string): Promise<string | null> {
  const f = (await listar(c)).find((x) => x.uso === uso);
  if (f) return f.path;
  return crear ? (await c.mailboxCreate(crear)).path : null;
}
export async function carpetas(b: Buzon) {
  return await conBuzon(b, async (c) => {
    const xs = await listar(c, true);
    const sin = new Set(['\\Sent', '\\Drafts', '\\Trash']);
    const sys = xs.filter((f) => f.uso).sort((x, y) => USO[x.uso][2] - USO[y.uso][2])
      .map((f) => ({ id: refCarpeta(b, f.path), nombre: USO[f.uso][1], sys: true, noLeidos: sin.has(f.uso) ? 0 : f.status?.unseen || 0, total: f.status?.messages || 0 }));
    const mias = xs.filter((f) => !f.uso).slice(0, 80)
      .map((f) => ({ id: refCarpeta(b, f.path), nombre: String(f.path).replace(/^INBOX[./]/i, '').split(f.delimiter || '/').join(' / '), noLeidos: f.status?.unseen || 0, total: f.status?.messages || 0 }));
    return { carpetas: [...sys, ...mias], cuenta: b.email };
  });
}
export async function carpetaNueva(b: Buzon, nombre: string) {
  nombre = String(nombre || '').replace(/[\r\n\\/%*]/g, ' ').trim().slice(0, 100);
  if (!nombre) throw new ErrorBuzon('Pon un nombre a la carpeta');
  return await conBuzon(b, async (c) => {
    // hay proveedores que solo dejan crear carpetas dentro de INBOX («INBOX.»)
    const pre = c.namespace?.prefix || '';
    const r = await c.mailboxCreate(pre + nombre);
    if (r.created === false) throw new ErrorBuzon(`Ya tienes una carpeta «${nombre}»`);
    await c.mailboxSubscribe(r.path).catch(() => null);
    return { id: refCarpeta(b, r.path), nombre };
  });
}

/* ---------- mensajes ---------- */
const persona = (p: Any) => ({ nombre: String(p?.name || p?.address || ''), mail: String(p?.address || '') });
const personas = (xs: Any) => (xs || []).filter((p: Any) => p?.address).map(persona);
function hojas(s: Any): Any[] {
  const out: Any[] = [];
  (function ir(n: Any) { if (!n) return; if (n.childNodes?.length && !/^message\//i.test(n.type || '')) n.childNodes.forEach(ir); else out.push({ ...n, part: n.part || '1' }); })(s);
  return out;
}
const nombreDe = (n: Any) => String(n.dispositionParameters?.filename || n.parameters?.name || '');
const esAdjunto = (n: Any) => n.disposition === 'attachment' || (!!nombreDe(n) && n.disposition !== 'inline') || /^message\//i.test(n.type || '')
  || (!!nombreDe(n) && !n.id) || (!/^(text|image|multipart)\//i.test(n.type || '') && !n.id);
const esTexto = (n: Any, tipo: string) => String(n.type).toLowerCase() === tipo && !esAdjunto(n);
function quitarCodificacion(buf: Buffer, enc?: string): Buffer {
  const e = String(enc || '').toLowerCase();
  if (e === 'base64') return Buffer.from(buf.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  if (e === 'quoted-printable') {
    return Buffer.from(buf.toString('latin1').replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_: string, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1');
  }
  return buf;
}
function aTexto(buf: Buffer | undefined, n: Any): string {
  if (!buf || !n) return '';
  const u = quitarCodificacion(buf, n.encoding);
  try { return new TextDecoder(n.parameters?.charset || 'utf-8').decode(u); } catch { return new TextDecoder().decode(u); }
}
// cabeceras pedidas aparte (References, Delivered-To…), con las líneas partidas ya unidas
function cabeceras(buf: Any, nombre: string): string[] {
  const t = Buffer.from(buf || '').toString('utf8').replace(/\r?\n[ \t]+/g, ' ');
  return t.split(/\r?\n/).filter((l: string) => l.toLowerCase().startsWith(nombre + ':')).map((l: string) => l.slice(nombre.length + 1).trim());
}
const CAB = ['references', 'delivered-to', 'x-original-to', 'envelope-to'];
const PIDE = { uid: true, flags: true, envelope: true, internalDate: true, bodyStructure: true, headers: CAB };
const ids = (s: string) => s.match(/<[^<>\s]+>/g) || [];

// Con qué dirección contestar: la que recibió el mensaje (Para, luego CC, luego lo que apunta el servidor); si no, la del buzón.
export function identidadDe(b: Buzon, m: { para: string[]; cc: string[]; entregado: string[] }): Identidad {
  const mias = identidades(b);
  for (const grupo of [m.para, m.cc, m.entregado]) {
    for (const x of grupo) { const y = mias.find((i) => i.email.toLowerCase() === x.toLowerCase()); if (y) return y; }
  }
  return mias[0];
}
function ficha(b: Buzon, path: string, uidv: Any, m: Any, prev = '') {
  const e = m.envelope || {};
  const refs = ids(cabeceras(m.headers, 'references').join(' '));
  const propio = ids(String(e.messageId || ''))[0] || '';
  const raiz = refs[0] || ids(String(e.inReplyTo || ''))[0] || propio;
  const de = persona(e.from?.[0]), para = personas(e.to), cc = personas(e.cc);
  const mio = identidades(b).some((i) => i.email.toLowerCase() === de.mail.toLowerCase());
  const entregado = [...cabeceras(m.headers, 'delivered-to'), ...cabeceras(m.headers, 'x-original-to'), ...cabeceras(m.headers, 'envelope-to')].map((x) => x.replace(/[<>]/g, '').trim());
  const yo = mio ? identidades(b).find((i) => i.email.toLowerCase() === de.mail.toLowerCase())! : identidadDe(b, { para: para.map((p: Any) => p.mail), cc: cc.map((p: Any) => p.mail), entregado });
  const id = refMsg(b, path, uidv, m.uid);
  const f = new Date(m.internalDate || e.date || Date.now());
  return {
    id, asunto: e.subject || '(sin asunto)', de, para, cc, fecha: (isNaN(+f) ? new Date() : f).toISOString(),
    leido: !!m.flags?.has('\\Seen'), adj: hojas(m.bodyStructure).some((n) => esAdjunto(n)), bandera: !!m.flags?.has('\\Flagged'),
    prev, conv: raiz ? PFX(b, `c${b64u(raiz)}.${b64u(path)}`) : id, imp: false, borrador: !!m.flags?.has('\\Draft'),
    carpeta: refCarpeta(b, path), verbo: m.flags?.has('\\Answered') ? 102 : m.flags?.has('$Forwarded') ? 104 : 0,
    cuenta: PFX(b, 'cuenta'), cuentaMail: yo.email, cuentaColor: b.color || null, desde: yo.email, mio, mensajeId: propio,
  };
}
async function traer(c: Any, uids: number[], pide: Any): Promise<Any[]> {
  if (!uids.length) return [];
  const out: Any[] = [];
  for await (const m of c.fetch(uids.join(','), pide, { uid: true })) out.push(m);
  return out;
}
// primeras líneas de cada correo, para la lista
async function resumenes(c: Any, ms: Any[]): Promise<Map<number, string>> {
  const out = new Map<number, string>(), grupos = new Map<string, { m: Any; n: Any }[]>();
  for (const m of ms) {
    const hs = hojas(m.bodyStructure), n = hs.find((x) => esTexto(x, 'text/plain')) || hs.find((x) => esTexto(x, 'text/html'));
    if (n) grupos.set(n.part, [...(grupos.get(n.part) || []), { m, n }]);
  }
  for (const [part, xs] of grupos) {
    const tope = xs.some((x) => /html/i.test(x.n.type)) ? 6000 : 900;
    for (const r of await traer(c, xs.map((x) => x.m.uid), { uid: true, bodyParts: [{ key: part, start: 0, maxLength: tope }] })) {
      const x = xs.find((y) => y.m.uid === r.uid); if (!x) continue;
      const t = aTexto([...(r.bodyParts?.values() || [])][0], x.n);
      out.set(r.uid, (/html/i.test(x.n.type) ? htmlATexto(t.replace(/<(style|head)[\s\S]*$/i, (s) => (/<\/(style|head)>/i.test(s) ? s : ''))) : t).replace(/\s+/g, ' ').replace(/\uFFFD+$/, '').trim().slice(0, 220));
    }
  }
  return out;
}
async function fichas(b: Buzon, c: Any, path: string, uids: number[]) {
  const ms = await traer(c, uids, PIDE), pr = await resumenes(c, ms);
  return ms.map((m) => ficha(b, path, c.mailbox.uidValidity, m, pr.get(m.uid) || ''));
}
const recientes = (a: { fecha: string }, z: { fecha: string }) => z.fecha.localeCompare(a.fecha);

/* ---------- lista y búsqueda ---------- */
export async function lista(b: Buzon, p: Any) {
  return await conBuzon(b, async (c) => {
    const q = String(p.q || '').replace(/[\r\n"\\]/g, ' ').trim().slice(0, 120);
    if (q && !p.next) {
      const criterio: Any = { or: [{ subject: q }, { from: q }, { to: q }, { body: q }] };
      if (p.ver === 'noleidos') criterio.seen = false;
      if (p.bandera) criterio.flagged = true;
      const items: Any[] = [];
      for (const f of (await listar(c)).filter((x) => x.uso !== '\\Junk' && x.uso !== '\\Trash').slice(0, 25)) {
        await enCarpeta(c, f.path, async () => {
          const uids = (await c.search(criterio, { uid: true })) || [];
          items.push(...await fichas(b, c, f.path, uids.slice(-PAGINA)));
        }, true);
      }
      return { items: items.sort(recientes).slice(0, 100), next: null };
    }
    let d: Any;
    if (p.next) {
      try { d = JSON.parse(deB64u(idDe(b, p.next))); } catch { throw new ErrorBuzon('Referencia de correo no válida'); }
      d = { path: String(d.path), ver: d.ver, ban: d.ban, antes: Number(d.antes) || 0 };
    } else d = { path: p.carpeta ? pathDe(b, p.carpeta) : 'INBOX', ver: p.ver, ban: !!p.bandera, antes: 0 };
    return await enCarpeta(c, d.path, async () => {
      const criterio: Any = d.antes ? { uid: `1:${Math.max(1, d.antes - 1)}` } : { all: true };
      if (d.ver === 'noleidos') criterio.seen = false;
      if (d.ban) criterio.flagged = true;
      if (d.ver === 'noleidos' || d.ban) delete criterio.all;
      let uids: number[] = !c.mailbox.exists || d.antes === 1 ? [] : (await c.search(criterio, { uid: true })) || [];
      if (d.antes) uids = uids.filter((u) => u < d.antes); // «1:n» siempre devuelve al menos un mensaje
      const pag = uids.sort((x, y) => x - y).slice(-PAGINA);
      const items = (await fichas(b, c, d.path, pag)).sort(recientes);
      return { items, next: uids.length > pag.length ? PFX(b, b64u(JSON.stringify({ ...d, antes: pag[0] }))) : null };
    }, true);
  });
}

/* ---------- abrir ---------- */
async function contenido(c: Any, m: Any, conCompleto: boolean, conImagenes: boolean) {
  const hs = hojas(m.bodyStructure);
  const h = hs.find((n) => esTexto(n, 'text/html')), t = hs.find((n) => esTexto(n, 'text/plain'));
  const partes = [h, h ? null : t].filter(Boolean) as Any[];
  let html0 = '', plano = '';
  if (partes.length) {
    const [r] = await traer(c, [m.uid], { uid: true, bodyParts: partes.map((n) => ({ key: n.part, start: 0, maxLength: 1024 * 1024 })) });
    const de = (n: Any) => r?.bodyParts?.get(n.part) || r?.bodyParts?.get(String(n.part).toLowerCase());
    if (h) html0 = aTexto(de(h), h); else plano = aTexto(de(t), t);
  }
  const completo = (h ? htmlATexto(html0) : plano).replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 40000);
  const nuevoTxt = textoSinCita(h ? htmlATexto(htmlSinCita(html0)) : completo).slice(0, 40000) || completo;
  const conCita = completo.length > nuevoTxt.length + 40;
  let html = html0 ? limpiarHtml(htmlSinCita(html0)) : '', htmlCompleto = html0 && conCita && conCompleto ? limpiarHtml(html0) : '';
  if (conImagenes && /cid:/i.test(html + htmlCompleto)) {
    const usadas = hs.filter((n) => n.id && /^image\//i.test(n.type) && (n.size || 0) < 600000 && (html + htmlCompleto).toLowerCase().includes('cid:' + String(n.id).replace(/^<|>$/g, '').toLowerCase())).slice(0, 8);
    if (usadas.length) {
      const [r] = await traer(c, [m.uid], { uid: true, bodyParts: usadas.map((n) => n.part) });
      for (const n of usadas) {
        const buf = r?.bodyParts?.get(n.part); if (!buf) continue;
        const uri = `data:${/^image\/[\w.+-]+$/i.test(n.type) ? n.type : 'image/png'};base64,${quitarCodificacion(buf, n.encoding).toString('base64')}`;
        const re = new RegExp('cid:' + String(n.id).replace(/^<|>$/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        html = html.replace(re, () => uri); htmlCompleto = htmlCompleto.replace(re, () => uri);
      }
    }
  }
  const adjuntos = hs.filter(esAdjunto).map((n) => ({ id: n.part, nombre: nombreDe(n) || (/^message\//i.test(n.type) ? 'mensaje.eml' : 'adjunto'), tam: Math.round((n.size || 0) * (n.encoding === 'base64' ? 0.73 : 1)), tipo: n.type }));
  return { cuerpo: nuevoTxt, citado: conCita ? completo : '', html, htmlCompleto, adjuntos };
}
export async function hilo(b: Buzon, p: Any) {
  const id = idDe(b, p.conv);
  const ligero = p.ligero === true;
  const m0 = /^c([\w-]+)\.([\w-]+)$/.exec(id);
  if (!m0) { const m = await abrir(b, { id: p.conv, marcar: p.marcar }); return { mensajes: [m] }; }
  const raiz = deB64u(m0[1]), path = deB64u(m0[2]);
  if (!/^<[^<>\s"\\]+>$/.test(raiz)) throw new ErrorBuzon('Conversación no válida');
  return await conBuzon(b, async (c) => {
    const todas = await listar(c), usos = ['\\Inbox', '\\Sent', '\\Archive'];
    const donde = [...new Set([path, ...todas.filter((f) => usos.includes(f.uso)).map((f) => f.path)])].filter((x) => todas.some((f) => f.path === x));
    const out: Any[] = [], vistos = new Set<string>();
    for (const x of donde) {
      await enCarpeta(c, x, async () => {
        if (!c.mailbox.exists) return;
        const uids: number[] = (await c.search({ or: [{ header: { 'message-id': raiz } }, { header: { references: raiz } }, { header: { 'in-reply-to': raiz } }] }, { uid: true })) || [];
        const ms = await traer(c, uids.slice(-40), PIDE), pr = ligero ? await resumenes(c, ms) : new Map();
        for (const m of ms) {
          const f = ficha(b, x, c.mailbox.uidValidity, m, pr.get(m.uid) || '');
          if (f.borrador && x !== path) continue;
          if (f.mensajeId && vistos.has(f.mensajeId)) continue;
          if (f.mensajeId) vistos.add(f.mensajeId);
          f.conv = String(p.conv);
          if (ligero) { out.push(f); continue; }
          const k = await contenido(c, m, true, true);
          out.push({ ...f, prev: k.cuerpo.replace(/\s+/g, ' ').slice(0, 220), ...k });
        }
        if (p.marcar !== false && !ligero) {
          const sin = ms.filter((m) => !m.flags?.has('\\Seen')).map((m) => m.uid);
          if (sin.length) { await c.messageFlagsAdd(sin.join(','), ['\\Seen'], { uid: true }); for (const f of out) f.leido = true; }
        }
      });
    }
    if (!out.length) throw new ErrorBuzon(YA_NO);
    return { mensajes: out.sort(recientes) };
  });
}
async function uno(c: Any, r: { path: string; uidv: string; uid: number }): Promise<Any> {
  mismaCarpeta(c, r.uidv);
  const [m] = await traer(c, [r.uid], PIDE);
  if (!m?.envelope) throw new ErrorBuzon(YA_NO);
  return m;
}
export async function abrir(b: Buzon, p: Any) {
  const r = msgDe(b, p.id);
  return await conBuzon(b, (c) => enCarpeta(c, r.path, async () => {
    const m = await uno(c, r), k = await contenido(c, m, true, true);
    const f = ficha(b, r.path, r.uidv, m, k.cuerpo.replace(/\s+/g, ' ').slice(0, 220));
    if (p.marcar !== false && !f.leido) { await c.messageFlagsAdd(String(r.uid), ['\\Seen'], { uid: true }); f.leido = true; }
    return { ...f, ...k };
  }));
}
export async function adjunto(b: Buzon, p: Any): Promise<Adjunto> {
  const r = msgDe(b, p.id);
  return await conBuzon(b, (c) => enCarpeta(c, r.path, async () => {
    const m = await uno(c, r), n = hojas(m.bodyStructure).find((x) => x.part === String(p.aid));
    if (!n) throw new ErrorBuzon('No se encuentra ese adjunto');
    return await bajar(c, m, n);
  }, true));
}
async function bajar(c: Any, m: Any, n: Any): Promise<Adjunto> {
  if ((n.size || 0) * (n.encoding === 'base64' ? 0.73 : 1) > MAX_BAJADA) throw new ErrorBuzon('El adjunto es muy grande; ábrelo desde el webmail de tu proveedor');
  const [x] = await traer(c, [m.uid], { uid: true, bodyParts: [n.part] });
  const buf = x?.bodyParts?.get(n.part);
  if (!buf) throw new ErrorBuzon('No se encuentra ese adjunto');
  return {
    nombre: nombreDe(n) || (/^message\//i.test(n.type) ? 'mensaje.eml' : 'adjunto'), tipo: n.type || 'application/octet-stream',
    b64: n.encoding === 'base64' ? buf.toString('latin1').replace(/\s/g, '') : quitarCodificacion(buf, n.encoding).toString('base64'),
    inline: !!n.id && !esAdjunto(n), cid: String(n.id || '').replace(/^<|>$/g, ''),
  };
}

/* ---------- marcar y mover ---------- */
const porCarpeta = (b: Buzon, p: Any) => {
  const g = new Map<string, { path: string; uidv: string; uids: number[] }>();
  for (const v of (Array.isArray(p.ids) && p.ids.length ? p.ids : [p.id]).slice(0, 50)) {
    const r = msgDe(b, v), k = r.path + '|' + r.uidv;
    if (!g.has(k)) g.set(k, { path: r.path, uidv: r.uidv, uids: [] });
    g.get(k)!.uids.push(r.uid);
  }
  return [...g.values()];
};
export async function marcar(b: Buzon, p: Any, marca: '\\Seen' | '\\Flagged') {
  const poner = p.valor !== false;
  await conBuzon(b, async (c) => {
    for (const g of porCarpeta(b, p)) {
      await enCarpeta(c, g.path, async () => {
        mismaCarpeta(c, g.uidv);
        await c[poner ? 'messageFlagsAdd' : 'messageFlagsRemove'](g.uids.join(','), [marca], { uid: true });
      });
    }
  });
  return { ok: true };
}
export async function mover(b: Buzon, p: Any) {
  const d = String(p.destino || '');
  const uso: Record<string, [string, string]> = { deleteditems: ['\\Trash', 'Trash'], archive: ['\\Archive', 'Archive'], junkemail: ['\\Junk', 'Junk'], sentitems: ['\\Sent', 'Sent'] };
  return await conBuzon(b, async (c) => {
    let a: string;
    if (d === 'inbox') a = 'INBOX';
    else if (uso[d]) a = (await porUso(c, uso[d][0], (c.namespace?.prefix || '') + uso[d][1]))!;
    else if (/^i~/.test(d)) a = pathDe(b, d);
    else throw new ErrorBuzon(`Este correo es de ${b.email}: para moverlo a una carpeta, elige una de ese buzón`);
    let movidos = 0;
    for (const g of porCarpeta(b, p)) {
      if (g.path === a) { movidos += g.uids.length; continue; }
      await enCarpeta(c, g.path, async () => {
        mismaCarpeta(c, g.uidv);
        if (!await c.messageMove(g.uids.join(','), a, { uid: true })) throw new ErrorBuzon('El proveedor no ha dejado mover el correo');
        movidos += g.uids.length;
      });
    }
    return { ok: true, movidos };
  });
}

/* ---------- escribir ---------- */
const DIR = /^[^@\s<>",;:]+@[^@\s<>",;:]+\.[^@\s<>",;:]+$/;
const direcciones = (s: unknown) => [...new Set(String(s || '').split(/[;,\s]+/).map((x) => x.trim()).filter((x) => DIR.test(x)))];
export async function redactar(b: Buzon, p: Any): Promise<Any> {
  const tipo = String(p.tipo || ''), enviar = p.enviar === true;
  if (p.programar) throw new ErrorBuzon('Con este buzón no se puede programar el envío. Envíalo ahora o guárdalo en Borradores.');
  if (!['nuevo', 'responder', 'todos', 'reenviar'].includes(tipo)) throw new ErrorBuzon('Tipo de correo no válido');
  const mias = identidades(b), mia = (x: string) => mias.some((i) => i.email.toLowerCase() === x.toLowerCase());
  let yo = mias[0];
  if (p.desde) {
    const y = mias.find((i) => i.email.toLowerCase() === String(p.desde).toLowerCase());
    if (!y) throw new ErrorBuzon('Esa dirección no es de este buzón');
    yo = y;
  }
  const texto = String(p.texto || '').trimEnd();
  let para = direcciones(p.para), cc = direcciones(p.cc), asunto = String(p.asunto || '').replace(/[\r\n]+/g, ' ').slice(0, 250);
  const adj: Adjunto[] = (Array.isArray(p.adjuntos) ? p.adjuntos : []).slice(0, 30);
  return await conBuzon(b, async (c) => {
    let cita = '', inReplyTo = '', references: string[] = [];
    const orig = tipo === 'nuevo' ? null : msgDe(b, p.id);
    if (orig) {
      await enCarpeta(c, orig.path, async () => {
        const m = await uno(c, orig), f = ficha(b, orig.path, orig.uidv, m), k = await contenido(c, m, true, false);
        if (!p.desde) yo = mias.find((i) => i.email === f.desde) || yo;
        const e = m.envelope;
        if (tipo === 'reenviar') asunto = /^(rv|fwd?):/i.test(f.asunto) ? f.asunto : `RV: ${f.asunto}`;
        else {
          asunto = /^re:/i.test(f.asunto) ? f.asunto : `RE: ${f.asunto}`;
          inReplyTo = f.mensajeId;
          references = [...ids(cabeceras(m.headers, 'references').join(' ')), ...(references.length ? [] : ids(String(e.inReplyTo || ''))), f.mensajeId].filter((x, i, xs) => x && xs.indexOf(x) === i).slice(-30);
          if (p.destinatarios !== true) {
            const quien = personas(e.replyTo?.length ? e.replyTo : e.from).map((x: Any) => x.mail);
            para = tipo === 'todos' ? [...quien, ...f.para.map((x: Any) => x.mail)] : quien;
            if (tipo === 'todos') cc = [...f.cc.map((x: Any) => x.mail), ...cc];
          }
          para = para.filter((x) => !mia(x)); cc = cc.filter((x) => !mia(x) && !para.includes(x));
        }
        const original = k.htmlCompleto || k.html || textoAHtml(k.citado || k.cuerpo);
        const fecha = new Date(f.fecha).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'full', timeStyle: 'short' });
        cita = tipo === 'reenviar'
          ? `<br><div class="gmail_quote">---------- Mensaje reenviado ---------<br>De: ${escH(f.de.nombre)} &lt;${escH(f.de.mail)}&gt;<br>Fecha: ${escH(fecha)}<br>Asunto: ${escH(f.asunto)}<br>Para: ${escH(f.para.map((x: Any) => x.mail).join(', '))}<br><br>${original}</div>`
          : `<br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">El ${escH(fecha)}, ${escH(f.de.nombre)} &lt;${escH(f.de.mail)}&gt; escribió:<br></div><blockquote class="gmail_quote" style="margin:0 0 0 .8ex;border-left:1px #ccc solid;padding-left:1ex">${original}</blockquote></div>`;
        // las imágenes del texto citado van siempre; al reenviar, también los adjuntos (salvo «sin adjuntos»)
        for (const n of hojas(m.bodyStructure)) {
          const deTexto = n.id && /^image\//i.test(n.type) && original.toLowerCase().includes('cid:' + String(n.id).replace(/^<|>$/g, '').toLowerCase());
          if (!deTexto && !(tipo === 'reenviar' && p.sinAdjuntos !== true && esAdjunto(n))) continue;
          if (deTexto && tipo !== 'reenviar' && (n.size || 0) > 400000) continue;
          const a = await bajar(c, m, n);
          adj.push({ ...a, inline: !!deTexto });
        }
      });
    }
    if (enviar && !para.length) throw new ErrorBuzon(tipo === 'reenviar' ? 'Falta a quién reenviarlo («Para»)' : 'Falta al menos un destinatario en «Para»');
    if (enviar && !texto && tipo !== 'reenviar') throw new ErrorBuzon('El correo está vacío');
    if (adj.reduce((s, a) => s + String(a.b64 || '').length * 0.75, 0) > MAX_ADJUNTOS) throw new ErrorBuzon('Los adjuntos pasan de 10 MB, el máximo desde este buzón');
    const pegadas = (Array.isArray(p.adjuntos) ? p.adjuntos : []).filter((a: Adjunto) => a.inline && /^[A-Za-z0-9._@-]{1,120}$/.test(String(a.cid || '')));
    const firma = b.firma ? `<br><div>${escH(b.firma).replace(/\r?\n/g, '<br>')}</div>` : '';
    const html = `<html><body>${textoAHtml(texto)}${pegadas.map((a: Adjunto) => `<div><img src="cid:${a.cid}" style="max-width:100%;height:auto"></div>`).join('')}${firma}${cita}</body></html>`;
    const correo = {
      from: { name: yo.nombre || '', address: yo.email }, to: para, cc, subject: asunto, text: `${texto}\n${b.firma ? `\n${b.firma}\n` : ''}${cita ? `\n${htmlATexto(cita)}\n` : ''}`, html,
      ...(inReplyTo ? { inReplyTo, references } : {}), disableFileAccess: true, disableUrlAccess: true,
      attachments: adj.map((a) => ({
        filename: String(a.nombre || 'archivo').replace(/["\r\n]/g, '').slice(0, 200), content: String(a.b64 || ''), encoding: 'base64',
        contentType: /^[\w.+-]+\/[\w.+-]+$/.test(String(a.tipo || '')) ? a.tipo : 'application/octet-stream',
        ...(a.inline && a.cid ? { cid: String(a.cid).replace(/[<>\s]/g, ''), contentDisposition: 'inline' } : {}),
      })),
    };
    const crudo: Buffer = ((await nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' } as Any).sendMail(correo as Any)) as Any).message;
    if (!enviar) {
      const d = (await porUso(c, '\\Drafts', (c.namespace?.prefix || '') + 'Drafts'))!;
      await c.append(d, crudo, ['\\Draft', '\\Seen']);
      return { borrador: true, desde: yo.email };
    }
    const t = smtp(b);
    try {
      const r = await t.sendMail({ envelope: { from: b.email, to: [...para, ...cc] }, raw: crudo });
      if (r.rejected?.length) return { enviado: true, programado: null, desde: yo.email, aviso: `Enviado, pero el servidor ha rechazado a: ${r.rejected.join(', ')}`, ...await copia() };
    } catch (e) {
      const x = e as Any;
      if (x?.code === 'EENVELOPE' || (x?.responseCode >= 500 && x?.code !== 'EAUTH')) throw new ErrorBuzon(`El proveedor no ha aceptado el correo: ${String(x.response || x.message).slice(0, 200)}`);
      throw traducir(e, 'salida');
    } finally { t.close(); }
    return { enviado: true, programado: null, desde: yo.email, ...await copia() };

    // ya ha salido: si falla la copia en Enviados se avisa, pero nunca se da por no enviado (se mandaría dos veces)
    async function copia() {
      try {
        await c.append((await porUso(c, '\\Sent', (c.namespace?.prefix || '') + 'Sent'))!, crudo, ['\\Seen']);
        if (orig) await enCarpeta(c, orig.path, () => c.messageFlagsAdd(String(orig.uid), [tipo === 'reenviar' ? '$Forwarded' : '\\Answered'], { uid: true })).catch(() => null);
        return {};
      } catch { return { aviso: 'Enviado, pero no se ha podido guardar la copia en Enviados.' }; }
    }
  });
}

/* ---------- sugerencias de personas ---------- */
export async function sugerencias(b: Buzon, q0: string) {
  const q = String(q0 || '').replace(/["\\\r\n]/g, ' ').trim().slice(0, 60).toLowerCase();
  if (q.length < 2) return { personas: [] };
  return await conBuzon(b, async (c) => {
    const vistas = new Map<string, { nombre: string; mail: string }>(), mias = identidades(b).map((i) => i.email.toLowerCase());
    for (const path of ['INBOX', await porUso(c, '\\Sent')]) {
      if (!path) continue;
      await enCarpeta(c, path, async () => {
        const uids: number[] = (await c.search({ or: [{ from: q }, { to: q }, { cc: q }] }, { uid: true })) || [];
        for (const m of await traer(c, uids.slice(-20), { uid: true, envelope: true })) {
          for (const x of [...personas(m.envelope?.from), ...personas(m.envelope?.to), ...personas(m.envelope?.cc)]) {
            const k = x.mail.toLowerCase();
            if (!mias.includes(k) && (k.includes(q) || x.nombre.toLowerCase().includes(q)) && !vistas.has(k)) vistas.set(k, x);
          }
        }
      }, true);
    }
    return { personas: [...vistas.values()].slice(0, 8) };
  });
}
