/* Synqalia · Trabajadores de salones propios y sus nóminas
   - Salones propios › Trabajadores: lista de trabajadores (de momento, los de Provalliance Canarias) con su ficha:
     nómina de cada mes (líquido y comisión) y las versiones que un correo posterior de RRHH sustituyó.
   - Cargas › Carga de nóminas: Jaime elige la carpeta «por-trabajador» (una carpeta por trabajador, un PDF por mes,
     más indice-nominas-canarias-2026.csv). Los PDF se suben al bucket privado «nominas» con storage.js y las filas
     se guardan con nominas_cargar().
   Datos personales: solo el administrador (RLS + reglas del bucket). Cada apertura pasa por nomina_abrir(), que
   deja constancia en el registro de auditoría, y se abre con un enlace firmado que caduca en 2 minutos.
   Más adelante cada trabajador verá solo las suyas desde su app. */
import { nominasStorage } from './storage.js?v=5';
import { calcular, VARIANTES, SISTEMAS } from './comisiones.js?v=1';

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const nf = (n, d = 2) => (n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' }));
const eur = (n) => (n == null || !isFinite(n) ? '—' : nf(n) + ' €');
const mesTxt = (m) => (m ? MESES[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4) : '—');
const fecha = (d) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—');
const capital = (s) => String(s || '').toLowerCase().replace(/(^|[\s,.-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

// Centro que figura en la nómina → local de Synqalia (Canarias).
const CENTRO_LOCAL = {
  'alcampo': 8, 'alisios': 11, 'open mall': 5, 'ci tenerife': 16, 'la villa': 17, 'mirador': 9, 'mesa y lopez': 1214,
  'las arenas': 1203, 'terrazas': 7, 'las rotondas': 19, 'vecindario': 6, '7 palmas': 12, 'llongueras las arenas': 88,
  'llongueras alisios': 1215, 'siam mall': 4, 'martianez': 2, 'laguna': 1, 'añaza': 3,
};

function css() {
  if (document.getElementById('tr-css')) return;
  const s = document.createElement('style'); s.id = 'tr-css';
  s.textContent = `
  .tr-wrap { overflow-x:auto; background:var(--panel); border:1px solid var(--line); border-radius:12px; }
  table.tr-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.tr-t th, table.tr-t td { padding:7px 10px; border-bottom:1px solid var(--line); text-align:right; white-space:nowrap; }
  table.tr-t th { font-size:11px; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); background:var(--soft); cursor:pointer; }
  table.tr-t .l { text-align:left; }
  table.tr-t tbody tr[data-t] { cursor:pointer; } table.tr-t tbody tr[data-t]:hover { background:var(--soft); }
  table.tr-t tr.old td { color:var(--muted); font-size:12px; }
  .tr-mas { color:#1f7a3d; } .tr-menos { color:#b42318; }
  .tr-k { display:grid; grid-template-columns:repeat(auto-fill,minmax(170px,1fr)); gap:10px; margin-bottom:14px; }
  .tr-k > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:12px; }
  .tr-k .t { font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; }
  .tr-k .v { font-size:20px; font-weight:800; margin-top:4px; }
  .tr-bar { display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:12px; }
  .tr-drop { display:block; border:2px dashed var(--line); border-radius:12px; padding:22px; text-align:center; cursor:pointer; background:var(--panel); }
  .tr-prog { height:8px; background:var(--soft); border-radius:6px; overflow:hidden; margin:10px 0; } .tr-prog > i { display:block; height:100%; background:#2563eb; width:0; }
  .tr-open { border:1px solid var(--line); background:var(--panel); border-radius:8px; padding:3px 10px; font:inherit; font-size:12.5px; cursor:pointer; }
  `;
  document.head.appendChild(s);
}

async function todas(q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

/* ---------- lista y ficha ---------- */
export async function renderLista(el, sid, ctx) {
  C = ctx || C; css();
  if (!isAdmin()) { el.innerHTML = `<div class="page">${C.headHtml('Trabajadores', '')}<div class="card"><div class="empty">Solo el administrador ve las nóminas.</div></div></div>`; return; }
  el.innerHTML = `<div class="page">${C.headHtml('Trabajadores', 'Cargando…')}</div>`;
  let T, N, L, CM;
  try {
    [T, N, L, CM] = await Promise.all([
      todas(() => C.sb.from('trabajadores').select('id,dni,nombre,centro,local_id,sistema,sistema_param,codigos_tpv').eq('company_id', EMPRESA()).order('nombre')),
      todas(() => C.sb.from('trabajador_nominas').select('id,trabajador_id,mes,correo,estado,liquido,comision,conceptos,centro,origen').eq('company_id', EMPRESA()).order('mes')),
      C.sb.from('locales').select('id,nombre').eq('company_id', EMPRESA()).eq('propio', true).limit(5000),
      todas(() => C.sb.from('trabajador_comision_mes').select('trabajador_id,mes,servicios,productos,variante,calculado,pagado').eq('company_id', EMPRESA()).order('mes')),
    ]);
  } catch (e) { C.err(e); return; }
  const locs = new Map((L.data || []).map((l) => [l.id, l.nombre]));
  const porT = new Map();
  for (const n of N) { if (!porT.has(n.trabajador_id)) porT.set(n.trabajador_id, []); porT.get(n.trabajador_id).push(n); }
  const F = (C.S.trF ||= {});
  if (F.sel && T.some((t) => t.id === F.sel)) return renderFicha(el, sid, T.find((t) => t.id === F.sel), porT.get(F.sel) || [], locs, CM.filter((c) => c.trabajador_id === F.sel));

  const fin = N.filter((n) => n.estado === 'final');
  const totCom = fin.reduce((s, n) => s + (+n.comision || 0), 0);
  const filas = T.map((t) => {
    const ns = (porT.get(t.id) || []).filter((n) => n.estado === 'final');
    return { t, n: ns.length, ult: ns.length ? ns[ns.length - 1].mes : null, com: ns.reduce((s, n) => s + (+n.comision || 0), 0), sust: (porT.get(t.id) || []).length - ns.length };
  });
  const pinta = () => {
    const q = (F.q || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const vis = filas.filter((f) => !q || (f.t.nombre + ' ' + f.t.dni + ' ' + (f.t.centro || '') + ' ' + (locs.get(f.t.local_id) || '')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q));
    el.querySelector('#tr-body').innerHTML = vis.map((f) => `<tr data-t="${f.t.id}"><td class="l">${esc(capital(f.t.nombre))}</td><td class="l">${esc(f.t.dni)}</td><td class="l">${esc(capital(f.t.centro || ''))}</td><td class="l">${esc(locs.get(f.t.local_id) || '—')}</td><td>${f.n}</td><td class="l" data-v="${f.ult ? f.ult.replace(/-/g, '') : ''}">${mesTxt(f.ult)}</td><td data-v="${f.com}">${eur(f.com)}</td><td>${f.sust || ''}</td></tr>`).join('')
      || '<tr><td class="l" colspan="8"><div class="empty">Nadie coincide con la búsqueda.</div></td></tr>';
    el.querySelector('#tr-n').textContent = vis.length === filas.length ? `${filas.length} trabajadores` : `${vis.length} de ${filas.length} trabajadores`;
    el.querySelectorAll('tr[data-t]').forEach((tr) => tr.onclick = () => { F.sel = +tr.dataset.t; renderLista(el, sid, C); el.scrollTop = 0; });
  };
  el.innerHTML = `<div class="page">${C.headHtml('Trabajadores', 'Ficha de cada trabajador con sus nóminas. Hoy: Provalliance Canarias, 2026. Solo lo ves tú.', '<button class="btn" id="tr-carga">Cargar nóminas</button>')}
    ${T.length ? `<div class="tr-k"><div><div class="t">Trabajadores</div><div class="v">${nf(T.length, 0)}</div></div><div><div class="t">Nóminas</div><div class="v">${nf(fin.length, 0)}</div></div><div><div class="t">Comisiones en nómina</div><div class="v">${eur(totCom)}</div></div><div><div class="t">Sustituidas por un correo posterior</div><div class="v">${nf(N.length - fin.length, 0)}</div></div></div>
    <div class="tr-bar"><input class="input" id="tr-q" placeholder="Buscar por nombre, DNI o salón…" value="${esc(F.q || '')}" style="min-width:280px"><span class="sub" id="tr-n"></span></div>
    <div class="tr-wrap"><table class="tr-t"><thead><tr><th class="l">Trabajador</th><th class="l">DNI</th><th class="l">Centro en la nómina</th><th class="l">Salón</th><th>Nóminas</th><th class="l">Última</th><th>Comisiones 2026</th><th>Sustituidas</th></tr></thead><tbody id="tr-body"></tbody></table></div>`
    : '<div class="card"><div class="empty">Aún no hay nóminas cargadas. Pulsa «Cargar nóminas» y elige la carpeta «por-trabajador».</div></div>'}
  </div>`;
  C.bindMenu?.(el);
  el.querySelector('#tr-carga').onclick = () => { location.hash = 'nominascarga-' + sid; };
  if (!T.length) return;
  el.querySelector('#tr-q').oninput = (e) => { F.q = e.target.value; pinta(); };
  pinta();
}

function renderFicha(el, sid, t, ns, locs, cm = []) {
  const F = C.S.trF;
  const fin = ns.filter((n) => n.estado === 'final').sort((a, b) => b.mes.localeCompare(a.mes) || b.correo.localeCompare(a.correo));
  const old = ns.filter((n) => n.estado !== 'final');
  const com = fin.reduce((s, n) => s + (+n.comision || 0), 0);
  const liq = fin.reduce((s, n) => s + (+n.liquido || 0), 0);
  const concTxt = (n) => (n.conceptos || []).map((c) => `${esc(capital(c.concepto))} ${eur(c.importe)}`).join(' · ');
  const fila = (n, cls) => `<tr class="${cls}"><td class="l" data-v="${n.mes.replace(/-/g, '')}">${mesTxt(n.mes)}${cls ? ' · sustituida' : ''}</td><td data-v="${n.liquido ?? ''}">${eur(n.liquido)}</td><td data-v="${n.comision ?? ''}">${n.comision ? eur(n.comision) : '—'}</td><td class="l">${concTxt(n) || ''}</td><td class="l">${esc(capital(n.centro || ''))}</td><td class="l">${fecha(n.correo)}</td><td><button class="tr-open" data-n="${n.id}">Ver nómina</button></td></tr>`;
  const rows = [];
  for (const n of fin) { rows.push(fila(n, '')); old.filter((o) => o.mes === n.mes).sort((a, b) => b.correo.localeCompare(a.correo)).forEach((o) => rows.push(fila(o, 'old'))); }
  el.innerHTML = `<div class="page">${C.headHtml(capital(t.nombre), `DNI ${esc(t.dni)} · ${esc(capital(t.centro || ''))}${locs.get(t.local_id) ? ' · ' + esc(locs.get(t.local_id)) : ''}`, '<button class="btn" id="tr-back">‹ Volver</button>')}
    <div class="tr-k"><div><div class="t">Nóminas 2026</div><div class="v">${fin.length}</div></div><div><div class="t">Líquido cobrado</div><div class="v">${eur(liq)}</div></div><div><div class="t">Comisiones en nómina</div><div class="v">${eur(com)}</div></div></div>
    ${comisionesHtml(t, fin, cm)}
    <h3 style="margin:18px 0 8px">Nóminas</h3>
    <div class="tr-wrap"><table class="tr-t" data-nosort><thead><tr><th class="l">Mes</th><th>Líquido</th><th>Comisión</th><th class="l">Conceptos de comisión</th><th class="l">Centro</th><th class="l">Correo de RRHH</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
    <p class="sub" style="margin-top:10px">Si RRHH mandó una nómina corregida en un correo posterior, manda la última; la anterior se queda debajo como «sustituida». Cada vez que se abre una nómina queda registrado.</p>
  </div>`;
  C.bindMenu?.(el);
  el.querySelector('#tr-back').onclick = () => { F.sel = null; renderLista(el, sid, C); };
  const st = nominasStorage(C.sb);
  el.querySelectorAll('.tr-open').forEach((b) => b.onclick = async () => {
    const w = window.open('', '_blank');
    try {
      const { data: ref, error } = await C.sb.rpc('nomina_abrir', { p_id: +b.dataset.n });
      if (error) throw error;
      const url = await st.url(ref);
      if (w) w.location.href = url; else location.href = url;
    } catch (e) { w?.close(); C.err(e); }
  });
}

/* ---------- comisiones: calculado frente a pagado ---------- */
// Desglose de la nómina: «Comisiones e incentivos» = servicios, «Comisiones» = producto,
// «Comisión servicios» = fijo de responsable de salón (100 o 50 €), «Comisiones manager» aparte.
function desglose(n) {
  const o = { servicios: 0, productos: 0, fijo: 0, otros: 0 };
  for (const c of (n?.conceptos || [])) {
    const k = String(c.concepto).toUpperCase();
    if (/INCENTIVOS/.test(k)) o.servicios += +c.importe || 0;
    else if (/SERVICIOS|MANAGER/.test(k)) o.fijo += +c.importe || 0;
    else if (/^COMISIONES$/.test(k)) o.productos += +c.importe || 0;
    else o.otros += +c.importe || 0;
  }
  return o;
}
const mesSig = (m) => { const y = +m.slice(0, 4), mm = +m.slice(5, 7); return mm === 12 ? `${y + 1}-01-01` : `${y}-${String(mm + 1).padStart(2, '0')}-01`; };
function comisionesHtml(t, fin, cm) {
  const cod = (t.codigos_tpv || []).map((c) => `${esc(c.codigo)} · ${esc(capital(c.nombre))}`).join(', ');
  const sis = t.sistema ? (SISTEMAS[t.sistema] || t.sistema) + (t.sistema_param?.producto_pct ? ` · producto al ${nf(t.sistema_param.producto_pct * 100, 0)} %` : '') : 'Sin sistema asignado todavía';
  const porMes = new Map(fin.map((n) => [n.mes, n]));
  // Lo calculado con su tabla es la comisión teórica. Lo que la nómina paga de más o de menos es un
  // ajuste de dirección (acuerdo personal, premio, sanción por un servicio devuelto…): se enseña aparte.
  const cuenta = { sin: 0, mas: 0, menos: 0, eMas: 0, eMenos: 0 };
  const difTd = (v) => v == null ? '<td data-v="">—</td>' : `<td data-v="${v}" class="${Math.abs(v) <= 5 ? '' : v > 0 ? 'tr-mas' : 'tr-menos'}">${Math.abs(v) <= 5 ? '—' : (v > 0 ? '+' : '') + eur(v)}</td>`;
  const filas = cm.slice().sort((a, b) => b.mes.localeCompare(a.mes)).map((c) => {
    const r = calcular(c.variante, +c.servicios, +c.productos, c.mes.slice(0, 7));
    const nom = porMes.get(mesSig(c.mes)); const d = nom ? desglose(nom) : null;
    const cs = r.servicios + r.bono;
    const pag = d ? d.servicios + d.productos : null;
    const dif = pag == null ? null : pag - r.total;
    const dS = d ? d.servicios - cs : null, dP = d ? d.productos - r.productos : null;
    if (dif != null) { if (Math.abs(dif) <= 5) cuenta.sin++; else if (dif > 0) { cuenta.mas++; cuenta.eMas += dif; } else { cuenta.menos++; cuenta.eMenos += dif; } }
    const tipo = dif == null ? '' : Math.abs(dif) <= 5 ? '<span class="pg-ok">Según tabla</span>' : dif > 0 ? '<span class="tr-mas">Ajuste a favor</span>' : (pag <= 0.005 && r.total > 0 ? '<span class="tr-menos">Sin comisión (¿sanción?)</span>' : '<span class="tr-menos">Ajuste en contra</span>');
    return `<tr><td class="l" data-v="${c.mes.replace(/-/g, '')}">${mesTxt(c.mes)}</td><td data-v="${c.servicios}">${eur(+c.servicios)}</td><td data-v="${c.productos}">${eur(+c.productos)}</td><td class="l">${esc(VARIANTES[c.variante] || c.variante || '')}</td>
      <td data-v="${cs}">${eur(cs)}</td><td data-v="${r.productos}">${eur(r.productos)}</td><td data-v="${r.total}"><b>${eur(r.total)}</b></td>
      ${difTd(dS)}${difTd(dP)}<td data-v="${dif ?? ''}" class="${dif == null || Math.abs(dif) <= 5 ? '' : dif > 0 ? 'tr-mas' : 'tr-menos'}"><b>${dif == null ? '—' : Math.abs(dif) <= 5 ? '0' : (dif > 0 ? '+' : '') + eur(dif)}</b></td>
      <td data-v="${pag ?? ''}"><b>${pag == null ? 'sin nómina' : eur(pag)}</b></td><td data-v="${d?.fijo ?? ''}">${d && d.fijo ? eur(d.fijo) : '—'}</td><td class="l">${tipo}</td></tr>`;
  });
  const n = cuenta.sin + cuenta.mas + cuenta.menos;
  const resumen = n ? ` · <b>${cuenta.sin} de ${n} meses según tabla</b>${cuenta.mas ? ` · ${cuenta.mas} con ajuste a favor (<span class="tr-mas">+${eur(cuenta.eMas)}</span>)` : ''}${cuenta.menos ? ` · ${cuenta.menos} con ajuste en contra (<span class="tr-menos">${eur(cuenta.eMenos)}</span>)` : ''}` : '';
  return `<h3 style="margin:6px 0 8px">Comisiones: calculado con su tabla y diferencia pagada</h3>
    <p class="sub" style="margin:0 0 8px"><b>Sistema:</b> ${esc(sis)}${cod ? ` · <b>Código en Dunasoft:</b> ${cod}` : ''}${resumen}</p>
    ${cm.length ? `<div class="tr-wrap"><table class="tr-t"><thead><tr><th class="l">Mes de venta</th><th>Servicios</th><th>Productos</th><th class="l">Cálculo</th><th>Com. servicios</th><th>Com. producto</th><th>Calculado</th><th>Diferencia servicios</th><th>Diferencia producto</th><th>Diferencia</th><th>Pagado en nómina</th><th>Fijo responsable</th><th class="l">Tipo</th></tr></thead><tbody>${filas.join('')}</tbody></table></div>
    <p class="sub" style="margin-top:6px">Calculado = lo que sale de su tabla con las ventas sin IGIC de Dunasoft («Comisión por empleado»). Diferencia = lo que la nómina del mes siguiente paga de más (ajuste a favor: acuerdo, premio) o de menos (ajuste en contra: por ejemplo, sanción por un servicio devuelto). Hasta 5 € se da por cuadrado. El fijo de responsable de salón va aparte y no entra en la tabla.</p>` : '<div class="card"><div class="empty">Aún no hay ventas cargadas para calcular sus comisiones.</div></div>'}`;
}

/* ---------- carga ---------- */
function parseCSV(txt) {
  const rows = []; let row = [], cur = '', q = false;
  txt = txt.replace(/^\uFEFF/, '');
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ';') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const [h, ...rest] = rows;
  return rest.filter((r) => r.length > 1).map((r) => Object.fromEntries(h.map((k, i) => [k.trim(), r[i] ?? ''])));
}
const num = (s) => { const v = String(s || '').trim(); return v ? Number(v.replace(/\./g, '').replace(',', '.')) : null; };
const sumLiq = (s) => String(s || '').split('+').map(num).filter((v) => v != null).reduce((a, b) => a + b, 0);

function filasDelIndice(csv, files) {
  const porRuta = new Map();
  for (const f of files) {
    const p = (f.webkitRelativePath || f.name).split('/');
    const i = p.indexOf('por-trabajador');
    porRuta.set((i >= 0 ? p.slice(i + 1) : p.slice(1)).join('/').normalize('NFC'), f);
  }
  const out = []; const falta = [];
  for (const r of csv) {
    const file = porRuta.get(String(r['Archivo']).normalize('NFC'));
    if (!file) { falta.push(r['Archivo']); continue; }
    const [dd, mm] = String(r['Correo']).split('-');
    const conceptos = String(r['Comisión en nómina'] || '').split(/\s*[|;]\s*/).filter(Boolean).map((c) => { const m = c.match(/^(.*)\s([\d.]+,\d\d)$/); return m ? { concepto: m[1].trim(), importe: num(m[2]) } : null; }).filter(Boolean);
    const centro = (r['Centro'] || '').trim();
    out.push({
      dni: r['DNI'] || r['Trabajador'], nombre: r['Trabajador'], cif: 'B56676919',
      mes: r['Mes'] + '-01', correo: `2026-${mm}-${dd}`, estado: r['Versión'] === 'final' ? 'final' : 'sustituida',
      liquido: sumLiq(r['Líquido']), comision: conceptos.length ? conceptos.reduce((s, c) => s + c.importe, 0) : null, conceptos,
      centro, local_id: CENTRO_LOCAL[centro.normalize('NFC')] || null, origen: r['Origen'], file,
    });
  }
  return { out, falta };
}

export async function renderCarga(el, sid, ctx) {
  C = ctx || C; css();
  if (!isAdmin()) { el.innerHTML = `<div class="page">${C.headHtml('Carga de nóminas', '')}<div class="card"><div class="empty">Solo el administrador carga nóminas.</div></div></div>`; return; }
  el.innerHTML = `<div class="page">${C.headHtml('Carga de nóminas', 'Elige la carpeta «por-trabajador» (Descargas › nominas-canarias-2026): una carpeta por trabajador, un PDF por mes y el índice.', '<button class="btn" id="tr-ver">Ver trabajadores</button>')}
    <label class="tr-drop"><input type="file" id="tr-dir" webkitdirectory directory multiple hidden><b>Elegir la carpeta «por-trabajador»</b><br><span class="sub">Se suben los PDF a un almacén privado (solo tú) y se guarda cada nómina en la ficha de su trabajador. Si vuelves a cargar, se actualiza sin duplicar.</span></label>
    <div id="tr-prev" style="margin-top:14px"></div>
    <label class="tr-drop" style="margin-top:14px"><input type="file" id="tr-com" accept=".json" hidden><b>Cargar la comprobación de comisiones</b><br><span class="sub">Archivo comisiones-canarias-2026.json (ventas de Dunasoft por estilista y mes, variante de cálculo y lo pagado).</span></label>
    <div id="tr-com-msg" style="margin-top:10px"></div>
  </div>`;
  C.bindMenu?.(el);
  el.querySelector('#tr-ver').onclick = () => { location.hash = 'trabajadores-' + sid; };
  el.querySelector('#tr-com').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const msg = el.querySelector('#tr-com-msg'); msg.innerHTML = '<div class="card"><div class="empty">Cargando…</div></div>';
    try {
      const p = JSON.parse(await f.text());
      const { data, error } = await C.sb.rpc('trabajador_comisiones_cargar', { p });
      if (error) throw error;
      msg.innerHTML = `<div class="card"><h3>Cargado</h3><p>${nf(data.filas, 0)} meses de comisión de ${nf(data.trabajadores, 0)} trabajadores. Míralo en la ficha de cada uno.</p></div>`;
    } catch (err) { msg.innerHTML = ''; C.err(err); }
  };
  el.querySelector('#tr-dir').onchange = async (e) => {
    const files = [...e.target.files];
    const prev = el.querySelector('#tr-prev');
    const idx = files.find((f) => /^indice-nominas.*\.csv$/i.test(f.name));
    if (!idx) { prev.innerHTML = '<div class="card"><div class="empty">En esa carpeta no está el índice (indice-nominas-canarias-2026.csv). Elige la carpeta «por-trabajador».</div></div>'; return; }
    const { out, falta } = filasDelIndice(parseCSV(await idx.text()), files.filter((f) => /\.pdf$/i.test(f.name)));
    const nT = new Set(out.map((r) => r.dni)).size;
    prev.innerHTML = `<div class="card"><h3>${nf(out.length, 0)} nóminas de ${nf(nT, 0)} trabajadores</h3><p>${out.filter((r) => r.estado === 'final').length} finales y ${out.filter((r) => r.estado !== 'final').length} sustituidas.${falta.length ? ` <span class="pg-bad">Faltan ${falta.length} PDF del índice.</span>` : ''}</p><button class="btn primary" id="tr-go">Subir y cargar</button><div class="tr-prog"><i id="tr-bar"></i></div><div class="sub" id="tr-msg"></div></div>`;
    prev.querySelector('#tr-go').onclick = async () => {
      const go = prev.querySelector('#tr-go'); go.disabled = true; go.textContent = 'Subiendo…';
      const bar = prev.querySelector('#tr-bar'), msg = prev.querySelector('#tr-msg');
      const st = nominasStorage(C.sb); let hechos = 0; const errores = [];
      const cola = [...out];
      const trabajador = async () => {
        while (cola.length) {
          const r = cola.shift();
          try { r.archivo_ref = await st.upload(EMPRESA(), r.dni, `${r.mes.slice(0, 7)}-correo-${r.correo}.pdf`, r.file); }
          catch (err) { errores.push(r.nombre + ' ' + r.mes + ': ' + (err.message || err)); }
          hechos++; bar.style.width = (hechos / out.length * 90) + '%'; msg.textContent = `Subidos ${hechos} de ${out.length}…`;
        }
      };
      await Promise.all(Array.from({ length: 6 }, trabajador));
      const ok = out.filter((r) => r.archivo_ref).map(({ file, ...r }) => r);
      let n = 0;
      for (let i = 0; i < ok.length; i += 300) {
        const { data, error } = await C.sb.rpc('nominas_cargar', { p: { fuente: 'correo_rrhh_canarias_2026', filas: ok.slice(i, i + 300) } });
        if (error) { C.err(error); go.textContent = 'Error al guardar'; return; }
        n += data.nominas; bar.style.width = (90 + (i + 300) / ok.length * 10) + '%';
      }
      bar.style.width = '100%';
      msg.innerHTML = `Hecho: ${nf(n, 0)} nóminas guardadas.${errores.length ? ` <span class="pg-bad">${errores.length} no se pudieron subir:</span><br>${errores.slice(0, 10).map(esc).join('<br>')}` : ''}`;
      go.textContent = 'Ver trabajadores'; go.disabled = false; go.onclick = () => { location.hash = 'trabajadores-' + sid; };
    };
  };
}
