/* Synqalia · Red · Deuda de franquiciados
   Cada mes se carga el «Reporte de deuda» de contabilidad (cartera Sage X3). Se lee en el navegador
   la hoja «Deuda por Salón» y se guarda una fila por salón y fecha de corte (deuda_cortes / deuda_salon).
   Vista mensual por franquiciado con su evolución y «En manos de» (Financiero, Legal, Franquicias, En plan de pago).
   La ficha del local muestra la deuda de ese salón. Quién ve qué lo decide el servidor (RLS). */

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const eur = (n) => (n == null || n === '' ? '' : new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(+n));
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const mes = (d) => { const [y, m] = String(d).split('-'); return ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][+m - 1] + '-' + y.slice(2); };
export const MANOS = ['Financiero', 'Legal', 'Franquicias', 'En plan de pago'];
const MANOS_COL = { Financiero: '#579bfc', Legal: '#df2f4a', Franquicias: '#fdab3d', 'En plan de pago': '#00c875' };
const puedeGestionar = () => isAdmin() || (C.S.spaces || []).some((s) => s.id === 'franquicias');

function css() {
  if (document.getElementById('dd-css')) return;
  const s = document.createElement('style'); s.id = 'dd-css';
  s.textContent = `
  .dd-kpis { display:grid; grid-template-columns:repeat(auto-fill,minmax(160px,1fr)); gap:10px; margin-bottom:14px; }
  .dd-kpis > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:10px 12px; display:grid; gap:2px; }
  .dd-kpis span { font-size:12px; color:var(--muted); } .dd-kpis b { font-size:18px; }
  table.dd-t { width:100%; border-collapse:collapse; font-size:13px; }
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
    const { data, error } = await C.sb.from('deuda_salon').select('id,corte_id,fecha_corte,codigo,local_id,area_manager,categoria,marca,salon,franquiciado,razon_social,deuda_vencida,royalty,producto,otros,plan_vencido,no_vencido,total_pendiente,mas_180,plan_pagos,alerta,n_facturas')
      .eq('company_id', EMPRESA()).in('corte_id', corteIds).order('id').range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function gestion() {
  const { data } = await C.sb.from('deuda_gestion').select('*').eq('company_id', EMPRESA());
  return Object.fromEntries((data || []).map((g) => [g.tercero, g]));
}

/* ---------- vista mensual por franquiciado ---------- */
export async function renderDeuda(el, sid, ctx) {
  C = ctx || C; css();
  el.innerHTML = `<div class="page">${C.headHtml('Deuda de franquiciados', 'Cargando…')}</div>`;
  let cs;
  try { cs = await cortes(); } catch (e) { el.innerHTML = `<div class="page">${C.headHtml('Deuda de franquiciados', '')}<div class="card"><h3>No puedes ver la deuda</h3><p class="sub">${esc(e.message || '')}</p></div></div>`; return; }
  const F = (C.S.ddF ||= { corte: cs[0]?.id || null, am: '', solo: 'deuda', q: '', abiertos: {} });
  if (!cs.some((c) => c.id === F.corte)) F.corte = cs[0]?.id || null;
  const idx = cs.findIndex((c) => c.id === F.corte);
  const hist = cs.slice(Math.max(0, idx), Math.max(0, idx) + 6).reverse();      // hasta 6 meses, del más antiguo al elegido
  const [rows, G] = await Promise.all([filas(hist.map((c) => c.id)), gestion()]);
  const cur = rows.filter((r) => r.corte_id === F.corte);
  const prev = idx >= 0 && cs[idx + 1] ? cs[idx + 1] : null;
  const ams = [...new Set(cur.map((r) => r.area_manager).filter(Boolean))].sort();
  const draw = () => {
    const q = F.q.trim().toLowerCase();
    let list = cur.filter((r) => (!F.am || r.area_manager === F.am) && (F.solo !== 'deuda' || +r.deuda_vencida > 0 || +r.total_pendiente > 0) && (F.solo !== 'sinlocal' || !r.local_id)
      && (!q || [r.salon, r.franquiciado, r.razon_social, r.codigo].some((x) => String(x || '').toLowerCase().includes(q))));
    // agrupar por franquiciado (razón social)
    const by = new Map();
    for (const r of list) { const k = r.razon_social || r.franquiciado || r.codigo; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    const sum = (a, k) => a.reduce((s, r) => s + (+r[k] || 0), 0);
    const evo = (rs) => hist.map((c) => sum(rows.filter((r) => r.corte_id === c.id && rs.some((x) => x.codigo === r.codigo)), 'deuda_vencida'));
    const spark = (v) => { const mx = Math.max(1, ...v.map((x) => Math.abs(x))); return `<span class="dd-spark" title="${esc(hist.map((c, i) => mes(c.fecha_corte) + ': ' + eur(v[i])).join(' · '))}">${v.map((x) => `<i style="height:${Math.max(2, Math.round(20 * Math.abs(x) / mx))}px;${x <= 0 ? 'opacity:.25' : ''}"></i>`).join('')}</span>`; };
    const prevDe = (rs) => prev ? sum(rows.filter((r) => r.corte_id === prev.id && rs.some((x) => x.codigo === r.codigo)), 'deuda_vencida') : null;
    const grupos = [...by.entries()].map(([k, rs]) => ({ k, rs, v: sum(rs, 'deuda_vencida') })).sort((a, z) => z.v - a.v);
    const tot = { v: sum(list, 'deuda_vencida'), r: sum(list, 'royalty'), p: sum(list, 'producto'), pl: sum(list, 'plan_vencido'), nv: sum(list, 'no_vencido'), m180: sum(list, 'mas_180') };
    const manosSel = (t) => { const g = G[t]; const v = g?.en_manos_de || ''; return puedeGestionar() ? `<select class="dd-sel" data-manos="${esc(t)}"><option value="">—</option>${MANOS.map((m) => `<option ${m === v ? 'selected' : ''}>${m}</option>`).join('')}</select>` : v ? `<span class="dd-pill" style="background:${MANOS_COL[v]}">${esc(v)}</span>` : ''; };
    const c = cs.find((x) => x.id === F.corte);
    el.innerHTML = `<div class="page">${C.headHtml('Deuda de franquiciados', c ? `Corte ${fd(c.fecha_corte)} · cargado ${fd(c.created_at)} · ${esc(c.archivo || '')}` : 'Aún no hay ninguna carga')}
      <div class="lc-bar">
        ${cs.length ? `<select class="input" id="dd-corte" style="width:auto">${cs.map((x) => `<option value="${x.id}" ${x.id === F.corte ? 'selected' : ''}>Corte ${fd(x.fecha_corte)}</option>`).join('')}</select>` : ''}
        <select class="input" id="dd-am" style="width:auto"><option value="">Todos los área managers</option>${ams.map((a) => `<option ${a === F.am ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
        <div class="lc-chips">${[['deuda', 'Con deuda'], ['todos', 'Todos'], ['sinlocal', 'Sin local']].map(([k, t]) => `<button data-solo="${k}" aria-pressed="${F.solo === k}">${t}</button>`).join('')}</div>
        <input class="input" id="dd-q" placeholder="Buscar salón, franquiciado o código" value="${esc(F.q)}">
        ${isAdmin() ? `<button class="btn primary" id="dd-up">Cargar reporte del mes</button><input type="file" id="dd-file" accept=".xlsx,.xlsm,.xls" hidden>` : ''}
      </div>
      ${c ? `<div class="dd-kpis">
        <div><span>Deuda vencida</span><b class="${tot.v > 0 ? 'bad' : ''}">${eur(tot.v)}</b>${prev ? `<small class="muted">${fd(prev.fecha_corte)}: ${eur(prevDe(list))}</small>` : ''}</div>
        <div><span>Royalty vencido</span><b>${eur(tot.r)}</b></div><div><span>Producto vencido</span><b>${eur(tot.p)}</b></div>
        <div><span>Plan de pagos vencido</span><b>${eur(tot.pl)}</b></div><div><span>Más de 180 días</span><b>${eur(tot.m180)}</b></div>
        <div><span>No vencido</span><b>${eur(tot.nv)}</b></div><div><span>Franquiciados · salones</span><b>${grupos.length} · ${list.length}</b></div>
      </div>
      <div class="lc-wrap"><table class="dd-t"><thead><tr><th class="l">Franquiciado / salón</th><th class="l">Área manager</th><th>Vencida</th><th>Royalty</th><th>Producto</th><th>Plan vencido</th><th>&gt;180 d</th><th>No vencido</th><th>Evolución</th><th class="l">En manos de</th><th class="l">Alertas</th></tr></thead><tbody>
      ${grupos.map((g) => { const open = F.abiertos[g.k] ?? g.rs.length === 1; const t = g.rs[0].codigo; const pv = prevDe(g.rs); const dv = pv == null ? '' : g.v - pv;
        return `<tr class="g" data-g="${esc(g.k)}"><td class="l">${g.rs.length > 1 ? (open ? '▾ ' : '▸ ') : ''}${esc(g.k)}${g.rs.length > 1 ? ` <span class="muted">(${g.rs.length})</span>` : ''}</td><td class="l">${esc([...new Set(g.rs.map((r) => r.area_manager))].join(', '))}</td><td class="${g.v > 0 ? 'bad' : ''}">${eur(g.v)}${dv ? `<div class="muted" style="font-size:11px;font-weight:400">${dv > 0 ? '+' : ''}${eur(dv)}</div>` : ''}</td><td>${eur(sum(g.rs, 'royalty'))}</td><td>${eur(sum(g.rs, 'producto'))}</td><td>${eur(sum(g.rs, 'plan_vencido'))}</td><td>${eur(sum(g.rs, 'mas_180'))}</td><td>${eur(sum(g.rs, 'no_vencido'))}</td><td>${spark(evo(g.rs))}</td><td class="l">${manosSel(t)}${G[t]?.nota ? `<div class="muted" style="font-size:11px;font-weight:400;white-space:normal">${esc(G[t].nota)}</div>` : ''}</td><td class="l"><div class="dd-al">${esc([...new Set(g.rs.map((r) => r.alerta).filter(Boolean))].join(' · '))}</div></td></tr>`
          + (open ? g.rs.map((r) => `<tr class="s" ${r.local_id ? `data-l="${r.local_id}"` : ''}><td class="l">${esc(r.salon || '')} <span class="lc-dni">${esc(r.codigo)}</span>${r.local_id ? '' : ' <span class="lc-rev" title="El código del salón no está en ninguna ficha: añádelo en Códigos de su local">sin local</span>'}</td><td class="l">${esc(r.marca || '')} · ${esc(r.categoria || '')}</td><td class="${+r.deuda_vencida > 0 ? 'bad' : ''}">${eur(r.deuda_vencida)}</td><td>${eur(r.royalty)}</td><td>${eur(r.producto)}</td><td>${eur(r.plan_vencido)}</td><td>${eur(r.mas_180)}</td><td>${eur(r.no_vencido)}</td><td>${spark(hist.map((c) => +(rows.find((x) => x.corte_id === c.id && x.codigo === r.codigo)?.deuda_vencida || 0)))}</td><td class="l muted">${esc(r.plan_pagos || '')}</td><td class="l"><div class="dd-al">${esc(r.alerta || '')}</div></td></tr>`).join('') : '');
      }).join('') || '<tr><td colspan="11" class="l"><div class="empty">No hay salones con estos filtros.</div></td></tr>'}
      </tbody></table></div>` : `<div class="card"><h3>Carga el primer reporte</h3><p class="sub">Sube el «Reporte de deuda» que prepara contabilidad cada mes (Excel con la hoja «Deuda por Salón»). Cada corte queda guardado, así se ve la evolución mes a mes.</p></div>`}
      ${isAdmin() ? '<details class="card" id="dd-acc" style="margin-top:14px"><summary style="cursor:pointer;font-weight:700">Quién ve qué deuda</summary><div id="dd-acc-b" class="sub" style="margin-top:8px">Cargando…</div></details>' : ''}
    </div>`;
    const S = (id) => el.querySelector(id);
    const acc = S('#dd-acc'); if (acc) { if (F.accOpen) acc.open = true; acc.ontoggle = () => { F.accOpen = acc.open; if (acc.open) panelAcceso(S('#dd-acc-b')); }; if (acc.open) panelAcceso(S('#dd-acc-b')); }
    S('#dd-corte') && (S('#dd-corte').onchange = (e) => { F.corte = +e.target.value; renderDeuda(el, sid, C); });
    S('#dd-am').onchange = (e) => { F.am = e.target.value; draw(); };
    S('#dd-q').oninput = (e) => { F.q = e.target.value; clearTimeout(F._t); F._t = setTimeout(() => { draw(); const i = el.querySelector('#dd-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
    el.querySelectorAll('[data-solo]').forEach((b) => b.onclick = () => { F.solo = b.dataset.solo; draw(); });
    el.querySelectorAll('tr.g').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('select')) return; const k = tr.dataset.g; const g = grupos.find((x) => x.k === k); F.abiertos[k] = !(F.abiertos[k] ?? g.rs.length === 1); draw(); });
    el.querySelectorAll('tr.s[data-l]').forEach((tr) => tr.onclick = () => { C.S.lcTab = 'deuda'; location.hash = 'local-' + tr.dataset.l; });
    el.querySelectorAll('[data-manos]').forEach((s) => s.onchange = async () => {
      const t = s.dataset.manos; let nota = null;
      if (s.value) nota = await C.ask('En manos de ' + s.value, 'Nota (opcional): qué se ha hecho o se espera', G[t]?.nota || '');
      const { error } = await C.sb.rpc('deuda_en_manos_de', { p_company: EMPRESA(), p_tercero_x3: t, p_valor: s.value, p_nota: nota || null });
      if (error) return C.err(error);
      G[t] = { ...(G[t] || {}), tercero: t, en_manos_de: s.value || null, nota: nota ?? G[t]?.nota };
      C.toast('Guardado'); draw();
    });
    const up = S('#dd-up'); if (up) { const fi = S('#dd-file'); up.onclick = () => fi.click(); fi.onchange = () => fi.files[0] && importar(fi.files[0], () => { C.S.ddF.corte = null; renderDeuda(el, sid, C); }); }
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
const num = (v) => (v == null || v === '' ? 0 : typeof v === 'number' ? v : +String(v).replace(/\./g, '').replace(',', '.') || 0);
const isoD = (v) => (v instanceof Date ? new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

export function leerReporte(XLSX, wb) {
  const name = wb.SheetNames.find((n) => norm(n) === 'deuda por salon');
  if (!name) throw new Error('No encuentro la hoja «Deuda por Salón» en el Excel.');
  const A = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
  const hi = A.findIndex((r) => r && norm(r[0]) === 'area manager' && r.some((c) => norm(c) === 'salon'));
  if (hi < 0) throw new Error('La hoja «Deuda por Salón» no tiene la fila de títulos esperada (Área Manager, Salón…).');
  const H = A[hi].map(norm); const col = (...ns) => { for (const n of ns) { const i = H.indexOf(norm(n)); if (i >= 0) return i; } return -1; };
  const K = { am: col('Área Manager'), cat: col('Categoría'), marca: col('Marca'), salon: col('Salón'), cod: col('Cód. salón'), fr: col('Franquiciado'), rs: col('Razón social'), soc: col('Sociedad acreedora'), doc: col('Nº factura / VTO'), orig: col('Doc. origen'), vto: col('Fecha vto.'), dias: col('Días vencido'), clas: col('Clasificación'), dv: col('DEUDA VENCIDA'), roy: col('Royalty'), prod: col('Producto'), otros: col('Otros'), plv: col('Plan de pagos vencido'), nv: col('No vencido'), tp: col('Total pendiente'), plan: col('Plan de pagos'), al: col('Alerta impagados') };
  if (K.cod < 0 || K.dv < 0 || K.doc < 0) throw new Error('Faltan columnas clave (Cód. salón, Nº factura, DEUDA VENCIDA).');
  const out = new Map();
  for (const r of A.slice(hi + 1)) {
    if (!r || r[K.cod] == null || r[K.cod] === '') continue;
    const cod = String(r[K.cod]).trim(); const doc = String(r[K.doc] ?? '').trim();
    const resumen = /^sin deuda$/i.test(doc) || /factura\(s\)$/i.test(doc);
    if (resumen) {
      out.set(cod, { codigo: cod, area_manager: r[K.am], categoria: r[K.cat], marca: r[K.marca], salon: r[K.salon], franquiciado: r[K.fr], razon_social: r[K.rs], sociedad: r[K.soc],
        deuda_vencida: num(r[K.dv]), royalty: num(r[K.roy]), producto: num(r[K.prod]), otros: num(r[K.otros]), plan_vencido: num(r[K.plv]), no_vencido: num(r[K.nv]), total_pendiente: num(r[K.tp]),
        plan_pagos: r[K.plan] || null, alerta: r[K.al] || null, n_facturas: +(doc.match(/^(\d+)/)?.[1] || 0), mas_180: 0, facturas: [] });
    } else {
      const s = out.get(cod); if (!s) continue;
      const f = { doc, origen: r[K.orig] ?? null, vto: isoD(r[K.vto]), dias: r[K.dias] == null ? null : +r[K.dias], clase: r[K.clas] ?? null, vencida: num(r[K.dv]), no_vencido: num(r[K.nv]), total: num(r[K.tp]) };
      s.facturas.push(f); if ((f.dias || 0) > 180) s.mas_180 += f.vencida;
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
      const chunk = salones.slice(i, i + 100).map((r) => ({ ...r, company_id: EMPRESA(), corte_id: c.id, fecha_corte: corte, mas_180: Math.round(r.mas_180 * 100) / 100 }));
      const { error } = await C.sb.from('deuda_salon').insert(chunk); if (error) throw error;
    }
    const { data: sin, error: e2 } = await C.sb.rpc('deuda_casar', { p_corte: c.id }); if (e2) throw e2;
    C.toast(`Deuda cargada: ${salones.length} salones${sin ? ` · ${sin} sin local (filtro «Sin local»)` : ''}`);
    done && done();
  } catch (e) { C.err(e); }
}

/* ---------- pestaña Deuda de la ficha del local ---------- */
export async function fichaDeuda(localId, ctx) {
  C = ctx || C; css();
  const { data, error } = await C.sb.from('deuda_salon').select('*').eq('company_id', EMPRESA()).eq('local_id', localId).order('fecha_corte', { ascending: false }).limit(24);
  if (error) return `<div class="card"><h3>Deuda</h3><p class="sub">${esc(error.message)}</p></div>`;
  if (!data?.length) return `<div class="card"><h3>Deuda</h3><p class="sub">No hay deuda cargada para este local. Si es una franquicia, revisa que tenga su código de salón (tercero X3 pedido) en Códigos.</p></div>`;
  const u = data[0]; const G = await gestion(); const g = G[u.codigo];
  const facts = (u.facturas || []).filter((f) => f.vencida || f.no_vencido);
  return `<div class="dd-kpis">
      <div><span>Deuda vencida · ${fd(u.fecha_corte)}</span><b class="${+u.deuda_vencida > 0 ? 'bad' : ''}">${eur(u.deuda_vencida)}</b></div>
      <div><span>Royalty</span><b>${eur(u.royalty)}</b></div><div><span>Producto</span><b>${eur(u.producto)}</b></div>
      <div><span>Plan de pagos vencido</span><b>${eur(u.plan_vencido)}</b></div><div><span>Más de 180 días</span><b>${eur(u.mas_180)}</b></div><div><span>No vencido</span><b>${eur(u.no_vencido)}</b></div>
      <div><span>En manos de</span><b>${g?.en_manos_de ? `<span class="dd-pill" style="background:${MANOS_COL[g.en_manos_de]}">${esc(g.en_manos_de)}</span>` : '—'}</b>${g?.nota ? `<small class="muted">${esc(g.nota)}</small>` : ''}</div>
    </div>
    ${u.alerta || u.plan_pagos ? `<div class="lc-note"><span>${esc([u.alerta, u.plan_pagos].filter(Boolean).join(' · '))}</span></div>` : ''}
    <div class="card"><h3>Evolución por mes</h3><table class="dd-t"><thead><tr><th class="l">Corte</th><th>Vencida</th><th>Royalty</th><th>Producto</th><th>Plan vencido</th><th>&gt;180 d</th><th>No vencido</th><th>Total pendiente</th></tr></thead><tbody>
      ${data.map((r) => `<tr><td class="l">${fd(r.fecha_corte)}</td><td class="${+r.deuda_vencida > 0 ? 'bad' : ''}">${eur(r.deuda_vencida)}</td><td>${eur(r.royalty)}</td><td>${eur(r.producto)}</td><td>${eur(r.plan_vencido)}</td><td>${eur(r.mas_180)}</td><td>${eur(r.no_vencido)}</td><td>${eur(r.total_pendiente)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="card"><h3>Facturas pendientes · corte ${fd(u.fecha_corte)}</h3><p class="sub">${esc(u.razon_social || u.franquiciado || '')} · ${esc(u.sociedad || '')}</p><table class="dd-t"><thead><tr><th class="l">Documento</th><th class="l">Origen</th><th class="l">Vencimiento</th><th>Días</th><th class="l">Tipo</th><th>Vencida</th><th>No vencido</th></tr></thead><tbody>
      ${facts.map((f) => `<tr><td class="l lc-dni">${esc(f.doc)}</td><td class="l lc-dni">${esc(f.origen || '')}</td><td class="l">${fd(f.vto)}</td><td>${f.dias ?? ''}</td><td class="l">${esc(f.clase || '')}</td><td class="${f.vencida > 0 ? 'bad' : ''}">${eur(f.vencida)}</td><td>${eur(f.no_vencido)}</td></tr>`).join('') || '<tr><td colspan="7" class="l"><div class="empty">Sin facturas pendientes.</div></td></tr>'}
    </tbody></table></div>`;
}
