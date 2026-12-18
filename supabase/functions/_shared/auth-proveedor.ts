// lib/auth de los proveedores externos (portal de proveedores). No son usuarios de Supabase Auth ni miembros de la
// empresa: entran con su correo y un código de un solo uso, y reciben una sesión propia que caduca.
// Solo se guardan resúmenes SHA-256 (con PROV_PEPPER) de códigos y sesiones. Al migrar (p. ej. a Cognito sin
// contraseña) solo cambia este archivo; la base de datos son dos tablas estándar (prov_codigos, prov_sesiones).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { env } from './env.ts';

const CODIGO_MIN = 10;          // el código vale 10 minutos
const SESION_HORAS = 12;        // la sesión, 12 horas
const MAX_CODIGOS_HORA = 5;
const MAX_INTENTOS = 5;

const pepper = () => env('PROV_PEPPER') || env('SUPABASE_SERVICE_ROLE_KEY') || '';
export async function resumen(v: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pepper() + '|' + v));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const aleatorio = (n: number) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };
export const normEmail = (e: unknown) => String(e || '').trim().toLowerCase();

// Crea un código si el correo tiene invitaciones activas. Devuelve el código (para enviarlo) o null.
export async function nuevoCodigo(db: SupabaseClient, email: string, tieneAcceso: (e: string) => Promise<boolean>): Promise<string | null> {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return null;
  if (!(await tieneAcceso(email))) return null;
  const hace1h = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db.from('prov_codigos').select('id', { count: 'exact', head: true }).eq('email', email).gte('created_at', hace1h);
  if ((count || 0) >= MAX_CODIGOS_HORA) return null;
  const n = new DataView(aleatorio(4).buffer).getUint32(0) % 1_000_000;
  const codigo = String(n).padStart(6, '0');
  await db.from('prov_codigos').update({ usado: true }).eq('email', email).eq('usado', false);
  const { error } = await db.from('prov_codigos').insert({ email, hash: await resumen(email + ':' + codigo),
    expires_at: new Date(Date.now() + CODIGO_MIN * 60_000).toISOString() });
  if (error) throw error;
  return codigo;
}

// Comprueba el código y abre sesión. Devuelve el token de sesión o null.
export async function entrar(db: SupabaseClient, email: string, codigo: string): Promise<string | null> {
  const { data: c } = await db.from('prov_codigos').select('*').eq('email', email).eq('usado', false)
    .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!c) return null;
  if (c.intentos >= MAX_INTENTOS) { await db.from('prov_codigos').update({ usado: true }).eq('id', c.id); return null; }
  const ok = c.hash === (await resumen(email + ':' + String(codigo || '').replace(/\D/g, '')));
  if (!ok) { await db.from('prov_codigos').update({ intentos: c.intentos + 1 }).eq('id', c.id); return null; }
  await db.from('prov_codigos').update({ usado: true }).eq('id', c.id);
  const token = btoa(String.fromCharCode(...aleatorio(32))).replace(/[+/=]/g, (x) => ({ '+': '-', '/': '_', '=': '' } as any)[x]);
  const { error } = await db.from('prov_sesiones').insert({ hash: await resumen('s:' + token), email,
    expires_at: new Date(Date.now() + SESION_HORAS * 3600_000).toISOString() });
  if (error) throw error;
  return token;
}

// Correo del proveedor de la sesión, o null si no hay sesión válida.
export async function proveedorDeSesion(db: SupabaseClient, token: string): Promise<string | null> {
  if (!token || token.length < 20) return null;
  const h = await resumen('s:' + token);
  const { data: s } = await db.from('prov_sesiones').select('email,expires_at').eq('hash', h).maybeSingle();
  if (!s || new Date(s.expires_at) < new Date()) return null;
  await db.from('prov_sesiones').update({ ultimo_at: new Date().toISOString() }).eq('hash', h);
  return s.email;
}
export async function salir(db: SupabaseClient, token: string) {
  if (token) await db.from('prov_sesiones').delete().eq('hash', await resumen('s:' + token));
}
// Limpieza (la llama el mantenimiento): códigos y sesiones caducados.
export async function limpiar(db: SupabaseClient) {
  const ayer = new Date(Date.now() - 86400_000).toISOString();
  await db.from('prov_codigos').delete().lt('expires_at', ayer);
  await db.from('prov_sesiones').delete().lt('expires_at', new Date().toISOString());
}
