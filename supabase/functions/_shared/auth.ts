// lib/auth de las funciones: TODO acceso a usuarios y sesiones pasa por aquí. Hoy usa Supabase Auth;
// al migrar (p. ej. a Cognito) solo cambia este archivo.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { env } from './env.ts';
import { sesionCompleta } from './sesion.ts';

export interface Usuario {
  id: string;
  email: string;
  nombre: string;
  companyId: string;
  rol: string;
  token: string;
}

let _admin: SupabaseClient | null = null;
export function clienteServicio(): SupabaseClient {
  if (!_admin) _admin = createClient(env('SUPABASE_URL')!, env('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  return _admin;
}

// Usuario de la petición (cabecera Authorization: Bearer …) con su empresa. null si no hay sesión o no es miembro.
export async function usuarioDePeticion(req: Request, { bloqueada = false } = {}): Promise<Usuario | null | 'no_miembro'> {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const admin = clienteServicio();
  const { data: u } = await admin.auth.getUser(token);
  const email = u?.user?.email?.toLowerCase();
  if (!email || !u?.user || !(await sesionCompleta(u.user, token, { bloqueada }))) return null;
  const { data: m } = await admin.from('members').select('email,name,role,company_id').ilike('email', email).maybeSingle();
  if (!m) return 'no_miembro';
  return {
    id: u.user.id, email, token,
    nombre: String((m as any).name || u.user.user_metadata?.full_name || email),
    companyId: String((m as any).company_id || ''), rol: String((m as any).role || 'member'),
  };
}

// Pone la contraseña de una cuenta y la crea si todavía no existe. Nunca borra la cuenta: sus tareas y notas cuelgan de ella.
export async function ponerClave(email: string, clave: string): Promise<void> {
  const admin = clienteServicio();
  const { data: id, error: e0 } = await admin.rpc('acuerdo_uid_de_email', { p_email: email });
  if (e0) throw e0;
  const { error } = id ? await admin.auth.admin.updateUserById(String(id), { password: clave })
    : await admin.auth.admin.createUser({ email, password: clave, email_confirm: true });
  if (error) throw error;
}
// La contraseña actual deja de valer y se cierran las sesiones abiertas (entrar con Microsoft sigue funcionando).
export async function anularClave(email: string): Promise<void> {
  const azar = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
  await ponerClave(email, azar);
  const { error } = await clienteServicio().rpc('acceso_cerrar_sesiones', { p_email: email });
  if (error) throw error;
}
