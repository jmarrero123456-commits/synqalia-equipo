// Robot de Square (solo lectura) · salones Mondame de Tenerife (OMC! Añaza, La Laguna, Martiánez y Siam Mall).
// Usa la API OFICIAL de Square con un permiso OAuth de solo lectura que el dueño de la cuenta autoriza una vez
// (ver src/square-autorizar.js). No usa navegador ni la contraseña de nadie.
// Junta en un JSON las ventas del mes en curso por salón, estilista, familia (categoría) y producto, y la venta de
// cada día por salón y estilista (equipo_venta_dia), y lo sube a
// Synqalia («ingesta», tipo square_dia). Synqalia lo carga con square_cargar_servicio() en las tablas equipo_*.
//
// Estilista de cada línea: la API de Square no da el «atribuido a» de cada línea (sí sale en el panel web). Se toma
// de la cita (Bookings): misma ubicación, mismo cliente y mismo día; primero la cita con ese mismo servicio, si no,
// la persona de la primera cita del cliente ese día. Lo que no casa con ninguna cita queda «Sin asignar».
//
// Solo lectura: el robot solo llama a las direcciones de PERMITIDAS (consultas). Los permisos del token tampoco
// permiten escribir (MERCHANT_PROFILE_READ, ORDERS_READ, ITEMS_READ, APPOINTMENTS_READ, APPOINTMENTS_ALL_READ,
// EMPLOYEES_READ).
//
// Variables de entorno (nunca en el código): SQUARE_CLIENT_ID, SQUARE_CLIENT_SECRET, SQUARE_REFRESH_TOKEN,
//   SQUARE_ROBOT_TOKEN (token del robot en Synqalia, origen «square»), SYNQALIA_INGESTA_URL.
//   Opcionales: SQUARE_VERSION, SQUARE_UBICACIONES (ids separados por comas; por defecto todas las activas),
//   FECHA (AAAA-MM-DD, día que se cierra; por defecto ayer en Canarias), MES (AAAA-MM: recarga un mes entero), DATOS.
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { subirArchivo } from './synqalia.js';

const req = (n) => { const v = process.env[n]; if (!v) throw new Error(`Falta la variable ${n}`); return v; };
const log = (...a) => console.log(new Date().toISOString(), ...a);
const DATOS = process.env.DATOS || '/datos';
const BASE = 'https://connect.squareup.com';
const VERSION = process.env.SQUARE_VERSION || '2025-01-23';
const TZ = 'Atlantic/Canary';
if (process.env.SQUARE_ROBOT_TOKEN) process.env.SYNQALIA_ROBOT_TOKEN = process.env.SQUARE_ROBOT_TOKEN;

// Únicas direcciones a las que puede llamar el robot (todas de consulta; los POST de Square aquí son búsquedas).
const PERMITIDAS = [
  ['POST', /^\/oauth2\/token$/],
  ['GET', /^\/v2\/locations$/],
  ['POST', /^\/v2\/orders\/search$/],
  ['POST', /^\/v2\/catalog\/batch-retrieve$/],
  ['GET', /^\/v2\/bookings$/],
  ['POST', /^\/v2\/team-members\/search$/],
];

let token = null;
async function llamar(metodo, ruta, cuerpo, consulta) {
  if (!PERMITIDAS.some(([m, p]) => m === metodo && p.test(ruta))) throw new Error(`[solo lectura] dirección no permitida: ${metodo} ${ruta}`);
  const url = new URL(ruta, BASE);
  for (const [k, v] of Object.entries(consulta || {})) if (v != null) url.searchParams.set(k, v);
  for (let intento = 1; ; intento++) {
    const r = await fetch(url, {
      method: metodo,
      headers: { 'Square-Version': VERSION, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(120_000),
    });
    if ((r.status === 429 || r.status >= 500) && intento < 5) { await new Promise((s) => setTimeout(s, 2000 * intento)); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${ruta}: ${r.status} ${(j.errors || []).map((e) => e.code + ' ' + (e.detail || '')).join('; ') || j.message || ''}`);
    return j;
  }
}

// Cada noche se pide un token de acceso nuevo con el de renovación (el de acceso caduca a los 30 días).
async function entrar() {
  const j = await llamar('POST', '/oauth2/token', {
    client_id: req('SQUARE_CLIENT_ID'), client_secret: req('SQUARE_CLIENT_SECRET'),
    grant_type: 'refresh_token', refresh_token: req('SQUARE_REFRESH_TOKEN'),
  });
  token = j.access_token;
  if (!token) throw new Error('Square no ha devuelto token de acceso (¿permiso revocado?)');
}

// ---------- fechas ----------
const iso = (d) => d.toISOString().slice(0, 10);
const diaCanarias = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms));
function ayerCanarias() {
  const hoy = diaCanarias(Date.now());
  const d = new Date(hoy + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d;
}
const finDeMes = (y, m) => new Date(Date.UTC(y, m, 0));
// Hora de Canarias → instante (Canarias es UTC+0 en invierno y UTC+1 en verano).
function instante(diaIso, fin) {
  const guess = new Date(`${diaIso}T${fin ? '23:59:59.999' : '00:00:00.000'}Z`);
  const off = new Date(guess.toLocaleString('en-US', { timeZone: TZ })) - new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(guess.getTime() - off).toISOString();
}
// Meses a leer: el del día cerrado y, los 3 primeros días, también el anterior (cierres y correcciones).
function rangos(fecha) {
  if (process.env.MES) { const [y, m] = process.env.MES.split('-').map(Number); return [{ mes: `${process.env.MES}-01`, desde: `${process.env.MES}-01`, hasta: iso(finDeMes(y, m)) }]; }
  const y = fecha.getUTCFullYear(), m = fecha.getUTCMonth() + 1, mm = String(m).padStart(2, '0');
  const out = [{ mes: `${y}-${mm}-01`, desde: `${y}-${mm}-01`, hasta: iso(fecha) }];
  if (fecha.getUTCDate() <= 3) { const p = new Date(Date.UTC(y, m - 2, 1)); out.push({ mes: iso(p), desde: iso(p), hasta: iso(finDeMes(p.getUTCFullYear(), p.getUTCMonth() + 1)) }); }
  return out;
}

// ---------- lectura ----------
async function pedidos(ubicaciones, desde, hasta) {
  const out = []; let cursor;
  do {
    const j = await llamar('POST', '/v2/orders/search', {
      location_ids: ubicaciones, limit: 500, cursor,
      query: { filter: { state_filter: { states: ['COMPLETED'] },
        date_time_filter: { closed_at: { start_at: instante(desde, false), end_at: instante(hasta, true) } } },
        sort: { sort_field: 'CLOSED_AT', sort_order: 'ASC' } },
    });
    out.push(...(j.orders || [])); cursor = j.cursor;
  } while (cursor);
  return out;
}
async function citas(ubicacion, desde, hasta) {
  const out = []; let cursor;
  do {
    const j = await llamar('GET', '/v2/bookings', null, { location_id: ubicacion, start_at_min: instante(desde, false), start_at_max: instante(hasta, true), limit: 100, cursor });
    out.push(...(j.bookings || [])); cursor = j.cursor;
  } while (cursor);
  return out;
}
async function equipo() {
  const out = []; let cursor;
  do {
    const j = await llamar('POST', '/v2/team-members/search', { limit: 200, cursor });
    out.push(...(j.team_members || [])); cursor = j.cursor;
  } while (cursor);
  return out;
}
// Variación → { nombre del artículo, categoría, tipo (servicio de cita o producto) }.
async function catalogo(ids) {
  const res = new Map(), objs = new Map();
  const lista = [...ids];
  for (let i = 0; i < lista.length; i += 1000) {
    const j = await llamar('POST', '/v2/catalog/batch-retrieve', { object_ids: lista.slice(i, i + 1000), include_related_objects: true, include_deleted_objects: true });
    for (const o of [...(j.objects || []), ...(j.related_objects || [])]) objs.set(o.id, o);
  }
  const faltan = new Set();
  for (const o of objs.values()) {
    const d = o.item_data; if (!d) continue;
    const cat = d.reporting_category?.id || d.categories?.[0]?.id || d.category_id;
    if (cat && !objs.has(cat)) faltan.add(cat);
  }
  if (faltan.size) {
    const j = await llamar('POST', '/v2/catalog/batch-retrieve', { object_ids: [...faltan], include_deleted_objects: true });
    for (const o of j.objects || []) objs.set(o.id, o);
  }
  for (const id of ids) {
    const v = objs.get(id); const it = v && objs.get(v.item_variation_data?.item_id);
    const d = it?.item_data || {};
    const cat = objs.get(d.reporting_category?.id || d.categories?.[0]?.id || d.category_id)?.category_data?.name || '';
    res.set(id, { articulo: d.name || '', categoria: cat, tipo: d.product_type || '' });
  }
  return res;
}

// ---------- reparto ----------
const m = (x) => (x ? Number(x.amount) / 100 : 0);
function clase(l, info) {
  const n = l.name || info?.articulo || '';
  if (/fianza/i.test(n)) return 'fianza';
  if (/propina/i.test(n)) return 'propina';
  if (l.item_type === 'GIFT_CARD') return 'tarjeta_regalo';
  if (info?.tipo === 'APPOINTMENTS_SERVICE') return 'servicio';
  if (/^lavado/i.test(n) || /^lavado/i.test(info?.categoria || '')) return 'servicio';
  if (info?.categoria === 'Producto Uso') return 'otro';
  if (l.item_type === 'CUSTOM_AMOUNT' || !l.catalog_object_id) return 'otro';
  return 'producto';
}

async function main() {
  const fecha = process.env.FECHA ? new Date(process.env.FECHA + 'T00:00:00Z') : ayerCanarias();
  await entrar();
  const locs = ((await llamar('GET', '/v2/locations')).locations || []).filter((l) => l.status === 'ACTIVE');
  const elegidas = process.env.SQUARE_UBICACIONES ? process.env.SQUARE_UBICACIONES.split(',').map((s) => s.trim()) : locs.map((l) => l.id);
  const ubic = locs.filter((l) => elegidas.includes(l.id)).map((l) => ({ id: l.id, nombre: l.name }));
  // Del equipo solo se guarda id, nombre, puesto y estado (sin correos ni teléfonos).
  const team = (await equipo()).map((t) => ({ id: t.id, nombre: [t.given_name, t.family_name].filter(Boolean).join(' '),
    puesto: (t.wage_setting?.job_assignments || []).map((j) => j.job_title).join('/'), estado: t.status }));
  const nombre = new Map(team.map((t) => [t.id, t]));
  const out = { origen: 'square', fecha: iso(fecha), leido: new Date().toISOString(), ubicaciones: ubic, meses: [] };

  for (const r of rangos(fecha)) {
    const ords = await pedidos(ubic.map((u) => u.id), r.desde, r.hasta);
    const bks = []; for (const u of ubic) bks.push(...(await citas(u.id, r.desde, r.hasta)));
    // Citas por ubicación|cliente|día.
    const porCliente = new Map();
    for (const b of bks) {
      if (['CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_SELLER', 'DECLINED', 'NO_SHOW'].includes(b.status)) continue;
      const k = `${b.location_id}|${b.customer_id}|${diaCanarias(Date.parse(b.start_at))}`;
      const a = porCliente.get(k) || []; a.push(...(b.appointment_segments || [])); porCliente.set(k, a);
    }
    const ids = new Set();
    for (const o of ords) {
      for (const l of o.line_items || []) if (l.catalog_object_id) ids.add(l.catalog_object_id);
      for (const rt of o.returns || []) for (const l of rt.return_line_items || []) if (l.catalog_object_id) ids.add(l.catalog_object_id);
    }
    const cat = await catalogo(ids);

    const S = new Map(), P = new Map(), D = new Map(), V = new Map();
    const suma = (map, k, base, f) => { const x = map.get(k) || { ...base }; f(x); map.set(k, x); };
    for (const o of ords) {
      const dia = diaCanarias(Date.parse(o.closed_at || o.created_at));
      const segs = porCliente.get(`${o.location_id}|${o.customer_id}|${dia}`) || [];
      const lineas = [
        ...(o.line_items || []).map((l) => [l, 1]),
        ...(o.returns || []).flatMap((rt) => (rt.return_line_items || []).map((l) => [l, -1])),
      ];
      for (const [l, signo] of lineas) {
        const info = cat.get(l.catalog_object_id);
        const c = clase(l, info);
        // Importe con IGIC = total de la línea (ya descontado); neto = sin impuestos.
        const imp = signo * m(l.total_money), net = signo * (m(l.total_money) - m(l.total_tax_money));
        const uds = signo * Number(l.quantity || 0);
        const s = S.get(o.location_id) || { ubicacion: o.location_id, facturacion: 0, neta: 0, tickets: new Set(), servicios_n: 0, otros: {} };
        S.set(o.location_id, s);
        const seg = segs.find((x) => x.service_variation_id === l.catalog_object_id) || segs[0];
        const tm = seg?.team_member_id || null;
        const prof = tm || `sin-${o.location_id}`;
        // Venta diaria (equipo_venta_dia): total del salón (prof '') y por estilista.
        for (const pid of ['', prof]) suma(V, [dia, o.location_id, pid].join('|'), { fecha: dia, ubicacion: o.location_id, prof: pid,
          nombre: pid ? (tm ? (nombre.get(tm)?.nombre || tm) : 'Sin asignar') : null, servicios: 0, productos: 0, otros: 0, unidades_producto: 0,
          tickets: new Set(), tickets_producto: new Set() }, (v) => {
          if (c === 'servicio') v.servicios += imp;
          else if (c === 'producto') { v.productos += imp; v.unidades_producto += uds; if (signo > 0) v.tickets_producto.add(o.id); }
          else v.otros += imp;
          if (signo > 0 && (c === 'servicio' || c === 'producto')) v.tickets.add(o.id);
        });
        if (c !== 'servicio' && c !== 'producto') { s.otros[c] = (s.otros[c] || 0) + imp; continue; }
        s.facturacion += imp; s.neta += net; if (signo > 0) s.tickets.add(o.id); if (c === 'servicio') s.servicios_n += uds;
        suma(P, `${o.location_id}|${prof}`, { ubicacion: o.location_id, prof, nombre: tm ? (nombre.get(tm)?.nombre || tm) : 'Sin asignar',
          puesto: tm ? (nombre.get(tm)?.puesto || null) : null, servicios: 0, productos: 0, neto: 0, servicios_n: 0, unidades_producto: 0, tickets: new Set(), tickets_producto: new Set() }, (p) => {
          p.neto += net; if (signo > 0) p.tickets.add(o.id);
          if (c === 'servicio') { p.servicios += imp; p.servicios_n += uds; } else { p.productos += imp; p.unidades_producto += uds; if (signo > 0) p.tickets_producto.add(o.id); }
        });
        const tipo = c === 'servicio' ? 'familia_servicio' : 'marca_producto';
        const et = (info?.categoria || '').trim() || (c === 'servicio' ? 'Sin familia' : 'Sin marca');
        for (const pid of ['', prof]) suma(D, [o.location_id, tipo, pid, et].join('|'), { ubicacion: o.location_id, tipo, prof: pid, etiqueta: et, importe: 0, unidades: 0, tickets: new Set() },
          (d) => { d.importe += imp; d.unidades += uds; if (signo > 0) d.tickets.add(o.id); });
        const art = (l.name || info?.articulo || '?').trim();
        suma(D, [o.location_id, c, prof, art].join('|'), { ubicacion: o.location_id, tipo: c, prof, etiqueta: art, grupo: et, importe: 0, unidades: 0, tickets: new Set() },
          (d) => { d.importe += imp; d.unidades += uds; });
      }
    }
    const r2 = (x) => Math.round(x * 100) / 100;
    // Por estilista y mes: los 25 servicios y los 20 productos que más facturan (como Maxneo).
    const top = new Map();
    for (const d of D.values()) if (d.tipo === 'servicio' || d.tipo === 'producto') { const k = `${d.ubicacion}|${d.tipo}|${d.prof}`; (top.get(k) || top.set(k, []).get(k)).push(d); }
    const quedan = new Set();
    for (const [k, a] of top) a.sort((x, y) => y.importe - x.importe).slice(0, k.includes('|servicio|') ? 25 : 20).forEach((d) => quedan.add(d));
    out.meses.push({ ...r,
      salones: [...S.values()].map((s) => ({ ubicacion: s.ubicacion, facturacion: r2(s.facturacion), neta: r2(s.neta), tickets: s.tickets.size,
        servicios_n: s.servicios_n, otros: Object.fromEntries(Object.entries(s.otros).map(([k, v]) => [k, r2(v)])) })),
      profesionales: [...P.values()].map((p) => ({ ubicacion: p.ubicacion, prof: p.prof, nombre: p.nombre, puesto: p.puesto, servicios: r2(p.servicios),
        productos: r2(p.productos), neto: r2(p.neto), servicios_n: p.servicios_n, unidades_producto: p.unidades_producto,
        tickets: p.tickets.size, tickets_producto: p.tickets_producto.size })),
      desgloses: [...D.values()].filter((d) => d.tipo.includes('_') || quedan.has(d)).map((d) => ({ ubicacion: d.ubicacion, tipo: d.tipo, prof: d.prof,
        etiqueta: d.etiqueta, grupo: d.grupo || null, importe: r2(d.importe), unidades: d.unidades, tickets: d.tickets.size })),
      dias: [...V.values()].map((v) => ({ fecha: v.fecha, ubicacion: v.ubicacion, prof: v.prof, nombre: v.nombre, servicios: r2(v.servicios),
        productos: r2(v.productos), otros: r2(v.otros), unidades_producto: v.unidades_producto, tickets: v.tickets.size, tickets_producto: v.tickets_producto.size })),
      sin_cita: r2([...P.values()].filter((p) => p.prof.startsWith('sin-')).reduce((a, p) => a + p.servicios + p.productos, 0)) });
    log(`Mes ${r.mes}: ${ords.length} tickets, ${bks.length} citas, ${P.size} estilistas`);
  }

  const dir = join(DATOS, 'descargas'); await mkdir(dir, { recursive: true });
  const archivo = join(dir, `square_dia_${out.fecha}.json`);
  await writeFile(archivo, JSON.stringify(out));
  try {
    const r = await subirArchivo(archivo, { tipo: 'square_dia', periodo: out.fecha });
    log(`Square ${out.fecha}: ${r.duplicada ? 'ya estaba en Synqalia' : 'subido (ingesta ' + r.id + ')'}`);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

main().catch((e) => { log('ERROR', e.message); process.exit(1); });
