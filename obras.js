/* Synqalia · Works (obras)
   Resumen de obras (presupuesto, comprometido, pendiente de aprobación y de pago), presupuesto anual por salón propio,
   pagos y cierre económico, aprobación de obras y paso de mantenimiento a obra.
   Lo carga index.html y recibe el contexto C. Los datos van en PostgreSQL estándar (salones, obras_presupuestos,
   obras_partidas) y la decisión de aprobar la toma la función obra_decidir (solo administrador, con auditoría). */

let C;
const DAY = 86400000;
const PARTIDAS = [['reforma', 'Reforma / refresh'], ['clima', 'Clima'], ['imagen', 'Imagen / rótulo'], ['mantenimiento', 'Mantenimiento'], ['cierre', 'Cierres']];
const COMPROMETIDO = ['aprobada', 'en_ejecucion', 'cierre_economico', 'cerrada'];
const SITU = { abierto: 'Abierto', cierra: 'Cierra', franquicia: 'Pasa a franquicia', fusiona: 'Se fusiona', apertura: 'Apertura' };
const DECIS = { aprobada: 'Aprobada', otra_oferta: 'Pedir otra oferta', pospuesta: 'Pospuesta', rechazada: 'Rechazada' };
const esc = (s) => C.esc(s);
const num = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const EUR = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' });
const eur = (n) => (n == null || n === '' || !Number.isFinite(+n) ? '—' : EUR.format(Math.round(+n)));
const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
const isAdmin = () => C.S.me?.role === 'admin';

export const isObrasBoard = (b) => b?.settings?.tipo === 'obras';
export const isMantBoard = (b) => b?.settings?.tipo === 'mantenimiento';
export const hasObras = (sid) => C?.S.boards.some((b) => b.space_id === sid && isObrasBoard(b));
const obrasBoards = (sid) => C.S.boards.filter((b) => b.space_id === sid && isObrasBoard(b));

/* ---------- datos ---------- */
export async function loadSalones(ctx) {
  C = ctx || C;
  const { data, error } = await C.sb.from('salones').select('*').order('marca').order('nombre');
  if (!error) C.S.salones = data || [];
}
export const salon = (id) => (C.S.salones || []).find((s) => s.id === +id);
export const salonName = (id) => salon(id)?.nombre || (id ? '(salón ' + id + ')' : '');
/* Cada grupo de Works es un año (spaces.settings.anio): Works 26, Works 27… */
export const spaceYear = (sid) => +(C.space(sid)?.settings?.anio || obrasBoards(sid)[0]?.settings?.anio || new Date().getFullYear());
const allObras = () => C.S.boards.filter(isObrasBoard).flatMap((b) => C.topItems(b.id).map((it) => ({ b, it })));
const nextSpace = (sid) => { const s = C.space(sid); const f = s?.settings?.familia; return f ? C.S.spaces.find((x) => x.id !== sid && x.settings?.familia === f && +x.settings?.anio === spaceYear(sid) + 1) : null; };

async function loadPres(anio) {
  const S = C.S; S.obrasPres ||= {};
  let { data: p } = await C.sb.from('obras_presupuestos').select('*').eq('anio', anio).limit(1).maybeSingle();
  S.obrasPres[anio] = p || null;
  S.obrasPart ||= {};
  if (p) { const { data } = await C.sb.from('obras_partidas').select('*').eq('presupuesto_id', p.id); S.obrasPart[anio] = data || []; }
  else S.obrasPart[anio] = [];
  return p;
}

/* ---------- valores de una obra ---------- */
export const esFranq = (it) => it.data?.quien_paga === 'Franquiciado' || (!it.data?.quien_paga && it.data?.origen === 'Franquiciado');
const anioObra = (b, it) => +(it.data?.anio_presupuesto || (it.group_id === 'finalizada_2025' ? 2025 : b.settings?.anio) || 0);
const coste = (it) => num(it.data.coste_real) ?? num(it.data.importe_aprobado) ?? num(it.data.presupuesto_total);
const importePedido = (it) => num(it.data.aprobacion?.importe) ?? num(it.data.presupuesto_total);
export function calcVal(c, it) {
  if (c.calc === 'diff') { const a = num(it.data[c.a]), b = num(it.data[c.b]); return a == null || b == null ? null : a - b; }
  return null;
}
const desde = (it) => it.data.fecha_fin || it.data.fecha_ejecucion || it.data.fecha_inicio || (it.updated_at || '').slice(0, 10);
const dias = (d) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / DAY) : null);

/* ---------- celdas ---------- */
export function cellHtml(c, v, it) {
  if (c.type === 'salon') return v ? `<span class="ob-sal">${esc(salonName(v))}</span>` : '';
  if (c.type === 'calc') {
    const n = it ? calcVal(c, it) : v; if (n == null) return '';
    return `<span class="ob-dv ${n > 0 ? 'bad' : n < 0 ? 'ok' : ''}">${n > 0 ? '+' : ''}${esc(eur(n))}</span>`;
  }
  return null;
}
export function salonOptions(v) {
  const by = {};
  for (const s of C.S.salones || []) (by[s.marca] ||= []).push(s);
  return `<option value="">—</option>` + Object.keys(by).sort().map((m) => `<optgroup label="${esc(m)}">${by[m].map((s) => `<option value="${s.id}" ${+v === s.id ? 'selected' : ''}>${esc(s.nombre)}${s.situacion !== 'abierto' ? ' · ' + esc(SITU[s.situacion]) : ''}</option>`).join('')}</optgroup>`).join('');
}

/* ---------- estilos ---------- */
function css() {
  if (document.getElementById('ob-css')) return;
  const s = document.createElement('style'); s.id = 'ob-css';
  s.textContent = `
  .ob-dv.bad { color:var(--bad); font-weight:700; } .ob-dv.ok { color:var(--ok); }
  .ob-tabs { display:flex; gap:4px; background:var(--soft); border:1px solid var(--line); border-radius:10px; padding:3px; width:max-content; max-width:100%; flex-wrap:wrap; }
  .ob-tabs button { border:0; background:none; padding:6px 12px; border-radius:8px; font:inherit; font-size:13.5px; cursor:pointer; color:var(--muted); }
  .ob-tabs button[aria-selected="true"] { background:var(--panel); color:var(--ink); font-weight:700; box-shadow:0 1px 2px rgba(0,0,0,.08); }
  .ob-kpis { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:10px; }
  .ob-kpis > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:12px 14px; display:grid; gap:2px; cursor:default; }
  .ob-kpis > div[data-go] { cursor:pointer; } .ob-kpis > div[data-go]:hover { border-color:var(--accent); }
  .ob-kpis b { font:400 24px/1.1 var(--display); font-variant-numeric:tabular-nums; }
  .ob-kpis span { color:var(--muted); font-size:12.5px; } .ob-kpis small { color:var(--muted); font-size:12px; }
  .ob-kpis .warn b { color:var(--warn); } .ob-kpis .bad b { color:var(--bad); } .ob-kpis .ok b { color:var(--ok); }
  .ob-bar { position:relative; height:16px; background:var(--soft); border-radius:8px; overflow:hidden; display:flex; }
  .ob-bar i { display:block; height:100%; }
  .ob-leg { display:flex; gap:14px; flex-wrap:wrap; font-size:12px; color:var(--muted); } .ob-leg i { display:inline-block; width:10px; height:10px; border-radius:2px; vertical-align:-1px; margin-right:4px; }
  .ob-dec { display:grid; gap:8px; }
  .ob-dec .r { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px 12px; align-items:center; border:1px solid var(--line); border-radius:12px; padding:10px 12px; background:var(--panel); }
  .ob-dec .r .t { font-weight:700; cursor:pointer; } .ob-dec .r .t:hover { color:var(--accent); }
  .ob-dec .r .d { color:var(--muted); font-size:12.5px; grid-column:1; }
  .ob-dec .r .acts { grid-row:1 / span 2; grid-column:2; display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end; }
  .ob-al { display:grid; gap:6px; } .ob-al button { text-align:left; border:1px solid var(--line); background:var(--panel); border-radius:10px; padding:8px 12px; font:inherit; font-size:13.5px; cursor:pointer; display:flex; gap:10px; align-items:center; }
  .ob-al button:hover { border-color:var(--accent); } .ob-al b { font-variant-numeric:tabular-nums; min-width:28px; } .ob-al .w b { color:var(--warn); } .ob-al .x b { color:var(--bad); }
  table.ob-t { width:100%; border-collapse:collapse; font-size:13px; }
  .ob-wrap table.ob-t { min-width:1080px; } .ob-wrap table.ob-t td:first-child { min-width:200px; }
  table.ob-t th { text-align:left; font-size:11px; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); font-weight:700; padding:7px 6px; border-bottom:1px solid var(--line); position:sticky; top:0; background:var(--panel); z-index:1; }
  table.ob-t td { padding:6px; border-bottom:1px solid var(--line); font-variant-numeric:tabular-nums; vertical-align:middle; }
  table.ob-t .n { text-align:right; white-space:nowrap; } table.ob-t tr[data-g], table.ob-t tr[data-open] { cursor:pointer; }
  table.ob-t tr[data-g]:hover td, table.ob-t tr[data-open]:hover td { background:var(--soft); }
  table.ob-t .dot { display:inline-block; width:9px; height:9px; border-radius:50%; margin-right:7px; }
  table.ob-t tr.mk td { background:var(--soft); font-weight:800; padding-top:12px; }
  table.ob-t tr.tot td { font-weight:800; border-bottom:0; }
  table.ob-t input.pi { width:96px; text-align:right; border:1px solid transparent; background:transparent; border-radius:6px; padding:4px 6px; font:inherit; font-variant-numeric:tabular-nums; color:var(--ink); }
  table.ob-t input.pi:hover { border-color:var(--line); } table.ob-t input.pi:focus { border-color:var(--accent); background:var(--panel); outline:0; }
  table.ob-t input.pi:disabled { color:var(--muted); }
  table.ob-t select.si { border:1px solid transparent; background:transparent; font:inherit; font-size:12.5px; border-radius:6px; padding:3px 4px; color:var(--ink); max-width:150px; }
  table.ob-t select.si:hover { border-color:var(--line); }
  table.ob-t tr.off td { color:var(--muted); } table.ob-t tr.off .si { color:var(--warn); font-weight:700; }
  table.ob-t .sn { font-weight:700; } table.ob-t .sc { color:var(--muted); font-size:11.5px; }
  .ob-wrap { overflow:auto; max-height:calc(100vh - 290px); border:1px solid var(--line); border-radius:14px; background:var(--panel); }
  .ob-lay { display:grid; grid-template-columns:minmax(0,1fr) 320px; gap:14px; align-items:start; }
  .ob-side { display:grid; gap:14px; position:sticky; top:8px; }
  .ob-dark { background:#121821; color:#fff; border-radius:14px; padding:16px 18px; display:grid; gap:8px; }
  .ob-dark h3 { color:#5fe0cf; font-size:15px; margin:0; } .ob-dark .big { font:400 30px/1.1 var(--display); }
  .ob-dark .l { display:flex; justify-content:space-between; gap:10px; font-size:13px; color:#dfe6ef; } .ob-dark .l.s { border-top:1px solid #2c3646; padding-top:6px; }
  .ob-steps { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:6px; font-size:12px; font-weight:700; }
  .ob-steps div { background:var(--soft); color:var(--muted); border-radius:8px; padding:8px 10px; border:1px solid var(--line); }
  .ob-steps div.on { background:#0f766e; color:#fff; border-color:#0f766e; } .ob-steps div.done { background:#5fe0cf; color:#121821; border-color:#5fe0cf; }
  .ob-steps div span { display:block; font-weight:500; opacity:.85; }
  .ob-chip { display:inline-block; border-radius:999px; padding:2px 10px; font-size:12px; font-weight:700; background:var(--soft); border:1px solid var(--line); }
  .ob-chip.borrador { color:var(--warn); } .ob-chip.enviado { color:var(--accent); } .ob-chip.aprobado { background:var(--ok); color:#fff; border-color:var(--ok); }
  .ob-tb { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  .ob-ap { border:1px solid var(--line); border-radius:12px; padding:12px 14px; display:grid; gap:8px; background:var(--soft); margin-bottom:12px; }
  .ob-ap h4 { margin:0; font-size:13px; text-transform:uppercase; letter-spacing:.05em; color:var(--muted); }
  .ob-ap .acts { display:flex; gap:6px; flex-wrap:wrap; } .ob-ap .eff { font-size:13px; display:grid; grid-template-columns:1fr 1fr; gap:4px 12px; }
  .ob-ap.warn { border-color:var(--warn); } .ob-ap.ok { border-color:var(--ok); }
  @media (max-width:1100px) { .ob-lay { grid-template-columns:1fr; } .ob-side { position:static; } .ob-kpis { grid-template-columns:repeat(3,minmax(0,1fr)); } }
  @media (max-width:640px) { .ob-kpis { grid-template-columns:1fr 1fr; } .ob-steps { grid-template-columns:1fr 1fr; } .ob-dec .r { grid-template-columns:1fr; } .ob-dec .r .acts { grid-row:auto; grid-column:1; justify-content:flex-start; } }
  `;
  document.head.appendChild(s);
}

/* ---------- nombres de los módulos (se pueden cambiar pulsando el título) ---------- */
export function titulo(sid, kind) {
  const t = C.space(sid)?.settings?.titulos?.[kind];
  return t || (kind === 'pagos' ? 'Pagos' : kind === 'presupuesto' ? 'Presupuesto ' + spaceYear(sid) : kind);
}

/* ---------- navegación lateral ---------- */
export function sideButtons(sid, cur) {
  if (!hasObras(sid)) return '';
  return `<button data-obv="pagos" aria-current="${cur('pagos', sid)}">${esc(titulo(sid, 'pagos'))}</button><button data-obv="presupuesto" aria-current="${cur('presupuesto', sid)}">${esc(titulo(sid, 'presupuesto'))}</button>`;
}

function scopeTabs() {
  const sc = C.S.obScope || 'propios';
  return `<div class="ob-tabs" role="tablist">${[['propios', 'Salones propios'], ['franq', 'Franquiciados'], ['todas', 'Todas']].map(([k, l]) => `<button data-sc="${k}" aria-selected="${sc === k}">${l}</button>`).join('')}</div>`;
}
const inScope = (it) => { const sc = C.S.obScope || 'propios'; return sc === 'todas' || (sc === 'franq' ? esFranq(it) : !esFranq(it)); };
function bindScope(el, again) { el.querySelectorAll('[data-sc]').forEach((x) => x.onclick = () => { C.S.obScope = x.dataset.sc; again(); }); }

/* ---------- Resumen de Works ---------- */
export async function renderResumen(el, sid, ctx) {
  C = ctx || C; css();
  if (!C.S.salones) await loadSalones();
  const y = spaceYear(sid);
  if (!C.S.obrasPres || !(y in C.S.obrasPres)) await loadPres(y);
  const cerrado = !!C.space(sid)?.settings?.cerrado;
  if (cerrado && !(C.S.obCierre ||= {})[sid]) { const { data } = await C.sb.from('obras_cierres').select('*').eq('space_id', sid).order('cerrado_at', { ascending: false }).limit(1).maybeSingle(); C.S.obCierre[sid] = data || null; }
  const pres = C.S.obrasPres[y]; const parts = C.S.obrasPart[y] || [];
  const s = C.space(sid);
  const all = obrasBoards(sid).flatMap((b) => C.topItems(b.id).map((it) => ({ b, it })));
  const yr = allObras().filter(({ b, it }) => anioObra(b, it) === y && inScope(it)); // las de este año, estén en el tablero que estén
  const sc = C.S.obScope || 'propios';
  const presTot = pres ? (pres.estado === 'aprobado' ? +pres.total_aprobado : sum(parts, (p) => +p.importe) * (1 + (+pres.reserva_pct || 0) / 100)) : null;
  const comp = yr.filter(({ it }) => COMPROMETIDO.includes(it.group_id));
  const compN = sum(comp, ({ it }) => coste(it));
  const gastado = sum(comp.filter(({ it }) => it.group_id === 'cerrada' || it.group_id === 'cierre_economico'), ({ it }) => coste(it));
  const pend = yr.filter(({ it }) => it.group_id === 'pdte_aprobacion');
  const pendN = sum(pend, ({ it }) => importePedido(it));
  const allScope = all.filter(({ it }) => inScope(it));
  const pago = allScope.filter(({ it }) => (num(it.data.pendiente_de_pago) || 0) > 0);
  const pagoN = sum(pago, ({ it }) => num(it.data.pendiente_de_pago));
  const dispo = presTot != null && sc !== 'franq' ? presTot - compN : null;
  const nx = nextSpace(sid);
  let h = `<div class="page">${C.headHtml(s?.name || 'Works', esc('Obras de ' + (sc === 'franq' ? 'franquiciados (fuera del presupuesto)' : sc === 'todas' ? 'salones propios y franquiciados' : 'salones propios') + ' · ' + y),
    `<button class="btn sm" data-obgo="pagos">Pagos</button><button class="btn sm" data-obgo="presupuesto">Presupuesto ${y}</button>${isAdmin() && nx && !cerrado ? `<button class="btn sm" id="ob-cerrar">Cerrar el año ${y}</button>` : ''}`)}`;
  if (cerrado) h += cierreCard(sid, y);
  h += `<div class="ob-tb">${scopeTabs()}</div>`;
  h += `<div class="ob-kpis">
    <div ${sc === 'franq' ? '' : 'data-obgo="presupuesto"'}><span>Presupuesto ${y}</span><b>${sc === 'franq' ? '—' : presTot == null ? '—' : eur(presTot)}</b><small>${sc === 'franq' ? 'las paga el franquiciado' : !pres ? 'sin presupuesto: créalo en «Presupuesto»' : pres.estado === 'aprobado' ? 'aprobado' : 'propuesto, sin aprobar'}</small></div>
    <div data-obg="aprobada"><span>Comprometido</span><b>${eur(compN)}</b><small>${comp.length} obras aprobadas, en curso o cerradas</small></div>
    <div data-obg="cerrada"><span>Gastado</span><b>${eur(gastado)}</b><small>obras terminadas</small></div>
    <div data-obg="pdte_aprobacion" class="${pend.length ? 'warn' : ''}"><span>Pendiente de aprobación</span><b>${eur(pendN)}</b><small>${pend.length} obras</small></div>
    <div data-obgo="pagos" class="${pagoN ? 'bad' : ''}"><span>Pendiente de pago</span><b>${eur(pagoN)}</b><small>${pago.length} obras</small></div>
  </div>`;
  if (presTot) {
    const mx = Math.max(presTot, compN + pendN, 1);
    h += `<div class="card"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h3>Presupuesto ${y} frente a lo comprometido</h3><b style="color:${dispo < 0 ? 'var(--bad)' : 'var(--ok)'}">${dispo < 0 ? 'Superado en ' + eur(-dispo) : 'Disponible ' + eur(dispo)}</b></div>
      <div class="ob-bar"><i style="width:${(gastado / mx) * 100}%;background:#0f766e"></i><i style="width:${((compN - gastado) / mx) * 100}%;background:#5fe0cf"></i><i style="width:${(pendN / mx) * 100}%;background:repeating-linear-gradient(45deg,#f0b04a,#f0b04a 4px,#f7d18f 4px,#f7d18f 8px)"></i></div>
      <div class="ob-leg"><span><i style="background:#0f766e"></i>Gastado ${eur(gastado)}</span><span><i style="background:#5fe0cf"></i>Aprobado y en curso ${eur(compN - gastado)}</span><span><i style="background:#f0b04a"></i>Si se aprueba lo pendiente ${eur(pendN)}</span><span>Presupuesto ${eur(presTot)}</span></div></div>`;
  }
  // Te toca decidir
  const dec = all.filter(({ it }) => it.group_id === 'pdte_aprobacion' || it.data.aprobacion?.estado === 'pedida').filter(({ it }) => inScope(it));
  h += `<div class="grid2"><div class="card" style="align-content:start"><h3>${isAdmin() ? 'Te toca decidir' : 'Esperando aprobación'}</h3><p class="sub">${isAdmin() ? 'Obras pendientes de tu aprobación. Al aprobar se fija el importe y Olga lo ve en la ficha.' : 'Obras que esperan la aprobación de dirección.'}</p>
    <div class="ob-dec">${dec.map(({ b, it }) => decRow(b, it)).join('') || '<div class="empty">Nada pendiente.</div>'}</div></div>`;
  h += `<div class="card" style="align-content:start"><h3>Avisos</h3><div class="ob-al">${alertas(all, sid).map((a) => `<button class="${a.cls || ''}" data-al="${a.k}"><b>${a.n}</b><span>${esc(a.t)}</span></button>`).join('') || '<div class="empty">Sin avisos.</div>'}</div></div></div>`;
  // Obras por fase
  const ob = obrasBoards(sid)[0];
  if (ob) {
    const rows = ob.groups.map((g) => { const its = allScope.filter((x) => x.b.id === ob.id && x.it.group_id === g.id); return { g, n: its.length, eur: sum(its, ({ it }) => coste(it)) }; });
    h += `<div class="card"><h3>Obras por fase</h3><table class="ob-t"><thead><tr><th>Fase</th><th class="n">Obras</th><th class="n">Importe</th></tr></thead><tbody>
      ${rows.map((r) => `<tr data-g="${esc(r.g.id)}" data-b="${ob.id}"><td><span class="dot" style="background:${r.g.color}"></span>${esc(r.g.title)}</td><td class="n">${r.n}</td><td class="n">${r.eur ? eur(r.eur) : '—'}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td class="n">${sum(rows, (r) => r.n)}</td><td class="n">${eur(sum(rows, (r) => r.eur))}</td></tr></tbody></table></div>`;
  }
  h += `<div class="rs-sec" style="font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);font-weight:700">Detalle de los tableros</div><div id="ob-detail"></div></div>`;
  el.innerHTML = h;
  C.renderHomeInto(el.querySelector('#ob-detail'), sid);
  bindScope(el, () => renderResumen(el, sid));
  el.querySelector('#ob-cerrar')?.addEventListener('click', () => cerrarAnio(sid, nx, y, () => renderResumen(el, sid)));
  el.querySelector('#ob-foto')?.addEventListener('click', () => fotoModal(C.S.obCierre[sid]));
  el.querySelectorAll('[data-obgo]').forEach((x) => x.onclick = () => goView(x.dataset.obgo, sid));
  const openPhase = (bid, gid) => { const b = C.board(bid); C.S.filters[bid] = { ...(C.S.filters[bid] || {}), q: '', person: null, status: null, late: false, group: gid, closed: !!C.groupOf(b, gid)?.closed }; C.go({ kind: 'board', id: bid }); };
  el.querySelectorAll('[data-obg]').forEach((x) => x.onclick = () => ob && openPhase(ob.id, x.dataset.obg));
  el.querySelectorAll('tr[data-g]').forEach((r) => r.onclick = () => openPhase(+r.dataset.b, r.dataset.g));
  el.querySelectorAll('[data-open]').forEach((r) => { if (!r.onclick) r.onclick = () => C.openItem(+r.dataset.open); });
  bindDecide(el, () => renderResumen(el, sid));
  el.querySelectorAll('[data-al]').forEach((x) => x.onclick = () => { const a = alertas(all, sid).find((z) => z.k === x.dataset.al); if (a) listModal(a.t, a.list); });
}
function decRow(b, it) {
  const s = salon(it.data.salon); const imp = importePedido(it);
  const who = it.data.aprobacion?.pedida_por; const when = it.data.aprobacion?.pedida_at;
  return `<div class="r"><span class="t" data-open="${it.id}">${esc(it.name)}</span>
    <span class="d">${eur(imp)}${s ? ' · ' + esc(s.nombre) : ''}${esFranq(it) ? ' · paga el franquiciado' : ''}${who ? ' · pedida por ' + esc(C.member(who)?.name || who) : ''}${when ? ' · ' + esc(C.fmtD(String(when).slice(0, 10))) : ''}</span>
    <span class="acts">${isAdmin() ? `<button class="btn sm primary" data-dec="aprobada" data-id="${it.id}">Aprobar</button><button class="btn sm" data-dec="otra_oferta" data-id="${it.id}">Otra oferta</button><button class="btn sm" data-dec="pospuesta" data-id="${it.id}">Posponer</button><button class="btn sm danger" data-dec="rechazada" data-id="${it.id}">Rechazar</button>` : '<span class="tag muted">Esperando</span>'}</span></div>`;
}
function alertas(all, sid) {
  const out = [];
  const add = (k, t, list, cls) => list.length && out.push({ k, t, n: list.length, list, cls });
  const open = all.filter(({ b, it }) => !C.groupOf(b, it.group_id)?.closed);
  add('rev', 'Obras por revisar (reparto desde Stand by)', open.filter(({ it }) => it.data.revision === 'Revisar (Olga)'), 'w');
  add('par', 'Paradas sin motivo', open.filter(({ it }) => it.group_id === 'parada' && !it.data.motivo_parada), 'x');
  add('dev', 'Coste real por encima de lo aprobado (más de un 10 %)', all.filter(({ it }) => { const a = num(it.data.importe_aprobado), r = num(it.data.coste_real); return a && r && r > a * 1.1; }), 'x');
  add('p90', 'Pendientes de pago desde hace más de 90 días', all.filter(({ it }) => (num(it.data.pendiente_de_pago) || 0) > 0 && (dias(desde(it)) || 0) > 90), 'x');
  add('sal', 'Obras de salón propio sin salón asignado', open.filter(({ it }) => !esFranq(it) && !it.data.salon), 'w');
  add('cie', 'Obras en salones que cierran o pasan a franquicia', open.filter(({ it }) => { const s = salon(it.data.salon); return s && s.situacion !== 'abierto' && !/cierre|desalojo/i.test(it.name) && it.data.tipo !== 'Cierre'; }), 'w');
  const mb = C.S.boards.find((b) => b.space_id === sid && isMantBoard(b));
  if (mb) { const lim = +mb.settings.limite_obra || 2000; add('mnt', `Mantenimientos de más de ${eur(lim)} (deberían ser obra)`, C.topItems(mb.id).filter((it) => !C.groupOf(mb, it.group_id)?.closed && (num(it.data.presupuesto_total) || 0) > lim).map((it) => ({ b: mb, it })), 'w'); }
  return out;
}
function listModal(title, list) {
  const r = document.getElementById('modal-root');
  r.innerHTML = `<div class="modal"><div class="box" style="width:min(620px,100%);max-height:85vh;overflow:auto"><h3>${esc(title)}</h3>
    <div class="rows">${list.map(({ b, it }) => `<div class="r" data-open="${it.id}"><span class="t">${esc(it.name)}</span><span class="tag muted">${esc(C.groupOf(b, it.group_id)?.title || '')}</span><span class="d">${esc([salonName(it.data.salon), it.data.motivo_parada, it.data.pendiente_de_pago ? 'pendiente ' + eur(+it.data.pendiente_de_pago) : ''].filter(Boolean).join(' · '))}</span></div>`).join('')}</div>
    <div style="display:flex;justify-content:flex-end"><button class="btn" id="cx">Cerrar</button></div></div></div>`;
  r.querySelector('#cx').onclick = () => { r.innerHTML = ''; };
  r.querySelector('.modal').onclick = (e) => { if (e.target.classList.contains('modal')) r.innerHTML = ''; };
  r.querySelectorAll('[data-open]').forEach((x) => x.onclick = () => { r.innerHTML = ''; C.openItem(+x.dataset.open); });
}

/* ---------- cierre de año ---------- */
function cierreCard(sid, y) {
  const c = C.S.obCierre?.[sid]; if (!c) return `<div class="card"><h3>Año ${y} cerrado</h3></div>`;
  const r = c.resumen || {}; const pres = r.presupuesto;
  const ob = obrasBoards(sid)[0]; const fases = r.fases || {};
  const f = (g) => fases[(ob?.id) + ':' + g] || { n: 0, importe: 0 };
  return `<div class="card" style="border-color:#0f766e"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline"><h3>Cierre a 31/12/${y}</h3><span class="sub">Cerrado ${esc(C.fmtD(String(c.cerrado_at).slice(0, 10)))}${c.cerrado_por ? ' por ' + esc(C.member(c.cerrado_por)?.name || c.cerrado_por) : ''} · ${r.movidas || 0} obras y mantenimientos abiertos pasaron a ${esc(C.space(c.destino)?.name || c.destino)}</span></div>
    <div class="ob-kpis"><div><span>Presupuesto ${y}</span><b>${pres ? eur(pres.estado === 'aprobado' ? +pres.total_aprobado : r.partidas) : '—'}</b><small>${pres ? (pres.estado === 'aprobado' ? 'aprobado' : 'sin aprobar') : 'no se hizo'}</small></div>
      <div><span>Cerradas</span><b>${eur(f('cerrada').importe)}</b><small>${f('cerrada').n} obras</small></div>
      <div><span>En cierre económico</span><b>${eur(f('cierre_economico').importe)}</b><small>${f('cierre_economico').n} obras</small></div>
      <div><span>En ejecución</span><b>${eur(f('en_ejecucion').importe)}</b><small>${f('en_ejecucion').n} obras</small></div>
      <div><span>Pendiente de pago</span><b>${eur(r.pendiente_pago)}</b><small>a 31/12</small></div></div>
    <div><button class="btn sm" id="ob-foto">Ver todas las obras como estaban</button></div></div>`;
}
function fotoModal(c) {
  if (!c) return;
  const ob = C.S.boards.filter(isObrasBoard).concat(C.S.boards.filter(isMantBoard));
  const gt = (bid, g) => C.board(bid)?.groups.find((x) => x.id === g)?.title || g;
  const r = document.getElementById('modal-root');
  r.innerHTML = `<div class="modal"><div class="box" style="width:min(900px,100%);max-height:88vh;overflow:auto"><h3>Obras a 31/12/${c.anio}</h3><p class="msg" style="margin:0">Foto guardada al cerrar el año: fase e importes de cada ficha en ese momento.</p>
    <table class="ob-t"><thead><tr><th>Obra</th><th>Tablero</th><th>Fase</th><th>Salón</th><th class="n">Oferta</th><th class="n">Aprobado</th><th class="n">Coste real</th><th class="n">Pdte. pago</th></tr></thead><tbody>
    ${(c.obras || []).map((o) => `<tr><td>${esc(o.nombre)}</td><td>${esc(C.board(o.board)?.name || '')}</td><td>${esc(gt(o.board, o.fase))}</td><td>${esc(salonName(o.salon))}</td><td class="n">${o.presupuesto ? eur(o.presupuesto) : ''}</td><td class="n">${o.aprobado ? eur(o.aprobado) : ''}</td><td class="n">${o.coste_real ? eur(o.coste_real) : ''}</td><td class="n">${o.pendiente_pago ? eur(o.pendiente_pago) : ''}</td></tr>`).join('')}</tbody></table>
    <div style="display:flex;justify-content:flex-end"><button class="btn" id="cx">Cerrar</button></div></div></div>`;
  r.querySelector('#cx').onclick = () => { r.innerHTML = ''; };
}
async function cerrarAnio(sid, nx, y, again) {
  const abiertas = C.S.boards.filter((b) => b.space_id === sid && (isObrasBoard(b) || isMantBoard(b))).flatMap((b) => C.topItems(b.id).filter((it) => !C.groupOf(b, it.group_id)?.closed));
  const hoy = new Date(); const antes = hoy < new Date(y, 11, 31);
  if (!(await C.confirmBox(`Cerrar el año ${y}`, `${antes ? 'Todavía no es 31 de diciembre. ' : ''}Se guarda una foto de cómo queda ${C.space(sid)?.name} y las ${abiertas.length} obras y mantenimientos abiertos pasan a ${nx.name}, en la misma fase, con su historial. Las cerradas y descartadas se quedan aquí. «Pedir obra» desde Expansión creará las obras en ${nx.name}. No se puede deshacer desde la app.`))) return;
  const { data, error } = await C.sb.rpc('obras_cerrar_anio', { p_origen: sid, p_destino: nx.id });
  if (error) return C.err(error);
  (C.S.obCierre ||= {})[sid] = data;
  const sp = C.space(sid); sp.settings = { ...(sp.settings || {}), cerrado: true };
  const { data: its } = await C.sb.from('items').select('*').in('board_id', C.S.boards.filter((b) => b.space_id === nx.id).map((b) => b.id));
  for (const it of its || []) { const i = C.S.items.findIndex((x) => x.id === it.id); if (i >= 0) C.S.items[i] = it; else C.S.items.push(it); }
  C.toast(`Año ${y} cerrado: ${data.resumen?.movidas || 0} fichas pasan a ${nx.name}`); again();
}

/* ---------- decidir (solo administrador, en el servidor) ---------- */
export async function decidir(id, decision) {
  let nota = null;
  if (decision !== 'aprobada') { nota = await C.ask(DECIS[decision], decision === 'pospuesta' ? 'Motivo o hasta cuándo' : 'Comentario para Olga', ''); if (nota == null) return false; }
  const { data, error } = await C.sb.rpc('obra_decidir', { p_item: id, p_decision: decision, p_nota: nota });
  if (error) { C.err(error); return false; }
  const it = C.S.items.find((i) => i.id === id); if (it && data) Object.assign(it, data);
  C.toast(decision === 'aprobada' ? 'Obra aprobada' : 'Hecho: ' + DECIS[decision].toLowerCase());
  return true;
}
function bindDecide(el, again) {
  el.querySelectorAll('[data-dec]').forEach((x) => x.onclick = async (e) => { e.stopPropagation(); x.disabled = true; if (await decidir(+x.dataset.id, x.dataset.dec)) again(); else x.disabled = false; });
}

/* ---------- vistas propias ---------- */
export function goView(kind, sid) { C.S.view = { kind, id: sid }; location.hash = kind + '-' + sid; }

export async function renderPresupuesto(el, sid, ctx) {
  C = ctx || C; css();
  if (!C.S.salones) await loadSalones();
  const y = spaceYear(sid);
  if (!C.S.obrasPres || !(y in C.S.obrasPres)) await loadPres(y);
  let pres = C.S.obrasPres[y];
  const parts = C.S.obrasPart[y] || [];
  const edit = !!pres && (pres.estado === 'borrador' || isAdmin());
  const val = (sid2, p) => parts.find((x) => x.salon_id === sid2 && x.partida === p);
  const f = C.S.presF ||= { marca: '', zona: '', q: '' };
  const sal = (C.S.salones || []).filter((s) => s.propio && s.activo);
  const vis = sal.filter((s) => (!f.marca || s.marca === f.marca) && (!f.zona || (s.zona || 'Sin zona') === f.zona) && (!f.q || (s.nombre + ' ' + (s.ciudad || '')).toLowerCase().includes(f.q.toLowerCase())));
  // gasto de los últimos años por salón (obras de salón propio)
  const gasto = {}; for (const b of C.S.boards.filter(isObrasBoard)) for (const it of C.topItems(b.id)) {
    if (!it.data.salon || esFranq(it) || !COMPROMETIDO.concat('finalizada_2025').includes(it.group_id)) continue;
    const yy = anioObra(b, it); ((gasto[it.data.salon] ||= {})[yy] = (gasto[it.data.salon][yy] || 0) + (coste(it) || 0));
  }
  const compS = (s) => gasto[s.id]?.[y] || 0;
  const totSal = (s) => sum(PARTIDAS, ([k]) => +(val(s.id, k)?.importe || 0));
  const total = sum(parts, (p) => +p.importe); const reserva = total * (+pres?.reserva_pct || 0) / 100;
  const byMarca = {}; for (const s of sal) byMarca[s.marca] = (byMarca[s.marca] || 0) + totSal(s);
  const avisos = sal.filter((s) => s.situacion !== 'abierto' && sum(PARTIDAS.filter(([k]) => k !== 'cierre'), ([k]) => +(val(s.id, k)?.importe || 0)) > 0);
  const st = pres?.estado || 'nuevo';
  const marcas = [...new Set(sal.map((s) => s.marca))].sort(); const zonas = [...new Set(sal.map((s) => s.zona || 'Sin zona'))].sort();
  let h = `<div class="page">${C.headHtml(titulo(sid, 'presupuesto'), `Obras de salones propios · ${sal.length} salones activos (lista de Maxneo). Las obras de franquiciados no entran.`,
    `${pres ? `<span class="ob-chip ${st}">${st === 'borrador' ? 'Borrador' : st === 'enviado' ? 'Enviado a dirección' : 'Aprobado'}</span>` : ''}
     ${pres && edit ? '<button class="btn sm" id="pr-trae">Traer lo pendiente</button>' : ''}
     ${pres && st === 'borrador' ? '<button class="btn sm primary" id="pr-env">Enviar a dirección</button>' : ''}
     ${pres && st === 'enviado' && isAdmin() ? '<button class="btn sm primary" id="pr-apr">Aprobar y congelar</button>' : ''}
     ${pres && st !== 'borrador' && isAdmin() ? '<button class="btn sm" id="pr-reab">Reabrir</button>' : ''}`)}`;
  h += `<div class="ob-steps"><div class="${pres ? 'done' : 'on'}">1 · Salones propios<span>${sal.length} desde Maxneo</span></div><div class="${st === 'borrador' ? 'on' : pres ? 'done' : ''}">2 · Partidas por salón<span>Olga y área managers</span></div><div class="${st === 'enviado' ? 'on' : st === 'aprobado' ? 'done' : ''}">3 · Revisión y aprobación<span>Jaime / dirección</span></div><div class="${st === 'aprobado' ? 'on' : ''}">4 · Seguimiento<span>cada obra cuenta contra su salón</span></div></div>`;
  if (!pres) {
    h += `<div class="rs-empty" style="border:1px dashed var(--line);border-radius:14px;padding:18px;display:flex;gap:12px;align-items:center;flex-wrap:wrap"><p style="flex:1;margin:0;color:var(--muted)">Todavía no hay presupuesto de obras para ${y}. Créalo y rellena las partidas salón a salón.</p><button class="btn primary" id="pr-new">Crear presupuesto ${y}</button></div></div>`;
    el.innerHTML = h; el.querySelector('#pr-new').onclick = async () => {
      const { error } = await C.sb.from('obras_presupuestos').insert({ space_id: sid, anio: y }); if (error) return C.err(error);
      await loadPres(y); renderPresupuesto(el, sid);
    };
    return;
  }
  h += `<div class="ob-tb"><input class="input" id="pr-q" type="search" placeholder="Buscar salón…" value="${esc(f.q)}" style="max-width:220px">
    <select class="input" id="pr-m" style="width:auto"><option value="">Todas las marcas</option>${marcas.map((m) => `<option ${f.marca === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
    <select class="input" id="pr-z" style="width:auto"><option value="">Todas las zonas</option>${zonas.map((z) => `<option ${f.zona === z ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select>
    ${!edit ? '<span class="tag muted">Enviado: solo un administrador puede cambiarlo</span>' : ''}</div>`;
  h += `<div class="ob-lay"><div class="ob-wrap"><table class="ob-t"><thead><tr><th>Salón</th><th>Situación ${y}</th>${PARTIDAS.map(([, l]) => `<th class="n">${esc(l)}</th>`).join('')}<th class="n">Total</th><th class="n" title="Obras de ${y} de este salón: aprobadas, en curso o cerradas">Comprometido ${y}</th><th class="n" title="Obras de salón propio (aprobado o coste real)">Gasto ${y - 1}</th><th class="n">Gasto ${y - 2}</th></tr></thead><tbody>`;
  const grp = {}; for (const s of vis) (grp[s.marca] ||= []).push(s);
  for (const m of Object.keys(grp).sort()) {
    const list = grp[m];
    h += `<tr class="mk"><td colspan="2">${esc(m)} <span style="color:var(--muted);font-weight:600">· ${list.length} salones</span></td>${PARTIDAS.map(([k]) => `<td class="n">${eur(sum(list, (s) => +(val(s.id, k)?.importe || 0))) }</td>`).join('')}<td class="n">${eur(sum(list, totSal))}</td><td class="n">${eur(sum(list, compS))}</td><td></td><td></td></tr>`;
    for (const s of list) {
      const off = s.situacion !== 'abierto';
      h += `<tr class="${off ? 'off' : ''}"><td><div class="sn">${esc(s.nombre)}</div><div class="sc">${esc([s.ciudad, s.zona].filter(Boolean).join(' · '))}</div></td>
        <td><select class="si" data-sit="${s.id}" title="${esc(s.situacion_nota || '')}" ${edit ? '' : 'disabled'}>${Object.entries(SITU).map(([k, l]) => `<option value="${k}" ${s.situacion === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${s.situacion_nota ? `<div class="sc">${esc(s.situacion_nota)}</div>` : ''}</td>
        ${PARTIDAS.map(([k]) => { const p = val(s.id, k); return `<td class="n"><input class="pi" inputmode="decimal" data-s="${s.id}" data-p="${k}" value="${p && +p.importe ? Math.round(+p.importe).toLocaleString('es-ES', { useGrouping: 'always' }) : ''}" placeholder="—" title="${esc(p?.nota || '')}" ${edit ? '' : 'disabled'}></td>`; }).join('')}
        <td class="n"><b>${totSal(s) ? eur(totSal(s)) : '—'}</b></td><td class="n" style="${compS(s) > totSal(s) && compS(s) ? 'color:var(--bad);font-weight:700' : ''}">${compS(s) ? eur(compS(s)) : ''}</td><td class="n">${gasto[s.id]?.[y - 1] ? eur(gasto[s.id][y - 1]) : ''}</td><td class="n">${gasto[s.id]?.[y - 2] ? eur(gasto[s.id][y - 2]) : ''}</td></tr>`;
    }
  }
  h += `<tr class="tot"><td colspan="2">Total ${vis.length !== sal.length ? '(filtrado)' : ''}</td>${PARTIDAS.map(([k]) => `<td class="n">${eur(sum(vis, (s) => +(val(s.id, k)?.importe || 0)))}</td>`).join('')}<td class="n">${eur(sum(vis, totSal))}</td><td class="n">${eur(sum(vis, compS))}</td><td></td><td></td></tr></tbody></table></div>`;
  h += `<div class="ob-side"><div class="ob-dark"><h3>Total propuesto ${y}</h3><div class="big">${eur(total + reserva)}</div>
    ${Object.entries(byMarca).sort((a, b) => b[1] - a[1]).map(([m, v]) => `<div class="l"><span>${esc(m)}</span><b>${eur(v)}</b></div>`).join('')}
    <div class="l s"><span>Imprevistos (reserva)</span><b><input id="pr-res" type="number" min="0" max="50" step="1" value="${+pres.reserva_pct || 0}" style="width:52px;background:transparent;color:#fff;border:1px solid #2c3646;border-radius:6px;padding:2px 4px;text-align:right" ${isAdmin() || st === 'borrador' ? '' : 'disabled'}> % · ${eur(reserva)}</b></div>
    ${st === 'aprobado' ? `<div class="l s"><span>Aprobado y congelado</span><b>${eur(+pres.total_aprobado)}</b></div>` : ''}</div>
    <div class="card"><h3>Mantenimiento base</h3><p class="sub">Rellena la partida de mantenimiento de todos los salones abiertos que aún no la tienen.</p>
      <div style="display:flex;gap:8px;align-items:center"><input class="input" id="pr-mb" inputmode="decimal" placeholder="€ por salón" style="max-width:130px"><button class="btn" id="pr-mbb" ${edit ? '' : 'disabled'}>Rellenar</button></div></div>
    ${avisos.length ? `<div class="card" style="border-color:var(--warn)"><h3 style="color:var(--warn)">No invertir</h3><p class="sub">Salones que cierran, se fusionan o pasan a franquicia y tienen partidas:</p>${avisos.map((s) => `<div style="font-size:13px"><b>${esc(s.nombre)}</b> · ${esc(SITU[s.situacion])} · ${eur(totSal(s))}</div>`).join('')}</div>` : ''}
    <div class="card"><h3>Cómo se usa</h3><p class="sub" style="margin:0">Escribe el importe en la celda y pulsa Intro. «Traer lo pendiente» añade como partidas las obras de salón propio que no se han ejecutado (con su importe). Al aprobar, el total se congela y las obras de ${y} cuentan contra él en el Resumen.</p></div>
  </div></div></div>`;
  el.innerHTML = h;
  const again = () => renderPresupuesto(el, sid);
  el.querySelector('#pr-q').oninput = (e) => { f.q = e.target.value; clearTimeout(C.S._prq); C.S._prq = setTimeout(() => { again(); const q = el.querySelector('#pr-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); };
  el.querySelector('#pr-m').onchange = (e) => { f.marca = e.target.value; again(); };
  el.querySelector('#pr-z').onchange = (e) => { f.zona = e.target.value; again(); };
  el.querySelectorAll('input.pi').forEach((inp) => {
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } };
    inp.onchange = async () => {
      const raw = inp.value.trim(); const n = raw === '' ? 0 : Number(raw.replace(/\./g, '').replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) { C.toast('Eso no es un importe'); return again(); }
      await savePartida(pres, +inp.dataset.s, inp.dataset.p, n);
      again();
    };
  });
  el.querySelectorAll('[data-sit]').forEach((sel) => sel.onchange = async () => {
    const s = salon(+sel.dataset.sit); const { error } = await C.sb.from('salones').update({ situacion: sel.value, updated_at: new Date().toISOString() }).eq('id', s.id);
    if (error) return C.err(error); s.situacion = sel.value; again();
  });
  const res = el.querySelector('#pr-res'); if (res) res.onchange = async () => {
    // la reserva la cambia quien puede editar el borrador; se guarda por la función de estado solo al aprobar
    const v = Math.max(0, Math.min(50, +res.value || 0));
    const { error } = await C.sb.rpc('obras_presupuesto_reserva', { p_id: pres.id, p_pct: v });
    if (error) return C.err(error); pres.reserva_pct = v; again();
  };
  el.querySelector('#pr-mbb').onclick = async () => {
    const n = Number(String(el.querySelector('#pr-mb').value).replace(/\./g, '').replace(',', '.'));
    if (!n || n < 0) return C.toast('Pon el importe por salón');
    const obj = sal.filter((s) => s.situacion === 'abierto' && !+(val(s.id, 'mantenimiento')?.importe || 0));
    if (!(await C.confirmBox('Mantenimiento base', `Se pondrán ${eur(n)} de mantenimiento en ${obj.length} salones abiertos que aún no lo tienen.`))) return;
    const rows = obj.map((s) => ({ presupuesto_id: pres.id, salon_id: s.id, partida: 'mantenimiento', importe: n, updated_by: C.S.me.email }));
    const { error } = await C.sb.from('obras_partidas').upsert(rows, { onConflict: 'presupuesto_id,salon_id,partida' });
    if (error) return C.err(error); await loadPres(y); again();
  };
  const tr = el.querySelector('#pr-trae'); if (tr) tr.onclick = () => traerPendiente(sid, pres, again);
  const est = async (e) => { const { data, error } = await C.sb.rpc('obras_presupuesto_estado', { p_id: pres.id, p_estado: e }); if (error) return C.err(error); C.S.obrasPres[y] = data; C.toast(e === 'enviado' ? 'Enviado a dirección' : e === 'aprobado' ? 'Presupuesto aprobado y congelado' : 'Presupuesto reabierto'); again(); };
  el.querySelector('#pr-env')?.addEventListener('click', async () => { if (await C.confirmBox('Enviar a dirección', `Se envía el presupuesto ${y} (${eur(total + reserva)}). Después solo un administrador podrá cambiarlo.`)) est('enviado'); });
  el.querySelector('#pr-apr')?.addEventListener('click', async () => { if (await C.confirmBox('Aprobar y congelar', `El presupuesto de obras ${y} queda aprobado en ${eur(total + reserva)}. Las obras de ${y} contarán contra este importe.`)) est('aprobado'); });
  el.querySelector('#pr-reab')?.addEventListener('click', async () => { if (await C.confirmBox('Reabrir el presupuesto', 'Vuelve a borrador y se puede cambiar. El importe aprobado se borra hasta que se apruebe de nuevo.')) est('borrador'); });
}
async function savePartida(pres, salonId, partida, importe, extra = {}) {
  const parts = C.S.obrasPart[pres.anio];
  const cur = parts.find((x) => x.salon_id === salonId && x.partida === partida);
  if (!importe && cur && !cur.origen_item_id) {
    const { error } = await C.sb.from('obras_partidas').delete().eq('id', cur.id); if (error) return C.err(error);
    C.S.obrasPart[pres.anio] = parts.filter((x) => x.id !== cur.id); return;
  }
  const row = { presupuesto_id: pres.id, salon_id: salonId, partida, importe: importe || 0, updated_by: C.S.me.email, updated_at: new Date().toISOString(), ...extra };
  const { data, error } = await C.sb.from('obras_partidas').upsert(row, { onConflict: 'presupuesto_id,salon_id,partida' }).select().single();
  if (error) return C.err(error);
  if (cur) Object.assign(cur, data); else parts.push(data);
}
const partidaDe = (it) => ({ Clima: 'clima', 'Imagen / Rótulo': 'imagen', Cierre: 'cierre' }[it.data.tipo] || (/cierre|desalojo/i.test(it.name) ? 'cierre' : /clima|aire|temperatura/i.test(it.name) ? 'clima' : /r[oó]tulo|vinil|imagen/i.test(it.name) ? 'imagen' : 'reforma'));
async function traerPendiente(sid, pres, again) {
  const ya = new Set((C.S.obrasPart[pres.anio] || []).map((p) => p.nota || '').join('\n').match(/#\d+/g) || []);
  const cand = allObras()
    .filter(({ b, it }) => !esFranq(it) && it.data.salon && ['nueva', 'presupuestando', 'pdte_aprobacion', 'aprobada', 'parada'].includes(it.group_id) && anioObra(b, it) < pres.anio && (num(it.data.presupuesto_total) || 0) > 0 && !ya.has('#' + it.id));
  const r = document.getElementById('modal-root');
  r.innerHTML = `<div class="modal"><form class="box" style="width:min(640px,100%);max-height:85vh;overflow:auto"><h3>Traer lo pendiente al presupuesto ${pres.anio}</h3>
    <p class="sub" style="margin:0;color:var(--muted)">Obras de salón propio sin ejecutar, con importe. Se suman a la partida de su salón y la obra pasa a contar en ${pres.anio}.</p>
    <div class="rows">${cand.map(({ b, it }) => `<label class="r" style="cursor:pointer"><input type="checkbox" name="i" value="${it.id}" ${['nueva', 'presupuestando', 'pdte_aprobacion'].includes(it.group_id) ? 'checked' : ''}><span class="t">${esc(it.name)}</span><span class="tag muted">${esc(C.groupOf(b, it.group_id)?.title || '')}</span><span class="d">${esc(salonName(it.data.salon))} · ${esc(PARTIDAS.find(([k]) => k === partidaDe(it))[1])} · ${eur(num(it.data.presupuesto_total))}</span></label>`).join('') || '<div class="empty">No hay obras pendientes con importe.</div>'}</div>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" id="cx">Cancelar</button>${cand.length ? '<button class="btn primary">Añadir al presupuesto</button>' : ''}</div></form></div>`;
  r.querySelector('#cx').onclick = () => { r.innerHTML = ''; };
  r.querySelector('form').onsubmit = async (e) => {
    e.preventDefault(); const ids = [...new FormData(e.target).getAll('i')].map(Number); r.innerHTML = '';
    for (const id of ids) {
      const { it } = cand.find((x) => x.it.id === id); const p = partidaDe(it);
      const cur = (C.S.obrasPart[pres.anio] || []).find((x) => x.salon_id === +it.data.salon && x.partida === p);
      const nota = [cur?.nota, `${it.name} (#${it.id})`].filter(Boolean).join('\n');
      await savePartida(pres, +it.data.salon, p, (+cur?.importe || 0) + num(it.data.presupuesto_total), { nota, origen_item_id: cur?.origen_item_id || it.id });
      await C.setField(it.id, 'anio_presupuesto', pres.anio, { noHist: true });
    }
    C.toast(ids.length + ' obras añadidas al presupuesto'); again();
  };
}

/* ---------- pagos y cierre económico ---------- */
export function renderPagos(el, sid, ctx) {
  C = ctx || C; css();
  const all = obrasBoards(sid).concat(C.S.boards.filter((b) => b.space_id === sid && isMantBoard(b))).flatMap((b) => C.topItems(b.id).map((it) => ({ b, it })));
  const list = all.filter(({ it }) => (num(it.data.pendiente_de_pago) || 0) > 0 && inScope(it)).sort((a, z) => (dias(desde(z.it)) || 0) - (dias(desde(a.it)) || 0));
  const tot = sum(list, ({ it }) => num(it.data.pendiente_de_pago)); const v90 = list.filter(({ it }) => (dias(desde(it)) || 0) > 90);
  let h = `<div class="page">${C.headHtml(titulo(sid, 'pagos'), 'Pagos y cierre económico: obras terminadas o en curso con importes pendientes de pagar al proveedor.', `<button class="btn sm" data-obgo="space">← Resumen</button>`)}
    <div class="ob-tb">${scopeTabs()}</div>
    <div class="ob-kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="${tot ? 'bad' : ''}"><span>Pendiente de pago</span><b>${eur(tot)}</b><small>${list.length} obras</small></div><div class="${v90.length ? 'bad' : ''}"><span>Más de 90 días</span><b>${eur(sum(v90, ({ it }) => num(it.data.pendiente_de_pago)))}</b><small>${v90.length} obras</small></div><div><span>Mayor importe</span><b>${list.length ? eur(Math.max(...list.map(({ it }) => num(it.data.pendiente_de_pago)))) : '—'}</b><small>${list.length ? esc([...list].sort((a, z) => num(z.it.data.pendiente_de_pago) - num(a.it.data.pendiente_de_pago))[0].it.name) : ''}</small></div></div>
    <div class="card" style="padding:0;overflow:auto"><table class="ob-t"><thead><tr><th>Obra</th><th>Salón</th><th>Quién paga</th><th>Proveedor</th><th>Fase</th><th class="n">Pendiente</th><th class="n">Días</th><th></th></tr></thead><tbody>
    ${list.map(({ b, it }) => { const d = dias(desde(it)); return `<tr data-open="${it.id}"><td><b>${esc(it.name)}</b></td><td>${esc(salonName(it.data.salon))}</td><td>${esc(it.data.quien_paga || '')}</td><td>${esc(it.data.proveedor || '')}</td><td>${esc(C.groupOf(b, it.group_id)?.title || '')}</td><td class="n"><b>${eur(num(it.data.pendiente_de_pago))}</b></td><td class="n" style="${d > 90 ? 'color:var(--bad);font-weight:700' : ''}">${d ?? ''}</td><td class="n"><button class="btn sm" data-paid="${it.id}">Pagado</button></td></tr>`; }).join('') || '<tr><td colspan="8"><div class="empty">Nada pendiente de pago.</div></td></tr>'}
    ${list.length ? `<tr class="tot"><td colspan="5">Total</td><td class="n">${eur(tot)}</td><td colspan="2"></td></tr>` : ''}</tbody></table></div>
    <p class="msg">«Días» cuenta desde el fin previsto, la fecha de ejecución o la de inicio de la obra. Al marcar «Pagado» se pone a cero el pendiente y, si estaba en «Cierre económico», la obra pasa a «Cerrada».</p></div>`;
  el.innerHTML = h;
  bindScope(el, () => renderPagos(el, sid));
  el.querySelector('[data-obgo="space"]').onclick = () => { C.S.view = { kind: 'space', id: sid }; location.hash = 'space-' + sid; };
  el.querySelectorAll('tr[data-open]').forEach((r) => r.onclick = () => C.openItem(+r.dataset.open));
  el.querySelectorAll('[data-paid]').forEach((x) => x.onclick = async (e) => {
    e.stopPropagation(); const it = C.S.items.find((i) => i.id === +x.dataset.paid); if (!it) return;
    if (!(await C.confirmBox('Marcar como pagada', `${it.name}: se pone a cero el pendiente de pago (${eur(num(it.data.pendiente_de_pago))}).`))) return;
    const data = { ...it.data }; delete data.pendiente_de_pago;
    await C.updateItem(it.id, it.group_id === 'cierre_economico' ? { data, group_id: 'cerrada' } : { data });
    renderPagos(el, sid);
  });
}

/* ---------- ficha: aprobación, parada y mantenimiento ---------- */
export function drawerBlock(b, it) {
  if (it.parent_id) return '';
  if (isMantBoard(b)) {
    const lim = +b.settings.limite_obra || 2000; const imp = num(it.data.presupuesto_total) || 0;
    return imp > lim ? `<div class="ob-ap warn"><h4>Supera el límite de mantenimiento</h4><div>${eur(imp)} es más de ${eur(lim)}: debería tratarse como obra (con aprobación y presupuesto).</div><div class="acts"><button class="btn sm primary" id="ob-amobra">Pasar a Obras</button></div></div>` : '';
  }
  if (!isObrasBoard(b)) return '';
  const ap = it.data.aprobacion || {}; const imp = importePedido(it); const s = salon(it.data.salon);
  let h = '';
  if (it.group_id === 'parada' && !it.data.motivo_parada) h += `<div class="ob-ap warn"><h4>Parada sin motivo</h4><div>Escribe el motivo en «Motivo parada» para que se sepa por qué está parada.</div></div>`;
  if (ap.estado === 'pedida') {
    let eff = '';
    const y = anioObra(b, it); const pres = C.S.obrasPres?.[y];
    if (!esFranq(it) && pres) { const comp = sum(C.S.boards.filter(isObrasBoard).flatMap((bb) => C.topItems(bb.id).filter((x) => !esFranq(x) && anioObra(bb, x) === y && COMPROMETIDO.includes(x.group_id))), coste); const tot = pres.estado === 'aprobado' ? +pres.total_aprobado : sum(C.S.obrasPart[y] || [], (p) => +p.importe); eff = `<div class="eff"><span>Presupuesto ${y}</span><b>${eur(tot)}</b><span>Comprometido</span><b>${eur(comp)}</b><span>Disponible tras aprobar</span><b style="color:${tot - comp - (imp || 0) < 0 ? 'var(--bad)' : 'var(--ok)'}">${eur(tot - comp - (imp || 0))}</b></div>`; }
    h += `<div class="ob-ap warn"><h4>Pendiente de aprobación</h4><div><b>${eur(imp)}</b>${s ? ' · ' + esc(s.nombre) : ''}${esFranq(it) ? ' · la paga el franquiciado: adjunta su conformidad' : ''}${ap.pedida_por ? ' · pedida por ' + esc(C.member(ap.pedida_por)?.name || ap.pedida_por) : ''}</div>${eff}
      ${isAdmin() ? `<div class="acts"><button class="btn sm primary" data-dec="aprobada" data-id="${it.id}">Aprobar</button><button class="btn sm" data-dec="otra_oferta" data-id="${it.id}">Pedir otra oferta</button><button class="btn sm" data-dec="pospuesta" data-id="${it.id}">Posponer</button><button class="btn sm danger" data-dec="rechazada" data-id="${it.id}">Rechazar</button></div>` : '<div class="msg">Esperando la decisión de dirección.</div>'}</div>`;
  } else if (ap.estado && ap.estado !== 'pedida') {
    h += `<div class="ob-ap ${ap.estado === 'aprobada' ? 'ok' : ''}"><h4>${esc(DECIS[ap.estado] || ap.estado)}</h4><div>${ap.estado === 'aprobada' ? 'Importe aprobado <b>' + eur(num(it.data.importe_aprobado)) + '</b>' : ''}${ap.decidida_por ? ' · ' + esc(C.member(ap.decidida_por)?.name || ap.decidida_por) : ''}${ap.decidida_at ? ' · ' + esc(C.fmtD(String(ap.decidida_at).slice(0, 10))) : ''}${ap.nota ? ' · «' + esc(ap.nota) + '»' : ''}</div>
      ${['otra_oferta', 'pospuesta'].includes(ap.estado) && ['nueva', 'presupuestando', 'parada'].includes(it.group_id) ? '<div class="acts"><button class="btn sm" id="ob-pedir">Volver a pedir aprobación</button></div>' : ''}</div>`;
  } else if (['nueva', 'presupuestando'].includes(it.group_id)) {
    h += `<div class="ob-ap"><h4>Aprobación</h4><div>${imp ? 'Con la oferta de <b>' + eur(imp) + '</b> ya se puede pedir la aprobación.' : 'Rellena «Presupuesto (oferta)» para poder pedir la aprobación.'}</div><div class="acts"><button class="btn sm primary" id="ob-pedir" ${imp ? '' : 'disabled'}>Pedir aprobación</button></div></div>`;
  }
  return h;
}
export function bindDrawer(root, b, it, rerender) {
  bindDecide(root, rerender);
  if (isObrasBoard(b) && it.data.aprobacion?.estado === 'pedida') { const y = anioObra(b, it); if (!C.S.obrasPres || !(y in C.S.obrasPres)) loadPres(y).then(rerender); }
  root.querySelector('#ob-pedir')?.addEventListener('click', async () => {
    const imp = num(it.data.presupuesto_total); if (!imp) return C.toast('Falta el importe de la oferta');
    const data = { ...it.data, aprobacion: { estado: 'pedida', importe: imp, pedida_por: C.S.me.email.toLowerCase(), pedida_at: new Date().toISOString() } };
    await C.updateItem(it.id, { data, group_id: 'pdte_aprobacion' });
    C.toast('Aprobación pedida: le llega a Jaime en Mi trabajo'); rerender();
  });
  root.querySelector('#ob-amobra')?.addEventListener('click', async () => {
    const ob = +b.settings.obras_board; if (!C.board(ob)) return C.toast('No hay tablero de obras configurado');
    if (!(await C.confirmBox('Pasar a Obras', `«${it.name}» se mueve al tablero de obras, en la fase «Nueva», con su historial y comentarios.`))) return;
    const data = { ...it.data, quien_paga: it.data.quien_paga || (it.data.origen === 'Franquiciado' ? 'Franquiciado' : 'Provalliance') };
    await C.updateItem(it.id, { board_id: ob, group_id: 'nueva', data });
    for (const s of C.S.items.filter((x) => x.parent_id === it.id)) await C.updateItem(s.id, { board_id: ob }, { noHist: true });
    C.toast('Pasada a Obras'); rerender();
  });
}
/* Mover a «Parada» pide el motivo; a «Aprobada» solo con la aprobación hecha. Devuelve el parche final o null. */
export async function checkMove(b, it, patch) {
  if (!isObrasBoard(b) || !patch.group_id || patch.group_id === it.group_id) return patch;
  if (patch.group_id === 'parada' && !it.data.motivo_parada) {
    const m = await C.ask('¿Por qué se para?', 'Motivo de la parada', ''); if (!m) return null;
    return { ...patch, data: { ...(patch.data || it.data), motivo_parada: m } };
  }
  if (patch.group_id === 'aprobada' && ['nueva', 'presupuestando', 'pdte_aprobacion'].includes(it.group_id) && it.data.aprobacion?.estado !== 'aprobada') {
    if (isAdmin()) { if (await C.confirmBox('Aprobar la obra', `Pasar a «Aprobada» es aprobarla por ${eur(importePedido(it))}.`)) { await decidir(it.id, 'aprobada'); } return null; }
    C.toast('Para pasar a «Aprobada» hay que pedir la aprobación (botón en la ficha)'); return null;
  }
  if (patch.group_id !== 'parada' && it.group_id === 'parada' && it.data.motivo_parada) {
    const data = { ...(patch.data || it.data) }; delete data.motivo_parada; return { ...patch, data };
  }
  return patch;
}
