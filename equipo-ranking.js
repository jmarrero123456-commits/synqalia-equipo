/* Synqalia · Dashboard de salones › pestañas Productos y Servicios (19/12/2026, pedido por Jaime).
   - Productos: marcas › productos de la marca › dónde se vende (salones y estilistas), mes a mes.
   - Servicios: familias › servicios de la familia › salones y estilistas, con precio medio y % de tickets.
   - Periodo con atajos (último mes, mes anterior, 3 meses, año o meses a elegir) y comparación con el año anterior o el periodo anterior.
   - Los datos los suma el servidor con equipo_ranking() (RLS: admin todo, cada área manager solo sus locales).
     Hasta noviembre de 2026 hay meses enteros (Maxneo › Productos/Servicios › Ranking por salón y mes); el detalle
     por estilista es su top 20 de productos y top 25 de servicios de cada mes. */

const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const cache = new Map();

function css() {
  if (document.getElementById('rk-css')) return;
  const s = document.createElement('style'); s.id = 'rk-css';
  s.textContent = `
  .rk-chips { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px; }
  .rk-chips button { border:1px solid var(--line); background:var(--panel); color:inherit; border-radius:999px; padding:7px 13px; font:inherit; font-size:13px; font-weight:600; cursor:pointer; min-height:36px; }
  .rk-chips button[aria-pressed=true] { background:#0f766e; border-color:#0f766e; color:#fff; }
  .rk-grid { display:grid; grid-template-columns:minmax(0,1.5fr) minmax(0,1fr); gap:12px 16px; align-items:start; margin-bottom:6px; } @media (max-width:900px) { .rk-grid { grid-template-columns:minmax(0,1fr); } }
  table.rk-t td { padding:4px 8px; } table.rk-t td .c { display:inline; margin-left:6px; } table.rk-t td .bar { height:5px; background:var(--soft); border-radius:999px; margin-top:3px; min-width:120px; overflow:hidden; } table.rk-t td .bar i { display:block; height:5px; border-radius:999px; background:#2563eb; }
  .rk-srv table.rk-t td .bar i { background:#0f766e; }
  table.rk-t td.n { color:var(--muted); font-size:12px; width:2em; }
  .rk-q { min-width:220px; flex:1; }
  .rk-puente { display:flex; align-items:stretch; gap:4px; height:210px; margin:22px 0 62px; border-bottom:1px solid var(--line); }
  .rk-tw { width:fit-content; max-width:100%; } .rk-tw table.rk-t { width:auto; } table.rk-t td.l { min-width:200px; max-width:340px; }
  .rk-lst { max-width:520px; font-size:13px; } .rk-lst summary { cursor:pointer; color:var(--muted); font-size:12px; margin:2px 0 6px; }
  .rk-pv > div > p.sub, .rk-pv p.sub { font-size:12.5px; margin:4px 0; } #rk-body .card { margin-bottom:12px; } #rk-body h3 { margin:6px 0 8px; } #rk-body .eq-k { margin-bottom:12px; } .rk-lst .eq-row { grid-template-columns:minmax(0,1fr) auto; }
  .rk-pb span em.pc { display:block; font-style:normal; font-weight:700; font-size:10.5px; }
  .rk-pvsel { float:right; font:inherit; font-size:14px; display:inline-flex; align-items:baseline; gap:2px; } .rk-pvsel i { color:var(--line); font-style:normal; padding:0 4px; }
  .rk-pvsel button { font:inherit; background:none; border:0; padding:2px 2px; color:var(--muted); cursor:pointer; border-bottom:2px solid transparent; } .rk-pvsel button:hover { color:inherit; } .rk-pvsel button.on { color:inherit; font-weight:700; border-bottom-color:currentColor; }
  .rk-frase { font-size:14px; line-height:1.45; margin:4px 0 12px; }
  .rk-pb { flex:1; position:relative; min-width:0; } .rk-pb i { position:absolute; left:6%; right:6%; border-radius:3px; }
  .rk-pb b.val { position:absolute; left:-6px; right:-6px; text-align:center; font-size:11px; font-weight:700; white-space:nowrap; transform:translateY(-3px); }
  .rk-pb span { position:absolute; top:100%; left:-2px; right:-2px; font-size:10.5px; line-height:1.15; color:var(--muted); text-align:center; padding-top:4px; overflow:hidden; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; word-break:break-word; }
  .rk-pb.tot span { font-weight:700; color:inherit; }
  .rk-pb .corte { position:absolute; left:0; right:0; bottom:10%; height:7px; background:repeating-linear-gradient(135deg, var(--panel, #fff) 0 3px, transparent 3px 6px); }
  `;
  document.head.appendChild(s);
}

async function rpc(C, p) {
  const key = JSON.stringify(p); if (cache.has(key)) return cache.get(key);
  const pr = C.sb.rpc('equipo_ranking', { p }).then(({ data, error }) => { if (error) { cache.delete(key); throw error; } return data; });
  cache.set(key, pr); return pr;
}
export function limpiarCache() { cache.clear(); }
// Volver atrás: botón «‹ Volver» y también el botón atrás del navegador o del móvil.
// Cada paso guarda dónde estabas (camino, búsqueda, salón, agrupación) y «Volver» lo recupera.
let atras = null, apilados = 0, pila = [], foto = null;
// Cada entrada del historial lleva su nivel aquí (rk) y en el árbol de Equipo (eq, equipo.js): al volver se deshace
// solo lo que corresponde a la entrada que se deja, aunque se hayan mezclado pasos de las dos vistas.
window.addEventListener('popstate', (e) => { const n = e.state?.rk ?? 0; while (apilados > n && atras) { apilados -= 1; atras(); } window.__rkNivel = apilados; });
const apilar = () => { if (foto) pila.push(foto()); apilados += 1; window.__rkNivel = apilados; history.pushState({ rk: apilados, eq: window.__eqNivel || 0 }, ''); };

const ultimoDia = (mk) => { const [y, m] = mk.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const mkAdd = (mk, n) => { const [y, m] = mk.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const mkHoy = new Date().toLocaleDateString('sv-SE').slice(0, 7);
const mkTxt = (mk) => `${MES[+mk.slice(5, 7) - 1]} ${mk.slice(0, 4)}${mk === mkHoy ? ' (en curso)' : ''}`;

// el: contenedor; x: { C, D, F, S (salones a la vista), tipo: 'producto'|'servicio', redraw, nf, eur, vs, cls, esc }
export async function render(el, x) {
  css();
  const { C, D, F, tipo, nf, eur, vs, cls, esc } = x;
  const R = (F.rk ||= { per: 'ult', cmp: 'py', marca: '', salon: '', producto: { path: [], q: '' }, servicio: { path: [], q: '' } });
  x.ponTag?.(R.salon);
  const T = R[tipo]; const esP = tipo === 'producto';
  const meses = D.meses; const ult = meses[meses.length - 1];
  // Periodo
  let a0, a1;
  if (R.per === 'ant') { a0 = a1 = mkAdd(ult, -1); }
  else if (R.per === '3m') { a0 = mkAdd(ult, -2); a1 = ult; }
  else if (R.per === 'ytd') { a0 = ult.slice(0, 4) + '-01'; a1 = ult; }
  else if (R.per === 'otro') { a0 = R.desde || ult; a1 = R.hasta || ult; if (a0 > a1) [a0, a1] = [a1, a0]; }
  else { a0 = a1 = ult; }
  const nMes = (+a1.slice(0, 4) - +a0.slice(0, 4)) * 12 + (+a1.slice(5, 7) - +a0.slice(5, 7)) + 1;
  let cmp = R.cmp, c0 = '', c1 = '';
  if (cmp === 'ant') { c1 = mkAdd(a0, -1); c0 = mkAdd(a0, -nMes); if (c0 < meses[0]) cmp = 'py'; }
  const perTxt = a0 === a1 ? mkTxt(a0) : `${mkTxt(a0)} – ${mkTxt(a1)}`;
  const cmpTxt = cmp === 'py' ? (a0 === a1 ? mkTxt(mkAdd(a0, -12)) : `${mkTxt(mkAdd(a0, -12))} – ${mkTxt(mkAdd(a1, -12))}`) : cmp === 'ant' ? (c0 === c1 ? mkTxt(c0) : `${mkTxt(c0)} – ${mkTxt(c1)}`) : '';
  // Salones a la vista (área manager de la pestaña Equipo + marca + salón)
  let S = x.S; if (R.marca) S = S.filter((s) => s.marca === R.marca); if (R.salon) S = S.filter((s) => s.id === R.salon);
  const todos = S.length === D.shops.length;
  const agrF = esP && T.agr === 'familia';
  const base = { tipo, agr: agrF ? 'familia' : 'marca', d0: a0 + '-01', d1: a1 + '-01', cmp: cmp === 'ant' ? 'rango' : cmp, c0: c0 ? c0 + '-01' : '', c1: c1 ? c1 + '-01' : '', shops: todos ? null : S.map((s) => s.id) };
  const P = (T.path || []).filter((n) => n && typeof n === 'object');
  const marcasSal = [...new Set(x.S.map((s) => s.marca))].sort();
  const salonesSel = x.S.filter((s) => !R.marca || s.marca === R.marca).sort((p, q) => p.n.localeCompare(q.n));
  const gTxt = esP ? (agrF ? 'familia' : 'marca') : 'familia', iTxt = esP ? 'producto' : 'servicio', uTxt = esP ? 'uds' : 'servicios';
  const gPl = esP ? (agrF ? 'familias' : 'marcas') : 'familias', g2Pl = esP ? (agrF ? 'marcas' : 'familias') : 'ejes';
  const G = gTxt[0].toUpperCase() + gTxt.slice(1);
  const raiz = esP ? 'Todos los productos' : 'Todos los servicios';

  el.innerHTML = `<div class="${esP ? '' : 'rk-srv'}">
    <div class="rk-chips" role="group" aria-label="Periodo">${[['ult', 'Último mes (' + mkTxt(ult) + ')'], ['ant', 'Mes anterior'], ['3m', 'Últimos 3 meses'], ['ytd', 'Año en curso'], ['otro', 'Elegir meses']].map(([k, l]) => `<button data-per="${k}" aria-pressed="${R.per === k}">${l}</button>`).join('')}</div>
    <div class="eq-bar">
      ${R.per === 'otro' ? `<label>Desde<select class="input" id="rk-d0">${meses.map((m) => `<option value="${m}" ${m === a0 ? 'selected' : ''}>${mkTxt(m)}</option>`).join('')}</select></label><label>Hasta<select class="input" id="rk-d1">${meses.map((m) => `<option value="${m}" ${m === a1 ? 'selected' : ''}>${mkTxt(m)}</option>`).join('')}</select></label>` : ''}
      ${esP ? `<label>Agrupar por<select class="input" id="rk-agr"><option value="marca" ${!agrF ? 'selected' : ''}>Marca</option><option value="familia" ${agrF ? 'selected' : ''}>Familia</option></select></label>` : ''}
      <label>Comparar con<select class="input" id="rk-cmp"><option value="py" ${R.cmp === 'py' ? 'selected' : ''}>Mismo periodo del año anterior</option><option value="ant" ${R.cmp === 'ant' ? 'selected' : ''}>Periodo anterior</option><option value="" ${!R.cmp ? 'selected' : ''}>Sin comparar</option></select></label>
      <label>Marca de salón<select class="input" id="rk-marca"><option value="">Todas</option>${marcasSal.map((m) => `<option ${m === R.marca ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
      <label>Salón<select class="input" id="rk-salon"><option value="">Todos</option>${salonesSel.map((s) => `<option value="${esc(s.id)}" ${s.id === R.salon ? 'selected' : ''}>${esc(s.n)}</option>`).join('')}</select></label>
      <label class="rk-q">Buscar<input class="input" id="rk-q" type="search" placeholder="${esP ? 'Producto o marca' : 'Servicio o familia'}" value="${esc(T.q)}"></label>
    </div>
    <div class="eq-bar" style="align-items:center">${P.length || T.q || R.salon ? '<button class="btn" id="rk-back">‹ Volver</button>' : ''}<nav class="eq-crumbs" id="rk-crumbs" style="margin:0"></nav>${R.salon ? `<span class="sub">Solo en <b>${esc((D.shops.find((z) => z.id === R.salon) || {}).n || R.salon)}</b> <button class="btn" id="rk-nosalon">Quitar ✕</button></span>` : ''}</div>
    <p class="sub">${perTxt}${cmpTxt ? ` comparado con ${cmpTxt}` : ''} · importes con IVA${agrF && cmp === 'py' ? ' · por familia, el año anterior solo cuenta los productos que también se han vendido este año' : ''}${cmp !== R.cmp && R.cmp === 'ant' ? ' · no hay datos antes de ' + mkTxt(meses[0]) + ': se compara con el año anterior' : ''}</p>
    <div id="rk-body"><div class="card"><p class="sub">Cargando…</p></div></div></div>`;

  if (P.some((n) => typeof n !== 'object')) T.path = [];
  const crumbs = [[raiz, 0], ...T.path.map((p, i) => [p.v, i + 1])];
  el.querySelector('#rk-crumbs').innerHTML = crumbs.map(([l, d], i) => (i === crumbs.length - 1 && !T.q ? `<b>${esc(l)}</b>` : `<button data-d="${d}">${esc(l)}</button>${i < crumbs.length - 1 ? ' ›' : ''}`)).join(' ');

  const redraw = () => render(el, x);
  el.querySelectorAll('[data-per]').forEach((b) => b.addEventListener('click', () => { R.per = b.dataset.per; if (R.per === 'otro' && !R.desde) { R.desde = ult.slice(0, 4) + '-01'; R.hasta = ult; } redraw(); }));
  el.querySelector('#rk-d0')?.addEventListener('change', (e) => { R.desde = e.target.value; redraw(); });
  el.querySelector('#rk-d1')?.addEventListener('change', (e) => { R.hasta = e.target.value; redraw(); });
  el.querySelector('#rk-agr')?.addEventListener('change', (e) => { T.agr = e.target.value; T.path = []; T.q = ''; redraw(); });
  el.querySelector('#rk-cmp').addEventListener('change', (e) => { R.cmp = e.target.value; redraw(); });
  el.querySelector('#rk-marca').addEventListener('change', (e) => { R.marca = e.target.value; R.salon = ''; redraw(); });
  el.querySelector('#rk-salon').addEventListener('change', (e) => { R.salon = e.target.value; redraw(); });
  let tq; el.querySelector('#rk-q').addEventListener('input', (e) => { clearTimeout(tq); tq = setTimeout(() => { T.q = e.target.value.trim(); const pos = e.target.selectionStart; redraw().then(() => { const q = el.querySelector('#rk-q'); q.focus(); q.setSelectionRange(pos, pos); }); }, 350); });
  el.querySelectorAll('#rk-crumbs button').forEach((b) => b.addEventListener('click', () => { apilar(); T.path = P.slice(0, +b.dataset.d); T.q = ''; redraw(); }));
  foto = () => ({ tipo, path: P.slice(), q: T.q, salon: R.salon, marca: R.marca, agr: T.agr });
  atras = () => {
    if (!el.isConnected) return;
    const f = pila.pop();
    if (f && f.tipo === tipo) { T.path = f.path; T.q = f.q; R.salon = f.salon; R.marca = f.marca; T.agr = f.agr; }
    else if (T.q) T.q = ''; else if (P.length) T.path = P.slice(0, -1); else if (R.salon) R.salon = '';
    redraw(); window.scrollTo(0, 0);
  };
  el.querySelector('#rk-back')?.addEventListener('click', () => { if (apilados > 0) history.back(); else atras(); });
  el.querySelector('#rk-nosalon')?.addEventListener('click', () => { apilar(); R.salon = ''; redraw(); });

  const pct = (n) => (n == null || !isFinite(n) ? '—' : nf(n, 1) + ' %');
  // Margen frente al año anterior, en puntos (solo comparando con el año anterior; el margen de 2025 viene de Maxneo)
  const cmpPy = cmp && base.cmp === 'py';
  const ppM = (d) => (d > 0 ? '+' : d < 0 ? '−' : '') + nf(Math.abs(d), 1) + ' pp';
  const ppTd = (mg, mgc) => (cmpPy && mgc != null ? `<span class="c ${+mg >= +mgc ? 'eq-ok' : 'eq-bad'}" data-tip="${esc(`Margen ${+a1.slice(0, 4) - 1}: ${nf(+mgc, 1)} %`)}">${ppM(+mg - +mgc)}</span>` : '');
  const dlt = (v, vc) => (cmp ? `<td class="${cls(+v || 0, +vc || 0)}">${vs(+v || 0, +vc || 0)}</td>` : '');
  // Tabla de ranking: f = filas de equipo_ranking; go(f) = adónde lleva pulsar la fila
  const tabla = (filas, cab, go, extra = {}) => {
    if (!filas.length) return `<p class="sub">Nada en este periodo.</p>`;
    const mx = Math.max(1, ...filas.map((f) => +f.v || 0)); const tv = filas.reduce((u, f) => u + (+f.v || 0), 0);
    return `<div class="eq-wrap rk-tw"><table class="eq-t rk-t"><thead><tr><th class="l" colspan="2">${cab}</th><th>Facturación</th>${cmp ? `<th>vs ${esc(cmpTxt)}</th>` : ''}<th>${esP ? 'Unidades' : 'Servicios'}</th><th>Precio medio</th>${esP ? '<th>Margen</th>' : (extra.tk ? '<th>Tickets</th>' : '')}${extra.ns ? '<th>Salones</th>' : ''}</tr></thead><tbody>${filas.map((f, i) => `<tr ${go ? `data-go="${esc(JSON.stringify(go(f)))}" tabindex="0"` : ''}><td class="n">${i + 1}</td><td class="l"><b>${esc(f.l)}</b>${f.sub ? `<span class="c">${esc(f.sub)}</span>` : ''}<span class="c">${pct(tv ? (+f.v || 0) / tv * 100 : null)} del total</span><div class="bar"><i style="width:${((+f.v || 0) / mx * 100).toFixed(1)}%"></i></div></td><td>${eur(+f.v)}</td>${dlt(f.v, f.vc)}<td>${nf(+f.u)}</td><td>${f.u ? eur((+f.v || 0) / f.u) : '—'}</td>${esP ? `<td>${f.mg != null ? nf(+f.mg, 1) + ' %' + ppTd(f.mg, f.mgc) : '—'}</td>` : (extra.tk ? `<td>${f.t != null ? nf(+f.t) : '—'}</td>` : '')}${extra.ns ? `<td>${nf(+f.ns)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
  };
  const evo = async (filtro) => {
    const y = a1.slice(0, 4);
    const r = await rpc(C, { ...base, ...filtro, dim: 'mes', d0: y + '-01-01', d1: y + '-12-01', cmp: 'py', c0: '', c1: '' });
    const by = new Map((r.filas || []).map((f) => [f.k, f]));
    const ser = MES.map((_, i) => { const f = by.get(`${y}-${String(i + 1).padStart(2, '0')}`); return [+f?.v || 0, +f?.vc || 0]; });
    const mx = Math.max(1, ...ser.flat());
    const col = esP ? '#2563eb' : '#0f766e';
    return `<div class="card"><h3>Mes a mes · ${y} y ${+y - 1} (gris)</h3><div class="eq-ev">${ser.map(([v, w], i) => `<div data-tip="${esc(`<b>${MES[i]}</b><br>${y}: ${eur(v)}<br>${+y - 1}: ${eur(w)}${w ? ' · ' + vs(v, w) : ''}`)}"><i style="height:${(w / mx * 100).toFixed(1)}%;background:var(--line)"></i><i style="height:${(v / mx * 100).toFixed(1)}%;background:${col}"></i></div>`).join('')}</div><div class="eq-evl">${MES.map((m) => `<span>${m}</span>`).join('')}</div></div>`;
  };
  const kpis = (t, filas, extraK = []) => {
    const k = (tt, v, s, c = '') => `<div><div class="t">${tt}</div><div class="v">${v}</div><div class="s ${c}">${s}</div></div>`;
    const v = +t?.v || 0, u = +t?.u || 0, vc = +t?.vc || 0;
    // Margen medio del producto, ponderado por facturación
    let mgV = 0, mgW = 0; if (esP) for (const f of filas || []) if (f.mg != null && +f.v > 0) { mgV += +f.mg * f.v; mgW += +f.v; }
    const mgT = t?.mg != null ? +t.mg : (mgW ? mgV / mgW : null); const mgC = t?.mgc != null ? +t.mgc : null;
    const mgS = mgC != null && cmpPy ? `${ppM(mgT - mgC)} vs ${nf(mgC, 1)} % en ${+a1.slice(0, 4) - 1}` : 'medio, sobre la venta';
    return `<div class="eq-k">${k('Facturación', eur(v), cmp ? vs(v, vc) + ' vs ' + cmpTxt : '', cmp ? cls(v, vc) : '')}${k(esP ? 'Unidades vendidas' : 'Servicios realizados', nf(u), '')}${k('Precio medio', u ? eur(v / u) : '—', esP ? 'por unidad' : 'por servicio')}${esP && mgT != null ? k('Margen', nf(mgT, 1) + ' %', mgS, mgC != null && cmpPy ? (mgT >= mgC ? 'eq-ok' : 'eq-bad') : '') : ''}${extraK.map(([a, b, c]) => k(a, b, c || '')).join('')}</div>`;
  };

  const corto = (v) => { const a = Math.abs(v); return a >= 1e6 ? nf(v / 1e6, 2) + ' M€' : a >= 1e4 ? nf(Math.round(v / 1e3)) + ' K€' : a >= 1e3 ? nf(v / 1e3, 1) + ' K€' : nf(Math.round(v)) + ' €'; };
  const cortoU = (v) => nf(Math.round(v));
  // Cascada genérica: de «ini» (periodo de comparación) a «fin» (este periodo) por pasos {l, d, r}.
  // Las barras no empiezan en cero (marca rayada) para que se vean las subidas y bajadas.
  const pT = (v) => (v > 0 ? '+' : '') + nf(v, 1).replace('-', '−') + ' %';
  const cascada = (pasos, ini, fin, fmt, largo, op = {}) => {
    let run = ini; const pts = [ini, fin]; const barras = pasos.map((x) => { const a = run; run += x.d; pts.push(a, run); return { ...x, a, b: run }; });
    const mn = Math.min(...pts), mx = Math.max(...pts);
    const lo = op.pct ? mn - (mx - mn) * 0.08 : Math.max(0, mn - (mx - mn) * 0.15), hi = mx, sc = (v) => ((v - lo) / ((hi - lo) || 1)) * 100;
    const col = (x) => (x.r ? '#94a3b8' : x.d > 0 ? '#15803d' : '#b91c1c');
    const sg = (d) => (d > 0 ? '+' : '');
    const fT = op.fTot || fmt, lT = op.lTot || largo;
    const bar = (l, a, b, c, tip, val, tot, sub) => `<div class="rk-pb${tot ? ' tot' : ''}" data-tip="${esc(tip)}"><i style="bottom:${sc(Math.min(a, b)).toFixed(1)}%;height:${Math.max(0.8, Math.abs(sc(b) - sc(a))).toFixed(1)}%;background:${c}"></i>${tot && !op.pct ? '<em class="corte"></em>' : ''}<b class="val" style="bottom:${sc(Math.max(a, b)).toFixed(1)}%;color:${tot ? 'inherit' : c}">${esc(val)}</b><span title="${esc(l)}">${esc(l)}${sub ? `<em class="pc ${sub[0] === '−' || sub[0] === '-' ? 'eq-bad' : 'eq-ok'}">${esc(sub)}</em>` : ''}</span></div>`;
    const aT = op.pct ? 0 : lo; // en %, las barras de total salen del 0
    return `<div class="rk-puente">${bar(cmpTxt, aT, ini, '#64748b', `<b>${esc(cmpTxt)}</b><br>${lT(ini)}`, fT(ini), 1)}${barras.map((x) => bar(x.l, x.a, x.b, col(x), `<b>${esc(x.l)}</b><br>${sg(x.d)}${largo(x.d)}${x.tip ? '<br>' + x.tip : ''}`, sg(x.d) + fmt(x.d), 0, x.own != null && !op.sinPc ? pT(x.own) : '')).join('')}${bar(perTxt, aT, fin, '#1e293b', `<b>${esc(perTxt)}</b><br>${lT(fin)}${op.pct ? '' : ' · ' + vs(fin, ini)}`, fT(fin), 1)}</div>
      <p class="sub">${op.nota || `Para que se vean bien las subidas y bajadas, las barras no empiezan en cero (la marca rayada lo indica): ${esc(cmpTxt)} ${largo(ini)} y ${esc(perTxt)} ${largo(fin)}, ${vs(fin, ini)}.`}${/en curso/.test(perTxt) ? ' Ojo: el mes en curso aún no está completo.' : ''}</p>
      <details class="rk-lst"><summary>Ver el detalle</summary><div class="eq-row"><span>${esc(cmpTxt)}</span><span class="v">${lT(ini)}</span></div>${pasos.map((x) => `<div class="eq-row"><span>${esc(x.l)}</span><span class="v ${x.r ? '' : x.d > 0 ? 'eq-ok' : 'eq-bad'}">${sg(x.d)}${largo(x.d)}${x.extra ? ` <span class="sub">${x.extra}</span>` : ''}</span></div>`).join('')}<div class="eq-row"><span><b>${esc(perTxt)}</b></span><span class="v"><b>${lT(fin)}</b>${op.pct ? '' : ` <span class="${cls(fin, ini)}">${vs(fin, ini)}</span>`}</span></div></details>`;
  };
  // Puente por producto o servicio: lo que más sube, lo que más baja y el resto. modo 'u' = en número de servicios.
  const pasosPuente = (items, ini, fin, modo) => {
    // Salud capilar (objetivo transversal de la compañía) sale siempre con su barra en los servicios, nunca dentro de «Resto».
    const fijo = (x) => !esP && /salud\s*capilar/i.test(x.l || '');
    const ds = items.map((f) => ({ l: f.l, d: modo === 'u' ? (+f.u || 0) - (+f.uc || 0) : (+f.v || 0) - (+f.vc || 0), own: modo === 'u' ? (+f.uc > 0 ? (f.u / f.uc - 1) * 100 : null) : (+f.vc > 0 ? (f.v / f.vc - 1) * 100 : null) })).filter((x) => x.d || fijo(x));
    const fx = ds.filter(fijo), lb = ds.filter((x) => !fijo(x));
    const up = [...lb.filter((x) => x.d > 0).sort((a, b) => b.d - a.d).slice(0, 6), ...fx.filter((x) => x.d >= 0)].sort((a, b) => b.d - a.d);
    const dn = [...lb.filter((x) => x.d < 0).sort((a, b) => a.d - b.d).slice(0, 6), ...fx.filter((x) => x.d < 0)].sort((a, b) => a.d - b.d);
    const resto = fin - ini - [...up, ...dn].reduce((u, x) => u + x.d, 0);
    return [...up, ...(Math.abs(resto) >= 1 ? [{ l: 'Resto, nuevos y perdidos', d: resto, r: 1 }] : []), ...dn];
  };
  const pp = (v) => nf(v, 1) + ' pt';
  const puente = (items, ini, fin, que, op = {}) => {
    if (!cmp || !(ini > 0)) return '';
    const losTxt = op.los ? `las ${op.los}` : `los ${iTxt}s`, art = op.los ? 'las' : 'los';
    const pv = R.pv || 'eur';
    const pE = pasosPuente(items, ini, fin);
    const eurB = `<div data-pv="eur"${pv === 'eur' ? '' : ' hidden'}><p class="sub">Cómo se pasa de ${esc(cmpTxt)} a ${esc(perTxt)}: ${losTxt} que más suben (verde), ${art} que más bajan (rojo) y el resto (gris).</p>${cascada(pE, ini, fin, corto, eur)}</div>`;
    // En %: cuántos puntos del crecimiento total aporta cada uno (suman el total); su crecimiento propio, al lado.
    const g = (fin / ini - 1) * 100;
    const pPct = pE.map((x) => ({ ...x, d: x.d / ini * 100, tip: x.r ? '' : `Por sí ${art === 'las' ? 'misma' : 'mismo'}: ${pT(x.own ?? NaN)}`, extra: x.r ? '' : `(${x.own != null ? 'crece ' + pT(x.own) : 'nuevo'})` }));
    const pctB = `<div data-pv="pct"${pv === 'pct' ? '' : ' hidden'}><p class="sub">Cuántos puntos del crecimiento total (${pT(g)}) aporta cada ${op.los ? op.los.slice(0, -1) : iTxt}: verde suma, rojo resta. Al lado, cuánto crece cada uno por sí mismo.</p>${cascada(pPct, 0, g, (v) => nf(v, 1), pp, { pct: 1, fTot: pT, lTot: pT, nota: `${esc(cmpTxt)} = 0 %. ${esc(perTxt)}: ${pT(g)} (${eur(fin)} frente a ${eur(ini)}). Las barras suman el crecimiento total.` })}</div>`;
    // En servicios, el mismo puente en número de servicios (solo los que tienen servicios del periodo de comparación).
    const iniU = esP || op.soloEur ? 0 : items.reduce((u, f) => u + (+f.uc || 0), 0), finU = items.reduce((u, f) => u + (+f.u || 0), 0);
    const uB = iniU > 0 ? `<div data-pv="u"${pv === 'u' ? '' : ' hidden'}><p class="sub">Cómo se pasa de ${nf(iniU)} servicios a ${nf(finU)}: los que más suben (verde), los que más bajan (rojo) y el resto (gris). Maxneo no da los servicios del año anterior de los que este año no se han hecho, así que «${esc(cmpTxt)}» puede quedarse algo corto.</p>${cascada(pasosPuente(items, iniU, finU, 'u'), iniU, finU, cortoU, (v) => nf(Math.round(v)) + ' servicios')}</div>` : '';
    const eurOut = !uB && pv === 'u' ? eurB.replace(' hidden>', '>') : eurB;
    const opc = [['eur', 'Euros'], ['pct', '%'], ...(uB ? [['u', esP ? 'Unidades' : 'Servicios']] : [])];
    const sel = `<span class="rk-pvsel">${opc.map(([k, t]) => `<button type="button" data-pvk="${k}" class="${pv === k || (k === 'eur' && !uB && pv === 'u') ? 'on' : ''}">${t}</button>`).join('<i>/</i>')}</span>`;
    return `<div class="card rk-pv"><h3>Puente de ${esc(que)} ${sel}</h3>${eurOut}${pctB}${uB}</div>`;
  };
  // Las 4 palancas de una familia de servicios: facturación = clientes atendidos × % que se la llevan × servicios por cliente × precio medio.
  const palancas = (q, v, vc, items, que) => {
    if (!q || !q.tt) return '';
    const u = items.reduce((s, f) => s + (+f.u || 0), 0);
    let ucm = 0, vcm = 0; for (const f of items) if (+f.uc > 0 && +f.vc > 0) { ucm += +f.uc; vcm += +f.vc; }
    const pc = ucm ? vcm / ucm : null; // precio medio del periodo de comparación (servicios que se hicieron en los dos)
    const ucE = pc ? vc / pc : null; // servicios del periodo de comparación, estimados a ese precio medio
    const filas = [
      { l: 'Clientes atendidos en los salones', a: q.tt, b: q.ttc, f: (x) => nf(x) },
      { l: `% de clientes que se llevan ${que}`, a: q.tk / q.tt * 100, b: q.ttc ? q.tkc / q.ttc * 100 : null, f: (x) => nf(x, 1) + ' %', pp: 1 },
      { l: 'Servicios por cliente', a: q.tk ? u / q.tk : null, b: q.tkc && ucE ? ucE / q.tkc : null, f: (x) => nf(x, 2) },
      { l: 'Precio medio por servicio', a: u ? v / u : null, b: pc, f: (x) => eur(x) },
    ];
    const conPy = cmp && vc > 0 && v > 0 && filas.every((x) => x.a > 0 && x.b > 0);
    if (conPy) { const L = Math.abs(v - vc) < 0.5 ? v : (v - vc) / Math.log(v / vc); for (const x of filas) x.d = L * Math.log(x.a / x.b); }
    const sg = (d) => (d > 0 ? '+' : '');
    const dif = (x) => (x.b > 0 ? (x.pp ? `${sg(x.a - x.b)}${nf(x.a - x.b, 1)} pp` : vs(x.a, x.b)) : '');
    let frase = '';
    if (conPy) {
      const ord = [...filas].sort((p, r) => r.d - p.d); const up = ord.filter((x) => x.d > 0), dn = ord.filter((x) => x.d < 0).reverse();
      frase = `<p class="rk-frase"><b>${esc(que)} ${v >= vc ? 'crece' : 'cae'} ${sg(v - vc)}${eur(v - vc)} (${vs(v, vc)}).</b> ${up.length ? `Lo que más empuja: <b>${esc(up[0].l.toLowerCase())}</b> (${sg(up[0].d)}${corto(up[0].d)})${up[1] ? ` y ${esc(up[1].l.toLowerCase())} (${sg(up[1].d)}${corto(up[1].d)})` : ''}.` : ''} ${dn.length ? `Lo que más frena: <b>${esc(dn[0].l.toLowerCase())}</b> (${corto(dn[0].d)})${dn[1] ? ` y ${esc(dn[1].l.toLowerCase())} (${corto(dn[1].d)})` : ''}.` : ''}</p>`;
    }
    const k = (x) => `<div><div class="t">${esc(x.l)}</div><div class="v">${x.a != null ? x.f(x.a) : '—'}</div><div class="s ${conPy ? (x.d >= 0 ? 'eq-ok' : 'eq-bad') : ''}">${cmp && x.b != null ? `${dif(x)} vs ${esc(cmpTxt)} (${x.f(x.b)})${conPy ? `<br><b>${sg(x.d)}${eur(x.d)}</b> de facturación` : ''}` : ''}</div></div>`;
    return `<div class="card"><h3>¿Por qué ${v >= vc || !cmp ? 'crece' : 'cae'} ${esc(que)}? Las 4 palancas</h3><div class="rk-grid"><div>${conPy ? cascada(filas.map((x) => ({ l: x.l, d: x.d, tip: `${x.f(x.b)} → ${x.f(x.a)}` })), vc, v, corto, eur) : ''}</div><div>${frase}<div class="eq-k" style="grid-template-columns:repeat(2,minmax(0,1fr))">${filas.map(k).join('')}</div></div></div>
      <p class="sub">Facturación = clientes atendidos × % que se llevan ${esc(que)} × servicios por cliente × precio medio. Cada euro de diferencia se reparte entre las 4 palancas según cuánto cambia cada una.${pc && Math.abs(vc - vcm) >= 1 ? ` Maxneo no da los servicios del año anterior de los que este año no se han hecho (${eur(vc - vcm)} de ${esc(cmpTxt)}); se estiman a su precio medio.` : ''}</p></div>`;
  };
  // ¿Crece por unidades o por precio? Solo con los que tienen unidades del periodo de comparación (servicios).
  const volPrecio = (items, ini, fin) => {
    if (!cmp) return '';
    let vol = 0, pre = 0, u = 0, uc = 0, vv = 0, vcc = 0;
    for (const f of items) {
      const v = +f.v || 0, vc = +f.vc || 0, q = +f.u || 0, qc = +f.uc || 0;
      if (q > 0 && qc > 0 && vc > 0) { const pc = vc / qc; vol += (q - qc) * pc; pre += (v / q - pc) * q; u += q; uc += qc; vv += v; vcc += vc; }
    }
    if (!uc) return esP ? '<div class="card"><h3>¿Unidades o precio?</h3><p class="sub">Maxneo no da las unidades del año anterior de cada producto, así que aquí no se puede separar.</p></div>' : '';
    const otros = fin - ini - vol - pre;
    const k = (t, v, s, c = '') => `<div><div class="t">${t}</div><div class="v ${c}">${v}</div><div class="s">${s}</div></div>`;
    return `<div class="card"><h3>¿Crece por unidades o por precio?</h3><div class="eq-k">
      ${k('Por más o menos unidades', (vol >= 0 ? '+' : '') + eur(vol), `${nf(u)} ${uTxt} frente a ${nf(uc)} (${vs(u, uc)})`, vol >= 0 ? 'eq-ok' : 'eq-bad')}
      ${k('Por precio', (pre >= 0 ? '+' : '') + eur(pre), `precio medio ${eur(vv / u)} frente a ${eur(vcc / uc)} (${vs(vv / u, vcc / uc)})`, pre >= 0 ? 'eq-ok' : 'eq-bad')}
      ${k('Nuevos, perdidos y resto', (otros >= 0 ? '+' : '') + eur(otros), `${iTxt}s que solo se vendieron en uno de los dos periodos`)}
    </div><p class="sub">Unidades: diferencia de ${uTxt} a precio del periodo anterior. Precio: lo que cambia el precio medio de cada ${iTxt}, por lo que se vende ahora.</p></div>`;
  };
  // Clientes con la familia y clientes atendidos (solo servicios).
  const penetra = async (grupo) => {
    if (esP || !grupo) return null;
    const { data: q, error } = await C.sb.rpc('equipo_penetracion', { p: { grupo, d0: base.d0, d1: base.d1, cmp: base.cmp, c0: base.c0, c1: base.c1, shops: base.shops } });
    return error ? null : q;
  };
  // Ficha del producto: catálogo de Maxneo (maxneo_productos) y su stock hoy en la red (stock_actual).
  const fichaProd = async (nombre) => {
    const pat = String(nombre).replace(/[\\%_]/g, (c) => '\\' + c);
    const { data: p } = await C.sb.from('maxneo_productos').select('producto,marca,tipo,eje,familia,subfamilia,solucion,tendencia,tipo_cabello,ean,coste').eq('company_id', C.S.me?.company_id || 'provalliance').ilike('producto', pat).limit(1).maybeSingle();
    if (!p) return '';
    const { data: st } = await C.sb.from('stock_actual').select('local_id,cantidad,valor').eq('company_id', C.S.me?.company_id || 'provalliance').eq('producto', p.producto).limit(1000);
    const ss = (st || []).filter((r) => +r.cantidad > 0); const uds = ss.reduce((u, r) => u + +r.cantidad, 0), val = ss.reduce((u, r) => u + +(r.valor || 0), 0);
    const d = (t, v) => (v ? `<div><div class="t">${t}</div><div class="v" style="font-size:15px">${esc(v)}</div></div>` : '');
    return `<div class="card"><h3>Ficha del producto</h3><div class="eq-k">${d('Marca', p.marca)}${d('Tipo', p.tipo)}${d('Eje', p.eje)}${d('Familia', p.familia)}${d('Subfamilia', p.subfamilia)}${d('Solución', p.solucion)}${d('Tendencia', p.tendencia)}${d('Tipo de cabello', p.tipo_cabello)}${d('Código de barras', p.ean)}${p.coste != null ? d('Precio de coste', eur(+p.coste)) : ''}
      <div><div class="t">Stock hoy en la red</div><div class="v" style="font-size:15px">${nf(uds)} uds</div><div class="s">${eur(val)} · en ${nf(new Set(ss.map((r) => r.local_id)).size)} salones</div></div></div></div>`;
  };
  const body = el.querySelector('#rk-body');
  try {
    let h = '';
    // Camino: [{t:'g', v: marca o familia}, {t:'s', v: familia o marca o eje dentro}, {t:'i', v: producto o servicio}]
    const fl = {}; for (const n of P) { if (n.t === 'g') fl.grupo = n.v; else if (n.t === 's') fl.sub = n.v; else fl.item = n.v; }
    const nivel = P.length ? P[P.length - 1].t : '';
    const S2 = g2Pl[0].toUpperCase() + g2Pl.slice(1, -1), s2 = g2Pl.slice(0, -1);
    const IT = esP ? 'Producto' : 'Servicio', ITs = esP ? 'productos' : 'servicios';
    const aSalon = (f) => ({ salon: f.k });
    const notaPy = cmp === 'py' ? '<p class="sub">Aquí el año anterior solo cuenta lo que también se ha vendido este año.</p>' : '';
    const titulo = P.map((n) => n.v).join(' · ');
    const estil = (pr, que) => `<h3>Estilistas que más venden ${que}</h3>${tabla(pr.filas, 'Estilista', null)}<p class="sub">De cada estilista, Maxneo da sus 20 productos y 25 servicios más vendidos de cada mes.</p>`;
    const salones = (sa, que) => (R.salon ? '' : `<h3>Salones que más venden ${que} <span class="sub">· pulsa uno para verlo solo en ese salón</span></h3>${tabla(sa.filas, 'Salón', aSalon, { tk: true })}`);
    if (T.q) {
      const r = await rpc(C, { ...base, dim: 'item', q: T.q, limite: 100 });
      h = `<h3>Resultados para «${esc(T.q)}» · ${nf(r.n)} ${ITs}</h3>` + tabla(r.filas, IT, (f) => [{ t: 'g', v: f.sub || 'Otras' }, { t: 'i', v: f.l }], { ns: true, tk: true });
    } else if (!P.length) {
      // Arriba: marcas (o familias), sin ir directo a los productos; estilistas y salones que más venden.
      const [g, pr, sa, tq, its] = await Promise.all([rpc(C, { ...base, dim: 'grupo' }), rpc(C, { ...base, dim: 'prof', limite: 15 }), rpc(C, { ...base, dim: 'salon', limite: 15 }),
        C.sb.rpc('equipo_tickets', { p: { d0: base.d0, d1: base.d1, cmp: base.cmp, c0: base.c0, c1: base.c1, shops: base.shops } }).then((r) => r.data || {}, () => ({})),
        esP ? null : rpc(C, { ...base, dim: 'item', limite: 2000 })]);
      // Servicios por ticket (UPT). Año anterior: servicios estimados como en las palancas (Maxneo no da los de servicios que este año no se han hecho).
      const kx = [];
      if (!esP && tq.tt) {
        const u = +g.total?.u || 0, vc = +g.total?.vc || 0; let ucm = 0, vcm = 0; for (const f of its?.filas || []) if (+f.uc > 0 && +f.vc > 0) { ucm += +f.uc; vcm += +f.vc; }
        const a = u / tq.tt, b = cmp && ucm && tq.ttc ? (vc / (vcm / ucm)) / tq.ttc : null;
        kx.push(['Servicios por ticket', nf(a, 2), b ? `<span class="${a >= b ? 'eq-ok' : 'eq-bad'}">${vs(a, b)}</span> vs ${esc(cmpTxt)} (${nf(b, 2)})` : `${nf(tq.tt)} tickets`]);
      }
      if (esP && tq.pk) {
        const a = tq.pp / tq.pk * 100, b = tq.pkc && tq.ppc ? tq.ppc / tq.pkc * 100 : null;
        kx.push(['Tickets con producto', nf(a, 1) + ' %', b != null ? `<span class="${a >= b ? 'eq-ok' : 'eq-bad'}">${a >= b ? '+' : ''}${nf(a - b, 1)} pp</span> vs ${esc(cmpTxt)}` : `${nf(tq.pp)} de ${nf(tq.pk)} tickets`]);
      }
      const crece = (g.filas || []).filter((f) => +f.vc > 0 && +f.v > 0).map((f) => ({ ...f, d: f.v / f.vc - 1 })).sort((p, q) => q.d - p.d);
      h = kpis(g.total, g.filas, [...kx, [G === 'Marca' ? 'Marcas vendidas' : 'Familias', nf(g.n), ''], ['Estilistas que venden', nf(pr.n), '']])
        + `<div class="rk-grid"><div>${puente(g.filas || [], +g.total?.vc || 0, +g.total?.v || 0, esP ? 'producto' : 'servicios', { los: gPl, soloEur: 1 })}</div>
           <div>${await evo({})}${cmp && crece.length ? `<div class="card"><h3>Lo que más crece</h3>${crece.slice(0, 5).map((f) => `<div class="eq-row"><span>${esc(f.l)}</span><span class="eq-ok">${vs(f.v, f.vc)}</span><span class="v">${eur(+f.v)}</span></div>`).join('')}<h3 style="margin-top:12px">Lo que más cae</h3>${crece.slice(-5).reverse().filter((f) => f.d < 0).map((f) => `<div class="eq-row"><span>${esc(f.l)}</span><span class="eq-bad">${vs(f.v, f.vc)}</span><span class="v">${eur(+f.v)}</span></div>`).join('') || '<p class="sub">Nada cae.</p>'}</div>` : ''}</div></div>`
        + `<div class="rk-grid"><div><h3>Ranking de ${gPl} <span class="sub">· pulsa una para profundizar</span></h3>${tabla(g.filas, G, (f) => [{ t: 'g', v: f.l }], { ns: true, tk: true })}</div><div>${estil(pr, esP ? 'producto' : 'servicios')}${salones(sa, esP ? 'producto' : 'servicios')}</div></div>`;

    } else if (nivel === 'g') {
      // Una marca (o familia): por familia (o marca), estilistas y salones; los productos, al final.
      const [sb, it, pr, sa, g, todos] = await Promise.all([rpc(C, { ...base, ...fl, dim: 'sub' }), rpc(C, { ...base, ...fl, dim: 'item', limite: 50 }), rpc(C, { ...base, ...fl, dim: 'prof', limite: 15 }), rpc(C, { ...base, ...fl, dim: 'salon', limite: 15 }), rpc(C, { ...base, dim: 'grupo' }), rpc(C, { ...base, ...fl, dim: 'item', limite: 1000 })]);
      const peso = g.total?.v ? (+it.total?.v || 0) / g.total.v * 100 : null;
      // El año anterior del total de la marca o familia sale de su fila de grupo (completo); el de cada producto, solo si se vendió también este año.
      const fg = (g.filas || []).find((f) => f.k === fl.grupo);
      const tot = { ...it.total, vc: cmp === 'py' && !agrF && fg ? fg.vc : it.total?.vc };
      const q = await penetra(fl.grupo);
      const pal = esP ? '' : palancas(q, +tot.v || 0, +tot.vc || 0, todos.filas || [], titulo);
      h = kpis(tot, it.filas, [[`Peso en ${esP ? 'el producto' : 'los servicios'}`, pct(peso), ''], [esP ? 'Productos vendidos' : 'Servicios distintos', nf(it.n), ''], ['Salones que la venden', nf(sa.n), '']])
        + pal + `<div class="rk-grid"><div>${puente(todos.filas || [], +tot.vc || 0, +tot.v || 0, titulo)}</div><div>${pal ? '' : volPrecio(todos.filas || [], +tot.vc || 0, +tot.v || 0)}${await evo(fl)}</div></div>`
        + `<div class="rk-grid"><div><h3>${esc(titulo)} por ${s2} <span class="sub">· pulsa una para profundizar</span></h3>${tabla(sb.filas, S2, (f) => [...P, { t: 's', v: f.l }], { tk: true })}${notaPy}</div><div>${estil(pr, esc(titulo))}</div></div>`
        + `<div class="rk-grid"><div><h3>${esP ? 'Productos' : 'Servicios'} de ${esc(titulo)} <span class="sub">· pulsa uno para ver quién lo vende</span></h3>${tabla(it.filas, IT, (f) => [...P, { t: 'i', v: f.l }], { ns: true, tk: true })}</div><div>${salones(sa, esc(titulo))}</div></div>`;
    } else if (nivel === 's') {
      const [it, pr, sa] = await Promise.all([rpc(C, { ...base, ...fl, dim: 'item' }), rpc(C, { ...base, ...fl, dim: 'prof', limite: 15 }), rpc(C, { ...base, ...fl, dim: 'salon', limite: 15 })]);
      h = kpis(it.total, it.filas, [[esP ? 'Productos vendidos' : 'Servicios distintos', nf(it.n), ''], ['Salones que lo venden', nf(sa.n), '']])
        + `<div class="rk-grid"><div>${puente(it.filas || [], +it.total?.vc || 0, +it.total?.v || 0, titulo)}${notaPy}</div><div>${volPrecio(it.filas || [], +it.total?.vc || 0, +it.total?.v || 0)}${await evo(fl)}</div></div>`
        + `<h3>${esP ? 'Productos' : 'Servicios'} de ${esc(titulo)} <span class="sub">· pulsa uno para ver quién lo vende</span></h3>${tabla(it.filas, IT, (f) => [...P, { t: 'i', v: f.l }], { ns: true, tk: true })}`
        + `<div class="rk-grid"><div>${estil(pr, esc(titulo))}</div><div>${salones(sa, esc(titulo))}</div></div>`;
    } else {
      const fi = { grupo: fl.grupo, item: fl.item };
      const [sa, pr, ficha] = await Promise.all([rpc(C, { ...base, ...fi, dim: 'salon', limite: 40 }), rpc(C, { ...base, ...fi, dim: 'prof', limite: 30 }), esP ? fichaProd(fl.item).catch(() => '') : '']);
      const t = sa.total || {};
      const f0 = (sa.filas || []); const mg = f0.reduce((u, f) => u + (+f.mg || 0) * (+f.v || 0), 0); const tk = f0.reduce((u, f) => u + (+f.t || 0), 0);
      h = kpis(t, sa.filas, [...(esP ? [] : [['Tickets', nf(tk), '']]), ['Salones que lo venden', nf(sa.n), '']])
        + ficha + `<div class="rk-grid"><div>${estil(pr, esc(fl.item))}${R.salon ? '' : `<h3>Dónde se vende</h3>${tabla(sa.filas, 'Salón', aSalon, { tk: true })}`}</div>
           <div>${await evo(fi)}</div></div>`;
    }
    body.innerHTML = h;
  } catch (e) {
    body.innerHTML = `<div class="card"><h3>No se han podido leer los datos</h3><p class="sub">${esc(e.message || String(e))}</p></div>`;
  }
  body.querySelectorAll('.rk-pvsel button').forEach((bt) => bt.addEventListener('click', () => { const k = bt.dataset.pvk; R.pv = k; const c = bt.closest('.rk-pv'); c.querySelectorAll('.rk-pvsel button').forEach((x) => x.classList.toggle('on', x === bt)); c.querySelectorAll('[data-pv]').forEach((d) => { d.hidden = d.dataset.pv !== k; }); }));
  body.querySelectorAll('tr[data-go]').forEach((tr) => {
    const go = () => { apilar(); const g = JSON.parse(tr.dataset.go); if (Array.isArray(g)) T.path = g; else if (g.salon) { R.salon = g.salon; const sh = D.shops.find((z) => z.id === g.salon); if (sh && R.marca && sh.marca !== R.marca) R.marca = ''; } T.q = ''; redraw(); window.scrollTo(0, 0); };
    tr.addEventListener('click', go); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
  x.tips?.(el);
}
