// Cifrado de los permisos guardados (refresh_token de Microsoft 365, Plaud…): AES-GCM de 256 bits con Web Crypto (estándar).
// La clave vive solo en la variable de entorno TOKEN_KEY (32 bytes en base64), nunca en la base de datos ni en el código.
// Formato: c1.<iv>.<cifrado>. Lo que no empieza por «c1.» es un permiso antiguo sin cifrar: se lee tal cual y se cifra al renovarse.
import { env } from './env.ts';

const PRE = 'c1.';
const aBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const aTexto = (u: Uint8Array) => { let s = ''; for (const b of u) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };

let clave: Promise<CryptoKey> | null = null;
function laClave() {
  return clave ??= (async () => {
    const raw = aBytes(env('TOKEN_KEY') || '');
    if (raw.length !== 32) throw new Error('TOKEN_KEY debe tener 32 bytes en base64');
    return await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  })().catch((e) => { clave = null; throw e; });
}
export async function cifrar(t: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await laClave(), new TextEncoder().encode(t));
  return `${PRE}${aTexto(iv)}.${aTexto(new Uint8Array(c))}`;
}
export async function descifrar(s: string): Promise<string> {
  if (!s || !s.startsWith(PRE)) return s;
  const [, iv, c] = s.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: aBytes(iv) }, await laClave(), aBytes(c)));
}
