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
  .rk-grid { display:grid; grid-template-columns:minmax(0,1.5fr) minmax(0,1fr); gap:14px; } @media (max-width:900px) { .rk-grid { grid-template-columns:minmax(0,1fr); } }
  table.rk-t td .bar { height:7px; background:var(--soft); border-radius:999px; margin-top:5px; min-width:120px; overflow:hidden; } table.rk-t td .bar i { display:block; height:7px; border-radius:999px; background:#2563eb; }
  .rk-srv table.rk-t td .bar i { background:#0f766e; }
  table.rk-t td.n { color:var(--muted); font-size:12px; width:2em; }
  .rk-q { min-width:220px; flex:1; }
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
window.addEventListener('popstate', () => { if (apilados > 0 && atras) { apilados -= 1; atras(); } });
const apilar = () => { if (foto) pila.push(foto()); history.pushState({ rk: 1 }, ''); apilados += 1; };

const ultimoDia = (mk) => { const [y, m] = mk.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const mkAdd = (mk, n) => { const [y, m] = mk.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const mkHoy = new Date().toLocaleDateString('sv-SE').slice(0, 7);
const mkTxt = (mk) => `${MES[+mk.slice(5, 7) - 1]} ${mk.slice(0, 4)}${mk === mkHoy ? ' (en curso)' : ''}`;

// el: contenedor; x: { C, D, F, S (salones a la vista), tipo: 'producto'|'servicio', redraw, nf, eur, vs, cls, esc }
export async function render(el, x) {
  css();
  const { C, D, F, tipo, nf, eur, vs, cls, esc } = x;
  const R = (F.rk ||= { per: 'ult', cmp: 'py', marca: '', salon: '', producto: { path: [], q: '' }, servicio: { path: [], q: '' } });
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
  const cmpTxt = cmp === 'py' ? `${+a0.slice(0, 4) - 1}` : cmp === 'ant' ? (c0 === c1 ? mkTxt(c0) : `${mkTxt(c0)} – ${mkTxt(c1)}`) : '';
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
  const dlt = (v, vc) => (cmp ? `<td class="${cls(+v || 0, +vc || 0)}">${vs(+v || 0, +vc || 0)}</td>` : '');
  // Tabla de ranking: f = filas de equipo_ranking; go(f) = adónde lleva pulsar la fila
  const tabla = (filas, cab, go, extra = {}) => {
    if (!filas.length) return `<p class="sub">Nada en este periodo.</p>`;
    const mx = Math.max(1, ...filas.map((f) => +f.v || 0)); const tv = filas.reduce((u, f) => u + (+f.v || 0), 0);
    return `<div class="eq-wrap"><table class="eq-t rk-t"><thead><tr><th class="l" colspan="2">${cab}</th><th>Facturación</th>${cmp ? `<th>vs ${esc(cmpTxt)}</th>` : ''}<th>${esP ? 'Unidades' : 'Servicios'}</th><th>Precio medio</th>${esP ? '<th>Margen</th>' : (extra.tk ? '<th>Tickets</th>' : '')}${extra.ns ? '<th>Salones</th>' : ''}</tr></thead><tbody>${filas.map((f, i) => `<tr ${go ? `data-go="${esc(JSON.stringify(go(f)))}" tabindex="0"` : ''}><td class="n">${i + 1}</td><td class="l"><b>${esc(f.l)}</b>${f.sub ? `<span class="c">${esc(f.sub)}</span>` : ''}<span class="c">${pct(tv ? (+f.v || 0) / tv * 100 : null)} del total</span><div class="bar"><i style="width:${((+f.v || 0) / mx * 100).toFixed(1)}%"></i></div></td><td>${eur(+f.v)}</td>${dlt(f.v, f.vc)}<td>${nf(+f.u)}</td><td>${f.u ? eur((+f.v || 0) / f.u) : '—'}</td>${esP ? `<td>${f.mg != null ? nf(+f.mg, 1) + ' %' : '—'}</td>` : (extra.tk ? `<td>${f.t != null ? nf(+f.t) : '—'}</td>` : '')}${extra.ns ? `<td>${nf(+f.ns)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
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
    return `<div class="eq-k">${k('Facturación', eur(v), cmp ? vs(v, vc) + ' vs ' + cmpTxt : '', cmp ? cls(v, vc) : '')}${k(esP ? 'Unidades' : 'Servicios hechos', nf(u), '')}${k('Precio medio', u ? eur(v / u) : '—', esP ? 'por unidad' : 'por servicio')}${extraK.map(([a, b, c]) => k(a, b, c || '')).join('')}</div>`;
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
      const [g, pr, sa] = await Promise.all([rpc(C, { ...base, dim: 'grupo' }), rpc(C, { ...base, dim: 'prof', limite: 15 }), rpc(C, { ...base, dim: 'salon', limite: 15 })]);
      const crece = (g.filas || []).filter((f) => +f.vc > 0 && +f.v > 0).map((f) => ({ ...f, d: f.v / f.vc - 1 })).sort((p, q) => q.d - p.d);
      h = kpis(g.total, g.filas, [[G === 'Marca' ? 'Marcas vendidas' : 'Familias', nf(g.n), ''], ['Estilistas que venden', nf(pr.n), '']])
        + `<div class="rk-grid"><div><h3>Ranking de ${gPl} <span class="sub">· pulsa una para profundizar</span></h3>${tabla(g.filas, G, (f) => [{ t: 'g', v: f.l }], { ns: true, tk: true })}</div>
           <div>${await evo({})}${cmp && crece.length ? `<div class="card"><h3>Lo que más crece</h3>${crece.slice(0, 5).map((f) => `<div class="eq-row"><span>${esc(f.l)}</span><span class="eq-ok">${vs(f.v, f.vc)}</span><span class="v">${eur(+f.v)}</span></div>`).join('')}<h3 style="margin-top:12px">Lo que más cae</h3>${crece.slice(-5).reverse().filter((f) => f.d < 0).map((f) => `<div class="eq-row"><span>${esc(f.l)}</span><span class="eq-bad">${vs(f.v, f.vc)}</span><span class="v">${eur(+f.v)}</span></div>`).join('') || '<p class="sub">Nada cae.</p>'}</div>` : ''}</div></div>`
        + `<div class="rk-grid"><div>${estil(pr, esP ? 'producto' : 'servicios')}</div><div>${salones(sa, esP ? 'producto' : 'servicios')}</div></div>`;
    } else if (nivel === 'g') {
      // Una marca (o familia): por familia (o marca), estilistas y salones; los productos, al final.
      const [sb, it, pr, sa, g] = await Promise.all([rpc(C, { ...base, ...fl, dim: 'sub' }), rpc(C, { ...base, ...fl, dim: 'item', limite: 50 }), rpc(C, { ...base, ...fl, dim: 'prof', limite: 15 }), rpc(C, { ...base, ...fl, dim: 'salon', limite: 15 }), rpc(C, { ...base, dim: 'grupo' })]);
      const peso = g.total?.v ? (+it.total?.v || 0) / g.total.v * 100 : null;
      h = kpis(it.total, it.filas, [[`Peso en ${esP ? 'el producto' : 'los servicios'}`, pct(peso), ''], [esP ? 'Productos vendidos' : 'Servicios distintos', nf(it.n), ''], ['Salones que la venden', nf(sa.n), '']])
        + `<div class="rk-grid"><div><h3>${esc(titulo)} por ${s2} <span class="sub">· pulsa una para profundizar</span></h3>${tabla(sb.filas, S2, (f) => [...P, { t: 's', v: f.l }], { tk: true })}${notaPy}</div><div>${await evo(fl)}</div></div>`
        + `<div class="rk-grid"><div>${estil(pr, esc(titulo))}</div><div>${salones(sa, esc(titulo))}</div></div>`
        + `<h3>${esP ? 'Productos' : 'Servicios'} de ${esc(titulo)} <span class="sub">· pulsa uno para ver quién lo vende</span></h3>${tabla(it.filas, IT, (f) => [...P, { t: 'i', v: f.l }], { ns: true, tk: true })}`;
    } else if (nivel === 's') {
      const [it, pr, sa] = await Promise.all([rpc(C, { ...base, ...fl, dim: 'item' }), rpc(C, { ...base, ...fl, dim: 'prof', limite: 15 }), rpc(C, { ...base, ...fl, dim: 'salon', limite: 15 })]);
      h = kpis(it.total, it.filas, [[esP ? 'Productos vendidos' : 'Servicios distintos', nf(it.n), ''], ['Salones que lo venden', nf(sa.n), '']])
        + `<div class="rk-grid"><div><h3>${esP ? 'Productos' : 'Servicios'} de ${esc(titulo)} <span class="sub">· pulsa uno para ver quién lo vende</span></h3>${tabla(it.filas, IT, (f) => [...P, { t: 'i', v: f.l }], { ns: true, tk: true })}</div><div>${await evo(fl)}</div></div>`
        + `<div class="rk-grid"><div>${estil(pr, esc(titulo))}</div><div>${salones(sa, esc(titulo))}</div></div>`;
    } else {
      const fi = { grupo: fl.grupo, item: fl.item };
      const [sa, pr] = await Promise.all([rpc(C, { ...base, ...fi, dim: 'salon', limite: 40 }), rpc(C, { ...base, ...fi, dim: 'prof', limite: 30 })]);
      const t = sa.total || {};
      const f0 = (sa.filas || []); const mg = f0.reduce((u, f) => u + (+f.mg || 0) * (+f.v || 0), 0); const tk = f0.reduce((u, f) => u + (+f.t || 0), 0);
      h = kpis(t, sa.filas, [[esP ? 'Margen' : 'Tickets', esP ? pct(t.v ? mg / t.v : null) : nf(tk), ''], ['Salones que lo venden', nf(sa.n), '']])
        + `<div class="rk-grid"><div>${estil(pr, esc(fl.item))}${R.salon ? '' : `<h3>Dónde se vende</h3>${tabla(sa.filas, 'Salón', aSalon, { tk: true })}`}</div>
           <div>${await evo(fi)}</div></div>`;
    }
    body.innerHTML = h;
  } catch (e) {
    body.innerHTML = `<div class="card"><h3>No se han podido leer los datos</h3><p class="sub">${esc(e.message || String(e))}</p></div>`;
  }
  body.querySelectorAll('tr[data-go]').forEach((tr) => {
    const go = () => { apilar(); const g = JSON.parse(tr.dataset.go); if (Array.isArray(g)) T.path = g; else if (g.salon) { R.salon = g.salon; const sh = D.shops.find((z) => z.id === g.salon); if (sh && R.marca && sh.marca !== R.marca) R.marca = ''; } T.q = ''; redraw(); window.scrollTo(0, 0); };
    tr.addEventListener('click', go); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
  x.tips?.(el);
}
