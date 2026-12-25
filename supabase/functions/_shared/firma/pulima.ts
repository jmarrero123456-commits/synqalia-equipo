// lib/firma · Pulima: ÚNICO sitio que habla con su API (/api/v1, guía en https://pulima.es/desarrolladores).
// Solo fetch y Web Crypto (estándar): funciona igual en Deno y en Node. La dirección sale de PULIMA_URL (por defecto, https://pulima.es).
import { env } from '../env.ts';

const base = () => (env('PULIMA_URL') || 'https://pulima.es').replace(/\/+$/, '');

// estado 0: no ha contestado. Se puede repetir si no ha contestado, si va cargado (429) o si ha fallado su servidor (5xx)
export class ErrorPulima extends Error {
  estado: number; codigo: string;
  constructor(estado: number, codigo: string, mensaje: string) { super(mensaje); this.estado = estado; this.codigo = codigo; }
  get repetir() { return this.estado === 0 || this.estado === 429 || this.estado >= 500; }
}
export interface Cuenta { empresa: string; conexion: string; prueba: boolean; puede_enviar: boolean; motivo: string | null; documentos_disponibles: number | null }
export interface Archivo { sha256: string; bytes: number }
export interface FirmanteP { orden: number; nombre: string; correo: string; estado: string; enviado: string | null; abierto: string | null; firmado: string | null; motivo_rechazo: string | null }
export interface EnvioP {
  id: string; estado: string; motivo: string | null; mensaje: string | null; prueba: boolean; caduca: string | null; firmantes: FirmanteP[];
  archivos: { original: Archivo | null; firmado: Archivo | null; certificado: Archivo | null };
  historial: { n: number; tipo: string; fecha: string; quien: string | null; motivo: string | null }[];
}
export interface DatosEnvio {
  nombre: string; referencia: string;
  firmantes: { nombre: string; correo: string; en_calidad_de?: string; cajas?: { pagina: number; x: number; y: number; ancho: number; alto: number }[] }[];
}

async function pedir(clave: string, metodo: string, ruta: string, o: { json?: unknown; body?: FormData; cab?: Record<string, string>; ms?: number } = {}) {
  let r: Response;
  try {
    r = await fetch(`${base()}/api/v1/${ruta}`, { method: metodo, redirect: 'error', signal: AbortSignal.timeout(o.ms ?? 15_000), body: o.json !== undefined ? JSON.stringify(o.json) : o.body,
      headers: { Authorization: 'Bearer ' + clave, ...(o.json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...o.cab } });
  } catch (e) { throw new ErrorPulima(0, 'sin_respuesta', 'Pulima no contesta: ' + (e as Error).name); }
  // deno-lint-ignore no-explicit-any
  const j: any = await r.json().catch(() => null);
  if (!r.ok) throw new ErrorPulima(r.status, String(j?.error || 'error'), String(j?.mensaje || `Pulima ha contestado con el error ${r.status}`).slice(0, 300));
  if (!j) throw new ErrorPulima(502, 'respuesta', 'La respuesta de Pulima no se entiende');
  return j;
}
const id = (x: string) => encodeURIComponent(x);

/* ---------- «Activar»: permiso con código de un solo uso (OAuth 2.0 con PKCE) ----------
   Solo está disponible con PULIMA_CLIENTE_SECRETO puesto. Las direcciones se pueden cambiar sin tocar el código. */
export const puedeAutorizar = () => !!env('PULIMA_CLIENTE_SECRETO');
const cliente = () => env('PULIMA_CLIENTE_ID') || 'silaquia';
export function urlAutorizar(o: { cuenta: string; vuelta: string; estado: string; reto: string }): string {
  const u = new URL(env('PULIMA_AUTORIZAR_URL') || `${base()}/conectar`);
  for (const [k, v] of Object.entries({ response_type: 'code', client_id: cliente(), cuenta: o.cuenta, redirect_uri: o.vuelta, state: o.estado, code_challenge: o.reto, code_challenge_method: 'S256' })) u.searchParams.set(k, v);
  return u.href;
}
// Cambia el código por la clave de la empresa. Va de servidor a servidor: la clave no pasa por el navegador
export async function canjear(o: { codigo: string; verificador: string; vuelta: string }): Promise<string> {
  let r: Response;
  try {
    r = await fetch(env('PULIMA_CANJE_URL') || `${base()}/api/v1/conectar/token`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'authorization_code', client_id: cliente(), client_secret: env('PULIMA_CLIENTE_SECRETO'), code: o.codigo, code_verifier: o.verificador, redirect_uri: o.vuelta }) });
  } catch (e) { throw new ErrorPulima(0, 'sin_respuesta', 'Pulima no contesta: ' + (e as Error).name); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new ErrorPulima(r.status, String(j?.error || 'error'), `Pulima ha contestado con el error ${r.status}`);
  if (typeof j?.clave !== 'string') throw new ErrorPulima(502, 'respuesta', 'La respuesta de Pulima no se entiende');
  return j.clave;
}

export const verCuenta = (clave: string): Promise<Cuenta> => pedir(clave, 'GET', 'cuenta');
// La clave deja de valer allí. Si ya no valía, no hay nada que hacer
export async function soltar(clave: string): Promise<void> {
  try { await pedir(clave, 'DELETE', 'conexion'); } catch (e) { if (!(e instanceof ErrorPulima) || e.estado !== 401) throw e; }
}
export const ponerAvisos = (clave: string, url: string): Promise<{ url: string; secreto: string }> => pedir(clave, 'PUT', 'avisos', { json: { url } });
export function enviar(clave: string, peticion: string, d: DatosEnvio, pdf: Uint8Array): Promise<EnvioP> {
  const body = new FormData();
  body.append('pdf', new Blob([pdf as unknown as BlobPart], { type: 'application/pdf' }), 'documento.pdf');
  body.append('datos', JSON.stringify(d));
  return pedir(clave, 'POST', 'envios', { body, cab: { 'Idempotency-Key': peticion }, ms: 60_000 });
}
export const leer = (clave: string, envio: string): Promise<EnvioP> => pedir(clave, 'GET', `envios/${id(envio)}`);
export const retirar = (clave: string, envio: string): Promise<EnvioP> => pedir(clave, 'POST', `envios/${id(envio)}/retirar`);
export const recordar = (clave: string, envio: string): Promise<unknown> => pedir(clave, 'POST', `envios/${id(envio)}/recordatorio`);
export async function bajar(clave: string, envio: string, tipo: 'firmado' | 'certificado'): Promise<Uint8Array> {
  const { url } = await pedir(clave, 'GET', `envios/${id(envio)}/archivos/${tipo}`);
  // El enlace tiene que ser de Pulima: Silaquia no descarga nada de otro sitio
  if (new URL(url).origin !== new URL(base()).origin) throw new ErrorPulima(502, 'respuesta', 'El enlace de descarga no es de Pulima');
  try {
    const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
    if (r.ok) return new Uint8Array(await r.arrayBuffer());
    throw new ErrorPulima(r.status < 500 ? 502 : r.status, 'descarga', `La descarga ha contestado con el error ${r.status}`);
  } catch (e) { throw e instanceof ErrorPulima ? e : new ErrorPulima(0, 'sin_respuesta', 'No se ha podido descargar de Pulima'); }
}

// ¿Es de Pulima este aviso? HMAC-SHA256 de «t.cuerpo» con el secreto, y de hace menos de 5 minutos
export async function avisoBueno(cabecera: string | null, cuerpo: string, secreto: string): Promise<boolean> {
  const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(cabecera ?? '') ?? [];
  if (!t || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const firma = Uint8Array.from(v1.match(/../g)!, (h) => parseInt(h, 16));
  return crypto.subtle.verify('HMAC', k, firma, new TextEncoder().encode(`${t}.${cuerpo}`)); // compara sin dar pistas por el tiempo
}
