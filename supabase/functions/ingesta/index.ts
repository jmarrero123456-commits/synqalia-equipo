// synqalia · función «ingesta» (18/12/2026): puerta de entrada de los robots del servidor propio de la UE
// (servidor/robots). Usos: informes de Maxneo y los resúmenes diarios de Dunasoft (salones de Canarias) y Square
// (salones Mondame de Tenerife).
// verify_jwt = false: el robot no es un usuario. Se identifica con su token (cabecera x-robot-token), del que solo
// guardamos el resumen SHA-256 con ROBOT_PEPPER. El robot SOLO puede subir archivos y avisar de que están listos:
// no lee ningún dato de Synqalia. El procesado de cada archivo va después, en segundo plano.
// Acciones del robot:   latido · subida {tipo, periodo, nombre, tamano, sha256} · listo {id}
// Acciones del equipo (sesión de Synqalia, rol admin): robots · nuevo_robot {nombre, origen} · baja_robot {id}
// Portable: solo fetch, variables de entorno, lib/auth, lib/storage y SQL estándar; Deno.serve se cambia por Node.
import { clienteServicio, usuarioDePeticion } from '../_shared/auth.ts';
import { almacen, nombreSeguro } from '../_shared/storage.ts';
import { env } from '../_shared/env.ts';

const db = clienteServicio();
const st = almacen(db);
const BUCKET = 'ingestas';
const ORIGENES = ['maxneo', 'dunasoft', 'square'];
const EXT = /\.(xlsx|xls|csv|pdf|json|txt|zip)$/i;
const MAX_BYTES = 100 * 1024 * 1024;
const cors = {
  'Access-Control-Allow-Origin': env('APP_ORIGEN') || 'https://app.synqalia.com',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
class Fallo extends Error { constructor(m: string, public status = 400) { super(m); } }

async function resumen(v: string): Promise<string> {
  const pepper = env('ROBOT_PEPPER');
  if (!pepper) throw new Fallo('Falta ROBOT_PEPPER en las variables de entorno', 500);
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pepper + '|' + v));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function tokenNuevo(): string {
  const a = new Uint8Array(32); crypto.getRandomValues(a);
  return 'rbt_' + btoa(String.fromCharCode(...a)).replace(/[+/=]/g, (x) => ({ '+': '-', '/': '_', '=': '' } as any)[x]);
}
async function audit(company: string, accion: string, detalle: Record<string, unknown>) {
  await db.from('audit_log').insert({ company_id: company, accion, detalle });
}
const ipDe = (req: Request) => (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || null;

// ---------- robot ----------
async function robotDePeticion(req: Request) {
  const t = req.headers.get('x-robot-token') || '';
  if (!/^rbt_[A-Za-z0-9_-]{40,}$/.test(t)) return null;
  const { data: r } = await db.from('robots').select('*').eq('token_hash', await resumen(t)).eq('activo', true).maybeSingle();
  if (!r) return null;
  await db.from('robots').update({ ultimo_at: new Date().toISOString(), ultimo_ip: ipDe(req) }).eq('id', r.id);
  return r;
}

async function subida(r: any, b: any) {
  const tipo = String(b.tipo || ''), periodo = b.periodo ? String(b.periodo) : null;
  const nombre = nombreSeguro(String(b.nombre || '')), tamano = Number(b.tamano || 0);
  const sha = String(b.sha256 || '').toLowerCase();
  if (!/^[a-z0-9_]{2,40}$/.test(tipo)) throw new Fallo('Tipo de informe no válido');
  if (periodo && !/^\d{4}-\d{2}(-\d{2})?$/.test(periodo)) throw new Fallo('Periodo no válido (AAAA-MM o AAAA-MM-DD)');
  if (!EXT.test(nombre)) throw new Fallo('Tipo de archivo no admitido');
  if (!(tamano > 0 && tamano <= MAX_BYTES)) throw new Fallo('Tamaño no válido (máximo 100 MB)');
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Fallo('Falta la huella sha256 del archivo');
  // El mismo archivo ya recibido no se vuelve a subir.
  const { data: dup } = await db.from('ingestas').select('id').eq('company_id', r.company_id).eq('origen', r.origen)
    .eq('sha256', sha).in('estado', ['recibida', 'procesando', 'procesada']).limit(1).maybeSingle();
  if (dup) return { duplicada: true, id: dup.id };
  const { data: ing, error } = await db.from('ingestas').insert({ company_id: r.company_id, robot_id: r.id, origen: r.origen,
    tipo, periodo, nombre, tamano, sha256: sha, archivo_ref: 'pendiente' }).select('id').single();
  if (error) throw error;
  const path = `${r.company_id}/${r.origen}/${ing.id}-${nombre}`;
  const up = await st.urlSubida(BUCKET, path);
  await db.from('ingestas').update({ archivo_ref: up.ref }).eq('id', ing.id);
  return { id: ing.id, url: up.url };
}

async function listo(r: any, b: any) {
  const { data: ing } = await db.from('ingestas').select('*').eq('id', Number(b.id)).eq('robot_id', r.id).maybeSingle();
  if (!ing) throw new Fallo('Ingesta no encontrada', 404);
  if (ing.estado !== 'subiendo') return { ok: true, estado: ing.estado };
  if (!(await st.existe(ing.archivo_ref))) throw new Fallo('El archivo no ha llegado; vuelve a subirlo');
  await db.from('ingestas').update({ estado: 'recibida', recibida_at: new Date().toISOString() }).eq('id', ing.id);
  if (ing.origen === 'dunasoft' && ing.tipo === 'dunasoft_dia') return await procesarJson(ing, 'dunasoft_cargar_servicio');
  if (ing.origen === 'square' && ing.tipo === 'square_dia') return await procesarJson(ing, 'square_cargar_servicio');
  return { ok: true, estado: 'recibida' };
}

// Dunasoft y Square: el robot ya manda el JSON normalizado (ventas del mes, estilistas; en Dunasoft también stock y
// salidas). Lo carga una función SQL estándar.
async function procesarJson(ing: any, funcion: string) {
  await db.from('ingestas').update({ estado: 'procesando' }).eq('id', ing.id);
  try {
    const p = JSON.parse(new TextDecoder().decode(await st.bajar(ing.archivo_ref)));
    p.archivo = ing.nombre;
    const { data, error } = await db.rpc(funcion, { p_company: ing.company_id, p });
    if (error) throw error;
    await db.from('ingestas').update({ estado: 'procesada', procesada_at: new Date().toISOString(), error: null }).eq('id', ing.id);
    return { ok: true, estado: 'procesada', resultado: data };
  } catch (e) {
    const msg = (e as Error).message || String(e);
    await db.from('ingestas').update({ estado: 'error', error: msg.slice(0, 500) }).eq('id', ing.id);
    console.error('ingesta', ing.origen, ing.id, msg);
    return { ok: false, estado: 'error' };
  }
}

// ---------- equipo (solo administradores) ----------
async function admin(req: Request) {
  const u = await usuarioDePeticion(req);
  if (!u || u === 'no_miembro') throw new Fallo('Inicia sesión', 401);
  if (u.rol !== 'admin') throw new Fallo('Solo un administrador puede hacerlo', 403);
  return u;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no admitido' }, 405);
  let b: any = {};
  try { b = await req.json(); } catch { /* cuerpo vacío */ }
  const a = String(b.accion || '');
  try {
    if (['latido', 'subida', 'listo'].includes(a)) {
      const r = await robotDePeticion(req);
      if (!r) return json({ error: 'Robot no autorizado' }, 401);
      if (a === 'latido') return json({ ok: true, robot: r.nombre, origen: r.origen });
      if (a === 'subida') return json(await subida(r, b));
      return json(await listo(r, b));
    }
    const u = await admin(req);
    if (a === 'robots') {
      const { data } = await db.from('robots').select('id,nombre,origen,activo,ultimo_at,created_at').eq('company_id', u.companyId).order('id');
      return json({ robots: data || [] });
    }
    if (a === 'nuevo_robot') {
      const nombre = String(b.nombre || '').trim().slice(0, 80), origen = String(b.origen || '');
      if (!nombre) throw new Fallo('Ponle un nombre al robot');
      if (!ORIGENES.includes(origen)) throw new Fallo('Origen no admitido');
      const token = tokenNuevo();
      const { data, error } = await db.from('robots').insert({ company_id: u.companyId, nombre, origen,
        token_hash: await resumen(token), creado_por: u.email }).select('id').single();
      if (error) throw error;
      // El token se enseña una sola vez: se copia a las variables del servidor (SYNQALIA_ROBOT_TOKEN).
      return json({ id: data.id, token });
    }
    if (a === 'baja_robot') {
      const { data } = await db.from('robots').update({ activo: false }).eq('id', Number(b.id)).eq('company_id', u.companyId).select('id').maybeSingle();
      if (!data) throw new Fallo('Robot no encontrado', 404);
      await audit(u.companyId, 'robot.baja_por', { robot: data.id, por: u.email });
      return json({ ok: true });
    }
    return json({ error: 'Acción no válida' }, 400);
  } catch (e) {
    const s = e instanceof Fallo ? e.status : 400;
    if (!(e instanceof Fallo)) console.error('ingesta', a, (e as Error).message);
    return json({ error: e instanceof Fallo ? e.message : 'No se ha podido completar. Inténtalo de nuevo.' }, s);
  }
});
