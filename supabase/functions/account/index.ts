// Synqalia · función account: invitaciones de acceso y contraseñas.
//   activate (sin sesión): crea la contraseña con el código del correo. Vale para la primera vez y para una contraseña nueva.
//   invitar  (administrador): envía por correo el acceso. El código vale 14 días.
//   clave    (administrador): envía un enlace para poner contraseña nueva (24 horas) y cierra las sesiones abiertas. No borra nada.
// El código se bloquea tras 5 fallos (invitacion_comprobar, SQL estándar). Cuentas y sesiones: lib/auth. Correo: lib/correo.
import { anularClave, clienteServicio, ponerClave, usuarioDePeticion } from '../_shared/auth.ts';
import { enviarCorreo } from '../_shared/correo.ts';
import { env } from '../_shared/env.ts';
import { correoClave, correoInvitacion } from './correos.ts';

const MIN_CLAVE = 12;
const APP = env('APP_URL') || 'https://app.synqalia.com';
const cors = {
  'Access-Control-Allow-Origin': 'https://app.synqalia.com',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sq-ver-como',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

// deno-lint-ignore no-explicit-any
async function activar(body: any) {
  const password = String(body.password || '');
  if (password.length < MIN_CLAVE) return json({ error: `La contraseña debe tener al menos ${MIN_CLAVE} caracteres` }, 400);
  const db = clienteServicio();
  const { data: email, error } = await db.rpc('invitacion_comprobar', { p_email: String(body.email || ''), p_codigo: String(body.code || '') });
  if (error) return json({ error: 'No se ha podido comprobar el código' }, 500);
  if (!email) {
    await new Promise((r) => setTimeout(r, 800));
    return json({ error: 'El enlace o el código no valen, o han caducado. Pide uno nuevo a tu administrador.' }, 400);
  }
  try { await ponerClave(String(email), password); }
  catch (e) { return json({ error: (e as Error).message }, 400); }
  const { error: e2 } = await db.from('members').update({ activated: true, invite_code: null, invite_tipo: 'alta' }).eq('email', email);
  if (e2) throw e2;
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  // deno-lint-ignore no-explicit-any
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: 'Petición no válida' }, 400); }
  try {
    if (body.action === 'activate') return await activar(body);

    // Acciones de administrador (con la doble verificación pasada)
    const yo = await usuarioDePeticion(req);
    if (!yo || yo === 'no_miembro') return json({ error: 'No autorizado, o falta la doble verificación' }, 401);
    if (yo.rol !== 'admin') return json({ error: 'Solo administradores' }, 403);
    if (body.action !== 'invitar' && body.action !== 'clave') return json({ error: 'Recarga la página: esta opción ha cambiado' }, 400);

    const db = clienteServicio();
    const email = String(body.email || '').trim().toLowerCase();
    const { data: m, error } = await db.from('members').select('email,name,activated').eq('email', email).eq('company_id', yo.companyId).maybeSingle();
    if (error) throw error;
    if (!m) return json({ error: 'Esa persona no está en tu equipo' }, 404);
    if (email === yo.email) return json({ error: 'No puedes hacerlo con tu propio acceso' }, 400);
    const tipo = body.action === 'clave' ? 'clave' : 'alta';
    if (tipo === 'alta' && m.activated) return json({ error: `${m.name} ya ha entrado: no necesita invitación` }, 409);
    if (tipo === 'clave' && !m.activated) return json({ error: `${m.name} todavía no ha entrado: envíale la invitación` }, 409);

    const { data: codigo, error: e1 } = await db.rpc('invitacion_preparar', { p_empresa: yo.companyId, p_email: email, p_tipo: tipo });
    if (e1) throw e1;
    // Los datos van detrás de «#»: el navegador no los manda a ningún servidor ni quedan en registros
    const enlace = `${APP}/#activar=${codigo}&correo=${encodeURIComponent(email)}${tipo === 'clave' ? '&nueva=1' : ''}`;
    const c = tipo === 'clave' ? correoClave(String(m.name), yo.nombre, enlace) : correoInvitacion(String(m.name), yo.nombre, APP, enlace);
    try { await enviarCorreo({ para: email, ...c, desde: yo.email, responderA: yo.email }); }
    catch (e) {
      console.error('account correo', (e as Error).message);
      return json({ error: 'No se ha podido enviar el correo desde tu cuenta de Microsoft. Vuelve a intentarlo y, si sigue igual, conéctala de nuevo en Mi trabajo.' }, 502);
    }
    if (tipo === 'clave') await anularClave(email); // después de enviar: si el correo falla, no se queda sin acceso
    const { error: e3 } = await db.rpc('invitacion_enviada', { p_empresa: yo.companyId, p_email: email, p_tipo: tipo, p_por: yo.email });
    if (e3) console.error('account registro', e3.message);
    return json({ ok: true });
  } catch (e) {
    console.error('account', (e as Error).message);
    return json({ error: 'No se ha podido completar. Vuelve a intentarlo.' }, 500);
  }
});
