// Synqalia · función account: activar una cuenta con código de invitación y reiniciar el acceso (solo administradores).
// El código caduca a los 14 días y se bloquea tras 5 fallos (invitacion_comprobar, SQL estándar).
import { createClient } from 'npm:@supabase/supabase-js@2';

const MIN_CLAVE = 12;
const cors = {
  'Access-Control-Allow-Origin': 'https://app.synqalia.com',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sq-ver-como',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

// Nivel de la sesión (aal2 = con doble verificación). El token ya lo ha validado getUser.
function nivel(token: string): string {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal || ''; } catch { return ''; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  // deno-lint-ignore no-explicit-any
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: 'Petición no válida' }, 400); }

  if (body.action === 'activate') {
    const password = String(body.password || '');
    if (password.length < MIN_CLAVE) return json({ error: `La contraseña debe tener al menos ${MIN_CLAVE} caracteres` }, 400);
    const { data: email, error: e1 } = await admin.rpc('invitacion_comprobar', { p_email: String(body.email || ''), p_codigo: String(body.code || '') });
    if (e1) return json({ error: 'No se ha podido comprobar el código' }, 500);
    if (!email) {
      await new Promise((r) => setTimeout(r, 800));
      return json({ error: 'Email o código no válidos, o código caducado. Pide uno nuevo a tu administrador.' }, 400);
    }
    const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) return json({ error: error.message }, 400);
    await admin.from('members').update({ activated: true, invite_code: null }).eq('email', email);
    return json({ ok: true });
  }

  // Acciones de administrador
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = await admin.auth.getUser(token);
  const caller = u?.user?.email?.toLowerCase();
  if (!caller) return json({ error: 'No autorizado' }, 401);
  if (u!.user!.factors?.some((f) => f.status === 'verified') && nivel(token) !== 'aal2') return json({ error: 'Falta la doble verificación' }, 403);
  const { data: me } = await admin.from('members').select('role, company_id').eq('email', caller).maybeSingle();
  if (me?.role !== 'admin') return json({ error: 'Solo administradores' }, 403);

  if (body.action === 'reset') {
    const email = String(body.email || '').trim().toLowerCase();
    const { data: m } = await admin.from('members').select('email').eq('email', email).eq('company_id', me.company_id).maybeSingle();
    if (!m) return json({ error: 'Esa persona no está en tu equipo' }, 404);
    if (email === caller) return json({ error: 'No puedes reiniciar tu propio acceso' }, 400);
    for (let page = 1; ; page++) {
      const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      const found = data?.users?.find((x) => x.email?.toLowerCase() === email);
      if (found) { await admin.auth.admin.deleteUser(found.id); break; }
      if (!data || data.users.length < 200) break;
    }
    const { data: code } = await admin.rpc('invitacion_codigo');
    await admin.from('members').update({
      activated: false, invite_code: code, invite_intentos: 0,
      invite_expira: new Date(Date.now() + 14 * 864e5).toISOString(),
    }).eq('email', email);
    return json({ ok: true, code });
  }
  return json({ error: 'Acción desconocida' }, 400);
});
