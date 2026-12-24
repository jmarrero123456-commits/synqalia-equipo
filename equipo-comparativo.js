/* Synqalia · Dashboard de salones › pestaña «Comparativo día a día» (21/12/2026, maqueta aprobada por Jaime).
   Cada día del periodo frente al mismo día de la semana del año anterior (−364 días): venta del día, diferencia,
   % y acumulado. Barras de los dos años con la línea del % acumulado, aviso y corrección de festivos distintos
   y, pulsando un día, los salones de ese día. Mismo periodo que «Resumen» (F.rs) y mismos filtros de la página
   (área manager y perímetro, ya aplicados en S). Datos: equipo_venta_dia (total del salón por día, con IVA)
   pasado a sin IVA con la relación facturación / facturación neta de cada salón. RLS: cada AM solo sus locales. */
import { festivo } from './equipo-resumen.js?v=20261224sil';

const iso = (d) => d.toLocaleDateString('sv-SE');
const addD = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const MESL = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const fd = (s) => { const d = new Date(s + 'T12:00:00'); return `${d.getDate()} ${MESL[d.getMonth()]} ${d.getFullYear()}`; };
const fdc = (s, y = false) => { const d = new Date(s + 'T12:00:00'); return `${DS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}${y ? '/' + String(d.getFullYear()).slice(2) : ''}`; };
const MED = [['t', 'Facturación'], ['s', 'Servicios'], ['p', 'Productos'], ['k', 'Tickets']];

let CACHE = null; // venta diaria del último periodo leído: cambiar de medida o de día no vuelve a leer
async function todo(q) { const out = []; for (let f = 0; ; f += 1000) { const { data, error } = await q().range(f, f + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) break; } return out; }

function css() {
  if (document.getElementById('cp-css')) return;
  const s = document.createElement('style'); s.id = 'cp-css';
  s.textContent = `
  .cp-tools { display:flex; flex-wrap:wrap; gap:8px; align-items:flex-end; margin:4px 0 10px; }
  .cp-tools label { display:grid; gap:3px; font-size:11px; color:var(--muted); font-weight:700; text-transform:uppercase; }
  .cp-chips { display:flex; gap:4px; flex-wrap:wrap; }
  .cp-chips button { border:1px solid var(--line); background:var(--panel); color:inherit; border-radius:999px; padding:4px 10px; font-size:12.5px; cursor:pointer; }
  .cp-chips button[aria-pressed="true"] { background:#1f3a5f; border-color:#1f3a5f; color:#fff; }
  .cp-kpis { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:10px; }
  .cp-k { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:9px 12px; }
  .cp-k .t { font-size:11px; color:var(--muted); text-transform:uppercase; font-weight:700; } .cp-k .v { font-size:22px; font-weight:700; } .cp-k .s { font-size:12px; color:var(--muted); }
  .cp-up { color:#15803d; } .cp-dn { color:#b91c1c; }
  .cp-aviso { background:#fff7ed; border:1px solid #fed7aa; color:#7c2d12; border-radius:8px; padding:6px 10px; font-size:12.5px; margin-bottom:8px; }
  .cp-cal { background:#eff6ff; border-color:#bfdbfe; color:#1e3a8a; }
  .cp-card { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:10px 12px; margin-bottom:10px; }
  .cp-card h3 { margin:0 0 4px; font-size:14px; }
  .cp-ley { font-size:12px; color:var(--muted); } .cp-ley i { display:inline-block; width:10px; height:10px; margin:0 4px 0 10px; vertical-align:-1px; }
  .cp-ax { font-size:10px; fill:var(--muted,#6b7280); } .cp-acc { font-size:12px; font-weight:700; fill:#c2410c; }
  .cp-tab { width:100%; border-collapse:collapse; font-variant-numeric:tabular-nums; }
  .cp-tab th { font-size:11px; color:var(--muted); text-align:right; padding:5px 8px; border-bottom:1px solid var(--line); white-space:nowrap; }
  .cp-tab td { padding:4px 8px; text-align:right; border-bottom:1px solid var(--line); white-space:nowrap; }
  .cp-tab td.l, .cp-tab th.l { text-align:left; } .cp-tab td.l { font-weight:600; } .cp-tab td.l2 { text-align:left; color:var(--muted); }
  .cp-tab .sep { border-left:2px solid var(--line); } .cp-tab td.b { font-weight:700; }
  .cp-tab tbody tr[data-d] { cursor:pointer; } .cp-tab tbody tr[data-d]:hover td { background:rgba(31,58,95,.06); }
  .cp-tab tr.fx td { background:#fefce8; } .cp-tab tr.sel td { background:#e0e7ff; }
  .cp-tab tfoot td { font-weight:700; border-top:2px solid currentColor; }
  .cp-fe { font-size:10px; background:#fde68a; color:#78350f; border-radius:4px; padding:1px 5px; margin-left:4px; font-weight:600; }
  @media (max-width:800px) { .cp-kpis { grid-template-columns:repeat(2,minmax(0,1fr)); } }
  @media print {
    @page { size:A4 landscape; margin:8mm; }
    body * { visibility:hidden !important; }
    #cp-print, #cp-print * { visibility:visible !important; }
    #cp-print { position:absolute; left:0; top:0; width:100%; background:#fff; color:#000; }
    #cp-det { display:none; }
  }`;
  document.head.appendChild(s);
}

// Igual que «Resumen»: del día 1 del mes a ayer, o el periodo elegido allí.
function rango(R) {
  const ayer = addD(iso(new Date()), -1);
  let a = R.d0 || ayer.slice(0, 8) + '01', b = R.d1 || ayer; if (a > b) [a, b] = [b, a];
  return [a, b, addD(a, -364), addD(b, -364)];
}

export async function render(box, x) {
  const { C, F, S, esc, isAdmin } = x; css();
  const R = (F.rs ||= { d0: '', d1: '' });
  const P = (F.cp ||= { med: 't', zona: '', dia: '' });
  const [d0, d1, c0, c1] = rango(R);
  const co = C.S.me?.company_id || 'provalliance';
  const can = (s) => /davinia/i.test(s.am || '');
  const S2 = P.zona === 'pen' ? S.filter((s) => !can(s)) : P.zona === 'can' ? S.filter(can) : S;
  const byId = new Map(S2.map((s) => [s.id, s]));
  let A = [], B = [];
  const clave = `${co}|${d0}|${d1}`;
  if (CACHE?.clave === clave && Date.now() - CACHE.t < 5 * 60e3) ({ A, B } = CACHE);
  else {
    box.innerHTML = '<p class="sub" style="padding:14px 4px">Cargando…</p>';
    try {
      const q = (a, b) => todo(() => C.sb.from('equipo_venta_dia').select('fecha,mx_shop,local_id,servicios,productos,otros,tickets').eq('company_id', co).eq('prof_id', '').gte('fecha', a).lte('fecha', b).order('fecha').order('mx_shop'));
      [A, B] = await Promise.all([q(d0, d1), q(c0, c1)]);
      CACHE = { clave, t: Date.now(), A, B };
    } catch (e) { box.innerHTML = `<div class="card"><h3>No se pudo leer la venta diaria</h3><p class="sub">${esc(e.message || '')}</p></div>`; return; }
  }

  // Con IVA → sin IVA con la relación facturación / facturación neta del salón (como «Resumen»).
  const mkA = d1.slice(0, 7);
  const kDe = (s) => {
    const ms = Object.keys(s.m || {}).sort().reverse(); const m0 = s.m?.[mkA]?.tn > 0 ? s.m[mkA] : ms.map((k) => s.m[k]).find((m) => m.tn > 0 && m.t > 0);
    if (m0) return m0.t / m0.tn;
    return can(s) || /^(dn|sq)-/.test(s.id) ? 1.07 : 1.21;
  };
  const K = new Map([...byId.values()].map((s) => [s.id, kDe(s)]));
  const val = (r) => {
    const k = K.get(r.mx_shop);
    if (P.med === 'k') return +r.tickets || 0;
    if (P.med === 's') return (+r.servicios || 0) / k;
    if (P.med === 'p') return (+r.productos || 0) / k;
    return ((+r.servicios || 0) + (+r.productos || 0) + (+r.otros || 0)) / k;
  };
  // TBC Los Alisios (Fresha) va dentro de Nuevo Look Alisios: su venta se suma al salón del mismo local (Jaime, 21/12).
  const anf = new Map(); for (const s of byId.values()) if (s.local_id && !anf.has(s.local_id)) anf.set(s.local_id, s.id);
  for (const r of [...A, ...B]) if (/^fr-/.test(r.mx_shop) && !byId.has(r.mx_shop) && anf.has(r.local_id)) r.mx_shop = anf.get(r.local_id);
  const dA = {}, dB = {}, sA = {}, sB = {}; const conVenta = new Set(); let ultimo = '';
  for (const r of A) { if (!byId.has(r.mx_shop)) continue; const v = val(r); dA[r.fecha] = (dA[r.fecha] || 0) + v; (sA[r.fecha] ||= {})[r.mx_shop] = ((sA[r.fecha] || {})[r.mx_shop] || 0) + v; if (v > 0) conVenta.add(r.mx_shop); if (r.fecha > ultimo) ultimo = r.fecha; }
  for (const r of B) { if (!byId.has(r.mx_shop)) continue; const v = val(r); dB[r.fecha] = (dB[r.fecha] || 0) + v; (sB[r.fecha] ||= {})[r.mx_shop] = ((sB[r.fecha] || {})[r.mx_shop] || 0) + v; }

  const tk = P.med === 'k';
  const nf = (v) => x.nf(Math.round(v));
  const pc = (a, b) => (b ? (a / b - 1) * 100 : null);
  const pcT = (v) => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${x.nf(Math.abs(v), 1)} %`);
  const cl = (a, b) => (a >= b ? 'cp-up' : 'cp-dn');
  const dif = (a, b) => `${a >= b ? '+' : '−'}${nf(Math.abs(a - b))}`;

  const dias = []; let ca = 0, cb = 0, xa = 0, xb = 0; const fx = [];
  for (let d = d0; d <= d1; d = addD(d, 1)) {
    const c = addD(d, -364), va = dA[d] || 0, vb = dB[c] || 0; ca += va; cb += vb;
    const fa = festivo(d), fb = festivo(c), raro = !!fa !== !!fb;
    if (raro) fx.push({ d, c, fa, fb, dif: va - vb }); else { xa += va; xb += vb; }
    dias.push({ d, c, va, vb, ca, cb, fa, fb, raro });
  }
  const gT = pc(ca, cb), gC = pc(xa, xb);
  const uni = tk ? '' : ' €';
  const medL = MED.find(([k]) => k === P.med)[1];

  // Gráfico: barras de los dos años por día y línea del % acumulado (eje derecho).
  const W = 1060, H = 220, n = dias.length, bw = (W - 60) / Math.max(n, 1);
  const mx = Math.max(1, ...dias.map((z) => Math.max(z.va, z.vb)));
  const acc = dias.map((z) => pc(z.ca, z.cb) ?? 0);
  let lo = Math.min(-5, ...acc), hi = Math.max(10, ...acc); lo = Math.floor(lo / 5) * 5; hi = Math.ceil(hi / 5) * 5;
  const yp = (v) => H - ((v - lo) / (hi - lo)) * H;
  const g = [`<svg viewBox="0 0 ${W} ${H + 34}" width="100%" role="img" aria-label="Venta diaria ${d1.slice(0, 4)} frente a ${c1.slice(0, 4)}">`];
  for (let i = 0; i <= 4; i++) { const y = H - (H * i) / 4; g.push(`<line x1="50" x2="${W - 40}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".08"/><text x="44" y="${y + 4}" text-anchor="end" class="cp-ax">${tk ? nf((mx * i) / 4) : nf((mx * i) / 4 / 1000) + ' k'}</text><text x="${W - 36}" y="${yp(lo + ((hi - lo) * i) / 4) + 4}" class="cp-ax">${Math.round(lo + ((hi - lo) * i) / 4)} %</text>`); }
  dias.forEach((z, i) => {
    const x0 = 50 + i * bw, hb = (H * z.vb) / mx, ha = (H * z.va) / mx;
    g.push(`<rect x="${(x0 + bw * 0.14).toFixed(1)}" y="${(H - hb).toFixed(1)}" width="${(bw * 0.34).toFixed(1)}" height="${hb.toFixed(1)}" fill="#cbd5e1"><title>${fdc(z.c, true)}: ${nf(z.vb)}${uni}</title></rect>`);
    g.push(`<rect x="${(x0 + bw * 0.5).toFixed(1)}" y="${(H - ha).toFixed(1)}" width="${(bw * 0.34).toFixed(1)}" height="${ha.toFixed(1)}" fill="#1f3a5f"><title>${fdc(z.d, true)}: ${nf(z.va)}${uni}</title></rect>`);
    if (n <= 40 || i % Math.ceil(n / 40) === 0) g.push(`<text x="${(x0 + bw / 2).toFixed(1)}" y="${H + 14}" text-anchor="middle" class="cp-ax"${z.raro ? ' style="fill:#b45309;font-weight:700"' : ''}>${n > 20 ? new Date(z.d + 'T12:00:00').getDate() : fdc(z.d)}</text>`);
  });
  if (lo < 0 && hi > 0) g.push(`<line x1="50" x2="${W - 40}" y1="${yp(0).toFixed(1)}" y2="${yp(0).toFixed(1)}" stroke="#c2410c" stroke-dasharray="3 3" opacity=".5"/>`);
  g.push(`<polyline points="${dias.map((z, i) => `${(50 + i * bw + bw / 2).toFixed(1)},${yp(acc[i]).toFixed(1)}`).join(' ')}" fill="none" stroke="#c2410c" stroke-width="2.2"/>`);
  dias.forEach((z, i) => g.push(`<circle cx="${(50 + i * bw + bw / 2).toFixed(1)}" cy="${yp(acc[i]).toFixed(1)}" r="3" fill="#c2410c"><title>Acumulado a ${fdc(z.d)}: ${pcT(pc(z.ca, z.cb))}</title></circle>`));
  if (n) g.push(`<text x="${W - 44}" y="${(yp(acc[n - 1]) - 8).toFixed(1)}" text-anchor="end" class="cp-acc">acumulado ${pcT(gT)}</text>`);
  g.push('</svg>');

  const tag = (f) => (f ? ` <span class="cp-fe">${esc(f)}</span>` : '');
  const filas = dias.map((z) => `<tr data-d="${z.d}" class="${z.raro ? 'fx' : ''}${P.dia === z.d ? ' sel' : ''}"><td class="l" data-v="${z.d}">${fdc(z.d)}${tag(z.fa)}</td><td>${nf(z.va)}</td><td class="l2" data-v="${z.c}">${fdc(z.c, true)}${tag(z.fb)}</td><td>${nf(z.vb)}</td><td class="${cl(z.va, z.vb)}" data-v="${z.va - z.vb}">${dif(z.va, z.vb)}</td><td class="${cl(z.va, z.vb)}" data-v="${pc(z.va, z.vb) ?? ''}">${pcT(pc(z.va, z.vb))}</td><td class="sep">${nf(z.ca)}</td><td>${nf(z.cb)}</td><td class="${cl(z.ca, z.cb)} b" data-v="${pc(z.ca, z.cb) ?? ''}">${pcT(pc(z.ca, z.cb))}</td></tr>`).join('');

  // Detalle del día pulsado: salones de ese día frente a su día comparable.
  let det = '';
  if (P.dia && P.dia >= d0 && P.dia <= d1) {
    const c = addD(P.dia, -364), a2 = sA[P.dia] || {}, b2 = sB[c] || {};
    const L2 = [...new Set([...Object.keys(a2), ...Object.keys(b2)])].map((id) => ({ s: byId.get(id), a: a2[id] || 0, b: b2[id] || 0 })).filter((r) => r.s && (r.a || r.b)).sort((u, v) => (u.a - u.b) - (v.a - v.b));
    det = `<div class="cp-card" id="cp-det"><div style="display:flex;justify-content:space-between;align-items:center"><h3>Salones · ${fdc(P.dia, true)} frente a ${fdc(c, true)}</h3><button class="btn" id="cp-cerrar">Cerrar</button></div>
      <table class="cp-tab"><thead><tr><th class="l">Salón</th><th class="l">Área manager</th><th>${P.dia.slice(0, 4)}</th><th>${c.slice(0, 4)}</th><th>Dif.${uni}</th><th>%</th></tr></thead><tbody>
      ${L2.map((r) => `<tr><td class="l">${esc(r.s.n)}</td><td class="l2">${esc(r.s.am || '')}</td><td>${nf(r.a)}</td><td>${nf(r.b)}</td><td class="${cl(r.a, r.b)}" data-v="${r.a - r.b}">${dif(r.a, r.b)}</td><td class="${cl(r.a, r.b)}" data-v="${pc(r.a, r.b) ?? ''}">${pcT(pc(r.a, r.b))}</td></tr>`).join('') || '<tr><td colspan="6" class="l2">Sin ventas ese día.</td></tr>'}
      </tbody></table></div>`;
  }

  const avisos = [];
  if (ultimo && ultimo < d1) avisos.push(`<div class="cp-aviso"><b>Cifras incompletas:</b> la venta diaria llega hasta el ${fd(ultimo)}.</div>`);
  if (fx.length) avisos.push(`<div class="cp-aviso cp-cal">Festivos distintos (filas en amarillo): ${fx.map((z) => `${fdc(z.d)}${z.fa ? ' (' + esc(z.fa) + ')' : ''} frente a ${fdc(z.c, true)}${z.fb ? ' (' + esc(z.fb) + ')' : ''}`).join('; ')}. Sin esos días el crecimiento es <b>${pcT(gC)}</b>.</div>`);
  const zonaH = isAdmin() && !F.am ? `<label>Zona<span class="cp-chips">${[['', 'Toda la red'], ['pen', 'Península'], ['can', 'Canarias']].map(([k, l]) => `<button data-zona="${k}" aria-pressed="${P.zona === k}">${l}</button>`).join('')}</span></label>` : '';

  box.innerHTML = `
  <div class="cp-tools">
    <label>Periodo<select class="input" id="cp-per"><option value="ayer" ${!R.d0 && !R.d1 ? 'selected' : ''}>Este mes hasta ayer</option><option value="dom" ${R.per === 'dom' ? 'selected' : ''}>Este mes hasta el domingo pasado</option><option value="libre" ${(R.d0 || R.d1) && R.per !== 'dom' ? 'selected' : ''}>Entre fechas…</option></select></label>
    <label>Desde<input type="date" class="input" id="cp-d0" value="${d0}"></label>
    <label>Hasta<input type="date" class="input" id="cp-d1" value="${d1}"></label>
    <label>Qué comparo<span class="cp-chips">${MED.map(([k, l]) => `<button data-med="${k}" aria-pressed="${P.med === k}">${l}</button>`).join('')}</span></label>
    ${zonaH}
    <button class="btn primary" id="cp-imp" style="margin-left:auto">Imprimir / PDF</button>
  </div>
  <div id="cp-print">
    <div class="sub" style="margin:0 0 8px">${esc(medL)}${tk ? '' : ' sin IVA'} · ${fd(d0)} – ${fd(d1)} frente a ${fd(c0)} – ${fd(c1)} (mismo día de la semana)${F.am ? ' · ' + esc(F.am) : ''}${P.zona ? ' · ' + (P.zona === 'can' ? 'Canarias' : 'Península') : ''}</div>
    ${avisos.join('')}
    <div class="cp-kpis">
      <div class="cp-k"><div class="t">Acumulado ${d1.slice(0, 4)}</div><div class="v">${nf(ca)}${uni}</div><div class="s">${fd(d0)} – ${fd(d1)} · ${conVenta.size} salones</div></div>
      <div class="cp-k"><div class="t">Acumulado ${c1.slice(0, 4)}</div><div class="v">${nf(cb)}${uni}</div><div class="s">${fd(c0)} – ${fd(c1)}</div></div>
      <div class="cp-k"><div class="t">Crecimiento</div><div class="v ${cl(ca, cb)}">${pcT(gT)}</div><div class="s">${dif(ca, cb)}${uni}</div></div>
      <div class="cp-k"><div class="t">Corregido por festivos</div><div class="v ${gC == null ? '' : gC >= 0 ? 'cp-up' : 'cp-dn'}">${fx.length ? pcT(gC) : '—'}</div><div class="s">${fx.length ? `sin los ${fx.length} días con festivo distinto` : 'mismos festivos en los dos años'}</div></div>
    </div>
    <div class="cp-card"><h3>${esc(medL)} diaria y crecimiento acumulado</h3><div class="cp-ley"><i style="background:#cbd5e1"></i>${c1.slice(0, 4)} <i style="background:#1f3a5f"></i>${d1.slice(0, 4)} <i style="background:#c2410c;height:3px"></i>% acumulado (eje derecho)</div>${g.join('')}</div>
    <div class="cp-card"><table class="cp-tab" id="cp-tab"><thead>
      <tr><th class="l">Día ${d1.slice(0, 4)}</th><th>${d1.slice(0, 4)}</th><th class="l">Comparable ${c1.slice(0, 4)}</th><th>${c1.slice(0, 4)}</th><th>Dif.${uni}</th><th>%</th><th class="sep">Acum. ${d1.slice(0, 4)}</th><th>Acum. ${c1.slice(0, 4)}</th><th>% acum.</th></tr></thead>
      <tbody>${filas}</tbody>
      <tfoot><tr><td class="l">Total</td><td>${nf(ca)}</td><td></td><td>${nf(cb)}</td><td class="${cl(ca, cb)}">${dif(ca, cb)}</td><td class="${cl(ca, cb)}">${pcT(gT)}</td><td class="sep">${nf(ca)}</td><td>${nf(cb)}</td><td class="${cl(ca, cb)}">${pcT(gT)}</td></tr></tfoot>
    </table><div class="cp-ley" style="margin-top:6px">Pulsa un día para ver sus salones.</div></div>
  </div>
  ${det}`;

  const again = () => render(box, x);
  box.querySelector('#cp-per').addEventListener('change', (e) => {
    const v = e.target.value; R.per = v;
    if (v === 'ayer') { R.d0 = ''; R.d1 = ''; }
    else if (v === 'dom') { const hoy = iso(new Date()); const dom = addD(hoy, -(new Date(hoy + 'T12:00:00').getDay() || 7)); R.d0 = dom.slice(0, 8) + '01'; R.d1 = dom; }
    else return;
    P.dia = ''; again();
  });
  const go = () => { R.per = 'libre'; R.d0 = box.querySelector('#cp-d0').value; R.d1 = box.querySelector('#cp-d1').value; P.dia = ''; again(); };
  box.querySelector('#cp-d0').addEventListener('change', go);
  box.querySelector('#cp-d1').addEventListener('change', go);
  box.querySelectorAll('[data-med]').forEach((b) => b.addEventListener('click', () => { P.med = b.dataset.med; again(); }));
  box.querySelectorAll('[data-zona]').forEach((b) => b.addEventListener('click', () => { P.zona = b.dataset.zona; P.dia = ''; again(); }));
  box.querySelector('#cp-imp').addEventListener('click', async () => { const A = await import('./archivos.js?v=20261224sil'); if (await A.puedeExportar('dashboard-comparativo', 'Dashboard · comparativo')) window.print(); });
  box.querySelectorAll('#cp-tab tbody tr[data-d]').forEach((tr) => tr.addEventListener('click', () => { P.dia = P.dia === tr.dataset.d ? '' : tr.dataset.d; again(); setTimeout(() => box.querySelector('#cp-det')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }));
  box.querySelector('#cp-cerrar')?.addEventListener('click', () => { P.dia = ''; again(); });
}
