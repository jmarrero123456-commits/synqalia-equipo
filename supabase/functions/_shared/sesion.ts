// lib/auth: ¿vale esta sesión? Si la cuenta tiene doble verificación, debe haberla pasado (nivel aal2). Además,
// no debe estar bloqueada por inactividad (sesion_abierta, SQL). El token ya lo ha validado el proveedor (getUser).
import { env } from './env.ts';
// deno-lint-ignore no-explicit-any
export function datosToken(token: string): any {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; }
}
// bloqueada: true → la petición sirve justo para desbloquear
// deno-lint-ignore no-explicit-any
export async function sesionCompleta(user: any, token: string, { bloqueada = false } = {}): Promise<boolean> {
  const t = datosToken(token);
  if (user?.factors?.some((f: { status?: string }) => f.status === 'verified') && t.aal !== 'aal2') return false;
  if (bloqueada) return true;
  const clave = env('SUPABASE_SERVICE_ROLE_KEY')!;
  try {
    const r = await fetch(env('SUPABASE_URL') + '/rest/v1/rpc/sesion_abierta', { method: 'POST', headers: { apikey: clave, Authorization: 'Bearer ' + clave, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_sesion: String(t.session_id || '') }) });
    return r.ok && (await r.json()) === true;
  } catch (e) { console.error('sesion_abierta', (e as Error).message); return false; } // sin poder comprobarlo, no se entra
}
