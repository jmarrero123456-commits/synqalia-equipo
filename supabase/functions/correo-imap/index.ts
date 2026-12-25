// Silaquia · función correo-imap (25/12/2026): buzones de cualquier proveedor (dominio propio, DonDominio, OVH…) por IMAP y SMTP,
// en directo, sin copiar el correo a la base de datos. Misma forma de datos que «buzon» (Outlook) y «gmail».
//
// POST { op, … } con la sesión de Silaquia. Operaciones: cuentas, detectar, conectar (también cambia contraseña, alias o firma),
// desconectar, carpetas, lista, hilo, abrir, adjunto, leido, bandera, mover, eliminar, carpetaNueva, redactar, personas.
//
// Seguridad: la contraseña del buzón se guarda cifrada (AES-GCM, TOKEN_KEY) y no se devuelve nunca; solo se conecta con TLS y
// certificado válido, a puertos de correo y a direcciones públicas; cada consulta filtra por empresa y dueño, además de RLS.
// Por ahora solo conecta buzones el administrador. Variables: TOKEN_KEY, CORREO_EMPRESA (por defecto «neuparedis»).
import { resolve4, resolve6, resolveMx } from 'node:dns/promises';
import { clienteServicio, type Usuario, usuarioDePeticion } from '../_shared/auth.ts';
import { cifrar, descifrar } from '../_shared/cifrado.ts';
import { env } from '../_shared/env.ts';
import * as correo from '../_shared/correo-imap.ts';
import { ipPublica, PROVEEDORES, proveedorPorMx } from '../_shared/correo-proveedores.ts';

// Los buzones de Pulima, Zottelo… no son de Provalliance: van a la empresa de Jaime, no a la de su ficha de miembro.
const EMPRESA = env('CORREO_EMPRESA') || 'neuparedis';
const CLAVE_MALA = 'El proveedor ya no acepta la contraseña de este buzón. Escríbela otra vez desde el menú de cuentas.';
const COLORES = ['#0f766e', '#b45309', '#7c3aed', '#be185d', '#4d7c0f', '#0369a1'];
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
// deno-lint-ignore no-explicit-any
type Any = any;
const db = clienteServicio();
const DIR = /^[^@\s<>",;:]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

async function auditar(owner: string, accion: string, detalle: Record<string, unknown>) {
  const { error } = await db.from('audit_log').insert({ company_id: EMPRESA, owner, accion, detalle });
  if (error) console.error('correo-imap auditoría', error.message);
}
async function ipDe(host: string): Promise<string> {
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^[\d.]+$/.test(host)) throw new correo.ErrorBuzon(`«${host}» no es un nombre de servidor válido`);
  const ips = [...await resolve4(host).catch(() => []), ...await resolve6(host).catch(() => [])];
  if (!ips.length) throw new correo.ErrorBuzon(`No se encuentra el servidor «${host}»`);
  if (!ips.every(ipPublica)) throw new correo.ErrorBuzon(`El servidor «${host}» no está permitido`);
  return ips[0]; // se conecta a la dirección ya comprobada; el certificado se valida con el nombre
}
const buzones = (u: Usuario) => db.from('correo_buzones').select('*').eq('company_id', EMPRESA).eq('owner', u.id);
async function aBuzon(a: Any): Promise<correo.Buzon> {
  const [ip1, ip2] = await Promise.all([ipDe(a.imap_host), ipDe(a.smtp_host)]);
  return {
    id: a.id, email: a.email, nombre: a.nombre || '', usuario: a.usuario, clave: await descifrar(a.clave), alias: a.alias || [], firma: a.firma || '', color: a.color,
    imap: { host: a.imap_host, ip: ip1, puerto: a.imap_puerto }, smtp: { host: a.smtp_host, ip: ip2, puerto: a.smtp_puerto },
  };
}
const publica = (a: Any) => ({
  id: a.id, ref: `i~${a.id}~cuenta`, email: a.email, nombre: a.nombre || null, color: a.color, conectada: a.last_error !== 'clave', desde: a.connected_at,
  imap: true, identidades: [{ email: a.email, nombre: a.nombre || '' }, ...(a.alias || [])], firma: a.firma || '', usuario: a.usuario,
  servidores: { imap_host: a.imap_host, smtp_host: a.smtp_host, smtp_puerto: a.smtp_puerto },
});

async function detectar(b: Any) {
  const email = String(b.email || '').trim().toLowerCase();
  if (!DIR.test(email)) throw new correo.ErrorBuzon('Escribe la dirección completa, por ejemplo hola@tudominio.es');
  const mx = (await resolveMx(email.split('@')[1]).catch(() => [])).sort((x, y) => x.priority - y.priority).map((x) => x.exchange.toLowerCase().replace(/\.$/, ''));
  return { proveedor: proveedorPorMx(mx), proveedores: PROVEEDORES };
}
async function conectar(u: Usuario, b: Any) {
  const email = String(b.email || '').trim().toLowerCase();
  if (!DIR.test(email)) throw new correo.ErrorBuzon('Escribe la dirección completa, por ejemplo hola@tudominio.es');
  const { data: prev } = await buzones(u).eq('email', email).maybeSingle();
  const clave = String(b.clave || '');
  if (!clave && !prev) throw new correo.ErrorBuzon('Escribe la contraseña del buzón');
  const imap_host = String(b.imap_host || prev?.imap_host || '').trim().toLowerCase(), smtp_host = String(b.smtp_host || prev?.smtp_host || '').trim().toLowerCase();
  const smtp_puerto = Number(b.smtp_puerto || prev?.smtp_puerto || 465);
  if (!imap_host || !smtp_host) throw new correo.ErrorBuzon('Faltan los servidores de entrada y salida');
  if (![465, 587].includes(smtp_puerto)) throw new correo.ErrorBuzon('El puerto de salida tiene que ser 465 o 587');
  // sin contraseña nueva no se cambian los servidores: la guardada no puede acabar en otro sitio
  if (!clave && (imap_host !== prev.imap_host || smtp_host !== prev.smtp_host)) throw new correo.ErrorBuzon('Para cambiar los servidores, escribe otra vez la contraseña');
  const limpio = (s: unknown, n: number) => String(s || '').replace(/[\r\n<>"]+/g, ' ').trim().slice(0, n);
  const alias: correo.Identidad[] = [];
  for (const a of (Array.isArray(b.alias) ? b.alias : prev?.alias || []).slice(0, 20)) {
    const e = String(a?.email || '').trim().toLowerCase();
    if (!e) continue;
    if (!DIR.test(e)) throw new correo.ErrorBuzon(`«${e}» no es una dirección válida`);
    if (e.split('@')[1] !== email.split('@')[1]) throw new correo.ErrorBuzon(`«${e}» tiene que ser del mismo dominio que ${email}`);
    if (e !== email && !alias.some((x) => x.email === e)) alias.push({ email: e, nombre: limpio(a.nombre, 80) });
  }
  const { count } = await db.from('correo_buzones').select('id', { count: 'exact', head: true }).eq('company_id', EMPRESA).eq('owner', u.id);
  const fila: Any = {
    company_id: EMPRESA, owner: u.id, email, nombre: limpio(b.nombre ?? prev?.nombre, 80), usuario: limpio(b.usuario || prev?.usuario || email, 200),
    clave: clave ? await cifrar(clave) : prev.clave, imap_host, imap_puerto: 993, smtp_host, smtp_puerto, alias,
    firma: String(b.firma ?? prev?.firma ?? '').slice(0, 2000), color: prev?.color || COLORES[(count || 0) % COLORES.length],
    last_ok: new Date().toISOString(), last_error: null,
  };
  await correo.comprobar(await aBuzon({ ...fila, id: prev?.id || 'nuevo' })); // entrada y salida, antes de guardar nada
  const { data, error } = await db.from('correo_buzones').upsert(fila, { onConflict: 'company_id,owner,email' }).select('*').single();
  if (error) { console.error('correo-imap guardar', error.message); throw new Error('No se pudo guardar el buzón'); }
  await auditar(u.id, prev ? (clave ? 'correo.clave' : 'correo.ajustes') : 'correo.conectar', { cuenta: email, servidor: imap_host, alias: alias.map((a) => a.email) });
  return { cuenta: publica(data) };
}
async function desconectar(u: Usuario, b: Any) {
  const id = correo.partirRef(b.cuenta)?.buzon;
  if (!id) throw new correo.ErrorBuzon('Falta el buzón');
  const { data } = await db.from('correo_buzones').delete().eq('company_id', EMPRESA).eq('owner', u.id).eq('id', id).select('email').maybeSingle();
  correo.cerrarBuzones();
  if (data) await auditar(u.id, 'correo.desconectar', { cuenta: data.email });
  return { ok: true };
}
async function accion(u: Usuario, z: correo.Buzon, b: Any) {
  switch (b.op) {
    case 'carpetas': return await correo.carpetas(z);
    case 'lista': return await correo.lista(z, b);
    case 'hilo': return await correo.hilo(z, b);
    case 'abrir': return await correo.abrir(z, b);
    case 'adjunto': {
      const a = await correo.adjunto(z, b);
      await auditar(u.id, 'correo.adjunto', { cuenta: z.email, archivo: a.nombre });
      return { nombre: a.nombre, tipo: a.tipo, b64: a.b64 };
    }
    case 'leido': return await correo.marcar(z, b, '\\Seen');
    case 'bandera': return await correo.marcar(z, b, '\\Flagged');
    case 'mover': return await correo.mover(z, b);
    case 'eliminar': return await correo.mover(z, { ...b, destino: 'deleteditems' });
    case 'carpetaNueva': return await correo.carpetaNueva(z, b.nombre);
    case 'personas': return await correo.sugerencias(z, b.q);
    case 'redactar': {
      const r = await correo.redactar(z, b);
      if (r.enviado) await auditar(u.id, 'correo.enviar', { cuenta: z.email, desde: r.desde, tipo: String(b.tipo) });
      return r;
    }
  }
  throw new correo.ErrorBuzon('Esta operación todavía no está disponible para este buzón');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'método' }, 405);
  const b = await req.json().catch(() => ({}));
  const u = await usuarioDePeticion(req);
  if (!u) return json({ error: 'Inicia sesión' }, 401);
  if (u === 'no_miembro') return json({ error: 'No eres miembro de Silaquia' }, 403);
  const permitido = u.rol === 'admin';
  if (b.op === 'cuentas' && !permitido) return json({ cuentas: [], permitido });
  if (!permitido) return json({ error: 'Por ahora, solo el administrador puede conectar otros buzones' }, 403);
  let id: string | undefined;
  try {
    if (b.op === 'cuentas') {
      const { data, error } = await buzones(u).order('connected_at');
      if (error) throw new Error('No se pudieron leer los buzones');
      return json({ cuentas: (data || []).map(publica), permitido });
    }
    if (b.op === 'detectar') return json(await detectar(b));
    if (b.op === 'conectar') return json(await conectar(u, b));
    if (b.op === 'desconectar') return json(await desconectar(u, b));
    id = [b.id, b.conv, Array.isArray(b.ids) ? b.ids[0] : null, b.carpeta, b.next, b.cuenta, b.destino].map((x) => correo.partirRef(x)?.buzon).find(Boolean);
    if (!id) return json({ error: 'Falta el buzón' }, 400);
    const { data: a } = await buzones(u).eq('id', id).maybeSingle();
    if (!a) return json({ error: 'Ese buzón no está conectado' }, 400);
    // con la contraseña ya rechazada no se insiste: el proveedor podría bloquear el buzón
    if (a.last_error === 'clave') return json({ error: CLAVE_MALA }, 400);
    const r = await accion(u, await aBuzon(a), b);
    if (a.last_error || !a.last_ok || Date.now() - Date.parse(a.last_ok) > 3600000) {
      await db.from('correo_buzones').update({ last_ok: new Date().toISOString(), last_error: null }).eq('company_id', EMPRESA).eq('owner', u.id).eq('id', id);
    }
    return json(r);
  } catch (e) {
    const x = e as Any;
    if (x instanceof correo.ErrorBuzon) {
      if (id && x.motivo === 'clave') {
        await db.from('correo_buzones').update({ last_error: 'clave' }).eq('company_id', EMPRESA).eq('owner', u.id).eq('id', id);
        return json({ error: CLAVE_MALA }, 400);
      }
      return json({ error: x.message }, 400);
    }
    console.error('correo-imap', b.op, x?.message);
    return json({ error: 'No se ha podido completar. Prueba otra vez en un momento.' }, 400);
  }
});
