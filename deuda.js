/* Synqalia · Red · Deuda de franquiciados
   Cada mes se carga el «Reporte de deuda» de contabilidad (cartera Sage X3). Se lee en el navegador
   la hoja «Deuda por Salón» y se guarda una fila por salón y fecha de corte (deuda_cortes / deuda_salon).
   Vista mensual con una fila por local (ID de salón), su evolución y «En manos de» (Financiero, Legal, Franquicias, En plan de pago).
   La deuda vencida se enseña siempre sin lo que está en plan de pagos (deuda_neta). Situación, Evolución y Grupos: deuda-situacion.js.
   La ficha del local muestra la deuda de ese salón. Quién ve qué lo decide el servidor (RLS). */

import * as FB from './franq-buscar.js?v=1';
import * as RL from './red-lista.js?v=20261224fqc';
import { clubDeLocal } from './club100.js?v=20261224fqc';
import * as DS from './deuda-situacion.js?v=20261224fqc';

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const eur = (n) => (n == null || n === '' ? '' : new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' }).format(+n));
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const mes = (d) => { const [y, m] = String(d).split('-'); return ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][+m - 1] + '-' + y.slice(2); };
export const MANOS = ['Financiero', 'Legal', 'Franquicias', 'En plan de pago'];
const MANOS_COL = { Financiero: '#579bfc', Legal: '#df2f4a', Franquicias: '#fdab3d', 'En plan de pago': '#00c875' };
const puedeGestionar = () => isAdmin() || (C.S.spaces || []).some((s) => s.id === 'franquicias');

function css() {
  if (document.getElementById('dd-css')) return;
  const s = document.createElement('style'); s.id = 'dd-css';
  s.textContent = `
  .dd-kpis { display:grid; grid-template-columns:repeat(auto-fill,minmax(160px,1fr)); gap:10px; margin-bottom:10px; }
  .dd-kpis > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:9px 12px; display:grid; gap:2px; }
  .dd-kpis span { font-size:12px; color:var(--muted); } .dd-kpis b { font-size:18px; }
  table.dd-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.dd-may { font-size:12.5px; font-variant-numeric:tabular-nums; }
  table.dd-may td, table.dd-may th { white-space:nowrap; padding:5px 6px; }
  table.dd-may tr.grp td { font-weight:700; background:rgba(44,95,208,.06); text-transform:uppercase; font-size:11px; letter-spacing:.04em; }
  table.dd-may tr.pend td:not(.l) { color:#c0392b; }
  table.dd-may tr.cob td:not(.l) { color:#1a7f37; }
  table.dd-may td.fut { color:var(--muted); opacity:.5; }
  table.dd-may td.ant { color:var(--muted); }
  table.dd-may tr.est .dd-pill { font-size:10px; padding:1px 6px; }
  table.dd-t th { text-align:right; font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; padding:8px 6px; border-bottom:1px solid var(--line); position:sticky; top:0; background:var(--panel); z-index:1; white-space:nowrap; }
  table.dd-t th.l, table.dd-t td.l { text-align:left; }
  table.dd-t td { padding:6px; border-bottom:1px solid var(--line); text-align:right; white-space:nowrap; vertical-align:middle; }
  table.dd-t tr.g td { font-weight:700; background:var(--soft); cursor:pointer; }
  table.dd-t tr.s td.l { padding-left:22px; } table.dd-t tr.s[data-l] { cursor:pointer; } table.dd-t tr.s[data-l]:hover td { background:var(--soft); }
  table.dd-t .bad { color:var(--bad); } table.dd-t .muted { color:var(--muted); }
  .dd-sel { font:inherit; font-size:12.5px; border:1px solid var(--line); border-radius:8px; padding:3px 6px; background:var(--panel); }
  .dd-pill { display:inline-block; border-radius:999px; padding:2px 9px; font-size:12px; color:#fff; }
  .dd-spark { display:inline-flex; gap:2px; align-items:flex-end; height:22px; vertical-align:middle; }
  .dd-spark i { width:6px; background:var(--accent,#2c5fd0); border-radius:2px 2px 0 0; display:inline-block; }
  .dd-al { color:var(--bad); font-size:12px; white-space:normal; text-align:left; max-width:260px; }
  `;
  document.head.appendChild(s);
}

/* ---------- datos ---------- */
async function cortes() {
  const { data, error } = await C.sb.from('deuda_cortes').select('*').eq('company_id', EMPRESA()).order('fecha_corte', { ascending: false });
  if (error) throw error;
  return data || [];
}
async function filas(corteIds) {
  if (!corteIds.length) return [];
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await C.sb.from('deuda_salon').select('id,corte_id,fecha_corte,codigo,local_id,area_manager,categoria,marca,salon,franquiciado,razon_social,deuda_vencida:deuda_neta,royalty,producto,otros,plan_vencido,plan_no_vencido,plan_firmado,no_vencido,total_pendiente,mas_180:mas_180_neta,plan_pagos,alerta,n_facturas')
      .eq('company_id', EMPRESA()).in('corte_id', corteIds).order('id').range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function gestionLocal() {
  const { data } = await C.sb.from('deuda_gestion_local').select('*').eq('company_id', EMPRESA());
  return Object.fromEntries((data || []).map((g) => [g.local_id, g]));
}

/* ---------- pestañas: Situación, Evolución, Grupos y Por salón ---------- */
const TABS = { situacion: 'Situación', evolucion: 'Evolución', grupos: 'Grupos', salon: 'Por salón' };
export async function renderDeuda(el, sid, ctx) {
  C = ctx || C; css(); RL.css();
  if (C.S.ddFranq) C.S.ddTab = 'salon'; // desde el Resumen se entra a la deuda de un franquiciado
  const T = TABS[C.S.ddTab] ? C.S.ddTab : 'situacion';
  const ir = (t) => { C.S.ddTab = t; renderDeuda(el, sid, C); };
  const tabs = `<div class="rl-tabs" role="tablist">${Object.entries(TABS).map(([k, t]) => `<button role="tab" data-ddt="${k}" aria-selected="${T === k}">${t}</button>`).join('')}</div>`;
  const pon = (e) => e.querySelectorAll('[data-ddt]').forEach((b) => b.onclick = () => ir(b.dataset.ddt));
  if (T === 'salon') return renderSalones(el, sid, tabs, pon);
  const cab = (sub) => C.headHtml('', sub); cab.bind = pon; cab.otra = () => renderDeuda(el, sid, C);
  el.innerHTML = `<div class="page">${cab('Cargando…')}${tabs}</div>`; pon(el);
  try {
    const [cs, all] = await Promise.all([cortes(), RL.locales(C, EMPRESA())]);
    if (!cs.length) return ir('salon'); // sin ninguna carga, la pantalla que explica cómo cargar el reporte
    const abreFranq = (clave, corte) => { C.S.ddFranq = { clave, corte, de: T }; renderDeuda(el, sid, C); };
    if (T === 'evolucion') await DS.pintaEvolucion(el, C, { cs, all, cab, tabs, abreFranq, cargar: () => ir('salon') });
    else if (T === 'grupos') await DS.pintaGrupos(el, C, { cs, cab, tabs });
    else await DS.pintaSituacion(el, C, { cs, all, cab, tabs, abreFranq });
  } catch (e) { el.innerHTML = `<div class="page">${cab('')}${tabs}<div class="card"><h3>No puedes ver la deuda</h3><p class="sub">${esc(e.message || '')}</p></div></div>`; pon(el); }
}

/* ---------- vista mensual: una fila por local (ID de salón), como en Locales ---------- */
async function renderSalones(el, sid, tabs, pon) {
  el.innerHTML = `<div class="page">${C.headHtml('', 'Cargando…')}</div>`;
  let cs, all;
  try { [cs, all] = await Promise.all([cortes(), RL.locales(C, EMPRESA())]); } catch (e) { el.innerHTML = `<div class="page">${C.headHtml('', '')}<div class="card"><h3>No puedes ver la deuda</h3><p class="sub">${esc(e.message || '')}</p></div></div>`; return; }
  const F = RL.filtros(C, 'ddF2', null);
  F.solo ||= 'deuda';
  // Desde el Resumen de Franquicias se entra con un franquiciado elegido: se ven todos sus salones, también los cerrados.
  if (C.S.ddFranq) { Object.assign(F, { estado: 'todos', am: '', q: '', solo: 'deuda', corte: C.S.ddFranq.corte || cs[0]?.id, fr: C.S.ddFranq.clave, deResumen: C.S.ddFranq.de || 'resumen' }); C.S.ddFranq = null; }
  if (!cs.some((c) => c.id === F.corte)) F.corte = cs[0]?.id || null;
  const idx = cs.findIndex((c) => c.id === F.corte);
  const hist = cs.slice(Math.max(0, idx), Math.max(0, idx) + 6).reverse();
  const [rows, G] = await Promise.all([filas(hist.map((c) => c.id)), gestionLocal()]);
  const prev = idx >= 0 && cs[idx + 1] ? cs[idx + 1] : null;
  const L = new Map(all.map((l) => [l.id, l]));
  const franq = all.filter((l) => !l.propio);
  const ctxL = RL.contexto(C, franq, 'franquicia');
  const key = (r) => (r.local_id ? 'L' + r.local_id : 'C' + r.codigo);
  // una fila por local y corte (un local puede tener más de un código de salón)
  const porCorte = new Map();
  for (const r of rows) {
    const k = key(r) + '|' + r.corte_id;
    const a = porCorte.get(k) || { k: key(r), corte_id: r.corte_id, local_id: r.local_id, codigo: r.codigo, salon: r.salon, franquiciado: r.razon_social || r.franquiciado, persona: r.franquiciado || r.razon_social || r.salon, am: r.area_manager, deuda_vencida: 0, royalty: 0, producto: 0, plan_vencido: 0, plan_no_vencido: 0, plan_firmado: 0, mas_180: 0, no_vencido: 0, total_pendiente: 0, alertas: new Set(), plan: new Set() };
    for (const f of ['deuda_vencida', 'royalty', 'producto', 'plan_vencido', 'plan_no_vencido', 'plan_firmado', 'mas_180', 'no_vencido', 'total_pendiente']) a[f] += +r[f] || 0;
    if (r.alerta) a.alertas.add(r.alerta); if (r.plan_pagos) a.plan.add(r.plan_pagos);
    porCorte.set(k, a);
  }
  for (const a of porCorte.values()) { a.en_plan = DS.enPlan(a); a.no_vencido -= a.plan_no_vencido; }
  const de = (k, corte) => porCorte.get(k + '|' + corte);
  const cur = [...porCorte.values()].filter((a) => a.corte_id === F.corte);
  const franqs = [...new Map(cur.filter((a) => a.persona).map((a) => [clave(a.persona), a.persona])).entries()].sort((a, z) => a[1].localeCompare(z[1]));
  const draw = () => {
    let list = cur.filter((a) => (!F.fr || clave(a.persona) === F.fr) && (F.solo !== 'deuda' || a.deuda_vencida > 0 || a.total_pendiente > 0 || (F.fr && a.deuda_vencida)) && (F.solo !== 'sinlocal' || !a.local_id)
      && (a.local_id ? RL.pasa(L.get(a.local_id), { ...F, modelo: 'todos' }, a.codigo + ' ' + (a.franquiciado || '') + ' ' + (a.persona || '')) : !F.am && FB.casa(F.q, [a.salon, a.franquiciado, a.persona, a.codigo])));
    const pv = (a) => (prev ? de(a.k, prev.id)?.deuda_vencida || 0 : null);
    list = RL.ordenar(list, F, (a, k) => (k === 'dni' ? L.get(a.local_id)?.dni || a.codigo : k === 'local' ? L.get(a.local_id)?.nombre || a.salon : k === 'manos' ? G[a.local_id]?.en_manos_de || '' : k === 'delta' ? (pv(a) == null ? 0 : a.deuda_vencida - pv(a)) : a[k]));
    if (!F.sort) list.sort((a, z) => z.deuda_vencida - a.deuda_vencida || z.total_pendiente - a.total_pendiente);
    const T = (f) => list.reduce((t, a) => t + (+a[f] || 0), 0);
    const tPrev = prev ? list.reduce((t, a) => t + (pv(a) || 0), 0) : null;
    const c = cs.find((x) => x.id === F.corte);
    const spark = (k) => { const v = hist.map((h) => de(k, h.id)?.deuda_vencida || 0); const mx = Math.max(1, ...v.map(Math.abs)); return `<span class="dd-spark" title="${esc(hist.map((h, i) => mes(h.fecha_corte) + ': ' + eur(v[i])).join(' · '))}">${v.map((x) => `<i style="height:${Math.max(2, Math.round(20 * Math.abs(x) / mx))}px;${x <= 0 ? 'opacity:.25' : ''}"></i>`).join('')}</span>`; };
    const manos = (a) => { if (!a.local_id) return '<span class="muted" title="Asigna su código en Códigos del local">—</span>'; const g = G[a.local_id]; const v = g?.en_manos_de || '';
      const sel = puedeGestionar() ? `<select class="dd-sel" data-manos="${a.local_id}"><option value="">—</option>${MANOS.map((m) => `<option ${m === v ? 'selected' : ''}>${m}</option>`).join('')}</select>` : v ? `<span class="dd-pill" style="background:${MANOS_COL[v]}">${esc(v)}</span>` : '<span class="muted">—</span>';
      return sel + (g?.nota ? `<span class="rl-sub" style="white-space:normal;max-width:220px">${esc(g.nota)}</span>` : ''); };
    const th = (k, t, cls = 'n') => `<th class="${cls}" data-sort="${k}">${t}${RL.flecha(F, k)}</th>`;
    const nI = RL.nColsIzq(ctxL);
    el.innerHTML = `<div class="page">${C.headHtml('', c ? `Corte ${fd(c.fecha_corte)} · ${list.length} locales` : 'Aún no hay ninguna carga', isAdmin() ? '<button class="btn primary" id="dd-up">Cargar reporte del mes</button><input type="file" id="dd-file" accept=".xlsx,.xlsm,.xls" hidden>' : '')}${tabs}
      ${RL.barra(C, F, ctxL, franq, { placeholder: 'Local, ID de salón, franquiciado o código', antes: cs.length ? RL.sel(C, 'dd-corte', 'Corte', F.corte, cs.map((x) => [x.id, fd(x.fecha_corte)])) : '', extra: RL.sel(C, 'dd-fr', 'Franquiciado', F.fr || '', [['', 'Todos'], ...franqs, ...(F.fr && !franqs.some(([k]) => k === F.fr) ? [[F.fr, F.fr]] : [])], 'style="max-width:240px"') + RL.sel(C, 'dd-solo', 'Mostrar', F.solo, [['deuda', 'Con deuda'], ['todos', 'Todos'], ['sinlocal', 'Sin local']]) })}
      ${F.fr ? `<div class="sub" style="margin:0 0 10px;font-size:13px">${TABS[F.deResumen] ? `<a href="#" id="dd-sit">← Volver a ${TABS[F.deResumen]}</a> · ` : F.deResumen ? `<a href="#space-${sid}" id="dd-volver">← Volver a Resumen</a> · ` : ''}Solo la deuda de <b>${esc(franqs.find(([k]) => k === F.fr)?.[1] || F.fr)}</b>. <a href="#" id="dd-fr-x">Ver la de todos</a></div>` : ''}
      ${c ? `<div class="rl-kpis">
        <div><span>Deuda vencida</span><b class="${T('deuda_vencida') > 0 ? 'bad' : ''}">${eur(T('deuda_vencida'))}</b>${tPrev != null ? `<small>${T('deuda_vencida') - tPrev > 0 ? '+' : ''}${eur(T('deuda_vencida') - tPrev)} desde el ${fd(prev.fecha_corte)}</small>` : '<small>royalty ' + eur(T('royalty')) + ' · producto ' + eur(T('producto')) + '</small>'}</div>
        <div><span>Más de 180 días</span><b class="${T('mas_180') > 0 ? 'bad' : ''}">${eur(T('mas_180'))}</b><small>${list.filter((a) => a.mas_180 > 0).length} locales</small></div>
        <div><span>En plan de pagos, aparte</span><b>${eur(T('en_plan'))}</b><small>${eur(T('plan_vencido'))} en cuotas vencidas · ${list.filter((a) => a.en_plan > 0.5).length} locales</small></div>
        <div><span>No vencido</span><b>${eur(T('no_vencido'))}</b><small>total pendiente ${eur(T('total_pendiente'))}</small></div>
      </div>
      <div class="lc-wrap"><table class="lc-t"><thead><tr>${RL.colsHead(ctxL).replace('<th>ID de salón</th>', `<th data-sort="dni">ID de salón${RL.flecha(F, 'dni')}</th>`).replace('<th>Local</th>', `<th data-sort="local">Local${RL.flecha(F, 'local')}</th>`)}${th('deuda_vencida', 'Vencida', 'n sep')}${prev ? th('delta', 'Vs. ' + mes(prev.fecha_corte)) : ''}${th('royalty', 'Royalty')}${th('producto', 'Producto')}${th('en_plan', 'En plan')}${th('plan_vencido', 'Plan vencido')}${th('mas_180', '&gt;180 d')}${th('no_vencido', 'No vencido')}<th>Evolución</th>${th('manos', 'En manos de', '')}<th>Alertas</th></tr></thead><tbody>
      ${list.map((a) => { const l = L.get(a.local_id); const p = pv(a); const d = p == null ? null : a.deuda_vencida - p;
        return `<tr ${a.local_id ? `data-l="${a.local_id}"` : ''}>${RL.colsRow(C, l, ctxL, { codigo: a.codigo, nombre: a.salon, titular: a.franquiciado, am: a.am })}<td class="n sep ${a.deuda_vencida > 0 ? 'bad' : ''}"><b>${eur(a.deuda_vencida)}</b></td>${prev ? `<td class="n ${d > 0 ? 'bad' : d < 0 ? 'ok' : 'muted'}">${d ? (d > 0 ? '+' : '') + eur(d) : '—'}</td>` : ''}<td class="n">${eur(a.royalty)}</td><td class="n">${eur(a.producto)}</td><td class="n">${a.en_plan > 0.5 ? eur(a.en_plan) : ''}</td><td class="n">${eur(a.plan_vencido)}</td><td class="n ${a.mas_180 > 0 ? 'bad' : ''}">${eur(a.mas_180)}</td><td class="n">${eur(a.no_vencido)}</td><td>${spark(a.k)}</td><td>${manos(a)}</td><td><div class="dd-al">${esc([...a.alertas, ...[...a.plan].map((x) => 'Plan: ' + x)].join(' · '))}</div></td></tr>`; }).join('') || `<tr><td colspan="${nI + 11}"><div class="empty">No hay locales con estos filtros.</div></td></tr>`}
      </tbody>${list.length ? `<tfoot><tr><td colspan="${nI}">Total (${list.length} locales)</td><td class="n sep">${eur(T('deuda_vencida'))}</td>${prev ? `<td class="n">${tPrev != null ? eur(T('deuda_vencida') - tPrev) : ''}</td>` : ''}<td class="n">${eur(T('royalty'))}</td><td class="n">${eur(T('producto'))}</td><td class="n">${eur(T('en_plan'))}</td><td class="n">${eur(T('plan_vencido'))}</td><td class="n">${eur(T('mas_180'))}</td><td class="n">${eur(T('no_vencido'))}</td><td></td><td></td><td></td></tr></tfoot>` : ''}</table></div>` : `<div class="card"><h3>Carga el primer reporte</h3><p class="sub">Sube el «Reporte de deuda» que prepara contabilidad cada mes (Excel con la hoja «Deuda por Salón»). Cada corte queda guardado, así se ve la evolución mes a mes.</p></div>`}
      ${isAdmin() ? '<details class="card" id="dd-acc" style="margin-top:10px"><summary style="cursor:pointer;font-weight:700">Quién ve qué deuda</summary><div id="dd-acc-b" class="sub" style="margin-top:8px">Cargando…</div></details>' : ''}
    </div>`;
    const S = (id) => el.querySelector(id);
    RL.bindBarra(el, F, draw); RL.bindOrden(el, F, draw); pon(el);
    const acc = S('#dd-acc'); if (acc) { if (F.accOpen) acc.open = true; acc.ontoggle = () => { F.accOpen = acc.open; if (acc.open) panelAcceso(S('#dd-acc-b')); }; if (acc.open) panelAcceso(S('#dd-acc-b')); }
    S('#dd-corte') && (S('#dd-corte').onchange = (e) => { F.corte = +e.target.value; renderDeuda(el, sid, C); });
    S('#dd-fr').onchange = (e) => { F.fr = e.target.value; F.deResumen = false; draw(); };
    const quitaFr = () => { F.fr = ''; F.estado = 'vivos'; F.deResumen = false; };
    if (S('#dd-fr-x')) S('#dd-fr-x').onclick = (e) => { e.preventDefault(); quitaFr(); draw(); };
    if (S('#dd-volver')) S('#dd-volver').onclick = quitaFr;
    if (S('#dd-sit')) S('#dd-sit').onclick = (e) => { e.preventDefault(); C.S.ddTab = F.deResumen; quitaFr(); renderDeuda(el, sid, C); };
    S('#dd-solo').onchange = (e) => { F.solo = e.target.value; draw(); };
    el.querySelectorAll('tr[data-l]').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('select')) return; C.S.lcTab = 'deuda'; location.hash = 'local-' + tr.dataset.l; });
    el.querySelectorAll('[data-manos]').forEach((s) => { s.onclick = (e) => e.stopPropagation(); s.onchange = async () => {
      const id = +s.dataset.manos; let nota = null;
      if (s.value) nota = await C.ask('En manos de ' + s.value, 'Nota (opcional): qué se ha hecho o se espera', G[id]?.nota || '');
      const { error } = await C.sb.rpc('deuda_en_manos_local', { p_local: id, p_valor: s.value, p_nota: nota || null });
      if (error) return C.err(error);
      G[id] = { ...(G[id] || {}), local_id: id, en_manos_de: s.value || null, nota: nota ?? G[id]?.nota };
      C.toast('Guardado'); draw();
    }; });
    const up = S('#dd-up'); if (up) { const fi = S('#dd-file'); up.onclick = () => fi.click(); fi.onchange = () => fi.files[0] && importar(fi.files[0], () => { F.corte = null; renderDeuda(el, sid, C); }); }
  };
  draw();
}

/* ---------- quién ve qué deuda (solo administrador) ---------- */
async function panelAcceso(box) {
  const co = EMPRESA();
  const [{ data: acc, error }, { data: ls }] = await Promise.all([
    C.sb.from('deuda_acceso').select('email,ve').eq('company_id', co),
    C.sb.from('locales').select('responsable,responsable_email').eq('company_id', co).eq('propio', false).eq('estado', 'explotacion').not('responsable_email', 'is', null),
  ]);
  if (error) { box.textContent = error.message; return; }
  const ams = [...new Map((ls || []).map((l) => [String(l.responsable_email).toLowerCase(), l.responsable || l.responsable_email])).entries()].sort((a, z) => String(a[1]).localeCompare(String(z[1])));
  const franq = new Set((C.S.spaceMembers || []).filter((m) => m.space_id === 'franquicias').map((m) => m.email.toLowerCase()));
  const gente = [...new Map([...ams, ...[...franq].map((e) => [e, C.member(e)?.name || e])]).entries()].filter(([e]) => C.member(e)?.role !== 'admin').sort((a, z) => String(a[1]).localeCompare(String(z[1])));
  const tiene = (e, v) => (acc || []).some((a) => a.email.toLowerCase() === e && a.ve.toLowerCase() === v);
  box.innerHTML = `<p style="margin:0 0 8px">Cada área manager ve siempre la deuda de los salones que lleva. Aquí puedes darle además la de otro AM o la de toda la red.</p>
    <table class="dd-t"><thead><tr><th class="l">Persona</th><th>Toda la deuda</th>${ams.map(([, n]) => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>
    ${gente.map(([e, n]) => `<tr><td class="l">${esc(n)}</td><td><input type="checkbox" data-acc="${esc(e)}" data-ve="todo" ${tiene(e, 'todo') ? 'checked' : ''}></td>${ams.map(([a]) => `<td>${a === e ? '<span class="muted">propios</span>' : `<input type="checkbox" data-acc="${esc(e)}" data-ve="${esc(a)}" ${tiene(e, a) ? 'checked' : ''}>`}</td>`).join('')}</tr>`).join('') || '<tr><td class="l" colspan="3"><div class="empty">No hay nadie en Franquicias.</div></td></tr>'}
    </tbody></table>`;
  box.querySelectorAll('[data-acc]').forEach((x) => x.onchange = async () => {
    const row = { company_id: co, email: x.dataset.acc, ve: x.dataset.ve };
    const { error: e2 } = x.checked ? await C.sb.from('deuda_acceso').insert(row) : await C.sb.from('deuda_acceso').delete().eq('company_id', co).eq('email', row.email).eq('ve', row.ve);
    if (e2) { C.err(e2); x.checked = !x.checked; } else C.toast('Guardado');
  });
}

/* ---------- importación del reporte ---------- */
async function xlsxLib() {
  if (window.XLSX) return window.XLSX;
  await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar el lector de Excel')); document.head.appendChild(s); });
  return window.XLSX;
}
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// misma normalización que franq_clave() en la base de datos
const clave = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').trim();
const num = (v) => (v == null || v === '' ? 0 : typeof v === 'number' ? v : +String(v).replace(/\./g, '').replace(',', '.') || 0);
const isoD = (v) => (v instanceof Date ? new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

export function leerReporte(XLSX, wb) {
  const name = wb.SheetNames.find((n) => norm(n) === 'deuda por salon');
  if (!name) throw new Error('No encuentro la hoja «Deuda por Salón» en el Excel.');
  const A = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
  const hi = A.findIndex((r) => r && norm(r[0]) === 'area manager' && r.some((c) => norm(c) === 'salon'));
  if (hi < 0) throw new Error('La hoja «Deuda por Salón» no tiene la fila de títulos esperada (Área Manager, Salón…).');
  const H = A[hi].map(norm); const col = (...ns) => { for (const n of ns) { const i = H.indexOf(norm(n)); if (i >= 0) return i; } return -1; };
  const K = { am: col('Área Manager'), cat: col('Categoría'), marca: col('Marca'), salon: col('Salón'), cod: col('Cód. salón'), fr: col('Franquiciado'), rs: col('Razón social'), soc: col('Sociedad acreedora'), doc: col('Nº factura / VTO'), orig: col('Doc. origen'), vto: col('Fecha vto.'), dias: col('Días vencido'), clas: col('Clasificación'), dv: col('DEUDA VENCIDA'), roy: col('Royalty'), prod: col('Producto'), otros: col('Otros'), plv: col('Plan de pagos vencido'), nv: col('No vencido'), tp: col('Total pendiente'), plan: col('Plan de pagos'), al: col('Alerta impagados'), cobro: col('Forma cobro') };
  if (K.cod < 0 || K.dv < 0 || K.doc < 0) throw new Error('Faltan columnas clave (Cód. salón, Nº factura, DEUDA VENCIDA).');
  const out = new Map();
  for (const r of A.slice(hi + 1)) {
    if (!r || r[K.cod] == null || r[K.cod] === '') continue;
    const cod = String(r[K.cod]).trim(); const doc = String(r[K.doc] ?? '').trim();
    const resumen = /^sin deuda$/i.test(doc) || /factura\(s\)$/i.test(doc);
    if (resumen) {
      out.set(cod, { codigo: cod, area_manager: r[K.am], categoria: r[K.cat], marca: r[K.marca], salon: r[K.salon], franquiciado: r[K.fr], razon_social: r[K.rs], sociedad: r[K.soc],
        deuda_vencida: num(r[K.dv]), royalty: num(r[K.roy]), producto: num(r[K.prod]), otros: num(r[K.otros]), plan_vencido: num(r[K.plv]), no_vencido: num(r[K.nv]), total_pendiente: num(r[K.tp]),
        plan_pagos: r[K.plan] || null, alerta: r[K.al] || null, n_facturas: +(doc.match(/^(\d+)/)?.[1] || 0), forma_cobro: (K.cobro >= 0 && r[K.cobro]) || null, anio_generada: null, plan_no_vencido: 0, mas_180: 0, facturas: [], impagados: [] });
    } else {
      const s = out.get(cod); if (!s) continue;
      const f = { doc, origen: r[K.orig] ?? null, vto: isoD(r[K.vto]), dias: r[K.dias] == null ? null : +r[K.dias], clase: r[K.clas] ?? null, vencida: num(r[K.dv]), no_vencido: num(r[K.nv]), total: num(r[K.tp]) };
      s.facturas.push(f);
      if (/plan/i.test(f.clase || '')) s.plan_no_vencido += f.no_vencido; else if ((f.dias || 0) > 180) s.mas_180 += f.vencida; // lo que está en plan no es deuda vencida
    }
  }
  // deuda nacida en el año (hoja «Deuda generada 2026», «Deuda generada 2027»…): criterio de Financiero, por fecha de factura
  const nGen = wb.SheetNames.filter((n) => /^deuda generada \d{4}$/.test(norm(n))).sort().pop();
  if (nGen) {
    const anio = +norm(nGen).slice(-4);
    const B = XLSX.utils.sheet_to_json(wb.Sheets[nGen], { header: 1, raw: true, defval: null });
    const bi = B.findIndex((r) => r && norm(r[0]) === 'area manager' && r.some((c) => norm(c) === 'cod. salon'));
    const iC = bi < 0 ? -1 : B[bi].findIndex((c) => norm(c) === 'cod. salon'), iD = bi < 0 ? -1 : B[bi].findIndex((c) => /^nº factura/.test(norm(c)));
    if (iC >= 0 && iD >= 0) {
      const del = new Set(B.slice(bi + 1).filter((r) => r && r[iC] != null && r[iD] != null).map((r) => String(r[iC]).trim() + '|' + String(r[iD]).trim()));
      for (const s of out.values()) { s.anio_generada = anio; for (const f of s.facturas) if (del.has(s.codigo + '|' + f.doc)) f.gen = anio; }
    }
  }
  // impagados del año (hoja «Impagados 2026», «Impagados 2027»…): para el mayor de la ficha
  const nImp = wb.SheetNames.find((n) => /^impagados \d{4}$/.test(norm(n)));
  if (nImp) {
    const B = XLSX.utils.sheet_to_json(wb.Sheets[nImp], { header: 1, raw: true, defval: null });
    const bi = B.findIndex((r) => r && norm(r[0]) === 'area manager');
    if (bi >= 0) {
      const HB = B[bi].map(norm); const cb = (n) => HB.indexOf(norm(n));
      const I = { cod: cb('Cód. salón'), doc: cb('Nº impagado (IMP)'), fac: cb('Factura impagada'), tipo: cb('Tipo impagado'), clas: cb('Clasificación (factura impagada)'), fecha: cb('Fecha impagado'), imp: cb('Importe impagado'), est: cb('Estado'), pend: cb('Importe pendiente hoy') };
      for (const r of B.slice(bi + 1)) {
        if (!r || r[I.cod] == null || r[I.cod] === '') continue;
        const s = out.get(String(r[I.cod]).trim()); if (!s) continue;
        (s.impagados ||= []).push({ doc: r[I.doc] ?? null, factura: r[I.fac] ?? null, tipo: (I.clas >= 0 && r[I.clas]) || r[I.tipo] || null, fecha: isoD(r[I.fecha]), importe: num(r[I.imp]), estado: r[I.est] ?? null, pendiente: num(r[I.pend]) });
      }
    }
  }
  // fecha de corte (Portada: celda al lado de «Fecha de corte»)
  let corte = null;
  for (const n of wb.SheetNames) {
    const B = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }).slice(0, 30);
    for (const r of B) { const i = (r || []).findIndex((c) => norm(c) === 'fecha de corte'); if (i >= 0) { corte = (r.slice(i + 1).map(isoD).find(Boolean)) || null; if (corte) break; } }
    if (corte) break;
  }
  return { corte, salones: [...out.values()] };
}

async function importar(file, done) {
  try {
    C.toast('Leyendo el Excel…');
    const XLSX = await xlsxLib();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    let { corte, salones } = leerReporte(XLSX, wb);
    if (!salones.length) throw new Error('No he encontrado salones en la hoja «Deuda por Salón».');
    if (!corte) corte = await C.ask('Fecha de corte', 'No encuentro la fecha de corte en la portada. Escríbela (AAAA-MM-DD):', new Date().toISOString().slice(0, 10));
    if (!corte || !/^\d{4}-\d{2}-\d{2}$/.test(corte)) return;
    const total = salones.reduce((s, r) => s + r.deuda_vencida, 0);
    const { data: ya } = await C.sb.from('deuda_cortes').select('id').eq('company_id', EMPRESA()).eq('fecha_corte', corte).maybeSingle();
    if (!(await C.confirmBox('Cargar deuda', `Corte ${fd(corte)}: ${salones.length} salones y ${eur(total)} de deuda vencida.${ya ? ' Ya hay una carga de ese corte: se sustituye.' : ''}`))) return;
    if (ya) { const { error } = await C.sb.from('deuda_cortes').delete().eq('company_id', EMPRESA()).eq('id', ya.id); if (error) throw error; }
    const { data: c, error: e1 } = await C.sb.from('deuda_cortes').insert({ company_id: EMPRESA(), fecha_corte: corte, archivo: file.name, n_salones: salones.length,
      total_vencido: Math.round(total * 100) / 100, total_pendiente: Math.round(salones.reduce((s, r) => s + r.total_pendiente, 0) * 100) / 100 }).select('id').single();
    if (e1) throw e1;
    for (let i = 0; i < salones.length; i += 100) {
      const chunk = salones.slice(i, i + 100).map((r) => ({ ...r, company_id: EMPRESA(), corte_id: c.id, fecha_corte: corte, mas_180: Math.round(r.mas_180 * 100) / 100, plan_no_vencido: Math.round(r.plan_no_vencido * 100) / 100 }));
      const { error } = await C.sb.from('deuda_salon').insert(chunk); if (error) throw error;
    }
    const { data: sin, error: e2 } = await C.sb.rpc('deuda_casar', { p_corte: c.id }); if (e2) throw e2;
    C.toast(`Deuda cargada: ${salones.length} salones${sin ? ` · ${sin} sin local (filtro «Sin local»)` : ''}`);
    done && done();
  } catch (e) { C.err(e); }
}

/* ---------- mayor del año: royalty y producto, facturado / pendiente / cobrado por mes ----------
   Facturado: royalty de Finanzas (local_royalty) y compras a la central (compras_mes). Vienen sin IVA y la cartera de X3 lo lleva,
   así que a los salones de Península y Baleares se les suma el 21 % para poder restar (comprobado con las facturas de noviembre de 2026).
   Pendiente: facturas en cartera X3 al último corte, por mes de vencimiento. Ya no pendiente = facturado − pendiente (aproximado
   hasta tener el mayor de clientes de X3). Impagados: hoja «Impagados» del reporte, por fecha del impagado. */
const MES3 = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const IVA = 0.21;
const llevaIva = (l) => (!l?.pais || norm(l.pais) === 'espana') && !/^(35|38|51|52)/.test(String(l?.cp || '').trim()) && !/palmas|tenerife|ceuta|melilla/.test(norm(l?.provincia));
async function mayorHtml(localId, u, planes = [], bonos = [], gestion = null) {
  const Y = +String(u.fecha_corte).slice(0, 4); const mCorte = +String(u.fecha_corte).slice(5, 7);
  const [{ data: roy }, { data: cmp }, { data: loc }] = await Promise.all([
    C.sb.from('local_royalty').select('mes,importe,fuente').eq('company_id', EMPRESA()).eq('local_id', localId).gte('mes', `${Y}-01-01`).lte('mes', `${Y}-12-31`),
    C.sb.from('compras_mes').select('mes,importe').eq('company_id', EMPRESA()).eq('local_id', localId).eq('proveedor', 'central').gte('mes', `${Y}-01-01`).lte('mes', `${Y}-12-31`),
    C.sb.from('locales').select('pais,provincia,cp').eq('company_id', EMPRESA()).eq('id', localId).maybeSingle(),
  ]);
  const iva = llevaIva(loc), k = iva ? 1 + IVA : 1;
  const z = () => Array(12).fill(0); const mi = (d) => +String(d).slice(5, 7) - 1;
  const fRoy = z(), fProd = z(), pRoy = z(), pProd = z(), pOtr = z(), imp = z(), impP = z(); const hayRoy = z(), hayProd = z();
  const pPlan = z(); let antRoy = 0, antProd = 0, antOtr = 0, antPlan = 0, despPlan = 0;
  for (const r of roy || []) { fRoy[mi(r.mes)] += (+r.importe || 0) * k; hayRoy[mi(r.mes)] = 1; }
  for (const r of cmp || []) { fProd[mi(r.mes)] += (+r.importe || 0) * k; hayProd[mi(r.mes)] = 1; }
  for (const f of u.facturas || []) {
    const v = (+f.vencida || 0) + (+f.no_vencido || 0); if (!v) continue;
    const cl = /plan/i.test(f.clase || '') ? 'plan' : /royalty/i.test(f.clase || '') ? 'r' : /producto/i.test(f.clase || '') ? 'p' : 'o';
    const y = f.vto ? +f.vto.slice(0, 4) : Y - 1;
    if (cl === 'plan') { if (y < Y) antPlan += v; else if (y > Y) despPlan += v; else pPlan[mi(f.vto)] += v; continue; }
    if (y < Y) { if (cl === 'r') antRoy += v; else if (cl === 'p') antProd += v; else antOtr += v; continue; }
    if (y > Y) continue;
    (cl === 'r' ? pRoy : cl === 'p' ? pProd : pOtr)[mi(f.vto)] += v;
  }
  // planes firmados en Synqalia después del corte: X3 aún no los trae, sus cuotas salen del acuerdo (la parte de este salón)
  for (const a of planes) {
    if (!(+u.plan_firmado > 0) || String(a.firmado_at || a.decidido_at || '').slice(0, 10) <= u.fecha_corte) continue;
    const parte = +a.importe > 0 ? Math.min(1, +u.plan_firmado / +a.importe) : 0;
    for (const q of a.cuotas) { if (q.pagada) continue; const y = +q.vence.slice(0, 4), v = +q.importe * parte; if (y < Y) antPlan += v; else if (y > Y) despPlan += v; else pPlan[mi(q.vence)] += v; }
  }
  for (const x of u.impagados || []) { if (!x.fecha || +x.fecha.slice(0, 4) !== Y) continue; imp[mi(x.fecha)] += +x.importe || 0; impP[mi(x.fecha)] += +x.pendiente || 0; }
  const sinDetalle = !(u.facturas || []).length && (+u.total_pendiente || 0) !== 0;
  if (!(roy || []).length && !(cmp || []).length && !(u.facturas || []).length) return '';
  const n = (x) => (x ? Math.round(x).toLocaleString('es-ES', { useGrouping: 'always' }) : '');
  const meses = Array.from({ length: 12 }, (_, i) => i);
  const fila = (t, arr, cls = '', ant = null, solo = null) => `<tr class="${cls}"><td class="l">${t}</td><td class="ant">${ant == null ? '' : n(ant)}</td>${meses.map((i) => `<td class="${i + 1 > mCorte ? 'fut' : ''}">${solo && !solo[i] ? '' : n(arr[i])}</td>`).join('')}<td><b>${n(arr.reduce((a, b) => a + b, 0) + (ant || 0))}</b></td></tr>`;
  const cob = (f, p, hay) => f.map((x, i) => (hay[i] && i + 1 <= mCorte ? Math.max(0, x - p[i]) : 0));
  // el reporte no trae cobros: un mes sin nada pendiente no se da por pagado
  const ex = DS.explica(u, roy || [], bonos, gestion), mesY = (i) => `${Y}-${String(i + 1).padStart(2, '0')}`;
  const limpio = (i, deRoy) => (deRoy && bonos.some((x) => x.viva && x.desde && x.desde.slice(0, 7) <= mesY(i) && (!x.hasta || x.hasta.slice(0, 7) >= mesY(i))) ? '<span class="ds-pill plan mes" title="Mes con el royalty bonificado">Bonif.</span>'
    : deRoy && ex?.tipo === 'revisar' && ex.desde && mesY(i) >= ex.desde ? '<span class="ds-pill rev mes" title="No sale nada pendiente, pero nada demuestra que esté pagado">Revisar</span>' : '<span class="ds-pill mes" title="No sale nada pendiente de este mes">Sin pdte.</span>');
  const est = (f, p, hay, deRoy) => meses.map((i) => (i + 1 > mCorte ? '' : p[i] > 0.5 ? '<span class="dd-pill" style="background:#e2445c">Debe</span>' : hay[i] ? limpio(i, deRoy) : ''));
  // meses de este año con una bonificación de royalty ya acordada
  const bon = meses.map((i) => { const m = `${Y}-${String(i + 1).padStart(2, '0')}`, b = bonos.find((x) => x.viva && x.desde && x.desde.slice(0, 7) <= m && (!x.hasta || x.hasta.slice(0, 7) >= m)); return b ? `<span class="ds-pill plan mes">${esc(b.cuanto)}</span>` : ''; });
  const filaEst = (t, e) => `<tr class="est"><td class="l">${t}</td><td class="ant"></td>${e.map((x) => `<td>${x}</td>`).join('')}<td></td></tr>`;
  const fuenteRoy = (roy || [])[0]?.fuente || 'Finanzas';
  return `<div class="card"><h3>Mayor ${Y} · royalty y producto</h3>
    <p class="sub">Facturado: royalty de ${esc(fuenteRoy)}; producto = compras a la central${iva ? '; los dos con el 21 % de IVA sumado, como las facturas' : ''}. Pendiente: facturas en cartera X3 al corte del ${fd(u.fecha_corte)}, por mes de vencimiento. Ya no pendiente = facturado − pendiente: puede estar pagado, bonificado o pasado a un plan. Para saberlo hacen falta los cobros de X3.</p>
    ${ex?.tipo === 'revisar' ? `<div class="lc-note"><span><b>Por revisar.</b> ${esc(ex.txt)}. Puede haber pagado o tener un plan o una bonificación que no está en Acuerdos.</span></div>` : ''}
    ${sinDetalle ? '<div class="lc-note"><span>Este corte se cargó sin el detalle por factura: vuelve a subir el reporte de deuda con el botón de Red › Deuda y aquí saldrá lo pendiente de cada mes.</span></div>' : ''}
    <div style="overflow-x:auto"><table class="dd-t dd-may" data-nosort><thead><tr><th class="l"></th><th title="Pendiente de años anteriores">Antes de ${Y}</th>${MES3.map((m) => `<th>${m}</th>`).join('')}<th>Total</th></tr></thead><tbody>
      <tr class="grp"><td class="l" colspan="15">Royalty</td></tr>
      ${fila('Facturado', fRoy, '', null, hayRoy)}${fila('Pendiente', pRoy, 'pend', antRoy)}${fila('Ya no pendiente', cob(fRoy, pRoy, hayRoy), 'cob')}${filaEst('Situación', est(fRoy, pRoy, hayRoy, true))}
      ${bon.some(Boolean) ? filaEst('Bonificación acordada', bon) : ''}
      <tr class="grp"><td class="l" colspan="15">Producto</td></tr>
      ${fila('Facturado (central)', fProd, '', null, hayProd)}${fila('Pendiente', pProd, 'pend', antProd)}${fila('Ya no pendiente', cob(fProd, pProd, hayProd), 'cob')}${filaEst('Situación', est(fProd, pProd, hayProd))}
      ${pOtr.some(Boolean) || antOtr ? `<tr class="grp"><td class="l" colspan="15">Otros</td></tr>${fila('Pendiente', pOtr, 'pend', antOtr)}` : ''}
      ${pPlan.some(Boolean) || antPlan || despPlan ? `<tr class="grp"><td class="l" colspan="15">Plan de pagos · aparte de la deuda${despPlan ? ` · quedan además ${eur(despPlan)} en cuotas posteriores a ${Y}` : ''}</td></tr>${fila('Cuotas pendientes', pPlan, 'pend', antPlan)}` : ''}
      ${imp.some(Boolean) ? `<tr class="grp"><td class="l" colspan="15">Impagados (devoluciones del mes)</td></tr>${fila('Importe impagado', imp)}${fila('Sigue pendiente', impP, 'pend')}` : ''}
    </tbody></table></div></div>`;
}

/* ---------- pestaña Deuda de la ficha del local ---------- */
export async function fichaDeuda(localId, ctx) {
  C = ctx || C; css();
  const { data, error } = await C.sb.from('deuda_salon').select('*').eq('company_id', EMPRESA()).eq('local_id', localId).order('fecha_corte', { ascending: false }).limit(24);
  if (error) return `<div class="card"><h3>Deuda</h3><p class="sub">${esc(error.message)}</p></div>`;
  const bonos = await DS.bonosDe(C, localId), bono = DS.bonoHtml(C, bonos);
  const club = await clubDeLocal(C, localId);
  if (!data?.length) return `${bono}${club}<div class="card"><h3>Deuda</h3><p class="sub">No hay deuda cargada para este local. Si es una franquicia, revisa que tenga su código de salón (tercero X3 pedido) en Códigos.</p></div>`;
  const u = data[0]; const [G, planes] = await Promise.all([gestionLocal(), DS.planesDe(C, localId)]); const g = G[localId];
  u.facturas = DS.sinPlanFirmado(u); // lo pasado a un plan firmado tras el corte ya no es deuda
  const facts = (u.facturas || []).filter((f) => f.vencida || f.no_vencido);
  const neto = (re, si) => (+u.plan_firmado > 0 ? u.facturas.filter((f) => re.test(f.clase || '')).reduce((t, f) => t + (+f.vencida || 0), 0) : si);
  const mayor = await mayorHtml(localId, u, planes, bonos, g);
  return `<div data-sec="sit" style="display:grid;gap:12px">${bono}${DS.planHtml(C, u, planes)}<div class="dd-kpis" style="margin-bottom:0">
      <div><span>Deuda vencida · ${fd(u.fecha_corte)}</span><b class="${+u.deuda_neta > 0 ? 'bad' : ''}">${eur(u.deuda_neta)}</b>${DS.enPlan(u) > 0.5 ? '<small class="muted">sin el plan de pagos</small>' : ''}</div>
      <div><span>Royalty</span><b>${eur(neto(/royalty/i, u.royalty))}</b></div><div><span>Producto</span><b>${eur(neto(/producto/i, u.producto))}</b></div>
      <div><span>Plan de pagos vencido</span><b>${eur(u.plan_vencido)}</b></div><div><span>Más de 180 días</span><b>${eur(u.mas_180_neta)}</b></div><div><span>No vencido</span><b>${eur(u.no_vencido - u.plan_no_vencido)}</b></div>
      <div><span>En manos de</span><b>${g?.en_manos_de ? `<span class="dd-pill" style="background:${MANOS_COL[g.en_manos_de]}">${esc(g.en_manos_de)}</span>` : '—'}</b>${g?.nota ? `<small class="muted">${esc(g.nota)}</small>` : ''}</div>
    </div>
    ${u.alerta ? `<div class="lc-note"><span>${esc(u.alerta)}</span></div>` : ''}${club}</div>
    <div class="card" data-sec="evo"><h3>Evolución por mes</h3><table class="dd-t"><thead><tr><th class="l">Corte</th><th>Vencida</th><th>Royalty</th><th>Producto</th><th>&gt;180 d</th><th>No vencido</th><th>En plan</th><th>Plan vencido</th><th>Total pendiente</th></tr></thead><tbody>
      ${data.map((r) => `<tr><td class="l">${fd(r.fecha_corte)}</td><td class="${+r.deuda_neta > 0 ? 'bad' : ''}">${eur(r.deuda_neta)}</td><td>${eur(r.royalty)}</td><td>${eur(r.producto)}</td><td>${eur(r.mas_180_neta)}</td><td>${eur(r.no_vencido - r.plan_no_vencido)}</td><td>${eur(DS.enPlan(r))}</td><td>${eur(r.plan_vencido)}</td><td>${eur(r.total_pendiente)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="card" data-sec="fac"><h3>Facturas pendientes · corte ${fd(u.fecha_corte)}</h3><p class="sub">${esc(u.razon_social || u.franquiciado || '')} · ${esc(u.sociedad || '')}</p><table class="dd-t"><thead><tr><th class="l">Documento</th><th class="l">Origen</th><th class="l">Vencimiento</th><th>Días</th><th class="l">Tipo</th><th>Vencida</th><th>No vencido</th></tr></thead><tbody>
      ${facts.map((f) => `<tr><td class="l lc-dni">${esc(f.doc)}</td><td class="l lc-dni">${esc(f.origen || '')}</td><td class="l">${fd(f.vto)}</td><td>${f.dias ?? ''}</td><td class="l">${esc(f.clase || '')}</td><td class="${f.vencida > 0 ? 'bad' : ''}">${eur(f.vencida)}</td><td>${eur(f.no_vencido)}</td></tr>`).join('') || '<tr><td colspan="7" class="l"><div class="empty">Sin facturas pendientes.</div></td></tr>'}
    </tbody></table></div>${mayor ? `<div data-sec="mayor" style="display:grid;gap:12px">${mayor}</div>` : ''}`;
}
export const planFranquiciado = (localId, ctx) => DS.planFranquiciado(ctx, localId);
