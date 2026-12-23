/* Synqalia · Red · lista común por local
   Compras, Deuda (y Locales) enseñan lo mismo a la izquierda: ID de salón, local, titular y quién lo lleva,
   con los mismos filtros (abiertos por defecto, propios/franquicias, área manager y buscador).
   Quién ve cada local lo decide el servidor (RLS con locales_visibles()). */

import * as FB from './franq-buscar.js?v=1';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const VIVOS = ['explotacion', 'apertura'];

export function css() {
  if (document.getElementById('rl-css')) return;
  const s = document.createElement('style'); s.id = 'rl-css';
  s.textContent = `
  .lc-bar { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:8px; }
  .lc-bar .input { max-width:280px; }
  .lc-chips { display:flex; gap:4px; flex-wrap:wrap; }
  .lc-chips button { border:1px solid var(--line); background:var(--panel); border-radius:999px; padding:4px 11px; font:inherit; font-size:12.5px; cursor:pointer; color:var(--muted); }
  .lc-chips button[aria-pressed="true"] { background:var(--ink); color:var(--panel); border-color:var(--ink); }
  .lc-wrap { overflow:auto; max-height:calc(100vh - 235px); border:1px solid var(--line); border-radius:14px; background:var(--panel); }
  table.lc-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.lc-t th { text-align:left; font-size:11px; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); font-weight:700; padding:8px; border-bottom:1px solid var(--line); position:sticky; top:0; background:var(--panel); z-index:1; white-space:nowrap; }
  table.lc-t td { padding:7px 8px; border-bottom:1px solid var(--line); vertical-align:middle; }
  table.lc-t tr[data-l] { cursor:pointer; } table.lc-t tr[data-l]:hover td { background:var(--soft); }
  table.lc-t th.n, table.lc-t td.n { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
  table.lc-t th[data-sort] { cursor:pointer; user-select:none; } table.lc-t th[data-sort]:hover { color:var(--ink); }
  table.lc-t tfoot td { position:sticky; bottom:0; background:var(--soft); font-weight:700; border-top:2px solid var(--line); }
  table.lc-t td.muted, table.lc-t .muted { color:var(--muted); } table.lc-t .bad { color:var(--bad); } table.lc-t .ok { color:var(--ok,#00a35c); }
  table.lc-t td.sep, table.lc-t th.sep { border-left:1px solid var(--line); }
  .lc-dni { font-family:ui-monospace,Menlo,monospace; font-size:12px; color:var(--muted); white-space:nowrap; }
  .lc-rev { color:var(--warn); font-weight:700; font-size:12px; }
  .rl-bar { display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-bottom:10px; padding:10px 12px; background:var(--panel); border:1px solid var(--line); border-radius:12px; }
  .rl-f { display:grid; gap:3px; font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; }
  .rl-f .input { width:auto; min-width:120px; font-size:13px; text-transform:none; letter-spacing:0; font-weight:400; color:var(--ink); }
  .rl-q .input { width:240px; }
  .rl-cov { display:grid; gap:3px; margin:0 0 8px; font-size:12px; }
  .rl-cov .row { display:grid; grid-template-columns:140px repeat(var(--n),minmax(18px,1fr)) auto; gap:2px; align-items:center; }
  .rl-cov .row > b { font-weight:600; } .rl-cov .row > small { color:var(--muted); padding-left:8px; white-space:nowrap; }
  .rl-cov i { height:14px; border-radius:3px; background:#e9ecf2; display:block; }
  .rl-cov i.ok { background:#00c875; } .rl-cov i.part { background:#fdab3d; } .rl-cov i.sel { outline:2px solid var(--ink); outline-offset:-1px; }
  .rl-cov .hd span { font-size:10px; color:var(--muted); text-align:center; }
  .rl-aviso { background:#fff6e5; border:1px solid #f5d08a; color:#7a4b00; border-radius:10px; padding:8px 12px; font-size:12.5px; margin-bottom:8px; }
  .rl-sub { display:block; font-size:11.5px; color:var(--muted); font-weight:400; }
  .rl-tabs { display:flex; gap:0; border-bottom:1px solid var(--line); margin-bottom:10px; overflow-x:auto; }
  .rl-tabs button { border:0; background:none; font:inherit; font-size:14px; font-weight:600; color:var(--muted); padding:10px 18px; cursor:pointer; border-bottom:3px solid transparent; margin-bottom:-1px; white-space:nowrap; }
  .rl-tabs button:hover { color:var(--ink); }
  .rl-tabs button[aria-selected="true"] { color:var(--ink); border-bottom-color:var(--accent,#2c5fd0); }
  .rl-kpis { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:10px; }
  @media (max-width:800px) { .rl-kpis { grid-template-columns:repeat(2,minmax(0,1fr)); } }
  .rl-kpis > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:9px 12px; display:grid; gap:2px; }
  .rl-kpis span { font-size:12px; color:var(--muted); } .rl-kpis b { font-size:20px; } .rl-kpis small { font-size:12px; color:var(--muted); }
  .rl-kpis .bad { color:var(--bad); } .rl-kpis .ok { color:var(--ok,#00a35c); }
  `;
  document.head.appendChild(s);
}

/* Locales que el usuario puede ver (RLS), con lo necesario para la lista. */
export async function locales(C, empresa) {
  const [{ data, error }, fq] = await Promise.all([C.sb.from('locales')
    .select('id,dni,nombre,marca,propio,estado,ciudad,provincia,franquiciado,sociedad,responsable,responsable_email')
    .eq('company_id', empresa).order('nombre').limit(5000), FB.nombres(C, empresa)]);
  if (error) throw error;
  return (data || []).map((l) => ({ ...l, fq: fq.get(l.id) || '' })); // fq: persona y empresa franquiciada, para buscar
}

/* Estado de los filtros, guardado por pantalla. fijo = 'propio' | 'franquicia' en los grupos de un solo modelo. */
export function filtros(C, key, fijo) {
  const F = (C.S[key] ||= { estado: 'vivos', modelo: 'todos', am: '', q: '' });
  if (fijo) F.modelo = fijo;
  return F;
}

/* Quién lleva el local, por su nombre: los salones cerrados guardan el nombre pero no el correo, y por correo la misma persona salía dos veces. */
export const amDe = (l) => norm(l?.responsable || l?.responsable_email);

/* Contexto de la lista: qué filtros tienen sentido para este usuario. */
export function contexto(C, all, fijo) {
  const me = (C.S.me?.email || '').toLowerCase();
  const ams = [...new Map(all.filter(amDe).map((l) => [amDe(l), (l.responsable || l.responsable_email).trim()])).entries()]
    .sort((a, z) => String(a[1]).localeCompare(String(z[1])));
  return {
    me,
    dosModelos: !fijo && all.some((l) => l.propio) && all.some((l) => !l.propio),
    todosMios: all.length > 0 && all.every((l) => (l.responsable_email || '').toLowerCase() === me),
    ams,
  };
}

export function pasa(l, F, extra) {
  if (!l) return F.estado === 'todos' && F.modelo === 'todos' && !F.am && FB.casa(F.q, [extra]);
  if (F.modelo !== 'todos' && (F.modelo === 'propio') !== !!l.propio) return false;
  if (F.estado === 'vivos' && !VIVOS.includes(l.estado)) return false;
  if (F.estado === 'cerrado' && l.estado !== 'cerrado') return false;
  if (F.am && amDe(l) !== F.am) return false;
  if (F.q && !FB.casa(F.q, [l.nombre, l.dni, l.ciudad, l.provincia, l.franquiciado, l.sociedad, l.responsable, l.marca, l.fq, extra])) return false;
  return true;
}

/* Barra de filtros (misma en todas las listas): desplegables con etiqueta, sin botones sueltos. */
export function sel(C, id, label, value, opts, attrs = '') {
  const esc = C.esc;
  return `<label class="rl-f"><span>${esc(label)}</span><select class="input" id="${id}" ${attrs}>${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
}
export function barra(C, F, ctx, all, opts = {}) {
  const esc = C.esc;
  const cnt = (f) => all.filter((l) => (F.modelo === 'todos' || (F.modelo === 'propio') === !!l.propio) && f(l)).length;
  return `<div class="rl-bar">
    <label class="rl-f rl-q"><span>Buscar</span><input class="input" id="rl-q" placeholder="${esc(opts.placeholder || 'Local, ID de salón, franquiciado…')}" value="${esc(F.q || '')}"></label>
    ${opts.antes || ''}
    ${sel(C, 'rl-estado', 'Situación', F.estado, [['vivos', `Abiertos (${cnt((l) => VIVOS.includes(l.estado))})`], ['cerrado', `Cerrados (${cnt((l) => l.estado === 'cerrado')})`], ['todos', 'Todos']])}
    ${ctx.dosModelos ? sel(C, 'rl-modelo', 'Tipo', F.modelo, [['todos', 'Propios y franquicias'], ['propio', 'Propios'], ['franquicia', 'Franquicias']]) : ''}
    ${!ctx.todosMios && ctx.ams.length > 1 ? sel(C, 'rl-am', 'Área manager', F.am, [['', 'Todos'], ...ctx.ams]) : ''}
    ${opts.extra || ''}
  </div>`;
}
export function bindBarra(el, F, draw) {
  for (const [id, k] of [['#rl-estado', 'estado'], ['#rl-modelo', 'modelo'], ['#rl-am', 'am']]) { const x = el.querySelector(id); if (x) x.onchange = () => { F[k] = x.value; draw(); }; }
  const q = el.querySelector('#rl-q');
  if (q) q.oninput = () => { F.q = q.value; clearTimeout(F._t); F._t = setTimeout(() => { draw(); const n = el.querySelector('#rl-q'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 220); };
}

/* Columnas fijas de la izquierda: ID de salón · Local · Titular · Lo lleva */
export function colsHead(ctx) {
  return `<th>ID de salón</th><th>Local</th><th>Titular</th>${ctx.todosMios ? '' : '<th>Lo lleva</th>'}`;
}
export function colsRow(C, l, ctx, fallback = {}) {
  const esc = C.esc;
  if (!l) return `<td class="lc-dni">${esc(fallback.codigo || '')}</td><td><b>${esc(fallback.nombre || '')}</b> <span class="lc-rev" title="Este código no está en ninguna ficha de local">sin local</span></td><td>${esc(fallback.titular || '')}</td>${ctx.todosMios ? '' : `<td>${esc(fallback.am || '')}</td>`}`;
  return `<td class="lc-dni">${esc(l.dni || '')}</td><td><b>${esc(l.nombre || '')}</b><span class="rl-sub">${esc([l.marca, l.propio ? 'Propio' : 'Franquicia', l.estado === 'cerrado' ? 'cerrado' : ''].filter(Boolean).join(' · '))}</span></td><td>${esc((l.propio ? l.sociedad : l.franquiciado) || '')}</td>${ctx.todosMios ? '' : `<td>${esc(l.responsable || '')}</td>`}`;
}
export const nColsIzq = (ctx) => (ctx.todosMios ? 3 : 4);

/* Orden por columna: F.sort = { k, dir } */
export function ordenar(list, F, get) {
  const s = F.sort; if (!s) return list;
  const v = (x) => get(x, s.k);
  return [...list].sort((a, z) => { const A = v(a), Z = v(z); const r = typeof A === 'number' || typeof Z === 'number' ? (+A || 0) - (+Z || 0) : String(A ?? '').localeCompare(String(Z ?? '')); return s.dir === 'asc' ? r : -r; });
}
export function bindOrden(el, F, draw) {
  el.querySelectorAll('th[data-sort]').forEach((th) => th.onclick = () => { const k = th.dataset.sort; F.sort = F.sort?.k === k ? { k, dir: F.sort.dir === 'asc' ? 'desc' : 'asc' } : { k, dir: th.classList.contains('n') ? 'desc' : 'asc' }; draw(); });
}
export const flecha = (F, k) => (F.sort?.k === k ? (F.sort.dir === 'asc' ? ' ▲' : ' ▼') : '');
