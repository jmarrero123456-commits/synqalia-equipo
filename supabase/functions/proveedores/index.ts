// synqalia · función «proveedores» (18/12/2026): servidor del portal de proveedores (proveedores.html).
// verify_jwt = false: el proveedor no tiene sesión de Supabase. Cada petición del portal lleva su sesión propia
// (cabecera x-proveedor-sesion, lib/auth del proveedor) y TODO se filtra aquí por su correo y sus invitaciones activas.
// Acciones del portal:
//   codigo {email} · entrar {email, codigo} · salir · mis · adjunto {sol, i} · archivo {oferta|factura}
//   subida {inv, tipo: 'presupuesto'|'factura', nombre, tamano, mime} · oferta {inv, importe, plazo, validez, numero, plan, notas, archivo}
//   factura {oferta, tipo, numero, concepto, importe, fecha_factura, vencimiento, archivo} · reclamar {factura, nota}
// Acciones del equipo (con su sesión de Synqalia): enviar (manda ya la cola de correos).
// Programada (cabecera x-cron-secret = PROV_CRON_SECRET o prov_ajustes.cron_secret): tick (cola de correos y limpieza).
// Portable: solo fetch, variables de entorno y SQL estándar; Deno.serve se cambia por un servidor HTTP de Node.
import { clienteServicio, usuarioDePeticion } from '../_shared/auth.ts';
import { entrar, limpiar, normEmail, nuevoCodigo, proveedorDeSesion, salir } from '../_shared/auth-proveedor.ts';
import { correoSistema, enviarCorreo } from '../_shared/correo.ts';
import { almacen, deRef, nombreSeguro } from '../_shared/storage.ts';
import { env } from '../_shared/env.ts';

const db = clienteServicio();
const st = almacen(db);
const NOMBRE = 'Obras Provalliance'; // remitente visible si no hay CORREO_NOMBRE
const PORTAL = () => env('PORTAL_URL') || 'https://app.synqalia.com/proveedores.html';
const cors = {
  'Access-Control-Allow-Origin': env('PORTAL_ORIGEN') || '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-proveedor-sesion',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
class Fallo extends Error { constructor(m: string, public status = 400) { super(m); } }
const hoy = () => new Date().toISOString().slice(0, 10);
const MIMES = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_MB = 25;

async function audit(company: string, accion: string, detalle: Record<string, unknown>) {
  await db.from('audit_log').insert({ company_id: company, accion, detalle });
}
async function avisar(sol: number, titulo: string, texto: string, actor: string) {
  const { error } = await db.rpc('prov_avisar', { p_sol: sol, p_titulo: titulo, p_texto: texto, p_actor: 'proveedor:' + actor });
  if (error) console.error('prov_avisar', error.message);
}

// ---------- acceso del proveedor ----------
async function invitacionesActivas(email: string) {
  const { data, error } = await db.from('prov_invitaciones').select('*').eq('email', email).neq('estado', 'retirada');
  if (error) throw error;
  const ahora = Date.now();
  return (data || []).filter((i: any) => !i.caduca_at || new Date(i.caduca_at).getTime() > ahora);
}
async function miInvitacion(email: string, inv: unknown) {
  const i = (await invitacionesActivas(email)).find((x: any) => x.id === Number(inv));
  if (!i) throw new Fallo('No tenéis acceso a esta solicitud', 403);
  const { data: s } = await db.from('prov_solicitudes').select('*').eq('id', i.solicitud_id).single();
  if (!s || s.company_id !== i.company_id) throw new Fallo('Solicitud no encontrada', 404);
  return { i, s };
}
const ESTADO_OF: Record<string, string> = {
  enviada: 'En revisión', elegida: 'En revisión', sustituida: 'Versión anterior', aceptada: 'Aceptado',
  cambio: 'Os piden un cambio', rechazada: 'Rechazado', no_adjudicada: 'No adjudicado',
};
const ESTADO_FAC: Record<string, string> = {
  recibida: 'En revisión', validada: 'Validada', enviada: 'Enviada a financiero', cambio: 'Os piden un cambio',
  rechazada: 'Rechazada', anulada: 'Anulada',
};
const nombreRef = (r: string) => decodeURIComponent(String(r).split('/').pop() || '').replace(/^portal-\d+-\d+-/, '').replace(/^\d+-/, '');
// Puede reclamar: enviada a financiero y pasada la fecha de pago prevista (o 30 días desde el envío si no hay fecha).
function puedeReclamar(f: any, recs: any[]) {
  if (f.estado !== 'enviada' || recs.some((r) => r.estado === 'abierta')) return { si: false, cuando: null };
  const lim = f.fecha_pago || (f.enviada_at ? new Date(new Date(f.enviada_at).getTime() + 30 * 86400_000).toISOString().slice(0, 10) : null);
  if (!lim) return { si: false, cuando: null };
  return { si: lim < hoy(), cuando: lim };
}

async function mis(email: string) {
  const invs = await invitacionesActivas(email);
  if (!invs.length) return { email, solicitudes: [], facturas: [] };
  const ids = invs.map((i: any) => i.id);
  const [{ data: sols }, { data: ofs }, { data: facs }] = await Promise.all([
    db.from('prov_solicitudes').select('*').in('id', invs.map((i: any) => i.solicitud_id)),
    db.from('prov_ofertas').select('*').in('invitacion_id', ids).order('version', { ascending: false }),
    db.from('prov_facturas').select('*').in('invitacion_id', ids).order('id', { ascending: false }),
  ]);
  const facIds = (facs || []).map((f: any) => f.id);
  const { data: recs } = facIds.length ? await db.from('prov_reclamaciones').select('*').in('factura_id', facIds).order('id') : { data: [] };
  // primera entrada: queda apuntado que la ha visto
  const nuevas = invs.filter((i: any) => !i.vista_at).map((i: any) => i.id);
  if (nuevas.length) await db.from('prov_invitaciones').update({ vista_at: new Date().toISOString(), estado: 'vista' }).in('id', nuevas).eq('estado', 'invitada');
  const solicitudes = invs.map((i: any) => {
    const s = (sols || []).find((x: any) => x.id === i.solicitud_id); if (!s) return null;
    const o = (ofs || []).filter((x: any) => x.invitacion_id === i.id);
    const ult = o[0];
    const bloqueada = o.some((x: any) => ['elegida', 'aceptada'].includes(x.estado)) || s.estado !== 'abierta';
    const puede = !bloqueada && (s.fecha_limite >= hoy() || ult?.estado === 'cambio');
    const estado = ult ? ESTADO_OF[ult.estado] : (s.fecha_limite < hoy() || s.estado !== 'abierta' ? 'Plazo cerrado' : 'Por enviar');
    return {
      inv: i.id, obra: s.obra, poblacion: s.poblacion, capitulo: s.capitulo, descripcion: s.descripcion, fecha_limite: s.fecha_limite,
      adjuntos: (s.adjuntos || []).map((r: string, k: number) => ({ i: k, nombre: nombreRef(r) })),
      puede_enviar: puede, estado, codigo_estado: ult?.estado || (puede ? 'pendiente' : 'cerrada'), caduca_at: i.caduca_at,
      ofertas: o.map((x: any) => ({ id: x.id, version: x.version, importe: x.importe, plazo: x.plazo, validez: x.validez, numero: x.numero,
        plan: x.plan, notas: x.notas, archivo: nombreRef(x.archivo), estado: ESTADO_OF[x.estado], codigo_estado: x.estado,
        comentario: ['cambio', 'rechazada'].includes(x.estado) ? x.comentario : null, created_at: x.created_at, decidida_at: x.decidida_at })),
      aceptada: o.find((x: any) => x.estado === 'aceptada')?.id || null,
    };
  }).filter(Boolean);
  const facturas = (facs || []).map((f: any) => {
    const i = invs.find((x: any) => x.id === f.invitacion_id); const s = (sols || []).find((x: any) => x.id === i?.solicitud_id);
    const rs = (recs || []).filter((r: any) => r.factura_id === f.id);
    const pr = puedeReclamar(f, rs);
    return { id: f.id, obra: s?.obra, capitulo: s?.capitulo, tipo: f.tipo, numero: f.numero, concepto: f.concepto, importe: f.importe,
      fecha_factura: f.fecha_factura, vencimiento: f.vencimiento, archivo: nombreRef(f.archivo), estado: ESTADO_FAC[f.estado], codigo_estado: f.estado,
      comentario: ['cambio', 'rechazada', 'anulada'].includes(f.estado) ? f.comentario : null, fecha_pago: f.fecha_pago, enviada_at: f.enviada_at,
      validada: ['validada', 'enviada'].includes(f.estado), created_at: f.created_at, puede_reclamar: pr.si, reclamar_desde: pr.cuando,
      reclamaciones: rs.map((r: any) => ({ nota: r.nota, estado: r.estado, respuesta: r.respuesta, created_at: r.created_at, atendida_at: r.atendida_at })) };
  });
  return { email, solicitudes, facturas };
}

// Ruta de subida del proveedor: en los archivos de la ficha (bucket equipo), marcada con su invitación.
function rutaSubida(s: any, inv: number, nombre: string) {
  return `${s.board_id}/${s.item_id}/portal-${inv}-${Date.now()}-${nombreSeguro(nombre)}`;
}
function archivoDe(s: any, inv: number, r: unknown) {
  const x = deRef(String(r || ''));
  if (!x || x.bucket !== 'equipo' || !x.path.startsWith(`${s.board_id}/${s.item_id}/portal-${inv}-`)) throw new Fallo('Archivo no válido');
  return `sq:equipo/${x.path}`;
}
const numero = (v: unknown) => { const n = Number(String(v ?? '').replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN; };
const fecha = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const texto = (v: unknown, n = 500) => (String(v ?? '').trim().slice(0, n) || null);

async function subida(email: string, b: any) {
  const { i, s } = await miInvitacion(email, b.inv);
  if (!MIMES.includes(String(b.mime || ''))) throw new Fallo('Sube un PDF o una imagen (JPG o PNG)');
  if (!(Number(b.tamano) > 0) || Number(b.tamano) > MAX_MB * 1024 * 1024) throw new Fallo(`El archivo pasa de ${MAX_MB} MB`);
  if (b.tipo === 'factura') {
    const { data: ac } = await db.from('prov_ofertas').select('id').eq('invitacion_id', i.id).eq('estado', 'aceptada').limit(1);
    if (!ac?.length) throw new Fallo('Solo se suben facturas de presupuestos aceptados');
  }
  const r = await st.urlSubida('equipo', rutaSubida(s, i.id, String(b.nombre || 'archivo')));
  return { url: r.url, ref: r.ref };
}

async function oferta(email: string, b: any) {
  const { i, s } = await miInvitacion(email, b.inv);
  const { data: prev } = await db.from('prov_ofertas').select('*').eq('invitacion_id', i.id).order('version', { ascending: false });
  const ult = prev?.[0];
  if (s.estado !== 'abierta' || prev?.some((x: any) => ['elegida', 'aceptada'].includes(x.estado))) throw new Fallo('Esta solicitud ya no admite presupuestos');
  if (s.fecha_limite < hoy() && ult?.estado !== 'cambio') throw new Fallo('El plazo para enviar presupuesto terminó el ' + s.fecha_limite.split('-').reverse().join('/'));
  const imp = numero(b.importe); if (!(imp > 0)) throw new Fallo('Escribe el importe sin IVA');
  const archivo = archivoDe(s, i.id, b.archivo);
  if (!(await st.existe(archivo))) throw new Fallo('No encontramos el PDF subido; vuelve a adjuntarlo');
  const plan = (Array.isArray(b.plan) ? b.plan : []).slice(0, 4).map((h: any) => ({ pct: numero(h.pct), cuando: texto(h.cuando, 80), fecha: fecha(h.fecha) }))
    .filter((h: any) => h.pct > 0 && h.pct <= 100);
  if (plan.length && Math.abs(plan.reduce((a: number, h: any) => a + h.pct, 0) - 100) > 0.5) throw new Fallo('Los pagos del plan tienen que sumar 100 %');
  if (ult && ['enviada', 'cambio'].includes(ult.estado)) await db.from('prov_ofertas').update({ estado: 'sustituida' }).eq('invitacion_id', i.id).in('estado', ['enviada', 'cambio']);
  const { data: o, error } = await db.from('prov_ofertas').insert({ company_id: i.company_id, solicitud_id: s.id, invitacion_id: i.id,
    version: (ult?.version || 0) + 1, importe: imp, plazo: texto(b.plazo, 80), validez: fecha(b.validez), numero: texto(b.numero, 60),
    plan, notas: texto(b.notas, 1000), archivo }).select().single();
  if (error) throw error;
  await audit(i.company_id, 'proveedor.oferta_enviada', { oferta: o.id, solicitud: s.id, email, importe: imp, version: o.version });
  await avisar(s.id, `${i.empresa} ha enviado su presupuesto`, `${s.obra}${s.capitulo ? ' · ' + s.capitulo : ''} · ${imp.toLocaleString('es-ES')} € sin IVA${o.version > 1 ? ' · versión ' + o.version : ''}`, email);
  return { ok: true, id: o.id };
}

async function factura(email: string, b: any) {
  const { data: o } = await db.from('prov_ofertas').select('*').eq('id', Number(b.oferta)).eq('estado', 'aceptada').maybeSingle();
  if (!o) throw new Fallo('Presupuesto no encontrado');
  const { i, s } = await miInvitacion(email, o.invitacion_id);
  const imp = numero(b.importe); if (!(imp > 0)) throw new Fallo('Escribe el importe de la factura');
  const num = texto(b.numero, 60); if (!num) throw new Fallo('Escribe el número de factura');
  const venc = fecha(b.vencimiento); if (!venc) throw new Fallo('Indica la fecha de vencimiento de la factura');
  const tipo = b.tipo === 'certificacion' ? 'certificacion' : 'factura';
  const archivo = archivoDe(s, i.id, b.archivo);
  if (!(await st.existe(archivo))) throw new Fallo('No encontramos el PDF subido; vuelve a adjuntarlo');
  const lid = 'pf' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  const { data: f, error } = await db.from('prov_facturas').insert({ company_id: i.company_id, invitacion_id: i.id, oferta_id: o.id, item_id: s.item_id,
    tipo, numero: num, concepto: texto(b.concepto, 200), importe: imp, fecha_factura: fecha(b.fecha_factura), vencimiento: venc, archivo,
    linea_id: lid, fecha_pago: venc }).select().single();
  if (error) throw error;
  const ahora = new Date().toISOString();
  const linea = { id: lid, tipo, proveedor: i.empresa, proveedor_id: i.empresa_id ?? undefined, categoria: s.capitulo ?? undefined,
    concepto: [num, texto(b.concepto, 200)].filter(Boolean).join(' · '), importe: imp, archivos: [archivo], fecha_pago: venc,
    fecha_pago_cambios: [{ at: ahora, por: 'proveedor:' + email, nueva: venc, nota: 'Vencimiento indicado por el proveedor' }],
    origen: 'portal', prov_factura_id: f.id, oferta_id: o.id, creada_at: ahora, creada_por: 'proveedor:' + email };
  const { error: e2 } = await db.rpc('prov_linea_agregar', { p_item: s.item_id, p_linea: linea, p_actor: 'proveedor:' + email, p_accion: 'works.recibida_portal' });
  if (e2) { await db.from('prov_facturas').delete().eq('id', f.id); throw e2; }
  await audit(i.company_id, 'proveedor.factura_subida', { factura: f.id, email, numero: num, importe: imp });
  await avisar(s.id, `${i.empresa} ha subido una ${tipo === 'certificacion' ? 'certificación' : 'factura'}`, `${s.obra} · ${num} · ${imp.toLocaleString('es-ES')} € · falta el visto bueno`, email);
  return { ok: true, id: f.id };
}

async function reclamar(email: string, b: any) {
  const { data: f } = await db.from('prov_facturas').select('*').eq('id', Number(b.factura)).maybeSingle();
  if (!f) throw new Fallo('Factura no encontrada');
  const { i, s } = await miInvitacion(email, f.invitacion_id);
  const { data: rs } = await db.from('prov_reclamaciones').select('*').eq('factura_id', f.id);
  const pr = puedeReclamar(f, rs || []);
  if (!pr.si) throw new Fallo(pr.cuando ? 'Podréis reclamar a partir del ' + pr.cuando.split('-').reverse().join('/') : 'Esta factura aún no se puede reclamar');
  const nota = texto(b.nota, 1000); if (!nota) throw new Fallo('Escribe el motivo de la reclamación');
  const { data: r, error } = await db.from('prov_reclamaciones').insert({ company_id: f.company_id, factura_id: f.id, nota }).select().single();
  if (error) throw error;
  await audit(f.company_id, 'proveedor.reclamacion', { reclamacion: r.id, factura: f.id, email });
  await avisar(s.id, 'Reclamación de proveedor', `${i.empresa} reclama el pago de ${f.numero} (${Number(f.importe).toLocaleString('es-ES')} €) · ${s.obra}`, email);
  return { ok: true };
}

async function descarga(email: string, b: any) {
  if (b.sol != null) {
    const { s } = await miInvitacion(email, b.inv);
    const r = (s.adjuntos || [])[Number(b.i)]; if (!r) throw new Fallo('Archivo no encontrado', 404);
    await audit(s.company_id, 'proveedor.descarga', { solicitud: s.id, email, archivo: nombreRef(r) });
    return { url: await st.urlFirmada(r) };
  }
  const tabla = b.factura ? 'prov_facturas' : 'prov_ofertas';
  const { data: x } = await db.from(tabla).select('invitacion_id,archivo').eq('id', Number(b.factura || b.oferta)).maybeSingle();
  if (!x) throw new Fallo('Archivo no encontrado', 404);
  await miInvitacion(email, x.invitacion_id);
  return { url: await st.urlFirmada(x.archivo) };
}

// La tarea programada se identifica con un secreto: PROV_CRON_SECRET o, si no está, el guardado en prov_ajustes
// (tabla estándar que solo lee el rol de servicio; la propia programación lo usa al llamar).
async function cronValido(dado: string): Promise<boolean> {
  if (dado.length < 20) return false;
  const sec = env('PROV_CRON_SECRET') || (await db.from('prov_ajustes').select('valor').eq('clave', 'cron_secret').maybeSingle()).data?.valor;
  return !!sec && sec === dado;
}

// ---------- cola de correos (lib/correo) ----------
// Sin buzón de sistema, cada correo sale desde el Outlook de quien pidió el presupuesto (Olga en obras, el área
// manager en mantenimiento). Si esa persona aún no ha conectado Microsoft 365, el correo espera sin gastar intentos.
async function remitenteDe(para: string, responder: string | null): Promise<string | null> {
  if (responder) return responder;
  const { data } = await db.from('prov_invitaciones').select('solicitud_id').eq('email', para).order('id', { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  const { data: s } = await db.from('prov_solicitudes').select('creada_por').eq('id', data.solicitud_id).maybeSingle();
  return s?.creada_por || null;
}
const sinMicrosoft = (m: string) => /no tiene Microsoft conectado|no tiene cuenta en Synqalia/.test(m);

async function enviarCola(max = 20) {
  const { data: cs, error } = await db.rpc('prov_correos_tomar', { p_n: max });
  if (error) throw error;
  let n = 0;
  for (const c of cs || []) {
    try {
      const desde = correoSistema() ? null : await remitenteDe(c.para, c.responder_a);
      await enviarCorreo({ para: c.para, asunto: c.asunto, texto: String(c.texto).replaceAll('{PORTAL}', PORTAL()), responderA: c.responder_a, nombre: NOMBRE, desde });
      await db.from('prov_correos').update({ estado: 'enviado', enviado_at: new Date().toISOString(), error: null }).eq('id', c.id);
      if (/^Solicitud de presupuesto/.test(c.asunto)) await db.from('prov_invitaciones').update({ enviada_at: new Date().toISOString() }).eq('email', c.para).is('enviada_at', null);
      n++;
    } catch (e) {
      const msg = (e as Error).message.slice(0, 300);
      const espera = sinMicrosoft(msg);
      await db.from('prov_correos').update({ estado: !espera && c.intentos >= 5 ? 'error' : 'pendiente', error: msg, tomado_at: espera ? new Date().toISOString() : null,
        ...(espera ? { intentos: 0 } : {}) }).eq('id', c.id);
    }
  }
  return { enviados: n };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const b = await req.json().catch(() => ({}));
  const a = String(b.action || '');
  try {
    // tarea programada
    if (a === 'tick') {
      if (!(await cronValido(req.headers.get('x-cron-secret') || ''))) return json({ error: 'No autorizado' }, 401);
      const r = await enviarCola(50); await limpiar(db); return json(r);
    }
    // equipo de Synqalia (miembro con sesión)
    if (a === 'enviar') {
      const u = await usuarioDePeticion(req);
      if (!u || u === 'no_miembro') return json({ error: 'Inicia sesión de nuevo' }, 401);
      return json(await enviarCola(20));
    }
    // portal: sin sesión
    if (a === 'codigo') {
      const email = normEmail(b.email);
      const codigo = await nuevoCodigo(db, email, async (e) => (await invitacionesActivas(e)).length > 0);
      if (codigo) {
        // el código sale al momento (no espera a la cola): es lo que el proveedor está esperando en pantalla
        const desde = correoSistema() ? null : await remitenteDe(email, null);
        try {
          await enviarCorreo({ para: email, nombre: NOMBRE, desde, asunto: `Tu código para entrar: ${codigo}`,
          texto: `Hola,\n\nTu código para entrar en el portal de proveedores de Provalliance es:\n\n${codigo}\n\nCaduca en 10 minutos. Si no lo has pedido tú, ignora este correo.\n\nObras Provalliance` });
        } catch (e) {
          console.error('proveedores codigo', (e as Error).message);
          return json({ error: 'No hemos podido enviarte el código. Avisa a la persona de Provalliance que te pidió el presupuesto.' }, 503);
        }
      }
      return json({ ok: true }); // misma respuesta haya o no invitaciones (no se revela quién está invitado)
    }
    if (a === 'entrar') {
      const email = normEmail(b.email);
      const token = await entrar(db, email, String(b.codigo || ''));
      if (!token) return json({ error: 'Código no válido o caducado' }, 401);
      const invs = await invitacionesActivas(email);
      await audit(invs[0]?.company_id || 'provalliance', 'proveedor.entrada', { email });
      return json({ token, email });
    }
    // portal: con sesión
    const tok = req.headers.get('x-proveedor-sesion') || '';
    if (a === 'salir') { await salir(db, tok); return json({ ok: true }); }
    const email = await proveedorDeSesion(db, tok);
    if (!email) return json({ error: 'Tu sesión ha caducado. Vuelve a entrar.' }, 401);
    if (a === 'mis') return json(await mis(email));
    if (a === 'subida') return json(await subida(email, b));
    if (a === 'oferta') return json(await oferta(email, b));
    if (a === 'factura') return json(await factura(email, b));
    if (a === 'reclamar') return json(await reclamar(email, b));
    if (a === 'descarga') return json(await descarga(email, b));
    return json({ error: 'Acción no válida' }, 400);
  } catch (e) {
    const st = e instanceof Fallo ? e.status : 400;
    if (!(e instanceof Fallo)) console.error('proveedores', a, (e as Error).message);
    return json({ error: e instanceof Fallo ? e.message : 'No se ha podido completar. Inténtalo de nuevo.' }, st);
  }
});
