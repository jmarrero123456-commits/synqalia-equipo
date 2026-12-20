// synqalia · función «maxneo-correo» (19/12/2026): lee en segundo plano el correo diario de Maxneo (envío 9, 00:00 de Madrid)
// que llega al buzón de Jaime con tres Excel: venta (informe 188), cobros (189) y stock y movimientos (190).
// 1. Busca por Microsoft Graph los correos de noreply@grupoprovalliance.es con asunto «Informe Jaime» que no se hayan leído aquí.
// 2. Guarda cada adjunto en el bucket privado «maxneo» (lib/storage) y lo apunta en maxneo_adjuntos.
// 3. El de stock se carga ya (stock_cargar_servicio, en trozos); el catálogo de productos va a maxneo_productos.
// 4. Venta, cobros, turnos, reservas y compras se copian fila a fila a maxneo_filas (estado 'filas') para el cargador de su módulo.
// Llamadas:  programada (cabecera x-cron-secret = MAXNEO_CRON_SECRET o prov_ajustes.maxneo_cron_secret): { action: 'tick' }
//            equipo (sesión de Synqalia, rol admin): { action: 'leer' } (lo mismo, a mano) · { action: 'reprocesar', id }
// Variables: MAXNEO_BUZON (correo con Microsoft conectado que recibe el envío; por defecto j.marrero@correo-provalliance.es),
//            MAXNEO_REMITENTE (por defecto noreply@grupoprovalliance.es), MAXNEO_EMPRESA (por defecto provalliance).
// Portable: solo fetch, variables de entorno, lib/auth, lib/storage y SQL estándar; Deno.serve se cambia por Node.
import * as XLSX from 'npm:xlsx@0.18.5';
import { unzipSync } from 'npm:fflate@0.8.2';
import { clienteServicio, usuarioDePeticion } from '../_shared/auth.ts';
import { almacen, nombreSeguro } from '../_shared/storage.ts';
import { tokenDe } from '../_shared/correo-graph.ts';
import { env } from '../_shared/env.ts';
import { leerStockMaxneo } from '../_shared/maxneo-stock.js';

const db = clienteServicio();
const st = almacen(db);
const G = 'https://graph.microsoft.com/v1.0';
const BUCKET = 'maxneo';
const BUZON = () => (env('MAXNEO_BUZON') || 'j.marrero@correo-provalliance.es').toLowerCase();
const REMITENTE = () => (env('MAXNEO_REMITENTE') || 'noreply@grupoprovalliance.es').toLowerCase();
const EMPRESA = () => env('MAXNEO_EMPRESA') || 'provalliance';
const TROZO = 2500;

const cors = {
  'Access-Control-Allow-Origin': env('APP_ORIGEN') || 'https://app.synqalia.com',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

async function cronValido(dado: string): Promise<boolean> {
  if (dado.length < 20) return false;
  const sec = env('MAXNEO_CRON_SECRET') || (await db.from('prov_ajustes').select('valor').eq('clave', 'maxneo_cron_secret').maybeSingle()).data?.valor;
  return !!sec && sec === dado;
}

function tipoDe(nombre: string, asunto: string): string {
  const n = (nombre + ' ' + asunto).toLowerCase(), f = nombre.toLowerCase();
  if (/\.zip$/i.test(nombre)) return 'zip';                  // Maxneo junta los informes en un .zip
  if (/stock|movimiento/.test(f)) return 'stock';
  if (/cobro|pagos-del-pos|pagos del pos/.test(f)) return 'cobros';
  if (/venta|contribucion/.test(f)) return 'venta';
  if (/^productos|^variantes/.test(f)) return 'catalogo';
  if (/turno/.test(f)) return 'turnos';                       // Turnos de staff (horas, ausencias)
  if (/reserva/.test(f)) return 'reservas';                   // Reservas (ocupación)
  if (/compras/.test(f)) return 'compras';                    // Compras de clientes (tickets, género)
  return /\.(xlsx|xls|csv)$/i.test(nombre) && /informe jaime/.test(n) ? 'otro' : 'ignorado';
}
// CSV de Maxneo (separador «;», comillas dobles, UTF-8 con BOM) → filas, como sheet_to_json(header:1).
function filasCsv(bytes: Uint8Array): (string | null)[][] {
  const t = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
  const sep = (t.split('\n', 1)[0].match(/;/g) || []).length >= (t.split('\n', 1)[0].match(/,/g) || []).length ? ';' : ',';
  const rows: (string | null)[][] = []; let r: (string | null)[] = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === sep) { r.push(f === '' ? null : f); f = ''; }
    else if (c === '\n') { f = f.replace(/\r$/, ''); r.push(f === '' ? null : f); rows.push(r); r = []; f = ''; }
    else f += c;
  }
  if (f || r.length) { r.push(f === '' ? null : f); rows.push(r); }
  return rows;
}
async function sha256(b: Uint8Array) {
  const h = await crypto.subtle.digest('SHA-256', b);
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const diaAnterior = (iso: string) => {
  // El correo sale a las 00:00 de Madrid con los datos del día anterior.
  const madrid = new Date(new Date(iso).toLocaleString('en-US', { timeZone: 'Europe/Madrid' }));
  madrid.setDate(madrid.getDate() - 1);
  return `${madrid.getFullYear()}-${String(madrid.getMonth() + 1).padStart(2, '0')}-${String(madrid.getDate()).padStart(2, '0')}`;
};
function b64aBytes(s: string): Uint8Array {
  const bin = atob(s); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

// ---------- 1 y 2: leer el buzón y guardar los adjuntos ----------
async function leerBuzon() {
  const co = EMPRESA();
  const token = await tokenDe(BUZON());
  const H = { Authorization: `Bearer ${token}` };
  const desde = new Date(Date.now() - 4 * 86400000).toISOString();
  const filtro = `receivedDateTime ge ${desde} and from/emailAddress/address eq '${REMITENTE()}' and hasAttachments eq true`;
  const r = await fetch(`${G}/me/messages?$filter=${encodeURIComponent(filtro)}&$select=id,subject,receivedDateTime&$top=25`, { headers: H });
  if (!r.ok) throw new Error('Graph ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const mensajes = ((await r.json()).value || []).filter((m: any) => /informe jaime/i.test(m.subject || ''));
  let nuevos = 0;
  for (const m of mensajes) {
    const { data: ya } = await db.from('maxneo_adjuntos').select('id').eq('company_id', co).eq('mensaje_id', m.id).limit(1);
    if (ya?.length) continue;
    const ra = await fetch(`${G}/me/messages/${encodeURIComponent(m.id)}/attachments`, { headers: H });
    if (!ra.ok) throw new Error('Graph adjuntos ' + ra.status);
    const fecha = diaAnterior(m.receivedDateTime);
    for (const a of (await ra.json()).value || []) {
      if (a['@odata.type'] !== '#microsoft.graph.fileAttachment' || !a.contentBytes) continue;
      const nombre = String(a.name || 'adjunto');
      const tipo = tipoDe(nombre, m.subject || '');
      const bytes = b64aBytes(a.contentBytes);
      const huella = await sha256(bytes);
      let archivo_ref: string | null = null;
      if (tipo !== 'ignorado') archivo_ref = await st.subir(BUCKET, `${co}/${fecha}/${nombreSeguro(nombre)}`, bytes, a.contentType || 'application/octet-stream');
      const { error } = await db.from('maxneo_adjuntos').insert({
        company_id: co, mensaje_id: m.id, recibido_at: m.receivedDateTime, asunto: m.subject, nombre, tipo, fecha,
        tamano: bytes.length, sha256: huella, archivo_ref, estado: tipo === 'ignorado' ? 'ignorado' : 'recibido',
      });
      if (error && !/duplicate/i.test(error.message)) throw error;
      nuevos++;
    }
    await db.from('audit_log').insert({ company_id: co, accion: 'maxneo.correo', detalle: { asunto: m.subject, recibido: m.receivedDateTime, fecha } });
  }
  return { correos: mensajes.length, adjuntos_nuevos: nuevos };
}

// ---------- 3: cargar el stock ----------
async function procesarStock(a: any) {
  await db.from('maxneo_adjuntos').update({ estado: 'procesando', error: null }).eq('id', a.id);
  try {
    const bytes = await st.bajar(a.archivo_ref);
    let hojas: any[];
    if (/\.csv$/i.test(a.nombre)) hojas = [{ nombre: a.nombre, filas: filasCsv(bytes) }];
    else {
      const wb = XLSX.read(bytes, { type: 'array', cellDates: true });
      hojas = wb.SheetNames.map((n: string) => ({ nombre: n, filas: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }) }));
    }
    const L = leerStockMaxneo(hojas);
    if (!L.items.length && !L.movs.length) throw new Error('El Excel no trae stock ni movimientos' + (L.avisos.length ? ': ' + L.avisos.join('; ') : ''));
    let carga: number | null = null, tot = { items: 0, movs: 0, sin_local: null as number | null };
    const base = { fuente: 'maxneo_correo', archivo: a.nombre, fecha: a.fecha || L.fecha };
    const partes: any[] = [];
    for (let i = 0; i < L.items.length; i += TROZO) partes.push({ items: L.items.slice(i, i + TROZO) });
    for (let i = 0; i < L.movs.length; i += TROZO) partes.push({ movs: L.movs.slice(i, i + TROZO) });
    if (!partes.length) partes.push({});
    for (let i = 0; i < partes.length; i++) {
      const { data, error } = await db.rpc('stock_cargar_servicio', { p_company: a.company_id, p: { ...base, ...partes[i], carga, final: i === partes.length - 1 } });
      if (error) throw error;
      carga = data.carga; tot.items += data.items || 0; tot.movs += data.movs || 0; tot.sin_local = data.sin_local ?? tot.sin_local;
    }
    const res = { carga, ...tot, avisos: L.avisos };
    await db.from('maxneo_adjuntos').update({ estado: 'procesado', resultado: res, procesado_at: new Date().toISOString() }).eq('id', a.id);
    return res;
  } catch (e) {
    const msg = (e as Error).message || String(e);
    await db.from('maxneo_adjuntos').update({ estado: 'error', error: msg.slice(0, 500) }).eq('id', a.id);
    return { error: msg };
  }
}

// Maxneo manda los tres Excel dentro de un .zip: se abre y cada Excel pasa a ser un adjunto más (mismo correo).
// Catálogo de productos (tabla «Productos - Listado detalle» del informe 188): marca, familia y subfamilia por producto.
const normC = (x: unknown) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const COLS_CAT: Record<string, string> = {
  'nombre': 'producto', 'producto': 'producto', 'nombre del producto': 'producto', 'marca': 'marca', 'tipo': 'tipo', 'tipo de producto': 'tipo',
  'eje': 'eje', 'familia': 'familia', 'subfamilia': 'subfamilia', 'codigo de barras': 'ean', 'codigo barras': 'ean', 'ean': 'ean',
  'solucion': 'solucion', 'tendencia': 'tendencia', 'tipo de cabello': 'tipo_cabello', 'id pos': 'id_pos', 'id en pos': 'id_pos', 'id del pos': 'id_pos', 'precio de coste': 'coste',
  // Cabeceras reales del informe 188 (tabla Productos):
  'id de pos': 'id_pos', 'eje de producto': 'eje', 'familia de producto': 'familia', 'subfamilia de producto': 'subfamilia',
  'tipo de cabello principal de producto': 'tipo_cabello', 'precio coste': 'coste',
};
async function procesarCatalogo(a: any) {
  await db.from('maxneo_adjuntos').update({ estado: 'procesando', error: null }).eq('id', a.id);
  try {
    const bytes = await st.bajar(a.archivo_ref);
    let filas: any[][];
    if (/\.csv$/i.test(a.nombre)) filas = filasCsv(bytes);
    else { const wb = XLSX.read(bytes, { type: 'array' }); filas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }); }
    let h = -1, mapa: Record<number, string> = {};
    for (let i = 0; i < Math.min(filas.length, 15) && h < 0; i++) {
      const m: Record<number, string> = {}, usados = new Set<string>();
      (filas[i] || []).forEach((c, j) => { const k = COLS_CAT[normC(c)]; if (k && !usados.has(k)) { m[j] = k; usados.add(k); } });
      if (usados.has('producto') && (usados.has('familia') || usados.has('marca'))) { h = i; mapa = m; }
    }
    if (h < 0) throw new Error('Sin cabeceras de catálogo: ' + (filas[0] || []).slice(0, 25).join(' | '));
    const out: any[] = [];
    for (let i = h + 1; i < filas.length; i++) {
      const r = filas[i]; if (!r) continue; const o: any = {};
      for (const [j, k] of Object.entries(mapa)) o[k] = r[Number(j)];
      if (!o.producto) continue;
      if (o.coste != null) { const v = String(o.coste).replace(/[€\s]/g, ''); o.coste = /,\d{1,4}$/.test(v) ? Number(v.replace(/\./g, '').replace(',', '.')) : Number(v); if (!isFinite(o.coste)) o.coste = null; }
      out.push(o);
    }
    let n = 0;
    for (let i = 0; i < out.length; i += 3000) {
      const { data, error } = await db.rpc('catalogo_cargar_servicio', { p_company: a.company_id, p: { filas: out.slice(i, i + 3000) } });
      if (error) throw error; n += data || 0;
    }
    const res = { productos: n, columnas: Object.values(mapa) };
    await db.from('maxneo_adjuntos').update({ tipo: 'catalogo', estado: 'procesado', resultado: res, procesado_at: new Date().toISOString() }).eq('id', a.id);
    return res;
  } catch (e) {
    const msg = (e as Error).message || String(e);
    await db.from('maxneo_adjuntos').update({ estado: 'error', error: msg.slice(0, 500) }).eq('id', a.id);
    return { error: msg };
  }
}

// ---------- 4: resto de tablas (venta, cobros, turnos, reservas, compras) → maxneo_filas ----------
// Cada fila del CSV se guarda como objeto {cabecera: valor}; el adjunto queda en 'filas' para el cargador de su módulo.
// En resultado.muestra quedan la cabecera y 2 filas de ejemplo.
const TIPOS_FILAS = ['venta', 'cobros', 'turnos', 'reservas', 'compras'];
async function procesarFilas(a: any) {
  try {
    const bytes = await st.bajar(a.archivo_ref);
    let filas: any[][];
    if (/\.csv$/i.test(a.nombre)) filas = filasCsv(bytes);
    else { const wb = XLSX.read(bytes, { type: 'array', cellDates: true }); filas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }); }
    const cab = (filas[0] || []).map((c, j) => String(c ?? '').trim() || 'col' + (j + 1));
    const objs = filas.slice(1).filter((r) => r && r.some((v) => v != null && v !== '')).map((r) => Object.fromEntries(cab.map((c, j) => [c, r[j] ?? null])));
    const muestra = { cabecera: cab, filas: objs.slice(0, 2), total: objs.length };
    let guardadas = 0, sinTabla = false;
    for (let i = 0; i < objs.length; i += 1000) {
      const { error } = await db.from('maxneo_filas').upsert(
        objs.slice(i, i + 1000).map((fila, k) => ({ company_id: a.company_id, adjunto_id: a.id, tipo: a.tipo, fecha: a.fecha, n: i + k + 1, fila })),
        { onConflict: 'adjunto_id,n', ignoreDuplicates: true });
      if (error) { if (/maxneo_filas/.test(error.message) && /(does not exist|schema cache)/i.test(error.message)) { sinTabla = true; break; } throw error; }
      guardadas += Math.min(1000, objs.length - i);
    }
    const res = { ...(a.resultado || {}), muestra, filas: sinTabla ? null : guardadas };
    await db.from('maxneo_adjuntos').update(sinTabla ? { resultado: res } : { estado: 'filas', resultado: res, procesado_at: new Date().toISOString() }).eq('id', a.id);
    return { id: a.id, tipo: a.tipo, total: objs.length, guardadas: sinTabla ? 0 : guardadas };
  } catch (e) {
    const msg = (e as Error).message || String(e);
    await db.from('maxneo_adjuntos').update({ estado: 'error', error: msg.slice(0, 500) }).eq('id', a.id);
    return { id: a.id, error: msg };
  }
}

async function expandirZips(co: string) {
  const { data: zips } = await db.from('maxneo_adjuntos').select('*').eq('company_id', co).eq('estado', 'recibido').ilike('nombre', '%.zip').limit(10);
  let n = 0;
  for (const z of zips || []) {
    try {
      const archivos = unzipSync(await st.bajar(z.archivo_ref));
      const dentro: string[] = [];
      for (const [ruta, bytes] of Object.entries(archivos)) {
        const nombre = ruta.split('/').pop() || ruta;
        if (!nombre || !/\.(xlsx|xls|csv)$/i.test(nombre)) continue;
        const tipo = tipoDe(nombre, z.asunto || '');
        const archivo_ref = await st.subir(BUCKET, `${co}/${z.fecha}/${nombreSeguro(nombre)}`, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        const { error } = await db.from('maxneo_adjuntos').insert({
          company_id: co, mensaje_id: z.mensaje_id, recibido_at: z.recibido_at, asunto: z.asunto, nombre, tipo, fecha: z.fecha,
          tamano: bytes.length, sha256: await sha256(bytes), archivo_ref, estado: tipo === 'ignorado' ? 'ignorado' : 'recibido',
        });
        if (error && !/duplicate/i.test(error.message)) throw error;
        dentro.push(nombre); n++;
      }
      await db.from('maxneo_adjuntos').update({ tipo: 'zip', estado: 'procesado', resultado: { archivos: dentro }, procesado_at: new Date().toISOString() }).eq('id', z.id);
    } catch (e) {
      await db.from('maxneo_adjuntos').update({ tipo: 'zip', estado: 'error', error: ((e as Error).message || String(e)).slice(0, 500) }).eq('id', z.id);
    }
  }
  return n;
}

let _hayFilas: boolean | null = null;
async function hayTablaFilas() {
  if (_hayFilas === null) { const { error } = await db.from('maxneo_filas').select('id', { head: true, count: 'exact' }).limit(1); _hayFilas = !error; }
  return _hayFilas;
}

async function tick() {
  const leido = await leerBuzon();
  const del_zip = await expandirZips(EMPRESA());
  const { data: cola } = await db.from('maxneo_adjuntos').select('*').eq('company_id', EMPRESA()).eq('tipo', 'stock')
    .eq('estado', 'recibido').order('fecha').limit(3);
  const cargas = [];
  for (const a of cola || []) cargas.push({ id: a.id, fecha: a.fecha, ...(await procesarStock(a)) });
  // Catálogo: solo el más reciente sin procesar (cada día llega entero).
  const { data: cat } = await db.from('maxneo_adjuntos').select('*').eq('company_id', EMPRESA()).eq('estado', 'recibido')
    .ilike('nombre', 'productos%').order('fecha', { ascending: false }).order('id', { ascending: false }).limit(1);
  const catalogo = cat?.length ? { id: cat[0].id, ...(await procesarCatalogo(cat[0])) } : null;
  // Resto de tablas: las que aún no tienen muestra o, si existe maxneo_filas, las que siguen en 'recibido'.
  const { data: otras } = await db.from('maxneo_adjuntos').select('*').eq('company_id', EMPRESA()).eq('estado', 'recibido')
    .in('tipo', TIPOS_FILAS).order('fecha').order('id').limit(12);
  const filas = [];
  for (const a of otras || []) if (!a.resultado?.muestra || (await hayTablaFilas())) filas.push(await procesarFilas(a));
  // Cargadores de cada módulo que leen de maxneo_filas (hoy: Dashboard de salones → turnos y reservas de 7 días).
  let equipo: unknown = null;
  if (await hayTablaFilas()) { const { data, error } = await db.rpc('equipo_cargar_pendientes'); equipo = error ? { error: error.message } : data; }
  return { ...leido, del_zip, cargas, catalogo, filas, equipo };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === 'tick') {
      if (!(await cronValido(req.headers.get('x-cron-secret') || ''))) return json({ error: 'No autorizado' }, 401);
      return json(await tick());
    }
    if (b.action === 'url') {
      // Carga puntual de un export de Maxneo (enlace de descarga de www.grupoprovalliance.es). Solo con el secreto del cron.
      if (!(await cronValido(req.headers.get('x-cron-secret') || ''))) return json({ error: 'No autorizado' }, 401);
      const url = new URL(String(b.url || ''));
      if (url.protocol !== 'https:' || !/(^|\.)grupoprovalliance\.es$/.test(url.hostname)) return json({ error: 'URL no permitida' }, 400);
      const r = await fetch(url.toString());
      if (!r.ok) return json({ error: 'Descarga ' + r.status }, 502);
      const bytes = new Uint8Array(await r.arrayBuffer());
      const co = EMPRESA(), nombre = String(b.nombre || url.pathname.split('/').pop() || 'export.csv');
      const fecha = String(b.fecha || diaAnterior(new Date().toISOString()));
      const archivo_ref = await st.subir(BUCKET, `${co}/${fecha}/${nombreSeguro(nombre)}`, bytes, 'text/csv');
      const { data: fila, error } = await db.from('maxneo_adjuntos').insert({
        company_id: co, mensaje_id: 'manual-' + Date.now(), recibido_at: new Date().toISOString(), asunto: 'Carga manual', nombre,
        tipo: tipoDe(nombre, ''), fecha, tamano: bytes.length, sha256: await sha256(bytes), archivo_ref, estado: 'recibido',
      }).select('*').single();
      if (error) throw error;
      return json(fila.tipo === 'stock' ? { id: fila.id, ...(await procesarStock(fila)) } : { id: fila.id, tipo: fila.tipo, bytes: bytes.length });
    }
    const u = await usuarioDePeticion(req);
    if (!u || u === 'no_miembro' || u.rol !== 'admin') return json({ error: 'Solo un administrador' }, 403);
    if (u.companyId !== EMPRESA()) return json({ error: 'Empresa no válida' }, 403);
    if (b.action === 'leer') return json(await tick());
    if (b.action === 'reprocesar') {
      const { data: a } = await db.from('maxneo_adjuntos').select('*').eq('id', Number(b.id)).eq('company_id', u.companyId).maybeSingle();
      if (!a || a.tipo !== 'stock') return json({ error: 'Adjunto de stock no encontrado' }, 404);
      return json(await procesarStock(a));
    }
    return json({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message || 'Error' }, 500);
  }
});
