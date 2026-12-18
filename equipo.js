/* Synqalia · Equipo de salones (facturación por profesional desde Maxneo)
   - Árbol: área manager › marca › salón › profesional (su ficha mes a mes), o directo al salón.
   - Datos: equipo_salon_mes, equipo_prof_mes, equipo_desglose_mes (RLS: admin todo; cada área manager solo los locales que lleva hoy).
   - Carga (solo admin, Red › Carga de Maxneo): el JSON que se saca de Maxneo › Estadísticas › Análisis de salones.
     Se lee en el navegador y se guarda en trozos con equipo_cargar(). Más adelante: el Excel diario de Maxneo y su API. */

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const nf = (n, d = 0) => (n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d }));
const eur = (n) => (n == null || !isFinite(n) ? '—' : nf(n) + ' €');
const vs = (a, b) => (!b ? (a ? 'nuevo' : '—') : (a >= b ? '↑ ' : '↓ ') + nf(Math.abs(a / b - 1) * 100, 1) + ' %');
const cls = (a, b) => (!b ? '' : a >= b ? 'eq-ok' : 'eq-bad');

function css() {
  if (document.getElementById('eq-css')) return;
  const s = document.createElement('style'); s.id = 'eq-css';
  s.textContent = `
  .eq-bar { display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-bottom:12px; }
  .eq-bar label { display:grid; gap:3px; font-size:11px; color:var(--muted); font-weight:700; text-transform:uppercase; }
  .eq-crumbs { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:12px; font-size:14px; }
  .eq-crumbs button { border:0; background:none; color:var(--accent, #0f766e); cursor:pointer; font:inherit; padding:4px 0; text-decoration:underline; }
  .eq-k { display:grid; grid-template-columns:repeat(auto-fill,minmax(150px,1fr)); gap:10px; margin-bottom:14px; }
  .eq-k > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:12px; }
  .eq-k .t { font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; }
  .eq-k .v { font-size:21px; font-weight:800; margin-top:4px; }
  .eq-k .s { font-size:12px; color:var(--muted); margin-top:3px; }
  .eq-ok { color:#15803d !important; } .eq-bad { color:#b91c1c !important; }
  .eq-wrap { overflow-x:auto; background:var(--panel); border:1px solid var(--line); border-radius:12px; margin-bottom:14px; }
  table.eq-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.eq-t th { text-align:right; font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; padding:8px; border-bottom:1px solid var(--line); white-space:nowrap; }
  table.eq-t td { text-align:right; padding:7px 8px; border-bottom:1px solid var(--line); white-space:nowrap; }
  table.eq-t th.l, table.eq-t td.l { text-align:left; }
  table.eq-t tr[data-i] { cursor:pointer; } table.eq-t tr[data-i]:hover td { background:var(--soft); }
  table.eq-t .c { display:block; color:var(--muted); font-size:12px; }
  .eq-b { height:5px; background:var(--soft); border-radius:3px; margin-top:4px; min-width:90px; } .eq-b i { display:block; height:5px; border-radius:3px; background:#0f766e; }
  .eq-ch { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:14px; margin-bottom:14px; }
  .eq-row { display:grid; grid-template-columns:10em minmax(0,1fr) 6.5em; gap:8px; align-items:center; font-size:13px; padding:3px 0; }
  .eq-row .r { height:12px; background:#0f766e; border-radius:3px; } .eq-row .v { text-align:right; }
  .eq-ev { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:4px; align-items:end; height:140px; border-bottom:1px solid var(--line); }
  .eq-ev div { display:flex; gap:2px; align-items:end; height:100%; } .eq-ev i { flex:1; border-radius:3px 3px 0 0; }
  .eq-evl { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:4px; font-size:11px; color:var(--muted); text-align:center; }
  .eq-drop { border:2px dashed var(--line); border-radius:12px; padding:22px; text-align:center; background:var(--panel); cursor:pointer; display:block; }
  `;
  document.head.appendChild(s);
}

async function todo(q) { const out = []; for (let f = 0; ; f += 1000) { const { data, error } = await q().range(f, f + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) break; } return out; }

/* ---------- datos ---------- */
async function cargarDatos(anio) {
  const co = EMPRESA(); const d0 = `${anio}-01-01`, d1 = `${anio}-12-31`;
  let [sal, prof, des, locs, cg, fr] = await Promise.all([
    todo(() => C.sb.from('equipo_salon_mes').select('mx_shop,local_id,salon,marca,mes,facturacion,facturacion_py,tickets,tickets_py,carga_id').eq('company_id', co).gte('mes', d0).lte('mes', d1).order('id')),
    todo(() => C.sb.from('equipo_prof_mes').select('mx_shop,local_id,mes,prof_id,nombre,categoria,servicios,productos,total_py,ocupacion,horas,tickets').eq('company_id', co).gte('mes', d0).lte('mes', d1).order('id')),
    todo(() => C.sb.from('equipo_desglose_mes').select('mx_shop,mes,tipo,prof_id,etiqueta,importe,importe_py').eq('company_id', co).gte('mes', d0).lte('mes', d1).order('id')),
    todo(() => C.sb.from('locales').select('id,nombre,marca,ciudad,responsable,responsable_email,propio').eq('company_id', co).order('id')),
    C.sb.from('equipo_cargas').select('*').eq('company_id', co).order('created_at', { ascending: false }).limit(5),
    C.sb.from('equipo_cargas').select('id').eq('company_id', co).eq('fuente', 'maxneo_franquicias'),
  ]);
  const L = new Map(locs.map((l) => [l.id, l]));
  // Este cuadro es de salones propios: fuera las franquicias (ficha no propia o carga de franquicias).
  const cFr = new Set((fr.data || []).map((x) => x.id));
  sal = sal.filter((r) => (r.local_id ? L.get(r.local_id)?.propio !== false : !cFr.has(r.carga_id)));
  const shops = new Map();
  for (const r of sal) {
    const l = L.get(r.local_id) || {};
    if (!shops.has(r.mx_shop)) shops.set(r.mx_shop, { id: r.mx_shop, local_id: r.local_id, n: l.nombre || r.salon, marca: l.marca || r.marca || 'Sin marca', city: l.ciudad || '', am: l.responsable || 'Sin área manager', am_email: (l.responsable_email || '').toLowerCase(), m: {} });
    shops.get(r.mx_shop).m[r.mes.slice(0, 7)] = { t: +r.facturacion || 0, py: +r.facturacion_py || 0, tk: r.tickets || 0, st: [], fam: [], br: [] };
  }
  for (const r of prof) { const m = shops.get(r.mx_shop)?.m[r.mes.slice(0, 7)]; if (m) m.st.push(r); }
  for (const r of des) { const m = shops.get(r.mx_shop)?.m[r.mes.slice(0, 7)]; if (m && !r.prof_id) (r.tipo === 'familia_servicio' ? m.fam : m.br).push([r.etiqueta, +r.importe || 0, +r.importe_py || 0]); }
  const meses = [...new Set(sal.map((r) => r.mes.slice(0, 7)))].sort();
  return { shops: [...shops.values()], meses, cargas: cg.data || [] };
}

function agg(st) {
  let s = 0, p = 0, py = 0, h = 0, t = 0, oh = 0, ow = 0;
  for (const r of st) { s += +r.servicios || 0; p += +r.productos || 0; py += +r.total_py || 0; h += +r.horas || 0; t += r.tickets || 0; if (r.ocupacion != null) { oh += r.ocupacion * (+r.horas || 0); ow += +r.horas || 0; } }
  return { tot: s + p, s, p, py, eh: h ? (s + p) / h : null, tm: t ? (s + p) / t : null, occ: ow ? oh / ow : null, n: st.length };
}
function shopAgg(ss, mk) {
  const a = agg(ss.flatMap((x) => x.m[mk]?.st || []));
  a.tot = ss.reduce((u, x) => u + (x.m[mk]?.t || 0), 0); a.py = ss.reduce((u, x) => u + (x.m[mk]?.py || 0), 0);
  const tk = ss.reduce((u, x) => u + (x.m[mk]?.tk || 0), 0); a.tm = tk ? a.tot / tk : null;
  return a;
}

/* ---------- pantalla ---------- */
export async function renderDashboard(el, sid, ctx) {
  C = ctx || C; css();
  el.innerHTML = `<div class="page">${C.headHtml('Equipo de salones', 'Cargando…')}</div>`;
  const F = (C.S.eqF ||= { anio: new Date().getFullYear(), am: '', mes: '', path: [] });
  let D;
  try { D = await cargarDatos(F.anio); } catch (e) { el.innerHTML = `<div class="page">${C.headHtml('Equipo de salones', '')}<div class="card"><h3>No puedes ver estos datos</h3><p class="sub">${esc(e.message || '')}</p></div></div>`; return; }
  if (!D.shops.length) {
    el.innerHTML = `<div class="page">${C.headHtml('Equipo de salones', '')}<div class="card"><h3>Aún no hay datos de Maxneo de ${F.anio}</h3><p class="sub">${isAdmin() ? 'Súbelos en Red › Carga de Maxneo.' : 'Jaime los carga a cada cierre de mes y aquí verás tus salones.'}</p></div></div>`;
    C.bindMenu?.(el); return;
  }
  if (!F.mes || !D.meses.includes(F.mes)) F.mes = D.meses[D.meses.length - 1];
  const me = (C.S.me.email || '').toLowerCase();
  const ams = [...new Set(D.shops.map((s) => s.am))].sort();
  const draw = () => {
    // Llegada desde el P&L (Cuenta del salón): path ['@local', local_id] → [marca, tienda Maxneo]
    if (F.path[0] === '@local') { const s0 = D.shops.find((x) => x.local_id === +F.path[1]); F.path = s0 ? [s0.marca, s0.id] : []; if (!s0) C.toast('Este salón no tiene datos de Maxneo'); }
    let S = D.shops;
    if (isAdmin()) { if (F.am) S = S.filter((s) => s.am === F.am); }
    else { const mios = S.filter((s) => s.am_email === me); if (mios.length) S = mios; }
    const mk = F.mes; const mi = +mk.slice(5, 7) - 1;
    const top = isAdmin() ? (F.am || 'Toda la red propia') : 'Mis salones';
    const crumbs = [[top, 0]]; let rows = []; let a; let body = '';
    const tabla = (list, head) => {
      list.sort((x, y) => y.a.tot - x.a.tot); const mx = Math.max(1, ...list.map((r) => r.a.tot)); const off = rows.length; rows.push(...list);
      return `<div class="eq-wrap"><table class="eq-t"><thead><tr><th class="l">${head}</th><th>Facturación</th><th>vs ${F.anio - 1}</th><th>Servicios</th><th>Producto</th><th>Ocupación</th><th>€/hora</th><th>Ticket medio</th></tr></thead><tbody>${list.map((r, i) => `<tr data-i="${off + i}" tabindex="0"><td class="l"><b>${esc(r.l)}</b><span class="c">${esc(r.c)}</span><div class="eq-b"><i style="width:${(r.a.tot / mx * 100).toFixed(1)}%"></i></div></td><td>${eur(r.a.tot)}</td><td class="${cls(r.a.tot, r.a.py)}">${vs(r.a.tot, r.a.py)}</td><td>${eur(r.a.s)}</td><td>${eur(r.a.p)}</td><td>${r.a.occ == null ? '—' : nf(r.a.occ) + ' %'}</td><td>${eur(r.a.eh)}</td><td>${eur(r.a.tm)}</td></tr>`).join('')}</tbody></table></div>`;
    };
    const barras = (items, tit) => {
      items = items.filter((x) => x[1] > 0).sort((x, y) => y[1] - x[1]).slice(0, 12); if (!items.length) return '';
      const mx = Math.max(...items.map((x) => x[1]));
      return `<div class="card"><h3>${tit}</h3>${items.map(([l, v, py]) => `<div class="eq-row" title="${esc(F.anio - 1)}: ${esc(eur(py))}"><span>${esc(l)}</span><div class="r" style="width:${(v / mx * 100).toFixed(1)}%"></div><span class="v">${eur(v)}</span></div>`).join('')}</div>`;
    };
    const sumBy = (ss, key) => { const m = {}; for (const x of ss) for (const [l, v, py] of (x.m[mk]?.[key] || [])) { m[l] ||= [l, 0, 0]; m[l][1] += v; m[l][2] += py; } return Object.values(m); };
    const evo = (ser) => { const mx = Math.max(1, ...ser.flat()); return `<div class="card"><h3>Mes a mes · ${F.anio} (verde) y ${F.anio - 1} (gris)</h3><div class="eq-ev">${ser.map(([x, y]) => `<div><i style="height:${(y / mx * 100).toFixed(1)}%;background:var(--line)" title="${F.anio - 1}: ${eur(y)}"></i><i style="height:${(x / mx * 100).toFixed(1)}%;background:#0f766e" title="${F.anio}: ${eur(x)}"></i></div>`).join('')}</div><div class="eq-evl">${MES.map((m) => `<span>${m}</span>`).join('')}</div></div>`; };
    const mkOf = (k) => `${F.anio}-${String(k + 1).padStart(2, '0')}`;
    const P = F.path;
    if (!P.length) {
      a = shopAgg(S, mk); const marcas = [...new Set(S.map((s) => s.marca))];
      body = `<h3>Por marca</h3>` + tabla(marcas.map((m) => { const ss = S.filter((s) => s.marca === m); return { l: m, c: ss.length + ' salones', a: shopAgg(ss, mk), go: [m] }; }), 'Marca')
        + `<h3>O directamente al salón</h3>` + tabla(S.map((s) => ({ l: s.n, c: `${s.marca} · ${s.am}`, a: shopAgg([s], mk), go: [s.marca, s.id] })), 'Salón')
        + evo(MES.map((_, k) => [S.reduce((u, x) => u + (x.m[mkOf(k)]?.t || 0), 0), S.reduce((u, x) => u + (x.m[mkOf(k)]?.py || 0), 0)]));
    } else if (P.length === 1) {
      const ss = S.filter((s) => s.marca === P[0]); crumbs.push([P[0], 1]); a = shopAgg(ss, mk);
      body = tabla(ss.map((s) => ({ l: s.n, c: `${s.city} · ${s.am}`, a: shopAgg([s], mk), go: [s.marca, s.id] })), 'Salón')
        + `<div class="eq-ch">${barras(sumBy(ss, 'fam'), 'Servicios por familia')}${barras(sumBy(ss, 'br'), 'Producto por marca')}</div>`;
    } else {
      const s = D.shops.find((x) => x.id === P[1]); if (!s) { F.path = []; draw(); return; }
      crumbs.push([P[0], 1], [s.n, 2]);
      if (P.length === 2) {
        a = shopAgg([s], mk); const st = s.m[mk]?.st || [];
        body = tabla(st.map((r) => ({ l: r.nombre, c: r.categoria || '', a: agg([r]), go: [s.marca, s.id, r.prof_id] })), 'Profesional')
          + `<div class="eq-ch">${barras(s.m[mk]?.fam || [], 'Servicios por familia')}${barras(s.m[mk]?.br || [], 'Producto por marca')}</div>`
          + evo(MES.map((_, k) => [s.m[mkOf(k)]?.t || 0, s.m[mkOf(k)]?.py || 0]));
      } else {
        const id = P[2];
        const porMes = MES.map((_, k) => D.shops.flatMap((x) => (x.m[mkOf(k)]?.st || []).filter((r) => r.prof_id === id).map((r) => [x.n, r])));
        const una = porMes.flat()[0]; const nom = una ? una[1].nombre : 'Profesional'; crumbs.push([nom, 3]);
        a = agg(porMes[mi].map((q) => q[1]));
        const salones = [...new Set(porMes.flat().map((q) => q[0]))];
        body = `<div class="card"><h3>${esc(nom)} · ${esc(una ? una[1].categoria || '' : '')}</h3><p class="sub">Ha facturado en ${F.anio} en: ${esc(salones.join(', '))}. Las familias de servicio por profesional llegarán con el informe diario de Maxneo.</p></div>`
          + `<div class="eq-wrap"><table class="eq-t"><thead><tr><th class="l">Mes</th><th>Facturación</th><th>vs ${F.anio - 1}</th><th>Servicios</th><th>Producto</th><th>Ocupación</th><th>€/hora</th><th>Tickets</th></tr></thead><tbody>${porMes.map((l, k) => { if (!l.length) return ''; const x = agg(l.map((q) => q[1])); const t = l.reduce((u, q) => u + (q[1].tickets || 0), 0); return `<tr><td class="l">${MES[k]}</td><td>${eur(x.tot)}</td><td class="${cls(x.tot, x.py)}">${vs(x.tot, x.py)}</td><td>${eur(x.s)}</td><td>${eur(x.p)}</td><td>${x.occ == null ? '—' : nf(x.occ) + ' %'}</td><td>${eur(x.eh)}</td><td>${nf(t)}</td></tr>`; }).join('')}</tbody></table></div>`
          + evo(porMes.map((l) => { const x = agg(l.map((q) => q[1])); return [x.tot, x.py]; }));
      }
    }
    const k = (t, v, s, c = '') => `<div><div class="t">${t}</div><div class="v">${v}</div><div class="s ${c}">${s}</div></div>`;
    const carga = D.cargas[0];
    el.innerHTML = `<div class="page">${C.headHtml('Equipo de salones', `Datos de Maxneo, importes con IVA · ${MES[mi]} ${F.anio}${carga ? ` · cargado el ${C.fmtD(carga.created_at.slice(0, 10))}` : ''}`)}
      <div class="eq-bar">
        ${isAdmin() ? `<label>Área manager<select class="input" id="eq-am"><option value="">Toda la red propia</option>${ams.map((x) => `<option ${x === F.am ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>` : ''}
        <label>Mes<select class="input" id="eq-mes">${D.meses.map((m) => `<option value="${m}" ${m === mk ? 'selected' : ''}>${MES[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}</option>`).join('')}</select></label>
      </div>
      <nav class="eq-crumbs">${crumbs.map(([l, d], i) => i === crumbs.length - 1 ? `<b>${esc(l)}</b>` : `<button data-d="${d}">${esc(l)}</button> ›`).join(' ')}</nav>
      <div class="eq-k">${k('Facturación', eur(a.tot), vs(a.tot, a.py) + ' vs ' + (F.anio - 1), cls(a.tot, a.py))}${k('Servicios', eur(a.s), '')}${k('Producto', eur(a.p), a.tot ? nf(a.p / a.tot * 100, 1) + ' % del total' : '')}${k('Ocupación', a.occ == null ? '—' : nf(a.occ, 1) + ' %', '')}${k('€ / hora trabajada', eur(a.eh), '')}${k('Ticket medio', eur(a.tm), '')}${k('Profesionales con venta', nf(a.n), '')}</div>
      ${body}</div>`;
    C.bindMenu?.(el);
    el.querySelector('#eq-am')?.addEventListener('change', (e) => { F.am = e.target.value; F.path = []; draw(); });
    el.querySelector('#eq-mes').addEventListener('change', (e) => { F.mes = e.target.value; draw(); });
    el.querySelectorAll('.eq-crumbs button').forEach((b) => b.addEventListener('click', () => { F.path = F.path.slice(0, +b.dataset.d); draw(); }));
    const open = (tr) => { const r = rows[+tr.dataset.i]; if (r) { F.path = r.go; draw(); window.scrollTo(0, 0); } };
    el.querySelectorAll('tr[data-i]').forEach((tr) => { tr.addEventListener('click', () => open(tr)); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(tr); }); });
  };
  draw();
}

/* ---------- carga (solo admin) ---------- */
// Convierte el JSON leído del panel de Maxneo ({ shops, data: { 'shop|AAAA-MM|tab.cell': {...} } }) en filas.
export function filasDesdePanel(d) {
  const D = d.data || {}; const shops = new Map((d.shops || []).filter((s) => !s.isFranchise).map((s) => [String(s.id), s]));
  const salones = [], profesionales = [], desgloses = []; const meses = new Set();
  for (const key of Object.keys(D)) {
    const [sid, mk, cell] = key.split('|'); if (cell !== 'sales.revenue' || !shops.has(sid)) continue;
    const s = shops.get(sid); const g = (c) => D[`${sid}|${mk}|${c}`]; const mes = mk + '-01';
    const it = g('sales.revenue').items?.[0] || {}; const tk = g('sales.tickets')?.items?.[0] || {};
    const perf = (g('team.performance')?.rows || []).filter((r) => r.cur?.amount);
    if (!it.value && !perf.length) continue;
    meses.add(mes);
    const nt = g('sales.revenue').items?.[1] || {};
    salones.push({ mx_shop: sid, salon: (s.name || '').trim(), marca: s.brandName, mes, facturacion: it.value, facturacion_py: it.compare?.value ?? null, facturacion_neta: nt.value ?? null, facturacion_neta_py: nt.compare?.value ?? null, tickets: tk.value ?? null, tickets_py: tk.compare?.value ?? null });
    for (const r of perf) profesionales.push({ mx_shop: sid, mes, prof_id: String(r.id), nombre: r.name, categoria: r.category, servicios: r.cur.services, productos: r.cur.products, total_py: r.cmp?.amount ?? null, ocupacion: r.cur.occupancy, horas: r.cur.hours, tickets: r.cur.tickets });
    for (const f of g('services.families')?.rows || []) desgloses.push({ mx_shop: sid, mes, tipo: 'familia_servicio', etiqueta: f.label, importe: f.revenue, importe_py: f.compare ?? null, unidades: f.units ?? null });
    for (const b of g('products.groups')?.views?.[0]?.rows || []) desgloses.push({ mx_shop: sid, mes, tipo: 'marca_producto', etiqueta: b.label, importe: b.revenue, importe_py: b.kpi?.compare?.value ?? null, unidades: b.units ?? null });
  }
  const ms = [...meses].sort();
  return { salones, profesionales, desgloses, desde: ms[0], hasta: ms.length ? new Date(+ms[ms.length - 1].slice(0, 4), +ms[ms.length - 1].slice(5, 7), 0).toLocaleDateString('sv-SE') : null };
}

export async function renderCarga(el, sid, ctx) {
  C = ctx || C; css();
  if (!isAdmin()) { el.innerHTML = `<div class="page">${C.headHtml('Carga de Maxneo', '')}<div class="card"><div class="empty">Solo Jaime carga los datos de Maxneo.</div></div></div>`; return; }
  const [cg, sl] = await Promise.all([
    C.sb.from('equipo_cargas').select('*').eq('company_id', EMPRESA()).order('created_at', { ascending: false }).limit(10),
    C.sb.from('equipo_salon_mes').select('mx_shop,salon').eq('company_id', EMPRESA()).is('local_id', null).limit(2000),
  ]);
  const cargas = cg.data || []; const sin = [...new Map((sl.data || []).map((r) => [r.mx_shop, r])).values()];
  el.innerHTML = `<div class="page">${C.headHtml('Carga de Maxneo · equipo de salones', 'Sube el archivo que se saca de Maxneo › Estadísticas › Análisis de salones: facturación por salón y profesional, familias de servicio y marcas de producto.', '<button class="btn" id="eq-godash">Ver el equipo</button>')}
    <label class="eq-drop"><input type="file" id="eq-file" accept=".json" hidden><b>Elegir el archivo de Maxneo</b><br><span class="sub">Por ejemplo maxneo-propios-2026.json</span></label>
    <div id="eq-msg" style="margin-top:14px"></div>
    ${sin.length ? `<div class="card" style="margin-top:14px"><h3>Salones de Maxneo sin local (${sin.length})</h3><p class="sub">Añade en la ficha del local el código «Maxneo» con este número y se casará en la próxima carga.</p>${sin.map((r) => `<div class="sub">${esc(r.salon || '')} · Maxneo ${esc(r.mx_shop)}</div>`).join('')}</div>` : ''}
    ${cargas.length ? `<div class="card" style="margin-top:14px"><h3>Cargas</h3>${cargas.map((c) => `<div class="sub">${C.fmtD(c.created_at.slice(0, 10))} · ${esc(c.archivo || '')} · ${c.desde ? esc(c.desde) + ' a ' + esc(c.hasta || '') : ''} · ${c.n_salones || 0} salones · ${c.sin_local || 0} sin local</div>`).join('')}</div>` : ''}
  </div>`;
  C.bindMenu?.(el);
  el.querySelector('#eq-godash').onclick = () => { location.hash = 'equipo-propios'; };
  el.querySelector('#eq-file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; const msg = el.querySelector('#eq-msg');
    try {
      msg.innerHTML = '<div class="card">Leyendo el archivo…</div>';
      const R = filasDesdePanel(JSON.parse(await f.text()));
      if (!R.salones.length) throw new Error('El archivo no trae datos de salones propios');
      let carga = null; let n = 0;
      const lotes = [['salones', R.salones, 500], ['profesionales', R.profesionales, 1500], ['desgloses', R.desgloses, 3000]];
      const total = R.salones.length + R.profesionales.length + R.desgloses.length;
      for (const [k, arr, tam] of lotes) {
        for (let i = 0; i < arr.length; i += tam) {
          const p = { fuente: 'maxneo_panel', archivo: f.name, desde: R.desde, hasta: R.hasta, carga, [k]: arr.slice(i, i + tam) };
          const { data, error } = await C.sb.rpc('equipo_cargar', { p }); if (error) throw error;
          carga = data.carga; n += Math.min(tam, arr.length - i);
          if (k === 'salones') { const r2 = await C.sb.rpc('equipo_cargar_neto', { p: { salones: arr.slice(i, i + tam) } }); if (r2.error) throw r2.error; }
          msg.innerHTML = `<div class="card">Guardando… ${nf(n)} de ${nf(total)} filas</div>`;
        }
      }
      C.toast?.(`Cargado: ${R.salones.length} salón-mes, ${R.profesionales.length} filas de profesionales`);
      renderCarga(el, sid, C);
    } catch (err) { msg.innerHTML = `<div class="card"><h3>No se ha podido cargar</h3><p class="sub">${esc(err.message || String(err))}</p></div>`; }
  };
}
