/* Synqalia · Red · Compras y objetivos por proveedor
   Se cargan en el navegador los ficheros de cada proveedor y se guarda el importe por código y mes (compras_mes):
   - Central de compras: líneas de factura casadas por el CCO del salón (el CÓDIGO CLIENTE es del franquiciado).
   - Wella: informe de BW («Total» o «Marca») con Ship-to Party y el mes en «Net Invoice Sales».
   - L'Oréal: los «Cierres» mensuales, con un bloque por marca; se guarda el total y el reparto por marca (marcas).
   - GHD (y L'Oréal sin marcas): cualquier Excel con columnas de código, mes (o fecha) e importe.
   Cada código se casa con su local por local_codigos. Objetivo anual por local y proveedor (compras_objetivos). */

import * as FB from './franq-buscar.js?v=1';
import * as RL from './red-lista.js?v=20261224fqb';

import { renderObjetivos, abrirObjetivos } from './compras-objetivos.js?v=20261224fqb';

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const eur = (n) => (n == null || n === '' ? '' : new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' }).format(+n));
const pct = (n) => (n == null || !isFinite(n) ? '' : Math.round(n * 100) + '%');
export const PROV = { central: 'Central de compras', loreal: "L'Oréal", wella: 'Wella', ghd: 'GHD' };
/* Marcas que vende cada proveedor (claves de compras_mes.marcas). */
export const MARCAS = { loreal: { lp: "L'Oréal Professionnel", k: 'Kérastase', rk: 'Redken', su: 'Shu Uemura', cw: 'Color Wow' } };
const deMarca = (r, b) => +(r.marcas?.[b]) || 0;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MES_EN = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12, ENE: 1, ABR: 4, AGO: 8, DIC: 12 };
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const num = (v) => (v == null || v === '' ? 0 : typeof v === 'number' ? v : +String(v).replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.') || 0);
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}-01`;
const pad7 = (c) => (/^\d{1,6}$/.test(c) ? c.padStart(7, '0') : c);
const r2 = (n) => Math.round(n * 100) / 100;

function css() {
  if (document.getElementById('cp-css')) return;
  const s = document.createElement('style'); s.id = 'cp-css';
  s.textContent = `
  table.cp-xl { width:100%; border-collapse:collapse; font-size:12.5px; font-variant-numeric:tabular-nums; }
  table.cp-xl th { text-align:right; font-size:11px; text-transform:uppercase; color:var(--muted); padding:6px 6px; border-bottom:1px solid var(--line); background:var(--panel); white-space:nowrap; }
  table.cp-xl td { text-align:right; padding:5px 6px; border-bottom:1px solid var(--line); white-space:nowrap; }
  table.cp-xl tr.ant td { color:var(--muted); font-size:11.5px; border-bottom:1px solid var(--line); }
  table.cp-xl tr:not(.ant) td { border-bottom:none; }
  table.cp-xl td.l { text-align:left; }
  table.cp-xl tr.mar td { font-size:12px; border-bottom:none; } table.cp-xl tr.mar td:first-child { padding-left:18px; }
  table.cp-xl tr.tot td { background:rgba(44,95,208,.06); }
  table.cp-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.cp-t th { text-align:right; font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; padding:8px 6px; border-bottom:1px solid var(--line); position:sticky; top:0; background:var(--panel); z-index:1; white-space:nowrap; }
  table.cp-t th.l, table.cp-t td.l { text-align:left; }
  table.cp-t td { padding:6px; border-bottom:1px solid var(--line); text-align:right; white-space:nowrap; }
  table.cp-t tr[data-l] { cursor:pointer; } table.cp-t tr[data-l]:hover td { background:var(--soft); }
  .cp-bar { display:inline-block; width:70px; height:8px; background:var(--soft); border-radius:4px; overflow:hidden; vertical-align:middle; margin-left:6px; }
  .cp-bar i { display:block; height:100%; background:var(--ok,#00c875); }
  .cp-bar.low i { background:var(--warn,#fdab3d); } .cp-bar.bad i { background:var(--bad,#df2f4a); }
  .cp-chart { display:grid; grid-template-columns:repeat(12,1fr); gap:6px; align-items:end; height:120px; margin:10px 0 4px; }
  .cp-chart div { display:flex; gap:2px; align-items:flex-end; height:100%; justify-content:center; }
  .cp-chart i { width:40%; border-radius:3px 3px 0 0; display:block; }
  .cp-chart i.a { background:#c9d3e6; } .cp-chart i.b { background:var(--accent,#2c5fd0); }
  .cp-ml { display:grid; grid-template-columns:repeat(12,1fr); gap:6px; font-size:11px; color:var(--muted); text-align:center; }
  .cp-obj { width:110px; text-align:right; }
  `;
  document.head.appendChild(s);
}

async function todo(q) { const out = []; for (let f = 0; ; f += 1000) { const { data, error } = await q().range(f, f + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) break; } return out; }

/* ---------- vista de la red: una fila por local, como en Locales ---------- */
const TABS = { todos: 'Todos los proveedores', ...PROV };
const PERIODOS = [['curso', 'Mes en curso'], ['mes', 'Un mes'], ['3m', 'Últimos 3 meses'], ['6m', 'Últimos 6 meses'], ['q', 'Trimestre'], ['ytd', 'Acumulado del año'], ['12m', 'Últimos 12 meses'], ['libre', 'Entre dos meses']];
/* Trimestres: los de Provalliance son los del año natural. Wella y GHD (grupo Coty/Wella) cierran su año fiscal en junio: oct–dic = su Q2. */
const FISCAL = { wella: 6, ghd: 6 }; // mes (1–12) en que empieza su año fiscal: julio
const qTxt = (i) => `Q${Math.floor((i % 12) / 3) + 1} ${Math.floor(i / 12)}`;
const qFiscal = (p, i) => { const m0 = FISCAL[p]; if (m0 == null) return ''; const k = (i % 12) - m0; const yF = Math.floor(i / 12) + (k >= 0 ? 1 : 0); const q = Math.floor(((k + 12) % 12) / 3) + 1; return `${PROV[p]}: Q${q} FY${String(yF).slice(2)}`; };
const VERPOR = [['local', 'Local'], ['franq', 'Franquiciado (grupo)'], ['modelo', 'Propios / franquicias'], ['am', 'Área manager']];
const ix = (mes) => +mes.slice(0, 4) * 12 + +mes.slice(5, 7) - 1;          // 'YYYY-MM-..' → nº de mes
const ixMes = (i) => ym(Math.floor(i / 12), (i % 12) + 1);
const ixTxt = (i) => `${MESES[i % 12]} ${Math.floor(i / 12)}`;
const rango = (a, b) => (a > b ? [] : Array.from({ length: b - a + 1 }, (_, k) => a + k));
/* lista corta de meses: «jul y ago 2026», «may–jun 2026» */
function mesesTxt(is) {
  if (!is.length) return '';
  const g = []; for (const i of is) { const u = g.at(-1); if (u && i === u[1] + 1) u[1] = i; else g.push([i, i]); }
  return g.map(([a, b]) => (a === b ? ixTxt(a) : Math.floor(a / 12) === Math.floor(b / 12) ? `${MESES[a % 12]}–${ixTxt(b)}` : `${ixTxt(a)}–${ixTxt(b)}`)).join(', ');
}

export async function renderCompras(el, sid, ctx) {
  C = ctx || C; css(); RL.css();
  if (C.S.cobAbre && isAdmin()) return renderObjetivos(el, sid, C, () => { C.S.cobAbre = false; renderCompras(el, sid, C); });
  C.espera(el, `<div class="page">${C.headHtml('Compras y objetivos', 'Cargando…')}</div>`);
  const fijo = sid === 'propios' ? 'propio' : sid === 'franquicias' ? 'franquicia' : null;
  const F = RL.filtros(C, 'cpF3', null);
  F.prov ||= 'todos'; F.per ||= 'ytd'; F.ver ||= 'local';
  let all, rows, objs, cargas, grupos, codGrupo;
  try {
    [all, rows, objs, cargas, grupos, codGrupo] = await Promise.all([
      RL.locales(C, EMPRESA()),
      todo(() => C.sb.from('compras_mes').select('local_id,proveedor,codigo,nombre,mes,importe,marcas').eq('company_id', EMPRESA()).order('id')),
      todo(() => C.sb.from('compras_objetivos').select('local_id,proveedor,anio,importe').eq('company_id', EMPRESA())),
      isAdmin() ? C.sb.from('compras_cargas').select('*').eq('company_id', EMPRESA()).order('created_at', { ascending: false }).limit(30).then((r) => r.data || []) : [],
      // Grupos de franquiciados (varias sociedades del mismo dueño) y códigos que compran para todo el grupo.
      C.sb.from('franquiciado_grupos').select('titular,grupo').eq('company_id', EMPRESA()).then((r) => r.data || [], () => []),
      // El servidor solo devuelve los códigos de los grupos que lleva cada uno (el administrador, todos).
      C.sb.from('compras_codigo_grupo').select('proveedor,codigo,grupo').eq('company_id', EMPRESA()).then((r) => r.data || [], () => []),
    ]);
  } catch (e) { el.innerHTML = `<div class="page">${C.headHtml('Compras y objetivos', '')}<div class="card"><h3>No puedes ver las compras</h3><p class="sub">${esc(e.message || '')}</p></div></div>`; return; }
  const L = new Map(all.map((l) => [l.id, l]));
  const GT = new Map(grupos.map((g) => [norm(g.titular), g.grupo]));
  const titularDe = (l) => (l.propio ? l.sociedad : l.franquiciado) || '';
  const grupoDe = (l) => GT.get(norm(titularDe(l))) || titularDe(l) || 'Sin titular';
  // Buscar también por el nombre del franquiciado del grupo: en la ficha del local solo está la sociedad.
  const pasa = (l, f) => RL.pasa(l, f, l && !l.propio ? grupoDe(l) : '');
  const CG = new Map(codGrupo.map((c) => [c.proveedor + '|' + c.codigo, c.grupo]));
  // Las compras de un código del grupo se tratan como de una «oficina» del grupo, no como sin local.
  for (const r of rows) if (!r.local_id) { const g = CG.get(r.proveedor + '|' + r.codigo); if (g) r.grupo = g; }
  // Total, propios o franquiciados: botones propios de esta pantalla (no el desplegable «Tipo» de la barra). En Propios y en
  // Franquicias solo los tiene el administrador; cada pantalla recuerda lo suyo. Los locales ya vienen limitados por el servidor.
  const ctxL = RL.contexto(C, all, fijo && !isAdmin() ? fijo : null);
  const dosTipos = ctxL.dosModelos; ctxL.dosModelos = false;
  F.modelos ||= {}; F.modelo = (dosTipos && F.modelos[sid]) || fijo || 'todos';
  const ponTipo = (m) => { F.modelo = F.modelos[sid] = m; F.franq = null; };
  const provs = Object.keys(PROV);
  for (const r of rows) r.i = ix(r.mes);
  // Cobertura: cuántos códigos trae cada proveedor cada mes. Un mes con menos del 60 % de lo normal = incompleto.
  const cob = {}; const enCob = {};
  for (const r of rows) { (cob[r.proveedor] ||= {}); (cob[r.proveedor][r.i] ||= new Set()).add(r.codigo); }
  for (const p of provs) {
    const n = Object.entries(cob[p] || {}).map(([i, s]) => [+i, s.size]); const v = n.map((x) => x[1]).sort((a, z) => a - z); const med = v[Math.floor(v.length / 2)] || 0;
    enCob[p] = Object.fromEntries(n.map(([i, c]) => [i, c >= med * 0.6 ? 'ok' : 'part']));
  }
  const estado = (p, i) => enCob[p]?.[i] || '';
  // Meses en que cada marca trae datos: algún fichero (p. ej. octubre y noviembre de 2026) no incluye todas.
  const enMarca = {};
  for (const r of rows) for (const b of Object.keys(r.marcas || {})) (enMarca[b] ||= new Set()).add(r.i);
  // Compras por local, proveedor y mes, para el desplegable de cada local en Red.
  const porLocal = new Map();
  for (const r of rows) { const kk = r.local_id || (r.grupo && 'G:' + r.grupo); if (!kk) continue; const a = porLocal.get(kk) || porLocal.set(kk, {}).get(kk); const b = (a[r.proveedor] ||= {}); b[r.i] = (b[r.i] || 0) + (+r.importe || 0);
    for (const m of Object.keys(r.marcas || {})) { const bm = (a[r.proveedor + ':' + m] ||= {}); bm[r.i] = (bm[r.i] || 0) + deMarca(r, m); } }
  F.abiertos ||= [];
  const ultimo = (p) => Math.max(-1, ...Object.keys(enCob[p] || {}).map(Number));
  const primero = Math.min(...rows.map((r) => r.i), ix(ym(new Date().getFullYear(), 1)));
  const draw = () => {
    const P = F.prov; const ps = P === 'todos' ? provs : [P];
    // Proveedor con varias marcas: F.marca = 'cols' (una columna por marca), 'mes' (total mes a mes) o una sola marca.
    const MP = MARCAS[P]; const mk = MP?.[F.marca ||= 'cols'] ? F.marca : null; const porMarca = !!MP && F.marca === 'cols';
    const val = (r) => (mk ? deMarca(r, mk) : +r.importe || 0); const nomP = mk ? MP[mk] : PROV[P];
    const fin = Math.max(...ps.map(ultimo));
    if (F.hasta == null || F.provHasta !== P) { F.hasta = fin >= 0 ? fin : ix(ym(new Date().getFullYear(), new Date().getMonth() + 1)); F.provHasta = P; }
    const hoyIx = ix(ym(new Date().getFullYear(), new Date().getMonth() + 1));
    if (F.per === 'q' && F.trim == null) F.trim = F.hasta - (F.hasta % 3);
    const h = F.per === 'curso' ? hoyIx : F.per === 'q' ? F.trim + 2 : F.hasta;
    const d = { curso: h, mes: h, '3m': h - 2, '6m': h - 5, q: F.trim, ytd: h - (h % 12), '12m': h - 11 }[F.per] ?? Math.min(F.desde ?? h - (h % 12), h);
    const meses = rango(d, h);
    // Para comparar con el año anterior solo cuentan los meses completos en los dos años.
    const comparables = {}; const faltan = {}; const parciales = {};
    for (const p of ps) {
      comparables[p] = new Set(meses.filter((i) => estado(p, i) === 'ok' && estado(p, i - 12) === 'ok' && (!mk || (enMarca[mk]?.has(i) && enMarca[mk].has(i - 12)))));
      faltan[p] = meses.filter((i) => !estado(p, i)); parciales[p] = meses.filter((i) => estado(p, i) === 'part');
    }
    const acc = new Map();
    const fila = (k, base) => { if (!acc.has(k)) acc.set(k, { ...base, m: {}, tot: 0, cmpA: 0, cmpB: 0, prov: {}, br: {}, brA: {}, brB: {}, obj: 0, anual: 0, objP: {} }); return acc.get(k); };
    const Y = Math.floor(h / 12);
    for (const r of rows) {
      if (!ps.includes(r.proveedor)) continue;
      const k = r.local_id ? 'L' + r.local_id : r.grupo ? 'G:' + r.grupo : 'C' + r.proveedor + r.codigo; const v = val(r);
      const enRango = r.i >= d && r.i <= h; const antes = r.i >= d - 12 && r.i <= h - 12;
      if (!enRango && !antes && Math.floor(r.i / 12) !== Y - 1) continue;
      const s = fila(k, r.grupo && !r.local_id ? { oficina: r.grupo, nombre: r.grupo } : { local_id: r.local_id, codigo: r.codigo, nombre: r.nombre, proveedor: r.proveedor });
      if (enRango) { s.m[r.i] = (s.m[r.i] || 0) + v; s.tot += v; s.prov[r.proveedor] = (s.prov[r.proveedor] || 0) + v; if (comparables[r.proveedor].has(r.i)) s.cmpA += v; }
      if (antes && comparables[r.proveedor].has(r.i + 12)) s.cmpB += v;
      if (Math.floor(r.i / 12) === Y - 1) s.anual += v;
      if (porMarca) for (const b of Object.keys(r.marcas || {})) {
        const x = deMarca(r, b); const m = enRango ? r.i : r.i + 12;
        if (enRango) s.br[b] = (s.br[b] || 0) + x;
        if ((enRango || antes) && comparables[P].has(m) && enMarca[b].has(m) && enMarca[b].has(m - 12)) { const t = enRango ? s.brA : s.brB; t[b] = (t[b] || 0) + x; }
      }
    }
    if (!mk) for (const o of objs) if (o.anio === Y && ps.includes(o.proveedor)) { const f = fila('L' + o.local_id, { local_id: o.local_id }); f.obj += +o.importe || 0; f.objP[o.proveedor] = 1; }
    // Cumplimiento: solo cuentan las compras de los proveedores que tienen objetivo.
    for (const f of acc.values()) f.totO = Object.keys(f.objP).reduce((t, p) => t + (f.prov[p] || 0), 0);
    for (const l of all) fila('L' + l.id, { local_id: l.id });
    // Locales que no compraron nada a estos proveedores ni el año pasado ni este: fuera de la lista
    // (no son franquiciados o no trabajan esa marca). Se pueden volver a ver con «Mostrar».
    const compran = new Set(rows.filter((r) => r.local_id && ps.includes(r.proveedor) && val(r) && Math.floor(r.i / 12) >= Y - 1 && Math.floor(r.i / 12) <= Y).map((r) => r.local_id));
    const sinLocal = [...acc.values()].filter((s) => !s.local_id && !s.oficina && s.tot);
    // Oficinas de grupo: salen si el filtro deja ver franquicias y alguno de sus locales pasa el filtro (o el grupo coincide con la búsqueda).
    const oficinas = [...acc.values()].filter((s) => s.oficina && (s.tot || s.cmpB || s.anual) && F.modelo !== 'propio' && !F.am
      && (!F.franq || F.franq === s.oficina)
      && (all.some((l) => grupoDe(l) === s.oficina && pasa(l, F)) || (F.q && FB.casa(F.q, [s.oficina]))));
    let list = [...acc.values()].filter((s) => s.local_id && pasa(L.get(s.local_id), F) && (!F.franq || grupoDe(L.get(s.local_id)) === F.franq));
    const ocultos = F.verSinCompra ? 0 : list.filter((s) => !compran.has(s.local_id) && !s.obj).length;
    if (!F.verSinCompra) list = list.filter((s) => compran.has(s.local_id) || s.obj);
    const nLoc = list.length; const idsVista = [...list.map((s) => s.local_id), ...oficinas.map((s) => 'G:' + s.oficina)];
    list = list.concat(oficinas);
    const deTipo = (propio) => list.reduce((t, s) => t + (!s.oficina && L.get(s.local_id).propio === propio ? s.tot : s.oficina && !propio ? s.tot : 0), 0);
    const reparto = dosTipos && F.modelo === 'todos' ? `Propios ${eur(deTipo(true))} · Franquiciados ${eur(deTipo(false))}` : '';
    if (F.ver !== 'local') {
      // Ver por propios/franquicias o por área manager: una fila por grupo con la suma de sus locales.
      const G = new Map();
      for (const s of list) {
        const l = s.oficina ? { propio: false, responsable: '' } : L.get(s.local_id);
        const [g, nom] = s.oficina && F.ver === 'franq' ? ['g:' + norm(s.oficina), s.oficina] : F.ver === 'franq' ? ['g:' + norm(grupoDe(l)), grupoDe(l)] : F.ver === 'modelo' ? (l.propio ? ['propio', 'Propios'] : ['franquicia', 'Franquicias']) : [RL.amDe(l), l.responsable || l.responsable_email || 'Sin asignar'];
        if (!G.has(g)) G.set(g, { grupo: g, nombre: nom, n: 0, m: {}, tot: 0, cmpA: 0, cmpB: 0, prov: {}, br: {}, brA: {}, brB: {}, obj: 0, anual: 0, totO: 0 });
        const t = G.get(g); t.n++;
        for (const k of ['tot', 'cmpA', 'cmpB', 'obj', 'anual', 'totO']) t[k] += s[k] || 0;
        for (const [k, v] of Object.entries(s.m)) t.m[k] = (t.m[k] || 0) + v;
        for (const c of ['prov', 'br', 'brA', 'brB']) for (const [k, v] of Object.entries(s[c])) t[c][k] = (t[c][k] || 0) + v;
      }
      list = [...G.values()];
    }
    list = RL.ordenar(list, F, (s, k) => (s.grupo != null && (k === 'dni' || k === 'local') ? s.nombre : k === 'dni' ? L.get(s.local_id)?.dni : k === 'local' ? L.get(s.local_id)?.nombre : k === 'var' ? (s.cmpB ? s.cmpA / s.cmpB - 1 : -9) : k === 'cump' ? (s.obj ? (s.totO ?? s.tot) / s.obj : -1) : k.startsWith('p:') ? s.prov[k.slice(2)] || 0 : k.startsWith('b:') ? s.br[k.slice(2)] || 0 : k.startsWith('m:') ? s.m[+k.slice(2)] || 0 : s[k]));
    if (!F.sort) list.sort((a, z) => z.tot - a.tot || String(a.nombre || L.get(a.local_id)?.nombre).localeCompare(String(z.nombre || L.get(z.local_id)?.nombre)));
    const T = (f) => list.reduce((t, s) => t + (f(s) || 0), 0);
    const tA = T((s) => s.tot), tAO = T((s) => s.totO), cA = T((s) => s.cmpA), cB = T((s) => s.cmpB), tO = T((s) => s.obj);
    const conObj = F.per === 'ytd' && !mk;
    const fiscTxt = F.per === 'q' ? ps.map((p) => qFiscal(p, d)).filter(Boolean).join(' · ') : '';
    const ritmo = ((h % 12) + 1) / 12;
    const perTxt = d === h ? ixTxt(h) + (F.per === 'curso' ? ' (en curso)' : '') : F.per === 'q' ? `${qTxt(d)} (${MESES[d % 12]}–${MESES[h % 12]})${fiscTxt ? ' · ' + fiscTxt : ''}` : `${ixTxt(d)} – ${ixTxt(h)}`;
    const algunoCmp = ps.some((p) => comparables[p].size);
    const th = (k, t, cls = 'n') => `<th class="${cls}" data-sort="${k}">${t}${RL.flecha(F, k)}</th>`;
    const varC = (a, b) => (b ? `<td class="n ${a < b ? 'bad' : 'ok'}">${a >= b ? '+' : ''}${pct(a / b - 1)}</td>` : '<td class="n muted">—</td>');
    const cumpC = (s) => { if (!s.obj) return '<td class="n muted">—</td>'; const c = (s.totO ?? s.tot) / s.obj; const cls = c >= ritmo ? '' : c >= ritmo * 0.85 ? 'low' : 'bad'; return `<td class="n">${pct(c)}<span class="cp-bar ${cls}" title="Al ritmo, a ${ixTxt(h)} tocaría ${pct(ritmo)}"><i style="width:${Math.min(100, Math.round(c * 100))}%"></i></span></td>`; };
    const nI = RL.nColsIzq(ctxL);
    const dash = (v) => (v ? eur(v) : '—');
    const objC = (s) => `<td class="n">${isAdmin() && !s.grupo && !s.oficina ? `<input class="input cp-obj" data-obj="${s.local_id}" inputmode="decimal" value="${s.obj || ''}" placeholder="${s.anual ? Math.round(s.anual) : ''}">` : dash(s.obj)}</td>`;
    let head, body, foot, nCols;
    if (P === 'todos') {
      head = `${provs.map((p) => th('p:' + p, PROV[p])).join('')}${th('tot', 'Total', 'n sep')}${th('cmpB', 'Mismos meses ' + (Y - 1))}${th('var', 'Var.')}${conObj ? th('obj', 'Objetivo ' + Y) + th('cump', 'Cumplimiento') : ''}`;
      body = (s) => `${provs.map((p) => `<td class="n ${s.prov[p] ? '' : 'muted'}">${dash(s.prov[p])}</td>`).join('')}<td class="n sep"><b>${eur(s.tot)}</b></td><td class="n">${dash(s.cmpB)}</td>${varC(s.cmpA, s.cmpB)}${conObj ? `<td class="n" title="Suma de los objetivos de cada proveedor">${dash(s.obj)}</td>${cumpC(s)}` : ''}`;
      foot = `${provs.map((p) => `<td class="n"><a href="#" data-verprov="${p}" title="Ver el desglose de ${esc(PROV[p])} mes a mes">${dash(T((s) => s.prov[p]))}</a></td>`).join('')}<td class="n sep">${eur(tA)}</td><td class="n">${dash(cB)}</td>${varC(cA, cB)}${conObj ? `<td class="n">${tO ? eur(tO) : ''}</td>${cumpC({ tot: tA, totO: tAO, obj: tO })}` : ''}`;
      nCols = nI + provs.length + 3 + (conObj ? 2 : 0);
    } else if (porMarca) {
      // Una columna por marca (debajo, su variación en los meses comparables) y el total del proveedor.
      const bs = Object.keys(MP);
      const vs = (a, b) => (b > 0 ? `<span class="rl-sub ${a < b ? 'bad' : 'ok'}" title="Frente a los mismos meses de ${Y - 1}">${a >= b ? '+' : ''}${pct(a / b - 1)}</span>` : '');
      const celda = (v, a, b) => `<td class="n ${v ? '' : 'muted'}">${dash(v)}${vs(a, b)}</td>`;
      head = `${bs.map((b) => th('b:' + b, esc(MP[b]))).join('')}${th('tot', 'Total ' + esc(PROV[P]), 'n sep')}${th('cmpB', 'Mismos meses ' + (Y - 1))}${th('var', 'Var.')}${conObj ? th('obj', 'Objetivo ' + Y) + th('cump', 'Cumplimiento') : th('anual', 'Total ' + (Y - 1))}`;
      body = (s) => `${bs.map((b) => celda(s.br[b], s.brA[b] || 0, s.brB[b] || 0)).join('')}<td class="n sep"><b>${eur(s.tot)}</b></td><td class="n">${dash(s.cmpB)}</td>${varC(s.cmpA, s.cmpB)}${conObj ? objC(s) + cumpC(s) : `<td class="n">${dash(s.anual)}</td>`}`;
      foot = `${bs.map((b) => celda(T((s) => s.br[b]), T((s) => s.brA[b]), T((s) => s.brB[b]))).join('')}<td class="n sep">${eur(tA)}</td><td class="n">${dash(cB)}</td>${varC(cA, cB)}${conObj ? `<td class="n">${tO ? eur(tO) : ''}</td>${cumpC({ tot: tA, totO: tAO, obj: tO })}` : `<td class="n">${dash(T((s) => s.anual))}</td>`}
        </tr><tr class="cp-crec"><td colspan="${nI}">Peso de cada marca</td>${bs.map((b) => { const v = T((s) => s.br[b]); return `<td class="n">${tA && v ? (100 * v / tA).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + '%' : '—'}</td>`; }).join('')}<td class="n sep">${tA ? '100%' : '—'}</td>${'<td></td>'.repeat(conObj ? 4 : 3)}`;
      nCols = nI + bs.length + (conObj ? 5 : 4);
    } else {
      head = `${meses.map((i) => th('m:' + i, meses.length > 12 || Math.floor(d / 12) !== Y ? `${MESES[i % 12]}-${String(Math.floor(i / 12)).slice(2)}` : MESES[i % 12])).join('')}${th('tot', 'Total periodo', 'n sep')}${th('cmpB', 'Mismos meses ' + (Y - 1))}${th('var', 'Var.')}${conObj ? th('obj', 'Objetivo ' + Y) + th('cump', 'Cumplimiento') : th('anual', 'Total ' + (Y - 1))}`;
      body = (s) => `${meses.map((i) => `<td class="n ${s.m[i] ? '' : 'muted'}">${dash(s.m[i])}</td>`).join('')}<td class="n sep"><b>${eur(s.tot)}</b></td><td class="n">${dash(s.cmpB)}</td>${varC(s.cmpA, s.cmpB)}${conObj ? objC(s) + cumpC(s) : `<td class="n">${dash(s.anual)}</td>`}`;
      foot = `${meses.map((i) => { const v = T((s) => s.m[i]); return `<td class="n ${v ? '' : 'muted'}">${dash(v)}</td>`; }).join('')}<td class="n sep">${eur(tA)}</td><td class="n">${dash(cB)}</td>${varC(cA, cB)}${conObj ? `<td class="n">${tO ? eur(tO) : ''}</td>${cumpC({ tot: tA, totO: tAO, obj: tO })}` : `<td class="n">${dash(T((s) => s.anual))}</td>`}`;
      nCols = nI + meses.length + 5;
      // Segunda fila del pie: crecimiento de cada mes frente al mismo mes del año anterior.
      const ant = (i) => idsVista.reduce((t, id) => t + (porLocal.get(id)?.[mk ? P + ':' + mk : P]?.[i - 12] || 0), 0);
      foot += `</tr><tr class="cp-crec"><td colspan="${nI}">Crecimiento frente a ${Y - 1}</td>${meses.map((i) => { const a = T((s) => s.m[i]), b = ant(i); return !comparables[P].has(i) || !b ? '<td class="n muted">—</td>' : `<td class="n ${a < b ? 'bad' : 'ok'}">${a >= b ? '+' : ''}${pct(a / b - 1)}</td>`; }).join('')}${varC(cA, cB).replace('class="n ', 'class="n sep ')}${'<td></td>'.repeat(conObj ? 4 : 3)}`;
    }
    // avisos: meses del periodo que faltan o están incompletos (no entran en la comparación)
    const avisos = ps.map((p) => { const t = []; if (faltan[p].length) t.push(`faltan ${mesesTxt(faltan[p])}`); if (parciales[p].length) t.push(`${mesesTxt(parciales[p])} ${parciales[p].length > 1 ? 'parecen incompletos' : 'parece incompleto'}`); return t.length ? `<b>${esc(PROV[p])}</b>: ${t.join('; ')}` : ''; }).filter(Boolean);
    // marcas que el informe de algún mes no trae (sus columnas salen a cero ese mes)
    if (MP) {
      const g = {};
      for (const b of mk ? [mk] : porMarca ? Object.keys(MP) : []) { const s = enMarca[b]; if (!s) continue; const p0 = Math.min(...s); const f = meses.filter((i) => estado(P, i) && i > p0 && !s.has(i)); if (f.length) (g[mesesTxt(f)] ||= []).push(MP[b]); }
      for (const [t, bs] of Object.entries(g)) avisos.push(`El informe de ${t} no trae <b>${bs.map(esc).join(' ni ')}</b>`);
    }
    const sinCmp = ps.map((p) => meses.filter((i) => estado(p, i) && !comparables[p].has(i))).flat();
    // mapa de meses cargados: 24 meses hasta el último dato
    const finMapa = Math.max(h, ...provs.map(ultimo)); const mapa = rango(finMapa - 23, finMapa);
    const optsMes = rango(primero, Math.max(finMapa, h)).reverse().map((i) => [i, ixTxt(i)]);
    const optsQ = rango(primero - (primero % 3), Math.max(finMapa, h, hoyIx)).filter((i) => i % 3 === 0).reverse().map((i) => [i, `${qTxt(i)} · ${MESES[i % 12]}–${MESES[(i + 2) % 12]}${ps.some((p) => FISCAL[p] != null) ? ' (' + ps.map((p) => qFiscal(p, i)).filter(Boolean).join(', ') + ')' : ''}`]);
    // Desplegable en Red: este año, el anterior y el crecimiento de cada mes, solo de los proveedores que se miran.
    const mY = rango(Y * 12, Math.max(h, Y * 12));
    const detalle = (id) => {
      const a = porLocal.get(id) || {};
      const kk = (p) => (mk ? p + ':' + mk : p); const meses2 = [...mY, ...mY.map((i) => i - 12)];
      const pp = ps.filter((p) => a[kk(p)] && meses2.some((i) => a[kk(p)][i]));
      if (!pp.length) return `<p class="sub" style="margin:4px 0">No ha comprado ${P === 'todos' ? 'nada' : 'a ' + esc(nomP)} en ${Y - 1} ni en ${Y}.</p>`;
      const v = (k, i) => a[k]?.[i] || 0;
      const varT = (x, y) => (y ? `<span class="${x < y ? 'bad' : 'ok'}">${x >= y ? '+' : ''}${pct(x / y - 1)}</span>` : '<span class="muted">—</span>');
      // El crecimiento del total solo cuenta los meses completos en los dos años.
      const filas = pp.map((p) => {
        const dos = mY.filter((i) => estado(p, i) === 'ok' && estado(p, i - 12) === 'ok'); const suma = (k, l, d = 0) => l.reduce((t, i) => t + v(k, i - d), 0);
        const k0 = kk(p); const nom = mk ? MP[mk] : PROV[p];
        const mm = (k, d) => mY.map((i) => `<td class="${v(k, i - d) ? '' : 'muted'}">${dash(v(k, i - d))}</td>`).join('');
        const marcas = mk ? [] : Object.entries(MARCAS[p] || {}).filter(([b]) => meses2.some((i) => v(p + ':' + b, i)));
        return `<tr><td class="l"><b>${esc(nom)}</b> ${Y}</td>${mm(k0, 0)}<td><b>${eur(suma(k0, mY))}</b></td></tr>
          <tr><td class="l">${Y - 1}</td>${mm(k0, 12)}<td>${eur(suma(k0, mY, 12))}</td></tr>
          <tr class="ant"><td class="l">Crecimiento</td>${mY.map((i) => `<td>${estado(p, i) && estado(p, i - 12) ? varT(v(k0, i), v(k0, i - 12)) : '<span class="muted" title="Falta el mes en uno de los dos años">·</span>'}</td>`).join('')}<td title="Solo los meses completos en los dos años">${varT(suma(k0, dos), suma(k0, dos, 12))}</td></tr>
          ${marcas.map(([b, t]) => { const k = p + ':' + b; const d2 = dos.filter((i) => enMarca[b].has(i) && enMarca[b].has(i - 12)); return `<tr class="mar"><td class="l">${esc(t)} ${Y}</td>${mm(k, 0)}<td><b>${eur(suma(k, mY))}</b> ${varT(suma(k, d2), suma(k, d2, 12))}</td></tr><tr class="mar ant"><td class="l">${Y - 1}</td>${mm(k, 12)}<td>${eur(suma(k, mY, 12))}</td></tr>`; }).join('')}`;
      }).join('');
      return `<table class="cp-xl" style="margin:4px 0"><thead><tr><th style="text-align:left"></th>${mY.map((i) => `<th>${MESES[i % 12]}</th>`).join('')}<th>Total</th></tr></thead><tbody>${filas}</tbody></table>
        ${String(id).startsWith('G:') ? '' : `<div style="text-align:right;margin-top:4px"><a href="#" data-ficha="${id}" style="font-size:12px">Abrir la ficha del local</a></div>`}`;
    };
    const desplegar = !fijo;
    el.innerHTML = `<div class="page">${C.headHtml('Compras y objetivos', `${esc(TABS[P])}${mk ? ' · ' + esc(nomP) : ''} · ${perTxt} · ${nLoc} locales`, isAdmin() ? (sid === 'franquicias' ? '<button class="btn" id="cp-obj">Objetivos por trimestre</button>' : '') + '<button class="btn primary" id="cp-up">Cargar compras</button><input type="file" id="cp-file" accept=".xlsx,.xlsm,.xls,.csv" hidden>' : '')}
      <div class="rl-tabs" role="tablist">${Object.entries(TABS).map(([k, t]) => `<button role="tab" data-prov="${k}" aria-selected="${P === k}">${t}</button>`).join('')}</div>
      ${dosTipos ? `<div class="lc-chips" style="margin-bottom:8px" role="group" aria-label="Propios o franquiciados">${[['todos', 'Total'], ['propio', 'Propios'], ['franquicia', 'Franquiciados']].map(([k, t]) => `<button data-tipo="${k}" aria-pressed="${F.modelo === k}">${t}</button>`).join('')}</div>` : ''}
      ${MP ? `<div class="lc-chips" style="margin-bottom:8px" role="group" aria-label="Marcas de ${esc(PROV[P])}">${[['cols', 'Desglose por marca'], ['mes', 'Total mes a mes'], ...Object.entries(MP)].map(([k, t]) => `<button data-marca="${k}" aria-pressed="${F.marca === k}">${esc(t)}</button>`).join('')}</div>` : ''}
      ${RL.barra(C, F, ctxL, all, { antes: RL.sel(C, 'cp-per', 'Periodo', F.per, PERIODOS) + (F.per === 'libre' ? RL.sel(C, 'cp-desde', 'Desde', d, optsMes) : '') + (F.per === 'q' ? RL.sel(C, 'cp-trim', 'Trimestre', d, optsQ) : F.per === 'curso' ? '' : RL.sel(C, 'cp-hasta', F.per === 'mes' ? 'Mes' : 'Hasta', h, optsMes)), extra: RL.sel(C, 'cp-ver', 'Ver por', F.ver, VERPOR) })}
      <details class="card rl-cov-card" style="margin-bottom:8px;padding:10px 14px" ${F.verMapa ? 'open' : ''}><summary style="cursor:pointer;font-size:13px"><b>Datos cargados</b> · ${ps.map((p) => `${esc(PROV[p])} hasta ${ultimo(p) >= 0 ? ixTxt(ultimo(p)) : '—'}`).join(' · ')}</summary>
        <div class="rl-cov" style="--n:${mapa.length};margin-top:10px">
          <div class="row hd"><span></span>${mapa.map((i) => `<span>${i % 12 === 0 || i === mapa[0] ? MESES[i % 12] + '-' + String(Math.floor(i / 12)).slice(2) : MESES[i % 12][0]}</span>`).join('')}<span></span></div>
          ${provs.map((p) => `<div class="row"><b>${esc(PROV[p])}</b>${mapa.map((i) => `<i class="${estado(p, i)} ${i >= d && i <= h ? 'sel' : ''}" title="${ixTxt(i)}: ${cob[p]?.[i]?.size ? cob[p][i].size + ' códigos' + (estado(p, i) === 'part' ? ' (incompleto)' : '') : 'sin datos'}"></i>`).join('')}<small>${ultimo(p) >= 0 ? 'hasta ' + ixTxt(ultimo(p)) : 'sin datos'}</small></div>`).join('')}
          <p class="sub" style="margin:6px 0 0"><span style="display:inline-block;width:10px;height:10px;background:#00c875;border-radius:2px"></span> completo &nbsp; <span style="display:inline-block;width:10px;height:10px;background:#fdab3d;border-radius:2px"></span> incompleto &nbsp; <span style="display:inline-block;width:10px;height:10px;background:#e9ecf2;border-radius:2px"></span> sin datos &nbsp; · el recuadro marca el periodo elegido</p>
        </div></details>
      ${avisos.length ? `<div class="rl-aviso">${avisos.join(' · ')}. ${algunoCmp ? `La comparación con ${Y - 1} usa solo los meses completos en los dos años.` : ''}</div>` : sinCmp.length && algunoCmp ? `<div class="rl-aviso">La comparación con ${Y - 1} no incluye ${mesesTxt([...new Set(sinCmp)].sort((a, z) => a - z))}: falta ese mes en ${Y - 1}.</div>` : ''}
      ${F.franq ? `<div class="sub" style="margin:0 0 10px;font-size:12.5px">Solo el franquiciado <b>${esc(F.franq)}</b>. <a href="#" id="cp-franq-x">Ver toda la red</a></div>` : ''}
      ${ocultos || F.verSinCompra ? `<div class="sub" style="margin:0 0 10px;font-size:12.5px">${F.verSinCompra ? `Se ven también los locales sin compras${P === 'todos' ? '' : ' de ' + esc(nomP)} en ${Y - 1} ni ${Y}.` : `${ocultos} ${ocultos === 1 ? 'local no sale porque no ha comprado' : 'locales no salen porque no han comprado'}${P === 'todos' ? '' : ' a ' + esc(nomP)} nada en ${Y - 1} ni en ${Y}.`} <a href="#" id="cp-sincompra">${F.verSinCompra ? 'Ocultarlos' : 'Mostrarlos'}</a></div>` : ''}
      <div class="rl-kpis">
        <div><span>Compras · ${perTxt}</span><b>${eur(tA)}</b><small>${reparto || `${meses.length} ${meses.length === 1 ? 'mes' : 'meses'}`}</small></div>
        <div><span>Mismos meses de ${Y - 1}</span><b>${cB ? eur(cB) : '—'}</b>${cB ? `<small class="${cA < cB ? 'bad' : 'ok'}">${cA >= cB ? '+' : ''}${pct(cA / cB - 1)} (${eur(cA)} en ${Y})</small>` : '<small>sin meses comparables</small>'}</div>
        <div><span>Objetivo ${Y}</span><b>${conObj && tO ? eur(tO) : '—'}</b><small>${conObj ? (P === 'todos' ? 'suma de los proveedores' : 'anual') : mk ? `es del total de ${esc(PROV[P])}` : 'elige «Acumulado del año»'}</small></div>
        <div><span>Cumplimiento</span><b>${conObj && tO ? pct(tAO / tO) : '—'}</b>${conObj && tO ? `<small>al ritmo tocaría ${pct(ritmo)}</small>` : '<small>&nbsp;</small>'}</div>
      </div>
      <div class="lc-wrap"><table class="lc-t"><thead><tr>${RL.colsHead(ctxL).replace('<th>ID de salón</th>', `<th data-sort="dni">ID de salón${RL.flecha(F, 'dni')}</th>`).replace('<th>Local</th>', `<th data-sort="local">Local${RL.flecha(F, 'local')}</th>`)}${head}</tr></thead>
      <tbody>${list.map((s) => (s.oficina ? `<tr data-of="${esc(s.oficina)}" title="Compras hechas desde la oficina del grupo, no desde un salón"><td colspan="${nI}"><b>${esc(s.oficina)} · compras del grupo</b><span class="rl-sub">Oficina del franquiciado (códigos sin salón)</span></td>${body(s)}</tr>${desplegar && F.abiertos.includes('G:' + s.oficina) ? `<tr class="cp-det"><td colspan="${nCols}" style="background:var(--soft);text-align:left;padding:6px 12px">${detalle('G:' + s.oficina)}</td></tr>` : ''}` : s.grupo != null ? `<tr data-g="${esc(s.grupo)}" title="Ver sus locales"><td colspan="${nI}"><b>${esc(s.nombre)}</b><span class="rl-sub">${s.n} ${s.n === 1 ? 'local' : 'locales'}</span></td>${body(s)}</tr>` : `<tr data-l="${s.local_id}"${desplegar ? ` title="${F.abiertos.includes(s.local_id) ? 'Plegar' : 'Ver mes a mes'}"` : ''}>${RL.colsRow(C, L.get(s.local_id), ctxL)}${body(s)}</tr>${desplegar && F.abiertos.includes(s.local_id) ? `<tr class="cp-det"><td colspan="${nCols}" style="background:var(--soft);text-align:left;padding:6px 12px">${detalle(s.local_id)}</td></tr>` : ''}`)).join('') || `<tr><td colspan="${nCols}"><div class="empty">No hay locales con estos filtros.</div></td></tr>`}</tbody>
      ${list.length ? `<tfoot><tr><td colspan="${nI}">Total (${nLoc} locales)</td>${foot}</tr></tfoot>` : ''}</table></div>
      ${isAdmin() && sinLocal.length ? `<details class="card" style="margin-top:10px"><summary style="cursor:pointer;font-weight:700">Códigos sin local (${sinLocal.length}) · ${eur(sinLocal.reduce((t, s) => t + s.tot, 0))} en el periodo</summary>
        <p class="sub">Compras cuyo código no está en ninguna ficha. Al asignarlo, el código se guarda en Códigos del local y las compras pasan a la lista.</p>
        <table class="lc-t"><thead><tr><th>Proveedor</th><th>Código</th><th>Nombre en el fichero</th><th class="n">Periodo</th><th></th></tr></thead><tbody>
        ${sinLocal.sort((a, z) => z.tot - a.tot).map((s) => `<tr><td>${esc(PROV[s.proveedor])}</td><td class="lc-dni">${esc(s.codigo)}</td><td>${esc(s.nombre || '')}</td><td class="n">${eur(s.tot)}</td><td><button class="btn sm" data-asig="${esc(s.codigo)}" data-p="${s.proveedor}">Asignar local</button></td></tr>`).join('')}
        </tbody></table></details>` : ''}
      ${cargas.length ? `<details class="card" style="margin-top:10px"><summary style="cursor:pointer;font-weight:700">Cargas de compras</summary><table class="lc-t" style="margin-top:8px"><thead><tr><th>Proveedor</th><th>Fichero</th><th>Meses</th><th class="n">Filas</th><th class="n">Importe</th><th>Casado</th><th>Cargado</th><th></th></tr></thead><tbody>${cargas.map((c) => `<tr><td>${esc(PROV[c.proveedor])}</td><td>${esc(c.archivo || '')}</td><td>${C.fmtD(c.desde)} – ${C.fmtD(c.hasta)}</td><td class="n">${c.filas}</td><td class="n">${eur(c.importe)}</td><td>${c.sin_local ? c.sin_local + ' códigos sin local' : 'todo casado'}</td><td>${C.fmtD(c.created_at)}</td><td><button class="btn sm ghost" data-borrar="${c.id}">Borrar</button></td></tr>`).join('')}</tbody></table></details>` : ''}
    </div>`;
    const S = (s) => el.querySelector(s);
    RL.bindBarra(el, F, draw); RL.bindOrden(el, F, draw);
    if (S('#cp-obj')) S('#cp-obj').onclick = () => abrirObjetivos(C, sid, null);
    const mp = S('.rl-cov-card'); if (mp) mp.ontoggle = () => { F.verMapa = mp.open; };
    el.querySelectorAll('[data-prov]').forEach((b) => b.onclick = () => { F.prov = b.dataset.prov; F.sort = null; draw(); });
    el.querySelectorAll('[data-marca]').forEach((b) => b.onclick = () => { F.marca = b.dataset.marca; F.sort = null; draw(); });
    el.querySelectorAll('[data-tipo]').forEach((b) => b.onclick = () => { ponTipo(b.dataset.tipo); draw(); });
    S('#cp-per').onchange = (e) => { F.per = e.target.value; if (F.per === 'libre' && F.desde == null) F.desde = h - (h % 12); draw(); };
    const ha = S('#cp-hasta'); if (ha) ha.onchange = (e) => { F.hasta = +e.target.value; draw(); };
    const tr_ = S('#cp-trim'); if (tr_) tr_.onchange = (e) => { F.trim = +e.target.value; draw(); };
    S('#cp-ver').onchange = (e) => { F.ver = e.target.value; F.sort = null; draw(); };
    const fx = S('#cp-franq-x'); if (fx) fx.onclick = (e) => { e.preventDefault(); F.franq = null; draw(); };
    const sc = S('#cp-sincompra'); if (sc) sc.onclick = (e) => { e.preventDefault(); F.verSinCompra = !F.verSinCompra; draw(); };
    el.querySelectorAll('[data-verprov]').forEach((a) => a.onclick = (e) => { e.preventDefault(); F.prov = a.dataset.verprov; F.sort = null; draw(); });
    el.querySelectorAll('tr[data-g]').forEach((tr) => tr.onclick = () => { if (F.ver === 'modelo') ponTipo(tr.dataset.g); else if (F.ver === 'franq') { const s = list.find((x) => x.grupo === tr.dataset.g); F.franq = s ? s.nombre : null; } else F.am = tr.dataset.g; F.ver = 'local'; F.sort = null; draw(); });
    const de = S('#cp-desde'); if (de) de.onchange = (e) => { F.desde = +e.target.value; draw(); };
    el.querySelectorAll('tr[data-l]').forEach((tr) => tr.onclick = (e) => {
      if (e.target.closest('input,button')) return;
      const id = +tr.dataset.l;
      // En Red se despliega debajo; en Propios y Franquicias se abre la ficha.
      if (desplegar) { const k = F.abiertos.indexOf(id); if (k >= 0) F.abiertos.splice(k, 1); else F.abiertos.push(id); draw(); return; }
      C.S.lcTab = 'compras'; location.hash = 'local-' + id;
    });
    el.querySelectorAll('tr[data-of]').forEach((tr) => tr.onclick = () => { if (!desplegar) return; const id = 'G:' + tr.dataset.of; const k = F.abiertos.indexOf(id); if (k >= 0) F.abiertos.splice(k, 1); else F.abiertos.push(id); draw(); });
    el.querySelectorAll('[data-ficha]').forEach((a) => a.onclick = (e) => { e.preventDefault(); C.S.lcTab = 'compras'; location.hash = 'local-' + a.dataset.ficha; });
    el.querySelectorAll('[data-asig]').forEach((b) => b.onclick = async () => {
      const q = await C.ask('Asignar local', `¿De qué local es el código ${b.dataset.asig} de ${PROV[b.dataset.p]}? Escribe su ID de salón (LC-00123), parte del nombre o su franquiciado:`, '');
      if (!q) return;
      const m = String(q).match(/LC-?0*(\d+)/i);
      const cand = m ? all.filter((s) => s.id === +m[1]) : all.filter((s) => FB.casa(q, [s.nombre, s.franquiciado, s.fq]) && s.estado !== 'cerrado' && s.estado !== 'descartado');
      if (cand.length !== 1) return C.toast(cand.length ? `Hay ${cand.length} locales que encajan: escribe el ID de salón` : 'No encuentro ese local');
      if (!(await C.confirmBox('Asignar local', `El código ${b.dataset.asig} de ${PROV[b.dataset.p]} pasa a ser de ${cand[0].nombre} (${cand[0].dni}).`))) return;
      const { error } = await C.sb.rpc('compras_asignar', { p_proveedor: b.dataset.p, p_codigo: b.dataset.asig, p_local: cand[0].id });
      if (error) return C.err(error);
      renderCompras(el, sid, C);
    });
    el.querySelectorAll('[data-borrar]').forEach((b) => b.onclick = async () => {
      const c = cargas.find((x) => x.id === +b.dataset.borrar);
      if (!(await C.confirmBox('Borrar carga', `Se quitan las compras de ${PROV[c.proveedor]} que entraron con «${c.archivo || 'esta carga'}» (${c.filas} filas). No se puede deshacer, pero puedes volver a cargar el fichero.`))) return;
      const { error } = await C.sb.rpc('compras_borrar_carga', { p_carga: c.id });
      if (error) return C.err(error);
      C.toast('Carga borrada'); renderCompras(el, sid, C);
    });
    el.querySelectorAll('[data-obj]').forEach((i) => i.onchange = async () => {
      const id = +i.dataset.obj; const v = i.value.trim();
      const r = v === '' ? await C.sb.from('compras_objetivos').delete().eq('company_id', EMPRESA()).eq('local_id', id).eq('proveedor', P).eq('anio', Y)
        : await C.sb.from('compras_objetivos').upsert({ company_id: EMPRESA(), local_id: id, proveedor: P, anio: Y, importe: num(v), updated_by: C.S.me.email, updated_at: new Date().toISOString() });
      if (r.error) return C.err(r.error);
      const k = objs.findIndex((o) => o.local_id === id && o.proveedor === P && o.anio === Y);
      if (k >= 0) objs.splice(k, 1); if (v !== '') objs.push({ local_id: id, proveedor: P, anio: Y, importe: num(v) });
      C.toast('Objetivo guardado'); draw();
    });
    const up = S('#cp-up'); if (up) { const fi = S('#cp-file'); up.onclick = () => fi.click(); fi.onchange = () => fi.files[0] && importar(fi.files[0], () => renderCompras(el, sid, C)); }
  };
  draw();
}

/* ---------- lectores ---------- */
async function xlsxLib() {
  if (window.XLSX) return window.XLSX;
  await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar el lector de Excel')); document.head.appendChild(s); });
  return window.XLSX;
}
const filasDe = (XLSX, ws) => XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
const mesDe = (v) => {
  if (v instanceof Date) return ym(v.getFullYear(), v.getMonth() + 1);
  const s = String(v ?? '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})/))) return ym(m[1], +m[2]);
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/))) return ym(m[3], +m[2]);
  if ((m = s.match(/^(\d{1,2})[/.-](\d{4})$/))) return ym(m[2], +m[1]);
  if ((m = s.match(/^([A-Za-z]{3})[a-z]*[ .-]?(\d{4})$/)) && MES_EN[m[1].toUpperCase()]) return ym(m[2], MES_EN[m[1].toUpperCase()]);
  return null;
};
function agrega(lineas) {
  const by = new Map();
  for (const l of lineas) { if (!l.codigo || !l.mes) continue; const k = l.codigo + '|' + l.mes; const a = by.get(k) || { codigo: l.codigo, nombre: l.nombre, mes: l.mes, importe: 0, bruto: 0, unidades: 0 }; a.importe += l.importe || 0; a.bruto += l.bruto || 0; a.unidades += l.unidades || 0; if (!a.nombre && l.nombre) a.nombre = l.nombre; by.set(k, a); }
  return [...by.values()].map((a) => ({ ...a, importe: r2(a.importe), bruto: r2(a.bruto), unidades: r2(a.unidades) }));
}
/* Central de compras. Cada compra se casa por el CCO del salón (un código por salón); el CÓDIGO CLIENTE es del
   franquiciado y solo se usa si la línea no trae CCO. Lee todas las hojas que reconoce:
   - formato X3 por línea: CÓDIGO CLIENTE, CCO, FECHA FACTURA, IMPORTE NETO LINEA;
   - formato anual: Ejercicio, Periodo, CodigoCliente, CCO SAGEX3, BaseImponible. */
export function leerCentral(XLSX, wb) {
  const out = []; let vistas = 0;
  const codigo = (cco, cli) => { const c = String(cco ?? '').trim(); return c && c !== '0' ? c : cli != null && cli !== '' ? pad7(String(cli).trim()) : null; };
  for (const n of wb.SheetNames) {
    const A = filasDe(XLSX, wb.Sheets[n]);
    let hi = A.slice(0, 15).findIndex((r) => (r || []).some((c) => norm(c) === 'codigo cliente') && (r || []).some((c) => norm(c) === 'fecha factura'));
    if (hi >= 0) {
      const H = A[hi].map(norm); const i = (t) => H.indexOf(t);
      const K = { cod: i('codigo cliente'), nom: i('descripcion cliente'), store: i('store name'), f: i('fecha factura'), neto: i('importe neto linea'), bruto: i('importe bruto linea'), u: i('unidades'), cco: i('cco') };
      if (K.neto < 0) continue;
      vistas++;
      for (const r of A.slice(hi + 1)) {
        if (!r) continue; const cod = codigo(K.cco >= 0 ? r[K.cco] : null, r[K.cod]); if (!cod) continue;
        out.push({ codigo: cod, nombre: (K.store >= 0 && r[K.store]) || r[K.nom], mes: mesDe(r[K.f]), importe: num(r[K.neto]), bruto: num(r[K.bruto]), unidades: num(r[K.u]) });
      }
      continue;
    }
    hi = A.slice(0, 15).findIndex((r) => (r || []).some((c) => norm(c) === 'ejercicio') && (r || []).some((c) => norm(c) === 'periodo') && (r || []).some((c) => norm(c) === 'codigocliente'));
    if (hi >= 0) {
      const H = A[hi].map(norm); const i = (t) => H.indexOf(t);
      const K = { y: i('ejercicio'), m: i('periodo'), cod: i('codigocliente'), cco: i('cco sagex3'), nom: i('baseclientes.razonsocial'), store: i('store name'), imp: i('baseimponible'), bruto: i('importebruto'), u: i('unidades') };
      if (K.imp < 0) continue;
      vistas++;
      for (const r of A.slice(hi + 1)) {
        if (!r || !r[K.y] || !r[K.m]) continue; const cod = codigo(K.cco >= 0 ? r[K.cco] : null, r[K.cod]); if (!cod) continue;
        out.push({ codigo: cod, nombre: (K.store >= 0 && r[K.store]) || r[K.nom], mes: ym(+r[K.y], +r[K.m]), importe: num(r[K.imp]), bruto: num(r[K.bruto]), unidades: num(r[K.u]) });
      }
    }
  }
  if (!vistas) throw new Error('No encuentro una hoja de la central (con «CÓDIGO CLIENTE», «FECHA FACTURA» e «IMPORTE NETO LINEA», o con «Ejercicio», «Periodo» y «BaseImponible»).');
  return agrega(out);
}
/* Wella (informe BW): Ship-to Party (20xxxxxx) y el mes más reciente de «Net Invoice Sales». */
export function leerWella(XLSX, wb) {
  const n = wb.SheetNames.find((x) => norm(x) === 'total') || wb.SheetNames[0];
  const A = filasDe(XLSX, wb.Sheets[n]);
  const top = A.findIndex((r) => (r || []).some((c) => norm(c) === 'net invoice sales'));
  const per = A.findIndex((r) => (r || []).some((c) => norm(c) === 'fiscal period hierarchy'));
  if (top < 0 || per < 0) throw new Error('No reconozco el informe de Wella (faltan «Net Invoice Sales» y «Fiscal Period Hierarchy»).');
  const netFrom = A[top].findIndex((c) => norm(c) === 'net invoice sales'); const grossFrom = A[top].findIndex((c) => norm(c) === 'gross sales');
  const meses = A[per].map((c, j) => ({ j, mes: mesDe(c) })).filter((x) => x.mes);
  const net = meses.filter((x) => x.j >= netFrom).sort((a, z) => z.mes.localeCompare(a.mes))[0];
  const gross = meses.filter((x) => x.j >= grossFrom && x.j < netFrom && x.mes === net?.mes)[0];
  if (!net) throw new Error('No encuentro el mes en el bloque «Net Invoice Sales».');
  const out = [];
  for (const r of A.slice(per + 2)) {
    if (!r) continue; let j = -1;
    for (let c = 0; c < r.length; c++) if (/^20\d{6}$/.test(String(r[c] ?? '').trim())) j = c;
    if (j < 0) continue;
    out.push({ codigo: String(r[j]).trim(), nombre: r[j + 1], mes: net.mes, importe: num(r[net.j]), bruto: gross ? num(r[gross.j]) : null, unidades: null });
  }
  return agrega(out);
}
/* L'Oréal, «Cierres Provalliance»: una fila por SoldtoNEOcode y un bloque por marca con FY, YTD y MTD. Se guarda el
   MTD del año más reciente de las marcas principales; el resto de bloques (INOA, DIA, Serie Expert…) son submarcas
   que ya están dentro de ellas. Las marcas pueden venir en varias hojas. Los «JEAN LOUIS DAVID (P)/(E)» son
   stands, no salones. El fichero no dice el mes. Devuelve null si no es un Cierre. */
const BLOQUES = { "l'oreal professionnel": 'lp', kerastase: 'k', redken: 'rk', 'shu uemura pro': 'su', 'color wow': 'cw' };
export function leerLoreal(XLSX, wb) {
  const by = new Map(); const vistas = new Set(); let anio = null;
  for (const n of wb.SheetNames) {
    const A = filasDe(XLSX, wb.Sheets[n]);
    const hi = A.slice(0, 15).findIndex((r) => (r || []).some((c) => norm(c) === 'soldtoneocode'));
    if (hi < 1) continue;
    const top = A.slice(0, hi).reverse().find((r) => (r || []).some((c) => BLOQUES[norm(c)]));
    if (!top) continue;
    const H = Array.from(A[hi], norm); const cod = H.indexOf('soldtoneocode'), nom = H.indexOf('soldtoneodescription'), c4 = H.findIndex((h) => h.startsWith('level 4'));
    const ini = Array.from(top, (c, j) => [j, norm(c)]).filter(([, t]) => t);
    const cols = [];
    ini.forEach(([j, t], x) => {
      const b = BLOQUES[t]; if (!b || vistas.has(b)) return;
      const mtd = H.map((h, k) => [k, h.match(/^mtd (\d{4})$/)]).filter(([k, m]) => m && k >= j && k < (ini[x + 1]?.[0] ?? H.length)).map(([k, m]) => [k, +m[1]]).sort((a, z) => z[1] - a[1])[0];
      if (!mtd) { // bloque sin mes: se ignora si está vacío; si trae compras, falta un dato
        const ks = H.map((_, k) => k).filter((k) => k >= j && k < (ini[x + 1]?.[0] ?? H.length));
        if (!A.slice(hi + 1).some((r) => r && /^\d{6,}$/.test(String(r[cod] ?? '').trim()) && ks.some((k) => num(r[k])))) return;
      }
      if (!mtd) throw new Error(`El bloque de ${MARCAS.loreal[b]} no trae la columna del mes (MTD).`);
      if (anio && anio !== mtd[1]) throw new Error('Las marcas del fichero no son del mismo año.');
      anio = mtd[1]; vistas.add(b); cols.push([b, mtd[0]]);
    });
    for (const r of A.slice(hi + 1)) {
      const c = String(r?.[cod] ?? '').trim(); if (!/^\d{6,}$/.test(c) || /jean louis david \((p|e)\)$/.test(norm(r[c4]))) continue;
      const f = by.get(c) || by.set(c, { codigo: c, nombre: r[nom], m: {} }).get(c);
      for (const [b, k] of cols) f.m[b] = (f.m[b] || 0) + num(r[k]);
    }
  }
  if (!vistas.size) return null;
  const filas = [];
  for (const f of by.values()) {
    const marcas = Object.fromEntries(Object.entries(f.m).map(([b, v]) => [b, r2(v)]).filter(([, v]) => v));
    if (Object.keys(marcas).length) filas.push({ codigo: f.codigo, nombre: f.nombre, importe: r2(Object.values(marcas).reduce((t, v) => t + v, 0)), marcas });
  }
  return { anio, filas };
}
/* Meses que nombra el fichero: «CIERRE … JUNIO 2026», «Cierre sept», «202604 Cierres…». */
export function mesesDelNombre(nombre) {
  const t = norm(nombre); const m = t.match(/(?:^|\D)20\d{2}[-_ ]?(0[1-9]|1[0-2])(?!\d)/); if (m) return [+m[1]];
  return ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'sept', 'octubre', 'noviembre', 'diciembre'].map((x, i) => (t.includes(x) ? i + 1 : 0)).filter(Boolean);
}
async function cierreLoreal(XLSX, wb, nombre) {
  const c = leerLoreal(XLSX, wb); if (!c) return null;
  const ms = mesesDelNombre(nombre);
  if (ms.length > 1) throw new Error(`Este cierre junta varios meses (${ms.map((m) => MESES[m - 1]).join(' y ')}): pide a L'Oréal un fichero por mes.`);
  const q = await C.ask('Mes del cierre', `¿De qué mes de ${c.anio} es este cierre? El fichero no lo dice (escribe el número, del 1 al 12):`, ms.length ? String(ms[0]) : '');
  if (!q) return [];
  const mes = +String(q).trim(); if (!(Number.isInteger(mes) && mes >= 1 && mes <= 12)) throw new Error('Escribe el mes con un número del 1 al 12.');
  return c.filas.map((f) => ({ ...f, mes: ym(c.anio, mes) }));
}
/* L'Oréal / GHD: columnas de código, mes (o fecha) e importe. */
export function leerGenerico(XLSX, wb) {
  for (const n of wb.SheetNames) {
    const A = filasDe(XLSX, wb.Sheets[n]);
    const hi = A.slice(0, 15).findIndex((r) => (r || []).some((c) => /codigo|code|soldto|sold-to|cliente|customer/.test(norm(c))) && (r || []).some((c) => /importe|neto|net|sales|ventas|compras|eur/.test(norm(c))));
    if (hi < 0) continue;
    const H = A[hi].map(norm); const f = (re) => H.findIndex((c) => re.test(c));
    const K = { cod: f(/soldto|sold-to|^codigo|code|cliente|customer/), nom: f(/nombre|name|descripcion|razon/), mes: f(/^mes|month|periodo|period|fecha|date/), imp: f(/neto|net|importe|sales|ventas|compras/) };
    if (K.cod < 0 || K.imp < 0 || K.mes < 0) continue;
    return agrega(A.slice(hi + 1).filter((r) => r && r[K.cod] != null).map((r) => ({ codigo: String(r[K.cod]).trim(), nombre: K.nom >= 0 ? r[K.nom] : null, mes: mesDe(r[K.mes]), importe: num(r[K.imp]) })));
  }
  throw new Error('No encuentro columnas de código, mes e importe.');
}

async function importar(file, done) {
  try {
    const prov = await elegir();
    if (!prov) return;
    C.toast('Leyendo el Excel…');
    const XLSX = await xlsxLib();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const cierre = prov === 'loreal' ? await cierreLoreal(XLSX, wb, file.name) : null;
    if (cierre && !cierre.length) return;
    const filas = cierre || (prov === 'central' ? leerCentral(XLSX, wb) : prov === 'wella' ? leerWella(XLSX, wb) : leerGenerico(XLSX, wb));
    if (!filas.length) throw new Error('El fichero no tiene filas con importe.');
    const meses = [...new Set(filas.map((f) => f.mes))].sort();
    const total = filas.reduce((s, f) => s + f.importe, 0);
    if (!(await C.confirmBox('Cargar compras de ' + PROV[prov], `${filas.length} filas · ${[...new Set(filas.map((f) => f.codigo))].length} códigos · ${meses.length === 1 ? MESES[+meses[0].slice(5, 7) - 1] + ' ' + meses[0].slice(0, 4) : 'de ' + meses[0].slice(0, 7) + ' a ' + meses.at(-1).slice(0, 7)} · ${eur(total)}. ${cierre ? 'Se sustituye lo que hubiera de estos códigos en ese mes; los demás códigos no se tocan.' : 'Los meses que ya estuvieran cargados de este proveedor se sustituyen.'}`))) return;
    const { data: c, error: e1 } = await C.sb.from('compras_cargas').insert({ company_id: EMPRESA(), proveedor: prov, archivo: file.name, desde: meses[0], hasta: meses.at(-1), filas: filas.length, importe: r2(total) }).select('id').single();
    if (e1) throw e1;
    // sustituir los meses del fichero: borrar lo anterior de esos meses y proveedor
    // (los cierres de L'Oréal llegan a veces por partes —franquicias, OMC—: ahí solo se sustituyen los códigos del fichero)
    let del = C.sb.from('compras_mes').delete().eq('company_id', EMPRESA()).eq('proveedor', prov).in('mes', meses);
    if (cierre) del = del.in('codigo', filas.map((f) => f.codigo));
    const { error: e0 } = await del; if (e0) throw e0;
    for (let i = 0; i < filas.length; i += 500) {
      const { error } = await C.sb.from('compras_mes').insert(filas.slice(i, i + 500).map((f) => ({ ...f, company_id: EMPRESA(), carga_id: c.id, proveedor: prov, nombre: f.nombre == null ? null : String(f.nombre) })));
      if (error) throw error;
    }
    const { data: sin, error: e2 } = await C.sb.rpc('compras_casar', { p_carga: c.id }); if (e2) throw e2;
    // las cargas anteriores que se han quedado sin filas desaparecen de la lista de cargas
    const { data: viejas } = await C.sb.from('compras_cargas').select('id').eq('company_id', EMPRESA()).eq('proveedor', prov).neq('id', c.id);
    for (const v of viejas || []) { const { count } = await C.sb.from('compras_mes').select('id', { count: 'exact', head: true }).eq('carga_id', v.id); if (count === 0) await C.sb.rpc('compras_borrar_carga', { p_carga: v.id }); }
    C.toast(`Compras cargadas${sin ? ` · ${sin} códigos sin local (filtro «Sin local»)` : ''}`);
    C.S.cpF3 = { ...(C.S.cpF3 || {}), prov, hasta: null, sort: null };
    done && done();
  } catch (e) { C.err(e); }
}
function elegir() {
  return new Promise((ok) => {
    const d = document.createElement('div');
    d.innerHTML = `<div class="modal-bg" style="position:fixed;inset:0;background:rgba(0,0,0,.35);display:grid;place-items:center;z-index:999"><div class="card" style="min-width:300px;display:grid;gap:10px"><h3>¿De qué proveedor es el fichero?</h3>${Object.entries(PROV).map(([k, t]) => `<button class="btn" data-p="${k}">${t}</button>`).join('')}<button class="btn ghost" data-p="">Cancelar</button></div></div>`;
    document.body.appendChild(d);
    d.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => { d.remove(); ok(b.dataset.p || null); });
  });
}

/* ---------- pestaña Compras de la ficha del local ---------- */
export const PROVEEDORES = PROV;
export async function fichaCompras(localId, ctx) {
  C = ctx || C; css();
  const y = new Date().getFullYear();
  const [{ data, error }, { data: obj }, cobL] = await Promise.all([
    C.sb.from('compras_mes').select('proveedor,mes,importe,marcas').eq('company_id', EMPRESA()).eq('local_id', localId).gte('mes', ym(y - 1, 1)).order('mes'),
    C.sb.from('compras_objetivos').select('proveedor,importe,anio').eq('company_id', EMPRESA()).eq('local_id', localId).eq('anio', y),
    // meses de L'Oréal cargados este año: los que faltan (llegan tarde o juntos) no cuentan en la variación
    todo(() => C.sb.from('compras_mes').select('mes').eq('company_id', EMPRESA()).eq('proveedor', 'loreal').gte('mes', ym(y, 1)).order('id')).then((r) => new Set(r.map((x) => +x.mes.slice(5, 7))), () => null),
  ]);
  if (error) return `<div class="card"><h3>Compras</h3><p class="sub">${esc(error.message)}</p></div>`;
  const provs = Object.keys(PROV).filter((p) => (data || []).some((r) => r.proveedor === p) || (obj || []).some((o) => o.proveedor === p));
  if (!provs.length) return `<div class="card"><h3>Compras</h3><p class="sub">No hay compras cargadas para este local. Revisa en Códigos que tenga su código de cada proveedor (central: CCO X3 del salón; Wella: ship-to; L'Oréal: SoldTo).</p></div>`;
  const tot = (pp, yy, m, b, soloCob) => (data || []).filter((r) => (!pp || r.proveedor === pp) && r.mes === ym(yy, m) && !(soloCob && cobL && r.proveedor === 'loreal' && !cobL.has(m))).reduce((s, r) => s + (b ? deMarca(r, b) : +r.importe), 0);
  const marcasDe = (p) => Object.entries(MARCAS[p] || {}).filter(([b]) => (data || []).some((r) => r.proveedor === p && deMarca(r, b)));
  const ultG = Array.from({ length: 12 }, (_, i) => tot(null, y, i + 1)).reduce((u, x, i) => (x ? i + 1 : u), 0);
  const fmt = (x) => (x ? Math.round(x).toLocaleString('es-ES', { useGrouping: 'always' }) : '');
  const fila = (pp, yy, nombre, cls, m_) => {
    const ms = Array.from({ length: 12 }, (_, i) => tot(pp, yy, i + 1, m_)); const t = ms.reduce((s, x) => s + x, 0);
    let var_ = '';
    if (yy === y) { const a = Array.from({ length: ultG }, (_, i) => tot(pp, y - 1, i + 1, m_, true)).reduce((s, x) => s + x, 0); const b = ms.slice(0, ultG).reduce((s, x) => s + x, 0); var_ = a > 0 ? `<span style="color:${b >= a ? '#1a7f37' : '#c0392b'}">${b >= a ? '+' : ''}${pct(b / a - 1)}</span>` : ''; }
    return `<tr class="${cls}"><td style="text-align:left;white-space:nowrap">${nombre}</td>${ms.map((x) => `<td>${fmt(x)}</td>`).join('')}<td><b>${fmt(t)}</b></td><td>${var_}</td></tr>`;
  };
  const tabla = `<div class="card" data-sec="todos"><h3>Compras por mes</h3><p class="sub">Importes en euros. La variación compara ${y} con ${y - 1} solo de enero a ${ultG ? MESES[ultG - 1] : '—'} (meses con datos en ${y}).${cobL && provs.includes('loreal') && ultG && Array.from({ length: ultG }, (_, i) => i + 1).some((m) => !cobL.has(m)) ? ` De L'Oréal faltan por cargar ${mesesTxt(Array.from({ length: ultG }, (_, i) => i + 1).filter((m) => !cobL.has(m)).map((m) => ix(ym(y, m))))}: no cuentan en su variación.` : ''}</p>
    <div class="tablewrap" style="overflow-x:auto"><table class="cp-xl" data-nosort><thead><tr><th style="text-align:left">Proveedor</th>${MESES.map((m) => `<th>${m}</th>`).join('')}<th>Total</th><th>Var.</th></tr></thead><tbody>
    ${provs.map((p) => fila(p, y, `${esc(PROV[p])} ${y}`, '') + fila(p, y - 1, `<span class="sub">${y - 1}</span>`, 'ant') + marcasDe(p).map(([b, t]) => fila(p, y, `${esc(t)} ${y}`, 'mar', b) + fila(p, y - 1, `<span class="sub">${y - 1}</span>`, 'mar ant', b)).join('')).join('')}
    ${fila(null, y, `<b>Total ${y}</b>`, 'tot') + fila(null, y - 1, `<span class="sub">Total ${y - 1}</span>`, 'tot ant')}
    </tbody></table></div></div>`;
  return tabla + provs.map((p) => {
    const v = (yy, m) => (data || []).filter((r) => r.proveedor === p && r.mes === ym(yy, m)).reduce((s, r) => s + +r.importe, 0);
    const a = Array.from({ length: 12 }, (_, i) => v(y - 1, i + 1)); const b = Array.from({ length: 12 }, (_, i) => v(y, i + 1));
    const ult = b.reduce((u, x, i) => (x ? i + 1 : u), 0); const ytd = b.slice(0, ult).reduce((s, x) => s + x, 0); const pytd = a.slice(0, ult).reduce((s, x, i) => s + (p === 'loreal' && cobL && !cobL.has(i + 1) ? 0 : x), 0);
    const o = (obj || []).find((x) => x.proveedor === p); const mx = Math.max(1, ...a, ...b);
    return `<div class="card" data-sec="${p}"><h3>${esc(PROV[p])}</h3><p class="sub">${y} hasta ${ult ? MESES[ult - 1] : '—'}: <b>${eur(ytd)}</b> · mismo periodo ${y - 1}: ${eur(pytd)}${pytd ? ` (${ytd >= pytd ? '+' : ''}${pct(ytd / pytd - 1)})` : ''}${o ? ` · objetivo ${y}: ${eur(o.importe)} (${pct(ytd / o.importe)} cumplido)` : ''}</p>
      ${ytd > 0 && marcasDe(p).length ? `<p class="sub">Por marca en ${y}: ${marcasDe(p).map(([m, t]) => { const x = Array.from({ length: ult }, (_, i) => tot(p, y, i + 1, m)).reduce((s, z) => s + z, 0); return `${esc(t)} <b>${eur(x)}</b> (${pct(x / ytd)})`; }).join(' · ')}</p>` : ''}
      <div class="cp-chart">${a.map((x, i) => `<div title="${MESES[i]}: ${y - 1} ${eur(x)} · ${y} ${eur(b[i])}"><i class="a" style="height:${Math.round(100 * x / mx)}%"></i><i class="b" style="height:${Math.round(100 * b[i] / mx)}%"></i></div>`).join('')}</div>
      <div class="cp-ml">${MESES.map((m) => `<span>${m}</span>`).join('')}</div>
      <p class="sub" style="margin-top:6px"><span style="display:inline-block;width:10px;height:10px;background:#c9d3e6;border-radius:2px"></span> ${y - 1} &nbsp; <span style="display:inline-block;width:10px;height:10px;background:var(--accent,#2c5fd0);border-radius:2px"></span> ${y}</p></div>`;
  }).join('');
}
