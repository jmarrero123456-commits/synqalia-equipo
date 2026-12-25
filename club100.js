/* Synqalia · Franquicias · Club 100
   Acuerdos por los que se paga a franquiciados según lo que compran: asociados y condiciones, liquidación por trimestre y
   el 9+1 de Wella. Todo se calcula en la base de datos (club100_panel y club100_lineas); aquí solo se enseña y se decide.
   El administrador gestiona; un área manager ve a sus franquiciados. */

import * as RL from './red-lista.js?v=20261224fqc';
import { PROV, MARCAS, xlsxLib, mesDe } from './compras.js?v=20261224fqc';

let C;
const esc = (s) => C.esc(s);
const nf = (d) => new Intl.NumberFormat('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
const N0 = nf(0), N2 = nf(2);
const eur = (n) => (n == null ? '—' : N0.format(Math.round(+n)) + ' €');
const eur2 = (n) => (n == null ? '—' : N2.format(+n) + ' €');
const pct = (n) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 }).format(+n) + ' %';
const fd = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const leeNum = (v) => { const n = +String(v).replace(/[€%\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); return String(v).trim() && isFinite(n) && n >= 0 ? n : null; };
const CLASE = { '': '', tecnico: 'técnico', reventa: 'reventa' };
const ESTADO = { aprobado: ['Aprobado', 'warn'], factura: ['Factura recibida', 'warn'], financiero: ['En Financiero', 'warn'], pagado: ['Pagado', 'ok'] };
const MODO = { trimestral: 'cada trimestre', anual: 'al cerrar el año', no: 'sin extra' };
const TABS = [['asociados', 'Asociados'], ['liquidacion', 'Liquidación'], ['wella', '9+1 de Wella']];
const marcaTxt = (x) => { const m = x.marca ? MARCAS[x.proveedor]?.[x.marca] || x.marca : PROV[x.proveedor] || x.proveedor; return m + (x.clase ? ' ' + CLASE[x.clase] : ''); };
const pill = (c, t) => `<span class="c1-p ${c}">${esc(t)}</span>`;
const suma = (a, f) => a.reduce((t, x) => t + (+f(x) || 0), 0);

function css() {
  if (document.getElementById('c1-css')) return;
  const s = document.createElement('style'); s.id = 'c1-css';
  s.textContent = `.c1-p { display:inline-block; padding:1px 8px; border-radius:999px; font-size:12.5px; font-weight:600; background:var(--soft); color:var(--muted); white-space:nowrap; }
  .c1-p.ok { background:color-mix(in srgb,var(--ok) 13%,var(--panel)); color:var(--ok); } .c1-p.warn { background:color-mix(in srgb,var(--warn) 14%,var(--panel)); color:color-mix(in srgb,var(--warn) 82%,var(--ink)); } .c1-p.bad { background:color-mix(in srgb,var(--bad) 12%,var(--panel)); color:var(--bad); }
  .c1-t small { display:block; color:var(--muted); font-size:12px; } .c1-t tr.sub td { background:var(--soft); font-size:12.5px; } .c1-t tr[data-f] { cursor:pointer; } .c1-t tr[data-f]:hover td, .c1-t tr.sel td { background:var(--accent-soft); }
  .c1-t .input { width:120px; text-align:right; } .c1-f { display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-top:10px; } .c1-f .input { min-width:110px; } .c1-h { display:flex; gap:8px; justify-content:space-between; align-items:center; flex-wrap:wrap; }
  .c1-r { display:flex; justify-content:space-between; gap:12px; padding:6px 0; border-bottom:1px solid var(--line); }`;
  document.head.appendChild(s);
}
const f = (t, x) => `<label class="rl-f"><span>${t}</span>${x}</label>`;
const sel = (n, v, ops, at = '') => `<select class="input" name="${n}" ${at}>${ops.map(([k, t]) => `<option value="${esc(k)}" ${String(k) === String(v ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
const trims = (a) => [a - 1, a, a + 1].flatMap((y) => [1, 2, 3, 4].map((q) => [`${y}-${String(q * 3 - 2).padStart(2, '0')}-01`, `${q}T ${y}`]));

/* Un trimestre de un asociado: lo aprobado tal cual se congeló o, si no, el cálculo de hoy. total null = falta algún dato */
export function trimestre(a, q) {
  const l = a.liquidaciones.find((x) => x.trimestre === q);
  if (l) return { hecho: true, lineas: l.lineas, ajuste: +l.ajuste, total: +l.importe, listo: true, l };
  const lineas = a.lineas.filter((x) => x.trimestre === q); const aj = q === a.primero ? a.ajuste : 0;
  const bruto = suma(lineas, (x) => x.importe);
  return { hecho: false, lineas, ajuste: aj, bruto, total: Math.max(0, Math.round((bruto + (+aj || 0)) * 100) / 100), listo: !!lineas.length && lineas.every((x) => x.completo) && aj !== null && q === a.primero, espera: q > a.primero ? a.primero : 0 };
}
/* Conclusión de un asociado en el trimestre que se mira: qué falta para cobrar el extra o qué dato impide calcular */
export function conclusion(a, q) {
  const t = trimestre(a, q);
  if (!a.condiciones.some((k) => !k.hasta) && !a.lineas.length) return ['bad', 'Sin condiciones: añádelas para poder calcular'];
  if (!t.hecho && t.lineas.some((x) => x.dato === 'falta')) return ['warn', `Falta la compra de ${[...new Set(t.lineas.filter((x) => x.dato === 'falta').map(marcaTxt))].join(', ')}`];
  const ex = t.lineas.filter((x) => x.tipo === 'extra'); if (!ex.length) return ['', a.extra_modo === 'no' ? 'Solo cobra el porcentaje fijo' : 'Sin objetivo aprobado este trimestre'];
  const no = ex.filter((x) => +x.valor < +x.objetivo).sort((x, z) => (x.objetivo - x.valor) - (z.objetivo - z.valor))[0];
  if (!no) return ['ok', 'Cumple todos sus objetivos'];
  return ['warn', `Con ${eur(no.objetivo - no.valor)} más de ${marcaTxt(no)} cobra ${eur(no.objetivo * no.pct / 100)} de extra`];
}
/* «Free Qty» de Wella: por cliente y mes, tres columnas (Contractual, Promotional, Quantity). Los importes vienen en negativo */
export function leerFreeQty(A) {
  const top = A.findIndex((r) => (r || []).some((c) => /fiscal period hierarchy/i.test(String(c ?? ''))));
  const cab = A.findIndex((r) => (r || []).some((c) => /contractual free goods/i.test(String(c ?? ''))));
  if (top < 0 || cab < 0) throw new Error('No reconozco el fichero: tiene que ser el «Free Qty» mensual de Wella.');
  const cols = []; let mes = null;
  for (let j = 0; j < Math.max(A[top].length, A[cab].length); j++) {
    mes = mesDe(A[top][j]) || mes; const t = String(A[cab][j] ?? '');
    const k = /contractual/i.test(t) ? 'contractual' : /promotional/i.test(t) ? 'promocional' : /quantity/i.test(t) ? 'unidades' : null;
    if (mes && k) cols.push({ j, mes, k });
  }
  const m = new Map();
  for (const r of A.slice(cab + 1)) {
    const codigo = String(r?.[0] ?? '').trim(); if (!/^\d{8}$/.test(codigo)) continue;
    for (const c of cols) { const v = Math.abs(+r[c.j] || 0); if (!v) continue; const id = codigo + c.mes; const x = m.get(id) || m.set(id, { codigo, nombre: String(r[1] ?? '').trim(), mes: c.mes, contractual: 0, promocional: 0, unidades: 0 }).get(id); x[c.k] += v; }
  }
  return [...m.values()];
}

export async function renderClub(el, sid, ctx) {
  C = ctx; css(); RL.css();
  const hoy = new Date(); const F = (C.S.c1F ||= { tab: 'asociados', anio: hoy.getFullYear(), q: Math.floor(hoy.getMonth() / 3) + 1 });
  C.espera(el, `<div class="page">${C.headHtml('Club 100', 'Cargando…')}</div>`);
  const anio = F.anio; const { data: D, error } = await C.sb.rpc('club100_panel', { p_anio: anio });
  if (C.S.view?.kind !== 'club' || C.S.view.id !== sid || anio !== F.anio) return;
  if (error || !D) { el.innerHTML = `<div class="page">${C.headHtml('Club 100', '')}<div class="card"><h3>No se puede abrir el Club 100</h3><p class="sub">${esc(error?.message || '')}</p></div></div>`; return; }
  const adm = D.admin; const otra = () => renderClub(el, sid, C);
  const hace = async (fn, args, ok) => { const { error: e } = await C.sb.rpc(fn, args); if (e) { C.err(e); return false; } C.toast(ok); await otra(); return true; };
  const A = D.asociados.filter((a) => a.activo || a.liquidaciones.length);
  const wDe = (clave) => { const cs = new Set(D.wella.codigos.filter((x) => x.clave === clave).map((x) => x.codigo)); return D.wella.filas.filter((x) => cs.has(x.codigo)); };
  const qDe = (m) => Math.floor((+String(m).slice(5, 7) - 1) / 3) + 1;

  const draw = () => {
    const cuerpo = { asociados: vAsociados, liquidacion: vLiquidacion, wella: vWella }[F.tab]();
    el.innerHTML = `<div class="page">${C.headHtml('Club 100', `${A.length} ${A.length === 1 ? 'asociado' : 'asociados'} · importes sin IVA`)}
      <div class="rl-tabs" role="tablist">${TABS.map(([k, t]) => `<button role="tab" data-t="${k}" aria-selected="${F.tab === k}">${t}</button>`).join('')}</div>
      <div class="rl-bar">${f('Año', sel('anio', F.anio, [1, 0, -1, -2].map((i) => [hoy.getFullYear() + i, hoy.getFullYear() + i])))}${f('Trimestre', sel('q', F.q, [1, 2, 3, 4].map((q) => [q, `${q}T ${F.anio}`])))}${F.tab === 'wella' && adm ? '<label class="btn">Cargar fichero de Wella<input type="file" id="c1-w" accept=".xlsx,.xls" hidden></label>' : ''}</div>
      ${cuerpo}</div>`;
    C.bindMenu?.(el); ata();
  };

  /* ---------- asociados ---------- */
  function vAsociados() {
    const T = (a) => [1, 2, 3, 4].map((q) => trimestre(a, q)); const dev = (a) => suma(T(a), (t) => t.total); const pag = (a) => suma(a.liquidaciones.filter((l) => l.estado === 'pagado'), (l) => l.importe);
    const alta = adm ? `<details class="card" ${A.length ? '' : 'open'}><summary style="cursor:pointer;font-weight:700">Añadir un asociado</summary><form class="c1-f" id="c1-alta">${f('Franquiciado', sel('clave', '', [['', 'Elige…'], ...D.franquiciados.filter((x) => !D.asociados.some((a) => a.clave === x.clave && a.activo)).map((x) => [x.clave, x.nombre])], 'required'))}<button class="btn primary">Añadir</button></form></details>` : '';
    if (!A.length) return `<div class="card"><h3>${adm ? 'Todavía no hay asociados' : 'Ninguno de tus franquiciados está en el Club 100'}</h3>${adm ? '<p class="sub">Añade un franquiciado y después sus condiciones por marca.</p>' : ''}</div>${alta}`;
    const a = A.find((x) => x.clave === F.sel) || A[0];
    return `<div class="rl-kpis"><div><span>Devengado en ${F.anio}</span><b>${eur(suma(A, dev))}</b><small>con los datos cargados hasta hoy</small></div><div><span>Pagado</span><b>${eur(suma(A, pag))}</b></div><div><span>Pendiente de pagar</span><b>${eur(suma(A, (x) => dev(x) - pag(x)))}</b></div><div><span>${F.q}T ${F.anio}</span><b>${eur(suma(A, (x) => trimestre(x, F.q).total))}</b></div></div>
      <div class="lc-wrap"><table class="lc-t c1-t"><thead><tr><th>Asociado</th><th>Condiciones</th><th class="n">Compra ${F.anio}</th><th class="n">Devengado</th><th class="n">Pagado</th><th class="n">Pendiente</th><th>Conclusión del ${F.q}T</th></tr></thead><tbody>${A.map((x) => { const [k, t] = conclusion(x, F.q); return `<tr data-f="${esc(x.clave)}" tabindex="0" class="${x === a ? 'sel' : ''}"><td><b>${esc(x.nombre)}</b><small>${x.salones} ${x.salones === 1 ? 'salón' : 'salones'}${x.activo ? '' : ' · dado de baja'}</small></td><td>${x.condiciones.filter((c) => !c.hasta).map((c) => `${esc(marcaTxt(c))} ${pct(c.pct)}`).join('<br>') || '—'}</td><td class="n" data-v="${x.compra || 0}">${eur(x.compra)}</td><td class="n" data-v="${dev(x)}"><b>${eur(dev(x))}</b></td><td class="n" data-v="${pag(x)}">${eur(pag(x))}</td><td class="n" data-v="${dev(x) - pag(x)}">${eur(dev(x) - pag(x))}</td><td>${pill(k, t)}</td></tr>`; }).join('')}</tbody></table></div>
      ${ficha(a)}${alta}`;
  }
  function ficha(a) {
    const soc = D.sociedades.find((s) => s.codigo === a.sociedad); const w = wDe(a.clave);
    return `<div class="card" id="c1-ficha"><h3>${esc(a.nombre)}</h3>
      <p class="sub">${soc ? `Paga ${esc(soc.nombre)}` : 'Sin sociedad pagadora indicada'} · ${a.compensa_canon ? 'se compensa con el canon' : 'se paga aparte del canon'} · ${a.extra_modo === 'no' ? 'sin extra por objetivo' : `extra del ${pct(a.extra_pct)} por objetivo de ${a.extra_provs.map((p) => PROV[p]).join(' y ')}, ${MODO[a.extra_modo]}`}${a.nota ? ' · ' + esc(a.nota) : ''}</p>
      <div style="overflow-x:auto"><table class="lc-t c1-t" data-nosort><thead><tr><th>Condición</th><th class="n">Paga</th><th>Sobre</th><th>Desde</th><th>Hasta</th>${adm ? '<th></th>' : ''}</tr></thead><tbody>${a.condiciones.map((k) => `<tr><td><b>${esc(marcaTxt(k))}</b>${k.nota ? `<small>${esc(k.nota)}</small>` : ''}</td><td class="n">${pct(k.pct)}</td><td>compra ${k.base === 'bruto' ? 'bruta' : 'neta'}</td><td>${fd(k.desde)}</td><td>${k.hasta ? fd(k.hasta) : 'Vigente'}</td>${adm ? `<td class="n">${k.hasta ? '' : `<button class="btn ghost sm" data-cierra="${k.id}">Terminar</button> `}<button class="btn ghost sm" data-quita="${k.id}">Quitar</button></td>` : ''}</tr>`).join('') || `<tr><td colspan="6"><div class="empty">Sin condiciones.</div></td></tr>`}
      ${w.length ? `<tr><td><b>9+1 en color de Wella</b><small>lo asumimos nosotros: Wella lo descuenta de nuestra comisión</small></td><td class="n">${eur(suma(w, (x) => x.contractual))}</td><td>coste en ${F.anio}</td><td>${fd(D.wella.codigos.find((x) => x.clave === a.clave && x.desde)?.desde) || '—'}</td><td>Vigente</td>${adm ? '<td></td>' : ''}</tr>` : ''}</tbody></table></div>
      ${adm ? `<form class="c1-f" id="c1-cond">${f('Marca', sel('m', 'loreal:k', Object.entries(PROV).flatMap(([p, t]) => [[p + ':', t + (MARCAS[p] ? ' (todas)' : '')], ...Object.entries(MARCAS[p] || {}).map(([k, x]) => [`${p}:${k}`, x])])))}${f('Tipo', sel('clase', '', [['', 'Todo'], ['tecnico', 'Técnico'], ['reventa', 'Reventa']]))}${f('Paga (%)', '<input class="input" name="pct" inputmode="decimal" required>')}${f('Sobre', sel('base', 'neto', [['neto', 'Compra neta'], ['bruto', 'Compra bruta']]))}${f('Desde', sel('desde', `${F.anio}-${String(F.q * 3 - 2).padStart(2, '0')}-01`, trims(F.anio)))}<button class="btn primary">Guardar condición</button></form>
      <p class="sub" style="margin:6px 0 0">Si ya hay una condición para esa marca y tipo, la nueva la sustituye desde el trimestre que elijas. Los trimestres ya aprobados se recalculan y la diferencia va al siguiente.</p>
      <details style="margin-top:10px"><summary style="cursor:pointer;font-weight:700">Cómo se le paga</summary><form class="c1-f" id="c1-as">${f('Sociedad que paga', sel('sociedad', a.sociedad, [['', 'Sin indicar'], ...D.sociedades.map((s) => [s.codigo, s.nombre])]))}${f('Canon', sel('compensa', a.compensa_canon ? 1 : 0, [[0, 'Se paga aparte'], [1, 'Se compensa']]))}${f('Extra por objetivo', sel('extra_modo', a.extra_modo, [['trimestral', 'Cada trimestre'], ['anual', 'Al cerrar el año'], ['no', 'Sin extra']]))}${f('Extra (%)', `<input class="input" name="extra_pct" inputmode="decimal" value="${esc(String(a.extra_pct).replace('.', ','))}" required>`)}<fieldset class="rl-f" style="border:0;padding:0;margin:0"><legend>Extra en</legend><span style="display:flex;gap:10px;text-transform:none;letter-spacing:0;font-weight:400;font-size:13px;color:var(--ink)">${Object.entries(PROV).map(([k, t]) => `<label><input type="checkbox" name="prov" value="${k}" ${a.extra_provs.includes(k) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</span></fieldset>${f('Nota', `<input class="input" name="nota" value="${esc(a.nota || '')}">`)}<button class="btn primary">Guardar</button><button type="button" class="btn" id="c1-baja">${a.activo ? 'Dar de baja' : 'Volver a activar'}</button></form></details>` : ''}</div>`;
  }

  /* ---------- liquidación ---------- */
  function vLiquidacion() {
    const q = F.q; const R = A.map((a) => ({ a, t: trimestre(a, q) })).filter((r) => r.t.lineas.length || r.t.hecho);
    const kp = [['Total del trimestre', suma(R, (r) => r.t.total)], ['Por aprobar', suma(R.filter((r) => !r.t.hecho), (r) => r.t.total)], ['Aprobado sin pagar', suma(R.filter((r) => r.t.hecho && r.t.l.estado !== 'pagado'), (r) => r.t.total)], ['Pagado', suma(R.filter((r) => r.t.l?.estado === 'pagado'), (r) => r.t.total)]];
    const accion = (r) => { if (!adm) return ''; const i = A.indexOf(r.a); if (!r.t.hecho) return r.t.listo ? `<button class="btn primary sm" data-ap="${i}">Aprobar</button>` : '';
      const s = { aprobado: ['factura', 'Apuntar factura'], factura: ['financiero', 'Enviado a Financiero'], financiero: ['pagado', 'Marcar pagado'] }[r.t.l.estado]; const anula = r.t.l.manual || r.t.l.estado === 'aprobado' || !r.t.total;
      return (s ? `<button class="btn sm" data-av="${i}:${s[0]}">${s[1]}</button> ` : '') + (anula ? `<button class="btn ghost sm" data-av="${i}:anular">Anular</button>` : ''); };
    const linea = (r, x) => { const i = A.indexOf(r.a), mano = adm && !r.t.hecho && x.tipo === 'fijo' && x.dato !== 'compras';
      return `<tr class="sub"><td>${esc(marcaTxt(x))} · ${x.tipo === 'extra' ? `extra del ${pct(x.pct)}` : `${pct(x.pct)} de la compra ${x.base === 'bruto' ? 'bruta' : 'neta'}`}</td><td class="n">${x.objetivo != null ? eur(x.objetivo) : ''}</td><td class="n">${mano ? `<input class="input" inputmode="decimal" aria-label="Compra de ${esc(marcaTxt(x))}, ${esc(r.a.nombre)}" data-b="${i}:${x.proveedor}:${x.marca}:${x.clase}:${x.base}" value="${x.valor == null ? '' : N2.format(x.valor)}" placeholder="Falta">` : eur(x.valor)}</td><td class="n">${x.objetivo ? Math.round(100 * x.valor / x.objetivo) + ' %' : ''}</td><td class="n">${eur2(x.importe)}</td><td colspan="3">${x.completo ? (x.dato === 'mano' ? 'Compra apuntada a mano' : '') : x.dato === 'falta' ? pill('warn', x.tipo === 'extra' ? 'Faltan objetivos del año' : 'Falta la compra') : pill('', 'Trimestre sin cerrar')}</td></tr>`; };
    return `<div class="rl-kpis">${kp.map(([t, v]) => `<div><span>${t}</span><b>${eur(v)}</b></div>`).join('')}</div>
      <p class="sub" style="margin:0">Se puede aprobar cuando están cargados los tres meses de cada proveedor. Al aprobar, el importe queda fijo; si después cambian las compras o las condiciones, la diferencia pasa al trimestre siguiente. Se aprueba en orden: si un trimestre anterior ya se pagó por otra vía, apúntalo abajo.</p>
      <div class="lc-wrap"><table class="lc-t c1-t" data-nosort><thead><tr><th>Asociado</th><th class="n">Objetivo</th><th class="n">Compra</th><th class="n">Cumple</th><th class="n">Club 100</th><th>Deuda vencida</th><th>Estado</th><th></th></tr></thead><tbody>${R.map((r) => { const e = r.t.hecho ? ESTADO[r.t.l.estado] : r.t.listo ? ['Por aprobar', 'warn'] : r.t.espera && r.t.lineas.every((x) => x.completo) ? [`Antes, el ${r.t.espera}T`, ''] : ['Sin cerrar', '']; const d = +r.a.deuda || 0;
        return `<tr><td colspan="4"><b>${esc(r.a.nombre)}</b>${r.t.l ? `<small>${[r.t.l.manual ? 'Hecha fuera de Silaquia' : `Aprobado el ${fd(r.t.l.aprobado_at)}`, r.t.l.factura && `factura ${r.t.l.factura}`, r.t.l.pagado_at && r.t.total && `pagado el ${fd(r.t.l.pagado_at)}`, r.t.l.nota].filter(Boolean).map(esc).join(' · ')}</small>` : ''}</td><td class="n"><b>${eur2(r.t.total)}</b></td><td>${d > 0 ? pill('bad', `Debe ${eur(d)}`) + (r.a.compensa_canon ? '<small>se compensa con el canon</small>' : '') : adm ? 'Sin deuda' : ''}</td><td>${pill(e[1], e[0])}</td><td class="n" style="white-space:nowrap">${accion(r)}</td></tr>${r.t.lineas.map((x) => linea(r, x)).join('')}${r.t.ajuste === null ? `<tr class="sub"><td colspan="8">${pill('warn', 'Falta algún dato para recalcular un trimestre anterior')}</td></tr>` : +r.t.ajuste ? `<tr class="sub"><td colspan="4">Diferencia de trimestres anteriores ya aprobados</td><td class="n">${eur2(r.t.ajuste)}</td><td colspan="3"></td></tr>` : ''}`; }).join('') || `<tr><td colspan="8"><div class="empty">Nada que liquidar en el ${q}T ${F.anio}.</div></td></tr>`}</tbody></table></div>
      ${adm && A.length ? `<details class="card"><summary style="cursor:pointer;font-weight:700">Apuntar una liquidación hecha fuera de Silaquia</summary><form class="c1-f" id="c1-man">${f('Asociado', sel('clave', '', A.filter((a) => !a.liquidaciones.some((l) => l.trimestre === q)).map((a) => [a.clave, a.nombre])))}${f(`Importe del ${q}T sin IVA`, '<input class="input" name="importe" inputmode="decimal" required>')}${f('Estado', sel('estado', 'pagado', Object.entries(ESTADO).map(([k, v]) => [k, v[0]])))}${f('Factura', '<input class="input" name="factura">')}${f('Fecha de pago', '<input class="input" type="date" name="fecha">')}<button class="btn primary">Apuntar</button></form></details>` : ''}`;
  }

  /* ---------- 9+1 de Wella ---------- */
  function vWella() {
    const W = D.wella; const M = new Map();
    for (const x of W.filas) { const r = M.get(x.codigo) || M.set(x.codigo, { codigo: x.codigo, nombre: x.nombre, u: 0, c: 0, cq: 0 }).get(x.codigo); r.u += +x.unidades; r.c += +x.contractual; if (qDe(x.mes) === F.q) r.cq += +x.contractual; }
    const R = [...M.values()].sort((a, z) => z.c - a.c); const totQ = suma(R, (r) => r.cq); const des = W.descuentos.find((x) => x.trimestre === F.q); const dif = des ? +des.importe - totQ : null;
    const meses = new Set(W.filas.map((x) => String(x.mes).slice(0, 7))).size;
    return `<p class="sub" style="margin:0">En color, Wella cobra 9 tubos y entrega 10. El franquiciado ya lo recibe en su pedido: aquí no hay nada que pagarle. Es un coste nuestro, porque Wella lo resta de la comisión que nos abona.</p>
      <div class="rl-kpis"><div><span>Clientes con 9+1</span><b>${R.length}</b></div><div><span>Tubos gratis en ${F.anio}</span><b>${N0.format(suma(R, (r) => r.u))}</b><small>${meses} ${meses === 1 ? 'mes cargado' : 'meses cargados'}</small></div><div><span>Coste para nosotros en ${F.anio}</span><b>${eur(suma(R, (r) => r.c))}</b></div><div><span>${F.q}T ${F.anio}</span><b>${eur(totQ)}</b></div></div>
      <div class="lc-wrap"><table class="lc-t c1-t"><thead><tr><th>Cliente de Wella</th><th>Franquiciado</th><th>Activo desde</th><th class="n">Tubos gratis</th><th class="n">Coste ${F.anio}</th><th class="n">Coste ${F.q}T</th><th class="n">Club 100 de Wella, ${F.q}T</th></tr></thead><tbody>${R.map((r) => { const z = W.codigos.find((x) => x.codigo === r.codigo) || {}; const a = A.find((x) => x.clave === z.clave); const c1 = a ? suma(trimestre(a, F.q).lineas.filter((x) => x.proveedor === 'wella'), (x) => x.importe) : 0;
        return `<tr><td><b>${esc(r.nombre)}</b><small>${esc(r.codigo)}</small></td><td>${adm ? sel('wc', z.clave, [['', 'Sin enlazar'], ...D.franquiciados.map((x) => [x.clave, x.nombre])], `data-wc="${esc(r.codigo)}" aria-label="Franquiciado de ${esc(r.nombre)}" style="width:220px;text-align:left"`) : esc(a?.nombre || '')}</td><td>${adm ? `<input class="input" type="date" data-wd="${esc(r.codigo)}" aria-label="9+1 de ${esc(r.nombre)} activo desde" value="${esc(z.desde || '')}" style="width:150px">` : fd(z.desde)}</td><td class="n">${N0.format(r.u)}</td><td class="n" data-v="${r.c}"><b>${eur(r.c)}</b></td><td class="n" data-v="${r.cq}">${eur(r.cq)}</td><td class="n" data-v="${c1}">${c1 ? eur(c1) : '—'}</td></tr>`; }).join('') || `<tr><td colspan="7"><div class="empty">Sin datos de ${F.anio}.${adm ? ' Carga el fichero «Free Qty» que Wella envía cada mes.' : ''}</div></td></tr>`}</tbody></table></div>
      ${adm && R.length ? `<div class="card"><h3>Cuadre del ${F.q}T con lo que descuenta Wella</h3><div class="c1-r"><span>Suma de los ficheros mensuales</span><b>${eur2(totQ)}</b></div><div class="c1-r"><label for="c1-des">Lo que Wella dice que descuenta</label><input class="input" id="c1-des" inputmode="decimal" style="width:140px;text-align:right" value="${des ? N2.format(des.importe) : ''}" placeholder="Escríbelo"></div>${des ? `<div class="c1-r"><span>Diferencia</span>${Math.abs(dif) > 1 ? pill('bad', `${eur2(dif)} por aclarar`) : pill('ok', 'Cuadra')}</div>` : ''}</div>` : ''}`;
  }

  function ata() {
    const S = (s) => el.querySelector(s), T = (s, fn) => el.querySelectorAll(s).forEach(fn);
    T('[data-t]', (b) => b.onclick = () => { F.tab = b.dataset.t; draw(); });
    S('[name=anio]').onchange = (e) => { F.anio = +e.target.value; otra(); }; S('.rl-bar [name=q]').onchange = (e) => { F.q = +e.target.value; draw(); };
    T('[data-f]', (r) => { r.onclick = () => { F.sel = r.dataset.f; draw(); el.querySelector('#c1-ficha')?.scrollIntoView({ block: 'nearest' }); }; r.onkeydown = (e) => { if (e.key === 'Enter') r.onclick(); }; });
    const forma = (id, fn) => { const x = S(id); if (x) x.onsubmit = async (e) => { e.preventDefault(); const b = x.querySelector('.primary'); b.disabled = true; if (!(await fn(new FormData(x), x))) b.disabled = false; }; };
    const num = (v, que) => { const n = leeNum(v); if (n == null) C.toast(`Revisa ${que}`); return n; };
    const a = A.find((x) => x.clave === F.sel) || A[0];
    const base = () => ({ clave: a.clave, sociedad: a.sociedad, compensa_canon: a.compensa_canon, extra_pct: a.extra_pct, extra_modo: a.extra_modo, extra_provs: a.extra_provs, activo: a.activo, nota: a.nota });
    forma('#c1-alta', (d) => { F.sel = d.get('clave'); const v = D.asociados.find((x) => x.clave === F.sel); return hace('club100_asociado_guardar', { p: v ? { ...v, condiciones: undefined, lineas: undefined, liquidaciones: undefined, activo: true } : { clave: F.sel } }, 'Asociado añadido'); });
    forma('#c1-cond', (d) => { const p = num(d.get('pct'), 'el porcentaje'); if (p == null) return false; const [proveedor, marca] = d.get('m').split(':'); return hace('club100_condicion_guardar', { p: { clave: a.clave, proveedor, marca, clase: d.get('clase'), pct: p, base: d.get('base'), desde: d.get('desde') } }, 'Condición guardada'); });
    forma('#c1-as', (d) => { const p = num(d.get('extra_pct'), 'el porcentaje del extra'); if (p == null) return false; return hace('club100_asociado_guardar', { p: { ...base(), sociedad: d.get('sociedad'), compensa_canon: d.get('compensa') === '1', extra_modo: d.get('extra_modo'), extra_pct: p, extra_provs: d.getAll('prov'), nota: d.get('nota') } }, 'Guardado'); });
    const bj = S('#c1-baja'); if (bj) bj.onclick = async () => { if (a.activo && !(await C.confirmBox(`¿Dar de baja a ${a.nombre}?`, 'Deja de calcularse. Lo ya liquidado se conserva y puedes volver a activarlo.'))) return; hace('club100_asociado_guardar', { p: { ...base(), activo: !a.activo } }, a.activo ? 'Dado de baja' : 'Activado'); };
    T('[data-quita]', (b) => b.onclick = async () => { if (await C.confirmBox('¿Quitar esta condición?', 'Es para una condición puesta por error: se borra como si no hubiera existido. Si ha dejado de aplicarse, usa «Terminar».')) hace('club100_condicion_cerrar', { p_id: +b.dataset.quita, p_hasta: null }, 'Condición quitada'); });
    T('[data-cierra]', (b) => b.onclick = async () => { const fin = new Date(Date.UTC(F.anio, F.q * 3, 0)).toISOString().slice(0, 10); if (await C.confirmBox('¿Terminar esta condición?', `Se aplicará hasta el ${fd(fin)}, el final del trimestre elegido arriba.`)) hace('club100_condicion_cerrar', { p_id: +b.dataset.cierra, p_hasta: fin }, 'Condición terminada'); });
    T('[data-b]', (i) => i.onchange = () => { const v = num(i.value, 'el importe'); if (v == null) return; const [x, proveedor, marca, clase, bs] = i.dataset.b.split(':'); hace('club100_base_guardar', { p: { clave: A[x].clave, proveedor, marca, clase, base: bs, valor: v, anio: F.anio, trimestre: F.q } }, 'Compra guardada'); });
    T('[data-ap]', (b) => b.onclick = async () => { const x = A[b.dataset.ap], t = trimestre(x, F.q); if (!(await C.confirmBox(`¿Aprobar ${eur2(t.total)} a ${x.nombre}?`, `Club 100 del ${F.q}T ${F.anio}, sin IVA. El importe queda fijo.${+x.deuda > 0 ? ` Ahora mismo nos debe ${eur(x.deuda)}.` : ''}`))) return; b.disabled = true; if (!(await hace('club100_aprobar', { p_clave: x.clave, p_anio: F.anio, p_trim: F.q, p_importe: t.total }, 'Aprobado'))) b.disabled = false; });
    T('[data-av]', (b) => b.onclick = async () => { const [i, e] = b.dataset.av.split(':'); const x = A[i]; let fac = null;
      if (e === 'factura') { fac = await pide(`Factura de ${x.nombre}`, 'Número de la factura del franquiciado'); if (!fac) return; }
      else if (!(await C.confirmBox(e === 'anular' ? '¿Anular esta liquidación?' : e === 'pagado' ? '¿Marcarla como pagada hoy?' : '¿Marcarla como enviada a Financiero?', `${x.nombre}, ${F.q}T ${F.anio}: ${eur2(trimestre(x, F.q).total)}.${e === 'financiero' ? ' Silaquia no envía ningún correo: solo lo apunta.' : ''}`))) return;
      hace('club100_avanzar', { p_clave: x.clave, p_anio: F.anio, p_trim: F.q, p_estado: e, p_factura: fac }, 'Guardado'); });
    forma('#c1-man', (d) => { const v = num(d.get('importe'), 'el importe'); if (v == null) return false; return hace('club100_apuntar', { p: { clave: d.get('clave'), anio: F.anio, trimestre: F.q, importe: v, estado: d.get('estado'), factura: d.get('factura'), fecha: d.get('fecha') || null } }, 'Liquidación apuntada'); });
    const wc = (cod) => { const s = S(`[data-wc="${cod}"]`), g = S(`[data-wd="${cod}"]`); hace('club100_wella_codigo', { p_codigo: cod, p_clave: s.value, p_desde: g.value || null }, 'Guardado'); };
    T('[data-wc]', (i) => i.onchange = () => wc(i.dataset.wc)); T('[data-wd]', (i) => i.onchange = () => wc(i.dataset.wd));
    const ds = S('#c1-des'); if (ds) ds.onchange = () => { const v = ds.value.trim() ? num(ds.value, 'el importe') : null; if (ds.value.trim() && v == null) return; hace('club100_wella_descuento', { p_anio: F.anio, p_trim: F.q, p_importe: v }, 'Guardado'); };
    const fw = S('#c1-w'); if (fw) fw.onchange = async () => { const file = fw.files[0]; if (!file) return;
      try { const X = await xlsxLib(); const wb = X.read(await file.arrayBuffer(), { type: 'array' }); const filas = leerFreeQty(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }));
        if (!filas.length) throw new Error('El fichero no trae ningún importe.');
        const ms = [...new Set(filas.map((x) => x.mes))].sort();
        if (await C.confirmBox('¿Cargar el fichero de Wella?', `${ms.length} meses, de ${fd(ms[0]).slice(3)} a ${fd(ms.at(-1)).slice(3)}: ${eur2(suma(filas, (x) => x.contractual))} de coste y ${N0.format(suma(filas, (x) => x.unidades))} tubos. Sustituye lo que hubiera de esos meses.`)) await hace('club100_wella_cargar', { p_filas: filas, p_archivo: file.name }, 'Fichero cargado');
      } catch (e) { C.err(e); } fw.value = ''; };
  }
  draw();
}
function pide(titulo, txt) {
  return new Promise((ok) => {
    const r = document.getElementById('modal-root');
    r.innerHTML = `<div class="modal"><form class="box" role="dialog" aria-label="${esc(titulo)}"><h3>${esc(titulo)}</h3><label class="field"><span>${esc(txt)}</span><input class="input" name="v" autocomplete="off" required></label><div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" data-x>Cancelar</button><button class="btn primary">Guardar</button></div></form></div>`;
    const fin = (v) => { r.innerHTML = ''; ok(v); }; r.querySelector('input').focus();
    r.querySelector('[data-x]').onclick = () => fin(null); r.querySelector('form').onsubmit = (e) => { e.preventDefault(); fin(r.querySelector('input').value.trim()); };
  });
}

/* Pestaña Deuda de la ficha del salón: lo que se le debe, aparte de lo que él debe */
export async function clubDeLocal(ctx, localId) {
  C = ctx; css();
  const { data: d, error } = await C.sb.rpc('club100_de_local', { p_local: localId }); if (error || !d) return '';
  return `<div class="card"><h3>Le debemos por Club 100: ${eur2(d.pendiente)}</h3><p class="sub">${esc(d.nombre)}, por todos sus salones y sin IVA. No está restado de su deuda${d.compensa_canon ? '; tiene acordado compensarlo con el canon' : ''}.</p>${d.liquidaciones.length ? `<table class="lc-t c1-t" data-nosort><thead><tr><th>Trimestre</th><th class="n">Importe</th><th>Factura</th><th>Estado</th></tr></thead><tbody>${d.liquidaciones.map((l) => `<tr><td>${l.trimestre}T ${l.anio}</td><td class="n">${eur2(l.importe)}</td><td>${esc(l.factura || '—')}</td><td>${pill(ESTADO[l.estado][1], ESTADO[l.estado][0])}${l.pagado_at && +l.importe ? ` ${fd(l.pagado_at)}` : ''}</td></tr>`).join('')}</tbody></table>` : ''}</div>`;
}
