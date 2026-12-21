// Robot de Dunasoft (solo lectura) · salones de Canarias (Nuevo Look, Llongueras, JLD Las Rotondas).
// Lee la intranet «Style Franquicias Master» de Dunasoft, junta en un JSON las ventas del mes en curso por salón,
// por estilista y familia, tickets (salón, estilista, mujer/hombre) y ocupación, las salidas de producto de ayer (ventas, consumo, cubo, robos…) y el stock de hoy,
// y lo sube a Synqalia («ingesta», tipo dunasoft_dia). Synqalia lo carga con dunasoft_cargar_servicio().
//
// No usa navegador: la intranet tiene una API JSON (/rs/<informe>/init y /rs/<informe>/list).
// Solo lectura: el robot solo llama al inicio de sesión, a «init» (GET) y a «list» (POST de consulta); cualquier
// otra dirección se rechaza en el propio código (ver PERMITIDAS).
//
// Variables de entorno (nunca en el código): DUNASOFT_URL, DUNASOFT_USUARIO, DUNASOFT_CLAVE,
//   SYNQALIA_INGESTA_URL, DUNASOFT_ROBOT_TOKEN (token del robot con origen «dunasoft»). Opcionales: FECHA (AAAA-MM-DD, día que se cierra; por defecto ayer
//   en Canarias), MES (AAAA-MM: recarga un mes entero), DATOS (carpeta de trabajo, por defecto /datos).
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { subirArchivo } from './synqalia.js';

const req = (n) => { const v = process.env[n]; if (!v) throw new Error(`Falta la variable ${n}`); return v; };
const log = (...a) => console.log(new Date().toISOString(), ...a);
const DATOS = process.env.DATOS || '/datos';
// Cada robot tiene su propio token de Synqalia (origen «dunasoft»).
if (process.env.DUNASOFT_ROBOT_TOKEN) process.env.SYNQALIA_ROBOT_TOKEN = process.env.DUNASOFT_ROBOT_TOKEN;
const PERMITIDAS = [/^\/rs\/login\//, /^\/rs\/logout/, /^\/rs\/home/, /^\/rs\/[A-Za-z]+\/init/, /^\/rs\/[A-Za-z]+\/list/];

// ---------- cliente mínimo con cookie de sesión ----------
let base, cookie = '';
async function llamar(ruta, cuerpo) {
  if (!PERMITIDAS.some((p) => p.test(ruta))) throw new Error(`[solo lectura] dirección no permitida: ${ruta}`);
  const r = await fetch(new URL(ruta, base), {
    method: cuerpo ? 'POST' : 'GET',
    headers: { ...(cookie ? { cookie } : {}), ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    signal: AbortSignal.timeout(15 * 60_000),
  });
  const sc = r.headers.get('set-cookie');
  if (sc) { const m = sc.match(/PHPSESSID=[^;]+/); if (m) cookie = m[0]; }
  const t = await r.text();
  try { return JSON.parse(t); } catch { throw new Error(`${ruta}: respuesta no válida (${r.status})`); }
}

async function entrar() {
  await llamar('/rs/home?charset=utf8');
  // Dunasoft pide usuario y clave en la propia dirección. Por eso el usuario del robot debe ser solo de consulta
  // y la intranet debería ir por https (pedido a Dunasoft).
  const u = encodeURIComponent(req('DUNASOFT_USUARIO')), c = encodeURIComponent(req('DUNASOFT_CLAVE'));
  const d = await llamar(`/rs/login/${u}/${c}?charset=utf8`);
  if (!d.ok) throw new Error('No se ha podido entrar en Dunasoft (¿usuario o contraseña?)');
  log('Sesión iniciada en Dunasoft');
}

const FORM = { index: 0, nav: '', centros: ['Todos'], empleados: ['Todos'], familias: ['Todas'], seriesFacturacion: ['Todas'],
  seriesFacturacionTodas: ['Todas'], tipoarticulo: '', mostrarSerieBonosListado: '', desdearticulo: '', hastaarticulo: '',
  motivoSalida: '', tipoMovimiento: '', window: 1000000 };
async function informe(nombre, extra) {
  const d = await llamar(`/rs/${nombre}/list?charset=utf8`, { ...FORM, ...extra });
  if (!d.ok) throw new Error(`${nombre}: ${d.error || 'error'}`);
  const r = d.resultado || {};
  return { filas: (r.resultValues || []).map((x) => x.values.map((v) => String(v.valor ?? ''))), pie: (r.footers || []).map((f) => f.titulo) };
}

// ---------- utilidades ----------
const eur = (s) => { const v = Number(String(s || '').replace(/[€\s]/g, '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(v) ? v : 0; };
const num = (s) => { const v = Number(String(s || '').replace(/[€\s]/g, '')); return Number.isFinite(v) ? v : 0; };
const partir = (s) => { const i = String(s).indexOf(' - '); return i < 0 ? [String(s).trim(), ''] : [s.slice(0, i).trim(), s.slice(i + 3).trim()]; };
const iso = (d) => d.toISOString().slice(0, 10);
// Dunasoft escribe la hora como «14:30» o «14.30».
const hora = (h) => { const m = String(h || '').match(/(\d{1,2})\D(\d{2})/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '00:00'; };
function ayerCanarias() {
  const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'Atlantic/Canary' }));
  return new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1));
}
const finDeMes = (y, m) => new Date(Date.UTC(y, m, 0));

// Meses a leer: el del día cerrado y, los 3 primeros días, también el anterior (cierres y correcciones).
function rangos(fecha) {
  if (process.env.MES) { const [y, m] = process.env.MES.split('-').map(Number); return [{ mes: `${process.env.MES}-01`, desde: `${process.env.MES}-01`, hasta: iso(finDeMes(y, m)) }]; }
  const y = fecha.getUTCFullYear(), m = fecha.getUTCMonth() + 1;
  const out = [{ mes: `${y}-${String(m).padStart(2, '0')}-01`, desde: `${y}-${String(m).padStart(2, '0')}-01`, hasta: iso(fecha) }];
  if (fecha.getUTCDate() <= 3) { const p = new Date(Date.UTC(y, m - 2, 1)); out.push({ mes: iso(p), desde: iso(p), hasta: iso(finDeMes(p.getUTCFullYear(), p.getUTCMonth() + 1)) }); }
  return out;
}

// ---------- tickets, sexo del cliente y ocupación ----------
// Facturas detalladas: una factura = un ticket del salón. El sexo sale de la ficha del cliente (clientesHabituales: M mujer, H hombre).
// Por estilista no hay nº de factura: un ticket = cliente distinto atendido ese día (comisionDetalladaPorEmpleado).
// Ocupación: horas de jornada y ocupadas por estilista y día, sacadas de la agenda (ocupacionPorCentro).
const sexoDe = (mapa, cliente) => mapa.get(partir(cliente || '')[0]) || '?';
async function mapaSexo(centro, hasta) {
  const { filas } = await informe('clientesHabituales', { finicio: '2025-01-01', ffin: hasta, finiciohoy: '2025-01-01', ffinhoy: hasta, centros: [centro], seriesVentas: ['Todas'] });
  return new Map(filas.map((f) => [partir(f[0])[0], f[1]]));
}
async function ticketsSalon(centro, desde, hasta, sx) {
  const { filas } = await informe('facturasDetalladas', { finicio: desde, ffin: hasta, centros: [centro] });
  const a = { tickets: 0, base: 0, tickets_mujer: 0, base_mujer: 0, tickets_hombre: 0, base_hombre: 0 };
  for (let i = 0; i < filas.length; i++) {
    if (filas[i][0] !== 'FACTURA' || !filas[i + 1]) continue;
    const b = eur(filas[i + 1][8]), s = sexoDe(sx, (filas[i + 3] || [])[1]);
    a.tickets++; a.base += b;
    if (s === 'M') { a.tickets_mujer++; a.base_mujer += b; } else if (s === 'H') { a.tickets_hombre++; a.base_hombre += b; }
  }
  return a.tickets ? a : null;
}
async function ticketsEstilistas(centro, desde, hasta, sx) {
  const { filas } = await informe('comisionDetalladaPorEmpleado', { finicio: desde, ffin: hasta, centros: [centro], seriesVentas: ['Todas'] });
  const per = new Map(); let cod = '';
  for (const f of filas) {
    if (/^total/i.test(f[0])) continue;
    if (f[1]) cod = partir(f[1])[0];
    if (!f[3] || !cod) continue;
    const k = `${f[7]}|${f[3]}`, s = sexoDe(sx, f[7]);
    const p = per.get(cod) || { codigo: cod, t: new Set(), ts: new Set(), tp: new Set(), tm: new Set(), th: new Set(), sin: 0, sm: 0, sh: 0 };
    p.t.add(k); p.sin += eur(f[10]); (f[2] === 'Serv' ? p.ts : p.tp).add(k);
    if (s === 'M') { p.tm.add(k); p.sm += eur(f[10]); } else if (s === 'H') { p.th.add(k); p.sh += eur(f[10]); }
    per.set(cod, p);
  }
  return new Map([...per].map(([c, p]) => [c, { tickets: p.t.size, tickets_servicio: p.ts.size, tickets_producto: p.tp.size,
    tickets_mujer: p.tm.size, tickets_hombre: p.th.size, sin_igic: Math.round(p.sin * 100) / 100,
    // Ticket medio mujer / hombre de cada estilista (sin IGIC); el dashboard lo reparte con el ticket medio del salón.
    tm_m: p.tm.size ? Math.round(p.sm / p.tm.size * 100) / 100 : null, tm_h: p.th.size ? Math.round(p.sh / p.th.size * 100) / 100 : null }]));
}
async function ocupacion(centro, desde, hasta) {
  const { filas } = await informe('ocupacionPorCentro', { finiciohoy: desde, ffinhoy: hasta, centros: [centro], tipoFiltroDiasNaturales: false, diasnaturales: 0 });
  const per = new Map();
  for (const f of filas) {
    const cod = partir(f[2] || '')[0], j = num(f[3]), o = num(f[4]);
    if (!cod || !(j > 0)) continue;
    const p = per.get(cod) || { dias: 0, horas: 0, horas_ocupadas: 0 };
    p.dias++; p.horas += j; p.horas_ocupadas += o; per.set(cod, p);
  }
  return per;
}

const menosUnAno = (s) => `${Number(s.slice(0, 4)) - 1}${s.slice(4)}`.replace(/-02-29$/, '-02-28');

async function main() {
  base = req('DUNASOFT_URL');
  const fecha = process.env.FECHA ? new Date(process.env.FECHA + 'T00:00:00Z') : ayerCanarias();
  await entrar();
  const ini = await llamar('/rs/facturacionPorEmpleadoYFamilia/init?charset=utf8');
  // Solo guardamos código, nombre y última actualización (Dunasoft devuelve más datos que no necesitamos).
  const centros = (ini.parametros?.listCentros || []).map((c) => ({ id: c.id, nombre: c.nomcen, ult: c.fecultact }))
    .filter((c) => c.id !== '0000' && !/\(BAJA/i.test(c.nombre));
  const out = { origen: 'dunasoft', fecha: iso(fecha), leido: new Date().toISOString(), centros, meses: [], stock: [], salidas: [] };

  // Stock de hoy por salón (las familias de producto salen de aquí).
  const familiasProducto = new Set(), porNombre = new Map();
  for (const c of centros) {
    const { filas } = await informe('stockArticulos', { centros: [c.id] });
    let fam = '';
    for (const f of filas) {
      if (f[0]) fam = f[0];
      const [cod, nombre] = partir(f[1] || '');
      if (!cod) continue;
      if (fam) familiasProducto.add(`${c.id}|${partir(fam)[0]}`);
      const cantidad = num(f[2]), valor = num(f[3]);
      if (cantidad === 0 && valor === 0) continue;
      // Un mismo nombre puede tener varios códigos en Dunasoft: en Synqalia se suma por nombre (como en Maxneo).
      const k = `${c.id}|${nombre || cod}`, prev = porNombre.get(k);
      if (prev) { prev.cantidad += cantidad; prev.valor += valor; }
      else porNombre.set(k, { centro: c.id, familia: partir(fam)[1] || fam, codigo: cod, producto: nombre || cod, cantidad, valor });
    }
  }
  out.stock = [...porNombre.values()];
  // Salidas de producto del día (venta, consumo, cubo, robo, caducado, ajustes…).
  {
    const { filas } = await informe('salidasProductos', { finicio: out.fecha, ffin: out.fecha });
    let centro = null; const vistos = new Map();
    for (const f of filas) {
      if (f.length === 2 && f[0] === 'CENTRO') { centro = partir(f[1])[0]; continue; }
      if (f.length < 15 || f[0] === 'Familia' || !centro) continue;
      const [fc, fn] = partir(f[0]); familiasProducto.add(`${centro}|${fc}`);
      const [cod, nombre] = partir(f[1]);
      const clave = [centro, f[10], f[11], f[14], cod, f[12], f[13], f[4]].join('|');
      const n = (vistos.get(clave) || 0) + 1; vistos.set(clave, n);
      out.salidas.push({ id: `dn-${clave}|${n}`, centro, familia: fn || fc, codigo: cod, producto: nombre || cod, ean: f[2] || null,
        tipo_producto: f[3], cantidad: num(f[4]), pvp: eur(f[5]), subtotal: eur(f[7]), coste_total: eur(f[9]),
        fecha: f[10], hora: hora(f[11]), motivo: f[12], tipo_salida: f[13].trim(), documento: f[14] || null });
    }
  }
  // Ventas del mes por salón, estilista y familia (+ mismo periodo del año anterior).
  for (const r of rangos(fecha)) {
    const mes = { ...r, salones: [], profesionales: [], desgloses: [], tickets: [], prof_tickets: [] };
    const dia = await informe('facturacionPorCentroYFamiliaDiario', { finicio: r.desde, ffin: r.hasta });
    const servicios = {};
    for (const f of dia.filas) { const c = partir(f[1])[0]; servicios[c] = (servicios[c] || 0) + num(f[3]); }
    for (const c of centros) {
      const e = await informe('facturacionPorEmpleadoYFamilia', { finicio: r.desde, ffin: r.hasta, centros: [c.id] });
      const py = await informe('facturacionPorEmpleadoYFamilia', { finicio: menosUnAno(r.desde), ffin: menosUnAno(r.hasta), centros: [c.id] });
      if (!e.filas.length && !py.filas.length) continue;
      mes.salones.push({ centro: c.id, nombre: c.nombre, facturacion: eur(e.pie[4]), neta: eur(e.pie[3]),
        facturacion_py: py.filas.length ? eur(py.pie[4]) : null, neta_py: py.filas.length ? eur(py.pie[3]) : null, servicios: servicios[c.id] || 0 });
      const per = new Map();
      for (const f of e.filas) {
        if (!f[0] || /^total/i.test(f[0])) continue;
        const [cod, nom] = partir(f[0]); const [fc, fn] = partir(f[1]);
        const esProd = familiasProducto.has(`${c.id}|${fc}`), neto = eur(f[3]), n = num(f[2]);
        const p = per.get(cod) || { centro: c.id, codigo: cod, nombre: nom, servicios: 0, productos: 0, n: 0 };
        p[esProd ? 'productos' : 'servicios'] += neto; p.n += n; per.set(cod, p);
        mes.desgloses.push({ centro: c.id, codigo: cod, tipo: esProd ? 'marca_producto' : 'familia_servicio', etiqueta: fn || fc, importe: neto, unidades: n });
      }
      mes.profesionales.push(...per.values());

      // Tickets del salón y por estilista (con sexo del cliente) y ocupación, este año y el anterior.
      const sx = await mapaSexo(c.id, r.hasta);
      const ts = await ticketsSalon(c.id, r.desde, r.hasta, sx), tsPy = await ticketsSalon(c.id, menosUnAno(r.desde), menosUnAno(r.hasta), sx);
      if (ts || tsPy) mes.tickets.push({ centro: c.id, ...(ts || {}), py: tsPy });
      const te = await ticketsEstilistas(c.id, r.desde, r.hasta, sx), tePy = await ticketsEstilistas(c.id, menosUnAno(r.desde), menosUnAno(r.hasta), sx);
      const oc = await ocupacion(c.id, r.desde, r.hasta), ocPy = await ocupacion(c.id, menosUnAno(r.desde), menosUnAno(r.hasta));
      for (const cod of new Set([...te.keys(), ...oc.keys()])) {
        mes.prof_tickets.push({ centro: c.id, codigo: cod, ...(te.get(cod) || {}), ...(oc.get(cod) || {}),
          py: { ...(tePy.get(cod) || {}), ...(ocPy.get(cod) || {}) } });
      }
    }
    out.meses.push(mes);
    log(`Mes ${r.mes}: ${mes.salones.length} salones, ${mes.profesionales.length} estilistas, ${mes.tickets.length} salones con tickets`);
  }
  await llamar('/rs/logout?charset=utf8').catch(() => {});

  const dir = join(DATOS, 'descargas'); await mkdir(dir, { recursive: true });
  const archivo = join(dir, `dunasoft_dia_${out.fecha}.json`);
  await writeFile(archivo, JSON.stringify(out));
  try {
    const r = await subirArchivo(archivo, { tipo: 'dunasoft_dia', periodo: out.fecha });
    log(`Dunasoft ${out.fecha}: ${r.duplicada ? 'ya estaba en Synqalia' : 'subido (ingesta ' + r.id + ')'} · stock ${out.stock.length} · salidas ${out.salidas.length}`);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

main().catch((e) => { log('ERROR', e.message); process.exit(1); });
