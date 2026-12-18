/* Synqalia · Red · Compras y objetivos por proveedor
   Se cargan en el navegador los ficheros de cada proveedor y se guarda el importe por código y mes (compras_mes):
   - Central de compras: líneas de factura (CÓDIGO CLIENTE = tercero X3 pedido, FECHA FACTURA, IMPORTE NETO LINEA).
   - Wella: informe de BW («Total» o «Marca») con Ship-to Party y el mes en «Net Invoice Sales».
   - L'Oréal y GHD: cualquier Excel con columnas de código, mes (o fecha) e importe.
   Cada código se casa con su local por local_codigos. Objetivo anual por local y proveedor (compras_objetivos). */

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const eur = (n) => (n == null || n === '' ? '' : new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(+n));
const pct = (n) => (n == null || !isFinite(n) ? '' : Math.round(n * 100) + '%');
export const PROV = { central: 'Central de compras', loreal: "L'Oréal", wella: 'Wella', ghd: 'GHD' };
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

/* ---------- vista de la red ---------- */
export async function renderCompras(el, sid, ctx) {
  C = ctx || C; css();
  el.innerHTML = `<div class="page">${C.headHtml('Compras y objetivos', 'Cargando…')}</div>`;
  const F = (C.S.cpF ||= { anio: new Date().getFullYear(), prov: 'central', q: '', modelo: '' });
  const y = F.anio;
  let rows, objs, cargas;
  try {
    [rows, objs, cargas] = await Promise.all([
      todo(() => C.sb.from('compras_mes').select('local_id,proveedor,codigo,nombre,mes,importe').eq('company_id', EMPRESA()).eq('proveedor', F.prov).gte('mes', ym(y - 1, 1)).lte('mes', ym(y, 12)).order('id')),
      todo(() => C.sb.from('compras_objetivos').select('*').eq('company_id', EMPRESA()).eq('proveedor', F.prov).eq('anio', y)),
      C.sb.from('compras_cargas').select('*').eq('company_id', EMPRESA()).order('created_at', { ascending: false }).limit(20).then((r) => r.data || []),
    ]);
  } catch (e) { el.innerHTML = `<div class="page">${C.headHtml('Compras y objetivos', '')}<div class="card"><h3>No puedes ver las compras</h3><p class="sub">${esc(e.message || '')}</p></div></div>`; return; }
  const ultimo = rows.filter((r) => r.mes.startsWith(String(y))).reduce((m, r) => (r.mes > m ? r.mes : m), ym(y, 1));
  const mUlt = +ultimo.slice(5, 7);
  const sal = new Map(); // local_id o código
  for (const r of rows) {
    const k = r.local_id ? 'L' + r.local_id : 'C' + r.codigo;
    const s = sal.get(k) || { k, local_id: r.local_id, codigo: r.codigo, nombre: r.nombre, ytd: 0, pytd: 0, anio_ant: 0, mes: 0 };
    const ry = +r.mes.slice(0, 4), rm = +r.mes.slice(5, 7);
    if (ry === y && rm <= mUlt) s.ytd += +r.importe;
    if (ry === y && rm === mUlt) s.mes += +r.importe;
    if (ry === y - 1 && rm <= mUlt) s.pytd += +r.importe;
    if (ry === y - 1) s.anio_ant += +r.importe;
    sal.set(k, s);
  }
  for (const o of objs) { const k = 'L' + o.local_id; if (!sal.has(k)) sal.set(k, { k, local_id: o.local_id, ytd: 0, pytd: 0, anio_ant: 0, mes: 0 }); sal.get(k).obj = +o.importe; }
  const L = new Map((C.S.salones || []).map((s) => [s.id, s]));
  const puedeObj = isAdmin();
  const draw = () => {
    const q = norm(F.q);
    const list = [...sal.values()].map((s) => ({ ...s, lo: L.get(s.local_id) })).filter((s) => (!F.modelo || (F.modelo === 'propio' ? s.lo?.propio : s.lo && !s.lo.propio)) && (F.modelo !== 'sinlocal' || !s.local_id)
      && (!q || norm([s.lo?.nombre, s.nombre, s.codigo, s.lo?.franquiciado].join(' ')).includes(q))).sort((a, z) => z.ytd - a.ytd);
    const T = (k) => list.reduce((t, s) => t + (s[k] || 0), 0);
    const ritmo = mUlt / 12;
    el.innerHTML = `<div class="page">${C.headHtml('Compras y objetivos', `${PROV[F.prov]} · ${y} hasta ${MESES[mUlt - 1]} · ${list.length} salones`)}
      <div class="lc-bar">
        <div class="lc-chips">${Object.entries(PROV).map(([k, t]) => `<button data-prov="${k}" aria-pressed="${F.prov === k}">${t}</button>`).join('')}</div>
        <select class="input" id="cp-y" style="width:auto">${[y + 1, y, y - 1, y - 2].map((a) => `<option ${a === y ? 'selected' : ''}>${a}</option>`).join('')}</select>
        <div class="lc-chips">${[['', 'Todos'], ['propio', 'Propios'], ['franquicia', 'Franquicias'], ['sinlocal', 'Sin local']].map(([k, t]) => `<button data-mod="${k}" aria-pressed="${F.modelo === k}">${t}</button>`).join('')}</div>
        <input class="input" id="cp-q" placeholder="Buscar salón o código" value="${esc(F.q)}">
        ${isAdmin() ? `<button class="btn primary" id="cp-up">Cargar compras</button><input type="file" id="cp-file" accept=".xlsx,.xlsm,.xls,.csv" hidden>` : ''}
      </div>
      <div class="dd-kpis" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin-bottom:14px">
        ${[['Compras ' + y + ' (acumulado)', eur(T('ytd'))], ['Mismo periodo ' + (y - 1), eur(T('pytd'))], ['Variación', pct(T('pytd') ? T('ytd') / T('pytd') - 1 : null)], ['Objetivo ' + y, eur(T('obj'))], ['Cumplimiento', pct(T('obj') ? T('ytd') / T('obj') : null)]].map(([a, b]) => `<div class="card" style="padding:10px 12px"><span class="sub" style="font-size:12px">${a}</span><b style="font-size:18px;display:block">${b}</b></div>`).join('')}
      </div>
      <div class="lc-wrap"><table class="cp-t"><thead><tr><th class="l">Salón</th><th class="l">Modelo</th><th>${MESES[mUlt - 1]}-${String(y).slice(2)}</th><th>Acumulado ${y}</th><th>Mismo periodo ${y - 1}</th><th>Var.</th><th>Total ${y - 1}</th><th>Objetivo ${y}</th><th class="l">Cumplimiento (a ${MESES[mUlt - 1]})</th></tr></thead><tbody>
      ${list.map((s) => { const c = s.obj ? s.ytd / s.obj : null; const cls = c == null ? '' : c >= ritmo ? '' : c >= ritmo * 0.85 ? 'low' : 'bad';
        return `<tr ${s.local_id ? `data-l="${s.local_id}"` : ''}><td class="l">${esc(s.lo?.nombre || s.nombre || '')} <span class="lc-dni">${esc(s.lo?.dni || s.codigo || '')}</span>${s.local_id ? '' : ` <span class="lc-rev" title="Este código no está en ninguna ficha">sin local</span>${isAdmin() ? ` <button class="btn sm" data-asig="${esc(s.codigo)}">Asignar local</button>` : ''}`}</td><td class="l">${s.lo ? (s.lo.propio ? 'Propio' : 'Franquicia') : ''}</td><td>${eur(s.mes)}</td><td>${eur(s.ytd)}</td><td>${eur(s.pytd)}</td><td class="${s.pytd && s.ytd < s.pytd ? 'bad' : ''}">${pct(s.pytd ? s.ytd / s.pytd - 1 : null)}</td><td>${eur(s.anio_ant)}</td>
          <td>${puedeObj && s.local_id ? `<input class="input cp-obj" data-obj="${s.local_id}" inputmode="decimal" value="${s.obj ?? ''}" placeholder="${s.anio_ant ? Math.round(s.anio_ant) : ''}">` : eur(s.obj)}</td>
          <td class="l">${c == null ? '' : `${pct(c)}<span class="cp-bar ${cls}" title="Ritmo esperado a ${MESES[mUlt - 1]}: ${pct(ritmo)}"><i style="width:${Math.min(100, Math.round(c * 100))}%"></i></span>`}</td></tr>`; }).join('') || '<tr><td colspan="9" class="l"><div class="empty">Aún no hay compras cargadas de este proveedor.</div></td></tr>'}
      </tbody></table></div>
      ${cargas.length ? `<details class="card" style="margin-top:14px"><summary style="cursor:pointer;font-weight:700">Últimas cargas</summary><table class="cp-t" style="margin-top:8px"><tbody>${cargas.map((c) => `<tr><td class="l">${esc(PROV[c.proveedor])}</td><td class="l">${esc(c.archivo || '')}</td><td class="l">${C.fmtD(c.desde)} – ${C.fmtD(c.hasta)}</td><td>${c.filas} filas</td><td>${eur(c.importe)}</td><td>${c.sin_local ? c.sin_local + ' códigos sin local' : 'todo casado'}</td><td class="l">${C.fmtD(c.created_at)}</td></tr>`).join('')}</tbody></table></details>` : ''}
    </div>`;
    const S = (s) => el.querySelector(s);
    el.querySelectorAll('[data-prov]').forEach((b) => b.onclick = () => { F.prov = b.dataset.prov; renderCompras(el, sid, C); });
    el.querySelectorAll('[data-mod]').forEach((b) => b.onclick = () => { F.modelo = b.dataset.mod; draw(); });
    S('#cp-y').onchange = (e) => { F.anio = +e.target.value; renderCompras(el, sid, C); };
    S('#cp-q').oninput = (e) => { F.q = e.target.value; clearTimeout(F._t); F._t = setTimeout(() => { draw(); const i = el.querySelector('#cp-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
    el.querySelectorAll('tr[data-l]').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('input')) return; C.S.lcTab = 'compras'; location.hash = 'local-' + tr.dataset.l; });
    el.querySelectorAll('[data-asig]').forEach((b) => b.onclick = async () => {
      const q = await C.ask('Asignar local', `¿De qué local es el código ${b.dataset.asig}? Escribe su ID de salón (LC-00123) o parte del nombre:`, '');
      if (!q) return;
      const m = String(q).match(/LC-?0*(\d+)/i);
      let cand = m ? (C.S.salones || []).filter((s) => s.id === +m[1]) : (C.S.salones || []).filter((s) => norm(s.nombre).includes(norm(q)) && s.estado !== 'cerrado' && s.estado !== 'descartado');
      if (cand.length !== 1) return C.toast(cand.length ? `Hay ${cand.length} locales que encajan: escribe el ID de salón` : 'No encuentro ese local');
      if (!(await C.confirmBox('Asignar local', `El código ${b.dataset.asig} de ${PROV[F.prov]} pasa a ser de ${cand[0].nombre} (${cand[0].dni}).`))) return;
      const { error } = await C.sb.rpc('compras_asignar', { p_proveedor: F.prov, p_codigo: b.dataset.asig, p_local: cand[0].id });
      if (error) return C.err(error);
      renderCompras(el, sid, C);
    });
    el.querySelectorAll('[data-obj]').forEach((i) => i.onchange = async () => {
      const id = +i.dataset.obj; const v = i.value.trim();
      const r = v === '' ? await C.sb.from('compras_objetivos').delete().eq('company_id', EMPRESA()).eq('local_id', id).eq('proveedor', F.prov).eq('anio', y)
        : await C.sb.from('compras_objetivos').upsert({ company_id: EMPRESA(), local_id: id, proveedor: F.prov, anio: y, importe: num(v), updated_by: C.S.me.email, updated_at: new Date().toISOString() });
      if (r.error) return C.err(r.error);
      const s = sal.get('L' + id); if (s) s.obj = v === '' ? undefined : num(v); C.toast('Objetivo guardado'); draw();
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
/* Central de compras: hoja con CÓDIGO CLIENTE + FECHA FACTURA + IMPORTE NETO LINEA (formato X3). */
export function leerCentral(XLSX, wb) {
  for (const n of wb.SheetNames) {
    const A = filasDe(XLSX, wb.Sheets[n]); const hi = A.slice(0, 15).findIndex((r) => (r || []).some((c) => norm(c) === 'codigo cliente') && (r || []).some((c) => norm(c) === 'fecha factura'));
    if (hi < 0) continue;
    const H = A[hi].map(norm); const i = (t) => H.indexOf(t);
    const K = { cod: i('codigo cliente'), nom: i('descripcion cliente'), f: i('fecha factura'), neto: i('importe neto linea'), bruto: i('importe bruto linea'), u: i('unidades'), cco: i('cco') };
    if (K.neto < 0) continue;
    return agrega(A.slice(hi + 1).filter((r) => r && (r[K.cod] || r[K.cco])).map((r) => ({ codigo: pad7(String(r[K.cod] ?? r[K.cco]).trim()), nombre: r[K.nom], mes: mesDe(r[K.f]), importe: num(r[K.neto]), bruto: num(r[K.bruto]), unidades: num(r[K.u]) })));
  }
  throw new Error('No encuentro una hoja con «CÓDIGO CLIENTE», «FECHA FACTURA» e «IMPORTE NETO LINEA».');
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
    C.toast(`Compras cargadas${sin ? ` · ${sin} códigos sin local (filtro «Sin local»)` : ''}`);
    C.S.cpF = { ...(C.S.cpF || {}), prov, anio: +meses.at(-1).slice(0, 4) };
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
  if (!provs.length) return `<div class="card"><h3>Compras</h3><p class="sub">No hay compras cargadas para este local. Revisa en Códigos que tenga su código de cada proveedor (central: tercero X3 pedido; Wella: ship-to; L'Oréal: SoldTo).</p></div>`;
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
