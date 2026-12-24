// acuerdos: firma propia de Synqalia para planes de pago y bonificaciones de royalty (18/12/2026).
// Desplegar con verify_jwt = false: la página de firma la abre el franquiciado sin cuenta (se identifica con su enlace
// personal + código por correo). Las acciones internas comprueban la sesión con lib/auth (_shared/auth.ts).
// Rutas (POST, cuerpo JSON con «op»):
//   Pública sin enlace: comprobar (huella de un PDF → si es el original).
//   Públicas por enlace: ver · vista (PDF con las firmas ya puestas) · codigo · verificar · firmar · rechazar. Con «acuerdo» en lugar de «t», quien firma se
//   identifica con su sesión (icono «Firmas»); el código por correo se pide igual.
//   Con sesión: url (enlace firmado de un PDF) · vista · previa (PDF de vista previa) · tick (procesar la cola ahora) · estado_firma
//   Cron (cabecera x-cron-secret): tick · mantenimiento
// Trabajos en segundo plano (tabla trabajos, tipos «acuerdos.*»): generar · enviar · cerrar · mantenimiento.
// Portable: solo Request/Response estándar; lib/storage, lib/correo, lib/sms y lib/auth son los únicos puntos de contacto.
import { clienteServicio, usuarioDePeticion } from '../_shared/auth.ts';
import { env } from '../_shared/env.ts';
import { enviarCorreo, escHtml } from '../_shared/correo-graph.ts';
import { proveedorSms, smsDisponible } from '../_shared/sms.ts';
import { almacenAcuerdos, sha256Hex } from '../_shared/acuerdos/storage.ts';
import { avisosDe, type Avisos } from '../_shared/acuerdos/avisos.ts';
import { documento, textoResuelto, certificado, conFirmas, paginasDe, eur, fecha, fechaHora, type Acuerdo, type Sobre, type Sello } from '../_shared/acuerdos/pdf.ts';

const APP = env('APP_URL') || 'https://app.synqalia.com';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const db = () => clienteServicio();
const TIPO = { plan_pago: 'Plan de pago', bonificacion: 'Bonificación de royalty', gestion_google: 'Gestión de la ficha de Google', renovacion: 'Renovación del contrato de franquicia', conjunto: 'Acuerdo conjunto de deuda, plan de pago y bonificación', cambio_sociedad: 'Acuerdo de cambio de sociedad franquiciadora' } as const;
const DIAS_ENLACE = 30, MIN_CODIGO = 10, MAX_INTENTOS = 5;

const rnd = (n: number) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; };
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const codigo6 = () => String(new DataView(rnd(4).buffer).getUint32(0) % 1_000_000).padStart(6, '0');
// Firma adoptada: PNG en data URL, como mucho ~290 KB
function dePng(u: unknown): Uint8Array | null {
  const t = String(u || '');
  if (!t.startsWith('data:image/png;base64,') || t.length > 400000) return null;
  try {
    const b = Uint8Array.from(atob(t.slice(22)), (c) => c.charCodeAt(0));
    return b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? b : null;
  } catch { return null; }
}
const ipDe = (req: Request) => (req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || '').split(',')[0].trim() || null;

async function evento(acuerdo: number, tipo: string, o: { actor?: string; firmante?: number; ip?: string | null; ua?: string | null; detalle?: any } = {}) {
  const { error } = await db().rpc('acuerdo_evento', { p_acuerdo: acuerdo, p_tipo: tipo, p_actor: o.actor ?? null, p_firmante: o.firmante ?? null,
    p_ip: o.ip ?? null, p_ua: o.ua ?? null, p_detalle: o.detalle ?? {} });
  if (error) throw new Error('evento: ' + error.message);
}
async function encolar(company: string, tipo: string, payload: any) {
  const { error } = await db().rpc('trabajo_encolar', { p_company: company, p_tipo: tipo, p_payload: payload });
  if (error) throw new Error('cola: ' + error.message);
}
async function cargar(id: number) {
  const { data: a, error } = await db().from('acuerdos').select('*').eq('id', id).maybeSingle();
  if (error || !a) throw new Error('acuerdo no encontrado');
  const { data: aj } = await db().from('acuerdo_ajustes').select('*').eq('company_id', a.company_id).maybeSingle();
  return { a, aj: aj || { juridico: [], financiero: [], compania: {}, remitente: null } };
}
// Sociedad del grupo con la que se firma (datos.franquiciador): sus datos sustituyen a los generales de Ajustes
// Firmante: el del tipo de acuerdo (Ajustes › Quién firma), que firma por todas las sociedades; si no hay, el de la sociedad o el general
async function companiaDe(company: string, datos: any, general: any, firm?: any) {
  const c = await companiaBase(company, datos, general, firm);
  if (!c.firmante_email) return c;
  // Nombre completo y documento de quien firma por la compañía, si están guardados (Jaime 24/12)
  const { data: p } = await db().from('firma_personas').select('nombre,documento').eq('company_id', company).eq('email', String(c.firmante_email).toLowerCase()).maybeSingle();
  return p ? { ...c, firmante: p.nombre || c.firmante, firmante_doc: p.documento || '' } : c;
}
async function companiaBase(company: string, datos: any, general: any, firm?: any) {
  const base = general || {};
  const porTipo = firm?.nombre ? { firmante: firm.nombre, firmante_email: firm.email || '', firmante_cargo: firm.cargo || '' } : {};
  const cod = datos?.franquiciador;
  if (!cod) return { ...base, ...porTipo };
  const { data: s } = await db().from('grupo_sociedades').select('*').eq('company_id', company).eq('codigo', cod).maybeSingle();
  if (!s) return { ...base, ...porTipo };
  // Lugar de firma (Jaime 23/12): SIEMPRE la ciudad de la sociedad franquiciadora, la de su domicilio («…, 08008 Barcelona»)
  const ultimo = String(s.domicilio || '').split(',').pop()!.trim();
  const ciudad = (ultimo.match(/^\d{5}\s+(.+)$/)?.[1] || (/\d/.test(ultimo) ? '' : ultimo)).replace(/\s*\(.*\)\s*$/, '').trim() || base.ciudad || '';
  return { ...base, ciudad, nombre: s.nombre, cif: s.cif || '', domicilio: s.domicilio || '',
    ...(s.firmante ? { firmante: s.firmante, firmante_email: s.firmante_email, firmante_cargo: s.firmante_cargo } : {}), ...porTipo };
}
// Datos del franquiciado y del salón desde la ficha (Jaime 23/12): lo que el acuerdo tenga vacío se rellena con la etapa abierta
// del salón (persona y empresa de Red), su dirección, la fecha del contrato y la sociedad franquiciadora. Nunca pisa lo escrito.
async function completar(company: string, a: any) {
  if (!a?.local_id) return a;
  const vacio = (x: any) => x == null || String(x).trim() === '';
  const { data: e } = await db().from('local_etapas').select('titular,cif,franquiciador,inicio_contrato,franq_persona_id,franq_empresa_id')
    .eq('company_id', company).eq('local_id', +a.local_id).is('hasta', null).order('desde', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
  const ids = [e?.franq_persona_id, e?.franq_empresa_id].filter(Boolean);
  const [{ data: its }, { data: l }, { data: ct }] = await Promise.all([
    ids.length ? db().from('items').select('id,name,data').in('id', ids) : Promise.resolve({ data: [] as any[] }),
    db().from('locales').select('nombre,direccion,num_local,cp,ciudad,provincia').eq('company_id', company).eq('id', +a.local_id).maybeSingle(),
    db().from('contratos').select('fecha_firma,inicio').eq('company_id', company).eq('local_id', +a.local_id).eq('clase', 'franquicia')
      .order('inicio', { ascending: false, nullsFirst: false }).limit(1),
  ]);
  const pe: any = (its || []).find((i: any) => i.id === e?.franq_persona_id) || null, em: any = (its || []).find((i: any) => i.id === e?.franq_empresa_id) || null;
  const f = { ...(a.franquiciado || {}) }, d = { ...(a.datos || {}) };
  const pon = (o: any, k: string, v: any) => { if (vacio(o[k]) && !vacio(v)) o[k] = String(v).trim(); };
  if (vacio(f.tipo)) f.tipo = em ? 'sociedad' : pe ? 'fisica' : f.tipo;
  pon(f, 'sociedad', f.tipo === 'fisica' ? (pe?.name || em?.name) : (em?.name || e?.titular));
  if (f.tipo !== 'fisica') pon(f, 'cif', em?.data?.cif || e?.cif);
  pon(f, 'domicilio', f.tipo === 'fisica' ? (pe?.data?.domicilio || em?.data?.direccion) : em?.data?.direccion);
  pon(f, 'representante', pe?.name);
  // DNI y domicilio del firmante: solo si quien firma es la persona de la ficha
  if (pe && String(f.representante || '').trim().toLowerCase() === String(pe.name).trim().toLowerCase()) {
    pon(f, 'dni', pe.data?.dni);
    if (f.tipo !== 'fisica') pon(f, 'rep_domicilio', pe.data?.domicilio);
  }
  pon(f, 'email', pe?.data?.email || em?.data?.email);
  pon(f, 'movil', pe?.data?.telefono || em?.data?.telefono);
  const dir = l ? [l.direccion, l.num_local, [l.cp, l.ciudad].filter(Boolean).join(' '), l.provincia].filter((x) => !vacio(x)).join(', ') : '';
  pon(d, 'salon_direccion', dir);
  pon(d, 'contrato_fecha', ct?.[0]?.fecha_firma || ct?.[0]?.inicio || e?.inicio_contrato);
  if (a.tipo === 'cambio_sociedad') {
    // Cambio de sociedad franquiciadora (Jaime 24/12): la de la ficha es la que cede; firma la nueva (datos.franquiciador)
    pon(d, 'sociedad_anterior', e?.franquiciador);
    if (d.sociedad_anterior) {
      const { data: s } = await db().from('grupo_sociedades').select('nombre,cif,domicilio').eq('company_id', company).eq('codigo', d.sociedad_anterior).maybeSingle();
      if (s) d.anterior = { nombre: s.nombre, cif: s.cif || '', domicilio: s.domicilio || '' };
    }
  } else pon(d, 'franquiciador', e?.franquiciador);
  return { ...a, franquiciado: f, datos: d };
}

// Acuerdo de gestión de la ficha de Google: guía de alta como última página y dirección a la que nos invitan (Locations › Ajustes)
async function anexoDe(company: string, a: any) {
  if (a?.tipo !== 'gestion_google') return { a, anexo: null };
  const [{ data: an }, { data: gr }] = await Promise.all([
    db().from('acuerdo_plantillas').select('titulo,cuerpo,version').eq('company_id', company).eq('tipo', 'anexo_gestion_google').eq('activa', true).order('version', { ascending: false }).limit(1).maybeSingle(),
    db().from('google_reglas').select('*').eq('company_id', company).maybeSingle(),
  ]);
  const email = String((gr as any)?.email_alta || '').trim();
  return { a: { ...a, datos: { ...(a.datos || {}), ...(email ? { email_alta: email } : {}) } }, anexo: an || null };
}
// Remitente (Jaime 23/12): sale del correo de quien envió el acuerdo a firmar (el AM que lo pidió, p. ej. Blas o José),
// no de quien lo aprobó. Orden: el fijado en Ajustes, quien pulsó «Enviar a firmar», quien lo propuso y quien lo aprobó;
// se usa el primero que tenga Microsoft conectado en Synqalia.
async function enviadoPor(id: number): Promise<string | null> {
  const { data } = await db().from('acuerdo_eventos').select('actor').eq('acuerdo_id', id).eq('tipo', 'enviado_firma').order('id', { ascending: false }).limit(1).maybeSingle();
  const x = String((data as any)?.actor || '');
  return x.includes('@') ? x.toLowerCase() : null;
}
async function remitentesDe(a: any, aj: any): Promise<string[]> {
  const xs = [aj.remitente, await enviadoPor(a.id), a.propuesto_por, a.decidido_por].filter((x) => x && String(x).includes('@')).map((x) => String(x).toLowerCase());
  return [...new Set(xs)];
}
async function mandar(rems: string[], c: Parameters<typeof enviarCorreo>[1]): Promise<string> {
  let ultimo: unknown = new Error('correo: no hay remitente');
  for (const r of rems) {
    try { await enviarCorreo(r, c); return r; } catch (e) {
      ultimo = e;
      if (!/no tiene (cuenta|Microsoft)/.test(String((e as Error)?.message || e))) throw e;
    }
  }
  throw ultimo;
}
// Buzón compartido de la empresa (Ajustes › Compañía): los correos salen con su nombre y dirección (Jaime 23/12)
const buzonDe = (aj: any) => aj?.compania?.buzon ? { email: String(aj.compania.buzon), nombre: aj.compania.buzon_nombre || undefined } : null;

// Logotipo original como imagen (los correos no cargan la letra Manrope). Manual de marca: no escribirlo a mano. Archivo: icons/logo-correo.png
const LOGO = `${APP}/icons/logo-correo.png`;
const marco = (titulo: string, cuerpo: string) => `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;color:#14202E">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#0d1015"><tr><td style="padding:12px 20px"><img src="${LOGO}" width="128" height="32" alt="Synqalia" style="display:block;border:0;color:#fff;font-weight:700;font-size:18px"></td></tr></table>
  <div style="padding:20px;border:1px solid #E2E6EB;border-top:0"><h2 style="margin:0 0 12px;font-size:19px">${titulo}</h2>${cuerpo}</div></div>`;
const boton = (href: string, t: string) => `<p style="margin:20px 0"><a href="${escHtml(href)}" style="background:#0F766E;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px;display:inline-block">${escHtml(t)}</a></p>`;

/* ---------------- trabajos ---------------- */

async function generar(id: number, company: string) {
  const { a, aj } = await cargar(id);
  if (a.company_id !== company) throw new Error('empresa no coincide');
  if (a.estado !== 'aprobado' || a.pdf_ref) return;
  const { data: pl } = await db().from('acuerdo_plantillas').select('titulo,cuerpo,version').eq('id', a.plantilla_id).single();
  const sobre: Sobre = { id: crypto.randomUUID().toUpperCase(), cajas: [] };
  const ac = await completar(a.company_id, a);
  const ax = await anexoDe(a.company_id, ac);
  const bytes = await documento(ax.a as Acuerdo, pl!, await companiaDe(a.company_id, ax.a.datos, aj.compania, aj.firmantes?.[a.tipo]), sobre, ax.anexo);
  const sha = await sha256Hex(bytes);
  const ref = await almacenAcuerdos.guardar(a.company_id, a.id, 'documento', bytes);
  // Se guardan también los datos del franquiciado traídos de la ficha: así salen ya en «Enviar a firmar»
  await db().from('acuerdos').update({ pdf_ref: ref, pdf_sha256: sha, firma_cajas: sobre, franquiciado: ac.franquiciado, datos: ac.datos, updated_at: new Date().toISOString() }).eq('id', id);
  await evento(id, 'documento_generado', { actor: 'synqalia', detalle: { sha256: sha, plantilla_version: pl!.version, id_documento: sobre.id } });
  if (!a.datos?.prueba) await db().rpc('acuerdo_aviso_sistema', { p_id: id, p_email: a.propuesto_por, p_titulo: 'Acuerdo listo para enviar a firmar',
    p_texto: `${a.numero} · ${a.franquiciado?.sociedad || ''}` });
}

async function enviar(id: number, company: string) {
  const { a, aj } = await cargar(id);
  if (a.company_id !== company || a.estado !== 'en_firma') return;
  const { data: fs } = await db().from('acuerdo_firmantes').select('*').eq('acuerdo_id', id).order('orden');
  const sig = (fs || []).find((f: any) => f.estado !== 'firmado');
  if (!sig) return encolar(company, 'acuerdos.cerrar', { acuerdo_id: id });
  if (sig.estado !== 'pendiente') return; // ya enviado; los recordatorios van por mantenimiento
  await mandarEnlace(a, aj, sig, false);
}

async function mandarEnlace(a: any, aj: any, f: any, recordatorio: boolean) {
  const token = b64url(rnd(32));
  const caduca = new Date(Date.now() + DIAS_ENLACE * 864e5).toISOString();
  await db().from('acuerdo_firmantes').update({
    token_hash: await sha256Hex(token), token_caduca: caduca, estado: f.estado === 'pendiente' ? 'enviado' : f.estado,
    enviado_at: f.enviado_at || new Date().toISOString(), recordado_at: recordatorio ? new Date().toISOString() : f.recordado_at,
  }).eq('id', f.id);
  const enlace = `${APP}/firmar.html?t=${token}`;
  const doc = `${TIPO[a.tipo as keyof typeof TIPO]} ${a.numero}`;
  await mandar(await remitentesDe(a, aj), { como: buzonDe(aj),
    para: [f.email],
    asunto: `${recordatorio ? 'Recordatorio: ' : ''}Documento para firmar: ${doc}`,
    html: marco(`Tienes un documento para firmar`, `<p>Hola, ${escHtml(f.nombre)}.</p>
      <p>Te enviamos para su firma el <b>${escHtml(doc)}</b>${a.franquiciado?.sociedad ? ' de <b>' + escHtml(a.franquiciado.sociedad) + '</b>' : ''}${a.local_nombre ? ', salón ' + escHtml(a.local_nombre) : ''}.</p>
      ${boton(enlace, 'Revisar y firmar')}
      <p style="font-size:13px;color:#5B6675">Cómo funciona: lees el documento completo, aceptas su contenido y confirmas con un código que te llegará a este correo.${a.nivel_firma === 'reforzada' ? ' Después, otro código por SMS a tu móvil.' : ''} El enlace es personal y caduca el ${fecha(caduca)}.</p>
      <p style="font-size:12px;color:#5B6675">Si no esperabas este correo, no firmes y responde a quien te lo envía.</p>`),
  });
  await evento(a.id, recordatorio ? 'recordatorio' : 'enviado', { actor: 'synqalia', firmante: f.id, detalle: { email: f.email } });
}

// Sello de cada firmante: su firma adoptada y, como identificador, el comienzo de la huella de su paso «Firma»
const sellosDe = (fs: any[], evs: any[]): Sello[] => fs.map((f: any) => ({
  parte: f.parte, nombre: f.nombre, firmado_at: f.firmado_at, png: dePng(f.firma_img),
  id: String(evs.filter((e: any) => e.tipo === 'firmado' && e.firmante_id === f.id).at(-1)?.hash || '').slice(0, 16).toUpperCase(),
}));
// El documento con las firmas que ya están puestas, para que quien firma después las vea (Jaime 24/12). null: todavía ninguna
async function vista(a: any): Promise<Response | null> {
  if (a.estado !== 'en_firma' || !a.pdf_ref || !a.firma_cajas?.cajas?.length) return null;
  const { data: fs } = await db().from('acuerdo_firmantes').select('id,parte,nombre,firmado_at,firma_img').eq('acuerdo_id', a.id).eq('estado', 'firmado').order('orden');
  if (!fs?.length) return null;
  const { data: evs } = await db().from('acuerdo_eventos').select('tipo,hash,firmante_id').eq('acuerdo_id', a.id).order('id');
  const original = await almacenAcuerdos.leer(a.pdf_ref);
  if (await sha256Hex(original) !== a.pdf_sha256) throw new Error('el documento guardado no coincide con su huella');
  return new Response(await conFirmas(original, a.firma_cajas.cajas, sellosDe(fs, evs || [])), { headers: { ...cors, 'Content-Type': 'application/pdf' } });
}

// En copia del firmado: quien lo envió a firmar y quien lo pidió, salvo que ya firmen. Las pruebas no llevan copia
const copiasDe = (a: any, fs: any[], autor: string | null): string[] => a.datos?.prueba ? []
  : [...new Set([autor, a.propuesto_por].filter((x) => x && String(x).includes('@')).map((x) => String(x).toLowerCase()))].filter((x) => !fs.some((f) => String(f.email).toLowerCase() === x));

async function cerrar(id: number, company: string) {
  const { a, aj } = await cargar(id);
  if (a.company_id !== company || a.estado !== 'en_firma') return;
  const { data: fs } = await db().from('acuerdo_firmantes').select('*').eq('acuerdo_id', id).order('orden');
  if (!fs?.length || fs.some((f: any) => f.estado !== 'firmado')) return;
  const { data: pl } = await db().from('acuerdo_plantillas').select('titulo').eq('id', a.plantilla_id).single();
  // Dos archivos: el documento con las firmas puestas y su certificado. Los cerrados antes del 24/12/2026 llevan el certificado dentro.
  let ref = a.firmado_ref, bytes: Uint8Array, shaFinal = a.firmado_sha256, cert: Uint8Array | null = null, shaCert = a.certificado_sha256;
  if (!ref) {
    const original = await almacenAcuerdos.leer(a.pdf_ref);
    if (await sha256Hex(original) !== a.pdf_sha256) throw new Error('el documento guardado no coincide con su huella');
    const { data: evs } = await db().from('acuerdo_eventos').select('tipo,hash,firmante_id,at,detalle').eq('acuerdo_id', id).order('id');
    const autor = await enviadoPor(id), cuando = (tipo: string) => (evs || []).filter((e: any) => e.tipo === tipo).at(-1)?.at;
    const { data: quien } = autor ? await db().from('members').select('name').ilike('email', autor).maybeSingle() : { data: null };
    // Los mismos que van en copia del correo final
    const enCopia = copiasDe(a, fs, autor);
    const { data: nombres } = enCopia.length ? await db().from('members').select('name,email').in('email', enCopia) : { data: [] };
    const sellos = sellosDe(fs, evs || []);
    bytes = await conFirmas(original, a.firma_cajas?.cajas || [], sellos);
    shaFinal = await sha256Hex(bytes);
    // Avisos que aceptó cada firmante, con el texto exacto que vio
    const acepto = (f: any) => (evs || []).filter((e: any) => /^avisos_(aceptados|vigentes)$/.test(e.tipo) && e.firmante_id === f.id).at(-1);
    const textos = new Map<string, { avisos: Avisos; quienes: string[]; at: string }>();
    for (const f of fs) {
      const e: any = acepto(f); if (!e?.detalle?.avisos) continue;
      const v = textos.get(e.detalle.sha256) || { avisos: e.detalle.avisos, quienes: [], at: e.at };
      v.quienes.push(f.nombre); textos.set(e.detalle.sha256, v);
    }
    cert = await certificado({ numero: a.numero, titulo: pl!.titulo, sobre: a.firma_cajas,
      envio: { autor: quien?.name || undefined, email: autor || undefined, creado_at: cuando('documento_generado'), enviado_at: cuando('enviado_firma'), completado_at: new Date().toISOString(),
        paginas: await paginasDe(original), sha256: a.pdf_sha256, sha256_firmado: shaFinal,
        copias: enCopia.map((x) => ({ email: x, nombre: (nombres || []).find((n: any) => String(n.email).toLowerCase() === x)?.name || undefined })) } },
      fs.map((f: any) => { const e: any = acepto(f); return { nombre: f.nombre, email: f.email, parte: f.parte, enviado_at: f.enviado_at, abierto_at: f.abierto_at, firmado_at: f.firmado_at, ip: f.ip, sms: !!f.sms_ok_at,
        codigo_at: (evs || []).filter((x: any) => x.tipo === 'codigo_ok' && x.firmante_id === f.id).at(-1)?.at,
        avisos: e ? { at: e.detalle?.aceptado_at || e.at, id: e.detalle?.id || String(e.hash || '').slice(0, 16).toUpperCase() } : null,
        movil: /Mobi|Android|iPhone/i.test(f.user_agent || ''),
        firma: f.firma_tipo === 'dibujo' ? 'dibujada' : f.firma_tipo === 'estilo' ? 'estilo elegido' : undefined }; }), sellos, [...textos.values()]);
    shaCert = await sha256Hex(cert);
    const refCert = await almacenAcuerdos.guardar(a.company_id, a.id, 'certificado', cert);
    ref = await almacenAcuerdos.guardar(a.company_id, a.id, 'firmado', bytes);
    const { error: eg } = await db().from('acuerdos').update({ firmado_ref: ref, firmado_sha256: shaFinal, certificado_ref: refCert, certificado_sha256: shaCert,
      firmado_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', id);
    if (eg) throw new Error('acuerdo: ' + eg.message);
  } else {
    bytes = await almacenAcuerdos.leer(ref);
    if (shaFinal && await sha256Hex(bytes) !== shaFinal) throw new Error('el documento firmado no coincide con su huella');
    if (a.certificado_ref) {
      cert = await almacenAcuerdos.leer(a.certificado_ref);
      if (await sha256Hex(cert) !== shaCert) throw new Error('el certificado no coincide con su huella');
    }
  }
  const doc = `${TIPO[a.tipo as keyof typeof TIPO]} ${a.numero}`;
  const resumen = `<p><b>${escHtml(doc)}</b> · ${escHtml(a.franquiciado?.sociedad || '')}${a.local_nombre ? ' · ' + escHtml(a.local_nombre) : ''}${a.importe ? ' · ' + escHtml(eur(a.importe)) : ''}</p>
    <p>Firmado por: ${fs.map((f: any) => `${escHtml(f.nombre)} (${fechaHora(f.firmado_at)})`).join(', ')}.</p>`;
  const adj = [{ nombre: `${a.numero} firmado.pdf`, tipo: 'application/pdf', bytes }, ...(cert ? [{ nombre: `${a.numero} certificado de firma.pdf`, tipo: 'application/pdf', bytes: cert }] : [])];
  const rems = await remitentesDe(a, aj);
  // 1) Firmantes, con copia a quien lo envió a firmar y a quien lo pidió (el AM lo recibe firmado en su correo)
  const copia = copiasDe(a, fs, await enviadoPor(a.id));
  await mandar(rems, { como: buzonDe(aj), para: fs.map((f: any) => f.email), cc: copia, asunto: `Firmado: ${doc}`, adjuntos: adj,
    html: marco('Documento firmado por todas las partes', resumen + '<p>Te adjuntamos el documento firmado y su certificado de firma. Guarda los dos archivos.</p>') });
  // 2) Jurídico y financiero, para su conocimiento
  // Copia de prueba: el firmado solo va a quienes firman
  // Jurídico y financiero: los elegidos al enviar este acuerdo; si no se eligieron, los de Ajustes (Jaime 23/12)
  const dest = a.datos?.destinatarios || { juridico: aj.juridico || [], financiero: aj.financiero || [] };
  const internos = a.datos?.prueba ? [] : [...new Set([...(dest.juridico || []), ...(dest.financiero || [])].map((x: string) => x.toLowerCase()))];
  // El enlace al acuerdo solo se pone si todos los que reciben ese correo tienen acceso a Synqalia (Jaime 24/12)
  const { data: conAcceso } = internos.length ? await db().from('members').select('email').eq('company_id', a.company_id).eq('activated', true) : { data: [] };
  const dentro = new Set((conAcceso || []).map((m: any) => String(m.email).toLowerCase()));
  const enlacePara = (xs: string[]) => xs.every((x) => dentro.has(x)) ? `<p>También está en Synqalia: <a href="${APP}/acuerdos.html?id=${a.id}">abrir el acuerdo</a>.</p>` : '';
  if (a.datos?.prueba) { /* nada más */ } else if (a.tipo === 'gestion_google') {
    // Legal: acuerdo nuevo · Financiero: alta del giro mensual
    const d = a.datos || {};
    const jur = [...new Set((dest.juridico || []).map((x: string) => x.toLowerCase()))];
    const fin = [...new Set((dest.financiero || []).map((x: string) => x.toLowerCase()))];
    if (jur.length) await mandar(rems, { como: buzonDe(aj), para: jur, asunto: `Nuevo acuerdo: ${doc} firmado`, adjuntos: adj,
      html: marco('Nuevo acuerdo firmado', resumen + '<p>El franquiciado autoriza a la compañía a gestionar su ficha de Google. Se adjuntan el documento firmado y su certificado de firma para archivarlos.</p>' + enlacePara(jur)) });
    if (fin.length) await mandar(rems, { como: buzonDe(aj), para: fin, asunto: `Alta de giro mensual: ${doc}`, adjuntos: adj,
      html: marco('Nuevo giro bancario', resumen + `<p>Hay que dar de alta un recibo mensual de <b>${escHtml(eur(+d.cuota_mes || 0))} más IVA</b>, desde el ${escHtml(fecha(d.inicio))}, con cargo el día ${escHtml(String(d.dia_pago || 15))} de cada mes, como concepto separado en factura («Gestión de la ficha de Google»). El IBAN y los datos de la sociedad están en el documento adjunto.</p>` + enlacePara(fin)) });
  } else if (internos.length) {
    await mandar(rems, { como: buzonDe(aj), para: internos, asunto: `Para vuestro conocimiento: ${doc} firmado`, adjuntos: adj,
      html: marco('Acuerdo firmado', resumen + (a.tipo === 'renovacion'
        ? `<p>Contrato de franquicia renovado: ${escHtml(String(a.datos?.duracion || ''))} años desde el ${escHtml(fecha(a.datos?.inicio))}, royalty ${escHtml(String(a.datos?.royalty ?? ''))} %${a.datos?.bonif_pct ? `, bonificación del ${escHtml(String(a.datos.bonif_pct))} %${a.datos.bonif_hasta ? ' hasta el ' + escHtml(fecha(a.datos.bonif_hasta)) : ''}` : ''}.${+a.importe > 0 ? ` <b>Financiero: hay que facturar la cuota de renovación de ${escHtml(eur(+a.importe))} más IVA.</b>` : ''} La ficha del salón ya tiene las fechas nuevas.</p>`
        : a.tipo === 'cambio_sociedad'
        ? `<p><b>Cambio de sociedad franquiciadora:</b> desde el ${escHtml(fecha(a.datos?.fecha_efecto))}, el contrato de este salón pasa de ${escHtml(a.datos?.anterior?.nombre || a.datos?.sociedad_anterior || '')} a la sociedad que firma el acuerdo. <b>Financiero: desde esa fecha hay que facturar y girar los recibos (royalty, publicidad y productos) desde la nueva sociedad.</b> La ficha del salón ya tiene la sociedad nueva.</p>`
        : '') + '<p>Se adjuntan el documento firmado y su certificado de firma.</p>' + enlacePara(internos)) });
  }
  await db().from('acuerdos').update({ estado: 'firmado', enviado_a: internos, updated_at: new Date().toISOString() }).eq('id', id);
  await evento(id, 'firmado_completo', { actor: 'synqalia', detalle: { enviado_a: internos, sha256: shaFinal, sha256_certificado: shaCert || undefined } });
  if (!a.datos?.prueba) await db().rpc('acuerdo_tras_firma', { p_id: id });
}

async function mantenimiento() {
  // Recordatorio a los 7 días sin firmar; a los 30 días el envío caduca
  const { data: fs } = await db().from('acuerdo_firmantes').select('*, acuerdos!inner(id,estado,company_id)')
    .in('estado', ['enviado', 'abierto']).eq('acuerdos.estado', 'en_firma');
  const ahora = Date.now();
  for (const f of fs || []) {
    try {
      const { a, aj } = await cargar(f.acuerdo_id);
      if (f.token_caduca && new Date(f.token_caduca).getTime() < ahora) {
        await db().from('acuerdos').update({ estado: 'caducado', updated_at: new Date().toISOString() }).eq('id', a.id);
        await db().from('acuerdo_firmantes').update({ token_hash: null }).eq('acuerdo_id', a.id);
        await evento(a.id, 'caducado', { actor: 'synqalia' });
        await db().rpc('acuerdo_aviso_sistema', { p_id: a.id, p_email: a.propuesto_por, p_titulo: 'Un acuerdo ha caducado sin firmar', p_texto: `${a.numero} · falta la firma de ${f.nombre}` });
      } else if (ahora - new Date(f.recordado_at || f.enviado_at).getTime() > 7 * 864e5) {
        await mandarEnlace(a, aj, f, true);
      }
    } catch (e) { console.error('mantenimiento', f.id, (e as Error).message); }
  }
}

async function tick() {
  const { data: ts, error } = await db().rpc('acuerdos_tomar_trabajos', { p_max: 10 });
  if (error) throw new Error(error.message);
  const hechos: any[] = [];
  for (const t of ts || []) {
    let err: string | null = null;
    try {
      const id = +t.payload?.acuerdo_id;
      if (t.tipo === 'acuerdos.generar') await generar(id, t.company_id);
      else if (t.tipo === 'acuerdos.enviar') await enviar(id, t.company_id);
      else if (t.tipo === 'acuerdos.cerrar') await cerrar(id, t.company_id);
      else if (t.tipo === 'acuerdos.mantenimiento') await mantenimiento();
      else err = 'tipo desconocido';
    } catch (e) { err = (e as Error).message.slice(0, 500); console.error(t.tipo, err); }
    await db().rpc('acuerdos_trabajo_fin', { p_id: t.id, p_error: err });
    hechos.push({ id: t.id, tipo: t.tipo, error: err });
  }
  return hechos;
}

/* ---------------- página de firma (pública, por enlace) ---------------- */

async function firmantePorToken(t: string) {
  if (!t || t.length < 20) return null;
  const { data: f } = await db().from('acuerdo_firmantes').select('*').eq('token_hash', await sha256Hex(t)).maybeSingle();
  if (!f) return null;
  if (f.token_caduca && new Date(f.token_caduca).getTime() < Date.now()) return { caducado: true } as any;
  return f;
}

// Quien ya está dentro de Synqalia firma sin el enlace del correo: la fila es la suya (mismo correo) y ya se le ha enviado
async function firmantePorSesion(req: Request, acuerdo: number) {
  const u = await usuarioDePeticion(req);
  if (!u || u === 'no_miembro') return 'sin_sesion' as const;
  const { data: fs } = await db().from('acuerdo_firmantes').select('*').eq('acuerdo_id', acuerdo).eq('company_id', u.companyId)
    .eq('email', u.email).not('enviado_at', 'is', null).order('orden');
  const f = (fs || []).find((x: any) => x.estado !== 'firmado') || (fs || []).at(-1);
  if (!f) return null;
  if (f.estado !== 'firmado' && f.token_caduca && new Date(f.token_caduca).getTime() < Date.now()) return { caducado: true } as any;
  return f;
}

// Comprobar un documento (comprobar.html), sin cuenta: llega la huella que calcula el navegador, nunca el archivo.
// Quien tiene el PDF exacto ve de qué documento es; si solo coincide el ID impreso en él, es que el archivo no es idéntico.
async function comprobar(b: any) {
  const sha = String(b.sha256 || '').toLowerCase(), id = String(b.id || '').toUpperCase();
  if (!/^[0-9a-f]{64}$/.test(sha)) return json({ error: 'huella_no_valida' }, 400);
  const por = async (k: string, v: string) => (await db().from('acuerdos').select('id,numero,tipo,estado,firmado_at,firma_cajas,datos').eq(k, v).limit(1).maybeSingle()).data;
  const final = await por('firmado_sha256', sha), cert = final ? null : await por('certificado_sha256', sha), a = final || cert || await por('pdf_sha256', sha);
  if (!a) {
    const conocido = /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(id) && await por('firma_cajas->>id', id);
    return json({ resultado: conocido ? 'distinto' : 'desconocido' });
  }
  const { data: fs } = await db().from('acuerdo_firmantes').select('parte,firmado_at').eq('acuerdo_id', a.id).not('firmado_at', 'is', null).order('orden');
  return json({ resultado: final ? 'firmado' : cert ? 'certificado' : 'sin_firmas', documento: `${TIPO[a.tipo as keyof typeof TIPO]} ${a.numero}`, id: a.firma_cajas?.id || null,
    anulado: a.estado === 'anulado', prueba: !!a.datos?.prueba, firmado_at: final || cert ? a.firmado_at : null, firmas: final || cert ? (fs || []) : [] });
}

// Avisos que tiene que aceptar quien firma: los datos de Ajustes y, si faltan, la sociedad del acuerdo y quien lo envió
async function avisosPara(a: any): Promise<{ avisos: Avisos; sha256: string } | null> {
  const { aj } = await cargar(a.id);
  const cfg = (aj as any).avisos || {};
  const c = cfg.razon_social ? null : await companiaBase(a.company_id, a.datos, aj.compania);
  const avisos = avisosDe(cfg, { empresa: c?.nombre, email: cfg.email ? '' : (await enviadoPor(a.id)) || a.propuesto_por });
  return avisos && { avisos, sha256: await sha256Hex(JSON.stringify(avisos)) };
}

// Si esa persona ya aceptó estos mismos avisos al firmar otro documento de la empresa, no se le vuelven a pedir (Jaime 24/12)
async function aceptados(f: any, sha256: string): Promise<{ aceptado_at: string; id: string } | null> {
  const { data: fs } = await db().from('acuerdo_firmantes').select('id').eq('company_id', f.company_id).ilike('email', String(f.email).replace(/([\\%_])/g, '\\$1'));
  const { data: e } = await db().from('acuerdo_eventos').select('at,hash').in('firmante_id', (fs || []).map((x: any) => x.id))
    .eq('tipo', 'avisos_aceptados').eq('detalle->>sha256', sha256).order('id', { ascending: false }).limit(1).maybeSingle();
  return e ? { aceptado_at: e.at, id: String(e.hash || '').slice(0, 16).toUpperCase() } : null;
}

async function publica(req: Request, b: any) {
  const sesion = !b.t && !!b.acuerdo;
  const f = sesion ? await firmantePorSesion(req, Number(b.acuerdo) || 0) : await firmantePorToken(String(b.t || ''));
  if (f === 'sin_sesion') return json({ error: f }, 401);
  if (!f) return json({ error: sesion ? 'no_te_toca' : 'enlace_no_valido' }, 404);
  if (f.caducado) return json({ error: 'enlace_caducado' }, 410);
  const { a } = await cargar(f.acuerdo_id);
  const ip = ipDe(req), ua = req.headers.get('user-agent');
  const reforzada = a.nivel_firma === 'reforzada';
  const abierta = a.estado === 'en_firma';

  if (b.op === 'ver') {
    const av = abierta && f.estado !== 'firmado' ? await avisosPara(a) : null;
    if (!f.abierto_at && abierta) {
      await db().from('acuerdo_firmantes').update({ abierto_at: new Date().toISOString(), estado: f.estado === 'enviado' ? 'abierto' : f.estado }).eq('id', f.id);
      await evento(a.id, 'abierto', { firmante: f.id, ip, ua, detalle: { via: sesion ? 'sesion' : 'enlace' } });
    }
    const { data: fs } = await db().from('acuerdo_firmantes').select('nombre,parte,estado,firmado_at,orden').eq('acuerdo_id', a.id).order('orden');
    const ref = a.estado === 'firmado' && a.firmado_ref ? a.firmado_ref : a.pdf_ref;
    return json({
      documento: `${TIPO[a.tipo as keyof typeof TIPO]} ${a.numero}`, sociedad: a.franquiciado?.sociedad || '', local: a.local_nombre || '',
      importe: a.importe, estado_acuerdo: a.estado, firmante: { nombre: f.nombre, email: f.email, estado: f.estado, parte: f.parte,
        movil: f.movil ? '•••• ' + String(f.movil).replace(/\D/g, '').slice(-4) : null, codigo_ok: !!f.otp_ok_at, sms_ok: !!f.sms_ok_at },
      reforzada, sms_disponible: smsDisponible(), firmantes: fs, pdf: ref ? await almacenAcuerdos.enlace(ref, 900) : null, sha256: a.pdf_sha256,
      certificado: a.estado === 'firmado' && a.certificado_ref ? await almacenAcuerdos.enlace(a.certificado_ref, 900) : null,
      avisos: av && { ...av, aceptado_at: (await aceptados(f, av.sha256))?.aceptado_at || null },
    });
  }
  if (b.op === 'vista') return (await vista(a)) || json({ error: 'sin_firmas' }, 404);
  if (!abierta) return json({ error: 'no_esta_en_firma' }, 409);
  if (f.estado === 'firmado' || f.estado === 'rechazado') return json({ error: 'ya_' + f.estado }, 409);

  if (b.op === 'codigo' || b.op === 'sms') {
    const sms = b.op === 'sms';
    if (sms && (!reforzada || !f.movil)) return json({ error: 'sin_sms' }, 400);
    const ult = sms ? f.sms_caduca : f.otp_caduca;
    if (ult && new Date(ult).getTime() - MIN_CODIGO * 6e4 > Date.now() - 45e3) return json({ error: 'espera_un_poco' }, 429);
    const c = codigo6();
    const h = await sha256Hex(f.token_hash + ':' + c);
    const cad = new Date(Date.now() + MIN_CODIGO * 6e4).toISOString();
    if (sms) {
      const p = proveedorSms(); if (!p) return json({ error: 'sms_no_configurado' }, 503);
      await p.enviar(f.movil, `Synqalia: tu código para firmar ${a.numero} es ${c}. No lo compartas. Caduca en ${MIN_CODIGO} min.`);
      await db().from('acuerdo_firmantes').update({ sms_hash: h, sms_caduca: cad, sms_intentos: 0 }).eq('id', f.id);
    } else {
      const { aj } = await cargar(a.id);
      await mandar(await remitentesDe(a, aj), { como: buzonDe(aj), para: [f.email], asunto: `Código para firmar ${a.numero}: ${c}`,
        html: marco('Tu código de firma', `<p>Tu código para firmar el <b>${escHtml(TIPO[a.tipo as keyof typeof TIPO])} ${escHtml(a.numero)}</b> es:</p>
          <p style="font-size:30px;font-weight:800;letter-spacing:6px;margin:10px 0">${c}</p>
          <p style="font-size:13px;color:#5B6675">Caduca en ${MIN_CODIGO} minutos. No lo compartas con nadie: equivale a tu firma.</p>`) });
      await db().from('acuerdo_firmantes').update({ otp_hash: h, otp_caduca: cad, otp_intentos: 0 }).eq('id', f.id);
    }
    await evento(a.id, sms ? 'sms_enviado' : 'codigo_enviado', { firmante: f.id, ip, ua });
    return json({ ok: true, caduca: cad });
  }

  if (b.op === 'verificar' || b.op === 'verificar_sms') {
    const sms = b.op === 'verificar_sms';
    const hash = sms ? f.sms_hash : f.otp_hash, cad = sms ? f.sms_caduca : f.otp_caduca, ints = sms ? f.sms_intentos : f.otp_intentos;
    if (!hash || !cad || new Date(cad).getTime() < Date.now()) return json({ error: 'codigo_caducado' }, 400);
    if (ints >= MAX_INTENTOS) return json({ error: 'demasiados_intentos' }, 429);
    const ok = (await sha256Hex(f.token_hash + ':' + String(b.codigo || '').replace(/\D/g, ''))) === hash;
    const upd: any = sms ? { sms_intentos: ints + 1 } : { otp_intentos: ints + 1 };
    if (ok) Object.assign(upd, sms ? { sms_ok_at: new Date().toISOString(), sms_hash: null } : { otp_ok_at: new Date().toISOString(), otp_hash: null });
    await db().from('acuerdo_firmantes').update(upd).eq('id', f.id);
    await evento(a.id, (sms ? 'sms_' : 'codigo_') + (ok ? 'ok' : 'mal'), { firmante: f.id, ip, ua });
    return ok ? json({ ok: true }) : json({ error: 'codigo_incorrecto', quedan: MAX_INTENTOS - ints - 1 }, 400);
  }

  if (b.op === 'firmar') {
    if (!b.acepto) return json({ error: 'falta_aceptar' }, 400);
    if (!f.otp_ok_at || Date.now() - new Date(f.otp_ok_at).getTime() > 30 * 6e4) return json({ error: 'falta_codigo' }, 400);
    if (reforzada && (!f.sms_ok_at || Date.now() - new Date(f.sms_ok_at).getTime() > 30 * 6e4)) return json({ error: 'falta_sms' }, 400);
    if (b.sha256 && b.sha256 !== a.pdf_sha256) return json({ error: 'documento_cambiado' }, 409);
    // Avisos sobre la firma electrónica: se aceptan con el texto que se está enseñando, no con uno anterior
    const av = await avisosPara(a), previo = av && await aceptados(f, av.sha256);
    if (av && b.avisos_sha256 !== av.sha256) return json({ error: b.avisos_sha256 ? 'avisos_cambiados' : 'falta_avisos' }, 409);
    // Firma adoptada (estilo o dibujada). Si no llega (página antigua en caché), el sello lleva el nombre escrito.
    const tipoFirma = b.firma ? (b.firma.tipo === 'dibujo' ? 'dibujo' : 'estilo') : null;
    const png = b.firma ? dePng(b.firma.img) : null;
    if (b.firma && !png) return json({ error: 'falta_firma' }, 400);
    // Solo firma quien toca (orden)
    const { data: antes } = await db().from('acuerdo_firmantes').select('id').eq('acuerdo_id', a.id).lt('orden', f.orden).neq('estado', 'firmado');
    if (antes?.length) return json({ error: 'no_es_tu_turno' }, 409);
    const ahora = new Date().toISOString();
    await db().from('acuerdo_firmantes').update({ estado: 'firmado', firmado_at: ahora, ip, user_agent: ua?.slice(0, 300),
      firma_img: png ? String(b.firma.img) : null, firma_tipo: tipoFirma }).eq('id', f.id);
    if (av) await evento(a.id, previo ? 'avisos_vigentes' : 'avisos_aceptados', { firmante: f.id, ip, ua, detalle: { ...av, ...previo } });
    await evento(a.id, 'firmado', { firmante: f.id, ip, ua, detalle: { sha256: a.pdf_sha256, acepto: true, nivel: a.nivel_firma, email: f.email, via: sesion ? 'sesion' : 'enlace',
      firma: png ? { tipo: tipoFirma, estilo: tipoFirma === 'estilo' ? String(b.firma?.estilo || '').slice(0, 40) : undefined, sha256: await sha256Hex(png) } : null } });
    await encolar(a.company_id, 'acuerdos.enviar', { acuerdo_id: a.id });
    tick().catch((e) => console.error('tick', e)); // el cron lo recoge si esto no termina
    return json({ ok: true, firmado_at: ahora });
  }

  if (b.op === 'rechazar') {
    const motivo = String(b.motivo || '').trim().slice(0, 500);
    if (!motivo) return json({ error: 'falta_motivo' }, 400);
    await db().from('acuerdo_firmantes').update({ estado: 'rechazado', motivo_rechazo: motivo, ip, user_agent: ua?.slice(0, 300) }).eq('id', f.id);
    await db().from('acuerdos').update({ estado: 'aprobado', updated_at: new Date().toISOString() }).eq('id', a.id);
    await db().from('acuerdo_firmantes').update({ token_hash: null }).eq('acuerdo_id', a.id);
    await evento(a.id, 'firma_rechazada', { firmante: f.id, ip, ua, detalle: { motivo } });
    await db().rpc('acuerdo_aviso_sistema', { p_id: a.id, p_email: a.propuesto_por, p_titulo: 'No han firmado un acuerdo', p_texto: `${a.numero} · ${f.nombre}: «${motivo}»` });
    return json({ ok: true });
  }
  return json({ error: 'op_desconocida' }, 400);
}

/* ---------------- acciones con sesión ---------------- */

async function interna(req: Request, b: any) {
  const u = await usuarioDePeticion(req);
  if (!u || u === 'no_miembro') return json({ error: 'sin_sesion' }, 401);
  // Lleva el salón (responsable de la ficha): el área manager que prepara y envía el acuerdo
  const llevaLocal = async (localId: any) => {
    if (!localId) return false;
    const { data: l } = await db().from('locales').select('responsable_email').eq('id', +localId).eq('company_id', u.companyId).maybeSingle();
    return String(l?.responsable_email || '').toLowerCase() === u.email;
  };
  const ajustesDe = async () => (await db().from('acuerdo_ajustes').select('juridico,financiero,editores,compania,firmantes').eq('company_id', u.companyId).maybeSingle()).data;
  const enLista = (l: any) => (l || []).map((x: string) => String(x).toLowerCase()).includes(u.email);
  // ¿Puede ver este acuerdo? Quien lo propone, quien lo aprueba, quien lleva el salón, administradores, jurídico, financiero y editores de plantillas
  const puedeVer = async (id: number) => {
    const { data: a } = await db().from('acuerdos').select('id,company_id,propuesto_por,aprobador,local_id').eq('id', id).maybeSingle();
    if (!a || a.company_id !== u.companyId) return null;
    if ([a.propuesto_por, a.aprobador].map((x: string) => String(x || '').toLowerCase()).includes(u.email) || u.rol === 'admin') return a;
    const aj = await ajustesDe();
    if (enLista(aj?.juridico) || enLista(aj?.financiero) || enLista(aj?.editores)) return a;
    return (await llevaLocal(a.local_id)) ? a : null;
  };

  if (b.op === 'url') {
    const a0 = await puedeVer(+b.id); if (!a0) return json({ error: 'no_autorizado' }, 403);
    // Jaime 23/12: el área manager ve el borrador antes de pedir aprobación y el documento final para enviarlo al franquiciado
    const { a } = await cargar(+b.id);
    const ref = b.cual === 'firmado' ? a.firmado_ref : b.cual === 'certificado' ? a.certificado_ref : a.pdf_ref;
    if (!ref) return json({ error: 'sin_documento' }, 404);
    const url = await almacenAcuerdos.enlace(ref, 600, b.descargar ? `${a.numero}${b.cual === 'firmado' ? ' firmado' : b.cual === 'certificado' ? ' certificado de firma' : ''}.pdf` : undefined);
    await evento(a.id, 'descargado', { actor: u.email, detalle: { cual: b.cual || 'documento' } });
    return json({ url });
  }
  if (b.op === 'vista') {
    if (!await puedeVer(+b.id)) return json({ error: 'no_autorizado' }, 403);
    const { a } = await cargar(+b.id), r = await vista(a);
    if (r) await evento(a.id, 'descargado', { actor: u.email, detalle: { cual: 'documento' } });
    return r || json({ error: 'sin_firmas' }, 404);
  }
  if (b.op === 'previa') {
    // Vista previa del borrador antes de proponer (no se guarda)
    const { data: pl } = await db().from('acuerdo_plantillas').select('titulo,cuerpo,version').eq('company_id', u.companyId).eq('tipo', b.acuerdo?.tipo).eq('activa', true).order('version', { ascending: false }).limit(1).maybeSingle();
    if (!pl) return json({ error: 'sin_plantilla' }, 404);
    const aj = await ajustesDe();
    // Vista previa: administradores, editores de plantillas, quien puede ver el acuerdo ya guardado y quien lleva el salón (Jaime 23/12)
    const id0 = +(b.acuerdo?.id || 0);
    const ok = u.rol === 'admin' || enLista(aj?.editores) || (id0 && await puedeVer(id0)) || await llevaLocal(b.acuerdo?.local_id);
    if (!ok) return json({ error: 'no_autorizado' }, 403);
    const ax = await anexoDe(u.companyId, await completar(u.companyId, { ...b.acuerdo, id: 0, numero: null }));
    const bytes = await documento(ax.a as Acuerdo, pl, await companiaDe(u.companyId, ax.a.datos, aj?.compania, aj?.firmantes?.[b.acuerdo?.tipo]), undefined, ax.anexo);
    return new Response(bytes, { headers: { ...cors, 'Content-Type': 'application/pdf' } });
  }
  if (b.op === 'texto') {
    // Texto del documento con los datos puestos, para ajustarlo a mano antes de firmar (Jaime 23/12)
    const aj = await ajustesDe();
    const id0 = +(b.acuerdo?.id || 0);
    const ok = u.rol === 'admin' || enLista(aj?.editores) || (id0 && await puedeVer(id0)) || await llevaLocal(b.acuerdo?.local_id);
    if (!ok) return json({ error: 'no_autorizado' }, 403);
    const a = id0 ? (await cargar(id0)).a : b.acuerdo;
    if (id0 && a.company_id !== u.companyId) return json({ error: 'no_autorizado' }, 403);
    // Siempre la plantilla activa del tipo: si Legal la ha mejorado, el texto a ajustar ya sale con la versión nueva
    const { data: pl } = await db().from('acuerdo_plantillas').select('titulo,cuerpo,version').eq('company_id', u.companyId).eq('tipo', a.tipo).eq('activa', true).order('version', { ascending: false }).limit(1).maybeSingle();
    if (!pl) return json({ error: 'sin_plantilla' }, 404);
    const ax = await anexoDe(u.companyId, await completar(u.companyId, a));
    return json({ texto: textoResuelto(ax.a as Acuerdo, pl, await companiaDe(u.companyId, ax.a.datos, aj?.compania, aj?.firmantes?.[a.tipo])) });
  }
  if (b.op === 'tick') return json({ hechos: await tick() });
  if (b.op === 'config') return json({ sms: smsDisponible() });
  return json({ error: 'op_desconocida' }, 400);
}

export async function manejar(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'metodo' }, 405);
  let b: any = {};
  try { b = await req.json(); } catch { return json({ error: 'json' }, 400); }
  try {
    const cron = req.headers.get('x-cron-secret');
    if (cron) {
      const { data: ok } = await db().rpc('acuerdos_check_cron', { p: cron });
      if (!ok) return json({ error: 'no_autorizado' }, 401);
      if (b.op === 'mantenimiento') { await mantenimiento(); return json({ ok: true }); }
      return json({ hechos: await tick() });
    }
    if (b.op === 'comprobar') return await comprobar(b);
    if (['ver', 'codigo', 'sms', 'verificar', 'verificar_sms', 'firmar', 'rechazar'].includes(b.op) || (b.op === 'vista' && (b.t || b.acuerdo))) return await publica(req, b);
    return await interna(req, b);
  } catch (e) {
    console.error(b.op, e);
    return json({ error: (e as Error).message.slice(0, 300) }, 500);
  }
}

if ((globalThis as any).Deno?.serve) (globalThis as any).Deno.serve(manejar);
