/* Synqalia · Dashboard de salones (facturación por profesional desde Maxneo)
   - Árbol: área manager › marca › salón › profesional (su ficha mes a mes), o directo al salón.
   - Datos: equipo_salon_mes, equipo_prof_mes, equipo_desglose_mes (RLS: admin todo; cada área manager solo los locales que lleva hoy).
   - Carga (solo admin, Red › Carga de Maxneo): el JSON que se saca de Maxneo › Estadísticas › Análisis de salones.
     Se lee en el navegador y se guarda en trozos con equipo_cargar(). Más adelante: el Excel diario de Maxneo y su API. */

import * as RK from './equipo-ranking.js?v=20261222esp';
import * as DIA from './equipo-dia.js?v=20261222esp';
import * as RS from './equipo-resumen.js?v=20261222t';
import * as CP from './equipo-comparativo.js?v=20261222t';
import { calcularSistema } from './comisiones.js?v=6';
import { prevision, cobraServicios, hastaDeCarga } from './comisiones-mes.js?v=3';

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
// Siempre con punto de miles, también con 4 cifras (8.745 €): es-ES por defecto no agrupa 4 cifras.
const nf = (n, d = 0) => { if (n == null || !isFinite(n)) return '—'; const [e, f] = Math.abs(Number(n)).toFixed(d).split('.'); return (n < 0 && Number(Math.abs(n).toFixed(d)) ? '−' : '') + e.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (f ? ',' + f : ''); };
const eur = (n) => (n == null || !isFinite(n) ? '—' : nf(n) + ' €');
const vs = (a, b) => (!b ? (a ? 'nuevo' : '—') : (a >= b ? '↑ ' : '↓ ') + nf(Math.abs(a / b - 1) * 100, 1) + ' %');
const cls = (a, b) => (!b ? '' : a >= b ? 'eq-ok' : 'eq-bad');

function css() {
  if (document.getElementById('eq-css')) return;
  const s = document.createElement('style'); s.id = 'eq-css';
  s.textContent = `
  .eq-bar { display:flex; gap:8px; flex-wrap:wrap; align-items:flex-end; margin-bottom:8px; }
  .eq-bar label { display:grid; gap:3px; font-size:11px; color:var(--muted); font-weight:700; text-transform:uppercase; }
  .eq-salon { display:inline-block; align-self:flex-end; padding:3px 12px; border-radius:8px; background:var(--soft, #f1f5f9); font-size:18px; font-weight:700; line-height:1.3; } .eq-salon[hidden] { display:none; }
  .eq-crumbs { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:6px; font-size:14px; }
  .eq-crumbs button { border:0; background:none; color:var(--accent, #0f766e); cursor:pointer; font:inherit; padding:2px 0; text-decoration:underline; }
  .eq-agenda { align-self:center; text-decoration:none; white-space:nowrap; } .eq-agenda[hidden] { display:none; }
  .eq-plh { margin:2px 0 6px; font-size:14px; } .eq-plh .sub { font-weight:400; }
  .eq-k { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px; } .eq-k > div { flex:1 1 118px; }
  .eq-k > div { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:7px 9px; min-width:0; }
  .eq-k .t { font-size:10.5px; letter-spacing:.03em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; text-transform:uppercase; color:var(--muted); font-weight:700; }
  .eq-k .v { font-size:18px; font-weight:800; margin-top:1px; line-height:1.2; white-space:nowrap; }
  .eq-k .s { font-size:11.5px; color:var(--muted); margin-top:2px; line-height:1.35; }
  .eq-k .s .eq-ok, .eq-k .s .eq-bad { font-size:13.5px; font-weight:800; }
  .eq-k .s b { color:var(--ink); font-size:12.5px; }
  .eq-ok { color:#15803d !important; } .eq-bad { color:#b91c1c !important; }
  .eq-wrap { overflow-x:auto; background:var(--panel); border:1px solid var(--line); border-radius:10px; margin-bottom:10px; }
  table.eq-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.eq-t th { text-align:right; font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; padding:6px 7px; border-bottom:1px solid var(--line); white-space:nowrap; }
  table.eq-t td { text-align:right; padding:4px 7px; border-bottom:1px solid var(--line); white-space:nowrap; }
  table.eq-t th.l, table.eq-t td.l { text-align:left; }
  table.eq-t tr[data-i] { cursor:pointer; } table.eq-t tr[data-i]:hover td { background:var(--soft); }
  table.eq-t .c { display:block; color:var(--muted); font-size:11px; } table.eq-t td.l .c { display:inline; margin-left:6px; }
  .eq-b { display:flex; align-items:center; gap:8px; margin-top:3px; min-width:180px; cursor:default; }
  .eq-b .tr { flex:1; height:8px; background:var(--soft); border-radius:999px; overflow:hidden; } .eq-b .tr span { display:flex; gap:2px; height:8px; }
  .eq-b .tr span i { border-radius:999px; } .eq-b em { font-style:normal; font-size:11px; font-weight:700; white-space:nowrap; font-variant-numeric:tabular-nums; }
  .eq-b em .s { color:#0f766e; } .eq-b em .p { color:#2563eb; margin-left:6px; }
  .eq-tip { position:fixed; z-index:9999; pointer-events:none; background:#0f172a; color:#fff; border-radius:10px; padding:8px 11px; font-size:12px; line-height:1.5; box-shadow:0 8px 24px rgba(15,23,42,.25); display:none; white-space:nowrap; }
  .eq-tip b { font-weight:700; } .eq-tip i { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px; }
  .eq-b i, .eq-dd i, .eq-ley i { display:block; } .sv { background:#0f766e; } .pr { background:#2563eb; }
  .eq-ley { display:flex; gap:6px; align-items:center; font-size:12px; color:var(--muted); padding-bottom:8px; } .eq-ley i { width:12px; height:8px; border-radius:2px; }
  .eq-dd { display:flex; gap:2px; align-items:end; height:130px; border-bottom:1px solid var(--line); } .eq-dd > div { flex:1; position:relative; height:100%; display:flex; align-items:end; }
  .eq-dd > div > i { position:absolute; left:0; right:0; bottom:0; opacity:.7; } .eq-dd b { position:relative; width:100%; display:flex; flex-direction:column-reverse; height:100%; justify-content:flex-start; } .eq-dd b i { width:100%; }
  .eq-ddl { display:flex; justify-content:space-between; font-size:11px; color:var(--muted); }
  .hh { display:grid; grid-template-columns:34px minmax(0,1fr); gap:6px; margin-top:6px; } .hh-y { position:relative; height:120px; } .hh-y span { position:absolute; right:0; transform:translateY(50%); font-size:10px; color:var(--muted); font-variant-numeric:tabular-nums; }
  .hh-p { position:relative; } .hh-g { position:absolute; left:0; right:0; top:0; height:120px; pointer-events:none; } .hh-g i { position:absolute; left:0; right:0; border-top:1px dashed #e5e7eb; } .hh-g i:first-child { border-top:1px solid #d1d5db; border-top-style:solid; }
  .hh-cols { position:relative; display:grid; gap:4px; height:120px; align-items:end; } .hh-c { height:100%; display:flex; align-items:flex-end; justify-content:center; border-radius:6px; cursor:default; } .hh-c.fin { background:#f8fafc; } .hh-c:hover { background:#f1f5f9; }
  .hh-t { width:min(14px,70%); background:#e3f1ee; border-radius:7px; display:flex; align-items:flex-end; overflow:hidden; box-shadow:inset 0 0 0 1px #cfe5e0; } .hh-b { width:100%; background:linear-gradient(#14917f,#0f766e); border-radius:7px; }
  .hh-off { width:5px; height:5px; border-radius:50%; background:#d1d5db; margin-bottom:2px; }
  .hh-x { display:grid; gap:4px; margin-top:4px; text-align:center; font-size:10px; color:var(--muted); line-height:1.15; } .hh-x b { display:block; font-weight:600; color:#374151; } .hh-x .fin b, .hh-x .fin span { color:#9ca3af; }
  .hh-ley { display:flex; gap:12px; font-size:12px; color:var(--muted); margin-top:8px; } .hh-ley i { display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:5px; vertical-align:-1px; } .hh-ley .b { background:#0f766e; } .hh-ley .t { background:#e3f1ee; box-shadow:inset 0 0 0 1px #cfe5e0; } .hh-ley .o { width:6px; height:6px; border-radius:50%; background:#d1d5db; vertical-align:1px; }
  .eq-ch { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:10px; margin-bottom:10px; }
  .eq-row { display:grid; grid-template-columns:10em minmax(0,1fr) 6.5em; gap:8px; align-items:center; font-size:13px; padding:3px 0; }
  .eq-ct { display:flex; justify-content:space-between; align-items:center; gap:8px; } .eq-ct select { width:auto; font-size:12px; padding:4px 8px; }
  .eq-row4 { display:grid; grid-template-columns:10em minmax(0,1fr) 7em 9em; gap:8px; align-items:center; font-size:13px; padding:3px 0; } .eq-row4 .r { height:12px; background:#0f766e; border-radius:999px; } .eq-row4 .v { text-align:right; font-variant-numeric:tabular-nums; } .eq-row4 .p { color:var(--muted); font-size:12px; } .eq-hd { font-size:11px; color:var(--muted); text-transform:uppercase; letter-spacing:.04em; }
  .eq-row5 { display:grid; grid-template-columns:10em minmax(0,1fr) 7.5em 10em; gap:8px; align-items:center; font-size:12.5px; line-height:1.25; padding:1px 0; }
  .eq-row5 .bt { display:grid; gap:2px; } .eq-row5 .r, .eq-row5 .md { display:block; padding:0; border:0; cursor:inherit; } .eq-row5 .r { height:4px; background:#0f766e; border-radius:999px; } .eq-row5 .md { height:4px; background:#f2b84b; border-radius:999px; }
  .eq-row5 .v { text-align:right; font-variant-numeric:tabular-nums; } .eq-row5 .p { font-size:12px; } .eq-row5 em { font-style:normal; font-size:11px; } .mk-l { display:inline-block; width:14px; height:4px; background:#f2b84b; border-radius:999px; vertical-align:middle; margin-right:5px; }
  .eq-row .r { height:12px; background:#0f766e; border-radius:3px; } .eq-row .v { text-align:right; }
  .eq-ev { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:4px; align-items:end; height:80px; border-bottom:1px solid var(--line); }
  .eq-ev div { display:flex; gap:3px; align-items:end; justify-content:center; height:100%; } .eq-ev i { flex:0 0 6px; border-radius:3px 3px 0 0; }
  .eq-evl { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:4px; font-size:12px; color:var(--ink,#334155); text-align:center; padding-top:4px; }
  .eq-tabs { display:flex; gap:4px; border-bottom:2px solid var(--line); margin:2px 0 8px; flex-wrap:wrap; }
  .eq-tabs button { border:0; background:none; font:inherit; font-weight:700; font-size:15px; padding:8px 14px; cursor:pointer; color:var(--muted); border-bottom:3px solid transparent; margin-bottom:-2px; min-height:40px; }
  .eq-tabs button[aria-selected=true] { color:inherit; border-bottom-color:#0f766e; }
  .eq-rango { display:flex; flex-wrap:wrap; gap:4px 10px; align-items:baseline; background:#ecfdf5; border:1px solid #a7f3d0; border-radius:10px; padding:6px 12px; font-size:13px; margin-bottom:8px; }
  .eq-aviso { background:#fff7ed; border:1px solid #fdba74; color:#9a3412; border-radius:10px; padding:8px 12px; font-size:14px; margin-bottom:8px; }
  .eq-dash h3 { margin:10px 0 6px; font-size:15px; } .eq-dash .card { padding:10px 12px; margin-bottom:10px; }
  .eq-drop { border:2px dashed var(--line); border-radius:12px; padding:22px; text-align:center; background:var(--panel); cursor:pointer; display:block; }
  `;
  document.head.appendChild(s);
}

// Páginas de 1.000 filas; si hay más de una, de 3 en 3 a la vez (antes de una en una: el Dashboard tardaba ~11 s; Jaime, 21/12).
async function todo(q) {
  const out = [];
  const { data, error } = await q().range(0, 999); if (error) throw error;
  out.push(...(data || [])); if (out.length < 1000) return out; // casi siempre cabe en la primera página
  for (let f = 1000; ; f += 3000) {
    const rs = await Promise.all([0, 1, 2].map((i) => q().range(f + i * 1000, f + i * 1000 + 999)));
    for (const r of rs) { if (r.error) throw r.error; out.push(...(r.data || [])); }
    if (rs.some((r) => !r.data || r.data.length < 1000)) return out;
  }
}

let DCACHE = { k: '', t: 0, D: null };
// Copia de los datos del año en el navegador (IndexedDB, por persona y «Ver como»): al abrir Salones propios se pinta
// al momento con la última copia y se refresca por detrás (Jaime, 21/12: «tiene que ser instantáneo»).
const IDB = {
  db: null,
  abrir() { if (this.db) return this.db; this.db = new Promise((ok, ko) => { const r = indexedDB.open('sq-equipo', 1); r.onupgradeneeded = () => r.result.createObjectStore('d'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); }).catch(() => null); return this.db; },
  async get(k) { const db = await this.abrir(); if (!db) return null; return new Promise((ok) => { const q = db.transaction('d').objectStore('d').get(k); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); },
  async put(k, v) { const db = await this.abrir(); if (!db) return; try { db.transaction('d', 'readwrite').objectStore('d').put(v, k); } catch { /* copia opcional */ } },
};
const claveD = (anio) => [EMPRESA(), C.S.me?.email || '', JSON.stringify(C.S.verComo || null), C.S.me?.role || '', anio].join('|');
let PRE = null; // carga en curso (precarga o refresco), para no pedir dos veces lo mismo
function leerFresco(anio) {
  const k = claveD(anio);
  if (PRE && PRE.k === k) return PRE.p;
  const p = cargarDatos(anio).then((D) => { DCACHE = { k, t: Date.now(), D }; IDB.put(k, { t: Date.now(), D }); return D; }).finally(() => { if (PRE && PRE.p === p) PRE = null; });
  PRE = { k, p }; return p;
}
// index.html lo llama al arrancar Synqalia y cada 4 minutos: el Dashboard abre siempre con datos ya leídos.
export function precargar(ctx, maxEdad = 300000) {
  C = ctx || C; if (!C?.S?.me) return;
  const anio = C.S.eqF?.anio || new Date().getFullYear(); const k = claveD(anio);
  if ((DCACHE.k === k && Date.now() - DCACHE.t < maxEdad) || (PRE && PRE.k === k)) return;
  leerFresco(anio).catch(() => {});
}
/* ---------- datos ---------- */
// Estilistas y desgloses del año en una sola consulta (función equipo_anio): por páginas, cada una releía el año entero
// y saturaba la base de datos. Las filas llegan como listas, en este orden.
const COLS = {
  prof: 'mx_shop,local_id,mes,prof_id,nombre,categoria,servicios,productos,total_py,servicios_py,productos_py,ocupacion,ocupacion_py,horas,horas_ocupadas,horas_py,tickets,tickets_py,tickets_producto,tickets_producto_py,unidades_producto,tickets_mujer,tickets_hombre,horas_ocupadas_py,tmm,tmh,tkx'.split(','),
  desglose: 'mx_shop,mes,tipo,etiqueta,importe,importe_py,unidades,ex_tickets,ex_eje'.split(','),
};
async function filasAnio(anio, que) {
  const pide = () => C.sb.rpc('equipo_anio', { p_anio: anio, p_que: que });
  let { data, error } = await pide();
  if (error?.code === '57014') { await new Promise((ok) => setTimeout(ok, 2000)); ({ data, error } = await pide()); } // cortada por tiempo: otra vez
  if (error) throw error;
  return (data || []).map((f) => { const o = {}; COLS[que].forEach((c, i) => { o[c] = f[i]; }); return o; });
}
async function cargarDatos(anio) {
  const co = EMPRESA(); const d0 = `${anio}-01-01`, d1 = `${anio}-12-31`;
  let [sal, prof, des, locs, cg, fr, pyg] = await Promise.all([
    todo(() => C.sb.from('equipo_salon_mes').select('mx_shop,local_id,salon,marca,cluster,mes,facturacion,facturacion_py,facturacion_neta,tickets,tickets_py,carga_id,extra').eq('company_id', co).gte('mes', d0).lte('mes', d1).order('id')),
    filasAnio(anio, 'prof'),
    filasAnio(anio, 'desglose'),
    todo(() => C.sb.from('locales').select('id,nombre,marca,ciudad,responsable,responsable_email,propio,estado').eq('company_id', co).order('id')),
    C.sb.from('equipo_cargas').select('*').eq('company_id', co).order('created_at', { ascending: false }).limit(5),
    C.sb.from('equipo_cargas').select('id').eq('company_id', co).eq('fuente', 'maxneo_franquicias'),
    // Budget y perímetro (LFL / apertura / cierre) del P&L de salones: ventas sin IVA en €, por local y mes.
    todo(() => C.sb.from('local_pyg_mes').select('local_id,mes,escenario,ventas,servicios,estetica,lfl,fte,personal,personal_ic,alquiler').eq('company_id', co).gte('mes', `${anio - 1}-01-01`).lte('mes', d1).not('local_id', 'is', null).order('id')).catch(() => []),
  ]);
  const L = new Map(locs.map((l) => [l.id, l]));
  // Este cuadro es de salones propios: fuera las franquicias (ficha no propia o carga de franquicias).
  const cFr = new Set((fr.data || []).map((x) => x.id));
  sal = sal.filter((r) => (r.local_id ? L.get(r.local_id)?.propio !== false : !cFr.has(r.carga_id)));
  // Tienda dentro de otra (TBC Los Alisios, Fresha, dentro de Nuevo Look Alisios): Jaime, 21/12: no es otro salón, su
  // venta se suma al salón del mismo local. Se pasa su código al del anfitrión en salón, estilistas y desgloses.
  const host = new Map(); for (const r of sal) if (r.local_id && !/^fr-/.test(r.mx_shop) && !host.has(r.local_id)) host.set(r.local_id, r.mx_shop);
  const alias = new Map(); for (const r of sal) if (/^fr-/.test(r.mx_shop) && host.has(r.local_id)) alias.set(r.mx_shop, host.get(r.local_id));
  const sumaA = (m, r) => { m.t += +r.facturacion || 0; m.py += +r.facturacion_py || 0; m.tn += +r.facturacion_neta || 0; m.tk += r.tickets || 0; m.tkpy += r.tickets_py || 0; };
  if (alias.size) { for (const r of prof) if (alias.has(r.mx_shop)) r.mx_shop = alias.get(r.mx_shop); for (const r of des) if (alias.has(r.mx_shop)) r.mx_shop = alias.get(r.mx_shop); }
  const shops = new Map();
  for (const r of sal.filter((r2) => !alias.has(r2.mx_shop))) {
    const l = L.get(r.local_id) || {};
    if (!shops.has(r.mx_shop)) shops.set(r.mx_shop, { id: r.mx_shop, local_id: r.local_id, n: l.nombre || r.salon, marca: l.marca || r.marca || 'Sin marca', city: l.ciudad || '', am: l.responsable || 'Sin área manager', am_email: (l.responsable_email || '').toLowerCase(), cluster: r.cluster || '', m: {} });
    shops.get(r.mx_shop).m[r.mes.slice(0, 7)] = { t: +r.facturacion || 0, py: +r.facturacion_py || 0, tn: +r.facturacion_neta || 0, bg: {}, tk: r.tickets || 0, tkpy: r.tickets_py || 0, ex: r.extra || null, st: [], fam: [], br: [] };
  }
  for (const r of sal) { if (!alias.has(r.mx_shop)) continue; const s = shops.get(alias.get(r.mx_shop)); if (!s) continue; const mk = r.mes.slice(0, 7);
    if (!s.m[mk]) s.m[mk] = { t: 0, py: 0, tn: 0, bg: {}, tk: 0, tkpy: 0, ex: null, st: [], fam: [], br: [] }; sumaA(s.m[mk], r); }
  for (const r of prof) { const s = shops.get(r.mx_shop); const m = s?.m[r.mes.slice(0, 7)]; if (m) { r.salon = s.n; m.st.push(r); } }
  for (const r of des) { const m = shops.get(r.mx_shop)?.m[r.mes.slice(0, 7)]; if (m) { if (r.tipo === 'familia_servicio') m.fam.push([r.etiqueta, +r.importe || 0, +r.importe_py || 0, r.ex_tickets ?? null, r.unidades ?? null, r.ex_eje || null]); else m.br.push([r.etiqueta, +r.importe || 0, +r.importe_py || 0, null, r.unidades ?? null]); } }
  // Budget del P&L (sin IVA) pasado a con IVA con la proporción de cada salón y mes en Maxneo (≈ 1,21), para compararlo con la facturación de aquí.
  const porLocal = new Map(); for (const s of shops.values()) if (s.local_id) { if (!porLocal.has(s.local_id)) porLocal.set(s.local_id, []); porLocal.get(s.local_id).push(s); }
  const escenarios = new Set(); const lflDe = new Map();
  for (const r of pyg || []) {
    const ss = porLocal.get(r.local_id); if (!ss) continue;
    if (r.escenario === 'real') { const v = lflDe.get(r.local_id); if (r.lfl && (!v || r.mes >= v.mes)) lflDe.set(r.local_id, { mes: r.mes, lfl: r.lfl }); }
    if (!r.mes.startsWith(String(anio))) continue;
    // Cuenta del salón (P&L, sin IVA): ventas, FTE contratados, masa salarial (−personal + personal_ic) y alquiler, real y por escenario.
    { const mk = r.mes.slice(0, 7); const pl = { v: (+r.ventas || 0) / ss.length, fte: (+r.fte || 0) / ss.length, masa: (-(+r.personal || 0) + (+r.personal_ic || 0)) / ss.length, alq: -(+r.alquiler || 0) / ss.length, ser: r.servicios == null ? null : +r.servicios / ss.length, est: r.estetica == null ? null : +r.estetica / ss.length };
      for (const s of ss) { (s.pl ||= {}); (s.pl[r.escenario] ||= {}); s.pl[r.escenario][mk] = pl; } }
    if (r.escenario === 'real') continue;
    escenarios.add(r.escenario); const mk = r.mes.slice(0, 7);
    for (const s of ss) { const m = s.m[mk]; const k = m && m.tn > 0 && m.t > 0 ? m.t / m.tn : 1.21; if (!m) s.m[mk] = { t: 0, py: 0, tn: 0, tk: 0, tkpy: 0, ex: null, st: [], fam: [], br: [], bg: {} }; s.m[mk].bg[r.escenario] = (s.m[mk].bg[r.escenario] || 0) + (+r.ventas || 0) * k / ss.length; }
  }
  // Perímetro: el del P&L (LFL, OP apertura, CL cierre); un local cerrado en su ficha cuenta como cierre.
  for (const s of shops.values()) { const l = L.get(s.local_id); s.lflPl = lflDe.get(s.local_id)?.lfl || ''; s.lfl = l?.estado === 'cerrado' ? 'CL' : s.lflPl; }
  const meses = [...new Set(sal.map((r) => r.mes.slice(0, 7)))].sort();
  return { shops: [...shops.values()], meses, cargas: cg.data || [], escenarios: [...escenarios] };
}

// Detalle de un profesional (familias, servicios y productos más vendidos), solo al abrir su ficha.
async function detalleProf(anio, id) {
  const co = EMPRESA(); const d0 = `${anio}-01-01`, d1 = `${anio}-12-31`;
  const [des, ex] = await Promise.all([
    todo(() => C.sb.from('equipo_desglose_mes').select('mx_shop,mes,tipo,etiqueta,importe,importe_py,unidades,extra').eq('company_id', co).eq('prof_id', id).gte('mes', d0).lte('mes', d1).order('id')),
    todo(() => C.sb.from('equipo_prof_mes').select('mx_shop,mes,extra').eq('company_id', co).eq('prof_id', id).gte('mes', d0).lte('mes', d1).order('id')),
  ]);
  return { des, ex };
}

function agg(st) {
  let s = 0, p = 0, py = 0, h = 0, t = 0, oh = 0, ow = 0, tp = 0, tpn = 0, hb = 0;
  let spy = 0, ppy = 0, hpy = 0, hbpy = 0, tkpy = 0, ohp = 0, owp = 0, tw = 0, tm = 0, tx = 0, iw = 0, iwn = 0, im = 0, imn = 0, up = 0, tppy = 0, tppyn = 0;
  for (const r of st) {
    s += +r.servicios || 0; p += +r.productos || 0; py += +r.total_py || 0; h += +r.horas || 0; t += r.tickets || 0;
    if (r.ocupacion != null) { oh += r.ocupacion * (+r.horas || 0); ow += +r.horas || 0; }
    if (r.tickets_producto != null) { tp += r.tickets_producto; tpn += r.tickets || 0; }
    if (r.tickets_producto_py != null && r.tickets_py) { tppy += r.tickets_producto_py; tppyn += r.tickets_py; }
    hb += +r.horas_ocupadas || 0; up += +r.unidades_producto || 0;
    spy += +r.servicios_py || 0; ppy += +r.productos_py || 0; hpy += +r.horas_py || 0; hbpy += +r.horas_ocupadas_py || 0; tkpy += r.tickets_py || 0;
    if (r.ocupacion_py != null) { ohp += r.ocupacion_py * (+r.horas_py || 0); owp += +r.horas_py || 0; }
    tw += r.tickets_mujer || 0; tm += r.tickets_hombre || 0; tx += +r.tkx || 0;
    if (r.tmm != null && r.tickets_mujer) { iw += +r.tmm * r.tickets_mujer; iwn += r.tickets_mujer; }
    if (r.tmh != null && r.tickets_hombre) { im += +r.tmh * r.tickets_hombre; imn += r.tickets_hombre; }
  }
  return { tot: s + p, s, p, py, h, hb, tk: t, eh: h ? (s + p) / h : null, tm: t ? (s + p) / t : null, occ: ow ? oh / ow : null, tpp: tpn ? tp / tpn * 100 : null, n: new Set(st.map((r) => r.prof_id)).size,
    spy, ppy, hpy, hbpy, tkpy, tp, up, occpy: owp ? ohp / owp : null, ehpy: hpy ? py / hpy : null, tmpy: tkpy ? py / tkpy : null, tph: h ? t / h : null, tphpy: hpy ? tkpy / hpy : null,
    tppy: tppyn ? tppy / tppyn * 100 : null, tw, tmn: tm, tx, tmw: iwn ? iw / iwn : null, tmh: imn ? im / imn : null };
}
// Con qué se compara la facturación: el año anterior (py) o un escenario del P&L (budget…), elegido en «Comparar con».
let REF = 'py';
const refDe = (m) => (!m ? 0 : REF === 'py' ? m.py || 0 : m.bg?.[REF] || 0);
// Suma del P&L de unos salones en unos meses (escenario «real» u otro). Si no hay ninguno de esos meses, el último cerrado anterior.
function plAgg(ss, MS, esc = 'real') {
  let ms = MS.filter((mk) => ss.some((s) => s.pl?.[esc]?.[mk]));
  let ult = '';
  if (!ms.length) { const todos = [...new Set(ss.flatMap((s) => Object.keys(s.pl?.[esc] || {})))].filter((mk) => mk <= MS[MS.length - 1]).sort(); ult = todos[todos.length - 1] || ''; ms = ult ? [ult] : []; }
  if (!ms.length) return null;
  const o = { v: 0, fteM: 0, masa: 0, alq: 0, n: ms.length, ult, ms };
  for (const s of ss) for (const mk of ms) { const x = s.pl?.[esc]?.[mk]; if (!x) continue; o.v += x.v; o.fteM += x.fte; o.masa += x.masa; o.alq += x.alq; }
  o.fte = o.fteM / ms.length; return o;
}
// Suma de salones en varios meses (mes suelto o acumulado del año).
function shopAgg(ss, MS) {
  const st = ss.flatMap((x) => MS.flatMap((mk) => x.m[mk]?.st || []));
  const a = agg(st);
  a.tot = 0; a.py = 0; let tk = 0;
  for (const x of ss) for (const mk of MS) { a.tot += x.m[mk]?.t || 0; a.py += x.m[mk]?.py || 0; tk += x.m[mk]?.tk || 0; }
  a.ref = 0; for (const x of ss) for (const mk of MS) a.ref += refDe(x.m[mk]);
  // Año anterior de servicios y producto: el de cada profesional solo cuenta a quien sigue este año (los que se fueron no salen),
  // así que se toma el crecimiento del salón por familias de servicio y marcas de producto (Maxneo) y se aplica a lo de este año.
  let fv = 0, fpy = 0, bv = 0, bpy = 0;
  for (const x of ss) for (const mk of MS) { const m = x.m[mk]; if (!m) continue; for (const f of m.fam) { fv += f[1]; fpy += f[2]; } for (const b of m.br) { bv += b[1]; bpy += b[2]; } }
  if (fv > 0 && fpy > 0) a.spy = a.s * fpy / fv;
  if (bv > 0 && bpy > 0) a.ppy = a.p * bpy / bv;
  let tkpy = 0; for (const x of ss) for (const mk of MS) tkpy += x.m[mk]?.tkpy || 0;
  // Facturación por FTE (Maxneo, con IVA, al mes) con los FTE del P&L; solo cuentan los salones que tienen P&L.
  const ssp = ss.filter((x) => x.pl?.real && Object.keys(x.pl.real).length); const pr = ssp.length ? plAgg(ssp, MS) : null;
  if (pr?.fte) { let t2 = 0; for (const x of ssp) for (const mk of MS) t2 += x.m[mk]?.t || 0; a.fte = pr.fte; a.vfte = t2 / MS.length / pr.fte; a.fteUlt = pr.ult; }
  a.tm = tk ? a.tot / tk : null; a.tk = tk; a.tkpy = tkpy;
  // Ticket medio mujer/hombre: Maxneo lo da por profesional (un ticket con dos profesionales cuenta dos veces), así que en salón,
  // área manager y red se reparte el ticket del salón manteniendo la proporción mujer/hombre de los profesionales.
  const tsx = (a.tw || 0) + (a.tmn || 0);
  if (a.tm && tsx && a.tmw != null && a.tmh != null) { const med = (a.tmw * a.tw + a.tmh * a.tmn) / tsx; if (med > 0) { const f = a.tm / med; a.tmw *= f; a.tmh *= f; } }
  if (tk && tsx) { const f = tk / (tsx + (a.tx || 0)); a.tw = Math.round(a.tw * f); a.tmn = Math.round(a.tmn * f); a.tx = Math.max(0, tk - a.tw - a.tmn); } a.tmpy = tkpy ? a.py / tkpy : null; a.ehpy = a.hpy ? a.py / a.hpy : null;
  return a;
}

/* ---------- pantalla ---------- */
// Burbuja propia (aparece al instante; la de «title» del navegador tarda y no se puede dar estilo)
function bindTips(root) {
  let tip = document.getElementById('eq-tip'); if (!tip) { tip = document.createElement('div'); tip.id = 'eq-tip'; tip.className = 'eq-tip'; document.body.appendChild(tip); }
  const showTip = (t, x, y) => { tip.innerHTML = t.dataset.tip; tip.style.display = 'block'; const w = tip.offsetWidth; tip.style.left = Math.max(8, Math.min(x + 14, innerWidth - w - 8)) + 'px'; tip.style.top = (y + 16) + 'px'; };
  root.querySelectorAll('[data-tip]').forEach((t) => {
    if (t.dataset.tb) return; t.dataset.tb = '1';
    t.addEventListener('mousemove', (e) => showTip(t, e.clientX, e.clientY));
    t.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
    t.addEventListener('touchstart', (e) => { const p = e.touches[0]; showTip(t, p.clientX, p.clientY); setTimeout(() => { tip.style.display = 'none'; }, 2500); }, { passive: true });
  });
  tip.style.display = 'none';
}
// Volver atrás en el árbol (red › área manager › marca › salón › profesional) y entre pestañas con el botón atrás
// del navegador o del móvil: cada paso guarda dónde estabas y deja una entrada en el historial con su nivel.
let eqPila = [], eqVolver = null;
window.addEventListener('popstate', (e) => {
  if (!/^#equipo-/.test(location.hash)) return; // otra pantalla (p. ej. la ficha del local): no se toca el árbol
  const n = e.state?.eq ?? 0; let o = null;
  while ((window.__eqNivel || 0) > n && eqPila.length) { o = eqPila.pop(); window.__eqNivel -= 1; }
  window.__eqNivel = Math.min(window.__eqNivel || 0, n);
  if (o && eqVolver) eqVolver(o);
});
const eqApilar = (F) => {
  eqPila.push({ tab: F.tab || 'equipo', am: F.am, path: F.path.slice(), rs: F.rk ? F.rk.salon : null, y: window.scrollY });
  window.__eqNivel = eqPila.length; history.pushState({ eq: window.__eqNivel, rk: window.__rkNivel || 0 }, '');
};
/* ---------- periodos por días comparables (venta diaria de Maxneo, equipo_venta_dia) ----------
   Del día 1 a ayer frente a los mismos días de la semana del año anterior (364 días antes: martes con martes),
   el mismo periodo por fechas, el periodo anterior (desplazado semanas enteras, como Maxneo) o sin comparación. */
const DPER = [['d_ayer', 'Ayer'], ['d_sem', 'Semana pasada (lun–dom)'], ['d_mes', 'Este mes hasta ayer'], ['d_mesdom', 'Este mes hasta el domingo pasado'], ['d_mesant', 'Mes anterior'], ['d_anio', 'Este año hasta ayer'], ['d_rango', 'Entre fechas…']];
const DCMP = [['py7', 'Año anterior, mismos días de la semana'], ['py', 'Año anterior, mismas fechas'], ['ant', 'Periodo anterior'], ['no', 'Sin comparación']];
const ymd = (d) => d.toLocaleDateString('sv-SE');
const addD = (x, n) => { const d = new Date(x + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
const nDias = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5) + 1;
const DSEM3 = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fDia = (x, anio = true) => { const d = new Date(x + 'T12:00:00'); return `${DSEM3[d.getDay()]} ${d.getDate()} ${MES3[d.getMonth()]}${anio ? ' ' + d.getFullYear() : ''}`; };
const fRango = (a, b) => (a === b ? fDia(a) : `${fDia(a, a.slice(0, 4) !== b.slice(0, 4))} – ${fDia(b)}`);
function rangoDias(F) {
  const ayer = addD(ymd(new Date()), -1);
  switch (F.per) {
    case 'd_ayer': return [ayer, ayer];
    case 'd_sem': { const hoy = ymd(new Date()); const dom = addD(hoy, -(new Date(hoy + 'T12:00:00').getDay() || 7)); return [addD(dom, -6), dom]; }
    case 'd_mesdom': { const hoy = ymd(new Date()); const dom = addD(hoy, -(new Date(hoy + 'T12:00:00').getDay() || 7)); return [dom.slice(0, 8) + '01', dom]; }
    case 'd_mesant': { const fin = addD(ayer.slice(0, 8) + '01', -1); return [fin.slice(0, 8) + '01', fin]; }
    case 'd_anio': return [ayer.slice(0, 4) + '-01-01', ayer];
    case 'd_rango': { const a = F.d0 || ayer.slice(0, 8) + '01', b = F.d1 || ayer; return a <= b ? [a, b] : [b, a]; }
    default: return [ayer.slice(0, 8) + '01', ayer];
  }
}
function rangoCmp(d0, d1, k) {
  if (k === 'no') return null;
  if (k === 'py7') return [addD(d0, -364), addD(d1, -364)];
  if (k === 'ant') { const n = Math.ceil(nDias(d0, d1) / 7) * 7; return [addD(d0, -n), addD(d1, -n)]; }
  const y = (x) => { const d = new Date(x + 'T12:00:00'); d.setFullYear(d.getFullYear() - 1); return ymd(d); };
  return [y(d0), y(d1)];
}
// Pone en cada salón un «mes» virtual R con la suma del periodo (a) y de su comparable (b), para que todo el cuadro lo use igual.
// Horas, horas ocupadas y ocupación del estilista: la venta diaria no las trae. Si el periodo empieza el día 1, se toman
// de su panel mensual de Maxneo (equipo_prof_mes) de esos meses (el mes en curso, hasta el último volcado). Jaime, 21/12.
function horasMes(s, pid, d0, d1) {
  if (!d0 || d0.slice(8) !== '01') return null;
  let h = 0, ho = 0, hp = 0, hop = 0, ow = 0, ov = 0, owp = 0, ovp = 0, hay = false;
  for (let mk = d0.slice(0, 7); mk <= d1.slice(0, 7); ) {
    for (const r of s.m[mk]?.st || []) if (r.prof_id === pid) {
      hay = true; h += +r.horas || 0; ho += +r.horas_ocupadas || 0; hp += +r.horas_py || 0; hop += +r.horas_ocupadas_py || 0;
      if (r.ocupacion != null) { ov += r.ocupacion * (+r.horas || 0); ow += +r.horas || 0; }
      if (r.ocupacion_py != null) { ovp += r.ocupacion_py * (+r.horas_py || 0); owp += +r.horas_py || 0; }
    }
    const [y, m] = mk.split('-').map(Number); mk = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  }
  return hay ? { horas: h || null, horas_ocupadas: ho || null, horas_py: hp || null, horas_ocupadas_py: hop || null, ocupacion: ow ? ov / ow : null, ocupacion_py: owp ? ovp / owp : null } : null;
}
function ponPeriodo(D, filas, dR = null) {
  const vacio = () => ({ t: 0, py: 0, tn: 0, tk: 0, tkpy: 0, ex: null, st: [], fam: [], br: [], bg: {} });
  for (const s of D.shops) s.m.R = vacio();
  const by = new Map(D.shops.map((s) => [s.id, s]));
  for (const r of filas) {
    const s = by.get(r.s); if (!s) continue; const a = r.a || {}, b = r.b || {}; const m = s.m.R;
    if (!r.p) { m.t = (+a.s || 0) + (+a.p || 0) + (+a.o || 0); m.py = (+b.s || 0) + (+b.p || 0) + (+b.o || 0); m.tk = +a.tk || 0; m.tkpy = +b.tk || 0; continue; }
    m.st.push({ mx_shop: r.s, local_id: s.local_id, salon: s.n, mes: 'R', prof_id: r.p, nombre: r.n || r.p, categoria: '',
      servicios: +a.s || 0, productos: +a.p || 0, total_py: (+b.s || 0) + (+b.p || 0), servicios_py: +b.s || 0, productos_py: +b.p || 0,
      tickets: +a.tk || 0, tickets_py: +b.tk || 0, // El histórico diario de Maxneo no trae tickets con producto (va a 0): sin dato, no 0 %.
      tickets_producto: +a.tp ? +a.tp : null, tickets_producto_py: +b.tp ? +b.tp : null,
      unidades_producto: +a.up || 0, tickets_mujer: +a.tw || 0, tickets_hombre: +a.th || 0,
      tmm: a.tw ? a.iw / a.tw : null, tmh: a.th ? a.ih / a.th : null, ocupacion: null, horas: null, ...(horasMes(s, r.p, dR?.[0], dR?.[1]) || {}) });
  }
  // Familias de servicio y marcas de producto del periodo por días (Jaime, 22/12: siempre, en red, marca, salón y estilista).
  // La venta diaria no trae familia ni marca: se toma el reparto de los meses del periodo y se escala a la facturación del periodo.
  if (dR) {
    const ms = mesesDe(dR[0], dR[1]);
    for (const s of D.shops) {
      const m = s.m.R; let t = 0, py = 0; const acc = { fam: new Map(), br: new Map() };
      for (const k of ms) { const x = s.m[k]; if (!x) continue; t += x.t || 0; py += x.py || 0;
        for (const key of ['fam', 'br']) for (const e of x[key] || []) { const o = acc[key].get(e[0]) || [e[0], 0, 0, null, null, e[5] || null]; o[1] += +e[1] || 0; o[2] += +e[2] || 0; if (e[3] != null) o[3] = (o[3] || 0) + +e[3]; if (e[4] != null) o[4] = (o[4] || 0) + +e[4]; acc[key].set(e[0], o); } }
      const f = t > 0 ? m.t / t : 0, g = py > 0 ? m.py / py : 0;
      for (const key of ['fam', 'br']) m[key] = [...acc[key].values()].map((o) => [o[0], o[1] * f, o[2] * g, o[3] == null ? null : o[3] * f, o[4] == null ? null : o[4] * f, o[5]]);
    }
  }
}
// Meses (AAAA-MM) que toca un rango de días.
function mesesDe(d0, d1) { const ms = []; for (let mk = d0.slice(0, 7); mk <= d1.slice(0, 7); ) { ms.push(mk); const [y, mm] = mk.split('-').map(Number); mk = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`; } return ms; }
const TABS = [['equipo', 'Equipo'], ['producto', 'Productos'], ['servicio', 'Servicios'], ['dia', 'Día a día'], ['resumen', 'Resumen'], ['comparativo', 'Comparativo día a día']];
export async function renderDashboard(el, sid, ctx) {
  C = ctx || C; css();
  el.innerHTML = `<div class="page">${C.headHtml('Dashboard de salones', 'Cargando…')}</div>`;
  // Por defecto (pedido de Jaime 21/12): este mes hasta ayer y solo salones like for like; luego se puede cambiar.
  const F = (C.S.eqF ||= { anio: new Date().getFullYear(), am: '', mes: '', per: 'd_mes', peri: 'LFL', path: [] });
  F.per ||= 'd_mes'; F.det ||= {}; F.modo ||= {};
  let D;
  // Los datos del año se guardan 5 minutos en memoria (por persona y «Ver como»): volver de la ficha de un trabajador
  // o de otra pantalla no los vuelve a leer.
  const ck = claveD(F.anio); let refrescar = false;
  try {
    if (DCACHE.k === ck && Date.now() - DCACHE.t < 300000) D = DCACHE.D;
    else {
      const g = DCACHE.k === ck ? { D: DCACHE.D } : await IDB.get(ck);
      if (g?.D?.shops) { D = g.D; DCACHE = { k: ck, t: 0, D }; refrescar = true; } else D = await leerFresco(F.anio);
    }
  } catch (e) { el.innerHTML = `<div class="page">${C.headHtml('Dashboard de salones', '')}<div class="card"><h3>No se han podido leer los datos</h3><p class="sub">${esc(e.code === '57014' ? 'La base de datos ha tardado demasiado en contestar.' : e.message || '')}</p><p><button type="button" class="btn" id="eq-otra">Volver a intentarlo</button></p></div></div>`; el.querySelector('#eq-otra').onclick = () => renderDashboard(el, sid, ctx); return; }
  if (!D.shops.length) {
    el.innerHTML = `<div class="page">${C.headHtml('Dashboard de salones', '')}<div class="card"><h3>Aún no hay datos de Maxneo de ${F.anio}</h3><p class="sub">${isAdmin() ? 'Súbelos en Red › Carga de Maxneo.' : 'Jaime los carga a cada cierre de mes y aquí verás tus salones.'}</p></div></div>`;
    C.bindMenu?.(el); return;
  }
  if (!F.mes || !D.meses.includes(F.mes)) F.mes = D.meses[D.meses.length - 1];
  const me = (C.S.me.email || '').toLowerCase();
  // Eje de cada familia de servicio (Cabello, Estética…), de lo que trae Maxneo
  const famEje = new Map(); for (const s0 of D.shops) for (const m0 of Object.values(s0.m)) for (const f0 of m0.fam) if (f0[5]) famEje.set(f0[0], f0[5]);
  const ams = [...new Set(D.shops.map((s) => s.am))].sort();
  const pct = (x) => (x == null || !isFinite(x) ? '—' : nf(x, 1) + ' %');
  const cmpL = () => F._cmpTxt || String(F.anio - 1);
  const dv = (x, y) => (y ? `<span class="${cls(x, y)}">${vs(x, y)}</span> vs ${cmpL()}` : '');
  const dpp = (x, y) => (x != null && y != null ? `<span class="${x >= y ? 'eq-ok' : 'eq-bad'}">${x >= y ? '↑' : '↓'} ${nf(Math.abs(x - y), 1)} pp</span> vs ${cmpL()}` : '');
  // Comisiones del equipo (solo admin: sale de las fichas de Trabajadores). Se carga una vez, al primer dibujo.
  const cargarCom = async () => {
    const co = EMPRESA(); const y = F.anio;
    const todo2 = async (q) => { const out = []; for (let f = 0; ; f += 1000) { const { data, error } = await q().range(f, f + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) return out; } };
    const [T, SI, CM, INCI] = await Promise.all([
      todo2(() => C.sb.from('trabajadores').select('id,nombre,local_id,sistema_id,codigos_tpv').eq('company_id', co).order('id')),
      todo2(() => C.sb.from('comision_sistemas').select('id,params').eq('company_id', co).order('id')),
      todo2(() => C.sb.from('trabajador_comision_mes').select('trabajador_id,mes,servicios,productos,variante,marcas').eq('company_id', co).gte('mes', `${y}-01-01`).lte('mes', `${y}-12-31`).order('id')),
      todo2(() => C.sb.from('trabajador_incidencias').select('trabajador_id,mes,tipo,desde,hasta,dias').eq('company_id', co).eq('tipo', 'vacaciones').order('id')),
    ]);
    const sis = new Map(SI.map((x) => [x.id, x.params || {}]));
    const porProf = new Map();
    for (const t of T) for (const c of t.codigos_tpv || []) porProf.set(c.centro === 'maxneo' ? String(c.codigo) : `dn-${c.centro}-${c.codigo}`, t);
    const cm = new Map(CM.map((r) => [`${r.trabajador_id}|${r.mes.slice(0, 7)}`, r]));
    return { sis, porProf, cm, inci: INCI };
  };
  const draw = () => {
    // Llegada desde el P&L (Cuenta del salón): path ['@local', local_id] → [marca, tienda Maxneo]
    if (F.path[0] === '@local') { const s0 = D.shops.find((x) => x.local_id === +F.path[1]); F.path = s0 ? [s0.marca, s0.id] : []; if (!s0) C.toast('Este salón no tiene datos de Maxneo'); }
    let S = D.shops;
    if (isAdmin()) { if (F.am) S = S.filter((s) => s.am === F.am); }
    else { const mios = S.filter((s) => s.am_email === me); if (mios.length) S = mios; }
    // Perímetro (LFL, aperturas, cierres) y con qué se compara la facturación (año anterior o budget del P&L)
    const PERI = [['', 'Todos los salones'], ['LFL', 'Like for like'], ['LFL+OP', 'Like for like + aperturas'], ['OP', 'Aperturas'], ['CL', 'Cierres']];
    const enPeri = (s, k2) => (k2 === 'LFL+OP' ? s.lfl === 'LFL' || s.lfl === 'OP' : s.lfl === k2);
    const S0 = S; const nPeri = (k2) => S0.filter((s) => enPeri(s, k2)).length;
    if (F.peri && PERI.some(([k2]) => k2 === F.peri)) { const S2 = S.filter((s) => enPeri(s, F.peri)); if (S2.length) S = S2; else F.peri = ''; }
    REF = (D.escenarios || []).includes(F.ref) ? F.ref : 'py';
    const refTxt = REF === 'py' ? String(F.anio - 1) : REF.charAt(0).toUpperCase() + REF.slice(1);
    const periSel = `<label>Perímetro<select class="input" id="eq-peri">${PERI.map(([k2, l2]) => `<option value="${k2}" ${k2 === (F.peri || '') ? 'selected' : ''}>${l2}${k2 ? ` (${nf(nPeri(k2))})` : ''}</option>`).join('')}</select></label>`;
    const refSel = (D.escenarios || []).length ? `<label>Comparar con<select class="input" id="eq-ref"><option value="py">${F.anio - 1}</option>${D.escenarios.map((e2) => `<option value="${esc(e2)}" ${e2 === REF ? 'selected' : ''}>${esc(e2.charAt(0).toUpperCase() + e2.slice(1))} ${F.anio} (P&amp;L)</option>`).join('')}</select></label>` : '';
    const tabsH = `<div class="eq-tabs" role="tablist">${TABS.map(([k2, l2]) => `<button role="tab" data-tab="${k2}" aria-selected="${(F.tab || 'equipo') === k2}">${l2}</button>`).join('')}</div>`;
    const amSel = isAdmin() ? `<label>Área manager<select class="input" id="eq-am"><option value="">Toda la red propia</option>${ams.map((x) => `<option ${x === F.am ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>` : '';
    const salonAct = F.tab === 'dia' ? F.dia?.salon : (F.tab === 'producto' || F.tab === 'servicio') ? F.rk?.salon : (F.path[1] && F.path[1] !== '@local' ? F.path[1] : '');
    const sAct = salonAct ? D.shops.find((x) => x.id === salonAct) : null;
    const tagHtml = (s0) => (s0 ? esc(s0.n) : '');
    // «Ver agenda»: abre la agenda del salón en Maxneo (solo salones con Maxneo; los de Canarias van por Dunasoft).
    const agendaUrl = (s0) => (s0 && /^\d+$/.test(s0.id) ? `https://hub.grupoprovalliance.es/agenda/?s=${s0.id}` : '');
    const salonTag = `<span class="eq-salon" id="eq-salon"${sAct ? '' : ' hidden'}>${tagHtml(sAct)}</span><a class="btn eq-agenda" id="eq-agenda" target="_blank" rel="noopener" href="${agendaUrl(sAct) || '#'}"${agendaUrl(sAct) ? '' : ' hidden'}>Ver agenda ↗</a>`;
    // Productos y Servicios cambian de salón sin redibujar la página: actualizan esta etiqueta.
    const ponTag = (id) => { const t = el.querySelector('#eq-salon'); if (!t) return; const s0 = id ? D.shops.find((x) => x.id === id) : null; t.innerHTML = tagHtml(s0); t.hidden = !s0;
      const ag = el.querySelector('#eq-agenda'); if (ag) { const u = agendaUrl(s0); ag.href = u || '#'; ag.hidden = !u; } };
    const bindTabs = () => {
      el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
        // El salón elegido se mantiene al pasar entre Equipo, Productos y Servicios.
        const de = F.tab || 'equipo', a2 = b.dataset.tab;
        if (de === 'equipo' && a2 !== 'equipo') { const id = F.path[1] && F.path[1] !== '@local' ? F.path[1] : ''; F.rk ||= { per: 'ult', cmp: 'py', marca: '', salon: '', producto: { path: [], q: '' }, servicio: { path: [], q: '' } }; if (id !== F.rk.salon) { F.rk.salon = id; F.rk.marca = ''; for (const t of ['producto', 'servicio']) F.rk[t].path = []; } }
        if (de !== 'equipo' && a2 === 'equipo') { const id = F.rk?.salon || ''; const s0 = id && D.shops.find((x) => x.id === id); if (s0) { if (F.path[1] !== id) F.path = [s0.marca, id]; } else if (F.path.length >= 2) F.path = []; }
        eqApilar(F); F.tab = a2; draw();
      }));
      el.querySelector('#eq-am')?.addEventListener('change', (e) => { eqApilar(F); F.am = e.target.value; F.path = []; if (F.rk) { F.rk.salon = ''; for (const t of ['producto', 'servicio']) F.rk[t].path = []; } draw(); });
      el.querySelector('#eq-peri')?.addEventListener('change', (e) => { F.peri = e.target.value; F.path = []; if (F.rk) { F.rk.salon = ''; for (const t of ['producto', 'servicio']) F.rk[t].path = []; } draw(); });
      el.querySelector('#eq-ref')?.addEventListener('change', (e) => { F.ref = e.target.value; draw(); });
    };
    if (F.tab === 'producto' || F.tab === 'servicio') {
      el.innerHTML = `<div class="page eq-dash">${C.headHtml('Dashboard de salones', 'Datos de Maxneo, importes con IVA')}${tabsH}<div class="eq-bar" style="align-items:flex-end">${amSel}${periSel}${salonTag}</div><div id="eq-rk"></div></div>`;
      C.bindMenu?.(el); bindTabs();
      RK.render(el.querySelector('#eq-rk'), { C, D, F, S, tipo: F.tab, nf, eur, vs, cls, esc, tips: bindTips, ponTag });
      return;
    }
    if (F.tab === 'resumen') {
      // Resumen semanal (como el Weekly del controller): todos los salones del área manager elegida, sin perímetro.
      el.innerHTML = `<div class="page eq-dash">${C.headHtml('Dashboard de salones', 'Resumen semanal · importes sin IVA, para imprimir en dos hojas A4')}${tabsH}<div class="eq-bar" style="align-items:flex-end">${amSel}</div><div id="eq-rs"></div></div>`;
      C.bindMenu?.(el); bindTabs();
      RS.render(el.querySelector('#eq-rs'), { C, D, F, S: S0, nf, esc, isAdmin, famEje, setAm: (am) => { eqApilar(F); F.am = am; F.path = []; F.tab = 'equipo'; draw(); } });
      return;
    }
    if (F.tab === 'comparativo') {
      // Cada día frente al mismo día de la semana del año anterior; mismo periodo que «Resumen», con perímetro.
      el.innerHTML = `<div class="page eq-dash">${C.headHtml('Dashboard de salones', 'Comparativo día a día · importes sin IVA')}${tabsH}<div class="eq-bar" style="align-items:flex-end">${amSel}${periSel}</div><div id="eq-cp"></div></div>`;
      C.bindMenu?.(el); bindTabs();
      CP.render(el.querySelector('#eq-cp'), { C, F, S, nf, esc, isAdmin });
      return;
    }
    if (F.tab === 'dia') {
      el.innerHTML = `<div class="page eq-dash">${C.headHtml('Dashboard de salones', 'Día a día · correo diario de Maxneo, importes con IVA')}${tabsH}<div class="eq-bar" style="align-items:flex-end">${amSel}${periSel}${salonTag}</div><div id="eq-dia"></div></div>`;
      C.bindMenu?.(el); bindTabs();
      DIA.render(el.querySelector('#eq-dia'), { C, D, F, S, nf, eur, esc, cls, ponTag, setAm: (am) => { F.am = am; F.path = []; if (F.dia) F.dia.salon = ''; draw(); } });
      return;
    }
    const porDias = F.per.startsWith('d_');
    let dR = null, dC = null, diaFalta = '';
    F._cmpTxt = '';
    if (porDias) {
      F.dcmp ||= 'py7'; dR = rangoDias(F); dC = rangoCmp(dR[0], dR[1], F.dcmp);
      const key = [dR, dC].join('|');
      if (F._dKey !== key) {
        F._dKey = key; F._dOk = false;
        Promise.all([C.sb.rpc('equipo_periodo', { p: { desde: dR[0], hasta: dR[1], cdesde: dC?.[0] || null, chasta: dC?.[1] || null } }), C.sb.rpc('equipo_dias_cargados')])
          .then(([r1, r2]) => { if (F._dKey !== key) return; if (r1.error) throw r1.error; ponPeriodo(D, r1.data || [], dR); F._dCarg = r2.data || F._dCarg || []; F._dOk = true; draw(); })
          .catch((e) => { if (F._dKey === key) { F._dKey = ''; C.toast?.('No se ha podido leer la venta diaria: ' + (e.message || e)); } });
      }
      if (!F._dOk) { for (const s0 of D.shops) delete s0.m.R; }
      const cg = F._dCarg || []; const cubre = (x) => cg.some((c) => x >= c.desde && x <= c.hasta);
      if (F._dOk && !cg.length) diaFalta = 'Aún no hay venta diaria de Maxneo cargada: se está cargando desde los informes de Maxneo (2025 y 2026).';
      else if (F._dOk && (!cubre(dR[0]) || !cubre(dR[1]) || (dC && (!cubre(dC[0]) || !cubre(dC[1]))))) diaFalta = `Solo está cargada la venta diaria ${cg.map((c) => `del ${fDia(c.desde)} al ${fDia(c.hasta)}`).join(' y ')}${dC && !cg.some((c) => dC[0] >= c.desde && dC[0] <= c.hasta) ? ', y nada del periodo con el que se compara' : ''}. El histórico de 2025 y 2026 se está cargando.`;
      F._cmpTxt = dC ? (F.dcmp === 'ant' ? fRango(dC[0], dC[1]) : `${dC[0].slice(0, 4)}${F.dcmp === 'py7' ? ', mismos días' : ''}`) : '';
    }
    const mk = porDias ? 'R' : F.mes; const mi = porDias ? 0 : +mk.slice(5, 7) - 1;
    const MS = porDias ? ['R'] : F.per === 'ytd' ? D.meses.filter((m) => m <= mk && m.slice(0, 4) === mk.slice(0, 4)) : [mk];
    const enCurso = mk === new Date().toLocaleDateString('sv-SE').slice(0, 7) ? ' (mes en curso)' : '';
    const perTxt = porDias ? fRango(dR[0], dR[1]) : (F.per === 'ytd' ? `Ene–${MES[mi]} ${F.anio}` : `${MES[mi]} ${F.anio}`) + enCurso;
    if (porDias) REF = 'py';
    const refTxt2 = porDias ? (F._cmpTxt || 'sin comparación') : null;
    // Admin: «Toda la red propia» › área manager › marca › salón › estilista. El resto: «Mis salones» › …
    const crumbs = isAdmin() ? (F.am ? [['Toda la red propia', 'red'], [F.am, 0]] : [['Toda la red propia', 0]]) : [['Mis salones', 0]]; let rows = []; let a; let body = '';
    // Barra de facturación: verde = servicio, azul = producto (el % sale al pasar el dedo o el ratón).
    const barra = (r, mx) => { const tt = r.a.tot || 0; const ps = tt ? r.a.s / tt * 100 : 0; const pp = tt ? r.a.p / tt * 100 : 0;
      // Un decimal y que siempre sumen 100: el de producto es 100 menos el de servicio redondeado.
      const ps1 = Math.round(ps * 10) / 10, pp1 = tt ? Math.round((100 - ps1) * 10) / 10 : 0;
      const tip = `<i style='background:#0f766e'></i>Servicio <b>${nf(ps1, 1)} %</b> · ${eur(r.a.s)}<br><i style='background:#2563eb'></i>Producto <b>${nf(pp1, 1)} %</b> · ${eur(r.a.p)}`;
      return `<div class="eq-b" data-tip="${esc(tip)}"><div class="tr"><span style="width:${(tt / mx * 100).toFixed(1)}%"><i class="sv" style="flex:${ps.toFixed(2)}"></i>${pp > 0 ? `<i class="pr" style="flex:${pp.toFixed(2)}"></i>` : ''}</span></div></div>`; };
    const tabla = (list, head) => {
      list.sort((x, y) => y.a.tot - x.a.tot); const mx = Math.max(1, ...list.map((r) => r.a.tot)); const off = rows.length; rows.push(...list); const fteCol = list.some((r) => r.a.vfte != null);
      return `<div class="eq-wrap"><table class="eq-t"><thead><tr><th class="l">${head}</th><th>Facturación</th><th>vs ${esc(refTxt2 || refTxt)}</th><th>Servicios</th><th>Producto</th><th title="Ticket medio global">T. medio</th><th title="Ticket medio mujer">TM mujer</th><th title="Ticket medio hombre">TM hombre</th><th title="Tickets con producto">Tk c/ prod.</th>${fteCol ? '<th title="Facturación por FTE al mes (FTE del P&amp;L)">Fact./FTE</th>' : ''}<th>Ocup.</th><th>€/hora</th><th title="Tickets por hora">Tk/hora</th><th>Tickets</th></tr></thead><tbody>${list.map((r, i) => `<tr data-i="${off + i}" tabindex="0"><td class="l"><b>${esc(r.l)}</b><span class="c">${esc(r.c)}</span>${barra(r, mx)}</td><td>${eur(r.a.tot)}</td><td class="${cls(r.a.tot, r.a.ref)}">${vs(r.a.tot, r.a.ref)}</td><td>${eur(r.a.s)}</td><td>${eur(r.a.p)}<span class="c">${r.a.tot ? nf(r.a.p / r.a.tot * 100, 1) + ' %' : ''}</span></td><td><b>${eur(r.a.tm)}</b></td><td>${eur(r.a.tmw)}</td><td>${eur(r.a.tmh)}</td><td>${pct(r.a.tpp)}</td>${fteCol ? `<td>${r.a.vfte != null ? eur(r.a.vfte) : '—'}${r.a.fte ? `<span class="c">${nf(r.a.fte, 1)} FTE</span>` : ''}</td>` : ''}<td>${pct(r.a.occ)}</td><td>${eur(r.a.eh)}</td><td>${r.a.tph != null ? nf(r.a.tph, 2) : '—'}</td><td>${nf(r.a.tk)}${(r.a.tw || r.a.tmn) ? `<span class="c">M ${nf(r.a.tw)} · H ${nf(r.a.tmn)}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    };
    // Mezcla de un grupo de salones: cuota de cada familia/marca por facturación (pf) y por tickets/unidades (pq).
    // Mezcla de un grupo de salones: cuota de cada familia/marca por facturación (pf), unidades (pu) y tickets (pt).
    const mezcla = (ss, key) => { const it = sumBy(ss, key); const tv = it.reduce((u, x) => u + x[1], 0); const tu = it.reduce((u, x) => u + (+x[4] || 0), 0); const tt = tkDe(ss);
      return new Map(it.map(([l, v, , t, u]) => [l, { fact: tv ? v / tv * 100 : null, uds: tu && u != null ? u / tu * 100 : null, tick: tt && t != null ? t / tt * 100 : null }])); };
    // Familias / marcas: peso por facturación, por unidades (servicios o productos) o por tickets (familias), con la línea de la media.
    // items: [etiqueta, facturación, facturación año anterior, tickets, unidades]
    const barras = (items, tit, kind, tkTot, bench) => {
      // Servicios por familia o por eje (como el botón Familia / Eje de Maxneo): el peso del eje es la suma de sus familias.
      const porEje = kind === 'fam' && F.agr === 'eje';
      if (porEje) {
        const g = new Map(); for (const [l, v, py, t, u] of items) { const e2 = famEje.get(l) || 'Sin eje'; const z = g.get(e2) || [e2, 0, 0, null, null]; z[1] += v; z[2] += py; if (t != null) z[3] = (z[3] || 0) + +t; if (u != null) z[4] = (z[4] || 0) + +u; g.set(e2, z); } items = [...g.values()];
        if (bench) { const m2 = new Map(); for (const [l, o] of bench.map) { const e2 = famEje.get(l) || 'Sin eje'; const z = m2.get(e2) || { fact: null, uds: null, tick: null }; for (const q of ['fact', 'uds', 'tick']) if (o[q] != null) z[q] = (z[q] || 0) + o[q]; m2.set(e2, z); } bench = { label: bench.label, map: m2 }; }
        tit = tit.replace('por familia', 'por eje');
      }
      const selAgr = kind === 'fam' && famEje.size ? `<select class="input eq-agr"><option value="familia" ${porEje ? '' : 'selected'}>Familia</option><option value="eje" ${porEje ? 'selected' : ''}>Eje</option></select>` : '';
      items = items.filter((x) => x[1] > 0 || x[3] > 0 || x[4] > 0); if (!items.length) return '';
      const hasU = items.some((x) => x[4] != null); const hasT = kind === 'fam' && tkTot > 0 && items.some((x) => x[3] != null);
      const uTxt = kind === 'br' ? 'uds' : 'servicios';
      const modos = [['fact', 'Por facturación'], ...(hasU ? [['uds', kind === 'br' ? 'Por unidades' : 'Por nº de servicios']] : []), ...(hasT ? [['tick', 'Por tickets']] : [])];
      const modo = modos.some(([k2]) => k2 === F.modo[kind]) ? F.modo[kind] : 'fact';
      const totV = items.reduce((u, x) => u + x[1], 0); const totU = items.reduce((u, x) => u + (+x[4] || 0), 0); const totT = tkTot || 0;
      const sh = (x, m2) => (m2 === 'fact' ? (totV ? x[1] / totV * 100 : 0) : m2 === 'uds' ? (totU && x[4] != null ? x[4] / totU * 100 : null) : (totT && x[3] != null ? x[3] / totT * 100 : null));
      const own = (x) => sh(x, modo) || 0;
      const bm = (l) => { const b2 = bench?.map.get(l); return b2 ? b2[modo] : null; };
      items = items.sort((x, y) => own(y) - own(x)).slice(0, 12);
      const mx = Math.max(1, ...items.map((x) => Math.max(own(x), bm(x[0]) || 0)));
      const base = modo === 'fact' ? totV : modo === 'uds' ? totU : totT; const unit = modo === 'uds' ? uTxt : 'tickets';
      const fmtB = (n) => (modo === 'fact' ? eur(n) : nf(n) + ' ' + unit);
      const sel = modos.length > 1 ? `<select class="input eq-modo" data-k="${kind}">${modos.map(([k2, l2]) => `<option value="${k2}" ${k2 === modo ? 'selected' : ''}>${l2}</option>`).join('')}</select>` : '';
      let oport = 0;
      const filas = items.map((x) => { const [l, v, py, t, u] = x; const o = own(x); const b2 = bm(l);
        const gap = b2 != null ? b2 - o : null; const pot = gap > 0 ? gap / 100 * base : 0; oport += pot;
        const pf = sh(x, 'fact'), pu = sh(x, 'uds'), pt = sh(x, 'tick');
        const tip = `<b>${esc(l)}</b><br>Facturación ${eur(v)} · <b>${nf(pf, 1)} %</b>${u != null ? `<br>${nf(u)} ${uTxt} · <b>${nf(pu, 1)} %</b>` : ''}${t != null && pt != null ? `<br>${nf(t)} tickets · <b>${nf(pt, 1)} %</b> de los tickets` : ''}${b2 != null ? `<br>Media ${esc(bench.label)}: <b>${nf(b2, 1)} %</b> (${gap > 0 ? '−' : '+'}${nf(Math.abs(gap), 1)} pp)${pot ? ` · oportunidad ${fmtB(pot)}` : ''}` : ''}${py ? `<br>${F.anio - 1}: ${eur(py)} · ${vs(v, py)}` : ''}`;
        return `<div class="eq-row5" data-tip="${esc(tip)}"><span>${esc(l)}</span><div class="bt"><div class="r" style="width:${(o / mx * 100).toFixed(1)}%"></div>${b2 != null ? `<div class="md" style="width:${(b2 / mx * 100).toFixed(1)}%"></div>` : ''}</div><span class="v">${modo === 'fact' ? eur(v) : nf(modo === 'uds' ? u : t) + ' ' + unit}</span><span class="v p">${nf(o, 1)} %${b2 != null ? ` <em class="${gap > 0.05 ? 'eq-bad' : 'eq-ok'}">vs ${nf(b2, 1)} %</em>` : ''}</span></div>`; }).join('');
      const hd = `<div class="eq-row5 eq-hd"><span></span><span>${bench ? `<b class="mk-l"></b> media ${esc(bench.label)}` : ''}</span><span class="v">${modo === 'fact' ? 'Facturación' : modo === 'uds' ? (kind === 'br' ? 'Unidades' : 'Servicios') : 'Tickets'}</span><span class="v">Peso${bench ? ' vs media' : ''}</span></div>`;
      return `<div class="card"><div class="eq-ct"><h3>${tit}</h3><span>${selAgr} ${sel}</span></div>${hd}${filas}${bench && oport > 0 ? `<p class="sub" style="margin-top:8px">Oportunidad: si ${kind === 'br' ? 'las marcas' : 'las familias'} por debajo llegaran a la media ${esc(bench.label)}, serían <b>${fmtB(oport)}</b> más en este periodo (sin quitar de las demás).</p>` : ''}</div>`;
    };
    const sumBy = (ss, key) => { const m = {}; for (const x of ss) for (const k of MS) for (const [l, v, py, t, u] of (x.m[k]?.[key] || [])) { m[l] ||= [l, 0, 0, null, null]; m[l][1] += v; m[l][2] += py; if (t != null) m[l][3] = (m[l][3] || 0) + +t; if (u != null) m[l][4] = (m[l][4] || 0) + +u; } return Object.values(m); };
    const tkDe = (ss) => ss.reduce((u, x) => u + MS.reduce((w, k) => w + (x.m[k]?.tk || 0), 0), 0);
    const evo = (ser, tit, lab = refTxt) => { const mx = Math.max(1, ...ser.flat()); return `<div class="card"><h3>${tit || `Facturación total de cada mes · ${F.anio} (verde) frente a ${esc(lab)} (gris)`}</h3><div class="eq-ev">${ser.map(([x, y], i) => `<div data-tip="${esc(`<b>${MES[i]}</b><br>${F.anio}: ${eur(x)}<br>${esc(lab)}: ${eur(y)}${y ? ` · ${vs(x, y)}` : ''}`)}"><i style="height:${(y / mx * 100).toFixed(1)}%;background:var(--line)"></i><i style="height:${(x / mx * 100).toFixed(1)}%;background:#0f766e"></i></div>`).join('')}</div><div class="eq-evl">${MES.map((m) => `<span>${m}</span>`).join('')}</div></div>`; };
    const mkOf = (k) => `${F.anio}-${String(k + 1).padStart(2, '0')}`;
    // Profesionales de un salón en el periodo (un profesional = una fila, sumando sus meses)
    const profsDe = (s) => { const m = new Map(); for (const k of MS) for (const r of s.m[k]?.st || []) { if (!m.has(r.prof_id)) m.set(r.prof_id, { nombre: r.nombre, categoria: r.categoria, rs: [] }); m.get(r.prof_id).rs.push(r); } return [...m.entries()]; };
    // Lo del equipo que Maxneo da por salón: facturación no aprovechada, ausencias y ocupación por franja.
    const equipoSalon = (ss) => {
      let idle = 0, idlepy = 0, aus = 0, auspy = 0, hay = false; const tipos = new Map(); let mapa = null, cols = null;
      for (const x of ss) for (const k2 of MS) { const e = x.m[k2]?.ex; if (!e) continue; hay = true;
        idle += +e.idle || 0; idlepy += +e.idle_py || 0; aus += +e.aus || 0; auspy += +e.aus_py || 0;
        for (const [l, v] of e.aus_tipos || []) tipos.set(l, (tipos.get(l) || 0) + (+v || 0));
        if (e.mapa) { cols ||= e.mapa_cols; mapa ||= e.mapa.map((r) => r.map(() => 0)); e.mapa.forEach((r, i) => r.forEach((v, j) => { if (mapa[i] && j < mapa[i].length) mapa[i][j] += +v || 0; })); } }
      if (!hay) return '';
      const mx = mapa ? Math.max(0.01, ...mapa.flat()) : 1; const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
      const tt = [...tipos.values()].reduce((u, v) => u + v, 0); const colA = { Vacaciones: '#2563eb', Enfermedad: '#dc2626', Otro: '#94a3b8', Festivo: '#0f766e' };
      return `<div class="eq-ch"><div class="card"><h3>Facturación no aprovechada</h3><div class="eq-k" style="margin:0"><div><div class="t">${perTxt}</div><div class="v">${eur(idle)}</div><div class="s">${idlepy ? `<span class="${idle <= idlepy ? 'eq-ok' : 'eq-bad'}">${vs(idle, idlepy)}</span> vs ${F.anio - 1}` : ''}</div></div></div><p class="sub">Horas desocupadas por la facturación por hora del equipo (cálculo de Maxneo).</p></div>
        <div class="card"><h3>Ausencias en el periodo</h3><div class="eq-k" style="margin:0"><div><div class="t">Días</div><div class="v">${nf(aus)}</div><div class="s">${auspy ? `<span class="${aus <= auspy ? 'eq-ok' : 'eq-bad'}">${vs(aus, auspy)}</span> vs ${F.anio - 1}` : ''}</div></div></div>${tt ? `<div class="eq-b" style="cursor:default"><div class="tr"><span style="width:100%">${[...tipos].filter(([, v]) => v).map(([l, v]) => `<i style="flex:${v};background:${colA[l] || '#94a3b8'}"></i>`).join('')}</span></div></div><p class="sub">${[...tipos].map(([l, v]) => `${esc(l)} <b>${nf(v)}</b>`).join(' · ')}</p>` : ''}</div>
        ${mapa ? `<div class="card"><h3>Ocupación por franja <span class="sub">· horas ocupadas</span></h3><div style="display:grid;grid-template-columns:3em repeat(${cols.length},minmax(0,1fr));gap:2px;font-size:11px;color:var(--muted)"><span></span>${cols.map((c) => `<span style="text-align:center">${esc(c)}</span>`).join('')}${mapa.map((r, i) => `<span>${DIAS[i] || ''}</span>${r.map((v, j) => `<span data-tip="${esc(`<b>${DIAS[i]} ${cols[j]}</b><br>${nf(v, 1)} h ocupadas`)}" style="height:22px;border-radius:4px;background:rgba(15,118,110,${(0.08 + 0.92 * v / mx).toFixed(2)})"></span>`).join('')}`).join('')}</div></div>` : ''}</div>`;
    };
    // Venta de producto por especialista (como el cuadro de Maxneo)
    const prodEsp = (lista) => { const ls = lista.map(([pid, x]) => [Object.assign({ pid }, x), agg(x.rs)]).filter(([, a2]) => a2.p > 0 || a2.up > 0).sort((p1, p2) => p2[1].up - p1[1].up || p2[1].p - p1[1].p); if (!ls.length) return '';
      return `<h3>Venta de producto por especialista</h3><div class="eq-wrap"><table class="eq-t"><thead><tr><th class="l">Profesional</th><th>Unidades</th><th>Facturación producto</th><th>% de su facturación</th><th>Tickets con producto</th><th>Precio medio / ud</th></tr></thead><tbody>${ls.map(([x, a2]) => `<tr data-prof="${esc(x.pid)}" style="cursor:pointer" title="Abrir su ficha"><td class="l"><b>${esc(x.nombre)}</b><span class="c">${esc(x.categoria || '')}</span></td><td>${nf(a2.up)}</td><td>${eur(a2.p)}</td><td>${a2.tot ? nf(a2.p / a2.tot * 100, 1) + ' %' : '—'}</td><td>${nf(a2.tp)}<span class="c">${pct(a2.tpp)} de ${nf(a2.tk)}</span></td><td>${a2.up ? eur(a2.p / a2.up) : '—'}</td></tr>`).join('')}</tbody></table></div>`; };
    const P = F.path;
    // Con quién se compara la mezcla de familias y marcas (la línea naranja es su media)
    const grupo = (k, s0) => { const all = D.shops; if (k === 'red') return [all, 'de la red']; if (k === 'marca') return [all.filter((x) => x.marca === s0.marca), 'de ' + s0.marca]; if (k === 'cluster') return [all.filter((x) => x.cluster && x.cluster === s0.cluster), 'del clúster ' + (s0.cluster || '')]; if (k === 'salon') return [[s0], 'del salón']; return [null, ''];};
    const opcCmp = P.length === 0 ? [] : P.length === 1 ? [['red', 'Toda la red']] : P.length === 2 ? [['marca', 'Su marca'], ['cluster', 'Su clúster de precio'], ['red', 'Toda la red'], ['', 'Sin comparar']] : [['salon', 'Su salón'], ['marca', 'Su marca'], ['cluster', 'Su clúster de precio'], ['', 'Sin comparar']];
    const cmpK = opcCmp.some(([k2]) => k2 === F.cmp) ? F.cmp : (opcCmp[0]?.[0] || '');
    const benchDe = (s0, key) => { if (!cmpK || !s0) return null; const [ss, lab] = grupo(cmpK, s0); if (!ss?.length) return null; return { label: lab, map: mezcla(ss, key) }; };
    if (!P.length) {
      a = shopAgg(S, MS); const marcas = [...new Set(S.map((s) => s.marca))];
      // Para el director: primero cómo va cada área manager en el total de sus salones; pulsar una entra en su vista.
      const porAm = isAdmin() && !F.am ? `<h3>Por área manager <span class="sub">· pulsa una para ver sus salones</span></h3>` + tabla(ams.map((m) => { const ss = S.filter((s) => s.am === m); const mc = [...new Set(ss.map((s) => s.marca))]; return { l: m || 'Sin área manager', c: `${ss.length} ${ss.length === 1 ? "salón" : "salones"} · ${mc.join(', ')}`, a: shopAgg(ss, MS), go: [], am: m }; }).filter((r) => r.a.tot || r.a.py), 'Área manager') : '';
      body = porAm + `<h3>Por marca</h3>` + tabla(marcas.map((m) => { const ss = S.filter((s) => s.marca === m); return { l: m, c: ss.length + ' salones', a: shopAgg(ss, MS), go: [m] }; }), 'Marca')
        + equipoSalon(S)
        + `<div class="eq-ch">${barras(sumBy(S, 'fam'), 'Servicios por familia', 'fam', tkDe(S))}${barras(sumBy(S, 'br'), 'Producto por marca', 'br')}</div>`
        + evo(MES.map((_, k) => [S.reduce((u, x) => u + (x.m[mkOf(k)]?.t || 0), 0), S.reduce((u, x) => u + refDe(x.m[mkOf(k)]), 0)]));
    } else if (P.length === 1) {
      const ss = S.filter((s) => s.marca === P[0]); crumbs.push([P[0], 1]); a = shopAgg(ss, MS);
      body = tabla(ss.map((s) => ({ l: s.n, c: F.am ? s.city : `${s.city} · ${s.am}`, a: shopAgg([s], MS), go: [s.marca, s.id] })), 'Salón')
        + equipoSalon(ss)
        + `<div class="eq-ch">${barras(sumBy(ss, 'fam'), 'Servicios por familia', 'fam', tkDe(ss), benchDe(ss[0], 'fam'))}${barras(sumBy(ss, 'br'), 'Producto por marca', 'br', 0, benchDe(ss[0], 'br'))}</div>`
        + evo(MES.map((_, k) => [ss.reduce((u, x) => u + (x.m[mkOf(k)]?.t || 0), 0), ss.reduce((u, x) => u + refDe(x.m[mkOf(k)]), 0)]));
    } else {
      const s = D.shops.find((x) => x.id === P[1]); if (!s) { F.path = []; draw(); return; }
      crumbs.push([P[0], 1], [s.n, 2]);
      if (P.length === 2) {
        a = shopAgg([s], MS);
        body = tabla(profsDe(s).map(([id, x]) => ({ l: x.nombre, c: x.categoria || '', a: agg(x.rs), go: [s.marca, s.id, id] })), 'Profesional')
          + equipoSalon([s])
          + `<div class="eq-ch">${barras(sumBy([s], 'fam'), 'Servicios por familia', 'fam', tkDe([s]), benchDe(s, 'fam'))}${barras(sumBy([s], 'br'), 'Producto por marca', 'br', 0, benchDe(s, 'br'))}</div>`
          + evo(MES.map((_, k) => [s.m[mkOf(k)]?.t || 0, refDe(s.m[mkOf(k)])]));
      } else {
        const id = P[2];
        const porMes = MES.map((_, k) => D.shops.flatMap((x) => (x.m[mkOf(k)]?.st || []).filter((r) => r.prof_id === id)));
        // MS puede traer el periodo libre por días («R»), que no es un mes: se lee de cada salón, no de porMes.
        const enPer = D.shops.flatMap((x) => MS.flatMap((k) => (x.m[k]?.st || []).filter((r) => r.prof_id === id)));
        a = agg(enPer);
        const una = porMes.flat()[0] || enPer[0]; const nom = una ? una.nombre : 'Profesional'; crumbs.push([nom, 3]);
        const salones = [...new Set(porMes.flat().map((r) => r.salon))];
        const det = F.det[id];
        if (!det) detalleProf(F.anio, id).then((d) => { F.det[id] = d; if (F.path[2] === id) draw(); }).catch(() => { F.det[id] = { des: [], ex: [] }; });
        // Con periodo por días el detalle del estilista es mensual: se toman los meses del periodo y se escalan a lo que facturó en él.
        let dd;
        if (porDias) {
          const ms = mesesDe(dR[0], dR[1]); const tM = ms.reduce((u, k) => u + agg(porMes[+k.slice(5, 7) - 1] && k.slice(0, 4) === String(F.anio) ? porMes[+k.slice(5, 7) - 1] : []).tot, 0); const f = tM > 0 ? a.tot / tM : 0;
          dd = (det?.des || []).filter((r) => ms.includes(r.mes.slice(0, 7))).map((r) => ({ ...r, importe: (+r.importe || 0) * f, importe_py: null, unidades: r.unidades == null ? null : +r.unidades * f }));
        } else dd = (det?.des || []).filter((r) => MS.includes(r.mes.slice(0, 7))); const exOf = (mk2) => (det?.ex || []).filter((r) => r.mes.slice(0, 7) === mk2).map((r) => r.extra).filter(Boolean);
        const suma = (tipo) => { const m = new Map(); for (const r of dd.filter((x) => x.tipo === tipo)) { const k = r.etiqueta; if (!m.has(k)) m.set(k, { l: k, v: 0, py: 0, u: 0, ex: r.extra || {}, ts: 0, mg: 0 }); const o = m.get(k); o.v += +r.importe || 0; o.py += +r.importe_py || 0; o.u += +r.unidades || 0; o.ts += (+r.extra?.pct_tickets || 0) * (+r.unidades || 0); o.mg += (+r.extra?.margen || 0) * (+r.importe || 0); } return [...m.values()].sort((x, y) => y.v - x.v); };
        const uFam = new Map(); for (const o of suma('servicio')) { const k2 = o.ex.familia || ''; uFam.set(k2, (uFam.get(k2) || 0) + o.u); }
        const fam = suma('familia_servicio').map((o) => [o.l, o.v, 0, null, uFam.has(o.l) ? uFam.get(o.l) : null]);
        const brm = new Map(); for (const o of suma('producto')) { const k2 = o.ex.marca || 'Otras'; const z = brm.get(k2) || [k2, 0, 0, null, 0]; z[1] += o.v; z[4] += o.u; brm.set(k2, z); } const brs = [...brm.values()];
        const srv = suma('servicio').slice(0, 12); const prd = suma('producto').slice(0, 10);
        const tTk = enPer.reduce((u, r) => u + (r.tickets || 0), 0);
        const mw = enPer.reduce((u, r) => u + (r.tickets_mujer || 0), 0), hw = enPer.reduce((u, r) => u + (r.tickets_hombre || 0), 0);
        // Día a día del mes elegido (solo con «Mes»)
        let dia = '';
        if (F.per === 'mes') {
          const ex = exOf(mk).map((x) => x.dias).filter(Boolean);
          if (ex.length) {
            const n = Math.max(...ex.map((x) => (x.sv || []).length)); const sv = Array(n).fill(0), pr = Array(n).fill(0), cp = Array(n).fill(0);
            for (const x of ex) for (let i = 0; i < n; i++) { sv[i] += x.sv?.[i] || 0; pr[i] += x.pr?.[i] || 0; cp[i] += x.cp?.[i] || 0; }
            const mx = Math.max(1, ...sv.map((v, i) => v + pr[i]), ...cp);
            dia = `<div class="card"><h3>Día a día · ${MES[mi]} ${F.anio}: servicio (verde), producto (azul) y ${F.anio - 1} (gris)</h3><div class="eq-dd">${sv.map((v, i) => `<div data-tip="${esc(`<b>Día ${i + 1}</b><br><i style='background:#0f766e'></i>Servicio ${eur(v)}<br><i style='background:#2563eb'></i>Producto ${eur(pr[i])}<br>${F.anio - 1}: ${eur(cp[i])}`)}"><i style="height:${(cp[i] / mx * 100).toFixed(1)}%;background:var(--line)"></i><b><i class="pr" style="height:${(pr[i] / mx * 100).toFixed(1)}%"></i><i class="sv" style="height:${(v / mx * 100).toFixed(1)}%"></i></b></div>`).join('')}</div><div class="eq-ddl"><span>1</span><span>${n}</span></div></div>`;
          }
        }
        // Horas del estilista: barra de cada día (turno y ocupadas, como Maxneo) y contador del periodo.
        let horas = '';
        {
          const hT = a.h || 0, hB = a.hb || 0; const hD = Math.max(0, hT - hB);
          let barrasH = '', dias = null;
          if (F.per === 'mes') {
            const ex = exOf(mk).map((x) => x.horas).filter(Boolean);
            if (ex.length) {
              const n = Math.max(...ex.map((x) => (x.sh || []).length)); const sh = Array(n).fill(0), bk = Array(n).fill(0);
              for (const x of ex) for (let i = 0; i < n; i++) { sh[i] += +x.sh?.[i] || 0; bk[i] += +x.bk?.[i] || 0; }
              dias = sh.filter((v) => v > 0).length; const mx = Math.max(1, ...sh, ...bk);
              barrasH = horasDia(sh, bk, +mk.slice(0, 4), +mk.slice(5, 7));
            }
          } else {
            const ser = porMes.map((l) => { const x = agg(l); return [x.h || 0, x.hb || 0]; }); const mx = Math.max(1, ...ser.flat());
            barrasH = `<div class="eq-ev">${ser.map(([v, w], i) => `<div data-tip="${esc(`<b>${MES[i]}</b><br>Trabajadas ${nf(v)} h<br>Ocupadas ${nf(w)} h`)}"><i style="height:${(v / mx * 100).toFixed(1)}%;background:#99d5cc"></i><i style="height:${(w / mx * 100).toFixed(1)}%;background:#0f766e"></i></div>`).join('')}</div><div class="eq-evl">${MES.map((m2) => `<span>${m2}</span>`).join('')}</div>`;
          }
          if (hT || barrasH) {
            const sem = F.per === 'mes' ? new Date(+mk.slice(0, 4), +mk.slice(5, 7), 0).getDate() / 7 : MS.reduce((u, k2) => u + new Date(+k2.slice(0, 4), +k2.slice(5, 7), 0).getDate(), 0) / 7;
            horas = `<div class="card"><h3>Horas · ${perTxt}${F.per === 'mes' ? '' : ' <span class="sub">· trabajadas (claro) y ocupadas (verde)</span>'}</h3>
              <div class="eq-k" style="margin-bottom:8px"><div><div class="t">Trabajadas</div><div class="v">${nf(hT, 1)} h</div><div class="s">${a.hpy ? dv(hT, a.hpy) : ''}</div></div><div><div class="t">Ocupadas</div><div class="v">${nf(hB, 1)} h</div><div class="s">${pct(a.occ)} de ocupación</div></div><div><div class="t">Desocupadas</div><div class="v">${nf(hD, 1)} h</div><div class="s">${a.eh ? '≈ ' + eur(hD * a.eh) + ' sin facturar' : ''}</div></div>${dias != null ? `<div><div class="t">Días trabajados</div><div class="v">${nf(dias)}</div><div class="s">${dias ? nf(hT / dias, 1) + ' h por día' : ''}</div></div>` : ''}<div><div class="t">Horas por semana</div><div class="v">${sem ? nf(hT / sem, 1) : '—'}</div><div class="s">media del periodo</div></div><div><div class="t">Facturación por hora</div><div class="v">${eur(a.eh)}</div><div class="s">${a.ehpy ? dv(a.eh, a.ehpy) : ''}</div></div></div>${barrasH}</div>`;
          }
        }
        const tbl = (list, cab, fila) => list.length ? `<div class="eq-wrap"><table class="eq-t"><thead><tr>${cab}</tr></thead><tbody>${list.map(fila).join('')}</tbody></table></div>` : '';
        body = `<div class="card"><h3>${esc(nom)} · ${esc(una ? una.categoria || '' : '')}</h3><p class="sub">Ha facturado en ${F.anio} en: ${esc(salones.join(', '))}.${tTk ? ` Tickets: ${nf(tTk)} (mujer ${nf(mw)}, hombre ${nf(hw)}).` : ''} ${(() => { const e = exOf(mk).find((x) => x.estrella); return e ? `Producto estrella (${MES[mi]}): ${esc(e.estrella)}.` : ''; })()}</p></div>`
          + `<div class="eq-ch">${barras(fam, `Servicios por familia · ${perTxt}`, 'fam', 0, benchDe(s, 'fam')) || (det ? '<div class="card"><h3>Servicios por familia</h3><p class="sub">Sin detalle de Maxneo para este periodo.</p></div>' : '<div class="card"><p class="sub">Cargando el detalle…</p></div>')}${(brs.length ? barras(brs, `Producto por marca · ${perTxt}`, 'br', 0, benchDe(s, 'br')) : '') || (det ? '<div class="card"><h3>Producto por marca</h3><p class="sub">Sin venta de producto en este periodo.</p></div>' : '')}</div>`
          + horas
          + evo(porMes.map((l) => { const x = agg(l); return [x.tot, x.py]; }), null, String(F.anio - 1))
          + dia
          + (srv.length ? `<h3>Servicios más vendidos · ${perTxt}</h3>` + tbl(srv, `<th class="l">Servicio</th><th>Servicios</th><th>% tickets</th><th>Facturación</th><th>vs ${F.anio - 1}</th><th>Precio medio</th>`, (o) => `<tr><td class="l">${esc(o.l)}<span class="c">${esc(o.ex.familia || '')}</span></td><td>${nf(o.u)}</td><td>${o.u ? nf(o.ts / o.u, 1) + ' %' : '—'}</td><td>${eur(o.v)}</td><td class="${cls(o.v, o.py)}">${vs(o.v, o.py)}</td><td>${o.u ? eur(o.v / o.u) : '—'}</td></tr>`) : '')
          + (prd.length ? `<h3>Productos más vendidos · ${perTxt}</h3>` + tbl(prd, `<th class="l">Producto</th><th>Unidades</th><th>Facturación</th><th>Margen</th>`, (o) => `<tr><td class="l">${esc(o.l)}<span class="c">${esc(o.ex.marca || '')}</span></td><td>${nf(o.u)}</td><td>${eur(o.v)}</td><td>${o.v ? nf(o.mg / o.v, 1) + ' %' : '—'}</td></tr>`) : '')
          + `<h3>Mes a mes</h3><div class="eq-wrap"><table class="eq-t"><thead><tr><th class="l">Mes</th><th>Facturación</th><th>vs ${F.anio - 1}</th><th>Servicios</th><th>Producto</th><th>T. medio</th><th>TM mujer</th><th>TM hombre</th><th title="Tickets con producto">Tk c/ prod.</th><th>Ocup.</th><th>Horas</th><th>€/hora</th><th>Tk/hora</th><th>Tickets</th></tr></thead><tbody>${porMes.map((l, k) => { if (!l.length) return ''; const x = agg(l); return `<tr><td class="l">${MES[k]}</td><td>${eur(x.tot)}</td><td class="${cls(x.tot, x.py)}">${vs(x.tot, x.py)}</td><td>${eur(x.s)}</td><td>${eur(x.p)}</td><td><b>${eur(x.tm)}</b></td><td>${eur(x.tmw)}</td><td>${eur(x.tmh)}</td><td>${pct(x.tpp)}</td><td>${pct(x.occ)}</td><td>${x.h ? nf(x.h) + ' h' : '—'}<span class="c">${x.h ? nf(x.hb) + ' h ocup.' : ''}</span></td><td>${eur(x.eh)}</td><td>${x.tph != null ? nf(x.tph, 2) : '—'}</td><td>${nf(x.tk)}</td></tr>`; }).join('')}</tbody></table></div>`;
      }
    }
    const k = (t, v, s, c = '') => `<div><div class="t">${t}</div><div class="v">${v}</div><div class="s ${c}">${s}</div></div>`;
    // Las cifras de arriba, como en Maxneo: cada una con su variación frente al año anterior.
    // Lo del P&L (Resultados de salones), sin IVA: FTE contratados, ventas por FTE, masa salarial y alquiler con la tasa de esfuerzo.
    const plKpis = (ss) => {
      const r = plAgg(ss, MS); if (!r) return '';
      const b = plAgg(ss, r.ms, 'budget'); const pc = (x, y) => (y ? nf(x / y * 100, 1) + ' %' : '—');
      // Diferencia en puntos frente al budget; en costes (menos), estar por debajo es bueno.
      const ppB = (x, y, menos) => (!isFinite(x) || !isFinite(y) ? '' : `<span class="${(menos ? x <= y : x >= y) ? 'eq-ok' : 'eq-bad'}">${x >= y ? '↑' : '↓'} ${nf(Math.abs(x - y) * 100, 1)} pp</span> vs`);
      const vsB = (x, y, menos) => (b && y ? `<span class="${(menos ? x <= y : x >= y) ? 'eq-ok' : 'eq-bad'}">${vs(x, y)}</span> vs budget` : '');
      const mTxt = r.ult ? `dato de ${MES[+r.ult.slice(5, 7) - 1]} ${r.ult.slice(0, 4)}` : (r.n > 1 ? `${r.n} meses` : MES[+r.ms[0].slice(5, 7) - 1] + ' ' + r.ms[0].slice(0, 4));
      const vF = r.fte ? r.v / r.n / r.fte : null, vFb = b?.fte ? b.v / b.n / b.fte : null;
      return `<h3 class="eq-plh">Cuenta del salón <span class="sub">· P&amp;L, sin IVA · ${esc(mTxt)}</span></h3><div class="eq-k">`
        + k('Ventas P&amp;L', eur(r.v), vsB(r.v, b?.v))
        + k('FTE contratados', r.fte ? nf(r.fte, 1) : '—', (b?.fte ? `budget ${nf(b.fte, 1)} · ` : '') + 'a jornada completa')
        + k('Ventas por FTE', vF != null ? eur(vF) : '—', (vFb ? `<span class="${vF >= vFb ? 'eq-ok' : 'eq-bad'}">${vs(vF, vFb)}</span> vs budget (${eur(vFb)}) · ` : '') + 'al mes')
        + k('Masa salarial', pc(r.masa, r.v), `${eur(r.masa)}${b?.v ? `<br>${ppB(r.masa / r.v, b.masa / b.v, true)} budget ${pc(b.masa, b.v)}` : ''}`)
        + k('Tasa de esfuerzo', pc(r.alq, r.v), `alquiler ${eur(r.alq)}${r.n > 1 ? ` (${eur(r.alq / r.n)} al mes)` : ''}${b?.v ? `<br>${ppB(r.alq / r.v, b.alq / b.v, true)} budget ${pc(b.alq, b.v)}` : ''}`)
        + `</div>`;
    };
    // % del equipo con comisión de servicios. Mes cerrado: quién la cobró según su sistema (con la venta de su ficha si la hay).
    // Mes en curso: quién ya está en comisión con lo que lleva y quién lo estará a fin de mes si sigue a su ritmo.
    const comBlock = (ss, nivel) => {
      if (!isAdmin()) return '';
      if (F.comY !== F.anio) { F.com = null; F.comY = F.anio; }
      if (!F.com) { F.com = 'cargando'; cargarCom().then((d) => { F.com = d; draw(); }).catch(() => { F.com = 'error'; }); }
      if (typeof F.com === 'string') return F.com === 'error' ? '' : '<p class="sub">Cargando comisiones del equipo…</p>';
      const K = F.com; const hoyM = new Date().toLocaleDateString('sv-SE').slice(0, 7); const curso = mk === hoyM;
      const cargaDe = (pid) => D.cargas.find((c) => (pid.startsWith('dn-') ? c.fuente === 'dunasoft' : pid.startsWith('sq-') ? c.fuente === 'square' : c.fuente === 'maxneo_panel'));
      const filas = []; let sinSis = 0;
      for (const s of ss) {
        const porT = new Map();
        for (const r of s.m[mk]?.st || []) { const t = K.porProf.get(r.prof_id); if (!t) continue; const o = porT.get(t.id) || { t, s: 0, p: 0, hasta: null }; o.s += +r.servicios || 0; o.p += +r.productos || 0; const h = hastaDeCarga(cargaDe(r.prof_id)); if (h && (!o.hasta || h < o.hasta)) o.hasta = h; porT.set(t.id, o); }
        for (const o of porT.values()) {
          const p = K.sis.get(o.t.sistema_id); if (!p) { if (o.s > 0) sinSis++; continue; }
          if (curso) {
            const r = prevision(p, o.s, o.p, { mes: mk, hasta: o.hasta || new Date(Date.now() - 864e5).toISOString().slice(0, 10), inci: K.inci.filter((i) => i.trabajador_id === o.t.id) });
            filas.push({ s, t: o.t, serv: o.s, ya: cobraServicios(r.generado), prev: cobraServicios(r.prevision), gen: r.generado, pr: r.prevision, sig: r.siguiente });
          } else {
            const c = K.cm.get(`${o.t.id}|${mk}`); const sv = c ? +c.servicios : o.s, pv = c ? +c.productos : o.p;
            const r = calcularSistema(p, sv, pv, { mes: mk, variante: c?.variante || null, marcas: c?.marcas || null });
            filas.push({ s, t: o.t, serv: sv, ya: cobraServicios(r), prev: cobraServicios(r), gen: r });
          }
        }
      }
      if (!filas.length) return sinSis ? `<h3 class="eq-plh">Comisiones del equipo</h3><p class="sub">${sinSis} estilistas con venta, ninguno con sistema de comisión comprobado todavía.</p>` : '';
      const pc = (n, d) => (d ? nf(n / d * 100, 0) + ' %' : '—');
      const resumen = (fs) => ({ n: fs.length, ya: fs.filter((f) => f.ya).length, prev: fs.filter((f) => f.prev).length });
      const R0 = resumen(filas);
      const k2 = (t, v, sub) => `<div><div class="t">${t}</div><div class="v">${v}</div><div class="s">${sub}</div></div>`;
      const kp = curso ? k2('Ya en comisión de servicios', pc(R0.ya, R0.n), `${R0.ya} de ${R0.n} estilistas con lo que llevan`) + k2('Previsión a fin de mes', pc(R0.prev, R0.n), `${R0.prev} de ${R0.n} si siguen a su ritmo`)
        : k2('Cobraron comisión de servicios', pc(R0.ya, R0.n), `${R0.ya} de ${R0.n} estilistas`);
      // Desglose: por área manager (red), por salón (área manager o marca) o estilista a estilista (salón).
      let tab = '';
      if (nivel === 'salon') {
        const fs = filas.slice().sort((x, y) => y.serv - x.serv);
        tab = `<div class="eq-wrap"><table class="eq-t"><thead><tr><th class="l">Estilista</th><th>Servicios${curso ? ' hasta hoy' : ''}</th><th>Com. servicios${curso ? ' hoy' : ''}</th>${curso ? '<th>Previsión com. servicios</th><th class="l">Siguiente tramo</th>' : ''}</tr></thead><tbody>${fs.map((f) => `<tr><td class="l">${esc(f.t.nombre)}</td><td>${eur(f.serv)}</td><td class="${f.ya ? 'eq-ok' : ''}">${eur(f.gen.servicios + f.gen.bono)}</td>${curso ? `<td class="${f.prev ? 'eq-ok' : 'eq-bad'}">${eur(f.pr.servicios + f.pr.bono)}</td><td class="l">${f.sig ? `${nf(f.sig.pct, 1)} %: le faltan ${eur(f.sig.faltan)}` : '—'}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
      } else {
        const g = new Map(); for (const f of filas) { const key = nivel === 'red' ? f.s.am : f.s.n; if (!g.has(key)) g.set(key, []); g.get(key).push(f); }
        const ls = [...g.entries()].map(([l, fs]) => [l, resumen(fs)]).sort((x, y) => y[1].ya / y[1].n - x[1].ya / x[1].n);
        tab = `<div class="eq-wrap"><table class="eq-t"><thead><tr><th class="l">${nivel === 'red' ? 'Área manager' : 'Salón'}</th><th>Estilistas con sistema</th><th>${curso ? 'Ya en comisión' : 'Cobraron comisión'}</th>${curso ? '<th>Previsión fin de mes</th>' : ''}</tr></thead><tbody>${ls.map(([l, r]) => `<tr><td class="l">${esc(l)}</td><td>${r.n}</td><td>${pc(r.ya, r.n)} <span class="c">${r.ya}</span></td>${curso ? `<td>${pc(r.prev, r.n)} <span class="c">${r.prev}</span></td>` : ''}</tr>`).join('')}</tbody></table></div>`;
      }
      return `<h3 class="eq-plh">Comisiones del equipo <span class="sub">· ${curso ? 'mes en curso' : 'mes cerrado'} · solo estilistas con sistema de comisión comprobado${sinSis ? ` (faltan ${sinSis} sin sistema)` : ''}</span></h3><div class="eq-k">${kp}</div>${tab}`;
    };
    const kpis = (a, prof) => {
      const tkT = (a.tw || 0) + (a.tmn || 0) + (a.tx || 0);
      // Orden pedido por Jaime: facturación, servicios, producto, ticket medio (global, mujer, hombre), tickets con producto, facturación por FTE; luego el resto.
      return k('Facturación', eur(a.tot), a.ref != null && REF !== 'py' ? (a.ref ? `<span class="${cls(a.tot, a.ref)}">${vs(a.tot, a.ref)}</span> vs ${esc(refTxt)} (${eur(a.ref)})` : `Sin ${esc(refTxt.toLowerCase())} de este periodo`) : dv(a.tot, a.py))
        + k('Servicios', eur(a.s), dv(a.s, a.spy) + (a.s + a.p ? `<br>Peso <b>${nf(a.s / (a.s + a.p) * 100, 1)} %</b>` : ''))
        + k('Producto', eur(a.p), dv(a.p, a.ppy) + (a.s + a.p ? `<br>Peso <b>${nf(a.p / (a.s + a.p) * 100, 1)} %</b>` : ''))
        + k('Ticket medio', eur(a.tm), dv(a.tm || 0, a.tmpy))
        + k('T. medio mujer', eur(a.tmw), a.tw && tkT ? `${nf(a.tw)} tickets · ${nf(a.tw / tkT * 100, 0)} %` : '')
        + k('T. medio hombre', eur(a.tmh), a.tmn && tkT ? `${nf(a.tmn)} tickets · ${nf(a.tmn / tkT * 100, 0)} %` : '')
        + k('Tk c/ producto', pct(a.tpp), [a.up ? nf(a.up) + ' uds' : '', dpp(a.tpp, a.tppy)].filter(Boolean).join(' · '))
        + (prof ? '' : k('Fact. / FTE', a.vfte != null ? eur(a.vfte) : '—', a.fte ? `${porDias ? 'en el periodo' : 'al mes'} · ${nf(a.fte, 1)} FTE${a.fteUlt ? ` (${MES[+a.fteUlt.slice(5, 7) - 1]})` : ''}` : 'sin FTE en el P&amp;L'))
        + k('Ocupación', pct(a.occ), dpp(a.occ, a.occpy) || (a.h ? `${nf(a.hb)} h de ${nf(a.h)} h` : ''))
        + k('Horas trab.', a.h ? nf(a.h) + ' h' : '—', a.h ? `ocupadas ${nf(a.hb)} h · libres ${nf(Math.max(0, a.h - a.hb))} h` : '')
        + k('€ / hora', eur(a.eh), dv(a.eh || 0, a.ehpy))
        + k('Tickets / hora', a.tph != null ? nf(a.tph, 2) : '—', a.tphpy ? `<span class="${cls(a.tph, a.tphpy)}">${vs(a.tph, a.tphpy)}</span> vs ${F.anio - 1}` : '')
        + k('Tickets', nf(a.tk), dv(a.tk, a.tkpy) + (a.tx ? `<br>sin sexo ${nf(a.tx)}` : ''))
        + (prof ? '' : k('Profesionales', nf(a.n), 'con venta'));
    };
    const carga = D.cargas.find((c) => c.fuente !== 'maxneo_franquicias') || D.cargas[0];
    const fichaLocal = F.path.length === 2 ? (D.shops.find((x) => x.id === F.path[1])?.local_id || null) : null;
    el.innerHTML = `<div class="page eq-dash">${C.headHtml('Dashboard de salones', `Datos de Maxneo, importes con IVA · ${perTxt}${carga ? ` · cargado el ${C.fmtD(carga.created_at.slice(0, 10))}` : ''}`)}
      ${tabsH}
      <div class="eq-bar">
        ${amSel}${periSel}${salonTag}
        <label>Periodo<select class="input" id="eq-per"><optgroup label="Días comparables">${DPER.map(([k2, l2]) => `<option value="${k2}" ${F.per === k2 ? 'selected' : ''}>${l2}</option>`).join('')}</optgroup><optgroup label="Meses cerrados"><option value="mes" ${F.per === 'mes' ? 'selected' : ''}>Solo el mes</option><option value="ytd" ${F.per === 'ytd' ? 'selected' : ''}>Acumulado del año</option></optgroup></select></label>
        ${porDias ? (F.per === 'd_rango' ? `<label>Desde<input type="date" class="input" id="eq-d0" value="${dR[0]}"></label><label>Hasta<input type="date" class="input" id="eq-d1" value="${dR[1]}"></label>` : '')
          + `<label>Comparar con<select class="input" id="eq-dcmp">${DCMP.map(([k2, l2]) => `<option value="${k2}" ${F.dcmp === k2 ? 'selected' : ''}>${l2}</option>`).join('')}</select></label>`
          : `<label>${F.per === 'ytd' ? 'Hasta' : 'Mes'}<select class="input" id="eq-mes">${D.meses.map((m) => `<option value="${m}" ${m === mk ? 'selected' : ''}>${MES[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}</option>`).join('')}</select></label>${refSel}`}
        ${opcCmp.length ? `<label>Línea de media<select class="input" id="eq-cmp">${opcCmp.map(([k2, l2]) => `<option value="${k2}" ${k2 === cmpK ? 'selected' : ''}>${l2}</option>`).join('')}</select></label>` : ''}
        <span class="eq-ley"><i class="sv"></i> Servicio <i class="pr"></i> Producto${opcCmp.length && cmpK ? ' <b class="mk-l"></b> Media' : ''}</span>
      </div>
      ${porDias ? `<div class="eq-rango"><span><b>${esc(fRango(dR[0], dR[1]))}</b> (${nDias(dR[0], dR[1])} ${nDias(dR[0], dR[1]) === 1 ? 'día' : 'días'})</span>${dC ? `<span>frente a <b>${esc(fRango(dC[0], dC[1]))}</b></span><span class="sub">${F.dcmp === 'py7' || F.dcmp === 'ant' ? 'mismos días de la semana' : 'mismas fechas'}</span>` : '<span class="sub">sin comparación</span>'}${F._dOk ? '' : '<span class="sub">· leyendo la venta diaria…</span>'}</div>${diaFalta ? `<div class="eq-aviso"><b>Cifras incompletas.</b> ${esc(diaFalta)} Hasta que esté cargada, usa «Meses cerrados» en Periodo.</div>` : ''}` : ''}
      <nav class="eq-crumbs">${crumbs.map(([l, d], i) => i === crumbs.length - 1 ? `<b>${esc(l)}</b>` : `<button data-d="${d}">${esc(l)}</button> ›`).join(' ')}${fichaLocal ? `<span style="margin-left:auto"><button id="eq-flocal">Ficha del local ›</button></span>` : ''}</nav>
      <div class="eq-k">${kpis(a, P.length >= 3)}</div>
      ${P.length >= 3 ? '' : plKpis(P.length === 0 ? S : P.length === 1 ? S.filter((s) => s.marca === P[0]) : S.filter((s) => s.id === P[1]))}
      ${P.length >= 3 || F.per === 'ytd' || porDias ? '' : comBlock(P.length === 0 ? S : P.length === 1 ? S.filter((s) => s.marca === P[0]) : S.filter((s) => s.id === P[1]), P.length === 2 ? 'salon' : P.length === 0 && !F.am ? 'red' : 'salones')}
      ${body}</div>`;
    C.bindMenu?.(el);
    bindTips(el);
    bindTabs();
    el.querySelectorAll('.eq-agr').forEach((x) => x.addEventListener('change', () => { F.agr = x.value; draw(); }));
    el.querySelectorAll('.eq-modo').forEach((x) => x.addEventListener('change', () => { F.modo[x.dataset.k] = x.value; draw(); }));
    el.querySelector('#eq-cmp')?.addEventListener('change', (e) => { F.cmp = e.target.value; draw(); });
    el.querySelector('#eq-per').addEventListener('change', (e) => { F.per = e.target.value; draw(); });
    el.querySelector('#eq-mes')?.addEventListener('change', (e) => { F.mes = e.target.value; draw(); });
    el.querySelector('#eq-dcmp')?.addEventListener('change', (e) => { F.dcmp = e.target.value; draw(); });
    el.querySelector('#eq-d0')?.addEventListener('change', (e) => { F.d0 = e.target.value; draw(); });
    el.querySelector('#eq-d1')?.addEventListener('change', (e) => { F.d1 = e.target.value; draw(); });
    const ponAm = (m) => { F.am = m; F.path = []; if (F.rk) { F.rk.salon = ''; for (const t of ['producto', 'servicio']) F.rk[t].path = []; } };
    el.querySelectorAll('.eq-crumbs button[data-d]').forEach((b) => b.addEventListener('click', () => { eqApilar(F); if (b.dataset.d === 'red') ponAm(''); else F.path = F.path.slice(0, +b.dataset.d); draw(); }));
    el.querySelector('#eq-flocal')?.addEventListener('click', () => { location.hash = 'local-' + fichaLocal; });
    el.querySelectorAll('tr[data-prof]').forEach((tr) => tr.addEventListener('click', () => { if (F.path.length < 2) return; eqApilar(F); F.path = [F.path[0], F.path[1], tr.dataset.prof]; draw(); window.scrollTo(0, 0); }));
    const open = (tr) => { const r = rows[+tr.dataset.i]; if (r) { eqApilar(F); if (r.am != null) ponAm(r.am); else F.path = r.go; draw(); window.scrollTo(0, 0); } };
    el.querySelectorAll('tr[data-i]').forEach((tr) => { tr.addEventListener('click', () => open(tr)); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(tr); }); });
    if (F.path.length === 3) enlaceTrabajador(el, F.path[2]);
  };
  // Estilista › su ficha de Trabajadores (nóminas, comisiones, incidencias). Se casa por el código del TPV
  // (Dunasoft: prof_id «dn-centro-código» ↔ trabajadores.codigos_tpv). Solo admin: las nóminas son suyas.
  const enlaceTrabajador = async (root, profId) => {
    if (!isAdmin()) return;
    const m = /^dn-(\d+)-(.+)$/.exec(profId || '');
    F.trab ||= {};
    if (!(profId in F.trab)) {
      // Por el código del TPV: Canarias (Dunasoft) centro + código; Maxneo centro «maxneo» + id del profesional.
      const cod = m ? { centro: m[1], codigo: m[2] } : { centro: 'maxneo', codigo: String(profId) };
      const { data } = await C.sb.from('trabajadores').select('id').eq('company_id', EMPRESA()).contains('codigos_tpv', JSON.stringify([cod])).limit(1);
      F.trab[profId] = data?.[0]?.id || null;
    }
    const tid = F.trab[profId]; const nav = root.querySelector('.eq-crumbs');
    if (!nav || F.path[2] !== profId || nav.querySelector('.eq-ftrab')) return;
    const b = document.createElement('button'); b.className = 'eq-ftrab'; b.style.marginLeft = 'auto'; b.textContent = 'Ficha del trabajador ›';
    if (!tid) { b.disabled = true; b.style.cursor = 'default'; b.style.color = 'var(--muted)'; b.style.textDecoration = 'none'; b.textContent = 'Sin ficha de trabajador'; b.title = 'Todavía no tiene ficha en Trabajadores'; nav.appendChild(b); return; }
    b.addEventListener('click', () => { C.S.trF = { ...(C.S.trF || {}), sel: tid, vista: null, volver: location.hash }; location.hash = 'trabajadores-' + sid; });
    nav.appendChild(b);
  };
  eqVolver = (o) => { F.tab = o.tab; F.am = o.am; F.path = o.path; if (F.rk && o.rs != null) F.rk.salon = o.rs; draw(); window.scrollTo(0, o.y || 0); };
  draw();
  // Pintado con la copia del navegador: se leen los datos frescos por detrás y se vuelve a pintar (mismo sitio y filtros).
  if (refrescar) leerFresco(F.anio).then(() => { if (!el.isConnected || C.S.eqF !== F) return; F._dKey = ''; const y = window.scrollY; renderDashboard(el, sid, ctx).then(() => window.scrollTo(0, y)); }).catch(() => {});
}

/* Horas día a día del estilista: cada día una cápsula con el turno (claro) y lo ocupado (verde) por dentro,
   rejilla de horas a la izquierda, número y letra del día debajo; fines de semana sombreados, días libres con un punto. */
const DSEM = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
function horasDia(sh, bk, y, m) {
  const n = sh.length; const top = Math.max(8, Math.ceil(Math.max(...sh, ...bk) / 4) * 4); const H = 120;
  const ticks = []; for (let t = 0; t <= top; t += 4) ticks.push(t);
  const cols = sh.map((v, i) => {
    const w = new Date(y, m - 1, i + 1).getDay(); const fin = w === 0 || w === 6; const b = Math.min(bk[i] || 0, v || bk[i] || 0);
    const pc = v ? Math.round(b / v * 100) : 0;
    const tip = `<b>${['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][w]} ${i + 1}</b><br>` + (v ? `Turno ${nf(v, 1)} h<br>Ocupadas ${nf(b, 1)} h · ${pc} %` : 'Libre');
    return `<div class="hh-c${fin ? ' fin' : ''}" data-tip="${esc(tip)}">${v ? `<span class="hh-t" style="height:${(v / top * H).toFixed(1)}px"><span class="hh-b" style="height:${(v ? b / v * 100 : 0).toFixed(1)}%"></span></span>` : '<span class="hh-off"></span>'}</div>`;
  }).join('');
  const labs = sh.map((_, i) => { const w = new Date(y, m - 1, i + 1).getDay(); return `<div class="${w === 0 || w === 6 ? 'fin' : ''}"><b>${i + 1}</b><span>${DSEM[w]}</span></div>`; }).join('');
  return `<div class="hh"><div class="hh-y">${ticks.map((t) => `<span style="bottom:${(t / top * H).toFixed(1)}px">${t} h</span>`).join('')}</div>
    <div class="hh-p"><div class="hh-g">${ticks.map((t) => `<i style="bottom:${(t / top * H).toFixed(1)}px"></i>`).join('')}</div><div class="hh-cols" style="grid-template-columns:repeat(${n},minmax(0,1fr))">${cols}</div>
    <div class="hh-x" style="grid-template-columns:repeat(${n},minmax(0,1fr))">${labs}</div></div></div>
    <div class="hh-ley"><span><i class="b"></i>Ocupadas</span><span><i class="t"></i>Turno sin ocupar</span><span><i class="o"></i>Libre</span></div>`;
}

/* ---------- carga (solo admin) ---------- */
// Convierte el JSON leído del panel de Maxneo ({ shops, data: { 'shop|AAAA-MM|tab.cell': {...} } }) en filas.
export function filasDesdePanel(d) {
  const D = d.data || {}; const DET = d.detalle || {}; const RKG = d.ranking || {}; const EQS = d.equipo || {}; const shops = new Map((d.shops || []).filter((s) => !s.isFranchise).map((s) => [String(s.id), s]));
  const salones = [], profesionales = [], desgloses = []; const meses = new Set();
  for (const key of Object.keys(D)) {
    const [sid, mk, cell] = key.split('|'); if (cell !== 'sales.revenue' || !shops.has(sid)) continue;
    const s = shops.get(sid); const g = (c) => D[`${sid}|${mk}|${c}`]; const mes = mk + '-01';
    const it = g('sales.revenue').items?.[0] || {}; const tk = g('sales.tickets')?.items?.[0] || {};
    const perf = (g('team.performance')?.rows || []).filter((r) => r.cur?.amount);
    if (!it.value && !perf.length) continue;
    meses.add(mes);
    const nt = g('sales.revenue').items?.[1] || {};
    salones.push({ mx_shop: sid, salon: (s.name || '').trim(), marca: s.brandName, cluster: s.clusterName || null, mes, facturacion: it.value, facturacion_py: it.compare?.value ?? null, facturacion_neta: nt.value ?? null, facturacion_neta_py: nt.compare?.value ?? null, tickets: tk.value ?? null, tickets_py: tk.compare?.value ?? null, extra: EQS[`${sid}|${mk}`] || null });
    const tp = new Map((g('team.products')?.rows || []).map((r) => [String(r.id), r]));
    const eje = new Map((g('services.families')?.rows || []).map((f) => [f.label, f.axis || null]));
    for (const r of perf) {
      const id = String(r.id); const c = r.cur, p = r.cmp || {}; const t = tp.get(id) || {}; const x = DET[`${sid}|${mk}|${id}`];
      profesionales.push({ mx_shop: sid, mes, prof_id: id, nombre: r.name, categoria: r.category, servicios: c.services, productos: c.products, total_py: p.amount ?? null,
        ocupacion: c.occupancy, horas: c.hours, tickets: c.tickets, servicios_py: p.services ?? null, productos_py: p.products ?? null, ocupacion_py: p.occupancy ?? null,
        horas_ocupadas: c.bookedHours ?? null, horas_py: p.hours ?? null, horas_ocupadas_py: p.bookedHours ?? null, tickets_py: p.tickets ?? null,
        tickets_producto: t.productTickets ?? null, unidades_producto: t.units ?? null, tickets_mujer: c.ticketsWomen ?? null, tickets_hombre: c.ticketsMen ?? null,
        extra: { ...(x ? { dias: x.d, horas: x.t } : {}), estrella: t.star?.label || null, tm_m: c.avgWomen ?? null, tm_h: c.avgMen ?? null, tk_x: c.ticketsUnknown ?? null, tm_m_py: p.avgWomen ?? null, tm_h_py: p.avgMen ?? null, tph: c.ticketsPerHour ?? null } });
      if (!x) continue;
      for (const [l, v] of x.f || []) desgloses.push({ mx_shop: sid, mes, prof_id: id, tipo: 'familia_servicio', etiqueta: l, importe: v, importe_py: null, unidades: null, extra: { eje: eje.get(l) || null } });
      for (const [l, fam, u, v, ts, upy, vpy] of x.s || []) desgloses.push({ mx_shop: sid, mes, prof_id: id, tipo: 'servicio', etiqueta: l, importe: v, importe_py: vpy, unidades: u, extra: { familia: fam, pct_tickets: ts, unidades_py: upy } });
      for (const [l, marca, u, v, mg, vpy] of x.p || []) desgloses.push({ mx_shop: sid, mes, prof_id: id, tipo: 'producto', etiqueta: l, importe: v, importe_py: vpy, unidades: u, extra: { marca, margen: mg } });
    }
    for (const f of g('services.families')?.rows || []) desgloses.push({ mx_shop: sid, mes, tipo: 'familia_servicio', etiqueta: f.label, importe: f.revenue, importe_py: f.compare ?? null, unidades: f.units ?? null, extra: { eje: f.axis || null, tickets: f.tickets ?? null, pct_tickets: f.ticketShare ?? null, pct_tickets_py: f.compareTicketShare ?? null, ticket_medio: f.ticketAvg ?? null } });
    // Ranking completo de productos y servicios del salón (Maxneo › Productos/Servicios › Ranking)
    const rk = RKG[`${sid}|${mk}`];
    for (const [l, marca, familia, u, v, mg, vpy] of rk?.p || []) desgloses.push({ mx_shop: sid, mes, tipo: 'producto', etiqueta: l, importe: v, importe_py: vpy ?? null, unidades: u, extra: { marca, familia, margen: mg } });
    for (const [l, familia, u, v, tks, ts, vpy, upy, min] of rk?.s || []) desgloses.push({ mx_shop: sid, mes, tipo: 'servicio', etiqueta: l, importe: v, importe_py: vpy ?? null, unidades: u, extra: { familia, eje: eje.get(familia) || null, tickets: tks, pct_tickets: ts, unidades_py: upy, minutos: min } });
    for (const b of g('products.groups')?.views?.[0]?.rows || []) desgloses.push({ mx_shop: sid, mes, tipo: 'marca_producto', etiqueta: b.label, importe: b.revenue, importe_py: b.kpi?.compare?.value ?? null, unidades: b.units ?? null });
  }
  // Una fila por salón, mes, tipo, profesional y etiqueta (Maxneo a veces repite un nombre): se suman.
  const dm = new Map();
  for (const r of desgloses) {
    const k = [r.mx_shop, r.mes, r.tipo, r.prof_id || '', r.etiqueta].join('|'); const o = dm.get(k);
    if (!o) { dm.set(k, r); continue; }
    o.importe = (+o.importe || 0) + (+r.importe || 0); if (r.importe_py != null) o.importe_py = (+o.importe_py || 0) + (+r.importe_py || 0);
    if (r.unidades != null) o.unidades = (+o.unidades || 0) + (+r.unidades || 0);
  }
  const ms = [...meses].sort();
  return { salones, profesionales, desgloses: [...dm.values()], desde: ms[0], hasta: ms.length ? new Date(+ms[ms.length - 1].slice(0, 4), +ms[ms.length - 1].slice(5, 7), 0).toLocaleDateString('sv-SE') : null };
}

export async function renderCarga(el, sid, ctx) {
  C = ctx || C; css();
  if (!isAdmin()) { el.innerHTML = `<div class="page">${C.headHtml('Carga de Maxneo', '')}<div class="card"><div class="empty">Solo Jaime carga los datos de Maxneo.</div></div></div>`; return; }
  const [cg, sl] = await Promise.all([
    C.sb.from('equipo_cargas').select('*').eq('company_id', EMPRESA()).order('created_at', { ascending: false }).limit(10),
    C.sb.from('equipo_salon_mes').select('mx_shop,salon').eq('company_id', EMPRESA()).is('local_id', null).limit(2000),
  ]);
  const cargas = cg.data || []; const sin = [...new Map((sl.data || []).map((r) => [r.mx_shop, r])).values()];
  el.innerHTML = `<div class="page">${C.headHtml('Carga de Maxneo · equipo de salones', 'Sube el archivo que se saca de Maxneo › Estadísticas › Análisis de salones: facturación por salón y profesional, familias de servicio y marcas de producto y, si lo trae, el detalle de cada estilista. También el de productos y margen del año anterior (maxneo-margen-2025.json).', '<button class="btn" id="eq-godash">Ver el equipo</button>')}
    <label class="eq-drop"><input type="file" id="eq-file" accept=".json" hidden><b>Elegir el archivo de Maxneo</b><br><span class="sub">Por ejemplo maxneo-propios-2026.json</span></label>
    <div id="eq-msg" style="margin-top:10px"></div>
    ${sin.length ? `<div class="card" style="margin-top:10px"><h3>Salones de Maxneo sin local (${sin.length})</h3><p class="sub">Añade en la ficha del local el código «Maxneo» con este número y se casará en la próxima carga.</p>${sin.map((r) => `<div class="sub">${esc(r.salon || '')} · Maxneo ${esc(r.mx_shop)}</div>`).join('')}</div>` : ''}
    ${cargas.length ? `<div class="card" style="margin-top:10px"><h3>Cargas</h3>${cargas.map((c) => `<div class="sub">${C.fmtD(c.created_at.slice(0, 10))} · ${esc(c.archivo || '')} · ${c.desde ? esc(c.desde) + ' a ' + esc(c.hasta || '') : ''} · ${c.n_salones || 0} salones · ${c.sin_local || 0} sin local</div>`).join('')}</div>` : ''}
  </div>`;
  C.bindMenu?.(el);
  el.querySelector('#eq-godash').onclick = () => { location.hash = 'equipo-propios'; };
  el.querySelector('#eq-file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; const msg = el.querySelector('#eq-msg');
    try {
      msg.innerHTML = '<div class="card">Leyendo el archivo…</div>';
      const J = JSON.parse(await f.text());
      // Productos del año anterior con su margen (maxneo-margen-AAAA.json: { shops, rows: { 'shop|MM': [[producto, marca, familia, uds, venta, margen], ...] } })
      if (J.rows && !J.data) {
        const anio = (f.name.match(/20\d\d/) || [])[0]; if (!anio) throw new Error('El nombre del archivo debe llevar el año, por ejemplo maxneo-margen-2025.json');
        const fl = []; for (const [k, rs] of Object.entries(J.rows)) { const [sh, mm] = k.split('|'); for (const r of rs || []) fl.push([sh, `${anio}-${mm}-01`, ...r]); }
        let n = 0;
        for (let i = 0; i < fl.length; i += 2000) {
          const { error } = await C.sb.rpc('equipo_cargar_py', { p: { nuevo: i === 0, filas: fl.slice(i, i + 2000) } }); if (error) throw error;
          n += Math.min(2000, fl.length - i); msg.innerHTML = `<div class="card">Guardando… ${nf(n)} de ${nf(fl.length)} productos</div>`;
        }
        msg.innerHTML = '<div class="card">Casando el margen con los productos de este año…</div>';
        const r2 = await C.sb.rpc('equipo_margen_py');
        C.toast?.(`Cargados ${nf(fl.length)} productos de ${anio}${r2.error ? '' : ` · ${nf(r2.data || 0)} casados`}`);
        msg.innerHTML = `<div class="card">Cargados ${nf(fl.length)} productos de ${anio}.${r2.error ? ' El cruce del margen tarda: se termina aparte.' : ` Margen del año anterior en ${nf(r2.data || 0)} filas.`}</div>`;
        return;
      }
      // Venta diaria por salón y profesional (maxneo-venta-dia-*.json: { fuente, filas: [{ fecha, mx_shop, prof_id, nombre, servicios, … }] })
      if (Array.isArray(J.venta_dia)) {
        const fl = J.venta_dia; let n = 0;
        for (let i = 0; i < fl.length; i += 1500) {
          const { error } = await C.sb.rpc('equipo_cargar_dia', { p: { fuente: J.fuente || 'maxneo_historico', filas: fl.slice(i, i + 1500) } }); if (error) throw error;
          n += Math.min(1500, fl.length - i); msg.innerHTML = `<div class="card">Guardando la venta diaria… ${nf(n)} de ${nf(fl.length)} filas</div>`;
        }
        C.toast?.(`Cargadas ${nf(fl.length)} filas de venta diaria`);
        msg.innerHTML = `<div class="card">Cargadas ${nf(fl.length)} filas de venta diaria (${esc(J.desde || '')} – ${esc(J.hasta || '')}).</div>`;
        return;
      }
      const R = filasDesdePanel(J);
      if (!R.salones.length) throw new Error('El archivo no trae datos de salones propios');
      let carga = null; let n = 0;
      // Lotes pequeños y, si la base corta por tiempo (8 s), se reintenta con la mitad.
      const lotes = [['salones', R.salones, 250], ['profesionales', R.profesionales, 300], ['desgloses', R.desgloses, 1000]];
      const total = R.salones.length + R.profesionales.length + R.desgloses.length;
      const enviar = async (k, trozo) => {
        const p = { fuente: 'maxneo_panel', archivo: f.name, desde: R.desde, hasta: R.hasta, carga, [k]: trozo };
        const { data, error } = await C.sb.rpc('equipo_cargar', { p });
        if (error) {
          if (trozo.length > 25 && /timeout|57014|canceling/i.test(error.message + ' ' + (error.code || ''))) {
            const m = Math.ceil(trozo.length / 2); await enviar(k, trozo.slice(0, m)); await enviar(k, trozo.slice(m)); return;
          }
          throw error;
        }
        carga = data.carga;
        if (k === 'salones') { const r2 = await C.sb.rpc('equipo_cargar_neto', { p: { salones: trozo } }); if (r2.error) throw r2.error; }
        n += trozo.length;
        msg.innerHTML = `<div class="card">Guardando… ${nf(n)} de ${nf(total)} filas</div>`;
      };
      for (const [k, arr, tam] of lotes) {
        for (let i = 0; i < arr.length; i += tam) await enviar(k, arr.slice(i, i + tam));
      }
      C.toast?.(`Cargado: ${R.salones.length} salón-mes, ${R.profesionales.length} filas de profesionales`);
      renderCarga(el, sid, C);
    } catch (err) { msg.innerHTML = `<div class="card"><h3>No se ha podido cargar</h3><p class="sub">${esc(err.message || String(err))}</p></div>`; }
  };
}
