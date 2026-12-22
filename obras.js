/* Synqalia · Works
   Tres tableros con la misma estructura (Obras, Mantenimiento y Clima): Nueva, Pendiente, En proceso, Estancado
   y un grupo «Finalizado AAAA» por año, que se queda en el mismo tablero como histórico.
   La aprobación va en la ficha (no es una fase) y la decide un administrador en el servidor (obra_decidir).
   Cada ficha lleva sus presupuestos y facturas de proveedor: validar, enviar a financiero, pagada y reclamaciones.
   Presupuesto anual por salón propio (salones, obras_presupuestos, obras_partidas) y foto del cierre de cada año. */

let C;
const DAY = 86400000;
const PARTIDAS = [['reforma', 'Reforma / refresh'], ['clima', 'Clima'], ['imagen', 'Imagen / rótulo'], ['mantenimiento', 'Mantenimiento'], ['cierre', 'Cierres']];
const ABIERTOS = ['nueva', 'pendiente', 'en_proceso', 'estancado'];
const SITU = { abierto: 'Abierto', cierra: 'Cierra', franquicia: 'Pasa a franquicia', fusiona: 'Se fusiona', apertura: 'Apertura' };
const DECIS = { aprobada: 'Aprobada', otra_oferta: 'Pedir otra oferta', pospuesta: 'Pospuesta', rechazada: 'Rechazada (no se ejecuta)' };
const APROB = { pedida: ['Pedida', '#a25ddc'], aprobada: ['Aprobada', '#00c875'], otra_oferta: ['Otra oferta', '#fdab3d'], pospuesta: ['Pospuesta', '#c4c4c4'], rechazada: ['Rechazada', '#df2f4a'] };
const esc = (s) => C.esc(s);
const num = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const EUR = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' });
const eur = (n) => (n == null || n === '' || !Number.isFinite(+n) ? '—' : EUR.format(Math.round(+n)));
const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
const isAdmin = () => C.S.me?.role === 'admin';
const CY = () => new Date().getFullYear();
const hoy = () => new Date().toISOString().slice(0, 10);
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const quien = (e) => (e ? C.member(e)?.name || e : '');
const uid = () => Math.random().toString(36).slice(2, 10);
import { teamStorage, obrasStorage, isObraRef, isRef, refName } from './storage.js?v=20261222t';
/* Todo lo que se pasa a pago va a este buzón de financiero (Jaime, 18/12/2026), siempre con el PDF validado adjunto. */
export const FACTURAS_MAIL = 'facturas@correo-provalliance.es';
import * as OC from './obra-coste.js?v=20261222t';

const TIPOS = ['obras', 'mantenimiento', 'clima'];
export const isWorksBoard = (b) => TIPOS.includes(b?.settings?.tipo);
export const isObrasBoard = isWorksBoard;
export const isMantBoard = (b) => b?.settings?.tipo === 'mantenimiento';
export const hasObras = (sid) => C?.S.boards.some((b) => b.space_id === sid && isWorksBoard(b));
const worksBoards = (sid) => C.S.boards.filter((b) => b.space_id === sid && isWorksBoard(b)).sort((a, z) => (a.sort ?? 0) - (z.sort ?? 0));
const allWorks = () => C.S.boards.filter(isWorksBoard).flatMap((b) => C.topItems(b.id).map((it) => ({ b, it })));
const finYear = (g) => { const m = /^fin_(\d{4})$/.exec(g || ''); return m ? +m[1] : null; };
const isFin = (g) => finYear(g) != null;
const defPresYear = () => (new Date().getMonth() >= 8 ? CY() + 1 : CY());
function yearSel(id, y, base) {
  const ys = [...new Set([...base, y])].sort();
  return `<select class="input" id="${id}" style="width:auto" title="Año">${ys.map((x) => `<option ${x === y ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
}

/* ---------- datos ---------- */
export async function loadSalones(ctx) {
  C = ctx || C;
  const { data, error } = await C.sb.from('salones').select('*').order('marca').order('nombre');
  if (!error) C.S.salones = data || [];
  ensureYearGroups();
  // reclamaciones de pago del portal de proveedores aún sin atender (Resumen de Works)
  C.sb.rpc('prov_reclamaciones_abiertas').then(({ data: r, error: e }) => { if (!e) C.S.provRec = r || []; });
}
/* El 1 de enero aparece «Finalizado AAAA» en los tres tableros (lo crea el primero que entra con acceso). */
function ensureYearGroups() {
  const y = CY(); const id = 'fin_' + y;
  for (const b of C.S.boards.filter(isWorksBoard)) {
    if (!C.space(b.space_id) || b.groups.some((g) => g.id === id)) continue;
    const groups = [...b.groups]; const at = groups.findIndex((g) => isFin(g.id));
    groups.splice(at < 0 ? groups.length : at, 0, { id, title: 'Finalizado ' + y, color: '#00c875', closed: true });
    C.saveBoard(b, { groups });
  }
}
export const salon = (id) => (C.S.salones || []).find((s) => s.id === +id);
export const salonName = (id) => salon(id)?.nombre || (id ? '(salón ' + id + ')' : '');

async function loadPres(anio) {
  const S = C.S; S.obrasPres ||= {};
  const { data: p } = await C.sb.from('obras_presupuestos').select('*').eq('anio', anio).limit(1).maybeSingle();
  S.obrasPres[anio] = p || null;
  S.obrasPart ||= {};
  if (p) { const { data } = await C.sb.from('obras_partidas').select('*').eq('presupuesto_id', p.id); S.obrasPart[anio] = data || []; }
  else S.obrasPart[anio] = [];
  return p;
}

/* ---------- valores de una obra ---------- */
export const esFranq = (it) => it.data?.quien_paga === 'Franquiciado' || (!it.data?.quien_paga && it.data?.origen === 'Franquiciado');
const anioObra = (b, it) => +(it.data?.anio_presupuesto || finYear(it.group_id) || CY());
const coste = (it) => num(it.data.coste_real) ?? num(it.data.importe_aprobado) ?? num(it.data.presupuesto_total);
const importePedido = (it) => num(it.data.aprobacion?.importe) ?? num(it.data.presupuesto_total);
const comprometida = (it) => it.data.aprobacion?.estado === 'aprobada' || it.group_id === 'en_proceso' || isFin(it.group_id);
const facturas = (it) => (Array.isArray(it.data?.facturas) ? it.data.facturas : []);
/* Responsable (supervisor) de quien usa la app: acepta los presupuestos y da el visto bueno extraordinario cuando
   lo validado pasa del presupuesto aceptado (Jaime, 18/12/2026). La regla también está en el servidor (works_fac_guarda). */
let MISUP; // undefined: sin cargar; null: sin responsable
const cargarSup = async () => { if (MISUP !== undefined) return MISUP; try { const { data } = await C.sb.rpc('obra_aprobadores'); const s = String(data?.supervisor || '').toLowerCase(); MISUP = s && s !== C.S.me.email.toLowerCase() ? s : null; } catch (e) { MISUP = null; } return MISUP; };
/* Presupuesto aceptado de la obra y lo validado en facturas y certificaciones. */
const limiteObra = (it, list) => Math.max(sum(list.filter((x) => x.tipo === 'presupuesto' && x.validada_at), (x) => num(x.importe)), num(it.data.xima_presupuesto) || 0);
const validadoObra = (list) => sum(list.filter((x) => OC.esCobro(x) && x.validada_at), (x) => num(x.importe));
const pagable = (f) => OC.esCobro(f) && f.validada_at && !f.pagada_at;
export const pendientePago = (it) => (facturas(it).length ? sum(facturas(it).filter(pagable), (f) => num(f.importe)) : num(it.data?.pendiente_de_pago) || 0);
const ultimoEnvio = (f) => (f.enviada || []).slice(-1)[0]?.at || null;
const dias = (d) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / DAY) : null);
export function calcVal(c, it) {
  if (c.calc === 'diff') { const a = num(it.data[c.a]), b = num(it.data[c.b]); return a == null || b == null ? null : a - b; }
  if (c.calc === 'pendiente') { const n = pendientePago(it); return n || null; }
  if (c.calc === 'aprob') return it.data.aprobacion?.estado ? APROB[it.data.aprobacion.estado]?.[0] || it.data.aprobacion.estado : null;
  if (c.calc === 'xima') return num(it.data.xima_presupuesto);  // presupuesto aprobado en Xima (lo mantiene la base de datos)
  return null;
}

/* ---------- celdas ---------- */
export function cellHtml(c, v, it) {
  if (c.type === 'salon') return v ? `<span class="ob-sal">${esc(salonName(v))}</span>` : '';
  if (c.type === 'calc') {
    if (c.calc === 'aprob') { const e = it?.data?.aprobacion?.estado; if (!e) return ''; const [l, col] = APROB[e] || [e, '#c4c4c4']; return `<span class="pill" style="background:${col}">${esc(l)}</span>`; }
    if (c.calc === 'xima') {
      const n = it ? calcVal(c, it) : v; const doc = (Array.isArray(it?.data?.presupuesto_doc) ? it.data.presupuesto_doc : []).length;
      if (n != null) return `<span class="ob-xima" style="color:var(--accent,#2c5fd0);font-weight:700;text-decoration:underline" title="Abrir el presupuesto en Xima">${esc(eur(n))}</span>`;
      return it?.data?.xima_id ? '<span class="muted" title="Proyecto de Xima sin presupuesto aprobado">Xima ↗</span>' : doc ? '<span title="Abrir el PDF del presupuesto">📄</span>' : '';
    }
    const n = it ? calcVal(c, it) : v; if (n == null) return '';
    if (c.calc === 'pendiente') { const rec = facturas(it).some((f) => pagable(f) && (f.reclamaciones || []).length); return `<span class="ob-dv ${rec ? 'bad' : ''}" title="${rec ? 'Con reclamación del proveedor' : ''}">${esc(eur(n))}${rec ? ' ⚠' : ''}</span>`; }
    return `<span class="ob-dv ${n > 0 ? 'bad' : n < 0 ? 'ok' : ''}">${n > 0 ? '+' : ''}${esc(eur(n))}</span>`;
  }
  return null;
}

export function salonOptions(v) {
  /* Lista de locales de la ficha única: los cerrados y descartados solo salen si ya están elegidos. */
  const by = {};
  for (const s of C.S.salones || []) {
    if (+v !== s.id && (s.estado === 'cerrado' || s.estado === 'descartado')) continue;
    (by[s.marca || 'Sin marca'] ||= []).push(s);
  }
  const tag = (s) => [s.estado === 'estudio' || s.estado === 'apertura' ? 'en estudio' : '', s.estado === 'cerrado' ? 'cerrado' : '', !s.propio && s.estado === 'explotacion' ? 'franquicia' : '', s.propio && s.situacion && s.situacion !== 'abierto' ? SITU[s.situacion] : ''].filter(Boolean).join(' · ');
  return `<option value="">—</option>` + Object.keys(by).sort().map((m) => `<optgroup label="${esc(m)}">${by[m].map((s) => `<option value="${s.id}" ${+v === s.id ? 'selected' : ''}>${esc(s.nombre)}${tag(s) ? ' · ' + esc(tag(s)) : ''}</option>`).join('')}</optgroup>`).join('');
}

/* ---------- estilos ---------- */
function css() {
  if (document.getElementById('ob-css')) return;
  const s = document.createElement('style'); s.id = 'ob-css';
  s.textContent = `
  .ob-dv.bad { color:var(--bad); font-weight:700; } .ob-dv.ok { color:var(--ok); }
  .ob-tabs { display:flex; gap:4px; background:var(--soft); border:1px solid var(--line); border-radius:10px; padding:3px; width:max-content; max-width:100%; flex-wrap:wrap; }
  .ob-tabs button { border:0; background:none; padding:6px 12px; border-radius:8px; font:inherit; font-size:13.5px; cursor:pointer; color:var(--muted); }
  .ob-tabs button[aria-selected="true"] { background:var(--panel); color:var(--ink); font-weight:700; box-shadow:0 1px 2px rgba(0,0,0,.08); }
  .ob-kpis { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:10px; }
  .ob-kpis > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:12px 14px; display:grid; gap:2px; cursor:default; }
  .ob-kpis > div[data-go] { cursor:pointer; } .ob-kpis > div[data-go]:hover { border-color:var(--accent); }
  .ob-kpis b { font:400 24px/1.1 var(--display); font-variant-numeric:tabular-nums; }
  .ob-kpis span { color:var(--muted); font-size:12.5px; } .ob-kpis small { color:var(--muted); font-size:12px; }
  .ob-kpis .warn b { color:var(--warn); } .ob-kpis .bad b { color:var(--bad); } .ob-kpis .ok b { color:var(--ok); }
  .ob-bar { position:relative; height:16px; background:var(--soft); border-radius:8px; overflow:hidden; display:flex; }
  .ob-bar i { display:block; height:100%; }
  .ob-leg { display:flex; gap:14px; flex-wrap:wrap; font-size:12px; color:var(--muted); } .ob-leg i { display:inline-block; width:10px; height:10px; border-radius:2px; vertical-align:-1px; margin-right:4px; }
  .ob-dec { display:grid; gap:8px; }
  .ob-dec .r { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px 12px; align-items:center; border:1px solid var(--line); border-radius:12px; padding:10px 12px; background:var(--panel); }
  .ob-dec .r .t { font-weight:700; cursor:pointer; } .ob-dec .r .t:hover { color:var(--accent); }
  .ob-dec .r .d { color:var(--muted); font-size:12.5px; grid-column:1; }
  .ob-dec .r .acts { grid-row:1 / span 2; grid-column:2; display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end; }
  .ob-al { display:grid; gap:6px; } .ob-al button { text-align:left; border:1px solid var(--line); background:var(--panel); border-radius:10px; padding:8px 12px; font:inherit; font-size:13.5px; cursor:pointer; display:flex; gap:10px; align-items:center; }
  .ob-al button:hover { border-color:var(--accent); } .ob-al b { font-variant-numeric:tabular-nums; min-width:28px; } .ob-al .w b { color:var(--warn); } .ob-al .x b { color:var(--bad); }
  table.ob-t { width:100%; border-collapse:collapse; font-size:13px; }
  .ob-wrap table.ob-t { min-width:1080px; } .ob-wrap table.ob-t td:first-child { min-width:200px; }
  table.ob-t th { text-align:left; font-size:11px; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); font-weight:700; padding:7px 6px; border-bottom:1px solid var(--line); position:sticky; top:0; background:var(--panel); z-index:1; }
  table.ob-t td { padding:6px; border-bottom:1px solid var(--line); font-variant-numeric:tabular-nums; vertical-align:middle; }
  table.ob-t .n { text-align:right; white-space:nowrap; } table.ob-t tr[data-g], table.ob-t tr[data-open] { cursor:pointer; }
  table.ob-t tr[data-g]:hover td, table.ob-t tr[data-open]:hover td { background:var(--soft); }
  table.ob-t .dot { display:inline-block; width:9px; height:9px; border-radius:50%; margin-right:7px; }
  table.ob-t tr.mk td { background:var(--soft); font-weight:800; padding-top:12px; }
  table.ob-t tr.tot td { font-weight:800; border-bottom:0; }
  table.ob-t input.pi { width:96px; text-align:right; border:1px solid transparent; background:transparent; border-radius:6px; padding:4px 6px; font:inherit; font-variant-numeric:tabular-nums; color:var(--ink); }
  table.ob-t input.pi:hover { border-color:var(--line); } table.ob-t input.pi:focus { border-color:var(--accent); background:var(--panel); outline:0; }
  table.ob-t input.pi:disabled { color:var(--muted); }
  table.ob-t select.si { border:1px solid transparent; background:transparent; font:inherit; font-size:12.5px; border-radius:6px; padding:3px 4px; color:var(--ink); max-width:150px; }
  table.ob-t select.si:hover { border-color:var(--line); }
  table.ob-t tr.off td { color:var(--muted); } table.ob-t tr.off .si { color:var(--warn); font-weight:700; }
  table.ob-t .sn { font-weight:700; } table.ob-t .sc { color:var(--muted); font-size:11.5px; }
  .ob-wrap { overflow:auto; max-height:calc(100vh - 290px); border:1px solid var(--line); border-radius:14px; background:var(--panel); }
  .ob-lay { display:grid; grid-template-columns:minmax(0,1fr) 320px; gap:14px; align-items:start; }
  .ob-side { display:grid; gap:14px; position:sticky; top:8px; }
  .ob-dark { background:#121821; color:#fff; border-radius:14px; padding:16px 18px; display:grid; gap:8px; }
  .ob-dark h3 { color:#5fe0cf; font-size:15px; margin:0; } .ob-dark .big { font:400 30px/1.1 var(--display); }
  .ob-dark .l { display:flex; justify-content:space-between; gap:10px; font-size:13px; color:#dfe6ef; } .ob-dark .l.s { border-top:1px solid #2c3646; padding-top:6px; }
  .ob-steps { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:6px; font-size:12px; font-weight:700; }
  .ob-steps div { background:var(--soft); color:var(--muted); border-radius:8px; padding:8px 10px; border:1px solid var(--line); }
  .ob-steps div.on { background:#0f766e; color:#fff; border-color:#0f766e; } .ob-steps div.done { background:#5fe0cf; color:#121821; border-color:#5fe0cf; }
  .ob-steps div span { display:block; font-weight:500; opacity:.85; }
  .ob-chip { display:inline-block; border-radius:999px; padding:2px 10px; font-size:12px; font-weight:700; background:var(--soft); border:1px solid var(--line); }
  .ob-chip.borrador { color:var(--warn); } .ob-chip.enviado { color:var(--accent); } .ob-chip.aprobado { background:var(--ok); color:#fff; border-color:var(--ok); }
  .ob-tb { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  .ob-ap { border:1px solid var(--line); border-radius:12px; padding:12px 14px; display:grid; gap:8px; background:var(--soft); margin-bottom:12px; }
  .ob-ap h4 { margin:0; font-size:13px; text-transform:uppercase; letter-spacing:.05em; color:var(--muted); }
  .ob-ap .acts { display:flex; gap:6px; flex-wrap:wrap; } .ob-ap .eff { font-size:13px; display:grid; grid-template-columns:1fr 1fr; gap:4px 12px; }
  .ob-ap.warn { border-color:var(--warn); } .ob-ap.ok { border-color:var(--ok); }
  .ob-pet { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:8px; align-items:start; border:1px solid var(--line); border-radius:10px; padding:8px 10px; background:var(--panel); cursor:pointer; }
  .ob-pet:hover { border-color:var(--accent); } .ob-pet .dot { display:inline-block; width:9px; height:9px; border-radius:50%; margin-top:5px; }
  .ob-facs { background:var(--panel); } .ob-fac { border:1px solid var(--line); border-radius:10px; padding:9px 11px; display:grid; gap:6px; }
  .ob-fac .top { display:grid; grid-template-columns:minmax(0,1fr) auto auto; gap:10px; align-items:center; }
  .ob-fac .imp { font-variant-numeric:tabular-nums; } .sc { color:var(--muted); font-size:11.5px; font-weight:500; }
  .ob-fac .ev { list-style:none; margin:0; padding:0 0 0 2px; display:grid; gap:2px; font-size:12px; color:var(--muted); border-left:2px solid var(--line); padding-left:8px; }
  .ob-fac .ev span { font-weight:700; margin-right:6px; color:var(--ink); }
  .ob-fdocs { display:flex; flex-wrap:wrap; gap:6px 12px; font-size:12.5px; } .ob-fdocs a { color:var(--accent, #0f766e); text-decoration:none; }
  .ob-fe { display:inline-block; border-radius:999px; padding:2px 9px; font-size:11.5px; font-weight:700; white-space:nowrap; background:var(--soft); border:1px solid var(--line); }
  .ob-fe.bad { color:var(--bad); border-color:var(--bad); } .ob-fe.sv { color:var(--warn); } .ob-fe.val { color:var(--accent); } .ob-fe.env { color:#a25ddc; } .ob-fe.ok { background:var(--ok); border-color:var(--ok); color:#fff; }
  table.ob-t td.dt { white-space:nowrap; }
  label.fl, div.fl { display:grid; gap:4px; font-size:12.5px; color:var(--muted); font-weight:600; }
  .fl[hidden] { display:none !important; }
  @media (max-width:1100px) { .ob-lay { grid-template-columns:1fr; } .ob-side { position:static; } .ob-kpis { grid-template-columns:repeat(3,minmax(0,1fr)); } }
  @media (max-width:640px) { .ob-kpis { grid-template-columns:1fr 1fr; } .ob-steps { grid-template-columns:1fr 1fr; } .ob-dec .r { grid-template-columns:1fr; } .ob-dec .r .acts { grid-row:auto; grid-column:1; justify-content:flex-start; } }
  `;
  document.head.appendChild(s);
}


/* ---------- nombres de los módulos (se pueden cambiar pulsando el título) ---------- */
export function titulo(sid, kind) {
  const t = C.space(sid)?.settings?.titulos?.[kind];
  return t || (kind === 'pagos' ? 'Facturas y pagos' : kind === 'presupuesto' ? 'Presupuesto' : kind);
}

/* ---------- navegación lateral ---------- */
export function sideButtons(sid, cur) {
  if (!hasObras(sid)) { if (!espacioPide(sid)) return ''; const mine = new Set(C.S.boards.filter((b) => b.space_id === sid).map((b) => String(b.id))); const n = C.S.items.filter((x) => !x.parent_id && ABIERTOS.includes(x.group_id) && isWorksBoard(C.board(x.board_id)) && mine.has(String(C.S.items.find((p) => String(p.id) === String(x.data?.proyecto ?? ''))?.board_id))).length; return `<button data-obv="peticiones" aria-current="${cur('peticiones', sid)}">Peticiones a Obras${n ? `<span class="n">${n}</span>` : ''}</button>`; }
  return `<button data-obv="pagos" aria-current="${cur('pagos', sid)}">${esc(titulo(sid, 'pagos'))}</button><button data-obv="presupuesto" aria-current="${cur('presupuesto', sid)}">${esc(titulo(sid, 'presupuesto'))}</button>`;
}

function scopeTabs() {
  const sc = C.S.obScope || 'propios';
  return `<div class="ob-tabs" role="tablist">${[['propios', 'Salones propios'], ['franq', 'Franquiciados'], ['todas', 'Todas']].map(([k, l]) => `<button data-sc="${k}" aria-selected="${sc === k}">${l}</button>`).join('')}</div>`;
}
const inScope = (it) => { const sc = C.S.obScope || 'propios'; return sc === 'todas' || (sc === 'franq' ? esFranq(it) : !esFranq(it)); };
function bindScope(el, again) { el.querySelectorAll('[data-sc]').forEach((x) => x.onclick = () => { C.S.obScope = x.dataset.sc; again(); }); }

/* ---------- Resumen de Works ---------- */
export async function renderResumen(el, sid, ctx) {
  C = ctx || C; css();
  if (!C.S.salones) await loadSalones();
  const y = C.S.obYear || CY();
  if (!C.S.obrasPres || !(y in C.S.obrasPres)) await loadPres(y);
  C.S.obFotos ||= {};
  if (!(y in C.S.obFotos)) { const { data } = await C.sb.from('obras_cierres').select('*').eq('space_id', sid).eq('anio', y).limit(1).maybeSingle(); C.S.obFotos[y] = data || null; }
  const foto = C.S.obFotos[y];
  const pres = C.S.obrasPres[y]; const parts = C.S.obrasPart[y] || [];
  const s = C.space(sid); const bs = worksBoards(sid);
  const all = bs.flatMap((b) => C.topItems(b.id).map((it) => ({ b, it })));
  const yr = all.filter(({ b, it }) => anioObra(b, it) === y && inScope(it));
  const sc = C.S.obScope || 'propios';
  const presTot = pres ? (pres.estado === 'aprobado' ? +pres.total_aprobado : sum(parts, (p) => +p.importe) * (1 + (+pres.reserva_pct || 0) / 100)) : null;
  const comp = yr.filter(({ it }) => comprometida(it)); const compN = sum(comp, ({ it }) => coste(it));
  const fin = comp.filter(({ it }) => isFin(it.group_id)); const gastado = sum(fin, ({ it }) => coste(it));
  const pend = all.filter(({ it }) => it.data.aprobacion?.estado === 'pedida' && inScope(it)); const pendN = sum(pend, ({ it }) => importePedido(it));
  const pago = all.filter(({ it }) => pendientePago(it) > 0 && inScope(it)); const pagoN = sum(pago, ({ it }) => pendientePago(it));
  const dispo = presTot != null && sc !== 'franq' ? presTot - compN : null;
  let h = `<div class="page">${C.headHtml(s?.name || 'Works', esc('Obras, mantenimiento y clima de ' + (sc === 'franq' ? 'franquiciados (fuera del presupuesto)' : sc === 'todas' ? 'salones propios y franquiciados' : 'salones propios') + ' · ' + y),
    `${yearSel('ob-y', y, [CY() - 1, CY(), CY() + 1])}<button class="btn sm" data-obgo="pagos">${esc(titulo(sid, 'pagos'))}</button><button class="btn sm" data-obgo="presupuesto">${esc(titulo(sid, 'presupuesto'))}</button>${isAdmin() && !foto && y <= CY() ? `<button class="btn sm" id="ob-foto-save" title="Guarda cómo queda el año: totales y todas las fichas">Guardar cierre ${y}</button>` : ''}`)}`;
  if (foto) h += cierreCard(foto, bs);
  h += `<div class="ob-tb">${scopeTabs()}</div>`;
  h += `<div class="ob-kpis">
    <div ${sc === 'franq' ? '' : 'data-obgo="presupuesto"'}><span>Presupuesto ${y}</span><b>${sc === 'franq' ? '—' : presTot == null ? '—' : eur(presTot)}</b><small>${sc === 'franq' ? 'las paga el franquiciado' : !pres ? 'sin presupuesto: créalo en «Presupuesto»' : pres.estado === 'aprobado' ? 'aprobado' : 'propuesto, sin aprobar'}</small></div>
    <div><span>Comprometido</span><b>${eur(compN)}</b><small>${comp.length} aprobadas, en proceso o finalizadas</small></div>
    <div><span>Finalizado ${y}</span><b>${eur(gastado)}</b><small>${fin.length} fichas</small></div>
    <div class="${pend.length ? 'warn' : ''}"><span>Pendiente de aprobación</span><b>${eur(pendN)}</b><small>${pend.length} fichas</small></div>
    <div data-obgo="pagos" class="${pagoN ? 'bad' : ''}"><span>Facturas sin pagar</span><b>${eur(pagoN)}</b><small>${pago.length} fichas</small></div>
  </div>`;
  if (presTot) {
    const mx = Math.max(presTot, compN + pendN, 1);
    h += `<div class="card"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h3>Presupuesto ${y} frente a lo comprometido</h3><b style="color:${dispo < 0 ? 'var(--bad)' : 'var(--ok)'}">${dispo < 0 ? 'Superado en ' + eur(-dispo) : 'Disponible ' + eur(dispo)}</b></div>
      <div class="ob-bar"><i style="width:${(gastado / mx) * 100}%;background:#0f766e"></i><i style="width:${((compN - gastado) / mx) * 100}%;background:#5fe0cf"></i><i style="width:${(pendN / mx) * 100}%;background:repeating-linear-gradient(45deg,#f0b04a,#f0b04a 4px,#f7d18f 4px,#f7d18f 8px)"></i></div>
      <div class="ob-leg"><span><i style="background:#0f766e"></i>Finalizado ${eur(gastado)}</span><span><i style="background:#5fe0cf"></i>Aprobado y en proceso ${eur(compN - gastado)}</span><span><i style="background:#f0b04a"></i>Si se aprueba lo pendiente ${eur(pendN)}</span><span>Presupuesto ${eur(presTot)}</span></div></div>`;
  }
  h += `<div class="grid2"><div class="card" style="align-content:start"><h3>${isAdmin() ? 'Te toca decidir' : 'Esperando aprobación'}</h3><p class="sub">${isAdmin() ? 'Pendientes de tu aprobación. Al aprobar se fija el importe y Olga lo ve en la ficha.' : 'Fichas que esperan la aprobación de dirección.'}</p>
    <div class="ob-dec">${pend.map(({ b, it }) => decRow(b, it)).join('') || '<div class="empty">Nada pendiente.</div>'}</div></div>`;
  const al = alertas(all, sid);
  h += `<div class="card" style="align-content:start"><h3>Avisos</h3><div class="ob-al">${al.map((a) => `<button class="${a.cls || ''}" data-al="${a.k}"><b>${a.n}</b><span>${esc(a.t)}</span></button>`).join('') || '<div class="empty">Sin avisos.</div>'}</div></div></div>`;
  // tableros × grupos
  const gs = [['nueva', 'Nueva'], ['pendiente', 'Pendiente'], ['en_proceso', 'En proceso'], ['estancado', 'Estancado'], ['fin_' + y, 'Finalizado ' + y]];
  const cell = (b, g) => { const its = all.filter((x) => x.b.id === b.id && x.it.group_id === g && inScope(x.it)); const e = sum(its, ({ it }) => coste(it)); return `<td class="n" data-g="${esc(g)}" data-b="${b.id}" style="cursor:pointer">${its.length ? `<b>${its.length}</b>${e ? ` <span style="color:var(--muted)">· ${eur(e)}</span>` : ''}` : '<span style="color:var(--muted)">—</span>'}</td>`; };
  h += `<div class="card"><h3>Dónde está cada cosa</h3><table class="ob-t"><thead><tr><th>Grupo</th>${bs.map((b) => `<th class="n">${esc(b.name)}</th>`).join('')}</tr></thead><tbody>
    ${gs.map(([g, l]) => `<tr><td><span class="dot" style="background:${bs[0]?.groups.find((x) => x.id === g)?.color || '#00c875'}"></span>${esc(l)}</td>${bs.map((b) => cell(b, g)).join('')}</tr>`).join('')}</tbody></table></div></div>`;
  el.innerHTML = h;
  bindScope(el, () => renderResumen(el, sid));
  el.querySelector('#ob-y').onchange = (e) => { C.S.obYear = +e.target.value; renderResumen(el, sid); };
  el.querySelectorAll('[data-obgo]').forEach((x) => x.onclick = () => goView(x.dataset.obgo, sid));
  el.querySelectorAll('td[data-g]').forEach((td) => td.onclick = () => { const b = C.board(+td.dataset.b); const g = td.dataset.g; C.S.filters[b.id] = { ...(C.S.filters[b.id] || {}), q: '', person: null, status: null, late: false, group: g, closed: !!C.groupOf(b, g)?.closed }; C.go({ kind: 'board', id: b.id }); });
  el.querySelectorAll('[data-open]').forEach((r) => { if (!r.onclick) r.onclick = () => C.openItem(+r.dataset.open); });
  bindDecide(el, () => renderResumen(el, sid));
  el.querySelectorAll('[data-al]').forEach((x) => x.onclick = () => { const a = al.find((z) => z.k === x.dataset.al); if (a) listModal(a.t, a.list); });
  el.querySelector('#ob-foto-save')?.addEventListener('click', async () => {
    if (!(await C.confirmBox(`Guardar el cierre de ${y}`, `Se guarda cómo queda ${y} hoy: totales, presupuesto y todas las fichas con sus importes. Las fichas no se mueven. Solo se puede guardar una vez por año.${y === CY() && new Date().getMonth() < 11 ? ' Todavía no es final de año.' : ''}`))) return;
    const { data, error } = await C.sb.rpc('obras_foto_anio', { p_space: sid, p_anio: y });
    if (error) return C.err(error); C.S.obFotos[y] = data; C.toast('Cierre de ' + y + ' guardado'); renderResumen(el, sid);
  });
  el.querySelector('#ob-foto')?.addEventListener('click', () => fotoModal(foto));
}
function decRow(b, it) {
  const s = salon(it.data.salon); const imp = importePedido(it); const ap = it.data.aprobacion || {};
  return `<div class="r"><span class="t" data-open="${it.id}">${esc(it.name)}</span>
    <span class="d">${esc(b.name)} · ${eur(imp)}${s ? ' · ' + esc(s.nombre) : ''}${esFranq(it) ? ' · paga el franquiciado' : ''}${ap.pedida_por ? ' · pedida por ' + esc(quien(ap.pedida_por)) : ''}${ap.pedida_at ? ' · ' + esc(fd(ap.pedida_at)) : ''}</span>
    <span class="acts">${isAdmin() ? `<button class="btn sm primary" data-dec="aprobada" data-id="${it.id}">Aprobar</button><button class="btn sm" data-dec="otra_oferta" data-id="${it.id}">Otra oferta</button><button class="btn sm" data-dec="pospuesta" data-id="${it.id}">Posponer</button><button class="btn sm danger" data-dec="rechazada" data-id="${it.id}">Rechazar</button>` : '<span class="tag muted">Esperando</span>'}</span></div>`;
}
function alertas(all, sid) {
  const out = [];
  const add = (k, t, list, cls) => list.length && out.push({ k, t, n: list.length, list, cls });
  const open = all.filter(({ it }) => ABIERTOS.includes(it.group_id));
  add('rev', 'Por revisar (reparto desde Monday)', open.filter(({ it }) => it.data.revision === 'Revisar (Olga)'), 'w');
  add('est', 'Estancadas sin motivo', open.filter(({ it }) => it.group_id === 'estancado' && !it.data.motivo_parada), 'x');
  { const pr = (C.S.provRec || []).map((r) => all.find(({ it }) => it.id === r.item_id)).filter(Boolean); add('prec', 'Reclamaciones de pago de proveedores (portal) por atender', [...new Set(pr)], 'x'); }
  add('pvp', 'Presupuestos y facturas subidos por proveedores (portal) sin revisar', all.filter(({ it }) => facturas(it).some((f) => f.origen === 'portal' && !f.validada_at)), 'w');
  add('rec', 'Facturas reclamadas por el proveedor y sin pagar', all.filter(({ it }) => facturas(it).some((f) => pagable(f) && (f.reclamaciones || []).length)), 'x');
  add('f60', 'Facturas enviadas a financiero hace más de 60 días y sin pagar', all.filter(({ it }) => facturas(it).some((f) => pagable(f) && (dias(ultimoEnvio(f)) || 0) > 60)), 'x');
  add('fsv', 'Facturas sin validar', all.filter(({ it }) => facturas(it).some((f) => !f.validada_at)), 'w');
  add('dev', 'Coste real por encima de lo aprobado (más de un 10 %)', all.filter(({ it }) => { const a = num(it.data.importe_aprobado), r = num(it.data.coste_real); return a && r && r > a * 1.1; }), 'x');
  add('sal', 'De salón propio sin salón asignado', open.filter(({ it }) => !esFranq(it) && !it.data.salon), 'w');
  add('cie', 'En salones que cierran o pasan a franquicia', open.filter(({ it }) => { const s = salon(it.data.salon); return s && s.situacion !== 'abierto' && !/cierre|desalojo/i.test(it.name) && it.data.tipo !== 'Cierre'; }), 'w');
  const mb = C.S.boards.find((b) => b.space_id === sid && isMantBoard(b));
  if (mb) { const lim = +mb.settings.limite_obra || 2000; add('mnt', `Mantenimientos de más de ${eur(lim)} (deberían ser obra)`, C.topItems(mb.id).filter((it) => ABIERTOS.includes(it.group_id) && (num(it.data.presupuesto_total) || 0) > lim).map((it) => ({ b: mb, it })), 'w'); }
  return out;
}
function listModal(title, list) {
  const r = document.getElementById('modal-root');
  r.innerHTML = `<div class="modal"><div class="box" style="width:min(620px,100%);max-height:85vh;overflow:auto"><h3>${esc(title)}</h3>
    <div class="rows">${list.map(({ b, it }) => `<div class="r" data-open="${it.id}"><span class="t">${esc(it.name)}</span><span class="tag muted">${esc(b.name + ' · ' + (C.groupOf(b, it.group_id)?.title || ''))}</span><span class="d">${esc([salonName(it.data.salon), it.data.motivo_parada, pendientePago(it) ? 'sin pagar ' + eur(pendientePago(it)) : ''].filter(Boolean).join(' · '))}</span></div>`).join('')}</div>
    <div style="display:flex;justify-content:flex-end"><button class="btn" id="cx">Cerrar</button></div></div></div>`;
  r.querySelector('#cx').onclick = () => { r.innerHTML = ''; };
  r.querySelector('.modal').onclick = (e) => { if (e.target.classList.contains('modal')) r.innerHTML = ''; };
  r.querySelectorAll('[data-open]').forEach((x) => x.onclick = () => { r.innerHTML = ''; C.openItem(+x.dataset.open); });
}

/* ---------- cierre de año: foto guardada ---------- */
function cierreCard(c, bs) {
  const r = c.resumen || {}; const pres = r.presupuesto; const fases = r.fases || {};
  const tot = (g) => bs.reduce((a, b) => { const f = fases[b.id + ':' + g]; return { n: a.n + (f?.n || 0), importe: a.importe + (+f?.importe || 0) }; }, { n: 0, importe: 0 });
  const fin = tot('fin_' + c.anio), pro = tot('en_proceso'), pen = tot('pendiente'), est = tot('estancado');
  return `<div class="card" style="border-color:#0f766e"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline"><h3>Cierre de ${c.anio}</h3><span class="sub">Guardado ${esc(fd(c.cerrado_at))}${c.cerrado_por ? ' por ' + esc(quien(c.cerrado_por)) : ''}</span></div>
    <div class="ob-kpis"><div><span>Presupuesto ${c.anio}</span><b>${pres ? eur(pres.estado === 'aprobado' ? +pres.total_aprobado : r.partidas) : '—'}</b><small>${pres ? (pres.estado === 'aprobado' ? 'aprobado' : 'sin aprobar') : 'no se hizo'}</small></div>
      <div><span>Finalizado ${c.anio}</span><b>${eur(fin.importe)}</b><small>${fin.n} fichas</small></div>
      <div><span>En proceso</span><b>${eur(pro.importe)}</b><small>${pro.n} fichas</small></div>
      <div><span>Pendiente / estancado</span><b>${pen.n + est.n}</b><small>${eur(pen.importe + est.importe)}</small></div>
      <div><span>Facturas sin pagar</span><b>${eur(r.pendiente_pago)}</b><small>al guardar el cierre</small></div></div>
    <div><button class="btn sm" id="ob-foto">Ver todas las fichas como estaban</button></div></div>`;
}
function fotoModal(c) {
  if (!c) return;
  const gt = (bid, g) => C.board(bid)?.groups.find((x) => x.id === g)?.title || g;
  const r = document.getElementById('modal-root');
  r.innerHTML = `<div class="modal"><div class="box" style="width:min(940px,100%);max-height:88vh;overflow:auto"><h3>Fichas al cierre de ${c.anio}</h3><p class="msg" style="margin:0">Foto guardada el ${esc(fd(c.cerrado_at))}: grupo e importes de cada ficha en ese momento.</p>
    <table class="ob-t"><thead><tr><th>Ficha</th><th>Tablero</th><th>Grupo</th><th>Salón</th><th class="n">Oferta</th><th class="n">Aprobado</th><th class="n">Coste real</th><th class="n">Sin pagar</th></tr></thead><tbody>
    ${(c.obras || []).map((o) => `<tr><td>${esc(o.nombre)}</td><td>${esc(C.board(o.board)?.name || '')}</td><td>${esc(gt(o.board, o.fase))}</td><td>${esc(salonName(o.salon))}</td><td class="n">${o.presupuesto ? eur(o.presupuesto) : ''}</td><td class="n">${o.aprobado ? eur(o.aprobado) : ''}</td><td class="n">${o.coste_real ? eur(o.coste_real) : ''}</td><td class="n">${o.pendiente_pago ? eur(o.pendiente_pago) : ''}</td></tr>`).join('')}</tbody></table>
    <div style="display:flex;justify-content:flex-end"><button class="btn" id="cx">Cerrar</button></div></div></div>`;
  r.querySelector('#cx').onclick = () => { r.innerHTML = ''; };
}

/* ---------- decidir (solo administrador, en el servidor) ---------- */
export async function decidir(id, decision) {
  let nota = null;
  if (decision !== 'aprobada') { nota = await C.ask(DECIS[decision], decision === 'pospuesta' ? 'Motivo o hasta cuándo' : 'Comentario para Olga', ''); if (nota == null) return false; }
  const { data, error } = await C.sb.rpc('obra_decidir', { p_item: id, p_decision: decision, p_nota: nota });
  if (error) { C.err(error); return false; }
  const it = C.S.items.find((i) => i.id === id); if (it && data) Object.assign(it, data);
  C.toast(decision === 'aprobada' ? 'Aprobada' : 'Hecho: ' + DECIS[decision].toLowerCase());
  return true;
}
function bindDecide(el, again) {
  el.querySelectorAll('[data-dec]').forEach((x) => x.onclick = async (e) => { e.stopPropagation(); x.disabled = true; if (await decidir(+x.dataset.id, x.dataset.dec)) again(); else x.disabled = false; });
}

export function goView(kind, sid) { C.S.view = { kind, id: sid }; location.hash = kind + '-' + sid; }

export async function renderPresupuesto(el, sid, ctx) {
  C = ctx || C; css();
  if (!C.S.salones) await loadSalones();
  const y = C.S.presYear || defPresYear();
  if (!C.S.obrasPres || !(y in C.S.obrasPres)) await loadPres(y);
  let pres = C.S.obrasPres[y];
  const parts = C.S.obrasPart[y] || [];
  const edit = !!pres && (pres.estado === 'borrador' || isAdmin());
  const val = (sid2, p) => parts.find((x) => x.salon_id === sid2 && x.partida === p);
  const f = C.S.presF ||= { marca: '', zona: '', q: '' };
  const sal = (C.S.salones || []).filter((s) => s.propio && s.activo && (s.estado || 'explotacion') !== 'estudio' && !(s.revisar && s.origen !== 'maxneo'));
  const vis = sal.filter((s) => (!f.marca || s.marca === f.marca) && (!f.zona || (s.zona || 'Sin zona') === f.zona) && (!f.q || (s.nombre + ' ' + (s.ciudad || '')).toLowerCase().includes(f.q.toLowerCase())));
  // gasto de los últimos años por salón (obras de salón propio)
  const gasto = {}; for (const { b, it } of allWorks()) {
    if (!it.data.salon || esFranq(it) || !comprometida(it)) continue;
    const yy = anioObra(b, it); ((gasto[it.data.salon] ||= {})[yy] = (gasto[it.data.salon][yy] || 0) + (coste(it) || 0));
  }
  const compS = (s) => gasto[s.id]?.[y] || 0;
  const totSal = (s) => sum(PARTIDAS, ([k]) => +(val(s.id, k)?.importe || 0));
  const total = sum(parts, (p) => +p.importe); const reserva = total * (+pres?.reserva_pct || 0) / 100;
  const byMarca = {}; for (const s of sal) byMarca[s.marca] = (byMarca[s.marca] || 0) + totSal(s);
  const avisos = sal.filter((s) => s.situacion !== 'abierto' && sum(PARTIDAS.filter(([k]) => k !== 'cierre'), ([k]) => +(val(s.id, k)?.importe || 0)) > 0);
  const st = pres?.estado || 'nuevo';
  const marcas = [...new Set(sal.map((s) => s.marca))].sort(); const zonas = [...new Set(sal.map((s) => s.zona || 'Sin zona'))].sort();
  let h = `<div class="page">${C.headHtml(titulo(sid, 'presupuesto'), `Año ${y} · obras de salones propios · ${sal.length} salones activos (lista de Maxneo). Las obras de franquiciados no entran.`,
    `${yearSel('pr-y', y, [CY() - 1, CY(), CY() + 1])}${pres ? `<span class="ob-chip ${st}">${st === 'borrador' ? 'Borrador' : st === 'enviado' ? 'Enviado a dirección' : 'Aprobado'}</span>` : ''}
     ${pres && edit ? '<button class="btn sm" id="pr-trae">Traer lo pendiente</button>' : ''}
     ${pres && st === 'borrador' ? '<button class="btn sm primary" id="pr-env">Enviar a dirección</button>' : ''}
     ${pres && st === 'enviado' && isAdmin() ? '<button class="btn sm primary" id="pr-apr">Aprobar y congelar</button>' : ''}
     ${pres && st !== 'borrador' && isAdmin() ? '<button class="btn sm" id="pr-reab">Reabrir</button>' : ''}`)}`;
  h += `<div class="ob-steps"><div class="${pres ? 'done' : 'on'}">1 · Salones propios<span>${sal.length} desde Maxneo</span></div><div class="${st === 'borrador' ? 'on' : pres ? 'done' : ''}">2 · Partidas por salón<span>Olga y área managers</span></div><div class="${st === 'enviado' ? 'on' : st === 'aprobado' ? 'done' : ''}">3 · Revisión y aprobación<span>Jaime / dirección</span></div><div class="${st === 'aprobado' ? 'on' : ''}">4 · Seguimiento<span>cada obra cuenta contra su salón</span></div></div>`;
  if (!pres) {
    h += `<div class="rs-empty" style="border:1px dashed var(--line);border-radius:14px;padding:18px;display:flex;gap:12px;align-items:center;flex-wrap:wrap"><p style="flex:1;margin:0;color:var(--muted)">Todavía no hay presupuesto de obras para ${y}. Créalo y rellena las partidas salón a salón.</p><button class="btn primary" id="pr-new">Crear presupuesto ${y}</button></div></div>`;
    el.innerHTML = h; el.querySelector('#pr-new').onclick = async () => {
      const { error } = await C.sb.from('obras_presupuestos').insert({ space_id: sid, anio: y }); if (error) return C.err(error);
      await loadPres(y); renderPresupuesto(el, sid);
    };
    el.querySelector('#pr-y').onchange = (e) => { C.S.presYear = +e.target.value; renderPresupuesto(el, sid); };
    return;
  }
  h += `<div class="ob-tb"><input class="input" id="pr-q" type="search" placeholder="Buscar salón…" value="${esc(f.q)}" style="max-width:220px">
    <select class="input" id="pr-m" style="width:auto"><option value="">Todas las marcas</option>${marcas.map((m) => `<option ${f.marca === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
    <select class="input" id="pr-z" style="width:auto"><option value="">Todas las zonas</option>${zonas.map((z) => `<option ${f.zona === z ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select>
    ${!edit ? '<span class="tag muted">Enviado: solo un administrador puede cambiarlo</span>' : ''}</div>`;
  h += `<div class="ob-lay"><div class="ob-wrap"><table class="ob-t"><thead><tr><th>Salón</th><th>Situación ${y}</th>${PARTIDAS.map(([, l]) => `<th class="n">${esc(l)}</th>`).join('')}<th class="n">Total</th><th class="n" title="Obras de ${y} de este salón: aprobadas, en curso o cerradas">Comprometido ${y}</th><th class="n" title="Obras de salón propio (aprobado o coste real)">Gasto ${y - 1}</th><th class="n">Gasto ${y - 2}</th></tr></thead><tbody>`;
  const grp = {}; for (const s of vis) (grp[s.marca] ||= []).push(s);
  for (const m of Object.keys(grp).sort()) {
    const list = grp[m];
    h += `<tr class="mk"><td colspan="2">${esc(m)} <span style="color:var(--muted);font-weight:600">· ${list.length} salones</span></td>${PARTIDAS.map(([k]) => `<td class="n">${eur(sum(list, (s) => +(val(s.id, k)?.importe || 0))) }</td>`).join('')}<td class="n">${eur(sum(list, totSal))}</td><td class="n">${eur(sum(list, compS))}</td><td></td><td></td></tr>`;
    for (const s of list) {
      const off = s.situacion !== 'abierto';
      h += `<tr class="${off ? 'off' : ''}"><td><div class="sn">${esc(s.nombre)}</div><div class="sc">${esc([s.ciudad, s.zona].filter(Boolean).join(' · '))}</div></td>
        <td><select class="si" data-sit="${s.id}" title="${esc(s.situacion_nota || '')}" ${edit ? '' : 'disabled'}>${Object.entries(SITU).map(([k, l]) => `<option value="${k}" ${s.situacion === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${s.situacion_nota ? `<div class="sc">${esc(s.situacion_nota)}</div>` : ''}</td>
        ${PARTIDAS.map(([k]) => { const p = val(s.id, k); return `<td class="n"><input class="pi" inputmode="decimal" data-s="${s.id}" data-p="${k}" value="${p && +p.importe ? Math.round(+p.importe).toLocaleString('es-ES', { useGrouping: 'always' }) : ''}" placeholder="—" title="${esc(p?.nota || '')}" ${edit ? '' : 'disabled'}></td>`; }).join('')}
        <td class="n"><b>${totSal(s) ? eur(totSal(s)) : '—'}</b></td><td class="n" style="${compS(s) > totSal(s) && compS(s) ? 'color:var(--bad);font-weight:700' : ''}">${compS(s) ? eur(compS(s)) : ''}</td><td class="n">${gasto[s.id]?.[y - 1] ? eur(gasto[s.id][y - 1]) : ''}</td><td class="n">${gasto[s.id]?.[y - 2] ? eur(gasto[s.id][y - 2]) : ''}</td></tr>`;
    }
  }
  h += `<tr class="tot"><td colspan="2">Total ${vis.length !== sal.length ? '(filtrado)' : ''}</td>${PARTIDAS.map(([k]) => `<td class="n">${eur(sum(vis, (s) => +(val(s.id, k)?.importe || 0)))}</td>`).join('')}<td class="n">${eur(sum(vis, totSal))}</td><td class="n">${eur(sum(vis, compS))}</td><td></td><td></td></tr></tbody></table></div>`;
  h += `<div class="ob-side"><div class="ob-dark"><h3>Total propuesto ${y}</h3><div class="big">${eur(total + reserva)}</div>
    ${Object.entries(byMarca).sort((a, b) => b[1] - a[1]).map(([m, v]) => `<div class="l"><span>${esc(m)}</span><b>${eur(v)}</b></div>`).join('')}
    <div class="l s"><span>Imprevistos (reserva)</span><b><input id="pr-res" type="number" min="0" max="50" step="1" value="${+pres.reserva_pct || 0}" style="width:52px;background:transparent;color:#fff;border:1px solid #2c3646;border-radius:6px;padding:2px 4px;text-align:right" ${isAdmin() || st === 'borrador' ? '' : 'disabled'}> % · ${eur(reserva)}</b></div>
    ${st === 'aprobado' ? `<div class="l s"><span>Aprobado y congelado</span><b>${eur(+pres.total_aprobado)}</b></div>` : ''}</div>
    <div class="card"><h3>Mantenimiento base</h3><p class="sub">Rellena la partida de mantenimiento de todos los salones abiertos que aún no la tienen.</p>
      <div style="display:flex;gap:8px;align-items:center"><input class="input" id="pr-mb" inputmode="decimal" placeholder="€ por salón" style="max-width:130px"><button class="btn" id="pr-mbb" ${edit ? '' : 'disabled'}>Rellenar</button></div></div>
    ${avisos.length ? `<div class="card" style="border-color:var(--warn)"><h3 style="color:var(--warn)">No invertir</h3><p class="sub">Salones que cierran, se fusionan o pasan a franquicia y tienen partidas:</p>${avisos.map((s) => `<div style="font-size:13px"><b>${esc(s.nombre)}</b> · ${esc(SITU[s.situacion])} · ${eur(totSal(s))}</div>`).join('')}</div>` : ''}
    <div class="card"><h3>Cómo se usa</h3><p class="sub" style="margin:0">Escribe el importe en la celda y pulsa Intro. «Traer lo pendiente» añade como partidas las obras de salón propio que no se han ejecutado (con su importe). Al aprobar, el total se congela y las obras de ${y} cuentan contra él en el Resumen.</p></div>
  </div></div></div>`;
  el.innerHTML = h;
  const again = () => renderPresupuesto(el, sid);
  el.querySelector('#pr-y').onchange = (e) => { C.S.presYear = +e.target.value; again(); };
  el.querySelector('#pr-q').oninput = (e) => { f.q = e.target.value; clearTimeout(C.S._prq); C.S._prq = setTimeout(() => { again(); const q = el.querySelector('#pr-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); };
  el.querySelector('#pr-m').onchange = (e) => { f.marca = e.target.value; again(); };
  el.querySelector('#pr-z').onchange = (e) => { f.zona = e.target.value; again(); };
  el.querySelectorAll('input.pi').forEach((inp) => {
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } };
    inp.onchange = async () => {
      const raw = inp.value.trim(); const n = raw === '' ? 0 : Number(raw.replace(/\./g, '').replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) { C.toast('Eso no es un importe'); return again(); }
      await savePartida(pres, +inp.dataset.s, inp.dataset.p, n);
      again();
    };
  });
  el.querySelectorAll('[data-sit]').forEach((sel) => sel.onchange = async () => {
    const s = salon(+sel.dataset.sit); const { error } = await C.sb.from('salones').update({ situacion: sel.value, updated_at: new Date().toISOString() }).eq('id', s.id);
    if (error) return C.err(error); s.situacion = sel.value; again();
  });
  const res = el.querySelector('#pr-res'); if (res) res.onchange = async () => {
    // la reserva la cambia quien puede editar el borrador; se guarda por la función de estado solo al aprobar
    const v = Math.max(0, Math.min(50, +res.value || 0));
    const { error } = await C.sb.rpc('obras_presupuesto_reserva', { p_id: pres.id, p_pct: v });
    if (error) return C.err(error); pres.reserva_pct = v; again();
  };
  el.querySelector('#pr-mbb').onclick = async () => {
    const n = Number(String(el.querySelector('#pr-mb').value).replace(/\./g, '').replace(',', '.'));
    if (!n || n < 0) return C.toast('Pon el importe por salón');
    const obj = sal.filter((s) => s.situacion === 'abierto' && !+(val(s.id, 'mantenimiento')?.importe || 0));
    if (!(await C.confirmBox('Mantenimiento base', `Se pondrán ${eur(n)} de mantenimiento en ${obj.length} salones abiertos que aún no lo tienen.`))) return;
    const rows = obj.map((s) => ({ presupuesto_id: pres.id, salon_id: s.id, partida: 'mantenimiento', importe: n, updated_by: C.S.me.email }));
    const { error } = await C.sb.from('obras_partidas').upsert(rows, { onConflict: 'presupuesto_id,salon_id,partida' });
    if (error) return C.err(error); await loadPres(y); again();
  };
  const tr = el.querySelector('#pr-trae'); if (tr) tr.onclick = () => traerPendiente(sid, pres, again);
  const est = async (e) => { const { data, error } = await C.sb.rpc('obras_presupuesto_estado', { p_id: pres.id, p_estado: e }); if (error) return C.err(error); C.S.obrasPres[y] = data; C.toast(e === 'enviado' ? 'Enviado a dirección' : e === 'aprobado' ? 'Presupuesto aprobado y congelado' : 'Presupuesto reabierto'); again(); };
  el.querySelector('#pr-env')?.addEventListener('click', async () => { if (await C.confirmBox('Enviar a dirección', `Se envía el presupuesto ${y} (${eur(total + reserva)}). Después solo un administrador podrá cambiarlo.`)) est('enviado'); });
  el.querySelector('#pr-apr')?.addEventListener('click', async () => { if (await C.confirmBox('Aprobar y congelar', `El presupuesto de obras ${y} queda aprobado en ${eur(total + reserva)}. Las obras de ${y} contarán contra este importe.`)) est('aprobado'); });
  el.querySelector('#pr-reab')?.addEventListener('click', async () => { if (await C.confirmBox('Reabrir el presupuesto', 'Vuelve a borrador y se puede cambiar. El importe aprobado se borra hasta que se apruebe de nuevo.')) est('borrador'); });
}
async function savePartida(pres, salonId, partida, importe, extra = {}) {
  const parts = C.S.obrasPart[pres.anio];
  const cur = parts.find((x) => x.salon_id === salonId && x.partida === partida);
  if (!importe && cur && !cur.origen_item_id) {
    const { error } = await C.sb.from('obras_partidas').delete().eq('id', cur.id); if (error) return C.err(error);
    C.S.obrasPart[pres.anio] = parts.filter((x) => x.id !== cur.id); return;
  }
  const row = { presupuesto_id: pres.id, salon_id: salonId, partida, importe: importe || 0, updated_by: C.S.me.email, updated_at: new Date().toISOString(), ...extra };
  const { data, error } = await C.sb.from('obras_partidas').upsert(row, { onConflict: 'presupuesto_id,salon_id,partida' }).select().single();
  if (error) return C.err(error);
  if (cur) Object.assign(cur, data); else parts.push(data);
}
const partidaDe = (it) => ({ Clima: 'clima', 'Imagen / Rótulo': 'imagen', Cierre: 'cierre' }[it.data.tipo] || (/cierre|desalojo/i.test(it.name) ? 'cierre' : /clima|aire|temperatura/i.test(it.name) ? 'clima' : /r[oó]tulo|vinil|imagen/i.test(it.name) ? 'imagen' : 'reforma'));
async function traerPendiente(sid, pres, again) {
  const ya = new Set((C.S.obrasPart[pres.anio] || []).map((p) => p.nota || '').join('\n').match(/#\d+/g) || []);
  const cand = allWorks()
    .filter(({ b, it }) => !esFranq(it) && it.data.salon && it.data.aprobacion?.estado !== 'aprobada' && ['nueva', 'pendiente', 'estancado'].includes(it.group_id) && anioObra(b, it) < pres.anio && (num(it.data.presupuesto_total) || 0) > 0 && !ya.has('#' + it.id));
  const r = document.getElementById('modal-root');
  r.innerHTML = `<div class="modal"><form class="box" style="width:min(640px,100%);max-height:85vh;overflow:auto"><h3>Traer lo pendiente al presupuesto ${pres.anio}</h3>
    <p class="sub" style="margin:0;color:var(--muted)">Obras de salón propio sin ejecutar, con importe. Se suman a la partida de su salón y la obra pasa a contar en ${pres.anio}.</p>
    <div class="rows">${cand.map(({ b, it }) => `<label class="r" style="cursor:pointer"><input type="checkbox" name="i" value="${it.id}" ${['nueva', 'pendiente'].includes(it.group_id) ? 'checked' : ''}><span class="t">${esc(it.name)}</span><span class="tag muted">${esc(C.groupOf(b, it.group_id)?.title || '')}</span><span class="d">${esc(salonName(it.data.salon))} · ${esc(PARTIDAS.find(([k]) => k === partidaDe(it))[1])} · ${eur(num(it.data.presupuesto_total))}</span></label>`).join('') || '<div class="empty">No hay obras pendientes con importe.</div>'}</div>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="cx">Cancelar</button>${cand.length ? '<button class="btn primary">Añadir al presupuesto</button>' : ''}</div></form></div>`;
  r.querySelector('#cx').onclick = () => { r.innerHTML = ''; };
  r.querySelector('form').onsubmit = async (e) => {
    e.preventDefault(); const ids = [...new FormData(e.target).getAll('i')].map(Number); r.innerHTML = '';
    for (const id of ids) {
      const { it } = cand.find((x) => x.it.id === id); const p = partidaDe(it);
      const cur = (C.S.obrasPart[pres.anio] || []).find((x) => x.salon_id === +it.data.salon && x.partida === p);
      const nota = [cur?.nota, `${it.name} (#${it.id})`].filter(Boolean).join('\n');
      await savePartida(pres, +it.data.salon, p, (+cur?.importe || 0) + num(it.data.presupuesto_total), { nota, origen_item_id: cur?.origen_item_id || it.id });
      await C.setField(it.id, 'anio_presupuesto', pres.anio, { noHist: true });
    }
    C.toast(ids.length + ' obras añadidas al presupuesto'); again();
  };
}


/* ---------- facturas y pagos: informe de retrasos y reclamaciones ---------- */
const estadoFac = OC.estado;
export function renderPagos(el, sid, ctx) {
  C = ctx || C; css();
  const tab = C.S.facTab || 'sinpagar';
  const rows = worksBoards(sid).flatMap((b) => C.topItems(b.id).flatMap((it) => facturas(it).map((f) => ({ b, it, f })))).filter(({ it }) => inScope(it));
  const vis = rows.filter(({ f }) => tab === 'todas' || (tab === 'sinpagar' ? pagable(f) : tab === 'vencidas' ? OC.vencida(f) : tab === 'sinvalidar' ? !f.validada_at : (f.reclamaciones || []).length))
    .sort((a, z) => (dias(ultimoEnvio(z.f) || z.f.validada_at) || 0) - (dias(ultimoEnvio(a.f) || a.f.validada_at) || 0));
  const sp = rows.filter(({ f }) => pagable(f)); const tot = sum(sp, ({ f }) => num(f.importe));
  const v60 = sp.filter(({ f }) => (dias(ultimoEnvio(f)) || 0) > 60);
  const recs = rows.flatMap(({ b, it, f }) => (f.reclamaciones || []).map((r) => ({ b, it, f, r })));
  const rec90 = recs.filter(({ r }) => (dias(r.at) || 0) <= 90);
  const porProv = {}; for (const { f } of recs) porProv[f.proveedor || '—'] = (porProv[f.proveedor || '—'] || 0) + 1;
  const top = Object.entries(porProv).sort((a, z) => z[1] - a[1]).slice(0, 6);
  const venc = rows.filter(({ f }) => OC.vencida(f));
  const itemsSc = [...new Set(rows.map(({ it }) => it))]; const prev = OC.prevision(itemsSc).slice(0, 7);
  let h = `<div class="page">${C.headHtml(titulo(sid, 'pagos'), 'Presupuestos y facturas de proveedor de todas las fichas: validadas por Obras, enviadas a financiero, pagadas y reclamaciones.', `<button class="btn sm" id="ob-reccsv" title="Cada vez que un proveedor ha reclamado un pago, con fechas y retraso">⬇ Informe de reclamaciones</button><button class="btn sm" data-obgo="space">← Resumen</button>`)}
    <div class="ob-tb">${scopeTabs()}</div>
    <div class="ob-kpis" style="grid-template-columns:repeat(5,minmax(0,1fr))"><div class="${venc.length ? 'bad' : ''}"><span>Vencidas según fecha acordada</span><b>${eur(sum(venc, ({ f }) => num(f.importe)))}</b><small>${venc.length} sin pagar</small></div><div class="${tot ? 'bad' : ''}"><span>Validadas sin pagar</span><b>${eur(tot)}</b><small>${sp.length} facturas</small></div>
      <div class="${v60.length ? 'bad' : ''}"><span>Enviadas hace más de 60 días</span><b>${eur(sum(v60, ({ f }) => num(f.importe)))}</b><small>${v60.length} facturas</small></div>
      <div class="${rec90.length ? 'warn' : ''}"><span>Reclamaciones (90 días)</span><b>${rec90.length}</b><small>${recs.length} en total</small></div>
      <div><span>Sin validar</span><b>${rows.filter(({ f }) => !f.validada_at).length}</b><small>pendientes del visto bueno de Obras</small></div></div>
    <div class="ob-tabs" role="tablist" style="margin-top:2px">${[['sinpagar', 'Sin pagar'], ['vencidas', 'Vencidas'], ['reclamadas', 'Con reclamaciones'], ['sinvalidar', 'Sin validar'], ['todas', 'Todas']].map(([k, l]) => `<button data-ft="${k}" aria-selected="${tab === k}">${l}</button>`).join('')}</div>
    <div class="ob-lay"><div class="card" style="padding:0;overflow:auto"><table class="ob-t"><thead><tr><th>Ficha</th><th>Proveedor</th><th class="n">Importe</th><th>Estado</th><th>Pago acordado</th><th>Visto bueno</th><th>Enviada</th><th class="n">Días</th><th>Reclamaciones</th></tr></thead><tbody>
    ${vis.map(({ b, it, f }) => { const [el2, cls] = estadoFac(f); const env = ultimoEnvio(f); const d = dias(env); const rc = f.reclamaciones || [];
      return `<tr data-open="${it.id}"><td><b>${esc(it.name)}</b><div class="sc">${esc(b.name)}${it.data.salon ? ' · ' + esc(salonName(it.data.salon)) : ''}</div></td><td>${esc(f.proveedor || '')}<div class="sc">${esc(f.concepto || '')}</div></td><td class="n"><b>${eur(num(f.importe))}</b></td><td><span class="ob-fe ${cls}">${el2}</span></td><td class="dt" style="${OC.vencida(f) ? 'color:var(--bad);font-weight:700' : ''}">${f.fecha_pago ? esc(fd(f.fecha_pago)) : OC.esCobro(f) && !f.pagada_at ? '<span class="sc" style="color:var(--warn)">falta</span>' : ''}</td><td class="dt">${f.validada_at ? esc(fd(f.validada_at)) : ''}</td><td class="dt">${env ? esc(fd(env)) + ((f.enviada || []).length > 1 ? ` <span class="sc">(${f.enviada.length} envíos)</span>` : '') : ''}</td><td class="n" style="${!f.pagada_at && d > 60 ? 'color:var(--bad);font-weight:700' : ''}">${!f.pagada_at && d != null ? d : ''}</td><td>${rc.length ? `<b style="color:var(--bad)">${rc.length}</b> <span class="sc">última ${esc(fd(rc[rc.length - 1].at))}</span>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="9"><div class="empty">Nada en esta lista.</div></td></tr>'}
    ${vis.length ? `<tr class="tot"><td colspan="2">Total</td><td class="n">${eur(sum(vis, ({ f }) => num(f.importe)))}</td><td colspan="6"></td></tr>` : ''}</tbody></table></div>
    <div class="ob-side"><div class="card"><h3>Previsión de pagos</h3>${prev.length ? prev.map((m) => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:13px${m.mes === 'vencido' ? ';color:var(--bad);font-weight:700' : ''}"><span>${esc(OC.mesLabel(m.mes))} <span class="sc">(${m.n})</span></span><b>${eur(m.importe)}</b></div>`).join('') : '<p class="sub" style="margin:0">No hay pagos pendientes.</p>'}</div>
      <div class="card"><h3>Reclamaciones por proveedor</h3>${top.length ? top.map(([p, n]) => `<div style="display:flex;justify-content:space-between;font-size:13px"><span>${esc(p)}</span><b>${n}</b></div>`).join('') : '<p class="sub" style="margin:0">Ninguna.</p>'}</div>
      <div class="card"><h3>Últimas reclamaciones</h3>${recs.sort((a, z) => String(z.r.at).localeCompare(String(a.r.at))).slice(0, 8).map(({ it, f, r }) => `<div style="font-size:12.5px;cursor:pointer" data-open="${it.id}"><b>${esc(fd(r.at))}</b> · ${esc(f.proveedor || '')} · ${esc(it.name)}${r.nota ? `<div class="sc">«${esc(r.nota)}»</div>` : ''}</div>`).join('') || '<p class="sub" style="margin:0">Ninguna.</p>'}</div>
      <div class="card"><h3>Cómo funciona</h3><p class="sub" style="margin:0">Las facturas se apuntan en la ficha de cada obra, mantenimiento o clima: cada una con su fecha de pago acordada. Obras da el visto bueno, la envía a financiero (contabilidad) y apunta si el proveedor reclama. Nada va a pago sin el visto bueno de Obras. Todo queda con fecha y persona.</p></div></div></div></div>`;
  el.innerHTML = h;
  bindScope(el, () => renderPagos(el, sid));
  el.querySelectorAll('[data-ft]').forEach((x) => x.onclick = () => { C.S.facTab = x.dataset.ft; renderPagos(el, sid); });
  el.querySelector('#ob-reccsv').onclick = () => { if (!recs.length) return C.toast('No hay reclamaciones apuntadas'); OC.descargar(`reclamaciones-de-pago-${hoy()}.csv`, OC.reclamacionesCSV(itemsSc, quien)); };
  el.querySelector('[data-obgo="space"]').onclick = () => { C.S.view = { kind: 'space', id: sid }; location.hash = 'space-' + sid; };
  el.querySelectorAll('[data-open]').forEach((r) => r.onclick = () => C.openItem(+r.dataset.open));
}

/* ---------- ficha: aprobación, facturas, estancado y mantenimiento ---------- */
function eventos(f) {
  const ev = [];
  if (f.creada_at) ev.push([f.creada_at, `Añadida${f.creada_por ? ' por ' + quien(f.creada_por) : ''}`]);
  if (f.vb_extra?.at) ev.push([f.vb_extra.at, `${f.tipo === 'presupuesto' ? 'Aceptación' : 'Visto bueno extraordinario'} pedido a ${quien(f.vb_extra.a)}${f.vb_extra.por ? ' por ' + quien(f.vb_extra.por) : ''}${f.vb_extra.motivo ? ' · ' + f.vb_extra.motivo : ''}`]);
  if (f.vb_extra?.decidida_at && f.vb_extra.estado === 'rechazada') ev.push([f.vb_extra.decidida_at, `${quien(f.vb_extra.a)} no ${f.tipo === 'presupuesto' ? 'lo acepta' : 'da el visto bueno'}${f.vb_extra.nota ? ' · «' + f.vb_extra.nota + '»' : ''}`]);
  if (f.validada_at) ev.push([f.validada_at, f.tipo === 'presupuesto' ? `Aceptado por ${quien(f.validada_por) || 'Obras'}` : `Visto bueno de ${quien(f.validada_por) || 'Obras'}`]);
  (f.fecha_pago_cambios || []).forEach((c) => ev.push([c.at, `Fecha de pago acordada: ${c.antes ? fd(c.antes) + ' → ' : ''}${fd(c.nueva)}${c.por ? ' (' + quien(c.por) + ')' : ''}${c.nota ? ' · «' + c.nota + '»' : ''}`]));
  (f.enviada || []).forEach((e, i) => ev.push([e.at, `${i ? 'Reenviada' : 'Enviada'} a financiero${e.para ? ' (' + e.para + ')' : ' (contabilidad)'}${e.por ? ' por ' + quien(e.por) : ''}${e.adjunto ? (e.draft ? ' · borrador en Outlook con el validado' : ' · con el validado descargado') : ''}${e.nota ? ' · «' + e.nota + '»' : ''}`]));
  (f.reclamaciones || []).forEach((r) => ev.push([r.at, `Reclama ${r.quien || 'el proveedor'}${r.nota ? ': «' + r.nota + '»' : ''}${r.por ? ' (apuntado por ' + quien(r.por) + ')' : ''}`]));
  if (f.pagada_at) ev.push([f.pagada_at, `Pagada${f.pagada_por ? ' (lo marca ' + quien(f.pagada_por) + ')' : ''}`]);
  return ev.sort((a, z) => String(a[0]).localeCompare(String(z[0])));
}
function vbBotones(f, cobro) {
  const yo = C.S.me.email.toLowerCase(); const vx = f.vb_extra || {};
  if (vx.estado === 'pedida' && String(vx.a || '').toLowerCase() === yo) return `<button class="btn sm primary" data-fa="vbsi">${cobro ? 'Dar visto bueno extraordinario' : 'Aceptar presupuesto'}</button><button class="btn sm" data-fa="vbno">${cobro ? 'No doy el visto bueno' : 'No lo acepto'}</button>`;
  if (vx.estado === 'pedida') return `<span class="sc">Esperando a ${esc(quien(vx.a))}</span>`;
  if (!cobro && MISUP) return `<button class="btn sm primary" data-fa="pedirvb">Pedir aceptación a ${esc(quien(MISUP))}</button>`;
  return `<button class="btn sm primary" data-fa="validar">${cobro ? 'Dar visto bueno' : 'Aceptar presupuesto'}</button>`;
}
/* Resumen de coste de la obra en la ficha (Jaime, 18/12/2026): el desvío solo cuenta lo validado (con presupuesto
   aceptado o visto bueno extraordinario); lo que está apuntado y sin validar es previsión. */
function costeBlock(it) {
  const fs = facturas(it); const cobros = fs.filter((f) => OC.esCobro(f));
  const lim = limiteObra(it, fs), val = validadoObra(fs);
  const pend = sum(cobros.filter((f) => !f.validada_at), (f) => num(f.importe));
  const sinPres = sum(fs.filter((f) => f.tipo === 'presupuesto' && !f.validada_at), (f) => num(f.importe));
  const desvio = Math.max(0, val - lim), prev = Math.max(0, val + pend - lim);
  const x = it.data.xima_id ? encodeURIComponent(it.data.xima_id) : '';
  const k = (l, v, sub, col) => `<div style="border:1px solid var(--line);border-radius:10px;padding:7px 10px"><div class="sc">${l}</div><b style="font-size:15px;${col ? 'color:' + col : ''}">${v}</b>${sub ? `<div class="sc">${sub}</div>` : ''}</div>`;
  return `<div class="ob-ap ob-coste"><h4>Coste de la obra</h4>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px">
      ${k('Presupuesto aceptado', eur(lim), sinPres ? 'por aceptar ' + eur(sinPres) : '')}
      ${k('Validado', eur(val), lim ? Math.round((val / lim) * 100) + ' % del presupuesto' : '')}
      ${k('Pendiente de validar', eur(pend), pend ? 'facturas y certificaciones apuntadas' : '')}
      ${k('Pendiente de certificar', eur(Math.max(0, lim - val)))}
      ${k('Desvío', desvio ? '+' + eur(desvio) : eur(0), desvio ? 'validado por encima del presupuesto' : 'dentro de presupuesto', desvio ? 'var(--bad)' : 'var(--ok)')}
      ${k('Previsión de desvío', prev ? '+' + eur(prev) : eur(0), prev > desvio ? 'si se valida lo pendiente' : '', prev > desvio ? 'var(--warn)' : '')}
    </div>
    ${x ? `<div class="acts" style="margin-top:8px"><a class="btn sm primary" href="xima.html#proyecto-${x}/obra">Abrir la obra en Xima ↗</a><a class="btn sm" href="xima.html#proyecto-${x}/inversion">Inversión (presupuesto)</a><a class="btn sm" href="xima.html#proyecto-${x}/registro">Registro</a></div>` : ''}</div>`;
}
function facturasBlock(it) {
  const fs = facturas(it);
  return costeBlock(it) + `<div class="ob-ap ob-facs"><h4>Proveedores, certificaciones y facturas</h4>
    ${fs.map((f) => { const [el2, cls] = estadoFac(f); const cobro = OC.esCobro(f); return `<div class="ob-fac" data-fid="${esc(f.id)}"><div class="top"><div><b>${esc(f.proveedor || 'Proveedor')}</b> <span class="sc">${esc(OC.TIPO_LABEL[f.tipo || 'factura'])}${f.categoria ? ' · ' + esc(f.categoria) : ''}${f.concepto ? ' · ' + esc(f.concepto) : ''}</span>${f.tipo === 'presupuesto' && (f.plan || []).length ? `<div class="sc">Plan de pagos: ${f.plan.map((h, i) => `${i + 1}) ${eur(num(h.importe))}${h.fecha ? ' el ' + esc(fd(h.fecha)) : ''}`).join(' · ')}</div>` : ''}${cobro && !f.pagada_at ? `<div class="sc" style="${OC.vencida(f) ? 'color:var(--bad);font-weight:700' : !f.fecha_pago ? 'color:var(--warn)' : ''}">${f.fecha_pago ? 'Pago acordado el ' + esc(fd(f.fecha_pago)) + (OC.vencida(f) ? ` · vencida hace ${OC.diasRetraso(f)} días` : '') : 'Falta la fecha de pago acordada'}</div>` : ''}</div><b class="imp">${eur(num(f.importe))}</b><span class="ob-fe ${cls}">${el2}</span></div>
      <div class="acts">${!f.validada_at ? vbBotones(f, cobro) : ''}${cobro && f.validada_at && !f.pagada_at ? `<button class="btn sm ${(f.enviada || []).length ? '' : 'primary'}" data-fa="enviar" title="Correo a ${FACTURAS_MAIL} con el PDF validado adjunto">${(f.enviada || []).length ? 'Reenviar a financiero' : 'Enviar a financiero'}</button><button class="btn sm" data-fa="reclama">El proveedor reclama</button><button class="btn sm" data-fa="pagada">Pagada</button>` : ''}${cobro && !f.pagada_at ? '<button class="btn sm" data-fa="fecha">Fecha de pago</button>' : ''}${!cobro && f.validada_at ? '<button class="btn sm" data-fa="editar">Plan de pagos y datos</button>' : ''}${!f.validada_at && f.origen !== 'portal' ? '<button class="btn sm" data-fa="editar">Editar</button><button class="btn sm danger" data-fa="borrar">Quitar</button>' : ''}${!f.validada_at && f.origen === 'portal' ? '<span class="sc">Subido por el proveedor: para pedirle un cambio o rechazarlo, usa «Presupuestos de proveedores».</span>' : ''}</div>
      ${(f.archivos || []).length || f.validado ? `<div class="ob-fdocs">${f.validado ? `<a href="#" data-sqv="${esc(f.validado)}" title="PDF con el sello de visto bueno">✅ ${esc(refName(f.validado))}</a>` : ''}${(f.archivos || []).map((u) => isRef(u) ? `<a href="#" data-sq="${esc(u)}">📎 ${esc(refName(u))}</a>` : `<a href="${esc(u)}" target="_blank" rel="noopener">📎 ${esc(decodeURIComponent(String(u).split('/').pop().split('?')[0]) || u)}</a>`).join('')}</div>` : ''}
      <ul class="ev">${eventos(f).map(([d, t]) => `<li><span>${esc(fd(d))}</span>${esc(t)}</li>`).join('')}</ul></div>`; }).join('') || '<div class="msg" style="margin:0">Sin presupuestos, certificaciones ni facturas de proveedor todavía.</div>'}
    <div class="acts"><button class="btn sm" data-fa="nueva">+ Añadir presupuesto, certificación o factura</button></div></div>
    <div class="ob-ap pv" data-pv="${it.id}"><h4>Presupuestos de proveedores (portal)</h4><div class="sc">Cargando…</div></div>`;
}
export function drawerBlock(b, it) {
  css(); // la ficha puede abrirse sin pasar por el Resumen: sin esto, «Proveedores y facturas» salía sin estilos
  if (!it.parent_id && pideObras(b) && C.space(b.space_id)) return peticionesBlock(it);
  if (it.parent_id || !isWorksBoard(b)) return '';
  if (!C.space(b.space_id)) return petOrigen(it); // quien pidió desde Expansión: solo ve su petición
  let h = '';
  if (isMantBoard(b)) {
    const lim = +b.settings.limite_obra || 2000; const imp = num(it.data.presupuesto_total) || 0;
    if (imp > lim) h += `<div class="ob-ap warn"><h4>Supera el límite de mantenimiento</h4><div>${eur(imp)} es más de ${eur(lim)}: debería tratarse como obra.</div><div class="acts"><button class="btn sm primary" id="ob-amobra">Pasar a Obras</button></div></div>`;
  }
  if (it.group_id === 'estancado' && !it.data.motivo_parada) h += `<div class="ob-ap warn"><h4>Estancada sin motivo</h4><div>Escribe el motivo en «Motivo (estancado)» para que se sepa por qué está parada (por ejemplo, «No se ejecuta»).</div></div>`;
  const ap = it.data.aprobacion || {}; const imp = importePedido(it); const s = salon(it.data.salon);
  if (ap.estado === 'pedida') {
    let eff = '';
    const y = anioObra(b, it); const pres = C.S.obrasPres?.[y];
    if (!esFranq(it) && pres) { const comp = sum(allWorks().filter(({ b: bb, it: x }) => !esFranq(x) && anioObra(bb, x) === y && comprometida(x)), ({ it: x }) => coste(x)); const tot = pres.estado === 'aprobado' ? +pres.total_aprobado : sum(C.S.obrasPart[y] || [], (p) => +p.importe); eff = `<div class="eff"><span>Presupuesto ${y}</span><b>${eur(tot)}</b><span>Comprometido</span><b>${eur(comp)}</b><span>Disponible tras aprobar</span><b style="color:${tot - comp - (imp || 0) < 0 ? 'var(--bad)' : 'var(--ok)'}">${eur(tot - comp - (imp || 0))}</b></div>`; }
    h += `<div class="ob-ap warn"><h4>Aprobación pedida</h4><div><b>${eur(imp)}</b>${s ? ' · ' + esc(s.nombre) : ''}${esFranq(it) ? ' · la paga el franquiciado: adjunta su conformidad' : ''}${ap.pedida_por ? ' · pedida por ' + esc(quien(ap.pedida_por)) : ''}</div>${eff}
      ${isAdmin() ? `<div class="acts"><button class="btn sm primary" data-dec="aprobada" data-id="${it.id}">Aprobar</button><button class="btn sm" data-dec="otra_oferta" data-id="${it.id}">Pedir otra oferta</button><button class="btn sm" data-dec="pospuesta" data-id="${it.id}">Posponer</button><button class="btn sm danger" data-dec="rechazada" data-id="${it.id}">Rechazar</button></div>` : '<div class="msg">Esperando la decisión de dirección.</div>'}</div>`;
  } else if (ap.estado) {
    h += `<div class="ob-ap ${ap.estado === 'aprobada' ? 'ok' : ''}"><h4>Aprobación: ${esc(DECIS[ap.estado] || ap.estado)}</h4><div>${ap.estado === 'aprobada' ? 'Importe aprobado <b>' + eur(num(it.data.importe_aprobado)) + '</b>' : ''}${ap.decidida_por ? ' · ' + esc(quien(ap.decidida_por)) : ''}${ap.decidida_at ? ' · ' + esc(fd(ap.decidida_at)) : ''}${ap.nota ? ' · «' + esc(ap.nota) + '»' : ''}</div>
      ${ap.estado !== 'aprobada' && ABIERTOS.includes(it.group_id) ? '<div class="acts"><button class="btn sm" id="ob-pedir">Volver a pedir aprobación</button></div>' : ''}</div>`;
  } else if (ABIERTOS.includes(it.group_id)) {
    h += `<div class="ob-ap"><h4>Aprobación</h4><div>${imp ? 'Con la oferta de <b>' + eur(imp) + '</b> ya se puede pedir la aprobación.' : 'Rellena «Presupuesto (oferta)» para poder pedir la aprobación.'}</div><div class="acts"><button class="btn sm primary" id="ob-pedir" ${imp ? '' : 'disabled'}>Pedir aprobación</button></div></div>`;
  }
  h += petOrigen(it);
  return h + (C.space(b.space_id) ? facturasBlock(it) : '');
}
/* Empresas de la Agenda (tablero enlazado en «Proveedor (agenda)») para elegir el proveedor de una factura. */
const agendaBoard = (b) => C.board(b?.columns?.find((c) => c.key === 'proveedor_ag')?.link?.board);
const normP = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
const empresas = (b) => { const ag = agendaBoard(b); return ag ? C.topItems(ag.id) : []; };
/* Busca el proveedor en la Agenda por nombre y, si no está, lo da de alta como «Proveedor de obra».
   Devuelve el id de la empresa (o null si no hay Agenda o falla). */
async function empresaDe(b, nombre) {
  const ag = agendaBoard(b); const k = normP(nombre);
  if (!ag || !k || k === 'sinindicar') return null;
  const ya = C.topItems(ag.id).find((e) => normP(e.name) === k); if (ya) return ya.id;
  const g = ag.groups.find((x) => x.opcion === 'Proveedor de obra') || ag.groups.find((x) => /proveedor/i.test(x.title)) || ag.groups[0];
  const n = await C.createItem(ag, g.id, String(nombre).trim(), { data: { tipo: 'Proveedor de obra', notas: 'Creada al apuntar una factura o presupuesto en Works' } });
  return n?.id || null;
}
async function facForm(f, title, b) {
  const r = document.getElementById('modal-root');
  const emps = empresas(b);
  return new Promise((res) => {
    r.innerHTML = `<div class="modal"><form class="box" style="width:min(460px,100%)"><h3>${esc(title)}</h3>
      <label class="fl">Tipo<select class="input" name="tipo">${[['factura', 'Factura'], ['certificacion', 'Certificación de obra'], ['presupuesto', 'Presupuesto de proveedor']].map(([k, l]) => `<option value="${k}" ${(f.tipo || 'factura') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="fl">Proveedor<input class="input" name="proveedor" required list="ob-emps" autocomplete="off" value="${esc(f.proveedor || '')}"><datalist id="ob-emps">${emps.map((e) => `<option value="${esc(e.name)}">`).join('')}</datalist><span class="sc">Si no está en la Agenda, se añade como proveedor de obra.</span></label>
      <label class="fl">Categoría<input class="input" name="categoria" list="ob-cats" autocomplete="off" placeholder="Obra civil, Carpintería, Mobiliario…" value="${esc(f.categoria || '')}"><datalist id="ob-cats">${OC.CATEGORIAS.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
      <label class="fl">Concepto, nº de factura o de certificación<input class="input" name="concepto" value="${esc(f.concepto || '')}"></label>
      <label class="fl">Importe (€)<input class="input" name="importe" inputmode="decimal" required value="${f.importe ?? ''}"></label>
      <div class="fl" data-fplan><span>Plan de pagos acordado (opcional, hasta 4 pagos)</span>${[0, 1, 2, 3].map((i) => `<div style="display:grid;grid-template-columns:90px 1fr 1fr;gap:6px;align-items:center"><span class="sc">Pago ${i + 1}</span><input class="input" name="plan_imp_${i}" inputmode="decimal" placeholder="€ o %" value="${esc(f.plan?.[i]?.importe ?? '')}"><input class="input" type="date" name="plan_fecha_${i}" value="${esc(f.plan?.[i]?.fecha || '')}"></div>`).join('')}<span class="sc">Escribe el importe o un porcentaje del presupuesto (por ejemplo 50%). Sirve para la previsión de pagos mientras no llegan las facturas.</span></div>
      <label class="fl" data-fpago>Fecha de pago acordada con el proveedor<input class="input" type="date" name="fecha_pago" value="${esc(f.fecha_pago || '')}"><span class="sc">Obligatoria en facturas y certificaciones: con ella se calcula la previsión de pagos y los retrasos.</span></label>
      <label class="fl">Adjuntar ${f.tipo === 'presupuesto' ? 'el presupuesto' : 'la factura'} (PDF, imagen…)<input class="input" type="file" name="archivo" multiple>${(f.archivos || []).length ? `<span class="sc">Ya adjuntos: ${f.archivos.map((u) => esc(isRef(u) ? refName(u) : u)).join(', ')}</span>` : ''}</label>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="cx">Cancelar</button><button class="btn primary">Guardar</button></div></form></div>`;
    r.querySelector('#cx').onclick = () => { r.innerHTML = ''; res(null); };
    r.querySelector('form').onsubmit = (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); const n = Number(String(d.importe).replace(/\./g, '').replace(',', '.')); if (!Number.isFinite(n)) return C.toast('Importe no válido'); const plan = d.tipo !== 'presupuesto' ? undefined : [0, 1, 2, 3].map((k) => { const raw = String(d['plan_imp_' + k] || '').trim(); if (!raw) return null; const pc = /%$/.test(raw); const v = Number(raw.replace('%', '').replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(v) ? { importe: Math.round((pc ? (n * v) / 100 : v) * 100) / 100, fecha: d['plan_fecha_' + k] || '' } : null; }).filter(Boolean); if (d.tipo !== 'presupuesto' && !d.fecha_pago) return C.toast('Pon la fecha de pago acordada'); const files = [...(e.target.querySelector('[name=archivo]').files || [])]; r.innerHTML = ''; res({ ...f, tipo: d.tipo, categoria: String(d.categoria || '').trim() || undefined, plan: plan && plan.length ? plan : undefined, fecha_pago: d.tipo === 'presupuesto' ? undefined : d.fecha_pago || undefined, proveedor: d.proveedor.trim(), concepto: d.concepto.trim(), importe: n, _files: files }); };
    const syncT = () => { const pr = r.querySelector('[name=tipo]').value === 'presupuesto'; r.querySelector('[data-fpago]').hidden = pr; r.querySelector('[data-fplan]').hidden = !pr; r.querySelector('[name=fecha_pago]').required = !pr; };
    r.querySelector('[name=tipo]').onchange = syncT; syncT();
    r.querySelector('[name=proveedor]').focus();
  });
}
async function reclamaForm(f) {
  const r = document.getElementById('modal-root');
  return new Promise((res) => {
    r.innerHTML = `<div class="modal"><form class="box" style="width:min(460px,100%)"><h3>Reclamación de ${esc(f.proveedor || 'proveedor')}</h3>
      <p class="msg" style="margin:0">${eur(num(f.importe))}${ultimoEnvio(f) ? ' · enviada a financiero el ' + esc(fd(ultimoEnvio(f))) : ' · aún no enviada a financiero'}</p>
      <label class="fl">Quién reclama<input class="input" name="quien" value="${esc(f.proveedor || '')}"></label>
      <label class="fl">Qué dice<textarea class="input" name="nota" rows="3" placeholder="Por ejemplo: llevan 90 días sin cobrar"></textarea></label>
      <label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" name="reenviar" checked> Reenviar la solicitud de pago a financiero</label>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="cx">Cancelar</button><button class="btn primary">Guardar</button></div></form></div>`;
    r.querySelector('#cx').onclick = () => { r.innerHTML = ''; res(null); };
    r.querySelector('form').onsubmit = (e) => { e.preventDefault(); const d = new FormData(e.target); r.innerHTML = ''; res({ quien: String(d.get('quien') || '').trim(), nota: String(d.get('nota') || '').trim(), reenviar: !!d.get('reenviar') }); };
  });
}
/* PDF validado: copia del primer adjunto con el sello «Visto bueno» (obra-sello.js, en el navegador; el original no se toca).
   Si la obra está enlazada con Xima se guarda en los archivos de obra (así el correo lo adjunta desde Outlook);
   si no, en los archivos de la ficha. Devuelve la referencia o null. */
async function crearValidado(b, it, f) {
  const orig = (f.archivos || []).find((u) => isRef(u)); if (!orig) return null;
  const r = await fetch(await teamStorage(C.sb).url(orig)); if (!r.ok) throw new Error('no se pudo leer el PDF');
  const tipo = (r.headers.get('content-type') || '').split(';')[0] || (/\.pdf$/i.test(orig) ? 'application/pdf' : '');
  const S = await import('./obra-sello.js?v=2');
  const quienVB = f.validada_por || me();
  const at = f.validada_at ? new Date(f.validada_at) : new Date();
  const bytes = await S.sellar(new Uint8Array(await r.arrayBuffer()), tipo, { nombre: quien(quienVB), fecha: at.toLocaleDateString('es-ES') + ' ' + at.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }), detalle: `${OC.TIPO_LABEL[f.tipo || 'factura']}${f.concepto ? ' ' + f.concepto : ''} · ${eur(num(f.importe))}`, obra: it.name || '' });
  const file = new File([bytes], S.nombreValidado(decodeURIComponent(orig.split('/').pop()).replace(/^\d+-/, '')), { type: 'application/pdf' });
  if (it.data.xima_id) { try { return await obrasStorage(C.sb).upload(it.data.xima_id, file); } catch (e) { /* sin permiso de Xima: va a la ficha */ } }
  return await teamStorage(C.sb).upload(b.id, it.id, file);
}
const me = () => C.S.me.email.toLowerCase();
const stVer = (ref) => (isObraRef(ref) ? obrasStorage(C.sb) : teamStorage(C.sb)).ver(ref);
const stUrl = (ref) => (isObraRef(ref) ? obrasStorage(C.sb) : teamStorage(C.sb)).url(ref);
/* Correo a facturas@ con el PDF validado. Con Microsoft 365 se prepara el borrador en Outlook con el adjunto
   (función correo-borrador); si no hay Microsoft 365 conectado, se descarga un correo .eml con el adjunto que se abre
   en Outlook listo para enviar (sin pasar por el visor de PDF).
   Devuelve los datos del envío para el historial, o null si no se pudo. */
let SIN365 = false;
async function enviarFacturas(it, f, motivo, reenvio) {
  const s = salon(it.data.salon);
  const doc = OC.TIPO_LABEL[f.tipo || 'factura'];
  const asunto = `${reenvio ? 'RECORDATORIO · ' : ''}Pago ${doc.toLowerCase()}${f.concepto ? ' ' + f.concepto : ''} · ${f.proveedor || ''} · ${it.name}`;
  const texto = `Hola,\n\n${motivo}\n\nObra: ${it.name}${s ? '\nSalón: ' + s.nombre : ''}\nProveedor: ${f.proveedor || ''}\n${doc}: ${f.concepto || ''}\nImporte: ${eur(num(f.importe))}${f.fecha_pago ? '\nFecha de pago acordada con el proveedor: ' + fd(f.fecha_pago) : ''}\nVisto bueno de ${quien(f.validada_por) || 'Obras'} el ${fd(f.validada_at)}${(f.enviada || []).length ? '\nPrimer envío a financiero: ' + fd(f.enviada[0].at) : ''}${(f.reclamaciones || []).length ? '\nReclamaciones del proveedor: ' + f.reclamaciones.map((r) => fd(r.at)).join(', ') : ''}\n\nAdjunto el PDF validado.\n\nGracias.`;
  if (isObraRef(f.validado) && !SIN365) {
    const w = window.open('about:blank', '_blank');
    try {
      const { data, error } = await C.sb.functions.invoke('correo-borrador', { body: { action: 'draftNew', para: FACTURAS_MAIL, cc: '', asunto, texto, adjuntos: [f.validado] } });
      if (error || data?.error) throw new Error(data?.error || error.message);
      if (w && data.webLink) w.location = data.webLink; else if (w) w.close();
      C.toast(data.sinAdjuntar?.length ? 'Borrador listo, pero no se pudo adjuntar: ' + data.sinAdjuntar.join(', ') : 'Borrador listo en Outlook con el PDF validado: revísalo y pulsa Enviar');
      return { draft: data.id, weblink: data.webLink || null };
    } catch (e) { if (w) w.close(); SIN365 = true; /* sin Microsoft 365 conectado: correo .eml con el adjunto */ }
  }
  try {
    const r = await fetch(await stUrl(f.validado)); if (!r.ok) throw new Error('no se pudo leer el validado');
    const E = await import('./correo-eml.js?v=1');
    E.descargarEml({ para: FACTURAS_MAIL, cc: '', asunto, texto, adjuntos: [{ nombre: decodeURIComponent(f.validado.split('/').pop()).replace(/^\d+-/, ''), bytes: new Uint8Array(await r.arrayBuffer()) }] });
  } catch (e) { C.toast('No se pudo preparar el correo: ' + (e.message || e)); return null; }
  await C.confirmBox('Correo preparado', 'Se ha descargado un correo (.eml) con el PDF validado ya adjunto. Ábrelo desde las descargas del navegador: se abre en Outlook con el destinatario y el texto; revísalo y pulsa Enviar.\n\nPara que se abra solo en Outlook la próxima vez, conecta Microsoft 365 en Mi trabajo.');
  return { manual: true };
}
export function bindDrawer(root, b, it, rerender) {
  bindDecide(root, rerender);
  root.querySelector('#ob-pedir-obras')?.addEventListener('click', () => pedirAObras(it, rerender));
  root.querySelectorAll('.ob-pet[data-open]').forEach((x) => x.onclick = () => C.openItem(+x.dataset.open));
  if (isWorksBoard(b) && it.data.aprobacion?.estado === 'pedida') { const y = anioObra(b, it); if (!C.S.obrasPres || !(y in C.S.obrasPres)) loadPres(y).then(rerender); }
  root.querySelector('#ob-pedir')?.addEventListener('click', async () => {
    const imp = num(it.data.presupuesto_total); if (!imp) return C.toast('Falta el importe de la oferta');
    await C.setField(it.id, 'aprobacion', { estado: 'pedida', importe: imp, pedida_por: C.S.me.email.toLowerCase(), pedida_at: new Date().toISOString() });
    C.toast('Aprobación pedida: le llega a Jaime en Mi trabajo'); rerender();
  });
  root.querySelector('#ob-amobra')?.addEventListener('click', async () => {
    const ob = +b.settings.obras_board; if (!C.board(ob)) return C.toast('No hay tablero de obras configurado');
    if (!(await C.confirmBox('Pasar a Obras', `«${it.name}» se mueve al tablero de Obras, en el mismo grupo, con su historial y comentarios.`))) return;
    await C.updateItem(it.id, { board_id: ob, data: { ...it.data, quien_paga: it.data.quien_paga || (it.data.origen === 'Franquiciado' ? 'Franquiciado' : 'Provalliance') } });
    for (const s of C.S.items.filter((x) => x.parent_id === it.id)) await C.updateItem(s.id, { board_id: ob }, { noHist: true });
    C.toast('Pasada a Obras'); rerender();
  });
  const now = () => new Date().toISOString();
  const saveF = async (list, msg) => { await C.setField(it.id, 'facturas', list); if (msg) C.toast(msg); rerender(); };
  /* Tras guardar una línea: sube sus archivos (lib/storage, enlaces firmados) y enlaza el proveedor con la Agenda. */
  const completar = async (n) => {
    const files = n._files || []; delete n._files;
    for (const fl of files) {
      if (fl.size > 50 * 1024 * 1024) { C.toast(`«${fl.name}» pasa de 50 MB`); continue; }
      try { n.archivos = [...(n.archivos || []), await teamStorage(C.sb).upload(b.id, it.id, fl)]; } catch (er) { C.err(er); }
    }
    try { const eid = await empresaDe(b, n.proveedor); if (eid) { n.proveedor_id = eid; const cur = C.S.items.find((x) => x.id === it.id); if (cur && !cur.data.proveedor_ag) await C.setField(it.id, 'proveedor_ag', eid, { noHist: true }); } } catch (er) { C.err(er); }
    return n;
  };
  /* Facturas validadas antes del sello (18/12/2026): el validado se crea al enviarlas. */
  const asegurarValidado = async (f, list) => {
    if (f.validado) return true;
    try { const v = await crearValidado(b, it, f); if (!v) { C.toast('Adjunta antes el PDF de la factura («Editar»)'); return false; } f.validado = v; await C.setField(it.id, 'facturas', list); return true; }
    catch (e) { C.toast('No se pudo crear el PDF validado: ' + (e.message || e)); return false; }
  };
  if (MISUP === undefined && root.querySelector('.ob-facs')) cargarSup().then((s) => { if (s) rerender(); });
  /* Portal de proveedores (18/12/2026): solicitudes, ofertas, facturas y reclamaciones de la ficha.
     reclamarPortal: apunta la reclamación del proveedor en la línea y la reenvía a financiero con el correo de siempre. */
  if (root.querySelector('.pv[data-pv]')) import('./proveedores-equipo.js?v=20261222t').then((PV) => PV.montar(root, {
    C, b, it, rerender, eur, fd, quien, teamStorage, categorias: OC.CATEGORIAS,
    reclamarPortal: async (lineaId, quienTxt, nota) => {
      const list = facturas(C.S.items.find((x) => x.id === it.id) || it).map((x) => ({ ...x })); const f = list.find((x) => x.id === lineaId);
      if (!f) { C.toast('No encuentro la factura en la ficha'); return false; }
      if (!f.validada_at) { C.toast('La factura aún no tiene el visto bueno'); return false; }
      if (!(await asegurarValidado(f, list))) return false;
      f.reclamaciones = [...(f.reclamaciones || []), { at: now(), por: me(), quien: quienTxt, nota, portal: true }];
      const env = await enviarFacturas(it, f, `${quienTxt || 'El proveedor'} nos reclama el pago${nota ? ': «' + nota + '»' : ''}. Os reenvío la factura con el visto bueno de Obras.`, true);
      if (!env) return false;
      f.enviada = [...(f.enviada || []), { at: now(), por: me(), nota: 'Reenvío por reclamación del proveedor (portal)', para: FACTURAS_MAIL, adjunto: f.validado, ...env }];
      await C.setField(it.id, 'facturas', list); return true;
    },
  })).catch((e) => C.err?.(e));
  root.querySelectorAll('.ob-facs [data-sqv]').forEach((a) => a.onclick = async (e) => { e.preventDefault(); e.stopPropagation(); const w = window.open('about:blank', '_blank'); try { const u = stVer(a.dataset.sqv); if (w) w.location = u; else location.href = u; } catch (er) { if (w) w.close(); C.toast('No se pudo abrir el validado'); } });
  root.querySelectorAll('.ob-facs [data-fa]').forEach((btn) => btn.onclick = async () => {
    const a = btn.dataset.fa; const list = facturas(it).map((x) => ({ ...x }));
    const fid = btn.closest('[data-fid]')?.dataset.fid; const f = list.find((x) => x.id === fid);
    if (a === 'nueva') {
      const n = await facForm({ tipo: 'factura' }, 'Añadir presupuesto, certificación o factura', b); if (!n) return;
      await completar(n); if (n.fecha_pago) n.fecha_pago_cambios = [{ at: now(), por: me(), nueva: n.fecha_pago }];
      const nid = uid(); await saveF([...list, { ...n, id: nid, creada_at: now(), creada_por: me() }], 'Añadida');
      // lo primero tras subir una factura o certificación es su visto bueno (Jaime, 18/12/2026)
      if (OC.esCobro(n) && (n.archivos || []).length) setTimeout(() => document.querySelector(`.ob-facs [data-fid="${nid}"] [data-fa="validar"]`)?.click(), 300);
      return;
    }
    if (!f) return;
    if (a === 'editar') { const antes = f.fecha_pago; const n = await facForm(f, 'Editar', b); if (n) { await completar(n); if (n.fecha_pago && n.fecha_pago !== antes) n.fecha_pago_cambios = [...(f.fecha_pago_cambios || []), { at: now(), por: me(), antes: antes || null, nueva: n.fecha_pago }]; Object.assign(f, n); if (f.tipo === 'presupuesto') delete f.fecha_pago; await saveF(list, 'Guardada'); } return; }
    if (a === 'fecha') { const d = await C.ask('Fecha de pago acordada', 'Fecha acordada con el proveedor (AAAA-MM-DD)', f.fecha_pago || hoy()); if (d == null) return; if (!/^\d{4}-\d{2}-\d{2}$/.test(d.trim())) return C.toast('Escribe la fecha como AAAA-MM-DD'); if (d.trim() === f.fecha_pago) return; f.fecha_pago_cambios = [...(f.fecha_pago_cambios || []), { at: now(), por: me(), antes: f.fecha_pago || null, nueva: d.trim() }]; f.fecha_pago = d.trim(); await saveF(list, 'Fecha de pago guardada'); return; }
    if (a === 'borrar') { if (await C.confirmBox('Quitar', `¿Quitar ${f.proveedor || 'esta línea'} (${eur(num(f.importe))})?`)) await saveF(list.filter((x) => x.id !== fid), 'Quitada'); return; }
    if (a === 'pedirvb' || a === 'validar') {
      const sup = await cargarSup();
      let motivo = '';
      if (a === 'validar' && OC.esCobro(f) && sup) {
        const lim = limiteObra(it, list); const tras = validadoObra(list) + (num(f.importe) || 0);
        if (tras > lim + 0.005) motivo = `se pasa ${eur(tras - lim)} del presupuesto aceptado (${eur(lim)})`;
      }
      if (a === 'pedirvb' || motivo) {
        if (!sup) return C.toast('No tienes responsable asignado');
        const txt = a === 'pedirvb' ? `El presupuesto de ${f.proveedor || 'este proveedor'} por ${eur(num(f.importe))} lo acepta tu responsable. ¿Se lo pides a ${quien(sup)}?` : `Con esta ${f.tipo === 'certificacion' ? 'certificación' : 'factura'} lo validado ${motivo}. La tiene que validar tu responsable. ¿Pides el visto bueno extraordinario a ${quien(sup)}? (Otra opción: apuntar antes un presupuesto que amplíe la obra y que lo acepte.)`;
        if (!(await C.confirmBox(a === 'pedirvb' ? 'Pedir aceptación' : 'Pasa del presupuesto', txt))) return;
        f.vb_extra = { estado: 'pedida', a: sup, por: me(), at: now(), motivo: a === 'pedirvb' ? 'presupuesto' : motivo };
        await saveF(list, 'Pedido a ' + quien(sup) + ': le llega un aviso'); return;
      }
    }
    if (a === 'vbsi' || a === 'vbno') {
      if (a === 'vbno') { const n = await C.ask('No doy el visto bueno', 'Motivo (le llega a quien lo pidió)', ''); if (n == null) return; f.vb_extra = { ...f.vb_extra, estado: 'rechazada', decidida_at: now(), nota: n }; await saveF(list, 'Apuntado'); return; }
      f.vb_extra = { ...f.vb_extra, estado: 'aprobada', decidida_at: now() };
      Object.assign(f, { validada_at: now(), validada_por: me() });
      if (OC.esCobro(f)) { try { const v = await crearValidado(b, it, f); if (v) f.validado = v; } catch (e) { C.toast('Visto bueno dado, pero no se pudo crear el PDF validado: ' + (e.message || e)); } }
      await saveF(list, f.tipo === 'presupuesto' ? 'Presupuesto aceptado' : 'Visto bueno extraordinario dado'); return;
    }
    if (a === 'validar') { if (!(await C.confirmBox(f.tipo === 'presupuesto' ? 'Aceptar presupuesto' : 'Visto bueno', f.tipo === 'presupuesto' ? `Obras acepta el presupuesto de ${f.proveedor || 'este proveedor'} por ${eur(num(f.importe))}. Cuenta como coste comprometido de la obra.` : `Obras da el visto bueno a ${f.tipo === 'certificacion' ? 'la certificación' : 'la factura'} de ${f.proveedor || 'este proveedor'} por ${eur(num(f.importe))}. Después se puede enviar a financiero (contabilidad) para su pago.`))) return; Object.assign(f, { validada_at: now(), validada_por: me() });
      if (OC.esCobro(f)) { try { const v = await crearValidado(b, it, f); if (v) f.validado = v; else C.toast('Sin PDF adjunto: no hay archivo que sellar'); } catch (e) { C.toast('Visto bueno dado, pero no se pudo crear el PDF validado: ' + (e.message || e)); } }
      await saveF(list, f.validado ? 'Visto bueno dado: PDF validado creado' : 'Validada'); return; }
    if (a === 'enviar') {
      if (!(await asegurarValidado(f, list))) return;
      const re = (f.enviada || []).length;
      const env = await enviarFacturas(it, f, re ? 'Os reenvío esta factura, con el visto bueno de Obras, que sigue pendiente de pago.' : 'Os envío esta factura con el visto bueno de Obras para su pago.', re); if (!env) return;
      f.enviada = [...(f.enviada || []), { at: now(), por: me(), nota: re ? 'Reenvío' : '', para: FACTURAS_MAIL, adjunto: f.validado, ...env }];
      await saveF(list); return;
    }
    if (a === 'pagada') { const d = await C.ask('Pagada', 'Fecha del pago (AAAA-MM-DD)', hoy()); if (d == null) return; Object.assign(f, { pagada_at: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : hoy(), pagada_por: me() }); await saveF(list, 'Marcada como pagada'); return; }
    if (a === 'reclama') {
      const r = await reclamaForm(f); if (!r) return;
      f.reclamaciones = [...(f.reclamaciones || []), { at: now(), por: me(), quien: r.quien, nota: r.nota }];
      if (r.reenviar && await asegurarValidado(f, list)) {
        const env = await enviarFacturas(it, f, `${r.quien || 'El proveedor'} nos reclama el pago${r.nota ? ': «' + r.nota + '»' : ''}. Os reenvío la factura con el visto bueno de Obras.`, true);
        if (env) f.enviada = [...(f.enviada || []), { at: now(), por: me(), nota: 'Reenvío por reclamación del proveedor', para: FACTURAS_MAIL, adjunto: f.validado, ...env }];
      }
      await saveF(list, 'Reclamación apuntada');
    }
  });
}
/* Pasar a «Estancado» pide el motivo; al salir de «Estancado» se quita. Devuelve el parche final o null. */
export async function checkMove(b, it, patch) {
  if (!isWorksBoard(b) || !patch.group_id || patch.group_id === it.group_id) return patch;
  if (patch.group_id === 'estancado' && !it.data.motivo_parada) {
    const m = await C.ask('¿Por qué se estanca?', 'Motivo (por ejemplo «No se ejecuta» o «Esperando respuesta»)', ''); if (!m) return null;
    return { ...patch, data: { ...(patch.data || it.data), motivo_parada: m } };
  }
  if (it.group_id === 'estancado' && patch.group_id !== 'estancado' && it.data.motivo_parada) {
    const data = { ...(patch.data || it.data) }; delete data.motivo_parada; return { ...patch, data };
  }
  return patch;
}

function petOrigen(it) {
  if (!it.data.proyecto) return '';
  const p = C.S.items.find((x) => String(x.id) === String(it.data.proyecto)); if (!p) return '';
  return `<div class="ob-ap"><h4>Petición de Expansión${it.data.peticion ? ' · ' + esc(it.data.peticion) : ''}</h4><div>Proyecto <button type="button" class="btn sm" data-lkgo="${p.id}">${esc(p.name)} ↗</button>${(it.data.solicitante || []).length ? ' · pedido por ' + esc(it.data.solicitante.map(quien).join(', ')) : ''}${it.data.fecha_deseada ? ' · para el ' + esc(fd(it.data.fecha_deseada)) : ''}</div>${it.data.comentarios ? `<div class="sc">«${esc(it.data.comentarios)}»</div>` : ''}</div>`;
}

/* ---------- peticiones de Expansión a Obras (desde la ficha de un proyecto) ---------- */
const PETIC = ['Plano', 'Estudio de obra', 'Presupuesto', 'Obra'];
const pideObras = (b) => !!b?.settings?.pedir_obras;
const peticionesDe = (it) => C.S.items.filter((x) => !x.parent_id && String(x.data?.proyecto ?? '') === String(it.id) && isWorksBoard(C.board(x.board_id)));
export const espacioPide = (sid) => C?.S.boards.some((b) => b.space_id === sid && pideObras(b));
function petRow(o) {
  const b = C.board(o.board_id); const g = C.groupOf(b, o.group_id);
  return `<div class="ob-pet" data-open="${o.id}"><span class="dot" style="background:${g?.color || '#c4c4c4'}"></span><div><b>${esc(o.data.peticion || b?.name || 'Obra')}</b> <span class="sc">${esc(g?.title || '')}${o.data.fecha_deseada ? ' · para el ' + esc(fd(o.data.fecha_deseada)) : ''}</span>
    ${o.data.siguiente_paso ? `<div class="sc">Siguiente paso: ${esc(o.data.siguiente_paso)}</div>` : ''}</div><span class="sc">${esc(fd(o.updated_at || o.created_at))}</span></div>`;
}
function peticionesBlock(it) {
  const ps = peticionesDe(it);
  return `<div class="ob-ap"><h4>Peticiones a Obras</h4>${ps.map(petRow).join('') || '<div class="msg" style="margin:0">Todavía no has pedido nada a Obras para este proyecto.</div>'}
    <div class="acts"><button class="btn sm primary" id="ob-pedir-obras">🛠 Pedir a Obras</button></div></div>`;
}
async function pedirForm(it) {
  const r = document.getElementById('modal-root');
  return new Promise((res) => {
    r.innerHTML = `<div class="modal"><form class="box" style="width:min(460px,100%)"><h3>Pedir a Obras</h3><p class="msg" style="margin:0">${esc(it.name)}</p>
      <label class="fl">Qué necesitas<select class="input" name="tipo">${PETIC.map((p) => `<option>${p}</option>`).join('')}</select></label>
      <label class="fl">Para cuándo<input class="input" type="date" name="para"></label>
      <label class="fl">Explica lo que hace falta<textarea class="input" name="nota" rows="4" placeholder="Por ejemplo: plano de distribución para OMC, 110 m², tres puestos de lavado…"></textarea></label>
      <p class="msg" style="margin:0">Le llega a Obras como «Nueva». Verás aquí cómo va y podrás comentar; los planos y documentos los sube Obras en su ficha.</p>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="cx">Cancelar</button><button class="btn primary">Enviar a Obras</button></div></form></div>`;
    r.querySelector('#cx').onclick = () => { r.innerHTML = ''; res(null); };
    r.querySelector('form').onsubmit = (e) => { e.preventDefault(); const d = new FormData(e.target); r.innerHTML = ''; res({ tipo: d.get('tipo'), para: d.get('para') || null, nota: String(d.get('nota') || '').trim() }); };
  });
}
async function pedirAObras(it, rerender) {
  const v = await pedirForm(it); if (!v) return;
  const { data, error } = await C.sb.rpc('pedir_a_obras', { p_item: it.id, p_tipo: v.tipo, p_para: v.para, p_nota: v.nota || null });
  if (error) return C.err(error);
  const i = C.S.items.findIndex((x) => x.id === data.id); if (i >= 0) C.S.items[i] = data; else C.S.items.push(data);
  if (!C.board(data.board_id)) { const { data: bs } = await C.sb.from('boards').select('*'); if (bs) C.S.boards = bs.sort((a, z) => a.sort - z.sort); }
  C.toast(data.created_at && Date.now() - new Date(data.created_at).getTime() < 60000 ? 'Pedido a Obras' : 'Ya había una petición abierta de ese tipo: te la enseño');
  rerender();
}
export function renderPeticiones(el, sid, ctx) {
  C = ctx || C; css();
  const mine = new Set(C.S.boards.filter((b) => b.space_id === sid).map((b) => b.id));
  const proyectos = C.S.items.filter((x) => mine.has(x.board_id) && !x.parent_id);
  const byId = new Map(proyectos.map((p) => [String(p.id), p]));
  const list = C.S.items.filter((x) => !x.parent_id && isWorksBoard(C.board(x.board_id)) && byId.has(String(x.data?.proyecto ?? '')))
    .sort((a, z) => String(z.created_at || '').localeCompare(String(a.created_at || '')));
  const abiertas = list.filter((o) => ABIERTOS.includes(o.group_id));
  let h = `<div class="page">${C.headHtml('Peticiones a Obras', 'Lo que se ha pedido a Obras desde los proyectos: en qué está cada cosa. Se pide desde la ficha del proyecto, con «🛠 Pedir a Obras».')}
    <div class="card" style="padding:0;overflow:auto"><table class="ob-t"><thead><tr><th>Proyecto</th><th>Qué se pidió</th><th>Estado en Obras</th><th>Siguiente paso</th><th>Para cuándo</th><th>Pedido por</th></tr></thead><tbody>
    ${list.map((o) => { const p = byId.get(String(o.data.proyecto)); const b = C.board(o.board_id); const g = C.groupOf(b, o.group_id);
      return `<tr data-open="${o.id}"><td><b>${esc(p?.name || '')}</b></td><td>${esc(o.data.peticion || '')}</td><td><span class="dot" style="background:${g?.color || '#c4c4c4'}"></span>${esc(g?.title || '')}</td><td>${esc(o.data.siguiente_paso || '')}</td><td class="dt">${esc(fd(o.data.fecha_deseada))}</td><td>${esc((o.data.solicitante || []).map(quien).join(', '))}</td></tr>`; }).join('') || '<tr><td colspan="6"><div class="empty">Todavía no hay peticiones.</div></td></tr>'}
    </tbody></table></div><p class="msg">${abiertas.length} abiertas de ${list.length}.</p></div>`;
  el.innerHTML = h;
  el.querySelectorAll('[data-open]').forEach((r) => r.onclick = () => C.openItem(+r.dataset.open));
}

/* ---------- ficha de obra · pestaña «Presupuesto» (enlace con Xima) ----------
   La obra se enlaza con su proyecto de Xima (items.data.xima_id). El presupuesto de inversión viene de Xima
   (data.inv, que Xima guarda al pulsar Guardar) y el coste real de las líneas de la ficha (presupuestos, certificaciones, facturas). */
export const presupuestoTabHtml = () => { css(); return '<div id="ob-presx"><div class="empty">Cargando el presupuesto…</div></div>'; };
const ximaUrl = (id) => 'xima.html#proyecto-' + encodeURIComponent(id);
function kpisCoste(r) {
  const dv = r.desvio;
  return `<div class="ob-kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))">
    <div><span>Presupuesto (Xima)</span><b>${eur(r.presupuesto)}</b><small>inversión sin IVA</small></div>
    <div><span>Comprometido</span><b>${eur(r.comprometido)}</b><small>presupuestos aceptados</small></div>
    <div class="${dv > 0 ? 'bad' : ''}"><span>Desvío</span><b>${dv == null ? '—' : (dv > 0 ? '+' : '') + eur(dv)}</b><small>${dv == null ? 'sin presupuesto en Xima' : r.desvioPct.toFixed(1).replace('.', ',') + ' % · sobre lo previsto'}</small></div>
    <div><span>Facturado y certificado</span><b>${eur(r.facturado)}</b><small>${r.sinVB ? eur(r.sinVB) + ' sin visto bueno' : 'todo con visto bueno'}</small></div>
    <div><span>Pagado</span><b>${eur(r.pagado)}</b><small>pendiente ${eur(r.pendiente)}</small></div>
    <div class="${r.vencido ? 'bad' : r.reclamaciones ? 'warn' : ''}"><span>Vencido sin pagar</span><b>${eur(r.vencido)}</b><small>${r.reclamaciones} reclamaciones${r.sinFecha ? ` · ${r.sinFecha} sin fecha acordada` : ''}</small></div></div>`;
}
export async function bindPresupuestoTab(root, b, it, rerender) {
  const el = root.querySelector('#ob-presx'); if (!el) return;
  const puede = C.space(b.space_id);
  const { data: projs, error } = await C.sb.from('xima_docs').select('id, nombre:data->>nombre, modo:data->>modo, inv:data->inv').eq('col', 'projects');
  if (!root.contains(el)) return;
  if (error) { el.innerHTML = `<div class="msg">No se puede leer Xima (${esc(error.message)}). Pide al administrador acceso a Xima.</div>`; return; }
  const pr = (projs || []).find((p) => p.id === it.data.xima_id);
  const nuevo = `xima.html?nuevo=inversion&obra=${it.id}&nombre=${encodeURIComponent(it.name)}`;
  if (!pr) {
    el.innerHTML = `<div class="ob-ap"><h4>Presupuesto de la obra en Xima</h4>
      ${it.data.xima_id ? '<div class="msg" style="margin:0">El proyecto de Xima enlazado ya no existe.</div>' : '<div>Esta obra aún no tiene presupuesto en Xima. Crea uno «Sólo obra» o enlaza uno que ya exista.</div>'}
      ${puede ? `<div class="acts"><a class="btn sm primary" href="${esc(nuevo)}">+ Crear presupuesto en Xima (sólo obra)</a></div>
      <div class="acts" style="align-items:center"><select class="input" id="ob-xsel" style="max-width:340px"><option value="">Enlazar un proyecto de Xima…</option>${(projs || []).sort((a, z) => String(a.nombre).localeCompare(String(z.nombre))).map((p) => `<option value="${esc(p.id)}">${esc(p.nombre || 'Sin nombre')}${p.modo === 'inversion' ? ' · sólo obra' : ''}</option>`).join('')}</select><button class="btn sm" id="ob-xlink">Enlazar</button></div>` : ''}</div>`;
    el.querySelector('#ob-xlink')?.addEventListener('click', async () => { const v = el.querySelector('#ob-xsel').value; if (!v) return C.toast('Elige un proyecto'); await C.setField(it.id, 'xima_id', v); C.toast('Obra enlazada con Xima'); rerender(); });
    return;
  }
  const obras = C.S.items.filter((x) => !x.parent_id && x.data?.xima_id === pr.id && isWorksBoard(C.board(x.board_id)));
  if (!obras.some((x) => x.id === it.id)) obras.unshift(it);
  const inv = pr.inv || null; const r = OC.resumen(obras, inv?.bruta); const pv = OC.prevision(obras);
  el.innerHTML = `<div class="ob-ap"><h4>Presupuesto en Xima · ${esc(pr.nombre || 'proyecto')}</h4>
      <div class="acts"><a class="btn sm primary" href="${esc(ximaUrl(pr.id))}">Abrir en Xima ↗</a>${puede ? '<button class="btn sm" id="ob-xmail">Avisar a financiero de la previsión</button><button class="btn sm" id="ob-xrec">⬇ Reclamaciones</button><button class="btn sm ghost" id="ob-xunlink">Quitar enlace</button>' : ''}</div>
      ${!inv ? '<div class="msg" style="margin:0">Abre el proyecto en Xima y pulsa Guardar para traer aquí el presupuesto.</div>' : ''}
      ${obras.length > 1 ? `<div class="sc">El proyecto tiene ${obras.length} obras enlazadas; las cifras suman todas: ${obras.map((o) => esc(o.name)).join(' · ')}</div>` : ''}</div>
    ${kpisCoste(r)}
    <div class="ob-ap"><h4>Seguimiento por categoría</h4><div style="overflow:auto">${OC.tablaSeguimiento(OC.porCategoria(obras, inv?.partidas), { eur, esc, fecha: fd }) || '<div class="msg" style="margin:0">Añade los presupuestos de proveedor con su categoría y plan de pagos.</div>'}</div>${inv?.at ? `<div class="sc">Presupuesto de Xima guardado el ${esc(fd(new Date(inv.at).toISOString()))}. El desvío por categoría compara lo aceptado o facturado con la partida de Xima del mismo nombre.</div>` : ''}</div>
    <div class="ob-ap"><h4>Pagos previstos</h4>${pv.length ? `<table class="ob-t"><tbody>${pv.map((m) => `<tr style="${m.mes === 'vencido' ? 'color:var(--bad);font-weight:700' : ''}"><td>${esc(OC.mesLabel(m.mes))}<div class="sc">${m.lineas.map(({ f }) => esc((f.proveedor || 'Proveedor') + ' · ' + eur(num(f.importe)) + (f.tipo === 'plan' ? ' (plan, sin factura)' : ''))).join(' · ')}</div></td><td class="n">${eur(m.importe)}</td></tr>`).join('')}</tbody></table>` : '<div class="msg" style="margin:0">No hay pagos pendientes.</div>'}
      <div class="sc">Las facturas y certificaciones se apuntan en «Datos › Proveedores, certificaciones y facturas», con su fecha de pago acordada.</div></div>`;
  el.querySelector('#ob-xunlink')?.addEventListener('click', async () => { if (!(await C.confirmBox('Quitar enlace', `La obra deja de estar enlazada con «${pr.nombre || 'el proyecto'}» de Xima. No se borra nada.`))) return; await C.setField(it.id, 'xima_id', null); rerender(); });
  el.querySelector('#ob-xrec')?.addEventListener('click', () => { if (!r.reclamaciones) return C.toast('No hay reclamaciones apuntadas'); OC.descargar(`reclamaciones-${(pr.nombre || 'obra').replace(/[^\w\-]+/g, '-')}.csv`, OC.reclamacionesCSV(obras, quien)); });
  el.querySelector('#ob-xmail')?.addEventListener('click', () => {
    const to = C.space(b.space_id)?.settings?.email_financiero || '';
    const a = document.createElement('a');
    a.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent('Previsión de coste y pagos · ' + (pr.nombre || it.name))}&body=${encodeURIComponent(OC.avisoFinanciero(pr.nombre || it.name, obras, inv?.bruta, eur))}`;
    a.click();
    C.setField(it.id, 'avisos_financiero', [...(it.data.avisos_financiero || []), { at: new Date().toISOString(), por: C.S.me.email.toLowerCase(), previsto: r.previsto, pendiente: r.pendiente }]);
  });
}
