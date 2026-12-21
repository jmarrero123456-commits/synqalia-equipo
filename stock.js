/* Synqalia · Stock de salones (19/12/2026)
   - Datos: stock_actual (foto de hoy por almacén y producto), stock_dia (total de cada almacén por día: evolución) y
     stock_movs (venta, consumo interno, robo, rotura, caducado, ajustes, traspasos, recepciones…). Vienen de Maxneo
     (informe 190) cada noche por correo (función maxneo-correo) o subiendo el Excel en Red › Carga del stock.
   - Quién ve qué: administrador toda la red; cada área manager solo los locales que lleva hoy (RLS con pyg_locales()).
   - Los salones cerrados no cuentan en consumos ni mermas (su actividad en Maxneo son pruebas o formación);
     su stock sale como «producto a recoger».
   Pantallas: Stock de salones (pestañas Red, ¿Dónde está?, Salón, Alertas) y Red › Carga del stock (solo admin). */
import { leerStockMaxneo } from './maxneo-stock.js?v=1';

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const nf = (n, d = 0) => (n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' }) + '').replace(/^-0$/, '0');
const eur = (n) => (n == null || !isFinite(n) ? '—' : nf(n) + ' €');
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const menosDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
const GRUPOS = { venta: 'Venta', consumo: 'Consumo interno', merma: 'Mermas (robo, rotura, caducado…)', ajuste: 'Ajustes de inventario', entrada: 'Entradas (recepciones, devoluciones)', traspaso: 'Traspasos', reserva: 'Reservas', otro: 'Otros' };
const AJUSTE_GRANDE = 300;   // € de un solo movimiento de ajuste o merma que merece aviso

function css() {
  if (document.getElementById('sk-css')) return;
  const s = document.createElement('style'); s.id = 'sk-css';
  s.textContent = `
  .sk-k { display:grid; grid-template-columns:repeat(auto-fill,minmax(170px,1fr)); gap:10px; margin-bottom:14px; }
  .sk-k > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:12px; }
  .sk-k .t { font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; }
  .sk-k .v { font-size:21px; font-weight:800; margin-top:4px; } .sk-k .s { font-size:12px; color:var(--muted); margin-top:3px; }
  .sk-k .w .v { color:#b45309; }
  .sk-tabs { display:flex; gap:4px; background:var(--soft); border:1px solid var(--line); border-radius:10px; padding:3px; width:max-content; max-width:100%; flex-wrap:wrap; margin-bottom:14px; }
  .sk-tabs button { border:0; background:none; padding:6px 12px; border-radius:8px; font:inherit; font-size:13.5px; cursor:pointer; color:var(--muted); min-height:36px; }
  .sk-tabs button[aria-selected="true"] { background:var(--panel); color:var(--ink); font-weight:700; box-shadow:0 1px 2px rgba(0,0,0,.08); }
  .sk-bar { display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-bottom:12px; }
  .sk-bar label { display:grid; gap:3px; font-size:11px; color:var(--muted); font-weight:700; text-transform:uppercase; }
  .sk-2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr)); gap:14px; }
  .sk-row { display:grid; grid-template-columns:minmax(0,12em) minmax(0,1fr) 7.5em; gap:8px; align-items:center; font-size:13px; padding:4px 0; border-bottom:1px solid var(--line); }
  .sk-row button { border:0; background:none; padding:0; font:inherit; color:inherit; text-align:left; cursor:pointer; text-decoration:underline; text-decoration-color:var(--line); }
  .sk-row i { display:block; height:11px; border-radius:3px; background:#0f766e; } .sk-row.c i { background:#b45309; }
  .sk-row .v { text-align:right; font-variant-numeric:tabular-nums; }
  .sk-wrap { overflow-x:auto; } table.sk-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.sk-t th, table.sk-t td { padding:6px 8px; border-bottom:1px solid var(--line); text-align:left; vertical-align:top; }
  table.sk-t th { font-size:11px; color:var(--muted); text-transform:uppercase; } table.sk-t td.n, table.sk-t th.n { text-align:right; font-variant-numeric:tabular-nums; }
  .sk-chip { display:inline-block; font-size:11px; font-weight:700; padding:2px 8px; border-radius:20px; background:var(--soft); }
  .sk-chip.r { background:#fdecea; color:#b91c1c; } .sk-chip.g { background:#e7f6ec; color:#15803d; } .sk-chip.a { background:#fff3e0; color:#b45309; }
  .sk-ev { width:100%; height:200px; display:block; }
  .sk-ord, .sk-in { border:0; background:none; padding:0; font:inherit; color:inherit; cursor:pointer; text-align:left; } .sk-ord { text-transform:uppercase; font-weight:700; font-size:11px; } .sk-in { text-decoration:underline; text-decoration-color:var(--line); }
  .sk-drop { border:2px dashed var(--line); border-radius:12px; padding:22px; text-align:center; background:var(--panel); cursor:pointer; display:block; }
  @media (max-width:600px) { .sk-row { grid-template-columns:minmax(0,9em) minmax(0,1fr) 6.5em; } }
  `;
  document.head.appendChild(s);
}

async function todo(q) { const out = []; for (let f = 0; ; f += 1000) { const { data, error } = await q().range(f, f + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) break; } return out; }
const bars = (rows, max, onclick) => rows.map(([l, v, c, id]) => `<div class="sk-row ${c ? 'c' : ''}">${id != null && onclick ? `<button data-sk-local="${esc(id)}">${esc(l)}</button>` : `<span>${esc(l)}</span>`}<i style="width:${Math.max(1, Math.abs(v) / (max || 1) * 100)}%"></i><span class="v">${eur(v)}</span></div>`).join('');

/* ---------- datos comunes ---------- */
async function base() {
  const co = EMPRESA();
  const [locs, cg] = await Promise.all([
    todo(() => C.sb.from('locales').select('id,nombre,marca,estado,responsable,responsable_email,propio,zona,provincia').eq('company_id', co).order('id')),
    C.sb.from('stock_cargas').select('id,fecha,created_at,completa,n_items,n_movs,sin_local,fuente,archivo').eq('company_id', co).eq('completa', true).order('fecha', { ascending: false }).limit(1),
  ]);
  const ult = (cg.data || [])[0] || null;
  const L = new Map(locs.map((l) => [l.id, l]));
  // Cada sistema (Maxneo y Dunasoft «DN …») trae su foto en días distintos: de cada uno, su último día cargado.
  const dia0 = ult ? await todo(() => C.sb.from('stock_dia').select('fecha,almacen,local_id,referencias,unidades,valor').eq('company_id', co).gte('fecha', menosDias(ult.fecha, 10)).order('id')) : [];
  const sis = (r) => (r.almacen || '').startsWith('DN ') ? 'dn' : 'mx';
  const ultDe = {}; dia0.forEach((r) => { if (!ultDe[sis(r)] || r.fecha > ultDe[sis(r)]) ultDe[sis(r)] = r.fecha; });
  const dia = dia0.filter((r) => r.fecha === ultDe[sis(r)]);
  const cerrado = (id) => (L.get(id)?.estado || '') === 'cerrado';
  const amDe = (id) => L.get(id)?.responsable || 'Sin área manager';
  const nombreDe = (r) => L.get(r.local_id)?.nombre || r.almacen;
  return { co, L, ult, dia, cerrado, amDe, nombreDe };
}

/* ---------- pantalla principal ---------- */
export async function renderDashboard(el, sid, ctx) {
  C = ctx || C; css();
  el.innerHTML = `<div class="page">${C.headHtml('Stock de salones', '')}<div class="card"><div class="empty">Cargando el stock…</div></div></div>`;
  let B;
  try { B = await base(); } catch (e) { el.innerHTML = `<div class="page">${C.headHtml('Stock de salones', '')}<div class="card"><h3>No se ha podido leer el stock</h3><p class="sub">${esc(e.message || String(e))}</p></div></div>`; return; }
  if (!B.ult) {
    el.innerHTML = `<div class="page">${C.headHtml('Stock de salones', '')}<div class="card"><h3>Aún no hay stock cargado</h3><p class="sub">${isAdmin() ? 'Llega solo cada noche en el correo de Maxneo; también puedes subir el Excel en Red › Carga del stock.' : 'En cuanto Jaime active el stock, aquí verás el de tus salones.'}</p></div></div>`;
    return;
  }
  const st = (C.S.skTab ||= 'red');
  const tabs = [['red', 'Red'], ['buscar', '¿Dónde está?'], ['salon', 'Salón'], ['alertas', 'Alertas']];
  el.innerHTML = `<div class="page">${C.headHtml('Stock de salones', `Foto del ${C.fmtD(B.ult.fecha)} · Maxneo`, isAdmin() ? '<button class="btn" id="sk-gocarga">Carga del stock</button>' : '')}
    <div class="sk-tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" data-sk-tab="${k}" aria-selected="${st === k}">${t}</button>`).join('')}</div>
    <div id="sk-body"><div class="card"><div class="empty">Cargando…</div></div></div></div>`;
  C.bindMenu?.(el);
  const g = el.querySelector('#sk-gocarga'); if (g) g.onclick = () => { location.hash = 'stockcarga-agenda'; };
  el.querySelectorAll('[data-sk-tab]').forEach((b) => b.onclick = () => { C.S.skTab = b.dataset.skTab; renderDashboard(el, sid, C); });
  const body = el.querySelector('#sk-body');
  const irSalon = (id) => { C.S.skTab = 'salon'; C.S.skLocal = Number(id); C.S.skDr = null; if (C.S.skAm && B.amDe(Number(id)) !== C.S.skAm) C.S.skAm = ''; renderDashboard(el, sid, C); };
  try {
    if (st === 'red') await tabRed(body, B, irSalon);
    else if (st === 'buscar') await tabBuscar(body, B);
    else if (st === 'salon') await tabSalon(body, B);
    else await tabAlertas(body, B, irSalon);
  } catch (e) { body.innerHTML = `<div class="card"><h3>No se ha podido leer</h3><p class="sub">${esc(e.message || String(e))}</p></div>`; }
  body.querySelectorAll('[data-sk-local]').forEach((b) => b.onclick = () => irSalon(b.dataset.skLocal));
}

async function resumenMovs(desde, hasta) {
  const { data, error } = await C.sb.rpc('stock_movs_resumen', { p_desde: desde, p_hasta: hasta });
  if (error) throw error; return data || [];
}

async function tabRed(body, B, irSalon) {
  const ams0 = [...new Set(B.dia.map((r) => B.amDe(r.local_id)))];
  if (!isAdmin() && ams0.length === 1) C.S.skAm = ams0[0];
  const am = ams0.includes(C.S.skAm) ? C.S.skAm : ''; C.S.skAm = am;
  const deAm = (id) => !am || B.amDe(id) === am;
  const filas = B.dia.filter((r) => deAm(r.local_id));
  const tot = filas.reduce((a, r) => a + Number(r.valor || 0), 0);
  const enCerrados = filas.filter((r) => B.cerrado(r.local_id)).reduce((a, r) => a + Number(r.valor || 0), 0);
  const hasta = B.ult.fecha, desde = hasta.slice(0, 8) + '01';
  const mvTodo = (await resumenMovs(desde, hasta)).filter((m) => !B.cerrado(m.local_id));
  const mv = mvTodo.filter((m) => deAm(m.local_id));
  const g = {}; mv.forEach((m) => { g[m.grupo] = (g[m.grupo] || 0) + Number(m.coste || 0); });
  // Acumulados por área manager y por salón (valor en stock y movimientos del mes a coste, salidas en positivo).
  const nuevo = (nombre) => ({ nombre, salones: new Set(), valor: 0, venta: 0, consumo: 0, merma: 0 });
  const porAm = new Map(), porSal = new Map();
  const tomar = (m, k, f) => { if (!m.has(k)) m.set(k, f()); return m.get(k); };
  B.dia.forEach((r) => {
    const a = tomar(porAm, B.amDe(r.local_id), () => nuevo(B.amDe(r.local_id))); a.valor += Number(r.valor || 0); a.salones.add(r.local_id || r.almacen);
    if (deAm(r.local_id)) { const s = tomar(porSal, r.local_id || r.almacen, () => ({ ...nuevo(B.nombreDe(r)), id: r.local_id })); s.valor += Number(r.valor || 0); }
  });
  const sumar = (o, m) => { const c = -Number(m.coste || 0); if (m.grupo === 'venta') o.venta += c; else if (m.grupo === 'consumo') o.consumo += c; else if (m.grupo === 'merma' || m.grupo === 'ajuste') o.merma += c; };
  mvTodo.forEach((m) => { const a = porAm.get(B.amDe(m.local_id)); if (a) sumar(a, m); if (deAm(m.local_id)) { const s = porSal.get(m.local_id); if (s) sumar(s, m); } });
  const totRed = [...porAm.values()].reduce((a, o) => a + o.valor, 0);
  const consumo = -(g.consumo || 0), venta = -(g.venta || 0), merma = -(g.merma || 0), ajuste = -(g.ajuste || 0);
  const celdas = (o, base) => `<td class="n">${eur(o.valor)}</td><td class="n">${base ? nf(o.valor / base * 100, 1) + ' %' : '—'}</td><td class="n">${eur(o.venta)}</td><td class="n">${eur(o.consumo)}</td><td class="n">${o.merma > 0 ? `<span style="color:#b45309">${eur(o.merma)}</span>` : eur(o.merma)}</td>`;
  const cab = '<th class="n">Valor en stock</th><th class="n">% del stock</th><th class="n">Coste vendido (mes)</th><th class="n">Consumo interno (mes)</th><th class="n">Mermas y ajustes (mes)</th>';
  const amsArr = [...porAm.values()].sort((a, b) => b.valor - a.valor);
  const salArr = [...porSal.values()].sort((a, b) => b.valor - a.valor);
  const puedeRed = isAdmin() || ams0.length > 1;
  body.innerHTML = `
    ${puedeRed ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">${am ? '<button class="btn" data-sk-red>‹ Volver</button>' : ''}
      <span class="sub">${am ? `<button class="sk-in" data-sk-red>Toda la red propia</button> › <b>${esc(am)}</b>` : '<b>Toda la red propia</b>'}</span></div>` : ''}
    <div class="sk-k">
      <div><div class="t">Valor en stock</div><div class="v">${eur(tot)}</div><div class="s">${nf(filas.length)} almacenes con stock</div></div>
      <div><div class="t">Coste vendido (mes)</div><div class="v">${eur(venta)}</div><div class="s">Desde el día 1 hasta el ${C.fmtD(hasta)}</div></div>
      <div><div class="t">Consumo interno (mes)</div><div class="v">${eur(consumo)}</div><div class="s">Producto técnico en servicios</div></div>
      <div class="${merma + Math.max(ajuste, 0) > 0 ? 'w' : ''}"><div class="t">Mermas y ajustes (mes)</div><div class="v">${eur(merma + ajuste)}</div><div class="s">Robo, rotura, caducado y ajustes netos</div></div>
      ${enCerrados > 0 ? `<div class="w"><div class="t">En salones cerrados</div><div class="v">${eur(enCerrados)}</div><div class="s">Producto a recoger</div></div>` : ''}
    </div>
    ${!am && puedeRed ? `<div class="card" style="margin-bottom:14px"><h3>Por área manager</h3><p class="sub">Pulsa una para entrar en sus salones.</p><div class="sk-wrap"><table class="sk-t"><thead><tr><th>Área manager</th><th class="n">Salones</th>${cab}</tr></thead><tbody>
      ${amsArr.map((o) => `<tr><td><button class="sk-in" data-sk-am="${esc(o.nombre)}">${esc(o.nombre)}</button></td><td class="n">${nf(o.salones.size)}</td>${celdas(o, totRed)}</tr>`).join('')}</tbody></table></div></div>` : ''}
    <div class="card" style="margin-bottom:14px"><h3>${am ? 'Sus salones' : 'Directamente al salón'}</h3><p class="sub">Pulsa un salón para ver su stock por familias hasta cada producto.</p><div class="sk-wrap" style="max-height:620px;overflow:auto"><table class="sk-t"><thead><tr><th>Salón</th><th>Marca</th>${am ? '' : '<th>Área manager</th>'}${cab}</tr></thead><tbody>
      ${salArr.map((o) => `<tr><td>${o.id ? `<button class="sk-in" data-sk-local="${o.id}">${esc(o.nombre)}</button>` : esc(o.nombre)}${o.id && B.cerrado(o.id) ? ' <span class="sk-chip r">cerrado: recoger</span>' : ''}</td><td>${esc(B.L.get(o.id)?.marca || '')}</td>${am ? '' : `<td>${esc(B.amDe(o.id))}</td>`}${celdas(o, tot)}</tr>`).join('')}</tbody></table></div></div>
    <div class="card"><h3>Movimientos del mes a coste</h3><p class="sub">Sin los salones cerrados. Salidas en positivo.</p>
      ${bars(Object.entries(g).filter(([k]) => k !== 'reserva').map(([k, v]) => [GRUPOS[k] || k, -v, k === 'merma' || k === 'ajuste']).sort((a, b) => b[1] - a[1]), Math.max(...Object.values(g).map((v) => Math.abs(v)), 1))}
      <p class="sub" style="margin-top:8px">Consumo interno sobre coste vendido: ${venta ? nf(consumo / venta * 100, 0) + ' %' : '—'}</p></div>`;
  const re = () => tabRed(body, B, irSalon).then(() => body.querySelectorAll('[data-sk-local]').forEach((b) => b.onclick = () => irSalon(b.dataset.skLocal)));
  body.querySelectorAll('[data-sk-am]').forEach((b) => b.onclick = () => { C.S.skAm = b.dataset.skAm; re(); body.scrollIntoView({ block: 'start' }); });
  body.querySelectorAll('[data-sk-red]').forEach((b) => b.onclick = () => { C.S.skAm = ''; re(); });
}

async function tabBuscar(body, B) {
  const q = C.S.skQ || '';
  // Filtros por salón: área manager, zona, provincia y marca (de la ficha del local). Empieza con el AM elegido en Red.
  const F = (C.S.skF ||= { am: C.S.skAm || '', zona: '', prov: '', marca: '' });
  const loc = (id) => B.L.get(id) || {};
  const val = { am: (id) => B.amDe(id), zona: (id) => loc(id).zona || 'Sin zona', prov: (id) => loc(id).provincia || 'Sin provincia', marca: (id) => loc(id).marca || 'Sin marca' };
  const NOMF = { am: 'Área manager', zona: 'Zona', prov: 'Provincia', marca: 'Marca' };
  const ids = [...new Set(B.dia.map((r) => r.local_id))];
  const opciones = (k) => [...new Set(ids.map((id) => val[k](id)))].sort((x, y) => x.localeCompare(y));
  const pasa = (id) => Object.keys(val).every((k) => !F[k] || val[k](id) === F[k]);
  const sel = (k) => `<label>${NOMF[k]}<select data-skf="${k}"><option value="">Todas</option>${opciones(k).map((o) => `<option ${o === F[k] ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  const verFiltros = isAdmin() || opciones('am').length > 1;
  body.innerHTML = `<div class="sk-bar"><label style="flex:1;min-width:220px">Producto, marca o referencia<input id="sk-q" value="${esc(q)}" placeholder="Por ejemplo: GHD plancha" style="width:100%"></label>
    ${verFiltros ? sel('am') : ''}${sel('zona')}${sel('prov')}${sel('marca')}
    ${Object.values(F).some(Boolean) ? '<button class="btn" id="sk-fx">Quitar filtros</button>' : ''}</div><div id="sk-res"></div>`;
  const inp = body.querySelector('#sk-q'), res = body.querySelector('#sk-res');
  body.querySelectorAll('[data-skf]').forEach((s) => s.onchange = () => { F[s.dataset.skf] = s.value; tabBuscar(body, B); });
  const fx = body.querySelector('#sk-fx'); if (fx) fx.onclick = () => { C.S.skF = { am: '', zona: '', prov: '', marca: '' }; tabBuscar(body, B); };
  let t;
  const buscar = async () => {
    const v = inp.value.trim(); C.S.skQ = v;
    if (v.length < 3) { res.innerHTML = '<div class="card"><div class="empty">Escribe al menos 3 letras. Busca en todos los salones que puedes ver.</div></div>'; return; }
    res.innerHTML = '<div class="card"><div class="empty">Buscando…</div></div>';
    let qy = C.sb.from('stock_actual').select('almacen,local_id,producto,cantidad,maximo,valor,ult_venta').eq('company_id', B.co).gt('cantidad', 0);
    v.split(/\s+/).filter(Boolean).slice(0, 5).forEach((w) => { qy = qy.ilike('producto', `%${w.replace(/[%_,()]/g, '')}%`); });
    const { data, error } = await qy.order('cantidad', { ascending: false }).limit(3000);
    if (error) { res.innerHTML = `<div class="card"><p class="sub">${esc(error.message)}</p></div>`; return; }
    const rows = (data || []).filter((r) => pasa(r.local_id));
    if (!rows.length) { res.innerHTML = `<div class="card"><div class="empty">Ningún salón${Object.values(F).some(Boolean) ? ' de este filtro' : ''} tiene stock de eso.</div></div>`; return; }
    const prods = {}; rows.forEach((r) => { (prods[r.producto] ||= []).push(r); });
    const lista = Object.entries(prods).map(([p, rs]) => [p, rs, rs.reduce((a, r) => a + Number(r.cantidad), 0)]).sort((a, b) => b[2] - a[2]);
    const totU = rows.reduce((a, r) => a + Number(r.cantidad), 0), totV = rows.reduce((a, r) => a + Number(r.valor || 0), 0);
    // Reparto de lo encontrado por área manager y por zona; pulsar una fila filtra.
    const reparto = (k) => { const g = {}; rows.forEach((r) => { const x = val[k](r.local_id); const o = (g[x] ||= { u: 0, v: 0, s: new Set() }); o.u += Number(r.cantidad); o.v += Number(r.valor || 0); o.s.add(r.local_id || r.almacen); });
      return `<div class="card"><h3>Por ${NOMF[k].toLowerCase()}</h3><div class="sk-wrap"><table class="sk-t"><thead><tr><th>${NOMF[k]}</th><th class="n">Salones</th><th class="n">Uds</th><th class="n">Valor</th></tr></thead><tbody>
        ${Object.entries(g).sort((a, b) => b[1].u - a[1].u).map(([x, o]) => `<tr><td>${F[k] ? esc(x) : `<button class="sk-in" data-skrep="${k}" data-v="${esc(x)}">${esc(x)}</button>`}</td><td class="n">${nf(o.s.size)}</td><td class="n">${nf(o.u)}</td><td class="n">${eur(o.v)}</td></tr>`).join('')}</tbody></table></div></div>`; };
    res.innerHTML = `<div class="sk-k"><div><div class="t">Unidades</div><div class="v">${nf(totU)}</div><div class="s">${nf(lista.length)} referencias</div></div>
      <div><div class="t">Salones</div><div class="v">${nf(new Set(rows.map((r) => r.almacen)).size)}</div></div><div><div class="t">Valor a coste</div><div class="v">${eur(totV)}</div></div></div>
      <div class="sk-2" style="margin-bottom:14px">${verFiltros && !F.am ? reparto('am') : ''}${!F.zona ? reparto('zona') : ''}</div>
      ${lista.slice(0, 40).map(([p, rs, u]) => {
        const sobra = rs.filter((r) => Number(r.maximo) > 0 && Number(r.cantidad) > 2 * Number(r.maximo));
        return `<div class="card"><h3>${esc(p)} · ${nf(u)} uds</h3><div class="sk-wrap"><table class="sk-t"><thead><tr><th>Salón</th><th>Área manager</th><th>Zona</th><th class="n">Uds</th><th class="n">Máx.</th><th>Última venta</th><th>Lectura</th></tr></thead><tbody>
        ${rs.sort((a, b) => b.cantidad - a.cantidad).map((r) => { const c = Number(r.cantidad), m = Number(r.maximo || 0); const ce = B.cerrado(r.local_id);
          return `<tr><td>${esc(B.nombreDe(r))}</td><td>${esc(B.amDe(r.local_id))}</td><td>${esc(val.zona(r.local_id))}</td><td class="n">${nf(c)}</td><td class="n">${m ? nf(m) : '—'}</td><td>${r.ult_venta ? C.fmtD(r.ult_venta) : '—'}</td><td>${ce ? '<span class="sk-chip r">salón cerrado: recoger</span>' : m && c > 2 * m ? `<span class="sk-chip a">sobran ${nf(c - m)}</span>` : '<span class="sk-chip g">bien</span>'}</td></tr>`; }).join('')}
        </tbody></table></div>${sobra.length ? `<p class="sub" style="margin-top:6px">Se puede mover a salones de la misma área manager que estén a cero o devolver al almacén central. El traspaso se hace en Maxneo.</p>` : ''}</div>`; }).join('')}
      ${lista.length > 40 ? `<p class="sub">Hay ${lista.length - 40} referencias más: afina la búsqueda.</p>` : ''}`;
    res.querySelectorAll('[data-skrep]').forEach((b) => b.onclick = () => { F[b.dataset.skrep] = b.dataset.v; tabBuscar(body, B); });
  };
  inp.oninput = () => { clearTimeout(t); t = setTimeout(buscar, 350); };
  buscar();
}

async function tabSalon(body, B) {
  const conStock = [...new Map(B.dia.filter((r) => r.local_id && (!C.S.skAm || B.amDe(r.local_id) === C.S.skAm)).map((r) => [r.local_id, r])).values()].sort((a, b) => B.nombreDe(a).localeCompare(B.nombreDe(b)));
  if (!conStock.length) { body.innerHTML = '<div class="card"><div class="empty">Ningún salón tuyo tiene stock cargado.</div></div>'; return; }
  const id = conStock.some((r) => r.local_id === C.S.skLocal) ? C.S.skLocal : conStock[0].local_id; C.S.skLocal = id;
  const hasta = B.ult.fecha, desde = hasta.slice(0, 8) + '01';
  const [ev, mv, raros, top] = await Promise.all([
    todo(() => C.sb.from('stock_dia').select('fecha,valor,unidades').eq('company_id', B.co).eq('local_id', id).gte('fecha', menosDias(hasta, 120)).order('fecha')),
    resumenMovs(desde, hasta),
    C.sb.from('stock_movs').select('fecha,producto,tipo,grupo,cantidad,coste_total,usuario').eq('company_id', B.co).eq('local_id', id).in('grupo', ['merma', 'ajuste']).gte('fecha', menosDias(hasta, 60)).order('fecha', { ascending: false }).limit(60),
    todo(() => C.sb.from('stock_actual_cat').select('producto,cantidad,valor,maximo,ult_venta,marca,familia,subfamilia').eq('company_id', B.co).eq('local_id', id).order('producto'))
      .catch(() => todo(() => C.sb.from('stock_actual').select('producto,cantidad,valor,maximo,ult_venta').eq('company_id', B.co).eq('local_id', id).order('producto'))),
  ]);
  const hoy = B.dia.filter((r) => r.local_id === id).reduce((a, r) => a + Number(r.valor || 0), 0);
  const m = mv.filter((x) => x.local_id === id); const g = {}; m.forEach((x) => { g[x.grupo] = (g[x.grupo] || 0) + Number(x.coste || 0); });
  const items = top || []; const limite = menosDias(hasta, 180);
  const muerto = items.filter((r) => !r.ult_venta || r.ult_venta < limite); const vMuerto = muerto.reduce((a, r) => a + Number(r.valor || 0), 0);
  body.innerHTML = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><button class="btn" data-sk-volver>‹ Volver</button><span class="sub">${isAdmin() || new Set(B.dia.map((r) => B.amDe(r.local_id))).size > 1 ? '<button class="sk-in" data-sk-ir="">Toda la red propia</button>' : 'Mis salones'}${C.S.skAm ? ` › <button class="sk-in" data-sk-ir="${esc(C.S.skAm)}">${esc(C.S.skAm)}</button>` : ''} › <b>${esc(B.nombreDe({ local_id: id }))}</b></span></div><div class="sk-bar"><label>Salón<select id="sk-sal">${conStock.map((r) => `<option value="${r.local_id}" ${r.local_id === id ? 'selected' : ''}>${esc(B.nombreDe(r))}</option>`).join('')}</select></label>${B.cerrado(id) ? '<span class="sk-chip r">Salón cerrado: lo que se ve en Maxneo son pruebas</span>' : ''}</div>
    <div class="sk-k"><div><div class="t">Valor en stock</div><div class="v">${eur(hoy)}</div><div class="s">${C.fmtD(hasta)}</div></div>
      <div><div class="t">Coste vendido (mes)</div><div class="v">${eur(-(g.venta || 0))}</div></div>
      <div><div class="t">Consumo interno (mes)</div><div class="v">${eur(-(g.consumo || 0))}</div></div>
      <div class="${(g.merma || 0) < 0 ? 'w' : ''}"><div class="t">Mermas (mes)</div><div class="v">${eur(-(g.merma || 0))}</div></div>
      <div class="${vMuerto > 0 ? 'w' : ''}"><div class="t">Sin vender en 6 meses</div><div class="v">${eur(vMuerto)}</div><div class="s">${nf(muerto.length)} de ${nf(items.length)} referencias</div></div></div>
    <div class="card" id="sk-drill" style="margin-bottom:14px"></div>
    <div class="sk-2"><div class="card"><h3>Evolución del valor en stock</h3>${ev.length > 1 ? '<svg class="sk-ev" id="sk-ev" role="img" aria-label="Evolución del valor en stock"></svg>' : '<p class="sub">La evolución aparece a partir del segundo día de carga.</p>'}</div>
      <div class="card"><h3>Movimientos del mes por tipo</h3>${m.length ? `<div class="sk-wrap"><table class="sk-t"><thead><tr><th>Tipo</th><th class="n">Movs.</th><th class="n">Uds</th><th class="n">Coste</th></tr></thead><tbody>${m.sort((a, b) => Math.abs(b.coste) - Math.abs(a.coste)).map((x) => `<tr><td>${esc(x.tipo)}</td><td class="n">${nf(x.movimientos)}</td><td class="n">${nf(x.unidades)}</td><td class="n">${eur(x.coste)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">Sin movimientos este mes.</p>'}</div></div>
    <div class="card" style="margin-top:14px"><h3>Mermas y ajustes de los últimos 60 días</h3>${(raros.data || []).length ? `<div class="sk-wrap"><table class="sk-t"><thead><tr><th>Fecha</th><th>Producto</th><th>Movimiento</th><th class="n">Uds</th><th class="n">Coste</th><th>Quién</th></tr></thead><tbody>${raros.data.map((r) => `<tr><td>${C.fmtD(r.fecha.slice(0, 10))}</td><td>${esc(r.producto || '')}</td><td><span class="sk-chip ${r.grupo === 'merma' || Math.abs(r.coste_total || 0) >= AJUSTE_GRANDE ? 'r' : ''}">${esc(r.tipo)}</span></td><td class="n">${nf(r.cantidad)}</td><td class="n">${eur(r.coste_total)}</td><td>${esc(r.usuario || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">Ninguna.</p>'}</div>`;
  const aRed = (a) => { C.S.skAm = a; C.S.skTab = 'red'; C.S.skDr = null; document.querySelector('[data-sk-tab="red"]')?.click(); };
  body.querySelector('[data-sk-volver]').onclick = () => aRed(C.S.skAm || '');
  body.querySelectorAll('[data-sk-ir]').forEach((b) => b.onclick = () => aRed(b.dataset.skIr));
  body.querySelector('#sk-sal').onchange = (e) => { C.S.skLocal = Number(e.target.value); C.S.skDr = null; tabSalon(body, B); };
  drill(body.querySelector('#sk-drill'), items, limite, B, id);
  const svg = body.querySelector('#sk-ev');
  if (svg) {
    const draw = () => {
      const w = svg.clientWidth || 500, h = 200; if (!w) return;
      const v = ev.map((x) => Number(x.valor || 0)); const mn = Math.min(...v) * 0.95, mx = Math.max(...v) * 1.03 || 1;
      const X = (i) => 8 + i * (w - 16) / Math.max(ev.length - 1, 1), Y = (y) => h - 22 - (y - mn) / ((mx - mn) || 1) * (h - 40);
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.innerHTML = `<polyline fill="none" stroke="#0f766e" stroke-width="2.5" points="${v.map((y, i) => X(i) + ',' + Y(y)).join(' ')}"/>
        <text x="8" y="${h - 4}" font-size="12" fill="currentColor" opacity=".6">${esc(C.fmtD(ev[0].fecha))}</text>
        <text x="${w - 8}" y="${h - 4}" font-size="12" fill="currentColor" opacity=".6" text-anchor="end">${esc(eur(v[v.length - 1]))}</text>`;
    };
    new ResizeObserver(draw).observe(svg); draw();
  }
}

/* Stock del salón por familia → subfamilia → referencia (o por marca → familia → referencia) → ficha del producto.
   Ruta arriba, Volver y columnas ordenables, como el Dashboard de salones. */
function drill(box, items, limite, B, localId) {
  const D = (C.S.skDr ||= { agr: 'familia', path: [], ord: 'valor', dir: -1, prod: null, q: '' });
  const re = () => drill(box, items, limite, B, localId);
  if (D.prod) { fichaProducto(box, D, B, localId, re); return; }
  const niveles = D.agr === 'marca' ? ['marca', 'familia', 'producto'] : ['familia', 'subfamilia', 'producto'];
  const NOM = { familia: 'Familia', subfamilia: 'Subfamilia', marca: 'Marca', producto: 'Referencia' };
  const val = (r, k) => r[k] || 'Sin ' + k;
  const sinAc = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const palabras = sinAc(D.q).split(/\s+/).filter(Boolean);
  const rows = palabras.length
    ? items.filter((r) => { const t = sinAc([r.producto, r.marca, r.familia, r.subfamilia].join(' ')); return palabras.every((w) => t.includes(w)); })
    : items.filter((r) => D.path.every((v, i) => val(r, niveles[i]) === v));
  const nivel = palabras.length ? 'producto' : niveles[Math.min(D.path.length, 2)];
  const total = rows.reduce((a, r) => a + Number(r.valor || 0), 0);
  const ordenar = (arr, key) => arr.sort((a, b) => { const x = a[key], y = b[key]; return (typeof x === 'string' || typeof y === 'string' ? String(x ?? '').localeCompare(String(y ?? '')) : (Number(x || 0) - Number(y || 0))) * D.dir; });
  const th = (key, txt, n) => `<th class="${n ? 'n' : ''}"><button class="sk-ord" data-ord="${key}">${txt}${D.ord === key ? (D.dir < 0 ? ' ▼' : ' ▲') : ''}</button></th>`;
  let tabla;
  if (nivel !== 'producto') {
    const g = new Map();
    for (const r of rows) { const k = val(r, nivel); const o = g.get(k) || { nombre: k, refs: 0, uds: 0, valor: 0, parado: 0 }; o.refs++; o.uds += Number(r.cantidad || 0); o.valor += Number(r.valor || 0); if (!r.ult_venta || r.ult_venta < limite) o.parado += Number(r.valor || 0); g.set(k, o); }
    const key = ['nombre', 'refs', 'uds', 'valor', 'parado'].includes(D.ord) ? D.ord : 'valor';
    const arr = ordenar([...g.values()], key);
    tabla = `<table class="sk-t"><thead><tr>${th('nombre', NOM[nivel])}${th('refs', 'Refs.', 1)}${th('uds', 'Uds', 1)}${th('valor', 'Valor', 1)}<th class="n">% valor</th>${th('parado', 'Sin vender 6 meses', 1)}</tr></thead><tbody>${arr.map((o) => `<tr><td><button class="sk-in" data-in="${esc(o.nombre)}">${esc(o.nombre)}</button></td><td class="n">${nf(o.refs)}</td><td class="n">${nf(o.uds)}</td><td class="n">${eur(o.valor)}</td><td class="n">${total ? nf(o.valor / total * 100, 1) + ' %' : '—'}</td><td class="n">${o.parado ? eur(o.parado) : '—'}</td></tr>`).join('')}</tbody></table>`;
  } else {
    const key = ['producto', 'marca', 'cantidad', 'maximo', 'valor', 'ult_venta'].includes(D.ord) ? D.ord : 'valor';
    const arr = ordenar(rows.slice(), key);
    tabla = `<table class="sk-t"><thead><tr>${th('producto', 'Referencia')}${th('marca', 'Marca')}${th('cantidad', 'Uds', 1)}${th('maximo', 'Máx.', 1)}${th('valor', 'Valor', 1)}${th('ult_venta', 'Última venta o consumo')}</tr></thead><tbody>${arr.map((r) => `<tr><td><button class="sk-in" data-prod="${esc(r.producto)}">${esc(r.producto)}</button></td><td>${esc(r.marca || '')}</td><td class="n">${nf(r.cantidad)}</td><td class="n">${r.maximo ? nf(r.maximo) : '—'}</td><td class="n">${eur(r.valor)}</td><td>${r.ult_venta ? C.fmtD(r.ult_venta) : '<span class="sk-chip a">nunca</span>'}${r.ult_venta && r.ult_venta < limite ? ' <span class="sk-chip a">parado</span>' : ''}</td></tr>`).join('')}</tbody></table>`;
  }
  const ruta = palabras.length ? ['Todo el stock', `Buscando «${D.q.trim()}»`] : ['Todo el stock', ...D.path];
  const sinCat = items.length && items.every((r) => !r.familia || r.familia === 'Sin familia');
  box.innerHTML = `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:space-between;margin-bottom:8px">
      <h3 style="margin:0">Stock por ${D.agr === 'marca' ? 'marca' : 'familia'}</h3>
      <div class="sk-tabs" style="margin:0"><button data-agr="familia" aria-selected="${D.agr === 'familia'}">Por familia</button><button data-agr="marca" aria-selected="${D.agr === 'marca'}">Por marca</button></div></div>
    <div style="margin-bottom:8px"><input type="search" id="sk-q" placeholder="Buscar referencia, marca o familia en este salón" value="${esc(D.q)}" aria-label="Buscar en el stock del salón" style="width:100%;max-width:460px"></div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">${D.path.length || palabras.length ? '<button class="btn" data-volver>‹ Volver</button>' : ''}
      <span class="sub">${ruta.map((t, i) => i < ruta.length - 1 ? `<button class="sk-in" data-nivel="${i}">${esc(t)}</button> › ` : `<b>${esc(t)}</b>`).join('')} · ${nf(rows.length)} referencias · ${eur(total)}</span></div>
    ${sinCat ? '<p class="sub">Aún no está cargado el catálogo de Maxneo (familias y marcas): llega con el correo de esta noche.</p>' : ''}
    <div class="sk-wrap">${rows.length ? tabla : '<p class="sub">Ninguna referencia de este salón coincide.</p>'}</div>`;
  box.querySelectorAll('[data-agr]').forEach((b) => b.onclick = () => { D.agr = b.dataset.agr; D.path = []; re(); });
  box.querySelectorAll('[data-in]').forEach((b) => b.onclick = () => { D.path.push(b.dataset.in); re(); });
  box.querySelectorAll('[data-prod]').forEach((b) => b.onclick = () => { D.prod = b.dataset.prod; re(); });
  box.querySelectorAll('[data-nivel]').forEach((b) => b.onclick = () => { D.q = ''; D.path = D.path.slice(0, Number(b.dataset.nivel)); re(); });
  const v = box.querySelector('[data-volver]'); if (v) v.onclick = () => { if (D.q.trim()) D.q = ''; else D.path.pop(); re(); };
  const qi = box.querySelector('#sk-q'); let tq;
  qi.oninput = () => { clearTimeout(tq); tq = setTimeout(() => { D.q = qi.value; D.foco = true; re(); }, 250); };
  if (D.foco) { D.foco = false; qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); return; }
  box.querySelectorAll('[data-ord]').forEach((b) => b.onclick = () => { const k = b.dataset.ord; if (D.ord === k) D.dir = -D.dir; else { D.ord = k; D.dir = ['nombre', 'producto', 'marca'].includes(k) ? 1 : -1; } re(); });
  box.scrollIntoView({ block: 'nearest' });
}

// Ficha de un producto: datos del catálogo de Maxneo, su stock en este salón y en el resto de la red, y sus movimientos.
async function fichaProducto(box, D, B, localId, volver) {
  const prod = D.prod;
  box.innerHTML = '<div class="empty">Cargando la ficha del producto…</div>';
  const [cat, red, mov] = await Promise.all([
    C.sb.from('maxneo_productos').select('*').eq('company_id', B.co).eq('producto', prod).maybeSingle(),
    C.sb.from('stock_actual').select('local_id,almacen,cantidad,valor,pmp,minimo,maximo,ult_mov,ult_venta').eq('company_id', B.co).eq('producto', prod).order('cantidad', { ascending: false }).limit(300),
    C.sb.from('stock_movs').select('fecha,almacen,local_id,tipo,grupo,cantidad,stock_despues,coste_total,usuario').eq('company_id', B.co).eq('producto', prod).order('fecha', { ascending: false }).limit(200),
  ]);
  const p = cat.data || {};
  const aqui = (red.data || []).find((r) => r.local_id === localId) || {};
  const otros = (red.data || []).filter((r) => r.local_id !== localId);
  const movsAqui = (mov.data || []).filter((m) => m.local_id === localId);
  const g = {}; movsAqui.forEach((m) => { g[m.grupo] = (g[m.grupo] || 0) + Number(m.cantidad || 0); });
  const dato = (t, v) => `<div><div class="t">${t}</div><div class="s" style="font-size:14px;color:var(--ink)">${v ? esc(v) : '—'}</div></div>`;
  box.innerHTML = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><button class="btn" data-volver>‹ Volver</button>
      <span class="sub">${['Todo el stock', ...D.path].map((t) => esc(t)).join(' › ')} › <b>${esc(prod)}</b></span></div>
    <h3>${esc(prod)}</h3>
    <div class="sk-k">${dato('Marca', p.marca)}${dato('Familia', p.familia)}${dato('Subfamilia', p.subfamilia)}${dato('Tipo', p.tipo)}${dato('Eje', p.eje)}${dato('Solución', p.solucion)}${dato('Tendencia', p.tendencia)}${dato('Tipo de cabello', p.tipo_cabello)}${dato('Código de barras', p.ean)}${dato('Id en el TPV', p.id_pos)}${dato('Precio de coste', p.coste != null ? eur(p.coste) : null)}</div>
    <div class="sk-k"><div><div class="t">Stock en este salón</div><div class="v">${nf(aqui.cantidad || 0)} uds</div><div class="s">${eur(aqui.valor || 0)} · mín. ${nf(aqui.minimo || 0)} / máx. ${nf(aqui.maximo || 0)}</div></div>
      <div><div class="t">Última venta o consumo</div><div class="v" style="font-size:17px">${aqui.ult_venta ? C.fmtD(aqui.ult_venta) : 'nunca'}</div></div>
      <div><div class="t">Vendido (movs. cargados)</div><div class="v">${nf(-(g.venta || 0))} uds</div></div>
      <div><div class="t">Consumo interno</div><div class="v">${nf(-(g.consumo || 0))} uds</div></div>
      <div class="${g.merma ? 'w' : ''}"><div class="t">Mermas</div><div class="v">${nf(-(g.merma || 0))} uds</div></div></div>
    <div class="sk-2"><div><h3>Dónde más hay en la red</h3>${otros.length ? `<div class="sk-wrap"><table class="sk-t"><thead><tr><th>Salón</th><th class="n">Uds</th><th class="n">Máx.</th><th>Última venta</th></tr></thead><tbody>${otros.slice(0, 40).map((r) => `<tr><td>${esc(B.nombreDe(r))}${B.cerrado(r.local_id) ? ' <span class="sk-chip r">cerrado: recoger</span>' : ''}</td><td class="n">${nf(r.cantidad)}</td><td class="n">${r.maximo ? nf(r.maximo) : '—'}</td><td>${r.ult_venta ? C.fmtD(r.ult_venta) : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">Ningún otro salón tuyo tiene este producto.</p>'}</div>
      <div><h3>Movimientos en este salón</h3>${movsAqui.length ? `<div class="sk-wrap"><table class="sk-t"><thead><tr><th>Fecha</th><th>Movimiento</th><th class="n">Uds</th><th class="n">Queda</th><th>Quién</th></tr></thead><tbody>${movsAqui.slice(0, 60).map((m) => `<tr><td>${C.fmtD(m.fecha.slice(0, 10))}</td><td>${esc(m.tipo)}</td><td class="n">${nf(m.cantidad)}</td><td class="n">${nf(m.stock_despues)}</td><td>${esc(m.usuario || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">Sin movimientos cargados todavía (se acumulan cada día desde el 18/12).</p>'}</div></div>`;
  box.querySelector('[data-volver]').onclick = () => { D.prod = null; volver(); };
  box.scrollIntoView({ block: 'nearest' });
}

async function tabAlertas(body, B, irSalon) {
  const hasta = B.ult.fecha, d7 = menosDias(hasta, 7);
  const [mov, sob] = await Promise.all([
    C.sb.from('stock_movs').select('fecha,almacen,local_id,producto,tipo,grupo,cantidad,coste_total,usuario').eq('company_id', B.co).in('grupo', ['merma', 'ajuste']).gte('fecha', d7).order('fecha', { ascending: false }).limit(1000),
    C.sb.from('stock_actual').select('almacen,local_id,producto,cantidad,maximo,valor').eq('company_id', B.co).gt('maximo', 0).gt('valor', 100).order('valor', { ascending: false }).limit(1000),
  ]);
  const cerr = B.dia.filter((r) => B.cerrado(r.local_id) && Number(r.valor) > 0);
  const sinLocal = B.dia.filter((r) => !r.local_id);
  const ms = (mov.data || []).filter((r) => !B.cerrado(r.local_id));
  const mermas = ms.filter((r) => r.grupo === 'merma');
  const ajustes = ms.filter((r) => r.grupo === 'ajuste' && Math.abs(Number(r.coste_total || 0)) >= AJUSTE_GRANDE);
  const sobre = (sob.data || []).filter((r) => !B.cerrado(r.local_id) && Number(r.cantidad) > 2 * Number(r.maximo));
  const tabla = (rs) => `<div class="sk-wrap"><table class="sk-t"><thead><tr><th>Fecha</th><th>Salón</th><th>Producto</th><th>Movimiento</th><th class="n">Uds</th><th class="n">Coste</th><th>Quién</th></tr></thead><tbody>${rs.slice(0, 80).map((r) => `<tr><td>${C.fmtD(r.fecha.slice(0, 10))}</td><td>${esc(B.nombreDe(r))}</td><td>${esc(r.producto || '')}</td><td>${esc(r.tipo)}</td><td class="n">${nf(r.cantidad)}</td><td class="n">${eur(r.coste_total)}</td><td>${esc(r.usuario || '')}</td></tr>`).join('')}</tbody></table></div>`;
  const card = (t, n, html, rojo) => `<div class="card" style="margin-bottom:12px"><h3>${rojo && n ? '<span class="sk-chip r">Atención</span> ' : ''}${esc(t)} (${nf(n)})</h3>${n ? html : '<p class="sub">Nada que señalar.</p>'}</div>`;
  body.innerHTML = `<p class="sub" style="margin-bottom:12px">Revisado con la foto del ${C.fmtD(hasta)} y los movimientos de los últimos 7 días. Los salones cerrados no cuentan en mermas ni ajustes.</p>
    ${card('Stock en salones cerrados', cerr.length, `<p class="sub">Producto a recoger y llevar al almacén central o a otro salón.</p>${bars(cerr.map((r) => [B.nombreDe(r), Number(r.valor), true, r.local_id]), Math.max(...cerr.map((r) => Number(r.valor)), 1), true)}`, true)}
    ${card('Robos, roturas, caducados y extraviados', mermas.length, tabla(mermas), true)}
    ${card(`Ajustes y correcciones de ${AJUSTE_GRANDE} € o más`, ajustes.length, tabla(ajustes), true)}
    ${card('Más del doble de su máximo', sobre.length, `<div class="sk-wrap"><table class="sk-t"><thead><tr><th>Salón</th><th>Producto</th><th class="n">Uds</th><th class="n">Máx.</th><th class="n">Valor</th></tr></thead><tbody>${sobre.slice(0, 80).map((r) => `<tr><td>${esc(B.nombreDe(r))}</td><td>${esc(r.producto)}</td><td class="n">${nf(r.cantidad)}</td><td class="n">${nf(r.maximo)}</td><td class="n">${eur(r.valor)}</td></tr>`).join('')}</tbody></table></div>`)}
    ${isAdmin() ? card('Almacenes de Maxneo sin local', sinLocal.length, `<p class="sub">Añade en la ficha del local el código «maxneo_almacen» con este nombre y se casará en la próxima carga.</p>${sinLocal.map((r) => `<div class="sub">${esc(r.almacen)} · ${eur(r.valor)}</div>`).join('')}`) : ''}`;
}

/* ---------- carga (solo admin) ---------- */
async function xlsxLib() {
  if (window.XLSX) return window.XLSX;
  await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar el lector de Excel')); document.head.appendChild(s); });
  return window.XLSX;
}

export async function renderCarga(el, sid, ctx) {
  C = ctx || C; css();
  if (!isAdmin()) { el.innerHTML = `<div class="page">${C.headHtml('Carga del stock', '')}<div class="card"><div class="empty">Solo Jaime carga el stock.</div></div></div>`; return; }
  const co = EMPRESA();
  const [cg, adj] = await Promise.all([
    C.sb.from('stock_cargas').select('*').eq('company_id', co).order('created_at', { ascending: false }).limit(10),
    C.sb.from('maxneo_adjuntos').select('id,nombre,tipo,fecha,estado,error,resultado,created_at').eq('company_id', co).order('created_at', { ascending: false }).limit(15),
  ]);
  const cargas = cg.data || [], adjs = adj.data || [];
  el.innerHTML = `<div class="page">${C.headHtml('Carga del stock', 'Cada noche llega solo en el correo de Maxneo (informe «Stock y movimientos día anterior»). Si un día falla, sube aquí ese Excel.', '<button class="btn" id="sk-godash">Ver el stock</button>')}
    <label class="sk-drop"><input type="file" id="sk-file" accept=".xlsx,.xls" hidden><b>Elegir el Excel de stock de Maxneo</b><br><span class="sub">Informe Jaime · Stock y movimientos día anterior</span></label>
    <div style="margin-top:10px"><button class="btn" id="sk-leer">Leer ahora el correo de Maxneo</button></div>
    <div id="sk-msg" style="margin-top:14px"></div>
    <div class="card" style="margin-top:14px"><h3>Correos de Maxneo recibidos</h3>${adjs.length ? adjs.map((a) => `<div class="sub">${esc(a.fecha || '')} · ${esc(a.nombre)} · ${esc(a.tipo)} · <b>${esc(a.estado)}</b>${a.error ? ' · ' + esc(a.error) : ''}${a.resultado?.items != null ? ` · ${nf(a.resultado.items)} artículos, ${nf(a.resultado.movs)} movimientos` : ''}</div>`).join('') : '<p class="sub">Todavía no ha llegado ninguno.</p>'}</div>
    ${cargas.length ? `<div class="card" style="margin-top:14px"><h3>Cargas</h3>${cargas.map((c) => `<div class="sub">${C.fmtD(c.fecha)} · ${esc(c.fuente)} · ${esc(c.archivo || '')} · ${nf(c.n_items || 0)} artículos · ${nf(c.n_movs || 0)} movimientos · ${c.sin_local ?? '—'} almacenes sin local${c.completa ? '' : ' · incompleta'}</div>`).join('')}</div>` : ''}
  </div>`;
  C.bindMenu?.(el);
  el.querySelector('#sk-godash').onclick = () => { location.hash = 'stock-agenda'; };
  const msg = el.querySelector('#sk-msg');
  el.querySelector('#sk-leer').onclick = async () => {
    msg.innerHTML = '<div class="card">Leyendo el correo…</div>';
    const { data, error } = await C.sb.functions.invoke('maxneo-correo', { body: { action: 'leer' } });
    if (error || data?.error) { msg.innerHTML = `<div class="card"><h3>No se ha podido leer</h3><p class="sub">${esc(data?.error || error.message)}</p></div>`; return; }
    C.toast?.(`Correos: ${data.correos} · adjuntos nuevos: ${data.adjuntos_nuevos} · cargas: ${data.cargas.length}`);
    renderCarga(el, sid, C);
  };
  el.querySelector('#sk-file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      msg.innerHTML = '<div class="card">Leyendo el Excel…</div>';
      const XLSX = await xlsxLib();
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
      const L = leerStockMaxneo(wb.SheetNames.map((n) => ({ nombre: n, filas: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }) })));
      if (!L.items.length && !L.movs.length) throw new Error('El Excel no trae stock ni movimientos' + (L.avisos.length ? ': ' + L.avisos.join('; ') : ''));
      const fecha = L.fecha || menosDias(hoyISO(), 1);
      const partes = []; const T = 2500;
      for (let i = 0; i < L.items.length; i += T) partes.push({ items: L.items.slice(i, i + T) });
      for (let i = 0; i < L.movs.length; i += T) partes.push({ movs: L.movs.slice(i, i + T) });
      let carga = null, r = null;
      for (let i = 0; i < partes.length; i++) {
        const { data, error } = await C.sb.rpc('stock_cargar', { p: { fuente: 'maxneo_excel', archivo: f.name, fecha, carga, final: i === partes.length - 1, ...partes[i] } });
        if (error) throw error; carga = data.carga; r = data;
        msg.innerHTML = `<div class="card">Guardando… parte ${i + 1} de ${partes.length}</div>`;
      }
      C.toast?.(`Stock cargado: ${nf(L.items.length)} artículos y ${nf(L.movs.length)} movimientos${r?.sin_local ? ` · ${r.sin_local} almacenes sin local` : ''}`);
      renderCarga(el, sid, C);
    } catch (err) { msg.innerHTML = `<div class="card"><h3>No se ha podido cargar</h3><p class="sub">${esc(err.message || String(err))}</p></div>`; }
  };
}
