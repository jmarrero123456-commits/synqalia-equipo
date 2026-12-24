/* Synqalia · Dashboard de salones › pestaña «Resumen» (21/12/2026, maqueta aprobada por Jaime).
   El resumen semanal de salones propios, con los mismos bloques que el Weekly que va al controller y al fondo cada lunes,
   en dos hojas A4 que se imprimen tal cual:
   - Hoja 1: «By type» (Península y Canarias: LFL con servicios/productos/estética, OP, CL, OMC, Mondame) y «By revenue» (LFL).
   - Hoja 2: «By area manager» (LFL), salones LFL que suben y bajan, y total de salones.
   Datos: equipo_venta_dia (total del salón por día, con IVA; Maxneo, Dunasoft y Square) pasado a sin IVA con la relación
   facturación / facturación neta de cada salón; estética = peso del eje Estética en las familias de servicio del mes;
   budget = P&L del mes prorrateado por días; tipo LFL/OP/CL = P&L. Salones sin conexión (Open Mall): equipo_venta_manual,
   tecleados por el administrador. RLS: admin todo; cada área manager solo sus locales. Importes SIN IVA, como el Weekly. */

const iso = (d) => d.toLocaleDateString('sv-SE');
const addD = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const MESL = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fd = (s) => { const d = new Date(s + 'T12:00:00'); return `${d.getDate()} ${MESL[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`; };
const diasMes = (mk) => new Date(+mk.slice(0, 4), +mk.slice(5, 7), 0).getDate();
// Festivos nacionales (fijos + Viernes Santo). Los usan Resumen y Comparativo día a día.
export const pascua = (y) => { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k2 = c % 4, l = (32 + 2 * e + 2 * i - h - k2) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1; return `${y}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`; };
export const FIJOS = { '01-01': 'Año Nuevo', '01-06': 'Reyes', '05-01': 'Día del Trabajo', '08-15': 'Asunción', '10-12': 'Fiesta Nacional', '11-01': 'Todos los Santos', '12-06': 'Constitución', '12-08': 'Inmaculada', '12-25': 'Navidad' };
export const festivo = (d) => FIJOS[d.slice(5)] || (addD(pascua(+d.slice(0, 4)), -2) === d ? 'Viernes Santo' : '');

async function todo(q) { const out = []; for (let f = 0; ; f += 1000) { const { data, error } = await q().range(f, f + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) break; } return out; }

function css() {
  if (document.getElementById('rs-css')) return;
  const s = document.createElement('style'); s.id = 'rs-css';
  s.textContent = `
  .rs-tools { display:flex; flex-wrap:wrap; gap:8px; align-items:flex-end; margin:4px 0 10px; }
  .rs-tools label { display:grid; gap:3px; font-size:11px; color:var(--muted); font-weight:700; text-transform:uppercase; }
  .rs-aviso { background:#fff7ed; border:1px solid #fed7aa; color:#7c2d12; border-radius:8px; padding:6px 10px; font-size:12.5px; margin-bottom:8px; }
  .rs-hojas { background:#e5e7eb; border-radius:10px; padding:10px 0; overflow-x:auto; }
  .rs-page { width:210mm; min-height:297mm; margin:0 auto 10px; background:#fff; color:#000; padding:14mm 14mm 16mm; box-shadow:0 1px 4px rgba(0,0,0,.15); position:relative;
    font:11px/1.3 Calibri,Carlito,"Segoe UI",Arial,sans-serif; box-sizing:border-box; }
  .rs-page *, .rs-page *::before { box-sizing:border-box; }
  .rs-top { display:flex; justify-content:space-between; align-items:flex-end; margin-bottom:5mm; }
  .rs-top h1 { font-size:15px; margin:0; } .rs-top .sub { font-size:10px; color:#4b5563; }
  .rs-big { font-size:13px; font-weight:700; text-align:right; } .rs-big span { font-weight:400; font-size:10px; color:#4b5563; display:block; }
  .rs-blk { border:1px solid #000; padding:2mm 3mm 3mm; margin-bottom:4mm; }
  .rs-mes { color:#c00000; font-weight:700; font-size:10px; padding-left:44mm; } .rs-mes b { margin-left:8mm; }
  .rs-hd { background:#000; color:#fff; font-weight:700; font-size:11.5px; padding:1mm 2mm; margin:1mm 0 2mm; }
  .rs-page table { width:100%; border-collapse:separate; border-spacing:0 1px; }
  .rs-page th { font-size:10px; font-weight:700; padding:1mm 1.5mm; text-align:center; color:#000; text-transform:none; letter-spacing:0; }
  .rs-page th.ytd { color:#0ea5e9; font-style:italic; font-weight:400; text-align:right; }
  .rs-page th.a26 { background:#ffff00; } .rs-page th.g { background:#f2f2f2; }
  .rs-page td { padding:.6mm 1.5mm; text-align:right; white-space:nowrap; border:0; }
  .rs-page td.l { text-align:left; font-weight:700; width:38%; }
  .rs-page td.n { background:#f2f2f2; font-weight:700; } .rs-page td.p { width:13mm; font-size:9.5px; background:#f2f2f2; }
  .rs-page tr.sp td { height:2.2mm; padding:0; background:none; }
  .rs-page tr.tot td.l, .rs-page tr.tot td.n, .rs-page tr.tot td.p { background:#dbe5f1; }
  .rs-page tr.ye td.l { background:#ffff00; }
  .rs-page tr.gt td { border-top:1px solid #000; border-bottom:1px solid #000; } .rs-page tr.gt td.l { border-left:1px solid #000; }
  .rs-page tr.it td.l { font-style:italic; text-align:right; padding-right:6mm; } .rs-page tr.it td.n, .rs-page tr.it td.p { font-weight:400; background:none; }
  .rs-page tr[data-am] { cursor:pointer; }
  .rs-page .up { color:#00b050; } .rs-page .dn { color:#c00000; }
  .rs-pie { position:absolute; left:14mm; right:14mm; bottom:8mm; font-size:9px; color:#4b5563; display:flex; justify-content:space-between; border-top:1px solid #d1d5db; padding-top:1.5mm; }
  .rs-notas { font-size:9.5px; color:#374151; margin:2mm 0 0; padding-left:4mm; } .rs-notas li { margin:.8mm 0; }
  .rs-man { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:8px 10px; margin-top:10px; font-size:13px; }
  .rs-man table { border-collapse:collapse; } .rs-man td, .rs-man th { padding:3px 6px; text-align:left; font-size:12.5px; } .rs-man input.input { width:110px; }
  @media print {
    @page { size:A4 portrait; margin:0; }
    body * { visibility:hidden !important; }
    #rs-print, #rs-print * { visibility:visible !important; }
    #rs-print { position:absolute; left:0; top:0; width:210mm; background:#fff; padding:0; }
    .rs-page { margin:0; box-shadow:none; height:297mm; min-height:0; overflow:hidden; page-break-after:always; break-after:page; }
  }`;
  document.head.appendChild(s);
}

// Rango por defecto: del día 1 del mes a ayer; se compara con los mismos días de la semana del año anterior (−364 días).
function rango(R) {
  const ayer = addD(iso(new Date()), -1);
  let a = R.d0 || ayer.slice(0, 8) + '01', b = R.d1 || ayer; if (a > b) [a, b] = [b, a];
  return [a, b, addD(a, -364), addD(b, -364)];
}

export async function render(box, x) {
  const { C, D, F, S, esc, isAdmin, famEje, setAm } = x; css();
  const R = (F.rs ||= { d0: '', d1: '' });
  const [d0, d1, c0, c1] = rango(R);
  box.innerHTML = '<p class="sub" style="padding:14px 4px">Cargando…</p>';
  const co = C.S.me?.company_id || 'provalliance';
  let A = [], B = [], MAN = [], LOC = [], OBJ = [];
  try {
    const q = (a, b) => todo(() => C.sb.from('equipo_venta_dia').select('fecha,mx_shop,local_id,servicios,productos,otros').eq('company_id', co).eq('prof_id', '').gte('fecha', a).lte('fecha', b).order('fecha').order('mx_shop'));
    [A, B, MAN, LOC, OBJ] = await Promise.all([
      q(d0, d1), q(c0, c1),
      todo(() => C.sb.from('equipo_venta_manual').select('id,local_id,desde,hasta,tipo,total,total_py,nota').eq('company_id', co).order('id')).catch(() => null),
      todo(() => C.sb.from('locales').select('id,nombre,marca,responsable,responsable_email,estado,propio').eq('company_id', co).order('id')),
      isAdmin() ? todo(() => C.sb.from('resumen_objetivo').select('escenario,desde,hasta,linea,importe,fuente').eq('company_id', co).eq('escenario', 'fq4').order('id')).catch(() => []) : [],
    ]);
  } catch (e) { box.innerHTML = `<div class="card"><h3>No se pudo leer la venta diaria</h3><p class="sub">${esc(e.message || '')}</p></div>`; return; }
  const L = new Map(LOC.map((l) => [l.id, l]));
  const me = (C.S.me?.email || '').toLowerCase();
  const visible = new Set(S.map((s) => s.id));
  const byId = new Map(D.shops.map((s) => [s.id, s]));

  // Salones del resumen: los del Dashboard (ya filtrados por área manager) y los que solo vendieron el año pasado (cierres).
  const sh = new Map();
  const ponShop = (id, local_id) => {
    if (sh.has(id)) return sh.get(id);
    let s = byId.get(id);
    if (s && !visible.has(id)) return null;
    if (!s) {
      const l = L.get(local_id); if (!l || l.propio === false) return null;
      const am = l.responsable || 'Sin área manager';
      if (isAdmin() ? (F.am && am !== F.am) : (l.responsable_email || '').toLowerCase() !== me) return null;
      s = { id, local_id, n: l.nombre, marca: l.marca || '', am, m: {}, lfl: l.estado === 'cerrado' ? 'CL' : '', lflPl: '' };
    }
    const o = { s, a: { t: 0, s: 0, p: 0 }, b: { t: 0, s: 0, p: 0 }, man: false }; sh.set(id, o); return o;
  };
  // Tienda dentro de otra (TBC Los Alisios, Fresha, dentro de Nuevo Look Alisios): su venta se suma al salón del mismo
  // local (Jaime, 21/12). Solo las de Fresha; el resto de fuentes tienen un salón por local.
  const anfitrion = new Map(); for (const s2 of D.shops) if (s2.local_id && !/^fr-/.test(s2.id) && !anfitrion.has(s2.local_id)) anfitrion.set(s2.local_id, s2.id);
  const idDe = (r) => (/^fr-/.test(r.mx_shop) && anfitrion.has(r.local_id) ? anfitrion.get(r.local_id) : r.mx_shop);
  for (const [rows, k] of [[A, 'a'], [B, 'b']]) for (const r of rows) { const o = ponShop(idDe(r), r.local_id); if (!o) continue; const v = o[k]; v.t += (+r.servicios || 0) + (+r.productos || 0) + (+r.otros || 0); v.s += +r.servicios || 0; v.p += +r.productos || 0; }

  // Con IVA → sin IVA: relación facturación / facturación neta del salón (mes del periodo o el último que la tenga).
  const mkA = d1.slice(0, 7);
  const kDe = (s) => {
    const ms = Object.keys(s.m || {}).sort().reverse(); const m0 = s.m?.[mkA]?.tn > 0 ? s.m[mkA] : ms.map((k) => s.m[k]).find((m) => m.tn > 0 && m.t > 0);
    if (m0) return m0.t / m0.tn;
    return /davinia/i.test(s.am) || /^(dn|sq)-/.test(s.id) ? 1.07 : 1.21;
  };
  // Peso de la estética en los servicios (familias con eje «Estética») en los meses del periodo; el año anterior con su importe_py.
  const meses = []; for (let m = d0.slice(0, 7); m <= mkA; ) { meses.push(m); const [y, mm] = m.split('-').map(Number); m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`; }
  // Sin familias del año anterior (Dunasoft solo las tiene de 2026), se usa el peso de este año.
  const estDe = (s, py) => { let e = 0, t = 0; for (const mk of meses) for (const f of s.m?.[mk]?.fam || []) { const v = py ? f[2] : f[1]; t += v; if ((f[5] || famEje.get(f[0])) === 'Estética') e += v; } return t > 0 ? e / t : py ? estDe(s, false) : 0; };
  // Budget del P&L (sin IVA) prorrateado por días del periodo.
  const bgEsc = (D.escenarios || []).find((e) => /budget/i.test(e)) || (D.escenarios || [])[0];
  // Como el Weekly del controller: de cada mes se toma un % entero del budget (días del periodo / días del mes, redondeado:
  // del 1 al 20 de diciembre = 65 %). Pedido por Jaime el 21/12.
  const nMes = {}; for (let d = d0; d <= d1; d = addD(d, 1)) nMes[d.slice(0, 7)] = (nMes[d.slice(0, 7)] || 0) + 1;
  const pctMes = Object.fromEntries(Object.entries(nMes).map(([mk, n]) => [mk, Math.round((n / diasMes(mk)) * 100) / 100]));
  // Budget por líneas (hojas de servicios y estética de Actuals); producto = total − servicios − estética, como el Weekly.
  const bgDe = (s) => { if (!bgEsc || !s.pl?.[bgEsc]) return null; let v = 0, sv = 0, ev = 0, ok = false, lin = false; for (const [mk, p] of Object.entries(pctMes)) { const b = s.pl[bgEsc][mk]; if (b) { ok = true; v += b.v * p; if (b.ser != null) { lin = true; sv += b.ser * p; ev += (b.est || 0) * p; } } } return ok ? { t: v, s: lin ? sv : null, e: lin ? ev : null, p: lin ? v - sv - ev : null } : null; };

  const filas = [];
  for (const o of sh.values()) {
    const s = o.s, k = kDe(s);
    const ea = estDe(s, false), eb = estDe(s, true);
    const a = { t: o.a.t / k, p: o.a.p / k }; a.e = (o.a.s / k) * ea; a.s = a.t - a.p - a.e;
    const b = { t: o.b.t / k, p: o.b.p / k }; b.e = (o.b.s / k) * eb; b.s = b.t - b.p - b.e;
    const can = /davinia/i.test(s.am);
    const omc = /oh my cut|^omc/i.test(s.marca || '') || /^omc/i.test(s.n || '');
    // Tipo del P&L (LFL/OP/CL). Un salón que vende en el periodo no es un cierre aunque su ficha diga «cerrado»
    // (lo trata como apertura, igual que el Weekly); uno sin venta y con venta el año pasado, sí.
    let tipo = s.lflPl || (s.lfl !== 'CL' ? s.lfl : '') || (a.t > 0 ? (b.t > 0 ? 'LFL' : 'OP') : 'CL');
    // Reabiertos (Xanadú, Reina Victoria…): criterio del controller, aperturas sin año anterior (Jaime, 21/12).
    if (tipo === 'CL' && a.t > 0) { tipo = 'OP'; b.t = b.s = b.p = b.e = 0; }
    if (a.t <= 0 && b.t > 0) tipo = 'CL';
    filas.push({ id: s.id, local_id: s.local_id, n: s.n, am: s.am, can, omc, mond: /^sq-/.test(s.id), tipo, a, b, ...(() => { const q = bgDe(s); return { bg: q ? q.t : null, bgl: q }; })() });
  }
  // Venta tecleada del mismo periodo: salones sin conexión (Open Mall) o con otro programa (Isabel Bedia, Icosoft).
  // Si el salón ya está en el resumen, la cifra tecleada sustituye a la de 2026 (y a la de 2025 si se teclea).
  const manPer = (MAN || []).filter((m) => m.desde === d0 && m.hasta === d1);
  for (const m of manPer) {
    const f0 = filas.find((f) => f.local_id === m.local_id);
    if (f0) { const t = +m.total || 0; f0.a = { t, s: t, p: 0, e: 0 }; if (m.total_py != null) { const tp = +m.total_py; f0.b = { t: tp, s: tp, p: 0, e: 0 }; } f0.tipo = m.tipo; f0.man = true; continue; }
    const l = L.get(m.local_id); if (!l) continue; const am = l.responsable || 'Sin área manager';
    if (isAdmin() ? (F.am && am !== F.am) : (l.responsable_email || '').toLowerCase() !== me) continue;
    const t = +m.total || 0, tp = m.total_py == null ? 0 : +m.total_py;
    filas.push({ id: 'man-' + m.local_id, n: l.nombre, am, can: /davinia/i.test(am), omc: false, mond: false, tipo: m.tipo, a: { t, s: t, p: 0, e: 0 }, b: { t: tp, s: tp, p: 0, e: 0 }, bg: null, man: true });
  }

  const sum = (L2, k2 = 'a') => L2.reduce((z, f) => ({ t: z.t + f[k2].t, s: z.s + f[k2].s, p: z.p + f[k2].p, e: z.e + f[k2].e }), { t: 0, s: 0, p: 0, e: 0 });
  const sbg = (L2) => { const v = L2.map((f) => f.bg); return v.some((x2) => x2 != null) ? v.reduce((z, x2) => z + (x2 || 0), 0) : null; };
  const sbgL = (L2, k) => { const v = L2.map((f) => f.bgl?.[k]); return v.some((x2) => x2 != null) ? v.reduce((z, x2) => z + (x2 || 0), 0) : null; };
  // «F Q4» del Weekly del controller (tecleado, solo totales de red): el del mismo inicio de periodo con el último día
  // que no pase del periodo elegido. Mientras financiero no pase el reforecast por salón y día, es la comparación por
  // defecto (Jaime, 21/12). Con un área manager elegida no hay F Q4 (solo hay totales de red) y se usa el budget.
  const fqH = (OBJ || []).filter((o) => o.desde === d0 && o.hasta <= d1).map((o) => o.hasta).sort().pop() || '';
  const FQ = new Map((OBJ || []).filter((o) => o.desde === d0 && o.hasta === fqH).map((o) => [o.linea, +o.importe]));
  const hayFq = FQ.size > 0 && !F.am;
  const usaFq = hayFq && R.cmp !== 'bg';
  const cmpTxt = usaFq ? 'F Q4' : 'Budget';
  const ob = (k, bgv) => (usaFq ? (FQ.has(k) ? FQ.get(k) : null) : bgv);
  const nf0 = (n) => (n == null ? '' : Math.round(n) === 0 ? '-' : x.nf(n));
  const pc = (a, b) => { if (!b || a == null) return ''; const v = (a / b - 1) * 100; const t = x.nf(Math.abs(v), 1); return v >= 0 ? `<span class="up">${t} %</span>` : `<span class="dn">(${t}) %</span>`; };
  const head = (fq = true) => `<tr><th class="ytd">YTD k€</th><th class="a26">A ${d1.slice(0, 4)}</th>${fq ? `<th class="g">${cmpTxt}</th><th></th>` : ''}<th class="g">A${c1.slice(0, 4)}</th><th></th></tr>`;
  const row = (cl, l, a, q, b, fq = true, attr = '') => `<tr class="${cl}"${attr}><td class="l">${l}</td><td class="n">${nf0(a)}</td>${fq ? `<td class="n">${nf0(q)}</td><td class="p">${pc(a, q)}</td>` : ''}<td class="n">${b == null ? '' : nf0(b)}</td><td class="p">${b == null ? '' : pc(a, b)}</td></tr>`;
  const sp = '<tr class="sp"><td colspan="6"></td></tr>';

  // Hoja 1 · By type. Las OMC! (Península) y Mondame no se comparan con el año anterior: entonces eran franquicias.
  const reg = (can) => filas.filter((f) => f.can === can);
  const grp = (Lr, fn) => Lr.filter(fn);
  const P = reg(false), K = reg(true);
  const pLFL = grp(P, (f) => f.tipo === 'LFL' && !f.omc), pOP = grp(P, (f) => f.tipo !== 'LFL' && f.tipo !== 'CL' && !f.omc), pCL = grp(P, (f) => f.tipo === 'CL' && !f.omc);
  const pOMC = grp(P, (f) => f.omc && f.tipo !== 'CL'), pOMCcl = grp(P, (f) => f.omc && f.tipo === 'CL');
  const kLFL = grp(K, (f) => f.tipo === 'LFL' && !f.mond), kOP = grp(K, (f) => f.tipo !== 'LFL' && f.tipo !== 'CL' && !f.mond), kMON = grp(K, (f) => f.mond), kCL = grp(K, (f) => f.tipo === 'CL' && !f.mond);
  const blq = (Lr, label, conc, k, cl = '') => { const a = sum(Lr), b = sum(Lr, 'b'), q = ob(k, sbg(Lr));
    return row(cl, label, a.t, q, b.t) + (conc ? row('', `Servicios [${conc}]`, a.s, ob(k + '_s', sbgL(Lr, 's')), b.s) + row('', `Productos [${conc}]`, a.p, ob(k + '_p', sbgL(Lr, 'p')), b.p) + row('', `Estética [${conc}]`, a.e, ob(k + '_e', sbgL(Lr, 'e')), b.e) : ''); };
  const t25 = (Lr) => sum(Lr, 'b').t;
  const totP = { a: sum(P).t, q: ob('pen_tot', sbg(P)), b: t25(pLFL) + t25(pOP) + t25(pCL) };
  const totK = { a: sum(K).t, q: ob('can_tot', sbg(K)), b: t25(kLFL) + t25(kOP) + t25(kCL) };
  const totT = { a: totP.a + totK.a, q: usaFq ? ob('tot', null) : totP.q == null && totK.q == null ? null : (totP.q || 0) + (totK.q || 0), b: totP.b + totK.b };
  const t1 = head() + blq(pLFL, 'LFL [Península]', 'LFL', 'pen_lfl') + sp + blq(pOP, 'OP', '', 'pen_op') + sp + blq(pCL, 'CL', '', 'pen_cl') + sp
    + row('', 'OMC OP', sum(pOMC).t, ob('pen_omc_op', sbg(pOMC)), null) + row('', 'CL OMC', sum(pOMCcl).t, null, null) + sp
    + row('tot', 'TOTAL PENÍNSULA', totP.a, totP.q, totP.b) + sp
    + blq(kLFL, 'LFL [Canarias]', 'LFL Canarias', 'can_lfl') + sp + blq(kOP, 'OP [Canarias]', '', 'can_op')
    + row('ye', 'OMC MONDAME', sum(kMON).t, ob('can_mon', sbg(kMON)), null) + blq(kCL, 'CL C', '', 'can_cl') + sp
    + row('tot', 'TOTAL CANARIAS', totK.a, totK.q, totK.b) + sp + row('gt', 'TOTAL SALONES', totT.a, totT.q, totT.b);
  const LFL = [...pLFL, ...kLFL]; const la = sum(LFL), lb = sum(LFL, 'b'), lq = ob('rev_t', sbg(LFL));
  const t2 = head() + row('', 'Servicios [LFL]', la.s, ob('rev_s', sbgL(LFL, 's')), lb.s) + sp + row('', 'Productos [LFL]', la.p, ob('rev_p', sbgL(LFL, 'p')), lb.p) + sp + row('', 'Estética [LFL]', la.e, ob('rev_e', sbgL(LFL, 'e')), lb.e) + sp + row('tot', 'Total', la.t, lq, lb.t);

  // Hoja 2 · By area manager (LFL), suben/bajan, total.
  const ams = [...new Set(LFL.map((f) => f.am))].sort((u, v) => (/davinia/i.test(u) - /davinia/i.test(v)) || u.localeCompare(v));
  const t3 = head() + ams.map((am, i) => { const Lr = LFL.filter((f) => f.am === am), a = sum(Lr), b = sum(Lr, 'b');
    return (i ? sp : '') + row('', `${esc(am)} [LFL]`, a.t, ob('am:' + am, sbg(Lr)), b.t, true, isAdmin() ? ` data-am="${esc(am)}" title="Abrir su Dashboard"` : '') + row('it', 'Servicios', a.s, ob('am:' + am + '_s', sbgL(Lr, 's')), b.s) + row('it', 'Productos', a.p, ob('am:' + am + '_p', sbgL(Lr, 'p')), b.p) + row('it', 'Estética', a.e, ob('am:' + am + '_e', sbgL(Lr, 'e')), b.e); }).join('');
  const ud = (Lr) => [Lr.filter((f) => f.a.t >= f.b.t).length, Lr.filter((f) => f.a.t < f.b.t).length];
  const varp = (Lr) => { const a = sum(Lr).t, b = sum(Lr, 'b').t; if (!b) return ''; const v = (a / b - 1) * 100; return `<span class="${v >= 0 ? 'up' : 'dn'}">${v >= 0 ? '+' : '−'}${x.nf(Math.abs(v), 1)} %</span>`; };
  const t5 = '<tr><th style="text-align:left">Área manager</th><th>Salones LFL</th><th>Suben</th><th>Bajan</th><th>Variación</th></tr>'
    + [...ams.map((am) => [am, LFL.filter((f) => f.am === am)]), ['Total LFL', LFL]].map(([n, Lr], i, arr) => { const [u, d] = ud(Lr); return `<tr${i === arr.length - 1 ? ' class="tot"' : ''}><td class="l">${esc(n)}</td><td class="n">${Lr.length}</td><td class="n up">${u}</td><td class="n dn">${d}</td><td class="n">${varp(Lr)}</td></tr>`; }).join('');
  const t4 = `<tr><th style="background:#000;color:#fff;text-align:left">SALES OWNED SALONS BY TYPE</th><th class="a26">A ${d1.slice(0, 4)}</th><th class="g">${cmpTxt}</th><th></th><th class="g">A${c1.slice(0, 4)}</th><th></th></tr>` + row('gt', 'TOTAL SALONES', totT.a, totT.q, totT.b);

  // Avisos: fuentes con días sin cargar en el periodo.
  const fuenteDe = (id) => (/^dn-/.test(id) ? 'Dunasoft' : /^sq-/.test(id) ? 'Square' : 'Maxneo');
  const ultimo = {}; for (const r of A) { const f = fuenteDe(r.mx_shop); if (!ultimo[f] || r.fecha > ultimo[f]) ultimo[f] = r.fecha; }
  const faltan = Object.entries(ultimo).filter(([, u]) => u < d1).map(([f, u]) => `${f} llega hasta el ${fd(u)}`);
  if (!ultimo.Dunasoft) faltan.push('sin datos de Dunasoft (Gran Canaria) en el periodo');
  if (!ultimo.Square) faltan.push('sin datos de Square (Mondame) en el periodo');
  const sinMan = isAdmin() && !manPer.length ? ' Open Mall e Isabel Bedia no tienen venta tecleada para este periodo (abajo, sin IVA, la del Weekly).' : '';
  const aviso = faltan.length || sinMan ? `<div class="rs-aviso"><b>Cifras incompletas:</b> ${esc(faltan.join('; '))}${faltan.length ? '.' : ''}${sinMan}</div>` : '';
  // Festivos nacionales que no coinciden entre el periodo y su comparable (−364 días): el crecimiento corregido
  // por calendario quita esas parejas de días de los dos años (pedido por Jaime, 21/12).
  // Solo salones LFL (mismo perímetro que «LFL» del resumen): si no, los cierres y aperturas tapan el efecto calendario.
  const incl = new Set(filas.filter((f) => !f.man && f.tipo === 'LFL' && (f.can ? !f.mond : !f.omc) && f.a.t > 0 && f.b.t > 0).map((f) => f.id));
  const porDia = (rows) => { const m = {}; for (const r of rows) if (incl.has(r.mx_shop)) m[r.fecha] = (m[r.fecha] || 0) + (+r.servicios || 0) + (+r.productos || 0) + (+r.otros || 0); return m; };
  const dA = porDia(A), dB = porDia(B);
  const DS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const fdc = (d) => { const z = new Date(d + 'T12:00:00'); return `${DS[z.getDay()]} ${z.getDate()}/${z.getMonth() + 1}/${String(z.getFullYear()).slice(2)}`; };
  const desc = []; let ca = 0, cb = 0, ta = 0, tb = 0;
  for (let d = d0; d <= d1; d = addD(d, 1)) {
    const c = addD(d, -364), va = dA[d] || 0, vb = dB[c] || 0; ta += va; tb += vb;
    const fa = festivo(d), fb = festivo(c);
    if (!!fa !== !!fb) desc.push({ d, c, fa, fb, dif: va - vb }); else { ca += va; cb += vb; }
  }
  const crec = (a, b) => (b ? (a / b - 1) * 100 : null);
  const gT = crec(ta, tb), gC = crec(ca, cb);
  const sg = (v) => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${x.nf(Math.abs(v), 1)} %`);
  const calTxt = desc.length ? `Festivos distintos: ${desc.map((z) => `${fdc(z.d)}${z.fa ? ' (' + z.fa + ')' : ''} frente a ${fdc(z.c)}${z.fb ? ' (' + z.fb + ')' : ''}: ${z.dif >= 0 ? '+' : '−'}${x.nf(Math.abs(z.dif))} €`).join('; ')}. Crecimiento LFL corregido por calendario (sin esos días): <b>${sg(gC)}</b> frente a ${sg(gT)} sin corregir (salones LFL, días con IVA).` : '';
  const avisoCal = calTxt ? `<div class="rs-aviso" style="background:#eff6ff;border-color:#bfdbfe;color:#1e3a8a">${calTxt}</div>` : '';
  const sinBg = usaFq ? '' : totT.q == null ? '<li>Sin budget del P&amp;L para este periodo: la columna Budget sale vacía.</li>' : '';

  const tit = `SALONES PROPIOS · RESUMEN SEMANAL${F.am ? ' · ' + esc(F.am) : ''}`;
  const sub = `${fd(d0)} – ${fd(d1)} frente a ${fd(c0)} – ${fd(c1)} (mismo día de la semana) · importes sin IVA`;
  const mesTxt = MESL[+d1.slice(5, 7) - 1].toUpperCase();
  const mesH = `<div class="rs-mes">MES: <b>${mesTxt}</b><b>${d0.slice(8) === '01' && d0.slice(0, 7) === d1.slice(0, 7) ? 'MTD' : 'PERIODO'}</b></div>`;
  const pie = (n) => `<div class="rs-pie"><span>Fuentes: Maxneo · Dunasoft · Square${manPer.length ? ' · venta tecleada (sin conexión)' : ''} · generado ${fd(iso(new Date()))}</span><span>Página ${n} de 2</span></div>`;

  const manHtml = isAdmin() ? (() => {
    const cands = LOC.filter((l) => l.propio && (l.estado !== 'cerrado' || filas.some((f) => f.local_id === l.id))).sort((u, v) => u.nombre.localeCompare(v.nombre));
    if (MAN === null) return '<div class="rs-man">Para teclear la venta de los salones sin conexión (Open Mall) falta aplicar la migración <code>20261221120000_equipo_venta_manual</code>.</div>';
    return `<div class="rs-man"><b>Salones sin conexión</b> <span class="sub">(no se imprime) · venta sin IVA del ${fd(d0)} al ${fd(d1)} y de los mismos días de ${c1.slice(0, 4)}</span>
      <table><tr><th>Salón</th><th>Tipo</th><th>${d1.slice(0, 4)}</th><th>${c1.slice(0, 4)}</th><th></th></tr>
      ${manPer.map((m) => `<tr><td>${esc(L.get(m.local_id)?.nombre || m.local_id)}</td><td>${esc(m.tipo)}</td><td>${x.nf(+m.total)}</td><td>${m.total_py == null ? '—' : x.nf(+m.total_py)}</td><td><button class="btn" data-del="${m.id}">Quitar</button></td></tr>`).join('')}
      <tr><td><select class="input" id="rs-ml">${cands.map((l) => `<option value="${l.id}" ${/open mall/i.test(l.nombre) ? 'selected' : ''}>${esc(l.nombre)}</option>`).join('')}</select></td>
      <td><select class="input" id="rs-mt"><option>OP</option><option>LFL</option><option>CL</option></select></td>
      <td><input class="input" id="rs-m1" inputmode="decimal" placeholder="0"></td><td><input class="input" id="rs-m2" inputmode="decimal" placeholder="0"></td>
      <td><button class="btn primary" id="rs-mg">Guardar</button></td></tr></table></div>`;
  })() : '';

  box.innerHTML = `
  <div class="rs-tools">
    <label>Periodo<select class="input" id="rs-per"><option value="ayer" ${!R.d0 && !R.d1 ? 'selected' : ''}>Este mes hasta ayer</option><option value="dom" ${R.per === 'dom' ? 'selected' : ''}>Este mes hasta el domingo pasado</option><option value="libre" ${(R.d0 || R.d1) && R.per !== 'dom' ? 'selected' : ''}>Entre fechas…</option></select></label>
    <label>Desde<input type="date" class="input" id="rs-d0" value="${d0}"></label>
    <label>Hasta<input type="date" class="input" id="rs-d1" value="${d1}"></label>
    ${hayFq ? `<span class="sub" style="align-self:center">Comparar con: <a href="#" data-cmp="fq" style="${usaFq ? 'font-weight:700;text-decoration:none;color:inherit' : ''}">F Q4 del Weekly</a> · <a href="#" data-cmp="bg" style="${!usaFq ? 'font-weight:700;text-decoration:none;color:inherit' : ''}">Budget del P&amp;L</a></span>` : ''}
    <span class="sub" style="align-self:center">Se compara con ${fd(c0)} – ${fd(c1)}: mismos días de la semana del año anterior.</span>
    <button class="btn primary" id="rs-imp" style="margin-left:auto">Imprimir / PDF (2 hojas A4)</button>
  </div>
  ${aviso}${avisoCal}
  <div class="rs-hojas"><div id="rs-print">
    <div class="rs-page">
      <div class="rs-top"><div><h1>${tit}</h1><div class="sub">${sub}</div></div><div class="rs-big">${x.nf(totT.a)} €<span>${x.nf(totT.b)} € en ${c1.slice(0, 4)} · ${totT.b ? (totT.a >= totT.b ? '+' : '−') + x.nf(Math.abs(totT.a / totT.b - 1) * 100, 1) + ' %' : ''}</span></div></div>
      <div class="rs-blk">${mesH}<div class="rs-hd">SALES OWNED SALONS BY TYPE</div><table>${t1}</table></div>
      <div class="rs-blk">${mesH}<div class="rs-hd">SALES OWNED SALONS BY REVENUE [TOTAL LFL SALONES]</div><table>${t2}</table></div>
      ${pie(1)}
    </div>
    <div class="rs-page">
      <div class="rs-top"><div><h1>${tit}</h1><div class="sub">${sub}</div></div></div>
      <div class="rs-blk">${mesH}<div class="rs-hd">SALES OWNED SALONS BY AREA MANAGER [LFL]</div><table>${t3}</table></div>
      <div class="rs-blk"><div class="rs-hd">SALONES LFL QUE SUBEN Y BAJAN</div><table>${t5}</table></div>
      <div class="rs-blk"><table>${t4}</table></div>
      <ul class="rs-notas">
        <li>Importes sin IVA (IGIC en Canarias) con la relación real de cada salón. Estética = peso de las familias de estética en los servicios del mes.</li>
        <li>Canarias (Dunasoft): estética = familias de estética, cera, depilación y terapias; en ${c1.slice(0, 4)} con el peso de ${d1.slice(0, 4)} (Dunasoft no da familias del año anterior).</li>
        ${usaFq ? `<li>F Q4: el forecast del Q4 que trae el Weekly del controller del ${fd(d0)} al ${fd(fqH)}, tecleado; solo hay totales de red (por área manager sale vacío).${fqH < d1 ? ` Ojo: el periodo llega al ${fd(d1)} y el F Q4 solo al ${fd(fqH)}.` : ''}</li>` : ''}
        <li>Budget: el del P&amp;L (servicios, productos y estética de Actuals) de cada mes × ${Object.entries(pctMes).map(([mk, p]) => `${Math.round(p * 100)} % de ${MESL[+mk.slice(5) - 1]}`).join(' + ')}.</li>
        <li>LFL, aperturas y cierres según el P&amp;L. Las OMC! de Península y Mondame no se comparan con ${c1.slice(0, 4)} (entonces eran franquicias). TBC Alisios va sumado a Nuevo Look Alisios.</li>
        ${sinBg}
        ${calTxt ? `<li>${calTxt}</li>` : ''}
      </ul>
      ${pie(2)}
    </div>
  </div></div>
  ${manHtml}`;

  box.querySelector('#rs-per').addEventListener('change', (e) => {
    const v = e.target.value; R.per = v;
    if (v === 'ayer') { R.d0 = ''; R.d1 = ''; }
    else if (v === 'dom') { const hoy = iso(new Date()); const dom = addD(hoy, -(new Date(hoy + 'T12:00:00').getDay() || 7)); R.d0 = dom.slice(0, 8) + '01'; R.d1 = dom; }
    else return;
    render(box, x);
  });
  const go = () => { R.per = 'libre'; R.d0 = box.querySelector('#rs-d0').value; R.d1 = box.querySelector('#rs-d1').value; render(box, x); };
  box.querySelector('#rs-d0').addEventListener('change', go);
  box.querySelector('#rs-d1').addEventListener('change', go);
  box.querySelector('#rs-imp').addEventListener('click', async () => { const A = await import('./archivos.js?v=20261224sil'); if (await A.puedeExportar('dashboard-resumen', 'Dashboard · resumen')) window.print(); });
  box.querySelectorAll('[data-cmp]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); R.cmp = a.dataset.cmp; render(box, x); }));
  box.querySelectorAll('tr[data-am]').forEach((tr) => tr.addEventListener('click', () => setAm(tr.dataset.am)));
  box.querySelector('#rs-mg')?.addEventListener('click', async () => {
    const num = (v) => { const t = String(v || '').trim(); if (!t) return null; const n = Number(t.replace(/\./g, '').replace(',', '.')); return isFinite(n) ? n : NaN; };
    const lid = +box.querySelector('#rs-ml').value, t = num(box.querySelector('#rs-m1').value), tp = num(box.querySelector('#rs-m2').value);
    if (!lid || t == null || Number.isNaN(t) || Number.isNaN(tp)) { C.toast('Pon el salón y la venta sin IVA'); return; }
    const { error } = await C.sb.from('equipo_venta_manual').upsert({ company_id: co, local_id: lid, desde: d0, hasta: d1, tipo: box.querySelector('#rs-mt').value, total: t, total_py: tp, updated_by: C.S.me?.email || null, updated_at: new Date().toISOString() }, { onConflict: 'company_id,local_id,desde,hasta' });
    if (error) { C.toast('No se pudo guardar: ' + error.message); return; }
    C.toast('Guardado'); render(box, x);
  });
  box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const { error } = await C.sb.from('equipo_venta_manual').delete().eq('id', +b.dataset.del);
    if (error) { C.toast('No se pudo quitar: ' + error.message); return; } render(box, x);
  }));
}
