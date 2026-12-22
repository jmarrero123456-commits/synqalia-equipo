// lib/auth del portal del franquiciado. No son usuarios de Supabase Auth ni miembros de la empresa: entran con usuario
// (su correo) y contraseña, y con un código de un solo uso por correo la primera vez en cada dispositivo.
// Se guarda solo el resumen: la contraseña con PBKDF2-SHA256 y sal propia; llaves y códigos con SHA-256 y PF_PEPPER.
// Al migrar de proveedor solo cambia este archivo; la base de datos son tablas estándar (pf_usuarios, pf_llaves).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { env } from './env.ts';

const VUELTAS = 600_000;
const MINUTOS = { clave: 7 * 24 * 60, olvido: 30, codigo: 10, dispositivo: 90 * 24 * 60, sesion: 12 * 60 };
export const MIN_CLAVE = 10;

const enc = new TextEncoder();
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const de64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const aleatorio = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const nuevaLlave = () => b64(aleatorio(32)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export const normEmail = (e: unknown) => String(e || '').trim().toLowerCase().slice(0, 200);

export async function resumen(v: string): Promise<string> {
  const p = env('PF_PEPPER') || env('SUPABASE_SERVICE_ROLE_KEY');
  if (!p) throw new Error('Falta PF_PEPPER');
  const b = await crypto.subtle.digest('SHA-256', enc.encode(p + '|pf|' + v));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
async function derivar(clave: string, sal: Uint8Array, vueltas: number): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', enc.encode(clave.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal as BufferSource, iterations: vueltas }, k, 256));
}
export async function cifrarClave(clave: string): Promise<string> {
  const sal = aleatorio(16);
  return `pbkdf2$${VUELTAS}$${b64(sal)}$${b64(await derivar(clave, sal, VUELTAS))}`;
}
export async function claveCorrecta(clave: string, guardada: string | null): Promise<boolean> {
  // sin usuario o sin contraseña se calcula igual: por lo que tarda no se sabe si el correo existe
  const [, v, s, h] = (guardada || `pbkdf2$${VUELTAS}$${b64(new Uint8Array(16))}$${b64(new Uint8Array(32))}`).split('$');
  const a = await derivar(clave, de64(s), Number(v)), b = de64(h);
  let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a[i] ^ (b[i] ?? 0);
  return d === 0 && !!guardada;
}
export function claveDebil(clave: string, email: string): string | null {
  if (clave.length < MIN_CLAVE) return `La contraseña necesita al menos ${MIN_CLAVE} caracteres`;
  if (clave.length > 200) return 'La contraseña es demasiado larga';
  if (new Set(clave).size < 5 || clave.toLowerCase().includes(email.split('@')[0]) || /^(1234567890|contrase[nñ]a|password|provalliance|synqalia)/i.test(clave)) return 'Elige una contraseña más difícil de adivinar';
  return null;
}

type Tipo = 'clave' | 'dispositivo' | 'sesion';
export async function crearLlave(db: SupabaseClient, usuario: number, tipo: Tipo, olvido = false): Promise<string> {
  const t = nuevaLlave();
  if (tipo === 'clave') await db.from('pf_llaves').delete().eq('usuario_id', usuario).eq('tipo', 'clave'); // solo vale el último enlace
  const { error } = await db.from('pf_llaves').insert({ hash: await resumen(tipo + ':' + t), usuario_id: usuario, tipo,
    expires_at: new Date(Date.now() + MINUTOS[olvido ? 'olvido' : tipo] * 60_000).toISOString() });
  if (error) throw error;
  return t;
}
// Usuario activo de una llave válida, o null
export async function usuarioDeLlave(db: SupabaseClient, tipo: Tipo, llave: string): Promise<number | null> {
  if (!llave || llave.length < 40 || llave.length > 60) return null;
  const { data } = await db.from('pf_llaves').select('usuario_id, pf_usuarios!inner(activo)').eq('hash', await resumen(tipo + ':' + llave)).eq('tipo', tipo)
    .gt('expires_at', new Date().toISOString()).maybeSingle();
  // deno-lint-ignore no-explicit-any
  return data && (data as any).pf_usuarios?.activo ? data.usuario_id : null;
}
export async function quitarLlave(db: SupabaseClient, tipo: Tipo, llave: string) {
  if (llave) await db.from('pf_llaves').delete().eq('hash', await resumen(tipo + ':' + llave));
}
// Código para un dispositivo nuevo: «reto» se queda en el navegador y el código va por correo; hacen falta los dos
export async function crearCodigo(db: SupabaseClient, usuario: number): Promise<{ reto: string; codigo: string } | null> {
  const { count } = await db.from('pf_llaves').select('hash', { count: 'exact', head: true }).eq('usuario_id', usuario).eq('tipo', 'codigo');
  if ((count || 0) >= 5) return null;
  const reto = nuevaLlave(), codigo = String(new DataView(aleatorio(4).buffer).getUint32(0) % 1_000_000).padStart(6, '0');
  const { error } = await db.from('pf_llaves').insert({ hash: await resumen('codigo:' + reto), usuario_id: usuario, tipo: 'codigo', codigo: await resumen(reto + ':' + codigo),
    expires_at: new Date(Date.now() + MINUTOS.codigo * 60_000).toISOString() });
  if (error) throw error;
  return { reto, codigo };
}
export async function comprobarCodigo(db: SupabaseClient, reto: string, codigo: string): Promise<number | null> {
  const h = await resumen('codigo:' + reto);
  const { data: queda, error } = await db.rpc('pf_codigo_intento', { p_hash: h });
  if (error) throw error;
  if (!queda) return null;
  // borrar y leer a la vez: un código no sirve dos veces aunque lleguen dos peticiones juntas
  const { data } = await db.from('pf_llaves').delete().eq('hash', h).eq('codigo', await resumen(reto + ':' + codigo.replace(/\D/g, ''))).select('usuario_id, pf_usuarios!inner(activo)').maybeSingle();
  // deno-lint-ignore no-explicit-any
  return data && (data as any).pf_usuarios?.activo ? data.usuario_id : null;
}
