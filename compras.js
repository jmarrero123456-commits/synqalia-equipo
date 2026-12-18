/* Synqalia · Red · Compras y objetivos por proveedor
   Se cargan en el navegador los ficheros de cada proveedor y se guarda el importe por código y mes (compras_mes):
   - Central de compras: líneas de factura casadas por el CCO del salón (el CÓDIGO CLIENTE es del franquiciado).
   - Wella: informe de BW («Total» o «Marca») con Ship-to Party y el mes en «Net Invoice Sales».
   - L'Oréal y GHD: cualquier Excel con columnas de código, mes (o fecha) e importe.
   Cada código se casa con su local por local_codigos. Objetivo anual por local y proveedor (compras_objetivos). */

import * as RL from './red-lista.js?v=1';

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const eur = (n) => (n == null || n === '' ? '' : new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(+n));
const pct = (n) => (n == null || !isFinite(n) ? '' : Math.round(n * 100) + '%');
export const PROV = { central: 'Central de compras', loreal: "L'Oréal", wella: 'Wella', ghd: 'GHD' };
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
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
export async function renderCompras(el, sid, ctx) {
  C = ctx || C; css(); RL.css();
  el.innerHTML = `<div class="page">${C.headHtml('Compras y objetivos', 'Cargando…')}</div>`;
  const fijo = sid === 'propios' ? 'propio' : sid === 'franquicias' ? 'franquicia' : null;
  const F = RL.filtros(C, 'cpF2', fijo);
  F.prov ||= 'todos'; F.anio ||= new Date().getFullYear();
  const y = F.anio;
  let all, rows, objs, cargas;
  try {
    [all, rows, objs, cargas] = await Promise.all([
      RL.locales(C, EMPRESA()),
      todo(() => C.sb.from('compras_mes').select('local_id,proveedor,codigo,nombre,mes,importe').eq('company_id', EMPRESA()).gte('mes', ym(y - 1, 1)).lte('mes', ym(y, 12)).order('id')),
      todo(() => C.sb.from('compras_objetivos').select('local_id,proveedor,importe').eq('company_id', EMPRESA()).eq('anio', y)),
      isAdmin() ? C.sb.from('compras_cargas').select('*').eq('company_id', EMPRESA()).order('created_at', { ascending: false }).limit(30).then((r) => r.data || []) : [],
    ]);
  } catch (e) { el.innerHTML = `<div class="page">${C.headHtml('Compras y objetivos', '')}<div class="card"><h3>No puedes ver las compras</h3><p class="sub">${esc(e.message || '')}</p></div></div>`; return; }
  const L = new Map(all.map((l) => [l.id, l]));
  const ctxL = RL.contexto(C, all, fijo);
  const provs = Object.keys(PROV);
  // último mes con datos del año (por proveedor y en conjunto)
  const ult = {}; for (const r of rows) if (r.mes.startsWith(String(y))) { const m = +r.mes.slice(5, 7); ult[r.proveedor] = Math.max(ult[r.proveedor] || 0, m); ult.todos = Math.max(ult.todos || 0, m); }
  const draw = () => {
    const P = F.prov; const mU = ult[P] || 0;
    // acumular por local (o por código si no casa)
    const acc = new Map();
    const fila = (k, base) => { if (!acc.has(k)) acc.set(k, { ...base, m: Array(13).fill(0), ytd: 0, pytd: 0, prev: 0, prov: {}, obj: 0 }); return acc.get(k); };
    for (const r of rows) {
      if (P !== 'todos' && r.proveedor !== P) continue;
      const k = r.local_id ? 'L' + r.local_id : 'C' + r.proveedor + r.codigo;
      const s = fila(k, { local_id: r.local_id, codigo: r.codigo, nombre: r.nombre, proveedor: r.proveedor });
      const ry = +r.mes.slice(0, 4), rm = +r.mes.slice(5, 7), v = +r.importe || 0;
      const corte = P === 'todos' ? (ult[r.proveedor] || 0) : mU;
      if (ry === y) { s.m[rm] += v; if (rm <= corte) { s.ytd += v; s.prov[r.proveedor] = (s.prov[r.proveedor] || 0) + v; } }
      if (ry === y - 1) { s.prev += v; if (rm <= corte) s.pytd += v; }
    }
    for (const o of objs) if (P === 'todos' || o.proveedor === P) fila('L' + o.local_id, { local_id: o.local_id }).obj += +o.importe || 0;
    // todos los locales visibles salen en la lista, compren o no
    for (const l of all) fila('L' + l.id, { local_id: l.id });
    const sinLocal = [...acc.values()].filter((s) => !s.local_id && (s.ytd || s.prev));
    let list = [...acc.values()].filter((s) => s.local_id && RL.pasa(L.get(s.local_id), F));
    list = RL.ordenar(list, F, (s, k) => (k === 'dni' ? L.get(s.local_id)?.dni : k === 'local' ? L.get(s.local_id)?.nombre : k === 'am' ? L.get(s.local_id)?.responsable : k === 'var' ? (s.pytd ? s.ytd / s.pytd - 1 : -9) : k === 'cump' ? (s.obj ? s.ytd / s.obj : -1) : k.startsWith('p:') ? s.prov[k.slice(2)] || 0 : k.startsWith('m:') ? s.m[+k.slice(2)] : s[k]));
    if (!F.sort) list.sort((a, z) => z.ytd - a.ytd || String(L.get(a.local_id)?.nombre).localeCompare(String(L.get(z.local_id)?.nombre)));
    const T = (f) => list.reduce((t, s) => t + (f(s) || 0), 0);
    const tY = T((s) => s.ytd), tP = T((s) => s.pytd), tO = T((s) => s.obj);
    const ritmo = mU / 12;
    const hasta = mU ? `enero–${MESES_L[mU - 1]}` : '';
    const th = (k, t, cls = 'n') => `<th class="${cls}" data-sort="${k}">${t}${RL.flecha(F, k)}</th>`;
    const varC = (a, b) => (b ? `<td class="n ${a < b ? 'bad' : 'ok'}">${a >= b ? '+' : ''}${pct(a / b - 1)}</td>` : '<td class="n muted">—</td>');
    const cumpC = (s) => { if (!s.obj) return '<td class="n muted">—</td>'; const c = s.ytd / s.obj; const cls = c >= ritmo ? '' : c >= ritmo * 0.85 ? 'low' : 'bad'; return `<td class="n">${pct(c)}<span class="cp-bar ${cls}" title="Ritmo esperado a ${MESES[mU - 1] || ''}: ${pct(ritmo)}"><i style="width:${Math.min(100, Math.round(c * 100))}%"></i></span></td>`; };
    const nI = RL.nColsIzq(ctxL);
    let head, body, foot;
    if (P === 'todos') {
      head = `${provs.map((p) => th('p:' + p, PROV[p])).join('')}${th('ytd', 'Total ' + y, 'n sep')}${th('pytd', 'Mismo periodo ' + (y - 1))}${th('var', 'Var.')}`;
      body = (s) => `${provs.map((p) => `<td class="n ${s.prov[p] ? '' : 'muted'}">${s.prov[p] ? eur(s.prov[p]) : '—'}</td>`).join('')}<td class="n sep"><b>${eur(s.ytd)}</b></td><td class="n">${eur(s.pytd)}</td>${varC(s.ytd, s.pytd)}`;
      foot = `${provs.map((p) => `<td class="n">${eur(T((s) => s.prov[p]))}</td>`).join('')}<td class="n sep">${eur(tY)}</td><td class="n">${eur(tP)}</td>${varC(tY, tP)}`;
    } else {
      const ms = Array.from({ length: mU }, (_, i) => i + 1);
      head = `${ms.map((m) => th('m:' + m, MESES[m - 1])).join('')}${th('ytd', 'Acumulado ' + y, 'n sep')}${th('pytd', 'Mismo periodo ' + (y - 1))}${th('var', 'Var.')}${th('obj', 'Objetivo ' + y)}${th('cump', 'Cumplimiento')}`;
      body = (s) => `${ms.map((m) => `<td class="n ${s.m[m] ? '' : 'muted'}">${s.m[m] ? eur(s.m[m]) : '—'}</td>`).join('')}<td class="n sep"><b>${eur(s.ytd)}</b></td><td class="n">${eur(s.pytd)}</td>${varC(s.ytd, s.pytd)}<td class="n">${isAdmin() ? `<input class="input cp-obj" data-obj="${s.local_id}" inputmode="decimal" value="${s.obj || ''}" placeholder="${s.prev ? Math.round(s.prev) : ''}">` : s.obj ? eur(s.obj) : '—'}</td>${cumpC(s)}`;
      foot = `${ms.map((m) => { const v = T((s) => s.m[m]); return `<td class="n ${v ? '' : 'muted'}">${v ? eur(v) : '—'}</td>`; }).join('')}<td class="n sep">${eur(tY)}</td><td class="n">${eur(tP)}</td>${varC(tY, tP)}<td class="n">${tO ? eur(tO) : ''}</td>${cumpC({ ytd: tY, obj: tO })}`;
    }
    const nCols = nI + (P === 'todos' ? provs.length + 3 : mU + 5);
    el.innerHTML = `<div class="page">${C.headHtml('Compras y objetivos', `${list.length} locales · ${y}${hasta ? ' · ' + hasta : ''}`, isAdmin() ? '<button class="btn primary" id="cp-up">Cargar compras</button><input type="file" id="cp-file" accept=".xlsx,.xlsm,.xls,.csv" hidden>' : '')}
      <div class="rl-tabs" role="tablist">${Object.entries(TABS).map(([k, t]) => `<button role="tab" data-prov="${k}" aria-selected="${P === k}">${t}</button>`).join('')}</div>
      ${RL.barra(C, F, ctxL, all, { extra: `<select class="input" id="cp-y" style="width:auto" title="Año">${[y + 1, y, y - 1, y - 2].map((a) => `<option ${a === y ? 'selected' : ''}>${a}</option>`).join('')}</select>` })}
      <div class="rl-kpis">
        <div><span>Compras ${y}${hasta ? ' (' + hasta + ')' : ''}</span><b>${eur(tY)}</b></div>
        <div><span>Mismo periodo ${y - 1}</span><b>${eur(tP)}</b>${tP ? `<small class="${tY < tP ? 'bad' : 'ok'}">${tY >= tP ? '+' : ''}${pct(tY / tP - 1)}</small>` : ''}</div>
        <div><span>Objetivo ${y}</span><b>${tO ? eur(tO) : '—'}</b>${P === 'todos' ? '<small>suma de los proveedores</small>' : ''}</div>
        <div><span>Cumplimiento</span><b>${tO ? pct(tY / tO) : '—'}</b>${tO && mU ? `<small>al ritmo tocaría ${pct(ritmo)}</small>` : ''}</div>
      </div>
      ${mU ? '' : `<div class="card" style="margin-bottom:12px"><p class="sub" style="margin:0">Aún no hay compras de ${esc(TABS[P])} cargadas en ${y}.</p></div>`}
      <div class="lc-wrap"><table class="lc-t"><thead><tr>${RL.colsHead(ctxL).replace('<th>ID de salón</th>', `<th data-sort="dni">ID de salón${RL.flecha(F, 'dni')}</th>`).replace('<th>Local</th>', `<th data-sort="local">Local${RL.flecha(F, 'local')}</th>`)}${head}</tr></thead>
      <tbody>${list.map((s) => `<tr data-l="${s.local_id}">${RL.colsRow(C, L.get(s.local_id), ctxL)}${body(s)}</tr>`).join('') || `<tr><td colspan="${nCols}"><div class="empty">No hay locales con estos filtros.</div></td></tr>`}</tbody>
      ${list.length ? `<tfoot><tr><td colspan="${nI}">Total (${list.length} locales)</td>${foot}</tr></tfoot>` : ''}</table></div>
      ${isAdmin() && sinLocal.length ? `<details class="card" style="margin-top:14px"><summary style="cursor:pointer;font-weight:700">Códigos sin local (${sinLocal.length}) · ${eur(sinLocal.reduce((t, s) => t + s.ytd, 0))} en ${y}</summary>
        <p class="sub">Compras cuyo código no está en ninguna ficha. Al asignarlo, el código se guarda en Códigos del local y las compras pasan a la lista.</p>
        <table class="lc-t"><thead><tr><th>Proveedor</th><th>Código</th><th>Nombre en el fichero</th><th class="n">${y}</th><th class="n">${y - 1}</th><th></th></tr></thead><tbody>
        ${sinLocal.sort((a, z) => z.ytd - a.ytd).map((s) => `<tr><td>${esc(PROV[s.proveedor])}</td><td class="lc-dni">${esc(s.codigo)}</td><td>${esc(s.nombre || '')}</td><td class="n">${eur(s.ytd)}</td><td class="n">${eur(s.prev)}</td><td><button class="btn sm" data-asig="${esc(s.codigo)}" data-p="${s.proveedor}">Asignar local</button></td></tr>`).join('')}
        </tbody></table></details>` : ''}
      ${cargas.length ? `<details class="card" style="margin-top:14px"><summary style="cursor:pointer;font-weight:700">Cargas de compras</summary><table class="lc-t" style="margin-top:8px"><thead><tr><th>Proveedor</th><th>Fichero</th><th>Meses</th><th class="n">Filas</th><th class="n">Importe</th><th>Casado</th><th>Cargado</th><th></th></tr></thead><tbody>${cargas.map((c) => `<tr><td>${esc(PROV[c.proveedor])}</td><td>${esc(c.archivo || '')}</td><td>${C.fmtD(c.desde)} – ${C.fmtD(c.hasta)}</td><td class="n">${c.filas}</td><td class="n">${eur(c.importe)}</td><td>${c.sin_local ? c.sin_local + ' códigos sin local' : 'todo casado'}</td><td>${C.fmtD(c.created_at)}</td><td><button class="btn sm ghost" data-borrar="${c.id}">Borrar</button></td></tr>`).join('')}</tbody></table></details>` : ''}
    </div>`;
    const S = (s) => el.querySelector(s);
    RL.bindBarra(el, F, draw); RL.bindOrden(el, F, draw);
    el.querySelectorAll('[data-prov]').forEach((b) => b.onclick = () => { F.prov = b.dataset.prov; F.sort = null; draw(); });
    S('#cp-y').onchange = (e) => { F.anio = +e.target.value; renderCompras(el, sid, C); };
    el.querySelectorAll('tr[data-l]').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('input,button')) return; C.S.lcTab = 'compras'; location.hash = 'local-' + tr.dataset.l; });
    el.querySelectorAll('[data-asig]').forEach((b) => b.onclick = async () => {
      const q = await C.ask('Asignar local', `¿De qué local es el código ${b.dataset.asig} de ${PROV[b.dataset.p]}? Escribe su ID de salón (LC-00123) o parte del nombre:`, '');
      if (!q) return;
      const m = String(q).match(/LC-?0*(\d+)/i);
      const cand = m ? all.filter((s) => s.id === +m[1]) : all.filter((s) => norm(s.nombre).includes(norm(q)) && s.estado !== 'cerrado' && s.estado !== 'descartado');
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
      const r = v === '' ? await C.sb.from('compras_objetivos').delete().eq('company_id', EMPRESA()).eq('local_id', id).eq('proveedor', F.prov).eq('anio', y)
        : await C.sb.from('compras_objetivos').upsert({ company_id: EMPRESA(), local_id: id, proveedor: F.prov, anio: y, importe: num(v), updated_by: C.S.me.email, updated_at: new Date().toISOString() });
      if (r.error) return C.err(r.error);
      const k = objs.findIndex((o) => o.local_id === id && o.proveedor === F.prov);
      if (k >= 0) objs.splice(k, 1); if (v !== '') objs.push({ local_id: id, proveedor: F.prov, importe: num(v) });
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
    const filas = prov === 'central' ? leerCentral(XLSX, wb) : prov === 'wella' ? leerWella(XLSX, wb) : leerGenerico(XLSX, wb);
    if (!filas.length) throw new Error('El fichero no tiene filas con importe.');
    const meses = [...new Set(filas.map((f) => f.mes))].sort();
    const total = filas.reduce((s, f) => s + f.importe, 0);
    if (!(await C.confirmBox('Cargar compras de ' + PROV[prov], `${filas.length} filas · ${[...new Set(filas.map((f) => f.codigo))].length} códigos · ${meses.length === 1 ? MESES[+meses[0].slice(5, 7) - 1] + ' ' + meses[0].slice(0, 4) : 'de ' + meses[0].slice(0, 7) + ' a ' + meses.at(-1).slice(0, 7)} · ${eur(total)}. Los meses que ya estuvieran cargados de este proveedor se sustituyen.`))) return;
    const { data: c, error: e1 } = await C.sb.from('compras_cargas').insert({ company_id: EMPRESA(), proveedor: prov, archivo: file.name, desde: meses[0], hasta: meses.at(-1), filas: filas.length, importe: r2(total) }).select('id').single();
    if (e1) throw e1;
    // sustituir los meses del fichero: borrar lo anterior de esos meses y proveedor
    const { error: e0 } = await C.sb.from('compras_mes').delete().eq('company_id', EMPRESA()).eq('proveedor', prov).in('mes', meses); if (e0) throw e0;
    for (let i = 0; i < filas.length; i += 500) {
      const { error } = await C.sb.from('compras_mes').insert(filas.slice(i, i + 500).map((f) => ({ ...f, company_id: EMPRESA(), carga_id: c.id, proveedor: prov, nombre: f.nombre == null ? null : String(f.nombre) })));
      if (error) throw error;
    }
    const { data: sin, error: e2 } = await C.sb.rpc('compras_casar', { p_carga: c.id }); if (e2) throw e2;
    // las cargas anteriores que se han quedado sin filas desaparecen de la lista de cargas
    const { data: viejas } = await C.sb.from('compras_cargas').select('id').eq('company_id', EMPRESA()).eq('proveedor', prov).neq('id', c.id);
    for (const v of viejas || []) { const { count } = await C.sb.from('compras_mes').select('id', { count: 'exact', head: true }).eq('carga_id', v.id); if (count === 0) await C.sb.rpc('compras_borrar_carga', { p_carga: v.id }); }
    C.toast(`Compras cargadas${sin ? ` · ${sin} códigos sin local (filtro «Sin local»)` : ''}`);
    C.S.cpF2 = { ...(C.S.cpF2 || {}), prov, anio: +meses.at(-1).slice(0, 4), sort: null };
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
export async function fichaCompras(localId, ctx) {
  C = ctx || C; css();
  const y = new Date().getFullYear();
  const [{ data, error }, { data: obj }] = await Promise.all([
    C.sb.from('compras_mes').select('proveedor,mes,importe').eq('company_id', EMPRESA()).eq('local_id', localId).gte('mes', ym(y - 1, 1)).order('mes'),
    C.sb.from('compras_objetivos').select('proveedor,importe,anio').eq('company_id', EMPRESA()).eq('local_id', localId).eq('anio', y),
  ]);
  if (error) return `<div class="card"><h3>Compras</h3><p class="sub">${esc(error.message)}</p></div>`;
  const provs = Object.keys(PROV).filter((p) => (data || []).some((r) => r.proveedor === p) || (obj || []).some((o) => o.proveedor === p));
  if (!provs.length) return `<div class="card"><h3>Compras</h3><p class="sub">No hay compras cargadas para este local. Revisa en Códigos que tenga su código de cada proveedor (central: CCO X3 del salón; Wella: ship-to; L'Oréal: SoldTo).</p></div>`;
  return provs.map((p) => {
    const v = (yy, m) => (data || []).filter((r) => r.proveedor === p && r.mes === ym(yy, m)).reduce((s, r) => s + +r.importe, 0);
    const a = Array.from({ length: 12 }, (_, i) => v(y - 1, i + 1)); const b = Array.from({ length: 12 }, (_, i) => v(y, i + 1));
    const ult = b.reduce((u, x, i) => (x ? i + 1 : u), 0); const ytd = b.slice(0, ult).reduce((s, x) => s + x, 0); const pytd = a.slice(0, ult).reduce((s, x) => s + x, 0);
    const o = (obj || []).find((x) => x.proveedor === p); const mx = Math.max(1, ...a, ...b);
    return `<div class="card"><h3>${esc(PROV[p])}</h3><p class="sub">${y} hasta ${ult ? MESES[ult - 1] : '—'}: <b>${eur(ytd)}</b> · mismo periodo ${y - 1}: ${eur(pytd)}${pytd ? ` (${ytd >= pytd ? '+' : ''}${pct(ytd / pytd - 1)})` : ''}${o ? ` · objetivo ${y}: ${eur(o.importe)} (${pct(ytd / o.importe)} cumplido)` : ''}</p>
      <div class="cp-chart">${a.map((x, i) => `<div title="${MESES[i]}: ${y - 1} ${eur(x)} · ${y} ${eur(b[i])}"><i class="a" style="height:${Math.round(100 * x / mx)}%"></i><i class="b" style="height:${Math.round(100 * b[i] / mx)}%"></i></div>`).join('')}</div>
      <div class="cp-ml">${MESES.map((m) => `<span>${m}</span>`).join('')}</div>
      <p class="sub" style="margin-top:6px"><span style="display:inline-block;width:10px;height:10px;background:#c9d3e6;border-radius:2px"></span> ${y - 1} &nbsp; <span style="display:inline-block;width:10px;height:10px;background:var(--accent,#2c5fd0);border-radius:2px"></span> ${y}</p></div>`;
  }).join('');
}
