/* Synqalia · Cuenta de explotación del salón franquiciado (pestaña de la ficha del local)
   Conversación del área manager: datos → clúster de precios y salón homólogo → menú y precios → hoja de menú →
   cuenta → objetivos e incentivos → informe. Se guarda sola como borrador; al cerrarla queda congelada, con su
   seguimiento en el Historial y las acciones pactadas (ce_cerrar). Los cálculos están en cuenta-calc.js y las
   referencias de los salones propios llegan de ce_ficha(), sin sus ventas. Sin datos de negocio en este archivo.
   Las hojas de menú que dibuja Synqalia son una propuesta: el administrador carga aquí las de cada marca. */
import * as K from './cuenta-calc.js?v=1';
import { plantillasStorage } from './storage.js?v=20261224sil';

let C, X = null; // X = conversación abierta: { id, el, ref, prev, plant, lista, d, cerrada, … }
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const mirando = () => document.documentElement.classList.contains('sq-vercomo');
const esc = (s) => C.esc(s);
const N = (x, d = 0) => { const s = Math.abs(+x || 0).toFixed(d).split('.'); s[0] = s[0].replace(/\B(?=(\d{3})+$)/g, '.'); return (x < 0 && +(+x).toFixed(d) ? '−' : '') + s.join(','); };
const E = (x, d = 0) => (x == null || !isFinite(x) ? '' : N(x, d) + ' €');
const P = (x, d = 1) => (x == null || !isFinite(x) ? '' : N(x, d) + ' %');
const precio = (x) => (x == null ? '' : N(x, x % 1 ? 2 : 0) + ' €');
const fecha = (d) => new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const lista = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1]);

export const OPCIONES = [['datos', 'Datos del salón'], ['cluster', 'Clúster y homólogo'], ['menu', 'Menú y precios'], ['hoja', 'Hoja de menú'], ['cuenta', 'Cuenta de resultados'], ['obj', 'Objetivos e incentivos'], ['informe', 'Informe']];

/* ---------- estilos ---------- */
const PAPEL = `
.papel { container-type:inline-size; width:100%; aspect-ratio:210/297; background:#fff; color:#141414; overflow:hidden; position:relative; font-family:Manrope,Inter,system-ui,sans-serif; line-height:1.4; }
.papel header { padding:6cqw 7cqw 3.4cqw; display:grid; gap:1cqw; } .papel header b { font-size:7.4cqw; line-height:1; } .papel header span { font-size:2.1cqw; }
.papel .cols { columns:2; column-gap:6cqw; padding:3cqw 7cqw; } .papel section { break-inside:avoid; margin-bottom:3.6cqw; }
.papel h4 { margin:0 0 1cqw; font-size:2.7cqw; } .papel p { display:flex; align-items:baseline; gap:1cqw; margin:0; max-width:none; font-size:2.05cqw; line-height:1.75; color:inherit; }
.papel p i { flex:1; border-bottom:1px dotted currentColor; opacity:.35; } .papel p b { font-variant-numeric:tabular-nums; white-space:nowrap; }
.papel footer { position:absolute; inset:auto 7cqw 4cqw; font-size:1.6cqw; opacity:.7; }
.papel.a5 .cols { columns:1; padding-inline:9cqw; } .papel.a5 header { padding-inline:9cqw; } .papel.a5 section { margin-bottom:1.7cqw; } .papel.a5 h4 { font-size:3cqw; margin-bottom:.2cqw; } .papel.a5 p { font-size:3cqw; line-height:1.5; } .papel.a5 footer { font-size:2cqw; inset-inline:9cqw; }
.papel.ll { background:#faf8f4; } .papel.ll header b, .papel.ll h4 { font-family:"Bodoni MT",Didot,Georgia,serif; font-weight:500; } .papel.ll header { border-bottom:1px solid #141414; margin:0 7cqw; padding-inline:0; } .papel.ll h4 { font-size:3.3cqw; } .papel.a5.ll header { margin-inline:9cqw; }
.papel.jld header { background:#141414; color:#fff; padding-bottom:5cqw; } .papel.jld header b { font-weight:800; letter-spacing:-.03em; } .papel.jld h4 { font-weight:800; border-bottom:.5cqw solid #141414; padding-bottom:.6cqw; }
.papel.omc { background:#f2f6f5; } .papel.omc header b { font-weight:800; font-size:9cqw; letter-spacing:-.05em; } .papel.omc h4 { display:inline-block; background:#141414; color:#fff; border-radius:9cqw; padding:.5cqw 2cqw; font-size:2.3cqw; }
.papel.ll.a4 p { font-size:2.25cqw; line-height:1.85; } .papel.jld.a4 p { font-size:2.5cqw; line-height:2; } .papel.jld.a4 h4 { font-size:3.1cqw; } .papel.omc.a4 p { font-size:2.6cqw; line-height:2.2; } .papel.omc.a4 h4 { font-size:2.8cqw; } .papel.omc.a4 section { margin-bottom:5cqw; }
.papel > img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; } .papel.hecha > img { object-fit:contain; }
.papel.fondo .cols { position:absolute; inset:var(--ar) var(--la) var(--ab); columns:var(--co); padding:0; column-fill:balance; overflow:hidden; font-size:0; color:var(--tx); }
.papel.fondo p { font-size:calc(2.2cqw * var(--ta)) !important; line-height:1.75; } .papel.fondo h4 { font-size:calc(3cqw * var(--ta)) !important; } .papel.fondo section { margin-bottom:calc(2.6cqw * var(--ta)) !important; }`;
const INF = `
.ce-inf { background:#fff; color:#0e1116; color-scheme:light; --muted:#566176; --line:#e3e6ec; --soft:#f7f8fb; --panel:#fff; --ink:#0e1116; --ok:#1d7a4b; --warn:#8f5500; --bad:#b4232f; font-size:14px; line-height:1.45; display:grid; gap:18px; }
.ce-inf h1 { font-size:24px; line-height:1.2; margin:0; } .ce-inf h2 { font-size:16px; margin:0 0 6px; } .ce-inf p { margin:0; max-width:78ch; } .ce-inf section { display:grid; gap:8px; min-width:0; }
.ce-inf .sub { color:var(--muted); font-size:13px; } .ce-inf table { width:100%; border-collapse:collapse; font-size:13px; font-variant-numeric:tabular-nums; } .ce-inf th { text-align:left; color:var(--muted); font-size:12px; font-weight:600; padding:6px 8px; border-bottom:1px solid var(--line); text-transform:none; letter-spacing:0; background:none; }
.ce-inf td { padding:6px 8px; border-bottom:1px solid var(--line); vertical-align:top; } .ce-inf .n { text-align:right; } .ce-inf td.n { white-space:nowrap; } .ce-inf td:first-child { min-width:150px; } .ce-inf td small { display:block; color:var(--muted); font-size:12px; } .ce-inf tr { break-inside:avoid; }
.ce-inf .okr { break-inside:avoid; border-top:1px solid var(--line); padding-top:8px; } .ce-inf .okr ul { margin:4px 0 0; padding-left:20px; }
.ce-p { display:inline-block; border-radius:99px; padding:2px 9px; font-size:12.5px; font-weight:600; background:var(--soft); color:var(--muted); white-space:nowrap; } .ce-p.ok { background:color-mix(in srgb, var(--ok) 14%, var(--panel)); color:var(--ok); } .ce-p.warn { background:color-mix(in srgb, var(--warn) 15%, var(--panel)); color:var(--warn); } .ce-p.bad { background:color-mix(in srgb, var(--bad) 13%, var(--panel)); color:var(--bad); }`;
function css() {
  if (document.getElementById('ce-css')) return;
  const s = document.createElement('style'); s.id = 'ce-css';
  s.textContent = PAPEL + INF + `
.ce { --gold:#b8862b; display:grid; gap:12px; grid-template-columns:minmax(0,1fr); } .ce [data-sec]:not([hidden]) { display:grid; gap:12px; grid-template-columns:minmax(0,1fr); } .ce p { margin:0; max-width:80ch; }
.ce h3.t { margin:0; font-size:19px; font-weight:800; letter-spacing:-.01em; } .ce h4 { margin:4px 0 0; font-size:14px; } .ce .n { text-align:right; white-space:nowrap; } .ce td, .ce th { font-variant-numeric:tabular-nums; } .ce table.lc-t th { position:static; } .ce td, .ce th { overflow-wrap:normal; word-break:normal; } .ce table.lc-t th { white-space:nowrap; } .ce td:first-child { min-width:108px; } .ce td small { display:block; color:var(--muted); }
.ce-fila { display:flex; flex-wrap:wrap; gap:8px 12px; align-items:center; justify-content:space-between; } .ce-bot { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
.ce-k { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; } .ce-k > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:9px 12px; min-width:0; } .ce-k > .on { background:var(--accent-soft); border-color:var(--accent); } .ce-k span { display:block; color:var(--muted); font-size:12.5px; } .ce-k b { font-size:21px; font-variant-numeric:tabular-nums; }
.ce-2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr)); gap:12px; align-items:start; } .ce-g { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; } .ce-g3 { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr)); gap:10px; }
.ce label.f { display:grid; gap:3px; align-content:start; color:var(--muted); font-size:12.5px; } .ce label.f .input { width:100%; box-sizing:border-box; color:var(--ink); } .ce td .input { box-sizing:border-box; } .ce td .input.num { width:100px; text-align:right; }
.ce-q { border:1px solid var(--line); border-radius:10px; padding:10px; display:grid; gap:8px; align-content:start; } .ce-q.falta { border-color:var(--warn); background:color-mix(in srgb, var(--warn) 9%, var(--panel)); } .ce-av { color:var(--warn); font-weight:600; }
.ce-seg { display:flex; gap:2px; border:1px solid var(--line); border-radius:9px; padding:3px; } .ce-seg button { border:0; background:none; border-radius:7px; padding:6px 12px; font:inherit; font-size:13px; font-weight:600; color:var(--muted); cursor:pointer; } .ce-seg button[aria-pressed="true"] { background:var(--accent); color:var(--panel); }
.ce-s { overflow-x:auto; } .ce tr.tot td { font-weight:700; background:var(--soft); } .ce .win { color:var(--ok); } .ce .lose { color:var(--bad); } .ce-r { display:flex; justify-content:space-between; gap:14px; padding:7px 0; border-bottom:1px solid var(--line); }
.ce-h { display:grid; grid-template-columns:minmax(0,620px) minmax(240px,1fr); gap:14px; align-items:start; } .ce-h .papel { border:1px solid var(--line); box-shadow:0 2px 14px #0002; } .ce-chk { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; } .ce-chk fieldset { border:0; margin:0; padding:0; min-width:0; } .ce-chk legend { font-weight:700; padding:0 0 4px; } .ce-chk label { display:flex; gap:8px; align-items:center; min-height:30px; font-size:13px; } .ce input[type=checkbox], .ce input[type=radio] { width:17px; height:17px; flex:none; }
.ce-c { display:grid; grid-template-columns:minmax(80px,130px) minmax(0,1fr) 74px; gap:4px 10px; align-items:center; font-size:13px; } .ce-c i { height:12px; border-radius:3px; background:var(--accent); } .ce-c i.r { background:var(--gold); } .ce-c em { font-style:normal; text-align:right; font-variant-numeric:tabular-nums; } .ce-c .q { grid-row:span 2; font-weight:600; }
.ce details > summary { cursor:pointer; font-weight:600; color:var(--muted); padding:6px 0; } .ce .ce-hoja { border:1px solid var(--line); border-radius:8px; padding:clamp(16px,4vw,40px); max-width:880px; box-sizing:border-box; min-width:0; }
.ce .ce-hoja h4 { font-size:14px; } .ce-pst td { min-width:120px; } .ce-pst td:nth-child(3), .ce-pst td:nth-child(5) { min-width:200px; }
@media (max-width:1000px) { .ce-h { grid-template-columns:minmax(0,1fr); } }
@media (max-width:600px) { .ce .input { font-size:16px; } .ce-seg button { min-height:42px; } .ce-eq thead { display:none; } .ce-eq tr { display:grid; grid-template-columns:1fr 1fr; gap:6px 10px; padding:10px 0; border-bottom:1px solid var(--line); } .ce-eq td { border:0 !important; padding:0 !important; } .ce-eq td .input, .ce-eq td .input.num { width:100%; } .ce-eq td[data-l]::before { content:attr(data-l); display:block; color:var(--muted); font-size:12.5px; } .ce-eq td.n { text-align:left; } .ce-eq td.fte { display:none; } .ce-eq td:last-child { grid-column:1/-1; text-align:right; } }`;
  document.head.appendChild(s);
}

/* ---------- cargar y guardar ---------- */
export function cuerpo() {
  css();
  return `<div class="ce" id="ce"><div id="ce-cab"></div>${OPCIONES.map(([k]) => `<div data-sec="${k}"></div>`).join('')}</div>`;
}
export async function abrir(el, id, l, ctx, again) {
  C = ctx; const raiz = el.querySelector('#ce'); const cab = raiz.querySelector('#ce-cab');
  cab.innerHTML = '<p class="sub muted">Cargando la conversación…</p>';
  await vuelca().catch(() => {}); // si quedaba algo sin guardar, antes de leer
  const sb = C.sb;
  const [f, cu] = await Promise.all([sb.rpc('ce_ficha', { p_local: id }), sb.from('ce_cuentas').select('id,estado,datos,referencia,autor_email,updated_at,cerrada_at,visita_id').eq('company_id', EMPRESA()).eq('local_id', id).order('id', { ascending: false })]);
  if (f.error || cu.error) throw f.error || cu.error;
  if (!raiz.isConnected) return;
  if (!f.data.ref) { cab.innerHTML = `<div class="card"><h3>Sin marca de comparación</h3><p class="sub">Todavía no hay referencias de salones propios para la marca ${esc(l.marca || 'de este local')}.</p></div>`; return; }
  X = { id, l, el, raiz, again, ref: f.data.ref, prev: f.data.previo || {}, plant: f.data.plantillas || [], lista: cu.data || [], vistas: X?.vistas || new Map(), acc: {} };
  const bor = X.lista.find((x) => x.estado === 'borrador');
  elige(bor ? bor.id : 'nueva');
  enlaza();
}
function elige(cual) {
  const v = X.lista.find((x) => String(x.id) === String(cual));
  X.fila = v || null; X.cerrada = v?.estado === 'cerrada'; X.acc = {};
  X.R = X.cerrada && v.referencia ? v.referencia : X.ref;
  const previa = X.lista.find((x) => x.estado === 'cerrada'); // la conversación nueva parte de la última cerrada
  X.d = v ? { ...K.nueva(X.R), ...structuredClone(v.datos) } : K.nueva(X.R, X.prev, previa?.datos);
  X.sucio = false; X.nota = v ? (X.cerrada ? `Cerrada el ${fecha(v.cerrada_at)}` : `Borrador guardado el ${fecha(v.updated_at)}`) : 'Se guarda sola en cuanto escribas algo';
  pinta();
}
let tm = null, cola = Promise.resolve();
function toca() {
  if (X.cerrada) return;
  if (mirando()) { X.nota = 'Estás en «Ver como»: puedes probar, pero no se guarda'; return; }
  X.sucio = true; X.nota = 'Guardando…'; clearTimeout(tm); tm = setTimeout(() => vuelca().catch(() => {}), 900);
}
function vuelca() {
  clearTimeout(tm); const x = X; if (!x?.sucio) return cola;
  cola = cola.catch(() => {}).then(async () => {
    if (!x.sucio) return; x.sucio = false; const datos = structuredClone(x.d); const sb = C.sb;
    try {
      let r;
      if (x.fila) r = await sb.from('ce_cuentas').update({ datos }).eq('company_id', EMPRESA()).eq('id', x.fila.id).select('id,estado,updated_at');
      else r = await sb.from('ce_cuentas').insert({ company_id: EMPRESA(), local_id: x.id, datos }).select('id,estado,updated_at');
      if (r.error) throw r.error; if (!r.data?.length) throw new Error('No tienes permiso para guardar esta conversación, o ya está cerrada');
      if (!x.fila) { x.fila = { ...r.data[0], datos }; x.lista.unshift(x.fila); } else Object.assign(x.fila, { datos });
      x.nota = 'Guardado a las ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      x.sucio = true; x.nota = 'Sin guardar: ' + (e.code === '23505' ? 'otra persona ha abierto una conversación de este salón. Vuelve a abrir la pestaña.' : e.message || 'no hay conexión');
      if (x === X) nota(); throw e;
    }
    if (x === X) nota();
  });
  return cola;
}
const nota = () => { const n = X.raiz.querySelector('#ce-nota'); if (n) { n.textContent = X.nota; n.classList.toggle('ce-av', /^Sin guardar/.test(X.nota)); } };
addEventListener('beforeunload', (e) => { if (X?.sucio) { vuelca().catch(() => {}); e.preventDefault(); } });
addEventListener('hashchange', () => { if (X?.sucio) vuelca().catch((e) => C.err(e)); });

/* ---------- piezas ---------- */
const inp = (k, t, nota2 = '') => `<label class="f">${t}<input class="input" id="ce-${k}" data-k="${k}" type="number" min="0" step="any" inputmode="decimal" value="${X.d[k] ?? ''}">${nota2 ? `<small>${nota2}</small>` : ''}</label>`;
const sel = (k, t, ops) => `<label class="f">${t}<select class="input" id="ce-${k}" data-s="${k}">${ops.map(([v, x]) => `<option value="${v}" ${v === X.d[k] ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`;
const tabla = (cab, filas, cl = '', sinOrden = false) => `<div class="ce-s" tabindex="0"><table class="lc-t ${cl}" ${sinOrden ? 'data-nosort' : ''}><thead><tr>${cab.map((c) => { const n = c[0] === '>'; return `<th ${n ? 'class="n"' : ''}>${n ? c.slice(1) : c}</th>`; }).join('')}</tr></thead><tbody>${filas}</tbody></table></div>`;
const td = (x, n = 1) => `<td ${n ? 'class="n"' : ''}>${x}</td>`;
const seguir = (k, t) => `<div><button class="btn primary" data-ir="${k}">${t}</button></div>`;
const tit = (t, der = '') => `<div class="ce-fila"><h3 class="t">${t}</h3>${der}</div>`;
const parar = (t, k = 'datos') => `<div class="card"><p class="ce-av">${t}</p><div><button class="btn primary" data-ir="${k}">Completar los datos</button></div></div>`;
const ESTADO = { ok: 'Cumple', warn: 'Cerca', bad: 'Por mejorar' };
const nomCl = (c) => esc(c.nombre);

function semaforo(o) { // sale en el informe: el mínimo va con el convenio, nunca con sus sueldos
  const f = (i, x) => (i.f === 'e' ? E(x) : P(x));
  return tabla(['Indicador', '>Tu salón', `>Media de ${nomCl(o.c)}`, '>Objetivo', ''], K.indicadores({ ...X.d, modo: 'teo' }, X.R, o).map((i) => `<tr><td>${i.t}</td>${td(`<b>${f(i, i.v)}</b>`)}${td(i.m == null ? '' : i.tipo === 'sc' ? `${N(i.m)} por cada 100 tickets` : f(i, i.m))}${td(i.ob == null ? '' : `${i.mx ? 'Máx.' : 'Mín.'} ${i.f === 'e' ? E(i.ob) : P(i.ob, i.ob % 1 ? 1 : 0)}<small>${i.nota}</small>`)}<td>${i.st ? `<span class="ce-p ${i.st}">${ESTADO[i.st]}</span>` : ''}</td></tr>`).join(''), '', true);
}
function escala(d) {
  const m = K.minimo(d);
  return tabla(['Factura al mes, sin IVA', '>Euros', '>Comisión', '>Coste para el salón', '>Sobre lo que factura'], [1, 1.25, 1.5, 1.75, 2].map((f) => { const q = K.comision(d, f, m), t = m / 2 * 11 / 12 + q * (1 + d.pss / 100); return `<tr><td>${f === 1 ? 'El mínimo' : `Un ${N((f - 1) * 100)} % más`}</td>${td(E(m * f))}${td(`<b>${E(q)}</b>`)}${td(E(t))}${td(P(t / (m * f * 11 / 12) * 100))}</tr>`; }).join(''), '', true);
}
function puestos(o, propios = true) {
  const p = X.R.ajustes?.puestos; if (!p) return ''; const d = X.d, v = E(o.ac.v), prod = P(o.objP, 0); const tr = (t) => `${t[0]} € si el salón llega, ${t[1]} € más si lo pasa un 5 % y ${t[2]} € más si lo pasa un 10 %`; const S = (t) => t.reduce((a, b) => a + b, 0);
  const F = [];
  if (p.encargado) F.push(['Encargado que también atiende', `Su mínimo de estilista y ${v} de ventas del salón`, `Su comisión de estilista y, además, ${tr(p.encargado.tramos)}`, S(p.encargado.tramos), p.encargado.pagamos]);
  if (p.manager) F.push(['Manager que no atiende', `${v} de ventas del salón, masa salarial hasta el ${N(X.R.ajustes.personal ?? 50)} % y producto en el ${prod}`, `${tr(p.manager.tramos)}. Otros ${p.manager.extra} € si cumple masa salarial y producto`, S(p.manager.tramos) + p.manager.extra, p.manager.pagamos]);
  if (p.recepcion) F.push(['Recepción', `Producto en el ${prod}${o.salud != null ? ` y salud capilar en el ${N(o.objS)} % de los tickets` : ''}`, `${p.recepcion.ventas} € si el salón llega a sus ventas, ${p.recepcion.producto} € por producto${o.salud != null ? ` y ${p.recepcion.salud} € por salud capilar` : ''}`, p.recepcion.ventas + p.recepcion.producto + (o.salud != null ? p.recepcion.salud : 0), p.recepcion.pagamos]);
  return tabla(['Puesto', 'Objetivo', 'Incentivo al mes propuesto', '>Máximo', ...(propios ? ['Lo que pagamos en salones propios'] : [])], F.map((x) => `<tr><td><b>${x[0]}</b></td><td>${x[1]}</td><td>${x[2]}</td>${td(x[3] + ' €')}${propios ? `<td>${esc(x[4] || '')}</td>` : ''}</tr>`).join(''), 'ce-pst', true);
}

/* ---------- hoja de menú ---------- */
const MIA = { ar: 24, ab: 8, la: 9, co: 2, ta: 1, tx: '#141414' };
const plantilla = (c, fmt) => X.plant.find((p) => p.formato === fmt && p.cluster === c.clave) || X.plant.find((p) => p.formato === fmt && !p.cluster) || null;
function cartaHtml(c, fmt) {
  const ap = []; for (const s of X.R.servicios) { const p = c.precios[s.id]; if (p == null || X.d.off.includes(s.id) || (fmt === 'a5' && !s.mostrador)) continue; let g = ap.find((x) => x[0] === s.apartado); if (!g) ap.push(g = [s.apartado, []]); g[1].push(`<p><span>${esc(s.nombre)}</span><i></i><b>${precio(tarifa(s, p, c))}</b></p>`); }
  return ap.map(([t, l]) => `<section><h4>${esc(t)}</h4>${l.join('')}</section>`).join('');
}
const tarifa = (s, p, c) => (s.manual?.[c.clave] != null ? p : K.red(p)); // la tarifa puesta a mano sale tal cual; la media, a 50 céntimos
function hojaHtml(c, fmt) {
  const cfg = X.ref.cfg || {}, p = plantilla(c, fmt);
  if (p) {
    const src = X.vistas.get(p.vista) || ''; const img = `<img data-vista="${esc(p.vista)}" ${src ? `src="${src}"` : ''} alt="Plantilla de ${esc(X.ref.marca)}">`;
    if (p.tipo === 'hoja') return `<div class="papel hecha ${fmt}">${img}</div>`;
    const a = { ...MIA, co: fmt === 'a5' ? 1 : 2, ...p.ajuste };
    return `<div class="papel fondo ${fmt}" style="--ar:${+a.ar}%;--ab:${+a.ab}%;--la:${+a.la}%;--co:${+a.co};--ta:${+a.ta};--tx:${a.tx === '#ffffff' ? '#ffffff' : '#141414'}">${img}<div class="cols">${cartaHtml(c, fmt)}</div></div>`;
  }
  return `<div class="papel ${['ll', 'jld', 'omc'].includes(cfg.estilo) ? cfg.estilo : 'jld'} ${fmt}"><header><b>${esc(cfg.titulo || X.ref.marca)}</b><span>Servicios y precios</span></header><div class="cols">${cartaHtml(c, fmt)}</div><footer>Precios con IVA incluido. Te confirmamos el importe exacto en el diagnóstico, antes de empezar.</footer></div>`;
}
async function traeVistas() {
  const st = plantillasStorage(C.sb);
  await Promise.all([...X.raiz.querySelectorAll('img[data-vista]')].map(async (im) => {
    const r = im.dataset.vista; try { if (!X.vistas.has(r)) X.vistas.set(r, await st.url(r)); im.src = X.vistas.get(r); } catch (e) { im.alt = 'No se ha podido abrir la plantilla'; }
  }));
}

/* ---------- pantallas ---------- */
const V = {
  datos(o) {
    const d = X.d, R = X.R, cl = K.claves(R);
    const paga = (k, ke, t, u, m) => `<div class="ce-q ${d[ke] ? '' : 'falta'}">${sel(ke, t, [['', 'Sin preguntar'], ['si', m ? 'Lo paga aparte' : 'La paga aparte'], ['inc', 'Va dentro de la renta'], ['no', m ? 'No lo paga' : 'No la paga']])}${d[ke] === 'si' ? inp(k, u) : ''}</div>`;
    const kpi = [['FTE reales', N(o.fte, 2)], ['Tickets por estilista al mes', d.tk && o.vendedores ? N(d.tk / o.vendedores) : ''], ['Ticket medio (con IVA)', d.tk && d.ventas ? E(d.ventas * K.IVA / d.tk, 2) : ''], ['Ventas por FTE al mes', d.ventas && o.fte ? E(d.ventas / o.fte) : ''], ['Tasa de esfuerzo', d.renta == null ? '' : P(o.esf)], ['Masa salarial', d.ventas ? P(o.personal / d.ventas * 100) : '']];
    return `${tit('Datos del salón')}<div class="ce-k">${kpi.map(([t, v]) => `<div><span>${t}</span><b>${v || '—'}</b></div>`).join('')}</div>
    <div class="ce-2"><div class="card"><h3>El local</h3><div class="ce-g">${sel('ub', 'Calle o centro comercial', [['', 'Sin indicar'], ['K', 'Calle'], ['C', 'Centro comercial']])}${inp('royalty', 'Royalty al mes (€)', X.prev.royalty != null ? 'Viene de la ficha' : 'No está en la ficha')}</div>
      <h4>Lo que paga por el local</h4><div class="ce-g3"><div class="ce-q ${d.renta == null ? 'falta' : ''}">${inp('renta', '1. Renta (€ al mes)')}</div>${paga('com', 'comE', '2. Comunidad', '€ al mes')}${paga('ibi', 'ibiE', '3. IBI', '€ al año', 1)}</div>
      ${o.faltaAlquiler.length ? `<p class="ce-av">Falta preguntar: ${lista(o.faltaAlquiler)}. Hasta entonces no se puede cerrar el informe.</p>` : d.ventas ? `<p class="sub">En total, ${E(o.alq)} al mes: el ${P(o.esf)} de sus ventas.</p>` : ''}</div>
    <div class="card"><h3>Ventas y tickets de un mes medio</h3><div class="ce-g">${inp('ventas', 'Ventas sin IVA (€)', X.prev.ventas != null ? 'Media de los tres últimos meses' : '')}${inp('tk', 'Tickets en total', X.prev.tk != null ? 'Media de los tres últimos meses' : '')}${inp('pprod', '% de venta en producto')}${R.cfg?.obj_salud != null ? inp('psc', '% de tickets con tratamiento capilar') : ''}${inp('compras', 'Compras al mes (€)', X.prev.compras != null ? 'Media de la ficha, 12 meses' : 'No están en la ficha')}</div>
      <h4>Gastos que no hace falta preguntar</h4><div class="ce-g">${inp('pcogs', 'Producto y consumo (% de ventas)', d.ventas ? E(d.ventas * d.pcogs / 100) + ' al mes' : '')}${inp('popex', 'Gastos operativos (% de ventas)', d.ventas ? E(d.ventas * d.popex / 100) + ' al mes' : '')}</div><p class="sub">Gastos operativos: agua, luz, reparaciones y similares.</p></div></div>
    <div class="card"><div class="ce-fila"><h3>Equipo</h3><div class="ce-seg" role="group" aria-label="Cómo se calcula la masa salarial"><button data-modo="real" aria-pressed="${d.modo === 'real'}">Con sus sueldos</button><button data-modo="teo" aria-pressed="${d.modo === 'teo'}">Teórica, ${N(d.pper)} %</button></div></div>
      ${tabla(['Nombre', 'Puesto', '>Horas/semana', '>FTE', '>Bruto al año (€)', ''], d.w.map((w, i) => `<tr><td><input class="input" id="ce-w${i}n" data-w="${i}" data-f="n" aria-label="Nombre" maxlength="60" value="${esc(w.n)}"></td><td><select class="input" id="ce-w${i}p" data-w="${i}" data-f="p" aria-label="Puesto de ${esc(w.n)}">${K.PUESTOS.map((p) => `<option ${p === w.p ? 'selected' : ''}>${p}</option>`).join('')}</select></td><td class="n" data-l="Horas/semana"><input class="input num" id="ce-w${i}h" data-w="${i}" data-f="h" type="number" min="1" max="60" aria-label="Horas de ${esc(w.n)}" value="${w.h}"></td><td class="n fte">${N(w.h / d.jor, 2)}</td><td class="n" data-l="Bruto al año (€)"><input class="input num" id="ce-w${i}b" data-w="${i}" data-f="b" type="number" min="0" step="any" aria-label="Bruto al año de ${esc(w.n)}" placeholder="Falta" value="${w.b || ''}"></td><td><button class="btn ghost sm" data-quita="${i}" aria-label="Quitar a ${esc(w.n)}">✕</button></td></tr>`).join(''), 'ce-eq', true)}
      <div class="ce-bot"><button class="btn" data-mas="Estilista">+ Estilista</button><button class="btn" data-mas="Auxiliar">+ Auxiliar</button><button class="btn" data-mas="Recepción">+ Recepción</button>${inp('jor', '1 FTE son (h/semana)')}</div>
      <h4>Sistema de comisiones</h4><div class="ce-g">${sel('sis', 'Cómo cobran la comisión', Object.entries(K.SISTEMAS))}${['cero', 'umbral', 'menos'].includes(d.sis) ? inp('pcom', '% sobre servicios sin IVA') : ''}${d.sis === 'umbral' ? inp('umb', 'Umbral al mes, jornada completa (€)') : ''}${d.sis !== 'nose' ? inp('pcomp', '% sobre producto') : ''}</div>
      ${d.sis === 'tabla' ? `<div class="ce-g3">${d.tr.map((t, i) => `<div class="ce-q"><label class="f">Desde (€ al mes)<input class="input" id="ce-t${i}0" data-tr="${i}" data-f="0" type="number" min="0" value="${t[0]}"></label><label class="f">% sobre todo el servicio<input class="input" id="ce-t${i}1" data-tr="${i}" data-f="1" type="number" min="0" value="${t[1]}"></label></div>`).join('')}</div>` : ''}</div>
    ${d.ventas && d.tk ? `<div class="card"><h3>Reparto por estilista y masa salarial</h3><div class="ce-k"><div class="${o.usa ? 'on' : ''}"><span>Con sus sueldos</span><b>${o.sinSueldo ? 'Incompleta' : E(o.detallada)}</b><span>${o.sinSueldo ? `Falta el sueldo de ${o.sinSueldo} ${o.sinSueldo > 1 ? 'personas' : 'persona'}` : P(o.detallada / d.ventas * 100) + ' de sus ventas'}</span></div><div class="${o.usa ? '' : 'on'}"><span>Teórica</span><b>${E(o.teorica)}</b><span>${P(d.pper)} de sus ventas</span></div></div>
      ${d.modo === 'real' && o.sinSueldo ? '<p class="ce-av">Faltan sueldos, así que la cuenta usa la masa salarial teórica.</p>' : ''}${d.sis === 'nose' ? '<p class="ce-av">Sin el sistema de comisiones, el coste con sus sueldos sale más bajo de lo real.</p>' : ''}
      ${tabla(['Persona', '>Tickets/mes', '>Ventas/mes', '>Comisión/mes', '>Coste/mes', '>Coste sobre su venta'], o.eq.map((e) => `<tr><td>${esc(e.x.n)}<small>${esc(e.x.p)}</small></td>${td(e.q ? N(e.tk) : '')}${td(e.q ? E(e.v) : '')}${td(e.q && !K.titular(e.x) && d.sis !== 'nose' ? E(e.c) : '')}${td(e.x.b ? E(e.coste) : '<span class="ce-p warn">Falta sueldo</span>')}${td(e.q && e.x.b ? P(e.coste / e.v * 100) : '')}</tr>`).join(''))}
      <p class="sub">Tickets y ventas se reparten según las horas de quienes atienden. Al sueldo y la comisión se les suma un ${N(d.pss, 2)} % de Seguridad Social de empresa; al titular no, porque suele ser autónomo.</p></div>` : ''}
    <div class="card"><h3>Precios y mezcla de servicios</h3>${tabla(['Servicio', '>Precio con IVA (€)', '>% de tickets'], cl.map((s) => `<tr><td>${esc(s.nombre)}</td>${[0, 1].map((i) => `<td class="n"><input class="input num" id="ce-sv${s.clave}${i}" data-sv="${s.clave}" data-f="${i}" type="number" min="0" step="any" inputmode="decimal" placeholder="Falta" aria-label="${i ? '% de tickets con' : 'Precio de'} ${esc(s.nombre)}" value="${d.sv[s.clave]?.[i] ?? ''}"></td>`).join('')}</tr>`).join(''), '', true)}
      <p class="sub">Son los servicios que más pesan en los salones propios de ${esc(R.referencia)}. Si no hace alguno, pon 0 en % de tickets.${R.referencia !== R.marca ? ` ${esc(R.marca)} se compara con ${esc(R.referencia)}.` : ''}</p>
      ${o.faltaPrecio.length ? `<p class="ce-av">Para calcular el clúster falta: ${esc(lista(o.faltaPrecio))}.</p>` : ''}<div><button class="btn primary" data-ir="cluster" ${o.faltaPrecio.length ? 'disabled' : ''}>Calcular su clúster</button></div></div>`;
  },
  cluster(o) {
    const d = X.d, R = X.R, cl = K.claves(R);
    const otros = `<details ${o.c ? '' : 'open'}><summary>Ver los clústeres de ${esc(R.referencia)} o elegir otro</summary>${tabla(['Clúster', '>Salones', ...cl.map((s) => '>' + esc(s.nombre)), '>Diferencia', ''], o.cs.map((c) => `<tr><td>${nomCl(c)}</td>${td(c.n)}${cl.map((s) => td(E(c.sv[s.clave][0], 1))).join('')}${td(c.d == null || o.faltaPrecio.length ? '' : P(100 * (Math.exp(c.d) - 1), 0))}<td>${c.clave === o.c?.clave ? '<span class="ce-p ok">Elegido</span>' : `<button class="btn sm" data-cl="${esc(c.clave)}">Elegir</button>`}</td></tr>`).join(''))}${d.cl && o.rec ? '<div><button class="btn sm" data-cl="">Volver al que más se aproxima</button></div>' : ''}</details>`;
    if (!o.c) return tit('Clúster y homólogo') + parar(`Se calcula cuando estén todos los precios. Falta: ${esc(lista(o.faltaPrecio))}.`) + `<div class="card"><p class="sub">Si ya sabes cuál le corresponde, puedes elegirlo sin esperar.</p>${otros}</div>`;
    const c = o.c, h = o.hom[0], es = c.clave === o.rec?.clave; const caro = cl.filter((s) => o.ks.includes(s.clave) && d.sv[s.clave][0] > c.sv[s.clave][0] * 1.005).map((s) => s.nombre.toLowerCase());
    const mx = h ? Math.max(1, ...cl.flatMap((s) => [d.sv[s.clave]?.[0] || 0, h.precios?.[s.clave] || 0])) : 1;
    return `${tit(es ? `El clúster que más se aproxima: ${nomCl(c)}` : `Clúster elegido: ${nomCl(c)}`)}<p>${es ? (o.cs.length > 1 ? `De los ${o.cs.length} clústeres de ${esc(R.referencia)}, es el de precios más parecidos a los suyos: ${P(100 * (Math.exp(c.d) - 1), 0)} de diferencia media.` : `${esc(R.referencia)} solo tiene un grupo de precios.`) : o.rec ? `El que más se aproxima por precio es ${nomCl(o.rec)}.` : 'Elegido a mano; todavía faltan precios de este salón.'}${caro.length ? ` Ya cobra más que el clúster en ${esc(lista(caro))}: ahí se mantiene su precio.` : ''}</p>
    <div class="card"><h3>Precios de ${nomCl(c)} para estos servicios</h3>${tabla(['Servicio', '>Su precio', '>Precio sugerido', '>Diferencia', '>% tickets, él', '>% tickets, clúster'], cl.map((s) => { const y = o.ks.includes(s.clave), v = d.sv[s.clave] || [], q = c.precios[s.id] == null ? null : tarifa(s, c.precios[s.id], c); return `<tr><td>${esc(s.nombre)}</td>${td(y ? E(v[0], 2) : v[1] === 0 ? 'No lo hace' : '')}${td(`<b>${E(q, 2)}</b>`)}${td(y && q ? P((q / v[0] - 1) * 100, 0) : '')}${td(P(v[1]))}${td(P(c.sv[s.clave][1]))}</tr>`; }).join(''))}<p class="sub">${deDonde(c)}</p>${otros}</div>
    ${h && o.ks.length ? `<div class="ce-2"><div class="card"><div class="ce-fila"><h3>Salón homólogo: ${esc(h.nombre)}</h3><span class="ce-p">${h.par} % parecido</span></div><div class="ce-c">${cl.filter((s) => h.precios?.[s.clave]).slice(0, 4).map((s) => { const a = d.sv[s.clave]?.[0] || 0, b = h.precios[s.clave]; return `<span class="q">${esc(s.nombre)}</span><i style="width:${a / mx * 100}%"></i><em>${a ? E(a, 1) : ''}</em><i class="r" style="width:${b / mx * 100}%"></i><em>${E(b, 1)}</em>`; }).join('')}</div><p class="sub"><span style="color:var(--accent)">■</span> Este salón <span style="color:var(--gold)">■</span> ${esc(h.nombre)}</p>${h.res < 5 ? `<p class="sub">Este homólogo sirve para comparar, no como ejemplo: después de renta y gastos le queda un ${P(h.res)}. Por eso lo aconsejado sale de la media del clúster.</p>` : ''}</div>
      <div class="card"><h3>Los más parecidos</h3>${tabla(['Salón propio', '>Parecido', 'Ubicación', '>Tasa de esfuerzo', '>FTE', '>Ticket', '>Personal'], o.hom.slice(0, 5).map((x) => `<tr><td>${esc(x.nombre)}<small>${esc(o.cs.find((q) => q.clave === x.cluster)?.nombre || '')}</small></td>${td(x.par + ' %')}<td>${{ C: 'C. comercial', K: 'Calle' }[x.ub] || ''}</td>${td(P(x.alq))}${td(N(x.fte, 1))}${td(E(x.tm, 1))}${td(P(x.masa))}</tr>`).join(''))}<p class="sub">Pesan sobre todo los precios; después, la ubicación, la tasa de esfuerzo y el tamaño.</p></div></div>` : ''}${seguir('menu', 'Ver menú y precios')}`;
  },
  menu(o) {
    if (!o.c) return tit('Menú y precios') + parar('Primero hay que calcular o elegir su clúster.', 'cluster').replace('Completar los datos', 'Ir al clúster');
    const c = o.c, d = X.d; let faltan = 0;
    const filas = X.R.servicios.map((s) => { const p0 = c.precios[s.id]; if (p0 == null) return ''; const p = tarifa(s, p0, c), v = s.clave ? d.sv[s.clave] || [] : [d.tarifa[s.id], 1], a = v[1] === 0 ? null : v[0] || null; if (a == null) faltan++;
      return `<tr><td>${esc(s.nombre)}</td><td>${esc(s.apartado)}</td><td class="n">${s.clave ? E(a, 2) : `<input class="input num" id="ce-ta${s.id}" data-ta="${s.id}" type="number" min="0" step="any" inputmode="decimal" aria-label="Precio de ${esc(s.nombre)}" value="${d.tarifa[s.id] ?? ''}">`}</td>${td(`<b>${E(p, 2)}</b>`)}${td(a == null ? '' : P((p / a - 1) * 100))}<td>${a == null ? '<span class="ce-p">Añadir a su menú</span>' : a > p ? '<span class="ce-p ok">Ya cobra más: puede mantenerlo</span>' : a === p ? '<span class="ce-p ok">Igual que el clúster</span>' : '<span class="ce-p warn">Llevar al clúster</span>'}</td></tr>`; }).join('');
    return `${tit(`Menú de la red con precios de ${nomCl(c)}`)}<p>${faltan ? `De ${faltan} servicios no tenemos su precio: escríbelo si lo hace, o propón añadirlo. ` : ''}El precio sugerido es siempre el del clúster elegido.</p><div class="card">${tabla(['Servicio', 'Apartado', '>Su precio', '>Precio sugerido', '>Cambio', 'Qué hacer'], filas)}<p class="sub">${deDonde(c)}</p></div>${seguir('hoja', 'Ver la hoja de menú')}`;
  },
  hoja(o) {
    if (!o.c) return tit('Hoja de menú') + parar('Primero hay que calcular o elegir su clúster.', 'cluster').replace('Completar los datos', 'Ir al clúster');
    const c = o.c, d = X.d, p = plantilla(c, d.fmt), ap = [...new Set(X.R.servicios.map((s) => s.apartado))];
    return `${tit(`Hoja de menú con precios de ${nomCl(c)}`, `<span class="ce-p ${p ? 'ok' : 'warn'}">${p ? `Plantilla: ${esc(p.nombre)}` : 'Propuesta de plantilla, sin el diseño oficial'}</span>`)}
    <div class="ce-fila"><div class="ce-seg" role="group" aria-label="Formato"><button data-fmt="a4" aria-pressed="${d.fmt === 'a4'}">DIN A4, carta completa</button><button data-fmt="a5" aria-pressed="${d.fmt === 'a5'}">Mostrador, A5</button></div><button class="btn primary" data-impr="hoja">Imprimir o guardar en PDF</button></div>
    <div class="ce-h"><div>${hojaHtml(c, d.fmt)}</div><div style="display:grid;gap:12px">${p?.tipo === 'hoja' ? `<div class="card"><h3>Hoja terminada</h3><p class="sub">Es el archivo que se cargó, con los precios que trae dentro. Si cambian los precios del clúster, hay que cargar la hoja nueva.</p></div>` : `<div class="card"><h3>Qué servicios salen</h3><div class="ce-chk">${ap.map((a) => { const l = X.R.servicios.filter((s) => s.apartado === a && c.precios[s.id] != null && (d.fmt === 'a4' || s.mostrador)); return l.length ? `<fieldset><legend>${esc(a)}</legend>${l.map((s) => `<label><input type="checkbox" id="ce-of${s.id}" data-off="${s.id}" ${d.off.includes(s.id) ? '' : 'checked'}>${esc(s.nombre)}</label>`).join('')}</fieldset>` : ''; }).join('')}</div></div>`}
      ${isAdmin() && !mirando() && !X.cerrada ? admPlantilla(c, d.fmt, p) : ''}</div></div>${isAdmin() && !mirando() && !X.cerrada ? admServicios(c) : ''}${seguir('cuenta', 'Ver la cuenta de resultados')}`;
  },
  cuenta(o) {
    if (!o.ac) return tit('Cuenta de resultados') + parar(`Para hacer la cuenta falta: ${esc(lista([...o.faltaCuenta, ...o.faltaPrecio.map((x) => 'precio de ' + x.toLowerCase())]))}.`);
    const d = X.d, c = o.c, dif = o.ac.r - o.real.r, ti = d.w.filter(K.titular).reduce((t, x) => t + (+x.b || 0), 0) / 12;
    const L = [['Ventas sin IVA', 'v', 'Lo dice el salón'], ['Masa salarial, con titular', 'per', o.usa ? 'Sus sueldos y comisiones' : `Teórica, ${N(d.pper)} %`], ['Producto y consumo', 'cogs', `Estándar, ${N(d.pcogs)} %`], ['Renta, comunidad e IBI', 'alq', o.faltaAlquiler.length ? 'Falta: ' + lista(o.faltaAlquiler) : 'Lo dice el salón'], ['Gastos operativos', 'otros', `Estándar, ${N(d.popex)} %`], ['Royalty', 'roy', 'De la ficha'], ['Resultado del salón', 'r', '']];
    const mej = [['Precios del clúster', o.dP], ['Clientes que se pueden perder', o.dL], o.color != null && [`Más color: del ${N(o.color, 1)} % al ${N(o.colorA, 1)} % de los tickets`, o.dC], o.salud != null && [`Más salud capilar: del ${N(o.salud)} % al ${N(o.saludA)} % de los tickets`, o.dS], [`Más producto: del ${N(d.pprod, 1)} % al ${N(o.pprodA, 1)} % de la venta`, o.dR]].filter(Boolean);
    return `${tit('Cuenta de resultados, mes medio')}<div class="ce-k"><div><span>Hoy</span><b class="${o.real.r < 0 ? 'lose' : ''}">${E(o.real.r)}</b><span>${P(o.real.r / o.real.v * 100)} de sus ventas</span></div><div><span>Como un salón propio de ${nomCl(c)}</span><b>${E(o.red.r)}</b><span>Con sus FTE, su renta y su royalty</span></div><div class="on"><span>Aconsejado</span><b>${E(o.ac.r)}</b><span>${dif >= 0 ? '+' : ''}${E(dif)} al mes, ${E(dif * 12)} al año</span></div></div>
    <div class="card">${tabla(['Al mes', '>Hoy', '>%', '>Estimado red', '>%', '>Aconsejado', '>%', '>Aconsejado − hoy'], L.map(([t, k, n]) => { const z = o.ac[k] - o.real[k]; return `<tr class="${k === 'r' || k === 'v' ? 'tot' : ''}"><td>${t}${n ? `<small ${n.startsWith('Falta') ? 'class="lose"' : ''}>${n}</small>` : ''}</td>${[o.real, o.red, o.ac].map((x) => td(E(x[k])) + td(P(x[k] / x.v * 100))).join('')}${td((z > 0 ? '+' : '') + E(z))}</tr>`; }).join(''), '', true)}<p class="sub">Para no perder dinero necesita vender ${E(o.equilibrio)} al mes; hoy vende ${E(d.ventas)}.${o.usa && ti ? ` Sin contar el sueldo del titular, el resultado sería ${E(o.real.r + ti)}.` : ''}${c.de === 'marca' ? ` ${nomCl(c)} tiene ${c.n === 1 ? 'un solo salón' : 'dos salones'}: los porcentajes de «Estimado red» son la media de toda la marca${o.cs.length === 1 ? ', así que son orientativos' : ''}.` : ''}</p></div>
    <div class="ce-2"><div class="card"><h3>De dónde sale la mejora de ventas</h3>${mej.map(([t, x]) => `<div class="ce-r"><span>${t}</span><b class="${x < 0 ? 'lose' : 'win'}">${x >= 0 ? '+' : ''}${E(x)}</b></div>`).join('')}</div><div class="card"><h3>Supuestos que decides tú</h3><div class="ce-g">${inp('pierde', 'Clientes que se pierden (%)')}${inp('camino', 'Camino hacia el objetivo en un año (%)')}</div><p class="sub">${o.usa ? 'Las comisiones suben con la venta según su sistema' : 'Un 10 % de la venta extra va a comisiones del equipo'} y la plantilla no cambia. Es una estimación: depende de que se cumplan los objetivos.</p></div></div>${seguir('obj', 'Ver objetivos e incentivos')}`;
  },
  obj(o) {
    const d = X.d, m = K.minimo(d);
    return `${tit('Objetivos mínimos e incentivos')}<p>Cada estilista tiene que facturar al año el doble de lo que cuesta. Como trabaja 11 meses y descansa uno, se divide entre 11.</p>
    <div class="ce-k"><div class="on"><span>Mínimo al mes, jornada completa</span><b>${E(m)}</b><span>Sin IVA. Con IVA, ${E(m * K.IVA)}</span></div><div><span>Coste al año</span><b>${E(m * 11 / 2)}</b><span>${E(d.conv)} de convenio más ${N(d.pss, 2)} % de Seguridad Social</span></div><div><span>Debe facturar al año</span><b>${E(m * 11)}</b><span>Servicios y producto, sin IVA</span></div></div>
    <div class="card"><h3>Cómo va cada estilista</h3>${d.ventas && o.vendedores ? tabla(['Persona', '>Horas', '>Mínimo al mes', '>Factura por mes trabajado', '>Veces su coste', ''], o.eq.filter((e) => K.vende(e.x)).map((e) => { const q = K.minimo(d, e.x), v = e.v * 12 / 11; return `<tr><td>${esc(e.x.n)}</td>${td(N(e.x.h))}${td(E(q))}${td(E(v))}${td(N(v / q * 2, 2))}<td>${v >= q ? '<span class="ce-p ok">Llega</span>' : `<span class="ce-p bad">Le faltan ${E(q - v)}</span>`}</td></tr>`; }).join('')) : '<p class="ce-av">Faltan las ventas del mes o el equipo.</p>'}<p class="sub">${d.modo === 'real' ? 'Usa el sueldo base de cada uno; si falta, el del convenio.' : 'Usa el salario del convenio.'} La venta se reparte por horas: no es la que ha hecho cada persona.</p><div class="ce-g">${inp('conv', 'Salario de convenio al año (€)', esc(X.R.ajustes?.convenio_txt || ''))}</div></div>
    <div class="card"><h3>Incentivo para estilistas: escalado a partir del mínimo</h3>${escala(d)}<div class="ce-g">${inp('c1', '% del mínimo a un 25 % más')}${inp('c2', '% del 25 al 50 % más')}${inp('c3', '% a partir del 50 % más')}</div><p class="sub">Cada porcentaje se paga solo sobre su tramo, así que cuanto más crece, más gana. El producto cuenta para llegar al mínimo y además paga un ${N(d.pcomp)} %.</p></div>
    ${o.ac ? `<div class="card"><h3>Encargado, manager y recepción</h3>${puestos(o)}<p class="sub">Lo de los salones propios sale de las nóminas. Son medianas, sin datos de ninguna persona.</p></div>` : ''}${seguir('informe', 'Ver el informe')}`;
  },
  informe(o) {
    if (!o.ac) return tit('Informe para el franquiciado') + parar(`Para hacer el informe falta: ${esc(lista([...o.faltaCuenta, ...o.faltaPrecio.map((x) => 'precio de ' + x.toLowerCase())]))}.`);
    const pega = o.faltaAlquiler.length ? `Falta preguntar ${lista(o.faltaAlquiler)}.` : '';
    return `${tit('Informe para el franquiciado', `<div class="ce-bot"><span class="ce-p ${X.cerrada ? 'ok' : ''}">${X.cerrada ? 'Cerrado el ' + fecha(X.fila.cerrada_at) : 'Borrador'}</span><button class="btn" data-impr="informe">Imprimir o guardar en PDF</button></div>`)}
    <p>No nombra ningún salón propio, ni a los trabajadores, ni lo que cobra cada uno.</p><div class="ce-inf ce-hoja">${informeHtml(o)}</div>
    ${X.cerrada ? '' : `<div class="card"><h3>Al cerrar la conversación</h3><p class="sub">Los datos quedan congelados con su fecha y la conversación pasa al Historial de la ficha. Marca las acciones que habéis pactado; en el siguiente seguimiento se ve si se han hecho.</p><div class="ce-chk" style="grid-template-columns:minmax(0,1fr)">${acciones(o).map((a, i) => `<label><input type="checkbox" id="ce-ac${i}" data-acc="${i}" ${X.acc[i] === false ? '' : 'checked'}><span>${esc(a.texto)} <span class="muted">· ${fecha(a.fecha)}</span></span></label>`).join('')}</div>${pega ? `<p class="ce-av">No se puede cerrar todavía. ${esc(pega)}</p>` : ''}<div class="ce-bot"><button class="btn primary" data-cerrar ${pega || mirando() ? 'disabled' : ''}>Cerrar la conversación</button><span class="sub">No envía nada al franquiciado: el informe se lo das tú en papel o en PDF.</span></div></div>`}`;
  },
};
const deDonde = (c) => { const f = new Date(c.hasta + 'T12:00'), i = new Date(f.getFullYear(), f.getMonth() - 2, 1), m = (x) => x.toLocaleDateString('es-ES', { month: 'long' }); return `El precio sugerido es el del clúster: la media cobrada de ${m(i)} a ${m(f)} de ${f.getFullYear()}, con IVA y descuentos, redondeada a 50 céntimos. Donde la empresa ha puesto su tarifa, sale la tarifa.`; };

/* Fechas del plan: próximo fin de trimestre a más de dos meses y un año después de la conversación */
function plazos() {
  const h = X.cerrada ? new Date(X.fila.cerrada_at) : new Date(); let q = new Date(h.getFullYear(), Math.floor(h.getMonth() / 3) * 3 + 3, 0); if ((q - h) / 864e5 < 60) q = new Date(q.getFullYear(), q.getMonth() + 4, 0);
  return { hoy: h, t: q, a: new Date(h.getFullYear(), h.getMonth() + 13, 0), tarifa: new Date(h.getFullYear(), h.getMonth(), h.getDate() + 42) };
}
function acciones(o) {
  const f = plazos(), d = X.d; const L = [];
  if (o.dP > 0) L.push({ texto: `Tarifa nueva con los precios de ${o.c.nombre}, expuesta en el salón`, fecha: iso(f.tarifa) });
  L.push({ texto: 'Hoja de menú nueva en el mostrador, con los nombres de servicio de la red', fecha: iso(f.t) });
  if (o.colorA > (o.color ?? 0)) L.push({ texto: `Color en el ${P(o.color + (o.colorA - o.color) * .3)} de los tickets (hoy ${P(o.color)})`, fecha: iso(f.t) });
  if (o.saludA > (o.salud ?? 0)) L.push({ texto: `Tratamiento capilar en el ${P(o.salud + (o.saludA - o.salud) * .3, 0)} de los tickets (hoy ${P(o.salud, 0)})`, fecha: iso(f.t) });
  if (o.pprodA > +d.pprod) L.push({ texto: `Producto en el ${P(+d.pprod + (o.pprodA - d.pprod) * .3)} de la venta (hoy ${P(+d.pprod)})`, fecha: iso(f.t) });
  L.push({ texto: `Mínimo de ${E(K.minimo({ ...d, modo: 'teo' }))} al mes por estilista a jornada completa, e incentivos explicados al equipo`, fecha: iso(f.t) });
  return L;
}
function informeHtml(o) {
  const d = X.d, R = X.R, c = o.c, f = plazos(), teo = { ...d, modo: 'teo' }, m = K.minimo(teo), dif = o.ac.r - o.real.r;
  const kpi = [['Ticket medio', o.tm, o.tmA, (x) => E(x, 2)], ['Ventas al mes, sin IVA', +d.ventas, o.ac.v, E], ['Ventas por FTE', d.ventas / o.fte, o.ac.v / o.fte, E], o.color != null && ['Tickets con color', o.color, o.colorA, P], o.salud != null && ['Tickets con salud capilar', o.salud, o.saludA, P], ['Producto sobre venta', +d.pprod, o.pprodA, P], ['Personal sobre venta', o.real.per / d.ventas * 100, o.ac.per / o.ac.v * 100, P], ['Tasa de esfuerzo (renta, comunidad e IBI)', o.esf, o.alq / o.ac.v * 100, P], ['Resultado sobre venta', o.real.r / d.ventas * 100, o.ac.r / o.ac.v * 100, P]].filter(Boolean);
  const okr = [['Que cada visita valga más', [`Ticket medio de ${E(o.tm, 2)} a ${E(o.tmA, 2)}`, `Nueva tarifa expuesta en el salón antes del ${fecha(f.tarifa)}`]], ['Llenar mejor las horas del equipo', [o.color != null && `Color en ${P(o.colorA)} de los tickets, desde ${P(o.color)}`, `${E(o.ac.v / o.fte)} de ventas por FTE`]], [o.salud != null ? 'Cuidar más el cabello de cada cliente' : 'Vender más producto', [o.salud != null && `Tratamiento en ${P(o.saludA, 0)} de los tickets en un año, camino del ${N(o.objS)} %`, `Producto en ${P(o.pprodA)} de la venta, camino del ${P(o.objP, o.objP % 1 ? 1 : 0)}`]], ['Trabajar con el mismo menú que la red', [`Todos los servicios con el nombre de la red antes del ${fecha(f.t)}`, 'Hoja de menú nueva en el mostrador y en el escaparate']]];
  return `<div><p class="sub">${esc(R.marca)} · ${esc(X.l.nombre || '')} · ${fecha(f.hoy)}</p><h1>${dif > 100 ? `Tu salón podría ganar unos ${E(Math.round(dif / 100) * 100)} más al mes` : 'Tu salón está en línea con la red'}</h1></div>
  <p>Hoy vendes ${E(d.ventas)} al mes con ${N(o.fte, o.fte % 1 ? 2 : 0)} ${o.fte === 1 ? 'persona' : 'personas'} a jornada completa. Los salones comparables de la red venden ${E(c.vfte)} por persona; el tuyo, ${E(d.ventas / o.fte)}. Las cifras objetivo son una estimación, no una garantía de resultado.</p>
  <section><h2>Cómo está tu salón</h2>${semaforo(o)}</section>
  <section><h2>Tus KPI objetivo</h2>${tabla(['KPI', '>Hoy', `>${fecha(f.t)}`, `>${fecha(f.a)}`], kpi.map(([t, a, b, g]) => `<tr><td>${t}</td>${td(g(a))}${td(g(a + (b - a) * .3))}${td(`<b>${g(b)}</b>`)}</tr>`).join(''), '', true)}</section>
  <section><h2>Lo mínimo que debe facturar un estilista</h2><p>A jornada completa, <b>${E(m)} al mes sin IVA</b> (${E(m * K.IVA)} con IVA). Es el doble de lo que cuesta al año con el salario de convenio y la Seguridad Social, repartido en los 11 meses que trabaja.</p></section>
  <section><h2>Incentivos que te recomendamos</h2><p>Para estilistas, una comisión que crece a partir de ese mínimo: ${N(d.c1)} % hasta un 25 % más, ${N(d.c2)} % hasta un 50 % más y ${N(d.c3)} % desde ahí. El producto paga aparte un ${N(d.pcomp)} %.</p>${escala(teo)}${puestos(o, false)}</section>
  <section><h2>Tus OKR</h2>${okr.map(([t, k]) => `<div class="okr"><b>${t}</b><ul>${k.filter(Boolean).map((x) => `<li>${x}</li>`).join('')}</ul></div>`).join('')}</section>
  <section><h2>Precios que te recomendamos</h2>${tabla(['Servicio', '>Hoy', '>Recomendado'], K.claves(R).filter((s) => o.ks.includes(s.clave)).map((s) => `<tr><td>${esc(s.nombre)}</td>${td(E(d.sv[s.clave][0], 2))}${td(`<b>${E(Math.max(d.sv[s.clave][0], c.precios[s.id] == null ? 0 : tarifa(s, c.precios[s.id], c)), 2)}</b>`)}</tr>`).join(''), '', true)}<p class="sub">Son los precios de ${nomCl(c)}, con IVA. Donde ya cobras más, se mantiene el tuyo. Son una recomendación: tú decides los precios de tu salón.</p></section>`;
}

/* ---------- plantillas y tarifa (solo el administrador) ---------- */
function admPlantilla(c, fmt, p) {
  const a = { ...MIA, co: fmt === 'a5' ? 1 : 2, ...(p?.ajuste || {}) }, r = (k, t, mn, mx, st) => `<label class="f">${t}<input type="range" id="ce-aj${k}" data-aj="${k}" min="${mn}" max="${mx}" step="${st}" value="${a[k]}"></label>`;
  return `<div class="card"><h3>${p ? 'Actualizar la plantilla' : 'Cargar tu plantilla'}</h3><p class="sub">Para ${esc(X.ref.marca)}, en ${fmt === 'a4' ? 'DIN A4' : 'formato de mostrador (A5)'}. PDF, JPG o PNG; de un PDF se usa la primera página. Solo la ves y la cambias tú; la usan todos los salones de la marca.</p>
    <label style="display:flex;gap:8px;align-items:flex-start"><input type="radio" name="ce-tipo" value="fondo" ${X.tipo !== 'hoja' ? 'checked' : ''}><span><b>Diseño sin precios.</b> Silaquia escribe encima los servicios y los precios de cada clúster.</span></label>
    <label style="display:flex;gap:8px;align-items:flex-start"><input type="radio" name="ce-tipo" value="hoja" ${X.tipo === 'hoja' ? 'checked' : ''}><span><b>Hoja terminada,</b> con sus precios, solo para ${nomCl(c)}.</span></label>
    <div class="ce-bot"><button class="btn primary" data-sube>${p ? 'Cargar una nueva' : 'Cargar plantilla'}</button><input type="file" id="ce-arch" accept="application/pdf,image/png,image/jpeg" hidden>${p ? `<button class="btn" data-quitapl="${p.id}">Quitar esta y volver a la propuesta</button>` : ''}</div>
    ${p?.tipo === 'fondo' ? `<h4>Dónde van los precios</h4><div class="ce-g">${r('ar', 'Margen de arriba', 0, 70, 1)}${r('ab', 'Margen de abajo', 0, 50, 1)}${r('la', 'Márgenes laterales', 0, 35, 1)}${r('ta', 'Tamaño de la letra', .6, 1.8, .05)}<label class="f">Columnas<select class="input" id="ce-ajco" data-aj="co"><option value="1" ${+a.co === 1 ? 'selected' : ''}>Una</option><option value="2" ${+a.co === 2 ? 'selected' : ''}>Dos</option></select></label><label class="f">Color de la letra<select class="input" id="ce-ajtx" data-aj="tx"><option value="#141414">Negra</option><option value="#ffffff" ${a.tx === '#ffffff' ? 'selected' : ''}>Blanca</option></select></label></div>` : ''}</div>`;
}
function admServicios(c) {
  const R = X.ref, m = R.clusters[0]?.hasta?.slice(0, 7) || '';
  return `<div class="card"><details ${X.verServ ? 'open' : ''} id="ce-verserv"><summary>Editar los servicios y la tarifa de ${nomCl(c)}</summary><p class="sub">Vale para todas las marcas que se comparan con ${esc(R.referencia)}. Si escribes una tarifa, manda sobre la media cobrada; bórrala para volver a la media.</p>
    ${tabla(['Servicio', 'Apartado', '>Media cobrada', '>Tarifa (€)', 'En mostrador', ''], R.servicios.map((s) => `<tr><td><input class="input" id="ce-en${s.id}" data-es="${s.id}" data-f="nombre" aria-label="Nombre" maxlength="60" value="${esc(s.nombre)}"></td><td><input class="input" id="ce-ea${s.id}" data-es="${s.id}" data-f="apartado" aria-label="Apartado de ${esc(s.nombre)}" maxlength="40" value="${esc(s.apartado)}"></td>${td(s.manual?.[c.clave] != null ? '' : E(s.precios?.[c.clave], 1))}<td class="n"><input class="input num" id="ce-ep${s.id}" data-es="${s.id}" data-f="precio" type="number" min="0" step="any" aria-label="Tarifa de ${esc(s.nombre)}" value="${s.manual?.[c.clave] ?? ''}"></td><td><input type="checkbox" id="ce-em${s.id}" data-es="${s.id}" data-f="mostrador" aria-label="${esc(s.nombre)} en mostrador" ${s.mostrador ? 'checked' : ''}></td><td>${s.clave ? '' : `<button class="btn ghost sm" data-equita="${s.id}" aria-label="Quitar ${esc(s.nombre)}">✕</button>`}</td></tr>`).join(''))}
    <div class="ce-bot" style="margin-top:8px"><button class="btn" data-emas>+ Servicio</button></div>
    <h4 style="margin-top:14px">Medias de los salones propios</h4><div class="ce-bot"><label class="f">Con datos hasta<input class="input" type="month" id="ce-mes" value="${esc(m)}"></label><button class="btn" data-recalc>Actualizar las medias</button></div><p class="sub">Vuelve a calcular precios, porcentajes y clústeres desde las ventas y el P&L. Las conversaciones cerradas no cambian.</p></details></div>`;
}
async function subir(file, c) {
  const tipo = X.raiz.querySelector('[name=ce-tipo]:checked')?.value || 'fondo', fmt = X.d.fmt, st = plantillasStorage(C.sb), pdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name);
  if (!pdf && !/^image\/(png|jpeg)$/.test(file.type)) return C.toast('Tiene que ser un PDF, JPG o PNG');
  if (file.size > 25 * 1024 * 1024) return C.toast('El archivo pasa de 25 MB');
  C.toast('Cargando la plantilla…');
  const ref = await st.upload(EMPRESA(), file); const vista = pdf ? await st.upload(EMPRESA(), await pdfAImagen(file)) : ref;
  const row = { company_id: EMPRESA(), marca: X.ref.marca, formato: fmt, tipo, cluster: tipo === 'hoja' ? c.clave : null, nombre: file.name.slice(0, 120), ref, vista };
  const va = X.plant.find((p) => p.formato === fmt && (p.cluster || null) === row.cluster), t = C.sb.from('ce_plantillas');
  const r = va ? await t.update(row).eq('company_id', EMPRESA()).eq('id', va.id).select('*') : await t.insert({ ...row, ajuste: {} }).select('*');
  if (r.error) throw r.error; if (!r.data?.length) throw new Error('No se ha podido guardar la plantilla');
  if (va) X.plant.splice(X.plant.indexOf(va), 1); X.plant.push(r.data[0]);
  if (va) for (const x of new Set([va.ref, va.vista])) st.remove(x).catch(() => {}); // la anterior ya no la usa nadie
  C.toast('Plantilla guardada'); pinta();
}
async function pdfAImagen(file) {
  const pdfjs = await import(new URL('vendor/pdfjs/pdf.min.mjs', location.href).href); pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
  const pg = await (await pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise).getPage(1); const v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 1800 / v1.width });
  const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height; await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
  return new File([await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', .92))], file.name.replace(/\.pdf$/i, '') + '.jpg', { type: 'image/jpeg' });
}
async function cambiaServicio(id, patch) {
  const { error } = await C.sb.from('ce_servicios').update({ ...patch, updated_at: new Date().toISOString() }).eq('company_id', EMPRESA()).eq('id', id); if (error) throw error;
}
async function recarga() { const { data, error } = await C.sb.rpc('ce_ficha', { p_local: X.id }); if (error) throw error; X.ref = data.ref; X.plant = data.plantillas || []; if (!X.cerrada) X.R = X.ref; pinta(); }

/* ---------- imprimir ---------- */
async function imprime(que) {
  const w = window.open('', '_blank'); if (!w) return C.toast('El navegador ha bloqueado la ventana: permite las ventanas emergentes');
  w.document.write('<!DOCTYPE html><title>Silaquia</title><p style="font:16px system-ui;padding:24px">Preparando…</p>');
  const A = await import('./archivos.js?v=20261224sil'); const nombre = que === 'hoja' ? `Hoja de menú · ${X.l.nombre}` : `Informe · ${X.l.nombre}`;
  if (!(await A.puedeExportar(que === 'hoja' ? 'cuenta-menu' : 'cuenta-informe', nombre))) { w.close(); return; }
  const o = K.calcula(X.d, X.R), a5 = X.d.fmt === 'a5'; await traeVistas();
  const cuerpo = que === 'hoja' ? hojaHtml(o.c, X.d.fmt) : `<div class="ce-inf">${informeHtml(o)}</div>`;
  const pag = que === 'hoja' ? `@page{size:${a5 ? 'A5' : 'A4'};margin:0}body{margin:0}.papel{width:${a5 ? 148 : 210}mm;height:${a5 ? 209.5 : 296.5}mm;aspect-ratio:auto}` : '@page{size:A4;margin:14mm}body{margin:0;font-family:Manrope,Inter,system-ui,sans-serif}@media screen{body{padding:24px;max-width:860px}}';
  w.document.open(); w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(nombre)}</title><style>*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}${PAPEL}${INF}${pag}</style></head><body>${cuerpo}</body></html>`); w.document.close();
  await Promise.all([...w.document.images].map((i) => (i.complete ? 0 : new Promise((ok) => { i.onload = i.onerror = ok; })))); setTimeout(() => w.print(), 250);
}

/* ---------- pintar y escuchar ---------- */
function pinta() {
  const r = X.raiz; if (!r.isConnected) return; const foco = document.activeElement?.id, o = K.calcula(X.d, X.R); X.o = o;
  const cerr = X.lista.filter((x) => x.estado === 'cerrada'), bor = X.lista.find((x) => x.estado === 'borrador');
  r.querySelector('#ce-cab').innerHTML = `<div class="ce-fila"><div class="ce-bot">${cerr.length ? `<label class="f" style="display:flex;gap:8px;align-items:center">Conversación<select class="input" id="ce-cual" style="width:auto"><option value="${bor ? bor.id : 'nueva'}">${bor ? 'La que está en curso' : 'Nueva'}</option>${cerr.map((x) => `<option value="${x.id}" ${X.fila?.id === x.id ? 'selected' : ''}>Cerrada el ${fecha(x.cerrada_at)}</option>`).join('')}</select></label>` : ''}<span class="muted" id="ce-nota" role="status" style="font-size:12.5px"></span></div>${bor && !X.cerrada && !mirando() ? '<button class="btn ghost sm" data-tira>Borrar este borrador</button>' : ''}</div>`;
  for (const [k] of OPCIONES) { const s = r.querySelector(`[data-sec="${k}"]`); s.innerHTML = V[k](o); if (X.cerrada) s.querySelectorAll('input,select,[data-mas],[data-quita],[data-modo],[data-cl],[data-vacia]').forEach((x) => { x.disabled = true; }); }
  nota(); traeVistas();
  if (foco) { const e = document.getElementById(foco); if (e && r.contains(e)) e.focus({ preventScroll: true }); }
}
const num = (v, mx = 1e9) => { if (String(v).trim() === '') return null; const x = parseFloat(String(v).replace(',', '.')); return isNaN(x) ? null : Math.min(mx, Math.max(0, x)); };
const PCT = ['pprod', 'psc', 'pcogs', 'popex', 'pierde', 'camino', 'pcom', 'pcomp', 'c1', 'c2', 'c3'];
function enlaza() {
  const r = X.raiz;
  r.onchange = async (e) => {
    const t = e.target, k = t.dataset, d = X.d;
    try {
      if (t.id === 'ce-cual') { await vuelca(); return elige(t.value); }
      if (t.id === 'ce-arch') { if (t.files[0]) await subir(t.files[0], X.o.c); return; }
      if (t.name === 'ce-tipo') { X.tipo = t.value; return; }
      if (k.acc != null) { X.acc[k.acc] = t.checked; return; }
      if (k.aj) { const p = plantilla(X.o.c, d.fmt); p.ajuste = { ...p.ajuste, [k.aj]: k.aj === 'tx' ? t.value : +t.value }; pinta(); const { error } = await C.sb.from('ce_plantillas').update({ ajuste: p.ajuste }).eq('company_id', EMPRESA()).eq('id', p.id); if (error) throw error; return; }
      if (k.es) {
        const s = X.ref.servicios.find((x) => x.id === +k.es), c = X.o.c;
        if (k.f === 'precio') { const m = { ...s.manual }, v = num(t.value, 9999); if (v) m[c.clave] = v; else delete m[c.clave]; await cambiaServicio(s.id, { manual: m }); }
        else { const v = k.f === 'mostrador' ? t.checked : t.value.trim(); if (v === '') { t.value = s[k.f]; return; } await cambiaServicio(s.id, { [k.f]: v }); }
        return recarga();
      }
      if (X.cerrada) return;
      if (k.k) { const v = num(t.value, PCT.includes(k.k) ? (k.k === 'pprod' ? 90 : 100) : 1e9); const obliga = ['jor', 'pcogs', 'popex', 'pierde', 'camino', 'conv', 'pcom', 'pcomp', 'umb', 'c1', 'c2', 'c3']; d[k.k] = k.k === 'jor' ? Math.max(1, v || 40) : v == null && obliga.includes(k.k) ? 0 : v; }
      else if (k.s) d[k.s] = t.value;
      else if (k.w) { const w = d.w[+k.w]; w[k.f] = k.f === 'n' ? t.value.trim() || 'Sin nombre' : k.f === 'p' ? t.value : k.f === 'h' ? Math.min(60, Math.max(1, num(t.value) || 1)) : num(t.value); }
      else if (k.tr) d.tr[+k.tr][+k.f] = num(t.value) || 0;
      else if (k.sv) { const v = d.sv[k.sv] = [...(d.sv[k.sv] || [null, null])]; v[+k.f] = num(t.value, +k.f ? 100 : 9999); }
      else if (k.ta) { const v = num(t.value, 9999); if (v) d.tarifa[k.ta] = v; else delete d.tarifa[k.ta]; }
      else if (k.off) { const id = +k.off; d.off = t.checked ? d.off.filter((x) => x !== id) : [...d.off, id]; }
      else return;
      toca(); pinta();
    } catch (x) { C.err(x); }
  };
  r.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return; const k = b.dataset, d = X.d;
    try {
      if (k.ir) return X.el.querySelector(`.sub2 [data-sub="${k.ir}"]`)?.click();
      if (k.impr) return await imprime(k.impr);
      if (k.sube != null) return r.querySelector('#ce-arch').click();
      if (k.quitapl) { if (!(await C.confirmBox('Quitar la plantilla', 'La hoja volverá a la propuesta de Silaquia en todos los salones de la marca.'))) return; const p = X.plant.find((x) => x.id === +k.quitapl); const { error } = await C.sb.from('ce_plantillas').delete().eq('company_id', EMPRESA()).eq('id', p.id); if (error) throw error; X.plant = X.plant.filter((x) => x !== p); for (const x of new Set([p.ref, p.vista])) plantillasStorage(C.sb).remove(x).catch(() => {}); C.toast('Plantilla quitada'); return pinta(); }
      if (k.equita) { const s = X.ref.servicios.find((x) => x.id === +k.equita); if (!(await C.confirmBox('Quitar servicio', `«${s.nombre}» dejará de salir en el menú y en las hojas.`))) return; await cambiaServicio(s.id, { activo: false }); X.verServ = true; return recarga(); }
      if (k.emas != null) { X.verServ = true; let i = 1, n; do { n = 'Servicio nuevo' + (i > 1 ? ' ' + i : ''); i++; } while (X.ref.servicios.some((s) => s.nombre === n)); const { error } = await C.sb.from('ce_servicios').insert({ company_id: EMPRESA(), marca: X.ref.referencia, nombre: n, apartado: X.ref.servicios.at(-1)?.apartado || 'Otros', orden: 10 + Math.max(0, ...X.ref.servicios.map((s) => s.orden || 0)) }); if (error) throw error; await recarga(); return C.toast('Ponle nombre y tarifa: sin precio no sale en la hoja'); }
      if (k.recalc != null) { const m = r.querySelector('#ce-mes').value; if (!m) return C.toast('Elige el mes'); b.disabled = true; b.textContent = 'Calculando…'; X.verServ = true; const { data, error } = await C.sb.rpc('ce_recalcular', { p_hasta: m + '-01' }); if (error) { b.disabled = false; b.textContent = 'Actualizar las medias'; throw error; } await recarga(); return C.toast(`Medias actualizadas con ${data.salones} salones`); }
      if (k.tira != null) { if (!(await C.confirmBox('Borrar este borrador', 'Se pierde lo que se ha escrito en esta conversación. Las cerradas no se tocan.'))) return; clearTimeout(tm); X.sucio = false; const id = X.fila.id; const { error } = await C.sb.from('ce_cuentas').delete().eq('company_id', EMPRESA()).eq('id', id); if (error) throw error; X.lista = X.lista.filter((x) => x.id !== id); return elige('nueva'); }
      if (k.cerrar != null) return await cierra();
      if (X.cerrada && !k.fmt) return;
      if (k.modo) d.modo = k.modo; else if (k.cl != null) d.cl = k.cl; else if (k.fmt) d.fmt = k.fmt;
      else if (k.mas) d.w.push({ n: `${k.mas} ${d.w.filter((x) => x.p === k.mas).length + 1}`, p: k.mas, h: 40, b: null });
      else if (k.quita) d.w.splice(+k.quita, 1); else return;
      toca(); pinta(); const f = ['modo', 'fmt', 'mas'].find((x) => k[x]); if (f) r.querySelector(`[data-${f}="${k[f]}"]`)?.focus({ preventScroll: true });
    } catch (x) { C.err(x); }
  };
  r.addEventListener('toggle', (e) => { if (e.target.id === 'ce-verserv') X.verServ = e.target.open; }, true);
}
async function cierra() {
  const o = X.o, acs = acciones(o).filter((a, i) => X.acc[i] !== false);
  if (!(await C.confirmBox('Cerrar la conversación', `Los datos quedan congelados y ya no se podrán cambiar. Pasa al Historial con ${acs.length} ${acs.length === 1 ? 'acción' : 'acciones'}.`))) return;
  X.sucio = true; await vuelca();
  const dif = o.ac.r - o.real.r;
  const { error } = await C.sb.rpc('ce_cerrar', { p_id: X.fila.id, p_resumen: { cluster: o.c.clave, hoy: Math.round(o.real.r), aconsejado: Math.round(o.ac.r), ventas: +X.d.ventas, ventas_aconsejado: Math.round(o.ac.v) }, p_acciones: acs,
    p_texto: `Clúster de precios: ${o.c.nombre}. Resultado de un mes medio: ${E(o.real.r)}; aconsejado: ${E(o.ac.r)} (${dif >= 0 ? '+' : ''}${E(dif)} al mes). Ventas: ${E(X.d.ventas)}. El informe está en la pestaña Cuenta de explotación.` });
  if (error) throw error;
  const id = X.fila.id; C.toast('Conversación cerrada y guardada en el Historial');
  const { data, error: e2 } = await C.sb.from('ce_cuentas').select('id,estado,datos,referencia,autor_email,updated_at,cerrada_at,visita_id').eq('company_id', EMPRESA()).eq('local_id', X.id).order('id', { ascending: false }); if (e2) throw e2;
  X.lista = data; elige(id);
}

/* ---------- en la ficha general: lo último que dijo el franquiciado ---------- */
export async function datosFicha(id, ctx) {
  const { data, error } = await ctx.sb.rpc('ce_datos_salon', { p_local: id }); if (error) throw error; return data;
}
export function negocioHtml(x, ctx) {
  C = ctx; css();
  const boton = `<button class="btn${x ? '' : ' primary'}" data-explota>${x ? 'Actualizar en Cuenta de explotación' : 'Preguntar en Cuenta de explotación'}</button>`;
  if (!x) return `<div class="card" data-sec="datos"><h3>Negocio del salón</h3><p class="sub">Todavía no hay datos. La renta, los FTE, las ventas y los precios se rellenan solos al cerrar la conversación de la Cuenta de explotación.</p><div>${boton}</div></div>`;
  const pago = (e, v, cada) => ({ si: v == null ? 'Aparte, sin importe' : `${E(v)} ${cada}`, inc: 'Dentro de la renta', no: 'No paga' }[e]);
  const L = [['Equipo', `${N(x.fte, x.fte % 1 ? 2 : 0)} FTE, ${x.personas} ${x.personas === 1 ? 'persona' : 'personas'}`], ['Estilistas', x.estilistas], ['Renta', x.renta == null ? '' : E(x.renta) + ' al mes'], ['Comunidad', pago(x.comE, x.com, 'al mes')], ['IBI', pago(x.ibiE, x.ibi, 'al año')],
    ['Ventas de un mes medio, sin IVA', E(x.ventas)], ['Tickets al mes', x.tk ? N(x.tk) : ''], ['Ticket medio, con IVA', x.tk && x.ventas ? E(x.ventas * K.IVA / x.tk, 2) : ''], ['Venta de producto', P(x.pprod)], ['Tickets con tratamiento capilar', P(x.psc)], ['Sistema de comisiones', K.SISTEMAS[x.sis]], ...(x.servicios || []).map((s) => ['Precio de ' + s.nombre.toLowerCase(), E(s.precio, 2)])];
  return `<div class="card" data-sec="datos"><h3>Negocio del salón</h3><p class="sub">Lo dijo el franquiciado en la conversación del ${fecha(x.fecha)}.</p><div class="lc-grid">${L.filter(([, v]) => v).map(([t, v]) => `<label>${esc(t)}<span class="v">${esc(v)}</span></label>`).join('')}</div><div style="margin-top:10px">${boton}</div></div>`;
}
