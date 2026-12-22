// synqalia · función «portal-franquiciado» (22/12/2026): servidor del portal (portal-franquiciado-provalliance.html).
// verify_jwt = false: el franquiciado no tiene sesión de Supabase. Cada petición lleva su sesión propia (cabecera
// x-portal-sesion, _shared/auth-franquiciado.ts) y las funciones pf_* filtran por su empresa y sus salones.
//   Sin sesión: entrar {usuario, clave, dispositivo} · codigo {reto, codigo} · olvido {usuario} · clave {enlace, clave}
//   Con sesión: inicio · peticion {id} · nueva {local, tema, urgente, dato, texto, adjuntos} · escribir {id, texto, adjuntos}
//     · resolver {id, valoracion} · leer {id} · subida {nombre, tamano, mime} · archivo {mensaje, i | contenido} · salir
//   Equipo (con su sesión de Synqalia): enviar (manda ya invitaciones y correos en cola)
//   Programada (cabecera x-cron-secret = PF_CRON_SECRET o pf_ajustes.cron_secret): tick
// Portable: solo fetch, variables de entorno y SQL estándar; Deno.serve se cambia por un servidor HTTP de Node.
import { clienteServicio, usuarioDePeticion } from '../_shared/auth.ts';
import { cifrarClave, claveCorrecta, claveDebil, comprobarCodigo, crearCodigo, crearLlave, normEmail, quitarLlave, resumen, usuarioDeLlave } from '../_shared/auth-franquiciado.ts';
import { correoSistema, enviarCorreo } from '../_shared/correo.ts';
import { almacen, nombreSeguro } from '../_shared/storage.ts';
import { env } from '../_shared/env.ts';

const db = clienteServicio();
const st = almacen(db);
const NOMBRE = 'Provalliance · Franquiciados';
const PORTAL = () => env('PF_PORTAL_URL') || 'https://app.synqalia.com/portal-franquiciado-provalliance';
const cors = {
  'Access-Control-Allow-Origin': env('PF_ORIGEN') || 'https://app.synqalia.com',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-portal-sesion',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
class Fallo extends Error { constructor(m: string, public status = 400) { super(m); } }
const MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const MAX_MB = 25;
// deno-lint-ignore no-explicit-any
type Cuerpo = Record<string, any>;

// Las funciones pf_* lanzan mensajes escritos para la persona (P0001); cualquier otro error no se enseña
async function rpc(fn: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(fn, args);
  if (error) { if (error.code === 'P0001') throw new Fallo(error.message); throw error; }
  return data;
}
async function audit(company: string, accion: string, detalle: Record<string, unknown>) {
  await db.from('audit_log').insert({ company_id: company, accion, detalle });
}
const usuario = async (id: number) => (await db.from('pf_usuarios').select('*').eq('id', id).single()).data!;
const lista = (v: unknown) => (Array.isArray(v) ? v.slice(0, 7).map(String) : []);

// Freno por origen: 30 intentos a la hora desde la misma conexión y 10 por cuenta
async function freno(req: Request, cuenta: string) {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'desconocida';
  const hace1h = new Date(Date.now() - 3600_000).toISOString();
  for (const [o, tope] of [[await resumen('ip:' + ip), 30], [await resumen('cuenta:' + cuenta), 10]] as [string, number][]) {
    const { count } = await db.from('pf_intentos').select('id', { count: 'exact', head: true }).eq('origen', o).gte('created_at', hace1h);
    if ((count || 0) >= tope) throw new Fallo('Demasiados intentos. Prueba dentro de una hora.', 429);
    await db.from('pf_intentos').insert({ origen: o });
  }
}

// ---------- correo ----------
// Con buzón de sistema sale de él. Sin él, del Outlook de la persona de Synqalia puesta en pf_ajustes.remitente.
async function remitente(): Promise<string | null> {
  if (correoSistema()) return null;
  const v = (await db.from('pf_ajustes').select('valor').eq('clave', 'remitente').maybeSingle()).data?.valor;
  if (!v) throw new Error('sin_buzon');
  return v;
}
const mandar = async (para: string, asunto: string, texto: string) => enviarCorreo({ para, asunto, texto, nombre: NOMBRE, desde: await remitente() });

async function enviarInvitaciones(): Promise<number> {
  const { data } = await db.from('pf_usuarios').select('*').eq('activo', true).eq('invitar', true).order('id').limit(20);
  let n = 0;
  for (const u of data || []) {
    // se marca antes de enviar: dos pasadas a la vez no mandan dos enlaces
    const { data: mia } = await db.from('pf_usuarios').update({ invitar: false }).eq('id', u.id).eq('invitar', true).select('id');
    if (!mia?.length) continue;
    try {
      await remitente();
      const t = await crearLlave(db, u.id, 'clave');
      await mandar(u.email, 'Tu acceso al portal del franquiciado de Provalliance',
        `Hola, ${u.nombre}:\n\nYa tienes acceso al portal del franquiciado de Provalliance. Desde ahí nos pides lo que necesites, ves cómo va y lees las newsletters de tus marcas.\n\nTu usuario es ${u.email}. Crea tu contraseña aquí (el enlace vale 7 días):\n\n${PORTAL()}#clave/${t}\n\nProvalliance`);
      await db.from('pf_usuarios').update({ invitado_at: new Date().toISOString() }).eq('id', u.id);
      await audit(u.company_id, 'portal.invitacion', { usuario: u.id, email: u.email });
      n++;
    } catch (e) {
      console.error('invitación', u.id, (e as Error).message);
      await db.from('pf_usuarios').update({ invitar: true }).eq('id', u.id);
      break; // sin buzón o con el correo caído, el resto tampoco sale: lo recoge la siguiente pasada
    }
  }
  return n;
}
async function enviarCola(max: number): Promise<number> {
  try { await remitente(); } catch { return 0; } // sin buzón, esperan sin gastar intentos
  let n = 0;
  for (const c of (await rpc('tk_correos_tomar', { p_n: max })) || []) {
    try {
      await mandar(c.para, c.asunto, String(c.texto).replaceAll('{PORTAL}', PORTAL()));
      await db.from('tk_correos').update({ estado: 'enviado', enviado_at: new Date().toISOString(), error: null }).eq('id', c.id); n++;
    } catch (e) {
      await db.from('tk_correos').update({ estado: c.intentos >= 5 ? 'error' : 'pendiente', error: (e as Error).message.slice(0, 300) }).eq('id', c.id);
    }
  }
  return n;
}

// ---------- entrada ----------
async function abrirSesion(id: number, email: string, dispositivo?: string) {
  await db.from('pf_usuarios').update({ intentos: 0, bloqueado_hasta: null, ultimo_acceso: new Date().toISOString() }).eq('id', id);
  await audit((await usuario(id)).company_id, 'portal.entrada', { usuario: id, email });
  return { usuario: email, sesion: await crearLlave(db, id, 'sesion'), ...(dispositivo ? { dispositivo } : {}) };
}
async function entrar(req: Request, b: Cuerpo) {
  const email = normEmail(b.usuario), clave = String(b.clave || '').slice(0, 200);
  if (!email || !clave) throw new Fallo('Escribe tu usuario y tu contraseña');
  await freno(req, email);
  const { data: u } = await db.from('pf_usuarios').select('*').eq('email', email).eq('activo', true).maybeSingle();
  const ok = await claveCorrecta(clave, u?.clave || null);
  if (!u || !ok || (u.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date())) {
    if (u && !ok) await rpc('pf_fallo', { p_u: u.id });
    throw new Fallo('Usuario o contraseña incorrectos. Tras varios fallos hay que esperar 15 minutos.', 401);
  }
  if (b.dispositivo && await usuarioDeLlave(db, 'dispositivo', String(b.dispositivo)) === u.id) return abrirSesion(u.id, u.email);
  const c = await crearCodigo(db, u.id);
  if (!c) throw new Fallo('Te hemos enviado varios códigos. Espera 10 minutos y vuelve a entrar.', 429);
  try { await mandar(u.email, `Tu código para entrar: ${c.codigo}`, `Hola:\n\nTu código para entrar en el portal del franquiciado es:\n\n${c.codigo}\n\nCaduca en 10 minutos. Si no has sido tú, cambia tu contraseña y avísanos.\n\nProvalliance`); }
  catch (e) { console.error('código', (e as Error).message); throw new Fallo('No hemos podido enviarte el código. Inténtalo dentro de unos minutos o avisa a tu área manager.', 503); }
  return { reto: c.reto };
}
async function olvido(req: Request, b: Cuerpo) {
  const email = normEmail(b.usuario);
  await freno(req, 'olvido:' + email);
  const { data: u } = await db.from('pf_usuarios').select('id,email,company_id').eq('email', email).eq('activo', true).maybeSingle();
  // en segundo plano no se espera: la respuesta es la misma y tarda lo mismo haya cuenta o no
  if (u) {
    const tarea = (async () => {
      const t = await crearLlave(db, u.id, 'clave', true);
      await mandar(u.email, 'Cambia tu contraseña del portal', `Hola:\n\nCrea una contraseña nueva aquí (el enlace vale 30 minutos):\n\n${PORTAL()}#clave/${t}\n\nSi no lo has pedido tú, ignora este correo.\n\nProvalliance`);
      await audit(u.company_id, 'portal.olvido', { usuario: u.id });
    })().catch((e) => console.error('olvido', (e as Error).message));
    // deno-lint-ignore no-explicit-any
    const r = (globalThis as any).EdgeRuntime; if (r?.waitUntil) r.waitUntil(tarea); else await tarea;
  }
  return { ok: true };
}
async function ponerClave(b: Cuerpo) {
  const enlace = String(b.enlace || ''), id = await usuarioDeLlave(db, 'clave', enlace);
  if (!id) throw new Fallo('Este enlace ha caducado o ya se ha usado. Pide otro en «He olvidado mi contraseña».', 410);
  const u = await usuario(id), clave = String(b.clave || ''), mal = claveDebil(clave, u.email);
  if (mal) throw new Fallo(mal);
  await quitarLlave(db, 'clave', enlace);
  const { error } = await db.from('pf_usuarios').update({ clave: await cifrarClave(clave), intentos: 0, bloqueado_hasta: null }).eq('id', id);
  if (error) throw error;
  await db.from('pf_llaves').delete().eq('usuario_id', id); // cierra las sesiones y olvida los dispositivos de antes
  await audit(u.company_id, 'portal.clave', { usuario: id });
  // el enlace ha llegado a su correo: este dispositivo queda comprobado
  return { ...(await abrirSesion(id, u.email, await crearLlave(db, id, 'dispositivo'))) };
}

// ---------- archivos ----------
async function subida(u: number, b: Cuerpo) {
  if (!MIMES.includes(String(b.mime || ''))) throw new Fallo('Adjunta un PDF o una foto (JPG, PNG o WebP)');
  if (!(Number(b.tamano) > 0) || Number(b.tamano) > MAX_MB * 1024 * 1024) throw new Fallo(`El archivo pasa de ${MAX_MB} MB`);
  const { company_id } = await usuario(u);
  const r = await st.urlSubida('portal', `${company_id}/u/${u}/${Date.now()}-${nombreSeguro(String(b.nombre || 'archivo'))}`);
  return { url: r.url, ref: r.ref };
}
async function comprobarAdjuntos(refs: string[]) {
  for (const r of refs) if (!/^sq:portal\//.test(r) || !(await st.existe(r))) throw new Fallo('No encontramos uno de los archivos. Vuelve a adjuntarlo.');
  return refs;
}

async function cronValido(dado: string): Promise<boolean> {
  if (dado.length < 20) return false;
  const s = env('PF_CRON_SECRET') || (await db.from('pf_ajustes').select('valor').eq('clave', 'cron_secret').maybeSingle()).data?.valor;
  return !!s && await resumen(s) === await resumen(dado);
}

async function conSesion(a: string, u: number, b: Cuerpo) {
  const id = Number(b.id) || 0;
  switch (a) {
    case 'inicio': return await rpc('pf_inicio', { p_u: u });
    case 'peticion': { const p = await rpc('pf_peticion', { p_u: u, p_id: id }); if (!p) throw new Fallo('Petición no encontrada', 404); return p; }
    case 'nueva': return { id: await rpc('pf_crear', { p_u: u, p_local: Number(b.local) || null, p_tema: Number(b.tema) || null, p_urgente: !!b.urgente, p_dato: String(b.dato || ''), p_texto: String(b.texto || ''), p_adjuntos: await comprobarAdjuntos(lista(b.adjuntos)) }) };
    case 'escribir': await rpc('pf_escribir', { p_u: u, p_id: id, p_texto: String(b.texto || ''), p_adjuntos: await comprobarAdjuntos(lista(b.adjuntos)) }); return { ok: true };
    case 'resolver': { const v = Number(b.valoracion); await rpc('pf_resolver', { p_u: u, p_id: id, p_valoracion: v >= 1 && v <= 5 ? Math.round(v) : null }); return { ok: true }; }
    case 'leer': { const c = await rpc('pf_contenido', { p_u: u, p_id: id }); if (!c) throw new Fallo('Ya no está publicado', 404); await rpc('pf_leido', { p_u: u, p_id: id }); return c; }
    case 'subida': return await subida(u, b);
    case 'archivo': {
      const r = await rpc('pf_archivo', { p_u: u, p_mensaje: Number(b.mensaje) || null, p_i: Number(b.i) || 0, p_contenido: Number(b.contenido) || null });
      if (!r) throw new Fallo('Archivo no encontrado', 404);
      return { url: await st.urlFirmada(r, 120) };
    }
  }
  throw new Fallo('Acción no válida');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const b: Cuerpo = await req.json().catch(() => ({})) || {};
  const a = String(b.action || '');
  try {
    if (a === 'tick') {
      if (!(await cronValido(req.headers.get('x-cron-secret') || ''))) return json({ error: 'No autorizado' }, 401);
      const avisos = await rpc('tk_repaso', {});
      await rpc('pf_limpiar', {});
      return json({ avisos, invitaciones: await enviarInvitaciones(), correos: await enviarCola(50) });
    }
    if (a === 'enviar') {
      const u = await usuarioDePeticion(req);
      if (!u || u === 'no_miembro') return json({ error: 'Inicia sesión de nuevo' }, 401);
      const buzon = await remitente().then(() => true, () => false);
      return json({ buzon, invitaciones: await enviarInvitaciones(), correos: await enviarCola(20) });
    }
    if (a === 'entrar') return json(await entrar(req, b));
    if (a === 'codigo') {
      const id = await comprobarCodigo(db, String(b.reto || ''), String(b.codigo || ''));
      if (!id) throw new Fallo('El código no es correcto o ha caducado', 401);
      return json(await abrirSesion(id, (await usuario(id)).email, await crearLlave(db, id, 'dispositivo')));
    }
    if (a === 'olvido') return json(await olvido(req, b));
    if (a === 'clave') return json(await ponerClave(b));
    const s = req.headers.get('x-portal-sesion') || '';
    if (a === 'salir') { await quitarLlave(db, 'sesion', s); return json({ ok: true }); }
    const u = await usuarioDeLlave(db, 'sesion', s);
    if (!u) return json({ error: 'Tu sesión ha terminado. Vuelve a entrar.', codigo: 'sesion' }, 401);
    return json(await conSesion(a, u, b));
  } catch (e) {
    if (e instanceof Fallo) return json({ error: e.message }, e.status);
    console.error('portal-franquiciado', a, (e as Error).message);
    return json({ error: 'No se ha podido completar. Inténtalo de nuevo.' }, 500);
  }
});
