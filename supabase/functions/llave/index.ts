// Synqalia · función llave: huella, cara o llave física (WebAuthn / FIDO2) para nóminas y contratos (22/12/2026).
//   POST { op: 'alta', propio } → opciones para registrar (propio: solo este dispositivo, no una llave física) · { op: 'alta_fin', respuesta, nombre } → la guarda
//   POST { op: 'uso' }  → opciones para confirmar · { op: 'uso_fin', respuesta } → pase de 10 minutos para nóminas y contratos
//   POST { op: 'app' }  → igual para desbloquear Synqalia · { op: 'app_fin', respuesta }
// Registrar exige la doble verificación en la sesión; si la persona ya tiene una llave, haberla usado o acabar de escribir el código del móvil.
// Portable: estándar W3C con @simplewebauthn/server; datos en PostgreSQL. Variables: LLAVE_DOMINIO, LLAVE_ORIGEN.
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from 'npm:@simplewebauthn/server@13.3.3';
import { clienteServicio, usuarioDePeticion } from '../_shared/auth.ts';
import { datosToken } from '../_shared/sesion.ts';
import { env } from '../_shared/env.ts';

const ORIGEN = env('LLAVE_ORIGEN') || 'https://app.synqalia.com';
const DOMINIO = env('LLAVE_DOMINIO') || 'app.synqalia.com';
const cors = { 'Access-Control-Allow-Origin': ORIGEN, 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const de64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  try {
    const b = await req.json().catch(() => ({}));
    const u = await usuarioDePeticion(req, { bloqueada: true });
    if (!u || u === 'no_miembro') return json({ error: 'Inicia sesión' }, 401);
    // el proveedor ya ha validado el token; aquí solo se leen la sesión y su nivel
    const t = datosToken(u.token);
    const sesion = String(t.session_id || '');
    if (!sesion) return json({ error: 'Vuelve a iniciar sesión' }, 401);
    // código del móvil escrito en los últimos 5 minutos en esta sesión
    // deno-lint-ignore no-explicit-any
    const codigo = Array.isArray(t.amr) && t.amr.some((x: any) => x?.method === 'totp' && Number(x.timestamp) > Date.now() / 1000 - 300);
    const db = clienteServicio();
    // deno-lint-ignore no-explicit-any
    const rpc = async (f: string, p: Record<string, unknown>): Promise<any> => { const { data, error } = await db.rpc(f, p); if (error) throw error; return data; };
    const { data: llaves, error } = await db.from('seguridad_llaves').select('id,clave,contador,transportes').eq('user_id', u.id);
    if (error) throw error;
    // deno-lint-ignore no-explicit-any
    const lista = (llaves || []) as any[];
    const conocidas = lista.map((l) => ({ id: l.id, transports: l.transportes }));

    if (b.op === 'alta' || b.op === 'alta_fin') {
      if (t.aal !== 'aal2') return json({ error: 'Activa antes la doble verificación con el móvil', codigo: 'sin_2fa' }, 403);
      if (lista.length && !codigo && !(await rpc('llave_pase', { p_user: u.id, p_sesion: sesion }))) return json({ error: 'Confirma antes con una huella o llave que ya tengas', codigo: 'llave' }, 403);
      if (lista.length >= 10) return json({ error: 'Tienes el máximo de 10 dispositivos. Quita uno antes.' }, 400);
    }
    if (b.op === 'alta') {
      const o = await generateRegistrationOptions({
        rpName: 'Silaquia', rpID: DOMINIO, userName: u.email, userDisplayName: u.nombre, userID: new TextEncoder().encode(u.id),
        attestationType: 'none', excludeCredentials: conocidas, // discouraged: la llave se queda en el dispositivo (Windows Hello, sensor del móvil) en vez de copiarse a un gestor de contraseñas en la nube
        authenticatorSelection: { residentKey: 'discouraged', userVerification: 'required', ...(b.propio ? { authenticatorAttachment: 'platform' as const } : {}) },
      });
      await rpc('llave_reto_guardar', { p_user: u.id, p_sesion: sesion, p_tipo: 'alta', p_reto: o.challenge });
      return json(o);
    }
    if (b.op === 'uso' || b.op === 'app') {
      if (!lista.length) return json({ error: 'Todavía no has registrado tu huella o llave', codigo: 'sin_llave' }, 404);
      const o = await generateAuthenticationOptions({ rpID: DOMINIO, allowCredentials: conocidas, userVerification: 'required' });
      await rpc('llave_reto_guardar', { p_user: u.id, p_sesion: sesion, p_tipo: b.op, p_reto: o.challenge });
      return json(o);
    }
    if (!['alta_fin', 'uso_fin', 'app_fin'].includes(b.op)) return json({ error: 'Acción desconocida' }, 400);

    const tipo = b.op.replace('_fin', '');
    const reto = await rpc('llave_reto_usar', { p_user: u.id, p_sesion: sesion, p_tipo: tipo });
    if (!reto) return json({ error: 'Ha pasado demasiado tiempo. Inténtalo otra vez.' }, 400);
    const comun = { response: b.respuesta, expectedChallenge: reto, expectedOrigin: ORIGEN, expectedRPID: DOMINIO, requireUserVerification: true };
    try {
      if (b.op === 'alta_fin') {
        const v = await verifyRegistrationResponse(comun);
        if (!v.verified) throw new Error('sin verificar');
        const c = v.registrationInfo!.credential;
        await rpc('llave_guardar', { p_user: u.id, p_sesion: sesion, p_company: u.companyId, p_email: u.email, p_id: c.id, p_clave: b64(c.publicKey), p_contador: c.counter, p_transportes: c.transports || [], p_nombre: String(b.nombre || ''), p_codigo: codigo });
      } else {
        const l = lista.find((x) => x.id === b.respuesta?.id);
        if (!l) throw new Error('llave desconocida');
        const v = await verifyAuthenticationResponse({ ...comun, credential: { id: l.id, publicKey: de64(l.clave), counter: Number(l.contador), transports: l.transportes } });
        if (!v.verified) throw new Error('sin verificar');
        await rpc('llave_usada', { p_user: u.id, p_sesion: sesion, p_id: l.id, p_contador: v.authenticationInfo.newCounter, p_tipo: tipo });
      }
    } catch (e) { console.error('llave', b.op, (e as Error).message); return json({ error: 'No se ha podido comprobar la huella o llave' }, 403); }
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'No se ha podido comprobar la huella o llave' }, 500);
  }
});
