/* Synqalia · Dashboard del salón (P&L mensual) y dashboards por área manager
   - Jaime sube cada mes el pack de dashboards de salones (HTML con «const D = {...}» embebido; también vale el JSON).
     Se lee en el navegador y se guarda con pyg_cargar(): una fila por salón, mes y escenario (real / budget) en euros.
   - Cada salón se casa con su local por local_codigos (sistema 'cco_pyg'); las comisiones por tienda con 'comisiones'.
   - Lo ve el administrador (toda la red) y cada área manager (solo los locales que lleva hoy: RLS con pyg_locales()).
   Pantallas: Salones propios › Dashboard, Red › Carga del P&L, pestaña «Dashboard» en la ficha y bloque en el Resumen. */

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MC = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}-01`;
const nf = (n, d = 0) => (n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d }));
const eur = (n) => (n == null || !isFinite(n) ? '—' : nf(n) + ' €');
const keur = (n) => (n == null || !isFinite(n) ? '—' : nf(n / 1000, Math.abs(n) < 100000 ? 1 : 0) + ' K€');
const pc = (n, d = 1) => (n == null || !isFinite(n) ? '—' : nf(n * 100, d) + ' %');
const var_ = (n) => (n == null || !isFinite(n) ? '—' : (n > 0 ? '+' : n < 0 ? '−' : '') + nf(Math.abs(n) * 100, 1) + ' %');
const pp = (n) => (n == null || !isFinite(n) ? '—' : (n > 0 ? '+' : n < 0 ? '−' : '') + nf(Math.abs(n) * 100, 1) + ' pp');
const cl = (n, inv) => (n == null || !isFinite(n) || n === 0 ? '' : (inv ? n < 0 : n > 0) ? 'pg-ok' : 'pg-bad');
const LFL_TXT = { LFL: 'Comparables', OP: 'Aperturas', CL: 'Cerrados' };

function css() {
  if (document.getElementById('pg-css')) return;
  const s = document.createElement('style'); s.id = 'pg-css';
  s.textContent = `
  .pg-k { display:grid; grid-template-columns:repeat(auto-fill,minmax(160px,1fr)); gap:10px; margin-bottom:10px; }
  .pg-k > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:9px 12px; }
  .pg-k .t { font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; }
  .pg-k .v { font-size:21px; font-weight:800; margin-top:4px; }
  .pg-k .s { font-size:12px; color:var(--muted); margin-top:3px; }
  .pg-ok { color:#15803d !important; } .pg-bad { color:#b91c1c !important; } .pg-warn { color:#b45309 !important; }
  .pg-tabs { display:flex; gap:4px; background:var(--soft); border:1px solid var(--line); border-radius:10px; padding:3px; width:max-content; max-width:100%; flex-wrap:wrap; margin-bottom:10px; }
  .pg-tabs button { border:0; background:none; padding:6px 12px; border-radius:8px; font:inherit; font-size:13.5px; cursor:pointer; color:var(--muted); }
  .pg-tabs button[aria-selected="true"] { background:var(--panel); color:var(--ink); font-weight:700; box-shadow:0 1px 2px rgba(0,0,0,.08); }
  .pg-bar { display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-bottom:8px; }
  .pg-bar label { display:grid; gap:3px; font-size:11px; color:var(--muted); font-weight:700; text-transform:uppercase; }
  .pg-wrap { overflow-x:auto; background:var(--panel); border:1px solid var(--line); border-radius:12px; }
  table.pg-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.pg-t th { text-align:right; font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; padding:8px; border-bottom:1px solid var(--line); white-space:nowrap; background:var(--panel); position:sticky; top:0; }
  table.pg-t td { text-align:right; padding:7px 8px; border-bottom:1px solid var(--line); white-space:nowrap; }
  table.pg-t th.l, table.pg-t td.l { text-align:left; }
  table.pg-t th.pg-so { cursor:pointer; user-select:none; } table.pg-t th.pg-so:hover { color:var(--ink, inherit); }
  table.pg-t tr[data-l] { cursor:pointer; } table.pg-t tr[data-l]:hover td { background:var(--soft); }
  table.pg-t tr.g td { background:var(--soft); font-weight:700; font-size:12px; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); text-align:left; }
  table.pg-t tr.tot td { font-weight:800; }
  .pg-att { background:#fff7ed; border:1px solid #fed7aa; border-radius:12px; padding:9px 12px; font-size:13px; display:grid; gap:5px; margin-bottom:10px; }
  .pg-att a { cursor:pointer; }
  .pg-ch { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:10px; margin-bottom:10px; }
  .pg-lg { font-size:12px; color:var(--muted); margin:2px 0 6px; } .pg-lg b { font-weight:700; }
  .pg-drop { border:2px dashed var(--line); border-radius:12px; padding:22px; text-align:center; background:var(--panel); cursor:pointer; }
  .pg-basic { display:grid; grid-template-columns:repeat(auto-fill,minmax(180px,1fr)); gap:10px 12px; }
  .pg-basic label { display:grid; gap:3px; font-size:12px; color:var(--muted); }
  .pg-basic .v { font-size:16px; font-weight:700; color:var(--ink); }
  `;
  document.head.appendChild(s);
}

/* ---------- cuadre con Maxneo (manda Maxneo) ---------- */
// Ventas del P&L (sin IVA) contra facturación neta de Maxneo, por local y mes.
// Alarma: diferencia de más de 1.000 € y más del 3 %, o un mes que solo está en uno de los dos.
const CUADRE_EUR = 1000, CUADRE_PCT = 0.03;
async function leerMaxneo() {
  try { return await todo(() => C.sb.from('equipo_salon_mes').select('local_id,mes,facturacion_neta').eq('company_id', EMPRESA()).not('local_id', 'is', null).order('id')); } catch { return []; }
}
function cuadre(pygReal, mx) {
  const m = new Map(); const key = (l, mes) => l + '|' + String(mes).slice(0, 7);
  const hasta = pygReal.reduce((h, r) => (String(r.mes).slice(0, 7) > h ? String(r.mes).slice(0, 7) : h), '');
  mx = mx.filter((r) => String(r.mes).slice(0, 7) <= hasta); // solo meses que ya tiene el P&L
  const meses = new Set(mx.map((r) => String(r.mes).slice(0, 7)));
  mx.forEach((r) => { const k = key(r.local_id, r.mes); const o = m.get(k) || { local_id: r.local_id, mes: String(r.mes).slice(0, 7), pyg: null, mx: 0 }; o.mx += +r.facturacion_neta || 0; m.set(k, o); });
  pygReal.forEach((r) => { if (!r.local_id || !meses.has(String(r.mes).slice(0, 7))) return; const k = key(r.local_id, r.mes); const o = m.get(k) || { local_id: r.local_id, mes: String(r.mes).slice(0, 7), pyg: 0, mx: null }; o.pyg = (o.pyg || 0) + (+r.ventas || 0); m.set(k, o); });
  const out = [...m.values()].map((o) => { const d = (o.pyg || 0) - (o.mx || 0); const pct = o.mx ? d / o.mx : null; return { ...o, dif: d, pct, alarma: Math.abs(d) > CUADRE_EUR && (pct == null || Math.abs(pct) > CUADRE_PCT) }; });
  const porLocal = new Map(); out.forEach((o) => { const a = porLocal.get(o.local_id) || []; a.push(o); porLocal.set(o.local_id, a); });
  return { filas: out, porLocal, hay: mx.length > 0 };
}

/* ---------- dashboard del salón: cuadro de mando (MTD / YTD, contra año anterior y contra budget) ---------- */
let FICHA = null; // datos del último salón abierto, para redibujar al cambiar periodo
function filasPeriodo(rows, esc_, y, d, h) { return rows.filter((r) => r.escenario === esc_ && +r.mes.slice(0, 4) === y && +r.mes.slice(5, 7) >= d && +r.mes.slice(5, 7) <= h); }
function cuadroMando(X, sel) {
  const { rows, Y, M, lfl } = X;
  const h = Math.min(+sel.mes || M, M); const d = sel.per === 'mes' ? h : 1;
  const nMes = h - d + 1;
  const a = suma(filasPeriodo(rows, 'real', Y, d, h)), p = suma(filasPeriodo(rows, 'real', Y - 1, d, h)), b = suma(filasPeriodo(rows, 'budget', Y, d, h));
  const comp = lfl === 'LFL';
  const ext = (o) => ({ ...o, servicios: o.ventas - o.producto, fte_m: o.fte / nMes, prod_fte: o.fte ? o.producto / o.fte : null, masa_fte: o.fte ? o.masa / o.fte : null, ebitda_fte: o.fte ? o.ebitda / o.fte : null, alq: -o.alquiler, opex_: -o.opex });
  const A = ext(a), P = ext(p), B = ext(b);
  // [etiqueta, campo, formato, menor es mejor, tipo de variación: 'rel' | 'pp']
  const M_ = [
    ['Ventas', 'ventas', eur, false, 'rel'], ['Servicios', 'servicios', eur, false, 'rel'], ['Producto', 'producto', eur, false, 'rel'], ['Peso del producto', 'prod_pct', pc, false, 'pp'],
    ['Visitas', 'visitas', nf, false, 'rel'], ['Ticket medio', 'ticket', (v) => eur(v), false, 'rel'],
    ['h', 'Productividad por FTE'], ['FTE medios', 'fte_m', (v) => nf(v, 1), false, 'rel'], ['Ventas / FTE / mes', 'fact_fte', eur, false, 'rel'], ['Visitas / FTE / mes', 'vis_fte', (v) => nf(v, 1), false, 'rel'], ['Producto / FTE / mes', 'prod_fte', eur, false, 'rel'], ['Coste salarial / FTE / mes', 'masa_fte', eur, true, 'rel'], ['EBITDA / FTE / mes', 'ebitda_fte', eur, false, 'rel'],
    ['h', 'Costes y resultado'], ['Masa salarial', 'masa', eur, true, 'rel'], ['Masa salarial / ventas', 'masa_pct', pc, true, 'pp'], ['Alquiler', 'alq', eur, true, 'rel'], ['Alquiler / ventas', 'alq_pct', pc, true, 'pp'], ['Coste de producto / ventas', 'cogs_pct', pc, true, 'pp'], ['Otros gastos (opex)', 'opex_', eur, true, 'rel'], ['EBITDA', 'ebitda', eur, false, 'abs'], ['Margen EBITDA', 'margen', pc, false, 'pp'],
  ];
  const vr = (x, y, inv, t) => { if (x == null || y == null || !isFinite(x) || !isFinite(y)) return '<td>—</td>'; const v = t === 'pp' ? x - y : t === 'abs' ? (y ? (x - y) / Math.abs(y) : null) : rel(x, y); return `<td class="${cl(v, inv)}">${t === 'pp' ? pp(v) : var_(v)}</td>`; };
  const opt = MESES.slice(0, M).map((m, i) => `<option value="${i + 1}" ${i + 1 === h ? 'selected' : ''}>${m}</option>`).join('');
  const per = sel.per === 'mes' ? `${MESES[h - 1].toLowerCase()} ${Y}` : `enero–${MESES[h - 1].toLowerCase()} ${Y}`;
  return `<div class="card"><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;justify-content:space-between"><h3 style="margin:0">Cuadro de mando · ${per}</h3>
    <div class="pg-bar" style="margin:0"><label>Ver<select class="input" id="pgf-per"><option value="ytd" ${sel.per !== 'mes' ? 'selected' : ''}>Acumulado del año (YTD)</option><option value="mes" ${sel.per === 'mes' ? 'selected' : ''}>Solo el mes (MTD)</option></select></label><label>${sel.per === 'mes' ? 'Mes' : 'Hasta'}<select class="input" id="pgf-mes">${opt}</select></label></div></div>
    <div class="pg-wrap" style="border:0;margin-top:10px"><table class="pg-t"><thead><tr><th class="l"></th><th>${Y}</th><th>${Y - 1}</th><th>vs ${Y - 1}${comp ? ' (LFL)' : ''}</th><th>Budget ${Y}</th><th>vs budget</th></tr></thead><tbody>
    ${M_.map((m) => m[0] === 'h' ? `<tr class="g"><td colspan="6">${m[1]}</td></tr>` : `<tr><td class="l">${m[0]}${m[1] === 'masa' ? ` <a data-eqm="${ym(Y, h)}" style="cursor:pointer;text-decoration:underline;font-size:12px">ver equipo ›</a>` : ''}</td><td><b>${m[2](A[m[1]])}</b></td><td>${p.n ? m[2](P[m[1]]) : '—'}</td>${comp && p.n ? vr(A[m[1]], P[m[1]], m[3], m[4]) : '<td>—</td>'}<td>${b.n ? m[2](B[m[1]]) : '—'}</td>${b.n ? vr(A[m[1]], B[m[1]], m[3], m[4]) : '<td>—</td>'}</tr>`).join('')}
    </tbody></table></div><p class="sub">${comp ? `Salón comparable (LFL): la comparación con ${Y - 1} es directa.` : `Salón ${(LFL_TXT[lfl] || lfl || '').toLowerCase()}: no se compara con ${Y - 1} (no es like for like); sí con el budget.`} Productividad por FTE: importes del periodo divididos entre los FTE de cada mes.</p></div>`;
}
/* Aproximación al budget del año siguiente a partir de lo real y la tendencia (no es el budget oficial). */
function prevision(X) {
  const { rows, Y, M, lfl } = X;
  const real = (y, d, h) => suma(filasPeriodo(rows, 'real', y, d, h)), bud = (d, h) => suma(filasPeriodo(rows, 'budget', Y, d, h));
  const ytd = real(Y, 1, M), bY = bud(1, M), bR = bud(M + 1, 12);
  if (!ytd.ventas) return '';
  const k = bY.ventas ? ytd.ventas / bY.ventas : 1;                 // cumplimiento del budget en lo que va de año
  const resto = bR.ventas ? bR.ventas * k : (ytd.ventas / M) * (12 - M);
  const vAnio = ytd.ventas + resto;                                   // cierre estimado del año en curso
  const d3 = Math.max(1, M - 2); const u3 = real(Y, d3, M), u3p = real(Y - 1, d3, M);
  const g = lfl === 'LFL' && u3p.ventas ? u3.ventas / u3p.ventas - 1 : 0; // tendencia: últimos 3 meses contra el año anterior
  const ultimo = rows.filter((r) => r.escenario === 'real' && r.mes === ym(Y, M))[0] || {};
  const fteHoy = +ultimo.fte || null;
  const vTend = vAnio * (1 + g);
  const vEquipo = fteHoy && u3.fact_fte ? fteHoy * u3.fact_fte * 12 : null;   // con el equipo de hoy y su productividad
  const masaFte = u3.fte ? u3.masa / u3.fte : null;
  const masa27 = fteHoy && masaFte ? fteHoy * masaFte * 12 : ytd.masa / M * 12;
  const alq27 = -(+ultimo.alquiler || ytd.alquiler / M) * 12;
  const opex27 = -ytd.opex / M * 12;
  const cogsR = ytd.ventas ? -ytd.cogs / ytd.ventas : 0;
  const otrosR = ytd.ventas ? (ytd.ebitda - (ytd.ventas + ytd.cogs - ytd.masa + ytd.alquiler + ytd.opex)) / ytd.ventas : 0;
  const ebitda = (v) => v - v * cogsR - masa27 - alq27 - opex27 + v * otrosR;
  const fila = (t, v) => `<tr><td class="l">${t}</td><td><b>${eur(v)}</b></td><td>${eur(ebitda(v))}</td><td>${pc(v ? ebitda(v) / v : null)}</td><td>${pc(v ? masa27 / v : null)}</td><td>${pc(v ? alq27 / v : null)}</td></tr>`;
  return `<div class="card"><h3>Aproximación al budget ${Y + 1}</h3><p class="sub">Sale de lo real de ${Y} y de la tendencia; sirve para preparar el budget ${Y + 1}, no lo sustituye.</p>
    <div class="pg-wrap" style="border:0"><table class="pg-t"><thead><tr><th class="l">Escenario</th><th>Ventas ${Y + 1}</th><th>EBITDA</th><th>Margen</th><th>Masa / ventas</th><th>Alquiler / ventas</th></tr></thead><tbody>
    ${fila(`Por tendencia (cierre ${Y} estimado ${eur(vAnio)}${lfl === 'LFL' ? ` ${var_(g)} como los últimos 3 meses` : ', sin tendencia: no es LFL'})`, vTend)}
    ${vEquipo ? fila(`Con el equipo de hoy (${nf(fteHoy, 1)} FTE × ${eur(u3.fact_fte)} por FTE y mes × 12)`, vEquipo) : ''}
    </tbody></table></div>
    <p class="sub">Masa salarial ${Y + 1}: FTE de ${MESES[M - 1].toLowerCase()} × coste por FTE de los últimos 3 meses × 12 (${eur(masa27)}; sin subida de convenio). Alquiler: renta de ${MESES[M - 1].toLowerCase()} × 12 (${eur(alq27)}). Coste de producto y otros gastos, en el mismo % que en ${Y}. Si el equipo ha bajado, el escenario «con el equipo de hoy» lo recoge.</p></div>`;
}
/* Bajar al árbol de equipo (Salones propios › Equipo de salones, equipo.js) en un mes y, si se da, en un salón. */
function irEquipo(localId, mes, am) {
  const anio = +String(mes).slice(0, 4) || new Date().getFullYear();
  C.S.eqF = { ...(C.S.eqF || {}), per: 'mes', anio, mes: String(mes).slice(0, 7), am: am || '', path: localId ? ['@local', +localId] : [] };
  location.hash = 'equipo-propios';
}
const VER_EQ = ' · <a data-eq style="cursor:pointer;text-decoration:underline">ver equipo ›</a>';
async function todo(q) { const out = []; for (let f = 0; ; f += 1000) { const { data, error } = await q().range(f, f + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) break; } return out; }

/* ---------- cálculo ---------- */
const CAMPOS = ['ventas', 'producto', 'visitas', 'fte', 'cogs', 'personal', 'personal_ic', 'alquiler', 'opex', 'ebitda', 'ebitda_contrib', 'comision'];
function suma(rows) {
  const o = { n: 0 }; CAMPOS.forEach((k) => { o[k] = 0; });
  for (const r of rows) { o.n++; CAMPOS.forEach((k) => { o[k] += +r[k] || 0; }); }
  o.masa = -o.personal + o.personal_ic;                  // como en el pack: masa salarial = personal − intercompañía
  o.margen = o.ventas ? o.ebitda / o.ventas : null;
  o.masa_pct = o.ventas ? o.masa / o.ventas : null;
  o.alq_pct = o.ventas ? -o.alquiler / o.ventas : null;   // tasa de esfuerzo
  o.cogs_pct = o.ventas ? -o.cogs / o.ventas : null;
  o.prod_pct = o.ventas ? o.producto / o.ventas : null;
  o.fact_fte = o.fte ? o.ventas / o.fte : null;           // por FTE y mes (fte = suma de FTE de cada mes)
  o.vis_fte = o.fte ? o.visitas / o.fte : null;
  o.ticket = o.visitas ? o.ventas / o.visitas : null;
  o.fte_medio = null;
  return o;
}
const rel = (a, b) => (b ? a / b - 1 : null);

/* Prepara los datos: rows (todas las filas visibles), meses del periodo y comparativa. */
function preparar(rows, F, red) {
  const reales = rows.filter((r) => r.escenario === 'real');
  const ult = reales.reduce((m, r) => (r.mes > m ? r.mes : m), '');
  if (!ult) return null;
  const Y = +ult.slice(0, 4); const Mmax = +ult.slice(5, 7);
  const M = F.hasta && F.hasta <= Mmax ? +F.hasta : Mmax;   // mes elegido (por defecto, el último cargado)
  const desde = F.periodo === 'mes' ? M : 1;
  const enP = (r, y) => +r.mes.slice(0, 4) === y && +r.mes.slice(5, 7) >= desde && +r.mes.slice(5, 7) <= M;
  const act = reales.filter((r) => enP(r, Y));
  const comp = F.comp === 'budget' ? rows.filter((r) => r.escenario === 'budget' && enP(r, Y)) : reales.filter((r) => enP(r, Y - 1));
  const redAct = (red || []).filter((r) => r.escenario === 'real' && enP(r, Y));
  const alt = (F.comp === 'budget' ? reales.filter((r) => enP(r, Y - 1)) : rows.filter((r) => r.escenario === 'budget' && enP(r, Y)));
  return { Y, M, Mmax, desde, act, comp, alt, altTxt: F.comp === 'budget' ? String(Y - 1) : 'budget', redAct, compTxt: F.comp === 'budget' ? 'budget' : String(Y - 1), periodoTxt: F.periodo === 'mes' ? `${MESES[M - 1].toLowerCase()} ${Y}` : `enero–${MESES[M - 1].toLowerCase()} ${Y}` };
}
function porLocal(P, locs) {
  const by = new Map();
  const get = (r) => { const k = r.local_id || 'cco-' + r.cco; if (!by.has(k)) by.set(k, { key: k, local_id: r.local_id, cco: r.cco, salon: r.salon, lfl: r.lfl, gerencia: r.gerencia, marca: r.marca, a: [], c: [] }); return by.get(k); };
  P.act.forEach((r) => { const x = get(r); x.a.push(r); x.lfl = r.lfl; x.salon = r.salon; });
  P.comp.forEach((r) => get(r).c.push(r));
  const out = [...by.values()].filter((x) => x.a.length).map((x) => {
    const l = locs.get(x.local_id) || {};
    const A = suma(x.a); const Cc = suma(x.c);
    A.fte_medio = x.a.length ? A.fte / new Set(x.a.map((r) => r.mes)).size : null;
    const ultimo = x.a.filter((r) => r.mes === x.a.reduce((m, r) => (r.mes > m ? r.mes : m), '')).reduce((s, r) => s + (-r.alquiler || 0), 0);
    return { ...x, nombre: l.nombre || x.salon, dni: l.dni, cerrado: l.estado === 'cerrado' || x.lfl === 'CL', am: l.am || '', am_email: l.am_email || '', A, Cc, renta: ultimo };
  });
  return out;
}

/* ---------- lectura del pack ---------- */
function extraeD(text) {
  const t = text.trim();
  if (t.startsWith('{')) return JSON.parse(t);
  const i = t.search(/const\s+D\s*=\s*\{/); if (i < 0) throw new Error('No encuentro los datos del pack (const D = …) en el archivo');
  const s = t.indexOf('{', i); let d = 0, q = null, esc2 = false;
  for (let k = s; k < t.length; k++) {
    const ch = t[k];
    if (q) { if (esc2) esc2 = false; else if (ch === '\\') esc2 = true; else if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") q = ch; else if (ch === '{') d++; else if (ch === '}') { d--; if (d === 0) return JSON.parse(t.slice(s, k + 1)); }
  }
  throw new Error('Los datos del pack están cortados');
}
export function filasDelPack(D) {
  const per = D.metadata?.period || '';
  const Y = +((per.match(/(20\d\d)/) || [])[1]); if (!Y) throw new Error('No sé de qué año es el pack («' + per + '»)');
  const n = D.metadata?.months?.length || 0; if (!n) throw new Error('El pack no trae meses');
  const K = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 1000 * 100) / 100);
  const filas = [];
  for (const r of D.records || []) {
    const base = { cco: String(r.cco), salon: r.salon, gerencia: r.gerencia, marca: r.brand, lfl: r.lfl };
    for (const [suf, y, esc_, solo] of [['A', Y, 'real', false], ['B', Y, 'budget', false], ['25', Y - 1, 'real', true]]) {
      for (let i = 0; i < n; i++) {
        const g = (k) => (r[k + '_' + suf] || [])[i];
        const f = { ...base, mes: ym(y, i + 1), escenario: esc_, solo_si_falta: solo,
          ventas: K(g('revenue')), producto: K(g('product')), visitas: (g('visits_w') ?? 0) + (g('visits_m') ?? 0), fte: g('fte') ?? null,
          cogs: K(g('cogs')), personal: K(g('personal')), personal_ic: K(g('personal_ic')), alquiler: K(g('leases')), opex: K(g('opex')),
          ebitda: K(g('ebitda')), ebitda_contrib: K(g('ebitda_contrib')), comision: K(g('commission_pnl')) };
        if (f.ventas == null && f.alquiler == null && f.ebitda == null) continue;
        filas.push(f);
      }
    }
  }
  const cp = D.metadata?.commission_period || '';
  const cm = MESES.findIndex((m) => cp.toLowerCase().startsWith(m.toLowerCase()));
  const cy = +((cp.match(/(20\d\d)/) || [])[1]) || Y;
  const comisiones = cm >= 0 ? (D.commission?.employees || []).map((e) => ({ tienda: e.store, zona: e.zone, empleado: e.employee, comision: e.commission, mes: ym(cy, cm + 1) })) : [];
  return { Y, hasta: ym(Y, n), periodo: per, comisiones_periodo: cp, filas, comisiones, tiendas: D.commission?.stores || [], salones: (D.records || []).length };
}

/* ---------- datos ---------- */
let CACHE = null;
async function cargarDatos(fresco) {
  if (!fresco && CACHE && Date.now() - CACHE.t < 120000 && CACHE.yo === C.S.me.email) return CACHE.d;
  const [rows, locs, cargas, red] = await Promise.all([
    todo(() => C.sb.from('local_pyg_mes').select('local_id,cco,salon,gerencia,marca,lfl,mes,escenario,' + CAMPOS.join(',')).eq('company_id', EMPRESA()).order('id')),
    C.sb.from('locales').select('id,dni,nombre,estado,responsable,responsable_email,propio,m2,datos').eq('company_id', EMPRESA()).eq('propio', true).limit(2000).then((r) => r.data || []),
    C.sb.from('pyg_cargas').select('*').eq('company_id', EMPRESA()).order('created_at', { ascending: false }).limit(12).then((r) => r.data || []),
    C.sb.rpc('pyg_red').then((r) => r.data || []),
  ]);
  const mx = await leerMaxneo();
  const ids = [...new Set(rows.map((r) => r.local_id).filter(Boolean))];
  const et = ids.length ? (await C.sb.from('local_etapas').select('local_id,responsable,responsable_email').eq('company_id', EMPRESA()).is('hasta', null).in('local_id', ids)).data || [] : [];
  const etm = new Map(et.map((e) => [e.local_id, e]));
  const m = new Map(locs.map((l) => { const e = etm.get(l.id); return [l.id, { ...l, am: e?.responsable || l.responsable || '', am_email: (e?.responsable_email || l.responsable_email || '').toLowerCase() }]; }));
  const d = { rows, locs: m, cargas, red, cuadre: cuadre(rows.filter((r) => r.escenario === 'real'), mx) };
  CACHE = { t: Date.now(), yo: C.S.me.email, d };
  return d;
}

/* ---------- pantallas ---------- */
const TABS = [['general', 'General'], ['fte', 'FTE y productividad'], ['producto', 'Producto'], ['visitas', 'Visitas'], ['alquiler', 'Alquiler'], ['comisiones', 'Comisiones']];

export async function renderDashboard(el, sid, ctx) {
  C = ctx || C; css();
  el.innerHTML = `<div class="page">${C.headHtml('Resultados de salones', 'Cargando…')}</div>`;
  let D;
  try { D = await cargarDatos(true); } catch (e) { el.innerHTML = `<div class="page">${C.headHtml('Resultados de salones', '')}<div class="card"><h3>No puedes ver el P&amp;L</h3><p class="sub">${esc(e.message || '')}</p></div></div>`; return; }
  const F = (C.S.pgF ||= { comp: 'budget', periodo: 'ytd', tab: 'general', am: '' });
  const me = C.S.me.email.toLowerCase();
  const draw = async () => {
    const P = preparar(D.rows, F, D.red);
    if (!P) {
      el.innerHTML = `<div class="page">${C.headHtml('Resultados de salones', '')}<div class="card"><h3>Aún no hay P&amp;L cargado</h3><p class="sub">${isAdmin() ? 'Súbelo en Red › Carga del P&amp;L.' : 'Jaime lo cargará cada mes y aquí verás tus salones.'}</p>${isAdmin() ? '<button class="btn primary" id="pg-gocarga">Ir a la carga</button>' : ''}</div></div>`;
      const g = el.querySelector('#pg-gocarga'); if (g) g.onclick = () => { location.hash = 'pygcarga-agenda'; };
      C.bindMenu?.(el); return;
    }
    let L = porLocal(P, D.locs);
    const ams = [...new Set(L.map((x) => x.am || 'Sin área manager'))].sort();
    if (isAdmin() && F.am) L = L.filter((x) => (x.am || 'Sin área manager') === F.am);
    const mios = !isAdmin() ? L.filter((x) => x.am_email === me) : L;
    if (!isAdmin()) L = mios.length ? mios : L;
    const A = suma(L.flatMap((x) => x.a)); const Cc = suma(L.flatMap((x) => x.c));
    // la otra comparación (si se compara con budget, también con el año anterior en LFL, y al revés)
    const keyOf = (r) => r.local_id || 'cco-' + r.cco;
    const idsL = new Set(L.map((x) => x.key)), idsLfl = new Set(L.filter((x) => x.lfl === 'LFL').map((x) => x.key));
    const Alt = suma(P.alt.filter((r) => (P.altTxt === 'budget' ? idsL : idsLfl).has(keyOf(r))));
    const AltA = P.altTxt === 'budget' ? A : suma(L.filter((x) => x.lfl === 'LFL').flatMap((x) => x.a));
    const altTxt = P.altTxt === 'budget' ? 'budget' : P.altTxt + ' LFL';
    const lfl = L.filter((x) => x.lfl === 'LFL'); const Al = suma(lfl.flatMap((x) => x.a)); const Cl = suma(lfl.flatMap((x) => x.c));
    const red = suma(P.redAct);
    const titulo = isAdmin() ? (F.am ? 'Resultados · ' + F.am : 'Resultados · toda la red') : 'Resultados · mis salones';
    const carga = D.cargas[0];
    const sub = `${L.length} salones · ${P.periodoTxt} · comparado con ${P.compTxt}${carga ? ` · cargado el ${C.fmtD(carga.created_at.slice(0, 10))}` : ''}`;
    const k = (t, v, s, c = '') => `<div><div class="t">${t}</div><div class="v">${v}</div><div class="s ${c}">${s}</div></div>`;
    const dv = rel(A.ventas, Cc.ventas);
    let kp = '';
    const tab = F.tab;
    if (tab === 'general' || tab === 'comisiones') {
      kp = k('Facturación', keur(A.ventas), `${var_(dv)} vs ${P.compTxt} · ${var_(rel(AltA.ventas, Alt.ventas))} vs ${altTxt}`, cl(dv))
        + k('Comparables', var_(rel(Al.ventas, Cl.ventas)), `${lfl.length} salones LFL vs ${P.compTxt}`, cl(rel(Al.ventas, Cl.ventas)))
        + k('EBITDA', keur(A.ebitda), `${pc(A.margen)} · ${P.compTxt} ${keur(Cc.ebitda)} · ${altTxt} ${keur(Alt.ebitda)}`, cl(A.ebitda - Cc.ebitda))
        + k('Masa salarial', pc(A.masa_pct), `red ${pc(red.masa_pct)}${VER_EQ}`, cl(A.masa_pct - red.masa_pct, true))
        + k('Alquiler / ventas', pc(A.alq_pct), `red ${pc(red.alq_pct)}`, A.alq_pct > red.alq_pct ? 'pg-warn' : '')
        + k('Fact. / FTE / mes', eur(A.fact_fte), `red ${eur(red.fact_fte)}`, cl(A.fact_fte - red.fact_fte));
    } else if (tab === 'fte') {
      kp = k('FTE medios', nf(A.fte / Math.max(1, P.M - P.desde + 1), 1), `${P.compTxt} ${nf(Cc.fte / Math.max(1, P.M - P.desde + 1), 1)}`)
        + k('Fact. / FTE / mes', eur(A.fact_fte), `${var_(rel(A.fact_fte, Cc.fact_fte))} vs ${P.compTxt}`, cl(rel(A.fact_fte, Cc.fact_fte)))
        + k('Visitas / FTE / mes', nf(A.vis_fte, 1), `${var_(rel(A.vis_fte, Cc.vis_fte))} vs ${P.compTxt}`, cl(rel(A.vis_fte, Cc.vis_fte)))
        + k('Masa salarial', keur(A.masa), pc(A.masa_pct) + ' de las ventas' + VER_EQ)
        + k('Masa vs ' + P.compTxt, pp(A.masa_pct - Cc.masa_pct), 'puntos sobre ventas', cl(A.masa_pct - Cc.masa_pct, true));
    } else if (tab === 'producto') {
      kp = k('Venta de producto', keur(A.producto), `${var_(rel(A.producto, Cc.producto))} vs ${P.compTxt}`, cl(rel(A.producto, Cc.producto)))
        + k('Peso del producto', pc(A.prod_pct), `${pp(A.prod_pct - Cc.prod_pct)} vs ${P.compTxt}`, cl(A.prod_pct - Cc.prod_pct))
        + k('Producto / FTE / mes', eur(A.fte ? A.producto / A.fte : null), '')
        + k('Producto / visita', eur(A.visitas ? A.producto / A.visitas : null), '')
        + k('COGS', pc(A.cogs_pct), `red ${pc(red.cogs_pct)}`, cl(A.cogs_pct - red.cogs_pct, true));
    } else if (tab === 'visitas') {
      kp = k('Visitas', nf(A.visitas), `${var_(rel(A.visitas, Cc.visitas))} vs ${P.compTxt}`, cl(rel(A.visitas, Cc.visitas)))
        + k('Ticket medio', eur(A.ticket), `${var_(rel(A.ticket, Cc.ticket))} vs ${P.compTxt}`, cl(rel(A.ticket, Cc.ticket)))
        + k('Visitas / FTE / mes', nf(A.vis_fte, 1), `red ${nf(red.vis_fte, 1)}`, cl(A.vis_fte - red.vis_fte));
    } else if (tab === 'alquiler') {
      const renta = L.reduce((s, x) => s + (x.renta || 0), 0);
      kp = k('Renta mensual hoy', eur(renta), `${L.filter((x) => x.renta > 0).length} salones con alquiler`)
        + k('Alquiler del periodo', keur(-A.alquiler), `${var_(rel(-A.alquiler, -Cc.alquiler))} vs ${P.compTxt}`, cl(rel(-A.alquiler, -Cc.alquiler), true))
        + k('Tasa de esfuerzo', pc(A.alq_pct), `red ${pc(red.alq_pct)} · ${P.compTxt} ${pc(Cc.alq_pct)}`, A.alq_pct > red.alq_pct ? 'pg-warn' : '')
        + k('Por encima del 20 %', String(L.filter((x) => x.A.alq_pct > 0.2).length), 'salones con tasa de esfuerzo alta', L.some((x) => x.A.alq_pct > 0.2) ? 'pg-warn' : '');
    }
    // necesitan atención
    const att = L.filter((x) => !x.cerrado).map((x) => {
      const r = [];
      if (x.A.ebitda < 0) r.push(`EBITDA ${keur(x.A.ebitda)}`);
      if (x.A.alq_pct > 0.25) r.push(`alquiler ${pc(x.A.alq_pct, 0)} de las ventas`);
      const d = rel(x.A.ventas, x.Cc.ventas); if (x.lfl === 'LFL' && d != null && d < -0.1) r.push(`${var_(d)} vs ${P.compTxt}`);
      return r.length ? { x, r } : null;
    }).filter(Boolean).sort((a, b) => a.x.A.ebitda - b.x.A.ebitda).slice(0, 8);
    // diferencias con Maxneo (manda Maxneo)
    const vis = new Set(L.map((x) => x.local_id).filter(Boolean));
    const difMx = [...D.cuadre.porLocal.entries()].filter(([id]) => vis.has(id)).map(([id, a]) => {
      const al = a.filter((o) => o.alarma); if (!al.length) return null;
      const x = L.find((y) => y.local_id === id);
      const pyg = a.reduce((s2, o) => s2 + (o.pyg || 0), 0), mx = a.reduce((s2, o) => s2 + (o.mx || 0), 0);
      return { x, al, pyg, mx, dif: pyg - mx };
    }).filter(Boolean).sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif));
    const difHtml = tab !== 'general' ? '' : D.cuadre.hay
      ? (difMx.length ? `<div class="pg-att" style="background:#fef2f2;border-color:#fecaca"><b>Ventas del P&amp;L que no cuadran con Maxneo (${difMx.length}) · manda Maxneo</b>${difMx.slice(0, 10).map(({ x, al, pyg, mx, dif }) => `<div><a data-gl="${x.local_id}">${esc(x.nombre)}</a>: P&amp;L ${keur(pyg)} · Maxneo ${keur(mx)} (${dif > 0 ? '+' : '−'}${keur(Math.abs(dif))}) · ${al.length === 1 ? 'en ' + MESES[+al[0].mes.slice(5, 7) - 1].toLowerCase() : al.length + ' meses'}</div>`).join('')}${difMx.length > 10 ? `<div class="sub">Y ${difMx.length - 10} más${isAdmin() ? ' en Red › Carga del P&amp;L' : ''}.</div>` : ''}</div>` : '<div class="sub" style="margin-bottom:10px">✓ Las ventas del P&amp;L cuadran con Maxneo en todos los salones que salen en Maxneo.</div>')
      : (isAdmin() ? '<div class="sub" style="margin-bottom:10px">Aún no hay datos de Maxneo para comprobar las ventas (Red › Carga de Maxneo).</div>' : '');
    // tabla
    // cada columna: [título, cómo se pinta, valor para ordenar]
    const cv = (x, v) => (F.comp !== 'budget' && x.lfl !== 'LFL' ? null : v);
    const cols = {
      general: [['Fact.', (x) => keur(x.A.ventas), (x) => x.A.ventas], ['vs ' + P.compTxt, (x) => cmp(x, rel(x.A.ventas, x.Cc.ventas)), (x) => cv(x, rel(x.A.ventas, x.Cc.ventas))], ['EBITDA', (x) => `<span class="${x.A.ebitda < 0 ? 'pg-bad' : ''}">${keur(x.A.ebitda)}</span>`, (x) => x.A.ebitda], ['Margen', (x) => `<span class="${x.A.margen < 0 ? 'pg-bad' : x.A.margen > 0.15 ? 'pg-ok' : ''}">${pc(x.A.margen)}</span>`, (x) => x.A.margen], ['Masa sal.', (x) => pc(x.A.masa_pct), (x) => x.A.masa_pct], ['Alq./ventas', (x) => `<span class="${x.A.alq_pct > 0.25 ? 'pg-bad' : x.A.alq_pct > 0.18 ? 'pg-warn' : ''}">${pc(x.A.alq_pct)}</span>`, (x) => x.A.alq_pct], ['Fact./FTE', (x) => eur(x.A.fact_fte), (x) => x.A.fact_fte], ['Producto', (x) => pc(x.A.prod_pct), (x) => x.A.prod_pct]],
      fte: [['FTE medios', (x) => nf(x.A.fte_medio, 1), (x) => x.A.fte_medio], ['Fact./FTE/mes', (x) => eur(x.A.fact_fte), (x) => x.A.fact_fte], ['vs ' + P.compTxt, (x) => cmp(x, rel(x.A.fact_fte, x.Cc.fact_fte)), (x) => cv(x, rel(x.A.fact_fte, x.Cc.fact_fte))], ['Visitas/FTE', (x) => nf(x.A.vis_fte, 1), (x) => x.A.vis_fte], ['Masa sal.', (x) => keur(x.A.masa), (x) => x.A.masa], ['Masa %', (x) => pc(x.A.masa_pct), (x) => x.A.masa_pct], ['vs ' + P.compTxt, (x) => (x.lfl === 'LFL' || F.comp === 'budget' ? `<span class="${cl(x.A.masa_pct - x.Cc.masa_pct, true)}">${pp(x.A.masa_pct - x.Cc.masa_pct)}</span>` : '—'), (x) => cv(x, x.A.masa_pct - x.Cc.masa_pct)]],
      producto: [['Producto', (x) => keur(x.A.producto), (x) => x.A.producto], ['% ventas', (x) => pc(x.A.prod_pct), (x) => x.A.prod_pct], ['vs ' + P.compTxt, (x) => cmp(x, rel(x.A.producto, x.Cc.producto)), (x) => cv(x, rel(x.A.producto, x.Cc.producto))], ['Prod./FTE', (x) => eur(x.A.fte ? x.A.producto / x.A.fte : null), (x) => (x.A.fte ? x.A.producto / x.A.fte : null)], ['Prod./visita', (x) => eur(x.A.visitas ? x.A.producto / x.A.visitas : null), (x) => (x.A.visitas ? x.A.producto / x.A.visitas : null)], ['COGS', (x) => pc(x.A.cogs_pct), (x) => x.A.cogs_pct]],
      visitas: [['Visitas', (x) => nf(x.A.visitas), (x) => x.A.visitas], ['vs ' + P.compTxt, (x) => cmp(x, rel(x.A.visitas, x.Cc.visitas)), (x) => cv(x, rel(x.A.visitas, x.Cc.visitas))], ['Visitas/FTE', (x) => nf(x.A.vis_fte, 1), (x) => x.A.vis_fte], ['Ticket', (x) => eur(x.A.ticket), (x) => x.A.ticket], ['Ticket vs ' + P.compTxt, (x) => cmp(x, rel(x.A.ticket, x.Cc.ticket)), (x) => cv(x, rel(x.A.ticket, x.Cc.ticket))]],
      alquiler: [['Renta mes', (x) => eur(x.renta), (x) => x.renta], ['Alquiler periodo', (x) => keur(-x.A.alquiler), (x) => -x.A.alquiler], ['vs ' + P.compTxt, (x) => cmp(x, rel(-x.A.alquiler, -x.Cc.alquiler), true), (x) => cv(x, rel(-x.A.alquiler, -x.Cc.alquiler))], ['Tasa esfuerzo', (x) => `<span class="${x.A.alq_pct > 0.25 ? 'pg-bad' : x.A.alq_pct > 0.18 ? 'pg-warn' : ''}">${pc(x.A.alq_pct)}</span>`, (x) => x.A.alq_pct], ['Fact.', (x) => keur(x.A.ventas), (x) => x.A.ventas], ['EBITDA', (x) => keur(x.A.ebitda), (x) => x.A.ebitda]],
    };
    function cmp(x, v, inv) { if (F.comp !== 'budget' && x.lfl !== 'LFL') return '—'; return `<span class="${cl(v, inv)}">${var_(v)}</span>`; }
    let body = '';
    if (tab === 'comisiones') body = '<div id="pg-com"><div class="card"><div class="empty">Cargando…</div></div></div>';
    else {
      const cs = cols[tab];
      const porDefecto = { general: (a, b) => b.A.margen - a.A.margen, fte: (a, b) => b.A.fact_fte - a.A.fact_fte, producto: (a, b) => b.A.prod_pct - a.A.prod_pct, visitas: (a, b) => b.A.vis_fte - a.A.vis_fte, alquiler: (a, b) => b.A.alq_pct - a.A.alq_pct }[tab];
      // ordenar pulsando la cabecera: primero de mayor a menor, otra vez de menor a mayor (dentro de cada grupo LFL/aperturas/cerrados)
      const so = F.sort && F.sort.tab === tab ? F.sort : null;
      const num = (v) => (v == null || !isFinite(v) ? null : +v);
      const orden = !so ? porDefecto : so.col === 'salon' || so.col === 'am'
        ? (a, b) => { const k = so.col === 'salon' ? 'nombre' : 'am'; return so.dir * String(a[k] || '').localeCompare(String(b[k] || ''), 'es'); }
        : (a, b) => { const f = cs[so.col][2]; const va = num(f(a)); const vb = num(f(b)); if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1; return so.dir * (vb - va); };
      const flecha = (c) => (so && so.col === c ? (so.dir === 1 ? ' ▼' : ' ▲') : '');
      const fila = (x) => `<tr ${x.local_id ? `data-l="${x.local_id}"` : ''}><td class="l"><b>${esc(x.nombre)}</b>${x.cerrado && x.lfl !== 'CL' ? ' <span class="sub" style="font-size:12px">· cerrado</span>' : ''}${x.local_id ? '' : ' <span class="pg-warn" style="font-size:12px">· sin local</span>'}</td>${isAdmin() && !F.am ? `<td class="l">${esc(x.am || '—')}</td>` : ''}${cs.map(([, f]) => `<td>${f(x)}</td>`).join('')}</tr>`;
      const grupos = ['LFL', 'OP', 'CL'].map((g) => [g, L.filter((x) => (x.lfl || 'OP') === g).sort(orden)]).filter(([, a]) => a.length);
      const totA = { A, Cc, lfl: 'LFL', renta: L.reduce((s, x) => s + (x.renta || 0), 0) }; totA.A.fte_medio = A.fte / Math.max(1, P.M - P.desde + 1);
      body = `<div class="pg-wrap"><table class="pg-t"><thead><tr><th class="l pg-so" data-so="salon">Salón${flecha('salon')}</th>${isAdmin() && !F.am ? `<th class="l pg-so" data-so="am">Área manager${flecha('am')}</th>` : ''}${cs.map(([t], i) => `<th class="pg-so" data-so="${i}" title="Ordenar">${esc(t)}${flecha(i)}</th>`).join('')}</tr></thead><tbody>
        ${grupos.map(([g, a]) => `<tr class="g"><td colspan="${cs.length + 1 + (isAdmin() && !F.am ? 1 : 0)}">${LFL_TXT[g] || g} (${a.length})</td></tr>${a.map(fila).join('')}`).join('')}
        <tr class="tot"><td class="l">Total</td>${isAdmin() && !F.am ? '<td></td>' : ''}${cs.map(([, f]) => `<td>${f(totA)}</td>`).join('')}</tr>
        </tbody></table></div>`;
    }
    el.innerHTML = `<div class="page">${C.headHtml(titulo, esc(sub), isAdmin() ? '<button class="btn" id="pg-gocarga">Carga del P&amp;L</button>' : '')}
      <div class="pg-bar">
        ${isAdmin() ? `<label>Área manager<select class="input" id="pg-am"><option value="">Toda la red</option>${ams.map((a) => `<option ${a === F.am ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>` : ''}
        <label>Comparar con<select class="input" id="pg-comp"><option value="budget" ${F.comp === 'budget' ? 'selected' : ''}>Budget ${P.Y}</option><option value="anterior" ${F.comp !== 'budget' ? 'selected' : ''}>${P.Y - 1}</option></select></label>
        <label>Periodo<select class="input" id="pg-per"><option value="ytd" ${F.periodo !== 'mes' ? 'selected' : ''}>Acumulado del año (YTD)</option><option value="mes" ${F.periodo === 'mes' ? 'selected' : ''}>Solo el mes (MTD)</option></select></label><label>${F.periodo === 'mes' ? 'Mes' : 'Hasta'}<select class="input" id="pg-hasta">${MESES.slice(0, P.Mmax).map((m, i) => `<option value="${i + 1}" ${i + 1 === P.M ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      </div>
      <div class="pg-tabs" role="tablist">${TABS.map(([kk, t]) => `<button data-pgt="${kk}" aria-selected="${kk === tab}">${t}</button>`).join('')}</div>
      ${kp ? `<div class="pg-k">${kp}</div>` : ''}
      ${difHtml}${att.length && tab === 'general' ? `<div class="pg-att"><b>Necesitan atención</b>${att.map(({ x, r }) => `<div><a data-gl="${x.local_id || ''}">${esc(x.nombre)}</a>: ${esc(r.join(' · '))}</div>`).join('')}</div>` : ''}
      ${body}
      <p class="sub" style="margin-top:10px">Las comparativas con ${P.Y - 1} solo se hacen en los salones comparables (LFL); aperturas y cerrados van aparte. ${isAdmin() ? 'Cada área manager ve solo los salones que lleva hoy en su ficha.' : 'Ves los salones que llevas hoy.'}</p></div>`;
    C.bindMenu?.(el);
    el.querySelectorAll('[data-pgt]').forEach((b) => b.onclick = () => { F.tab = b.dataset.pgt; draw(); });
    el.querySelectorAll('th[data-so]').forEach((th) => th.onclick = () => {
      const col = th.dataset.so === 'salon' || th.dataset.so === 'am' ? th.dataset.so : +th.dataset.so;
      const prev = F.sort && F.sort.tab === tab && F.sort.col === col ? F.sort.dir : 0;
      // primer clic: números de mayor a menor, texto de la A a la Z; segundo clic, al revés
      F.sort = { tab, col, dir: prev ? -prev : 1 }; draw();
    });
    const on = (id, k2) => { const s = el.querySelector(id); if (s) s.onchange = () => { F[k2] = s.value; draw(); }; };
    on('#pg-am', 'am'); on('#pg-comp', 'comp'); on('#pg-per', 'periodo'); on('#pg-hasta', 'hasta');
    const g = el.querySelector('#pg-gocarga'); if (g) g.onclick = () => { location.hash = 'pygcarga-agenda'; };
    el.querySelectorAll('a[data-eq]').forEach((a2) => a2.onclick = (e) => { e.stopPropagation(); irEquipo(null, ym(P.Y, P.M), isAdmin() ? F.am : ''); });
    el.querySelectorAll('tr[data-l], a[data-gl]').forEach((r) => { const id = r.dataset.l || r.dataset.gl; if (id) r.onclick = () => { C.S.lcTab = 'cuenta'; location.hash = 'local-' + id; }; });
    if (tab === 'comisiones') comisionesTab(el.querySelector('#pg-com'), L, P).catch((e) => C.err(e));
  };
  draw();
}

async function comisionesTab(box, L, P) {
  const ids = L.map((x) => x.local_id).filter(Boolean);
  const rows = ids.length ? await todo(() => C.sb.from('local_comisiones_mes').select('local_id,tienda,mes,empleado,comision').eq('company_id', EMPRESA()).in('local_id', ids).order('mes', { ascending: false })) : [];
  if (!rows.length) { box.innerHTML = '<div class="card"><div class="empty">No hay detalle de comisiones de tus salones en la última carga.</div></div>'; return; }
  const mes = rows[0].mes; const r = rows.filter((x) => x.mes === mes);
  const nom = new Map(L.map((x) => [x.local_id, x.nombre]));
  const by = new Map(); r.forEach((x) => { const o = by.get(x.local_id) || { n: 0, act: 0, tot: 0 }; o.n++; if (+x.comision > 0) o.act++; o.tot += +x.comision || 0; by.set(x.local_id, o); });
  const tot = r.reduce((s, x) => s + (+x.comision || 0), 0);
  const mm = MESES[+mes.slice(5, 7) - 1].toLowerCase() + ' ' + mes.slice(0, 4);
  box.innerHTML = `<div class="pg-k"><div><div class="t">Comisiones de ${esc(mm)}</div><div class="v">${eur(tot)}</div><div class="s">${r.filter((x) => +x.comision > 0).length} de ${r.length} personas con comisión</div></div></div>
    <div class="pg-ch"><div class="pg-wrap"><table class="pg-t"><thead><tr><th class="l">Salón</th><th>Personas</th><th>Con comisión</th><th>Total</th><th>Media</th></tr></thead><tbody>
    ${[...by.entries()].sort((a, b) => b[1].tot - a[1].tot).map(([id, o]) => `<tr data-l="${id}"><td class="l">${esc(nom.get(id) || '')}</td><td>${o.n}</td><td>${o.act}</td><td>${eur(o.tot)}</td><td>${eur(o.n ? o.tot / o.n : null)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="pg-wrap"><table class="pg-t"><thead><tr><th class="l">Persona</th><th class="l">Salón</th><th>Comisión</th></tr></thead><tbody>
    ${r.sort((a, b) => b.comision - a.comision).slice(0, 40).map((x) => `<tr><td class="l">${esc(x.empleado)}</td><td class="l">${esc(nom.get(x.local_id) || x.tienda)}</td><td>${eur(+x.comision)}</td></tr>`).join('')}
    </tbody></table></div></div>
    <p class="sub">El detalle por persona es del mes de comisiones del pack (${esc(mm)}); el P&amp;L llega hasta ${esc(P.periodoTxt)}.</p>`;
  box.querySelectorAll('tr[data-l]').forEach((t) => t.onclick = () => { C.S.lcTab = 'cuenta'; location.hash = 'local-' + t.dataset.l; });
}

/* ---------- gráfico de líneas (SVG) ---------- */
function lineas(series, etiquetas, { alto = 210, fmt = (v) => nf(v / 1000, 0) } = {}) {
  const W = 620, H = alto, pl = 44, pr = 10, pt = 10, pb = 24;
  const vals = series.flatMap((s) => s.v).filter((v) => v != null && isFinite(v));
  if (!vals.length) return '<div class="empty">Sin datos</div>';
  let mn = Math.min(0, ...vals), mx = Math.max(...vals); if (mx === mn) mx = mn + 1; mx += (mx - mn) * 0.08;
  const n = etiquetas.length; const x = (i) => pl + (n === 1 ? (W - pl - pr) / 2 : i * (W - pl - pr) / (n - 1)); const y = (v) => pt + (H - pt - pb) * (1 - (v - mn) / (mx - mn));
  let h = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="${esc(series.map((s) => s.t).join(', '))}">`;
  for (let j = 0; j <= 4; j++) { const v = mn + (mx - mn) * j / 4; h += `<line x1="${pl}" y1="${y(v).toFixed(0)}" x2="${W - pr}" y2="${y(v).toFixed(0)}" stroke="#eef1f5"/><text x="${pl - 6}" y="${(y(v) + 4).toFixed(0)}" font-size="10" text-anchor="end" fill="#5b6576">${fmt(v)}</text>`; }
  etiquetas.forEach((e, i) => { h += `<text x="${x(i).toFixed(0)}" y="${H - 7}" font-size="10" text-anchor="middle" fill="#5b6576">${e}</text>`; });
  series.forEach((s) => { const pts = s.v.map((v, i) => (v == null ? null : `${x(i).toFixed(0)},${y(v).toFixed(0)}`)).filter(Boolean).join(' '); h += `<polyline points="${pts}" fill="none" stroke="${s.c}" stroke-width="2.5" ${s.d ? 'stroke-dasharray="6 4"' : ''}/>`; });
  return h + '</svg>';
}

/* ---------- pestaña de la ficha ---------- */
export async function fichaCuenta(id, l, puedeDatos, ctx) {
  C = ctx || C; css();
  let rows;
  try { rows = await todo(() => C.sb.from('local_pyg_mes').select('mes,escenario,lfl,salon,' + CAMPOS.join(',')).eq('company_id', EMPRESA()).eq('local_id', id).order('mes')); } catch (e) { return `<div class="card"><h3>No puedes ver la cuenta de este salón</h3><p class="sub">${esc(e.message || '')}</p></div>`; }
  const datos = l.datos || {};
  const reales = rows.filter((r) => r.escenario === 'real');
  let mxl = []; try { mxl = await todo(() => C.sb.from('equipo_salon_mes').select('local_id,mes,facturacion_neta').eq('company_id', EMPRESA()).eq('local_id', id).order('mes')); } catch { mxl = []; }
  const cq = cuadre(reales.map((r) => ({ ...r, local_id: id })), mxl); const cqm = new Map(cq.filas.map((o) => [o.mes, o]));
  if (!reales.length) return `<div class="card"><h3>Sin P&amp;L todavía</h3><p class="sub">Cuando Jaime cargue el P&amp;L mensual de salones y este local esté casado, aquí verás ventas, alquiler, EBITDA y FTE mes a mes.</p></div>`;
  const ult = reales.at(-1).mes; const Y = +ult.slice(0, 4); const M = +ult.slice(5, 7);
  const de = (y, esc_ = 'real') => { const a = Array(M).fill(null); rows.filter((r) => r.escenario === esc_ && +r.mes.slice(0, 4) === y && +r.mes.slice(5, 7) <= M).forEach((r) => { a[+r.mes.slice(5, 7) - 1] = r; }); return a; };
  const a26 = de(Y), a25 = de(Y - 1), b26 = de(Y, 'budget');
  const A = suma(a26.filter(Boolean)); const P25 = suma(a25.filter(Boolean)); const B = suma(b26.filter(Boolean));
  const u12 = reales.slice(-12); const S12 = suma(u12);
  const ultimo = reales.at(-1);
  const renta = -ultimo.alquiler || 0;
  const rentaAnt = (() => { const r = reales.find((x) => x.mes === ym(Y - 1, M)); return r ? -r.alquiler : null; })();
  const fteMed = A.fte / Math.max(1, a26.filter(Boolean).length);
  const lfl = ultimo.lfl || reales.at(-1)?.lfl;
  const k = (t, v, s, c = '') => `<div><div class="t">${t}</div><div class="v">${v}</div><div class="s ${c}">${s}</div></div>`;
  const dv = rel(A.ventas, P25.ventas), db = rel(A.ventas, B.ventas);
  const m2 = +l.m2 || null;
  const campo = (k2, t, v) => `<label>${t}${puedeDatos ? `<input class="input" data-pgd="${k2}" value="${esc(v ?? '')}">` : `<span class="v">${esc(v ?? '—')}</span>`}</label>`;
  const basicos = `<div class="card"><h3>Datos básicos del salón</h3><div class="pg-basic">
      <label>Renta mensual (último mes)<span class="v">${eur(renta)}</span></label>
      <label>Alquiler últimos 12 meses<span class="v">${eur(-S12.alquiler)}</span></label>
      <label>Tasa de esfuerzo (12 meses)<span class="v ${S12.alq_pct > 0.25 ? 'pg-bad' : S12.alq_pct > 0.18 ? 'pg-warn' : ''}">${pc(S12.alq_pct)}</span></label>
      <label>Renta vs mismo mes ${Y - 1}<span class="v">${rentaAnt ? var_(rel(renta, rentaAnt)) : '—'}</span></label>
      <label>FTE medios ${Y}<span class="v">${nf(fteMed, 1)}</span></label>
      <label>FTE último mes<span class="v">${nf(+ultimo.fte, 1)}</span></label>
      <label>Fact. / FTE / mes<span class="v">${eur(A.fact_fte)}</span></label>
      <label>Ticket medio<span class="v">${eur(A.ticket)}</span></label>
      <label>m²<span class="v">${m2 ? nf(m2) : '—'}</span></label>
      <label>Renta por m²<span class="v">${m2 && renta ? nf(renta / m2, 1) + ' €' : '—'}</span></label>
      ${campo('contrato_vence', 'Vencimiento del contrato', datos.contrato_vence)}
      ${campo('fianza', 'Fianza / aval', datos.fianza)}
      ${campo('arrendador', 'Arrendador', datos.arrendador)}
    </div><p class="sub" style="margin-top:8px">Renta, alquiler, FTE y tasa de esfuerzo salen del P&amp;L y se actualizan solos con cada carga. Los m² se cambian en Resumen; vencimiento, fianza y arrendador, aquí.</p></div>`;
  const comp25 = lfl === 'LFL';
  const kp = `<div class="pg-k">
    ${k('Facturación ' + Y, keur(A.ventas), `${comp25 ? var_(dv) + ' vs ' + (Y - 1) + ' · ' : ''}${var_(db)} vs budget`, cl(comp25 ? dv : db))}
    ${k('EBITDA', keur(A.ebitda), `margen ${pc(A.margen)} · budget ${keur(B.ebitda)}`, cl(A.ebitda - B.ebitda))}
    ${k('Alquiler acumulado', keur(-A.alquiler), `${pc(A.alq_pct)} de las ventas`, A.alq_pct > 0.25 ? 'pg-bad' : A.alq_pct > 0.18 ? 'pg-warn' : '')}
    ${k('Masa salarial', pc(A.masa_pct), keur(A.masa) + VER_EQ.replace('data-eq', `data-eqm="${ym(Y, M)}"`))}
    ${k('Producto', pc(A.prod_pct), keur(A.producto) + ' vendidos')}
    ${k('Visitas', nf(A.visitas), `${nf(A.vis_fte, 1)} por FTE y mes`)}
  </div>`;
  const et = MC.slice(0, M);
  const v = (arr, f) => arr.map((r) => (r ? f(r) : null));
  const charts = `<div class="pg-ch">
    <div class="card"><h3>Ventas por mes (K€)</h3><div class="pg-lg"><b style="color:#2f5597">${Y}</b> · <b style="color:#d97706">${Y - 1}</b> · <b style="color:#94a3b8">budget</b> (discontinuo)</div>${lineas([{ t: 'budget', v: v(b26, (r) => +r.ventas), c: '#94a3b8', d: 1 }, { t: String(Y - 1), v: v(a25, (r) => +r.ventas), c: '#d97706' }, { t: String(Y), v: v(a26, (r) => +r.ventas), c: '#2f5597' }], et)}</div>
    <div class="card"><h3>Alquiler por mes (€)</h3><div class="pg-lg"><b style="color:#2f5597">${Y}</b> · <b style="color:#d97706">${Y - 1}</b> · cada carga alarga la historia</div>${lineas([{ t: String(Y - 1), v: v(a25, (r) => -r.alquiler), c: '#d97706' }, { t: String(Y), v: v(a26, (r) => -r.alquiler), c: '#2f5597' }], et, { fmt: (x) => nf(x, 0) })}</div>
  </div>`;
  const tabla = `<div class="card"><h3>Mes a mes</h3><div class="pg-wrap" style="border:0"><table class="pg-t"><thead><tr><th class="l">Mes</th><th>Ventas</th><th>Budget</th><th>${Y - 1}</th>${cq.hay ? '<th>Maxneo</th><th>Dif.</th>' : ''}<th>Alquiler</th><th>Alq./ventas</th><th>Masa sal.</th><th>FTE</th><th>EBITDA</th></tr></thead><tbody>
    ${a26.map((r, i) => (r ? `<tr><td class="l">${MESES[i]}</td><td>${eur(+r.ventas)}</td><td>${eur(b26[i] ? +b26[i].ventas : null)}</td><td>${eur(a25[i] ? +a25[i].ventas : null)}</td>${cq.hay ? (() => { const o = cqm.get(ym(Y, i + 1)); return o ? `<td>${eur(o.mx)}</td><td class="${o.alarma ? 'pg-bad' : ''}" title="${o.alarma ? 'No cuadra con Maxneo: manda Maxneo' : ''}">${o.dif > 0 ? '+' : ''}${eur(o.dif)}</td>` : '<td>—</td><td></td>'; })() : ''}<td>${eur(-r.alquiler)}</td><td>${pc(r.ventas ? -r.alquiler / r.ventas : null, 0)}</td><td><a data-eqm="${r.mes}" title="Ver el equipo de este mes" style="cursor:pointer;text-decoration:underline">${pc(r.ventas ? (-r.personal + +r.personal_ic) / r.ventas : null, 0)}</a></td><td>${nf(+r.fte, 1)}</td><td class="${r.ebitda < 0 ? 'pg-bad' : ''}">${eur(+r.ebitda)}</td></tr>` : '')).join('')}
    <tr class="tot"><td class="l">Total</td><td>${eur(A.ventas)}</td><td>${eur(B.ventas)}</td><td>${eur(P25.ventas)}</td>${cq.hay ? (() => { const f = cq.filas.filter((o) => o.mes.startsWith(String(Y))); const mx = f.reduce((s2, o) => s2 + (o.mx || 0), 0), d = f.reduce((s2, o) => s2 + o.dif, 0); return `<td>${eur(mx)}</td><td class="${f.some((o) => o.alarma) ? 'pg-bad' : ''}">${d > 0 ? '+' : ''}${eur(d)}</td>`; })() : ''}<td>${eur(-A.alquiler)}</td><td>${pc(A.alq_pct, 0)}</td><td>${pc(A.masa_pct, 0)}</td><td>${nf(fteMed, 1)}</td><td>${eur(A.ebitda)}</td></tr>
    </tbody></table></div><p class="sub">Fuente: P&amp;L de salones (${esc(reales.at(-1).salon || '')}, ${LFL_TXT[lfl] || lfl || ''}). Importes en euros.${cq.hay ? ' Maxneo = facturación sin IVA; si no cuadra, manda Maxneo.' : ''}</p></div>`;
  FICHA = { id, rows, Y, M, lfl };
  const sel = (C.S.pgFicha ||= { per: 'ytd', mes: 0 });
  return `<div style="display:grid;gap:10px">${basicos}<div id="pgf-cm">${cuadroMando(FICHA, sel)}</div>${charts}${tabla}${prevision(FICHA)}</div>`;
}
/* Guarda los datos a mano del bloque básico (locales.datos). */
export function bindFicha(el, id, l, ctx) {
  C = ctx || C;
  el.querySelectorAll('a[data-eqm]').forEach((a) => a.onclick = () => irEquipo(id, a.dataset.eqm));
  const cm = el.querySelector('#pgf-cm');
  const bindCm = () => {
    if (!cm) return;
    cm.querySelectorAll('#pgf-per, #pgf-mes').forEach((x) => x.onchange = () => {
      const sel = C.S.pgFicha; if (x.id === 'pgf-per') sel.per = x.value; else sel.mes = +x.value;
      if (FICHA && FICHA.id === id) { cm.innerHTML = cuadroMando(FICHA, sel); bindCm(); }
    });
    cm.querySelectorAll('a[data-eqm]').forEach((a) => a.onclick = () => irEquipo(id, a.dataset.eqm));
  };
  bindCm();
  el.querySelectorAll('[data-pgd]').forEach((x) => x.onchange = async () => {
    const datos = { ...(l.datos || {}), [x.dataset.pgd]: x.value.trim() || null };
    const { error } = await C.sb.from('locales').update({ datos, updated_by: C.S.me.email }).eq('company_id', EMPRESA()).eq('id', id);
    if (error) return C.err(error); l.datos = datos; C.toast('Guardado');
  });
}

/* ---------- bloque en el Resumen de Salones propios ---------- */
export async function bloqueResumen(el, sid, ctx) {
  C = ctx || C; css();
  let D; try { D = await cargarDatos(); } catch { return; }
  const page = el.querySelector('.page'); if (!page || page.querySelector('.pg-bloque')) return;
  const F = { comp: 'budget', periodo: 'mes' };
  const P = preparar(D.rows, F); if (!P) return;
  const me = C.S.me.email.toLowerCase();
  let L = porLocal(P, D.locs); if (!isAdmin()) L = L.filter((x) => x.am_email === me);
  if (!L.length) return;
  const Py = preparar(D.rows, { comp: 'budget', periodo: 'ytd' }); const Ly = porLocal(Py, D.locs).filter((x) => isAdmin() || x.am_email === me);
  const A = suma(L.flatMap((x) => x.a)); const Cc = suma(L.flatMap((x) => x.c)); const Ay = suma(Ly.flatMap((x) => x.a));
  const neg = Ly.filter((x) => x.A.ebitda < 0 && !x.cerrado);
  const mejor = [...Ly].filter((x) => !x.cerrado).sort((a, b) => b.A.margen - a.A.margen).slice(0, 2);
  const carga = D.cargas[0]; const visto = (() => { try { return localStorage.getItem('sq-pyg-visto:' + me); } catch { return null; } })();
  const nuevo = carga && visto !== String(carga.id);
  const mm = MESES[P.M - 1].toLowerCase();
  const k = (t, v, s, c = '') => `<div><div class="t">${t}</div><div class="v">${v}</div><div class="s ${c}">${s}</div></div>`;
  const d = rel(A.ventas, Cc.ventas);
  const box = document.createElement('div'); box.className = 'pg-bloque';
  box.innerHTML = `<div style="font-weight:800;font-size:15px;margin:0 0 8px">${isAdmin() ? 'Salones propios' : 'Mis salones'} · ${mm}${nuevo ? ' <span class="pg-ok" style="font-size:12px">· P&amp;L nuevo cargado</span>' : ''}</div>
    <div class="card" style="margin-bottom:10px"><div class="pg-k">
      ${k('Ventas de ' + mm, keur(A.ventas), `${var_(d)} vs budget`, cl(d))}
      ${k('EBITDA del año', keur(Ay.ebitda), `${pc(Ay.margen)} de margen`)}
      ${k('Alquiler / ventas', pc(Ay.alq_pct), 'acumulado del año', Ay.alq_pct > 0.18 ? 'pg-warn' : '')}
      ${k('En negativo', neg.length + (neg.length === 1 ? ' salón' : ' salones'), neg.slice(0, 2).map((x) => x.nombre).join(', ') || 'ninguno', neg.length ? 'pg-bad' : 'pg-ok')}
    </div>
    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:13px"><span><b class="pg-ok">Mejor margen:</b> ${esc(mejor.map((x) => `${x.nombre} (${pc(x.A.margen, 0)})`).join(' · '))}</span><button class="btn sm primary" id="pg-godash">Ver resultados</button></div></div>`;
  const ref = page.querySelector('.lc-bar') || page.querySelector('.band')?.nextSibling;
  if (ref) page.insertBefore(box, ref); else page.append(box);
  box.querySelector('#pg-godash').onclick = () => { try { localStorage.setItem('sq-pyg-visto:' + me, String(carga?.id || '')); } catch {} location.hash = 'pyg-' + sid; };
}

/* ---------- carga mensual (solo administrador) ---------- */
export async function renderCarga(el, sid, ctx) {
  C = ctx || C; css();
  if (!isAdmin()) { el.innerHTML = `<div class="page">${C.headHtml('Carga del P&L', '')}<div class="card"><div class="empty">Solo Jaime carga el P&amp;L.</div></div></div>`; return; }
  const st = (C.S.pgCarga ||= {});
  const [cg, sl] = await Promise.all([
    C.sb.from('pyg_cargas').select('*').eq('company_id', EMPRESA()).order('created_at', { ascending: false }).limit(12),
    C.sb.from('local_pyg_mes').select('cco,salon,gerencia,lfl').eq('company_id', EMPRESA()).is('local_id', null).eq('escenario', 'real').limit(2000),
  ]);
  const cargas = cg.data || [];
  const DD = cargas.length ? await cargarDatos(true) : null;
  const cqA = DD ? DD.cuadre.filas.filter((o) => o.alarma).sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif)) : [];
  const nomL = (id) => DD?.locs.get(id)?.nombre || ('local ' + id);
  const cuadreHtml = !DD ? '' : !DD.cuadre.hay ? `<div class="card" style="margin-top:10px"><h3>Cuadre con Maxneo</h3><p class="sub">Aún no hay datos de Maxneo cargados. Cuando los cargues (Red › Carga de Maxneo) aquí verás si las ventas del P&amp;L cuadran con Maxneo, salón a salón y mes a mes.</p></div>`
    : `<div class="card" style="margin-top:10px"><h3>Cuadre con Maxneo ${cqA.length ? `<span class="pg-bad">· ${cqA.length} meses no cuadran</span>` : '<span class="pg-ok">· todo cuadra</span>'}</h3><p class="sub">Ventas del P&amp;L (sin IVA) contra facturación sin IVA de Maxneo. Salta la alarma si la diferencia pasa de ${nf(CUADRE_EUR)} € y del ${nf(CUADRE_PCT * 100)} %. Manda Maxneo. Los salones que no están en Maxneo (Nuevo Look y OMC de Canarias) no se comprueban.</p>
      ${cqA.length ? `<div class="pg-wrap" style="border:0"><table class="pg-t"><thead><tr><th class="l">Salón</th><th class="l">Mes</th><th>P&amp;L</th><th>Maxneo</th><th>Diferencia</th><th>%</th></tr></thead><tbody>${cqA.map((o) => `<tr data-l="${o.local_id}"><td class="l">${esc(nomL(o.local_id))}</td><td class="l">${MESES[+o.mes.slice(5, 7) - 1]} ${o.mes.slice(0, 4)}</td><td>${o.pyg == null ? 'no está' : eur(o.pyg)}</td><td>${o.mx == null ? 'no está' : eur(o.mx)}</td><td class="pg-bad">${o.dif > 0 ? '+' : ''}${eur(o.dif)}</td><td>${o.pct == null ? '—' : var_(o.pct)}</td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
  const sin = [...new Map((sl.data || []).map((r) => [r.cco, r])).values()];
  const ult = cargas[0];
  el.innerHTML = `<div class="page">${C.headHtml('Carga mensual del P&L de salones', 'Sube cada mes el pack de dashboards (HTML) o su JSON: se guardan real, budget y año anterior de cada salón.', '<button class="btn" id="pg-godash">Ver resultados</button>')}
    <label class="pg-drop" style="display:block"><input type="file" id="pg-file" accept=".html,.htm,.json" hidden><b>Elegir el archivo del pack</b><br><span class="sub">Por ejemplo Provalliance_Dashboard_General_Noviembre_2026.html (todos los HTML del pack llevan los mismos datos)</span></label>
    <div id="pg-prev" style="margin-top:10px">${st.msg || ''}</div>
    ${cuadreHtml}
    ${sin.length ? `<div class="card" style="margin-top:10px"><h3>Salones del P&amp;L sin local (${sin.length})</h3><p class="sub">Elige su local una vez y se recordará en las próximas cargas (código «CCO P&amp;L» en la ficha).</p><div class="pg-wrap" style="border:0"><table class="pg-t"><thead><tr><th class="l">Salón en el P&amp;L</th><th class="l">CCO</th><th class="l">Gerencia</th><th class="l">Local</th></tr></thead><tbody>
      ${sin.map((r) => `<tr><td class="l">${esc(r.salon || '')}</td><td class="l">${esc(r.cco)}</td><td class="l">${esc(r.gerencia || '')} · ${esc(r.lfl || '')}</td><td class="l"><input class="input" list="pg-ll" data-cco="${esc(r.cco)}" placeholder="Buscar local…" style="min-width:240px"></td></tr>`).join('')}
      </tbody></table></div><datalist id="pg-ll"></datalist></div>` : ''}
    ${ult ? `<div class="card" style="margin-top:10px"><h3>Última carga</h3><p>${esc(ult.archivo || '')} · ${esc(ult.periodo || '')} · ${ult.n_salones || 0} salones · ${ult.sin_local || 0} sin local · ${C.fmtD(ult.created_at.slice(0, 10))}${ult.publicado_at ? ' · avisado a las área managers' : ''}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">${ult.publicado_at ? '' : '<button class="btn primary" id="pg-pub">Publicar y avisar a las área managers</button>'}<button class="btn" id="pg-renta">Actualizar la renta de las etapas</button></div></div>` : ''}
    ${cargas.length > 1 ? `<div class="card" style="margin-top:10px"><h3>Cargas anteriores</h3>${cargas.slice(1).map((c) => `<div class="sub">${C.fmtD(c.created_at.slice(0, 10))} · ${esc(c.archivo || '')} · ${esc(c.periodo || '')}</div>`).join('')}</div>` : ''}
  </div>`;
  C.bindMenu?.(el);
  el.querySelectorAll('tr[data-l]').forEach((t) => t.onclick = () => { C.S.lcTab = 'cuenta'; location.hash = 'local-' + t.dataset.l; });
  const again = () => renderCarga(el, sid, C);
  el.querySelector('#pg-godash').onclick = () => { location.hash = 'pyg-propios'; };
  el.querySelector('#pg-file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const prev = el.querySelector('#pg-prev');
    try {
      prev.innerHTML = '<div class="card"><div class="empty">Leyendo…</div></div>';
      const D = extraeD(await f.text()); const X = filasDelPack(D);
      prev.innerHTML = `<div class="card"><h3>${esc(f.name)}</h3><p>${X.salones} salones · ${esc(X.periodo)} · ${X.filas.length} filas (real ${X.Y}, budget ${X.Y} y real ${X.Y - 1}) · ${X.comisiones.length} comisiones de ${esc(X.comisiones_periodo || '—')}</p><p class="sub">Si ya había meses cargados, se sustituyen por los de este archivo. El año anterior solo rellena los meses que falten.</p><button class="btn primary" id="pg-go">Cargar</button></div>`;
      prev.querySelector('#pg-go').onclick = async () => {
        prev.querySelector('#pg-go').disabled = true; prev.querySelector('#pg-go').textContent = 'Cargando…';
        const { data, error } = await C.sb.rpc('pyg_cargar', { p: { archivo: f.name, fuente: 'pack_html', periodo: X.periodo, hasta: X.hasta, comisiones_periodo: X.comisiones_periodo, filas: X.filas, comisiones: X.comisiones } });
        if (error) { C.err(error); prev.querySelector('#pg-go').disabled = false; prev.querySelector('#pg-go').textContent = 'Cargar'; return; }
        await casarTiendas(X.tiendas);
        st.msg = `<div class="card"><h3>Cargado</h3><p>${data.filas} filas guardadas · ${data.comisiones} comisiones · ${data.sin_local} salones sin local.</p><p class="sub">Revisa los salones sin local y pulsa «Publicar y avisar» cuando esté bien.</p></div>`;
        again();
      };
    } catch (err) { prev.innerHTML = `<div class="card"><h3>No he podido leer el archivo</h3><p class="sub">${esc(err.message || String(err))}</p></div>`; }
  };
  // asignar local a un CCO suelto
  const dl = el.querySelector('#pg-ll');
  if (dl) {
    const { data } = await C.sb.from('locales').select('id,dni,nombre').eq('company_id', EMPRESA()).eq('propio', true).order('nombre').limit(2000);
    dl.innerHTML = (data || []).map((l) => `<option value="${esc(l.dni + ' · ' + l.nombre)}"></option>`).join('');
    const byTxt = new Map((data || []).map((l) => [l.dni + ' · ' + l.nombre, l]));
    el.querySelectorAll('[data-cco]').forEach((x) => x.onchange = async () => {
      const l = byTxt.get(x.value); if (!l) return;
      const { error } = await C.sb.from('local_codigos').insert({ company_id: EMPRESA(), local_id: l.id, sistema: 'cco_pyg', codigo: x.dataset.cco, nombre: x.closest('tr').cells[0].textContent, verificado: true, updated_by: C.S.me.email });
      if (error) return C.err(error);
      const r = await C.sb.rpc('pyg_casar'); if (r.error) return C.err(r.error);
      C.toast('Casado con ' + l.nombre); again();
    });
  }
  const pub = el.querySelector('#pg-pub');
  if (pub) pub.onclick = async () => {
    if (!(await C.confirmBox('Publicar y avisar', 'Se manda un comunicado en Salones propios a las área managers diciendo que ya tienen el P&L de sus salones.'))) return;
    const mes = ult.hasta ? MESES[+ult.hasta.slice(5, 7) - 1].toLowerCase() + ' ' + ult.hasta.slice(0, 4) : (ult.periodo || '');
    const { error } = await C.sb.rpc('com_publicar', { p: { space_id: 'propios', tipo: 'comunicado', titulo: `P&L de salones cargado (${mes})`, cuerpo: `Ya tienes en Synqalia el P&L de tus salones hasta ${mes}: en Salones propios › Dashboard y en la pestaña «Dashboard» de cada ficha (ventas, alquiler, tasa de esfuerzo, FTE, producto, visitas y comisiones). Solo ves tus salones.` } });
    if (error) return C.err(error);
    await C.sb.from('pyg_cargas').update({ publicado_at: new Date().toISOString() }).eq('id', ult.id);
    await C.sb.rpc('pyg_renta_etapas');
    C.toast('Avisado'); again();
  };
  const rb = el.querySelector('#pg-renta');
  if (rb) rb.onclick = async () => { const { data, error } = await C.sb.rpc('pyg_renta_etapas'); if (error) return C.err(error); C.toast(`Renta actualizada en ${data} etapas`); };
}

/* Las tiendas del informe de comisiones traen el nombre del salón («canonical»): se casan por el CCO de ese salón. */
async function casarTiendas(tiendas) {
  if (!tiendas?.length) return;
  const { data: cods } = await C.sb.from('local_codigos').select('local_id,sistema,codigo').eq('company_id', EMPRESA()).in('sistema', ['cco_pyg', 'comisiones']);
  const ya = new Set((cods || []).filter((c) => c.sistema === 'comisiones').map((c) => c.codigo));
  const { data: sal } = await C.sb.from('local_pyg_mes').select('salon,local_id').eq('company_id', EMPRESA()).not('local_id', 'is', null).eq('escenario', 'real').limit(5000);
  const porNombre = new Map((sal || []).map((r) => [r.salon, r.local_id]));
  const nuevos = tiendas.filter((t) => t.canonical && !ya.has(t.store) && porNombre.get(t.canonical)).map((t) => ({ company_id: EMPRESA(), local_id: porNombre.get(t.canonical), sistema: 'comisiones', codigo: t.store, nombre: t.store, verificado: true, updated_by: C.S.me.email }));
  if (nuevos.length) { const { error } = await C.sb.from('local_codigos').insert(nuevos); if (error) return C.err(error); }
  await C.sb.rpc('pyg_casar');
}
