/* Synqalia · Trabajadores de salones propios y sus nóminas
   - Salones propios › Trabajadores: lista de trabajadores (de momento, los de Provalliance Canarias) con su ficha:
     nómina de cada mes (líquido y comisión) y las versiones que un correo posterior de RRHH sustituyó.
   - Cargas › Carga de nóminas: Jaime elige la carpeta «por-trabajador» (una carpeta por trabajador, un PDF por mes,
     más indice-nominas-canarias-2026.csv). Los PDF se suben al bucket privado «nominas» con storage.js y las filas
     se guardan con nominas_cargar().
   Datos personales: solo el administrador (RLS + reglas del bucket). Cada apertura pasa por nomina_abrir(), que
   deja constancia en el registro de auditoría, y se abre con un enlace firmado que caduca en 2 minutos.
   Más adelante cada trabajador verá solo las suyas desde su app. */
import { nominasStorage } from './storage.js?v=20261224sil';
import { calcular, calcularSistema, VARIANTES, MODOS, VAC_DEF } from './comisiones.js?v=6';
import { prevision, hastaDeCarga } from './comisiones-mes.js?v=3';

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
  .tr-card { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:14px; margin-bottom:8px; }
  .tr-card h3 { margin:0 0 8px; } .tr-card-h { display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; }
  .tr-chips { display:flex; flex-wrap:wrap; gap:6px; margin:8px 0; }
  .tr-chip { border:1px solid var(--line); background:var(--panel); border-radius:10px; padding:6px 10px; font:inherit; font-size:12.5px; cursor:pointer; text-align:left; }
  .tr-chip.on { border-color:#2563eb; background:#eff6ff; }
  .pn-bar { display:flex; flex-wrap:wrap; gap:10px; align-items:flex-end; margin:4px 0 8px; }
  .pn-bar label { display:flex; flex-direction:column; gap:3px; font-size:11px; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); font-weight:700; }
  .pn-bar select { font:inherit; font-size:13px; text-transform:none; letter-spacing:0; font-weight:400; color:var(--ink,inherit); border:1px solid var(--line); border-radius:9px; padding:6px 8px; background:var(--panel); max-width:280px; }
  .pn-bar label.pn-chk { flex-direction:row; align-items:center; gap:6px; text-transform:none; letter-spacing:0; font-weight:400; font-size:13px; padding-bottom:7px; }
  .pn-est { margin:0 0 8px; font-size:13px; }
  .pn-k { grid-template-columns:repeat(auto-fill,minmax(160px,1fr)); gap:6px; margin-bottom:8px; } .pn-k > div { padding:5px 8px; } .pn-k .t { font-size:10px; } .pn-k .v { font-size:14px; margin-top:1px; }
  .pn-soc { margin:0 0 10px; } .pn-soc summary { cursor:pointer; font-weight:700; margin:4px 0 6px; }
  table.pn-t td, table.pn-t th { padding:3px 5px; font-size:12px; line-height:1.25; } table.pn-t th { font-size:10px; white-space:normal; max-width:72px; vertical-align:bottom; letter-spacing:0; }
  .pn-wrap { max-height:calc(100vh - 150px); overflow:auto; }
  .pn-wrap table.pn-t thead th { position:sticky; top:0; z-index:2; }
  .pn-wrap table.pn-t tfoot td { position:sticky; bottom:0; z-index:2; }
  .pn-wrap table.pn-t td.pn-nom, .pn-wrap table.pn-t th:first-child { position:sticky; left:0; z-index:1; background:var(--panel); }
  .pn-wrap table.pn-t thead th:first-child { z-index:3; background:var(--soft); }
  td.pn-nom { max-width:190px; overflow:hidden; text-overflow:ellipsis; } table.pn-t td { vertical-align:top; }
  table.pn-t tfoot td { background:var(--soft); border-top:2px solid var(--line); }
  .pn-s { font-size:11.5px; color:var(--muted); font-weight:400; } .pn-sal { max-width:120px; overflow:hidden; text-overflow:ellipsis; }
  .pn-n { white-space:nowrap !important; max-width:160px; overflow:hidden; text-overflow:ellipsis; font-size:12px; color:var(--muted); }
  .pn-mk { border:1px solid var(--line); background:var(--panel); border-radius:6px; font-size:11px; padding:0 5px; cursor:pointer; margin-left:4px; }
  .tr-form { display:grid; grid-template-columns:repeat(auto-fill,minmax(220px,1fr)); gap:10px; }
  .tr-form label { display:flex; flex-direction:column; gap:4px; font-size:12px; color:var(--muted); }
  .tr-est { font-size:11.5px; padding:2px 8px; border-radius:20px; background:var(--soft); }
  .tr-est.verificado { background:#e7f6ec; color:#1f7a3d; } .tr-est.parcial { background:#fff6e0; color:#8a5a00; } .tr-est.pendiente { background:#fdecec; color:#b42318; }
  .tr-sis-pick { margin-top:10px; }
  .tr-k { display:grid; grid-template-columns:repeat(auto-fill,minmax(170px,1fr)); gap:10px; margin-bottom:10px; }
  .tr-k > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:9px 12px; }
  .tr-k .t { font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; }
  .tr-k .v { font-size:20px; font-weight:800; margin-top:4px; }
  .tr-bar { display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:8px; }
  .tr-drop { display:block; border:2px dashed var(--line); border-radius:12px; padding:22px; text-align:center; cursor:pointer; background:var(--panel); }
  .tr-prog { height:8px; background:var(--soft); border-radius:6px; overflow:hidden; margin:10px 0; } .tr-prog > i { display:block; height:100%; background:#2563eb; width:0; }
  .tr-t tr.sel td { background:var(--soft); }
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
  let T, N, L, CM, SIS, INC, INCI, VAR, VER, A3;
  try {
    [T, N, L, CM, SIS, INC, INCI, VAR, A3, VER] = await Promise.all([
      todas(() => C.sb.from('trabajadores').select('id,dni,nombre,empresa_cif,codigos_a3,centro,local_id,sistema,sistema_param,sistema_id,codigos_tpv').eq('company_id', EMPRESA()).order('nombre')),
      todas(() => C.sb.from('trabajador_nominas').select('id,trabajador_id,mes,correo,estado,liquido,comision,conceptos,lineas,centro,origen').eq('company_id', EMPRESA()).order('mes')),
      C.sb.from('locales').select('id,nombre').eq('company_id', EMPRESA()).eq('propio', true).limit(5000),
      todas(() => C.sb.from('trabajador_comision_mes').select('trabajador_id,mes,servicios,productos,variante,calculado,pagado,marcas').eq('company_id', EMPRESA()).order('mes')),
      todas(() => C.sb.from('comision_sistemas').select('id,codigo,nombre,ambito,descripcion,estado,params,activo,basado_en,updated_at,updated_by').eq('company_id', EMPRESA()).order('codigo')),
      todas(() => C.sb.from('trabajador_incentivos').select('id,trabajador_id,concepto,importe,desde,hasta,motivo').eq('company_id', EMPRESA()).order('desde')),
      todas(() => C.sb.from('trabajador_incidencias').select('id,trabajador_id,mes,tipo,desde,hasta,dias,importe,descripcion,nomina_estado,nomina_nota,revisado_por,revisado_at,created_by,created_at').eq('company_id', EMPRESA()).order('mes')),
      todas(() => C.sb.from('trabajador_variables_rrhh').select('mes,empresa_cif,nombre_archivo,codigo_a3,nombre_a3,trabajador_id,concepto,importe').eq('company_id', EMPRESA()).order('codigo_a3')),
      todas(() => C.sb.from('a3_plantillas').select('empresa_cif,nombre_archivo,empresa_codigo,empresa_nombre,a1_prefijo,a1_sufijo,conceptos,anchos,seleccion').eq('company_id', EMPRESA()).order('nombre_archivo')),
      todas(() => C.sb.from('trabajador_comision_verif').select('trabajador_id,mes,estado,nota,por,updated_at').eq('company_id', EMPRESA())),
    ]);
  } catch (e) { C.err(e); return; }
  const locs = new Map((L.data || []).map((l) => [l.id, l.nombre]));
  const porT = new Map();
  for (const n of N) { if (!porT.has(n.trabajador_id)) porT.set(n.trabajador_id, []); porT.get(n.trabajador_id).push(n); }
  const F = (C.S.trF ||= {});
  const D = { T, SIS, sisPorId: new Map(SIS.map((x) => [x.id, x])), INC, INCI, VAR, VER, A3, refrescar: () => renderLista(el, sid, C) };
  if (F.vista === 'sis') {
    if (F.sis === 'nuevo' || SIS.some((x) => x.id === F.sis)) return renderSistema(el, sid, D, F.sis === 'nuevo' ? null : D.sisPorId.get(F.sis));
    return renderSistemas(el, sid, D);
  }
  if (F.vista === 'pre') return renderPrenomina(el, sid, D, { porT, CM, locs });
  if (F.sel && T.some((t) => t.id === F.sel)) return renderFicha(el, sid, T.find((t) => t.id === F.sel), porT.get(F.sel) || [], locs, CM.filter((c) => c.trabajador_id === F.sel), D);

  const fin = N.filter((n) => n.estado === 'final');
  const totCom = fin.reduce((s, n) => s + (+n.comision || 0), 0);
  const filas = T.map((t) => {
    const ns = (porT.get(t.id) || []).filter((n) => n.estado === 'final');
    const chk = comprobarNominas(t, ns, CM.filter((c) => c.trabajador_id === t.id), D);
    return { t, n: ns.length, ult: ns.length ? ns[ns.length - 1].mes : null, com: ns.reduce((s, n) => s + (+n.comision || 0), 0), sust: (porT.get(t.id) || []).length - ns.length,
      pend: [...chk.values()].filter((c) => !c.ok).length, inci: D.INCI.filter((i) => i.trabajador_id === t.id).length };
  });
  const pinta = () => {
    const q = (F.q || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const vis = filas.filter((f) => !q || (f.t.nombre + ' ' + f.t.dni + ' ' + (f.t.centro || '') + ' ' + (locs.get(f.t.local_id) || '')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q));
    el.querySelector('#tr-body').innerHTML = vis.map((f) => `<tr data-t="${f.t.id}"><td class="l">${esc(capital(f.t.nombre))}</td><td class="l">${esc(f.t.dni)}</td><td class="l">${esc(capital(f.t.centro || ''))}</td><td class="l">${esc(locs.get(f.t.local_id) || '—')}</td><td>${f.n}</td><td class="l" data-v="${f.ult ? f.ult.replace(/-/g, '') : ''}">${mesTxt(f.ult)}</td><td data-v="${f.com}">${eur(f.com)}</td><td>${f.sust || ''}</td><td class="l">${esc(D.sisPorId.get(f.t.sistema_id)?.codigo || '—')}</td><td>${f.inci || ''}</td><td data-v="${f.pend}" class="${f.pend ? 'tr-menos' : ''}">${f.pend ? f.pend : f.n ? '<span class="pg-ok">OK</span>' : ''}</td></tr>`).join('')
      || '<tr><td class="l" colspan="11"><div class="empty">Nadie coincide con la búsqueda.</div></td></tr>';
    el.querySelector('#tr-n').textContent = vis.length === filas.length ? `${filas.length} trabajadores` : `${vis.length} de ${filas.length} trabajadores`;
    el.querySelectorAll('tr[data-t]').forEach((tr) => tr.onclick = () => { F.sel = +tr.dataset.t; renderLista(el, sid, C); el.scrollTop = 0; });
  };
  el.innerHTML = `<div class="page">${C.headHtml('Trabajadores', 'Ficha de cada trabajador con sus nóminas. Hoy: Provalliance Canarias, 2026. Solo lo ves tú.', '<button class="btn" id="tr-pre">Comisiones</button> <button class="btn" id="tr-sis">Sistemas de comisión</button> <button class="btn" id="tr-irpf">Nóminas para IRPF (Zottelo)</button> <button class="btn" id="tr-carga">Cargar nóminas</button>')}
    ${T.length ? `<div class="tr-k"><div><div class="t">Trabajadores</div><div class="v">${nf(T.length, 0)}</div></div><div><div class="t">Nóminas</div><div class="v">${nf(fin.length, 0)}</div></div><div><div class="t">Comisiones en nómina</div><div class="v">${eur(totCom)}</div></div><div><div class="t">Sustituidas por un correo posterior</div><div class="v">${nf(N.length - fin.length, 0)}</div></div></div>
    <div class="tr-bar"><input class="input" id="tr-q" placeholder="Buscar por nombre, DNI o salón…" value="${esc(F.q || '')}" style="min-width:280px"><span class="sub" id="tr-n"></span></div>
    <div class="tr-wrap"><table class="tr-t"><thead><tr><th class="l">Trabajador</th><th class="l">DNI</th><th class="l">Centro en la nómina</th><th class="l">Salón</th><th>Nóminas</th><th class="l">Última</th><th>Comisiones 2026</th><th>Sustituidas</th><th class="l">Sistema</th><th>Incidencias</th><th>Nóminas por confirmar</th></tr></thead><tbody id="tr-body"></tbody></table></div>`
    : '<div class="card"><div class="empty">Aún no hay nóminas cargadas. Pulsa «Cargar nóminas» y elige la carpeta «por-trabajador».</div></div>'}
  </div>`;
  C.bindMenu?.(el);
  el.querySelector('#tr-carga').onclick = () => { location.hash = 'nominascarga-' + sid; };
  el.querySelector('#tr-irpf').onclick = async () => { try { await (await import('./nominas-irpf.js?v=20261224sil')).descargar(T, N, C); } catch (e) { C.err(e); } };
  el.querySelector('#tr-sis').onclick = () => { F.vista = 'sis'; F.sis = null; renderLista(el, sid, C); };
  el.querySelector('#tr-pre').onclick = () => { F.vista = 'pre'; renderLista(el, sid, C); };
  if (!T.length) return;
  el.querySelector('#tr-q').oninput = (e) => { F.q = e.target.value; pinta(); };
  pinta();
}

function renderFicha(el, sid, t, ns, locs, cm = [], D) {
  const F = C.S.trF;
  const fin = ns.filter((n) => n.estado === 'final').sort((a, b) => b.mes.localeCompare(a.mes) || b.correo.localeCompare(a.correo));
  const old = ns.filter((n) => n.estado !== 'final');
  const com = fin.reduce((s, n) => s + (+n.comision || 0), 0);
  const liq = fin.reduce((s, n) => s + (+n.liquido || 0), 0);
  const concTxt = (n) => (n.conceptos || []).map((c) => `${esc(capital(c.concepto))} ${eur(c.importe)}`).join(' · ');
  const chk = comprobarNominas(t, fin, cm, D);
  const chkTd = (n, cls) => { if (cls) return '<td class="l"></td>'; const c = chk.get(n.mes); return `<td class="l">${!c ? '' : c.ok ? '<span class="pg-ok">Comprobada OK</span>' : `<span class="tr-menos">Pendiente de confirmar</span><br><span class="sub">${c.motivos.map(esc).join(' · ')}</span>`}</td>`; };
  const fila = (n, cls) => `<tr class="${cls}"><td class="l" data-v="${n.mes.replace(/-/g, '')}">${mesTxt(n.mes)}${cls ? ' · sustituida' : ''}</td><td data-v="${n.liquido ?? ''}">${eur(n.liquido)}</td><td data-v="${n.comision ?? ''}">${n.comision ? eur(n.comision) : '—'}</td><td class="l">${concTxt(n) || ''}</td><td class="l">${esc(lineasTxt(n))}</td><td class="l">${esc(capital(n.centro || ''))}</td><td class="l">${fecha(n.correo)}</td>${chkTd(n, cls)}<td><button class="tr-open" data-n="${n.id}">Ver nómina</button></td></tr>`;
  const rows = [];
  for (const n of fin) { rows.push(fila(n, '')); old.filter((o) => o.mes === n.mes).sort((a, b) => b.correo.localeCompare(a.correo)).forEach((o) => rows.push(fila(o, 'old'))); }
  el.innerHTML = `<div class="page">${C.headHtml(capital(t.nombre), `DNI ${esc(t.dni)} · ${esc(capital(t.centro || ''))}${locs.get(t.local_id) ? ' · ' + esc(locs.get(t.local_id)) : ''}`, `<button class="btn" id="tr-back">‹ ${F.volver ? 'Volver al dashboard' : 'Volver'}</button>`)}
    <div class="tr-k"><div><div class="t">Nóminas 2026</div><div class="v">${fin.length}</div></div><div><div class="t">Líquido cobrado</div><div class="v">${eur(liq)}</div></div><div><div class="t">Comisiones en nómina</div><div class="v">${eur(com)}</div></div></div>
    ${sistemaHtml(t, D)}
    <div id="tr-mes"></div>
    ${incentivosHtml(t, D)}
    ${incidenciasHtml(t, fin, cm, D)}
    ${comisionesHtml(t, fin, cm, D)}
    <h3 style="margin:18px 0 8px">Nóminas</h3>
    <div class="tr-wrap"><table class="tr-t" data-nosort><thead><tr><th class="l">Mes</th><th>Líquido</th><th>Comisión</th><th class="l">Conceptos de comisión</th><th class="l">Bajas y otras líneas</th><th class="l">Centro</th><th class="l">Correo de RRHH</th><th class="l">Comprobación</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
    <p class="sub" style="margin-top:10px">Si RRHH mandó una nómina corregida en un correo posterior, manda la última; la anterior se queda debajo como «sustituida». Cada vez que se abre una nómina queda registrado.</p>
  </div>`;
  C.bindMenu?.(el);
  el.querySelector('#tr-back').onclick = () => { F.sel = null; if (F.volver) { const h = F.volver; F.volver = null; location.hash = h; return; } renderLista(el, sid, C); };
  bindSistemaTrabajador(el, sid, t, D);
  mesEnCurso(el.querySelector('#tr-mes'), t, D);
  bindIncentivos(el, t, D);
  bindIncidencias(el, t, D);
  const st = nominasStorage(C.sb);
  el.querySelectorAll('.tr-open').forEach((b) => b.onclick = async () => {
    const w = window.open('', '_blank');
    try {
      const { data: ref, error } = await C.sb.rpc('nomina_abrir', { p_id: +b.dataset.n });
      if (error) throw error;
      const url = st.ver(ref);
      if (w) w.location.href = url; else location.href = url;
    } catch (e) { w?.close(); C.err(e); }
  });
}

/* ---------- mes en curso: generado hasta hoy y previsión ---------- */
// Prof_id del Dashboard de cada código de TPV: Dunasoft «dn-centro-código», Maxneo el id del profesional.
const profIds = (t) => (t.codigos_tpv || []).map((c) => (c.centro === 'maxneo' ? String(c.codigo) : `dn-${c.centro}-${c.codigo}`));
async function mesEnCurso(box, t, D) {
  if (!box) return;
  const sis = D.sisPorId.get(t.sistema_id); const ids = profIds(t);
  if (!ids.length) return;
  const mes = new Date().toLocaleDateString('sv-SE').slice(0, 7);
  const [{ data: st, error }, { data: cg }] = await Promise.all([
    C.sb.from('equipo_prof_mes').select('prof_id,servicios,productos,carga_id').eq('company_id', EMPRESA()).eq('mes', mes + '-01').in('prof_id', ids),
    C.sb.from('equipo_cargas').select('id,fuente,hasta,created_at').eq('company_id', EMPRESA()).order('created_at', { ascending: false }).limit(20),
  ]);
  if (error) { box.innerHTML = ''; return; }
  const serv = (st || []).reduce((x, r) => x + (+r.servicios || 0), 0), prod = (st || []).reduce((x, r) => x + (+r.productos || 0), 0);
  const cargas = new Map((cg || []).map((c) => [c.id, c]));
  const hastas = (st || []).map((r) => hastaDeCarga(cargas.get(r.carga_id))).filter(Boolean).sort();
  const hasta = hastas[0] || new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const tit = `<h3>${MESES[+mes.slice(5, 7) - 1]} ${mes.slice(0, 4)}: lo que lleva y lo que puede cobrar</h3>`;
  if (!sis) { box.innerHTML = `<div class="tr-card">${tit}<p class="sub">Lleva ${eur(serv)} de servicios y ${eur(prod)} de producto (sin impuestos). Sin sistema de comisión comprobado: no se calcula.</p></div>`; return; }
  const r = prevision(sis.params, serv, prod, { mes, hasta, inci: D.INCI.filter((i) => i.trabajador_id === t.id) });
  const g = r.generado, p = r.prevision;
  const k = (a, v, b) => `<div><div class="t">${a}</div><div class="v">${v}</div>${b ? `<div class="sub">${b}</div>` : ''}</div>`;
  const vacTxt = r.vacaciones.total ? ` · ${r.vacaciones.total} días de vacaciones anotados${r.variante ? ` (hoja de ${r.variante === 'vac1' ? '1 semana' : '2 semanas'})` : ''}` : '';
  const sig = r.siguiente && r.diasQuedan ? `Para subir al <b>${nf(r.siguiente.pct, 1)} %</b>${r.siguiente.bono ? ` (+${eur(r.siguiente.bono)})` : ''} le faltan <b>${eur(r.siguiente.faltan)}</b> de servicios sobre su ritmo: <b>${eur(r.siguiente.faltan / r.diasQuedan)}</b> más al día.` : '';
  box.innerHTML = `<div class="tr-card">${tit}
    <p class="sub" style="margin:0 0 8px">Ventas sin impuestos hasta el ${fecha(hasta)} · ${r.diasHechos} de ${r.diasMes} días laborables (lunes a sábado sin festivos)${vacTxt}. Si sigue a su ritmo por día durante los ${r.diasQuedan} días que quedan:</p>
    <div class="tr-k">${k('Servicios hasta hoy', eur(serv), `${eur(r.ritmo.servicios)} por día`)}${k('Producto hasta hoy', eur(prod), `${eur(r.ritmo.productos)} por día`)}
      ${k('Comisión generada hoy', eur(g.total), `servicios ${eur(g.servicios + g.bono)} · producto ${eur(g.productos)}`)}
      ${k('Previsión fin de mes', eur(p.total), `servicios ${eur(p.servicios + p.bono)} · producto ${eur(p.productos)}`)}
      ${k('Venta prevista', eur(r.servEst), `servicios · producto ${eur(r.prodEst)}`)}</div>
    ${sig ? `<p style="margin:4px 0 0">${sig}</p>` : ''}
    <p class="sub" style="margin-top:6px">Generada hoy = su sistema aplicado a lo que lleva, como si el mes acabara hoy. Sin incentivos ni incidencias. No sabemos qué días libra: el ritmo es por día laborable del salón. Si tiene vacaciones, anótalas como incidencia y la previsión las descuenta.</p></div>`;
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
const incDelMes = (inc, tid, mes) => inc.filter((i) => i.trabajador_id === tid && i.desde.slice(0, 7) <= mes && (!i.hasta || i.hasta.slice(0, 7) >= mes));
function comisionesHtml(t, fin, cm, D) {
  const cod = (t.codigos_tpv || []).map((c) => `${esc(c.codigo)} · ${esc(capital(c.nombre))}`).join(', ');
  const sis = D.sisPorId.get(t.sistema_id);
  const porMes = new Map(fin.map((n) => [n.mes, n]));
  // Calculado = su sistema (tabla maestra) + sus incentivos vigentes ese mes. Lo que la nómina paga de más o de menos
  // es un ajuste de dirección (acuerdo, premio, sanción por un servicio devuelto…): se enseña aparte.
  const cuenta = { sin: 0, mas: 0, menos: 0, eMas: 0, eMenos: 0 };
  const difTd = (v) => v == null ? '<td data-v="">—</td>' : `<td data-v="${v}" class="${Math.abs(v) <= 5 ? '' : v > 0 ? 'tr-mas' : 'tr-menos'}">${Math.abs(v) <= 5 ? '—' : (v > 0 ? '+' : '') + eur(v)}</td>`;
  const filas = cm.slice().sort((a, b) => b.mes.localeCompare(a.mes)).map((c) => {
    const mes = c.mes.slice(0, 7);
    const r = sis ? calcularSistema(sis.params, +c.servicios, +c.productos, { mes, variante: c.variante, marcas: c.marcas }) : calcular(c.variante, +c.servicios, +c.productos, mes);
    const inc = incDelMes(D.INC, t.id, mes).reduce((x, i) => x + +i.importe, 0);
    const ajI = ajusteIncidencias(D.INCI, t.id, mes);
    const nom = porMes.get(mesSig(c.mes)); const d = nom ? desglose(nom) : null;
    const cs = r.servicios + r.bono, calc = r.total + inc + ajI;
    const pag = d ? d.servicios + d.productos + d.fijo : null;
    const dif = pag == null ? null : pag - calc;
    const dS = d ? d.servicios - cs - ajI : null, dP = d ? d.productos - r.productos : null, dI = d ? d.fijo - inc : null;
    if (dif != null) { if (Math.abs(dif) <= 5) cuenta.sin++; else if (dif > 0) { cuenta.mas++; cuenta.eMas += dif; } else { cuenta.menos++; cuenta.eMenos += dif; } }
    const tipo = dif == null ? '' : Math.abs(dif) <= 5 ? '<span class="pg-ok">Según su sistema</span>' : dif > 0 ? '<span class="tr-mas">Ajuste a favor</span>' : (pag <= 0.005 && calc > 0 ? '<span class="tr-menos">Sin comisión (¿sanción?)</span>' : '<span class="tr-menos">Ajuste en contra</span>');
    const vac = c.variante === 'vac1' || c.variante === 'vac2' ? ` <span class="sub">(${esc(VARIANTES[c.variante])})</span>` : c.variante === 'producto10' ? ' <span class="sub">(producto al 10 %)</span>' : '';
    return `<tr><td class="l" data-v="${c.mes.replace(/-/g, '')}">${mesTxt(c.mes)}${vac}</td><td data-v="${c.servicios}">${eur(+c.servicios)}</td><td data-v="${c.productos}">${eur(+c.productos)}</td>
      <td data-v="${cs}">${eur(cs)}</td><td data-v="${r.productos}">${eur(r.productos)}</td><td data-v="${inc}">${inc ? eur(inc) : '—'}</td><td data-v="${ajI}">${ajI ? eur(ajI) : '—'}</td><td data-v="${calc}"><b>${eur(calc)}</b></td>
      ${difTd(dS)}${difTd(dP)}${difTd(dI)}<td data-v="${dif ?? ''}" class="${dif == null || Math.abs(dif) <= 5 ? '' : dif > 0 ? 'tr-mas' : 'tr-menos'}"><b>${dif == null ? '—' : Math.abs(dif) <= 5 ? '0' : (dif > 0 ? '+' : '') + eur(dif)}</b></td>
      <td data-v="${pag ?? ''}"><b>${pag == null ? 'sin nómina' : eur(pag)}</b></td><td class="l">${tipo}</td></tr>`;
  });
  const n = cuenta.sin + cuenta.mas + cuenta.menos;
  const resumen = n ? `<b>${cuenta.sin} de ${n} meses según su sistema</b>${cuenta.mas ? ` · ${cuenta.mas} con ajuste a favor (<span class="tr-mas">+${eur(cuenta.eMas)}</span>)` : ''}${cuenta.menos ? ` · ${cuenta.menos} con ajuste en contra (<span class="tr-menos">${eur(cuenta.eMenos)}</span>)` : ''}` : '';
  return `<h3 style="margin:18px 0 8px">Comisiones: calculado y diferencia pagada</h3>
    <p class="sub" style="margin:0 0 8px">${cod ? `<b>Código en Dunasoft:</b> ${cod} · ` : ''}${resumen}</p>
    ${cm.length ? `<div class="tr-wrap"><table class="tr-t"><thead><tr><th class="l">Mes de venta</th><th>Servicios</th><th>Productos</th><th>Com. servicios</th><th>Com. producto</th><th>Incentivos</th><th>Incidencias</th><th>Calculado</th><th>Dif. servicios</th><th>Dif. producto</th><th>Dif. incentivos</th><th>Diferencia</th><th>Pagado en nómina</th><th class="l">Tipo</th></tr></thead><tbody>${filas.join('')}</tbody></table></div>
    <p class="sub" style="margin-top:6px">Calculado = su sistema con las ventas sin impuesto del mes + sus incentivos vigentes + los descuentos o abonos anotados como incidencia ese mes. Se paga en la nómina del mes siguiente («comisiones e incentivos», «comisiones» y el fijo de «comisión servicios»). Diferencia = lo que la nómina paga de más (ajuste a favor) o de menos (ajuste en contra, por ejemplo una sanción). Hasta 5 € se da por cuadrado.</p>` : '<div class="card"><div class="empty">Aún no hay ventas cargadas para calcular sus comisiones.</div></div>'}`;
}

/* ---------- sistema del trabajador e incentivos ---------- */
const ESTADO = { verificado: 'Comprobado con nóminas', parcial: 'Comprobado en parte', pendiente: 'Falta la tabla vigente' };
const estadoPill = (e) => `<span class="tr-est ${e}">${ESTADO[e] || e}</span>`;
function sistemaHtml(t, D) {
  const s = D.sisPorId.get(t.sistema_id);
  const F = C.S.trF;
  const lista = F.cambiaSis ? `<div class="tr-sis-pick"><input class="input" id="tr-sis-q" placeholder="Buscar sistema…" value="${esc(F.sisQ || '')}" style="min-width:240px">
      <div class="tr-chips" id="tr-sis-chips"></div><button class="btn" id="tr-sis-cancel">Cancelar</button></div>` : '';
  return `<div class="tr-card"><div class="tr-card-h"><h3>Sistema de comisión</h3><div><button class="btn" id="tr-sis-cambia">${s ? 'Cambiar' : 'Asignar'}</button>${s ? ` <button class="btn" id="tr-sis-ver">Ver ficha del sistema</button>` : ''}</div></div>
    ${s ? `<p style="margin:4px 0"><b>${esc(s.codigo)} · ${esc(s.nombre)}</b> ${estadoPill(s.estado)}</p><p class="sub" style="margin:0">${esc(s.descripcion || '')}</p>` : '<p class="sub">Sin sistema asignado todavía.</p>'}
    ${lista}</div>`;
}
function bindSistemaTrabajador(el, sid, t, D) {
  const F = C.S.trF;
  el.querySelector('#tr-sis-cambia').onclick = () => { F.cambiaSis = !F.cambiaSis; D.refrescar(); };
  el.querySelector('#tr-sis-ver')?.addEventListener('click', () => { F.vista = 'sis'; F.sis = t.sistema_id; F.volverA = t.id; D.refrescar(); });
  if (!F.cambiaSis) return;
  el.querySelector('#tr-sis-cancel').onclick = () => { F.cambiaSis = false; D.refrescar(); };
  const pinta = () => {
    const q = (F.sisQ || '').toLowerCase();
    el.querySelector('#tr-sis-chips').innerHTML = D.SIS.filter((x) => x.activo && (!q || (x.codigo + ' ' + x.nombre + ' ' + (x.ambito || '')).toLowerCase().includes(q)))
      .map((x) => `<button class="tr-chip ${x.id === t.sistema_id ? 'on' : ''}" data-s="${x.id}"><b>${esc(x.codigo)}</b> ${esc(x.nombre)}<br><span class="sub">${esc(x.ambito || '')}</span></button>`).join('')
      + (t.sistema_id ? '<button class="tr-chip" data-s="">Quitar el sistema</button>' : '');
    el.querySelectorAll('#tr-sis-chips [data-s]').forEach((b) => b.onclick = async () => {
      const { error } = await C.sb.rpc('trabajador_sistema_asignar', { p_trabajador: t.id, p_sistema: b.dataset.s ? +b.dataset.s : null });
      if (error) return C.err(error);
      F.cambiaSis = false; C.toast?.('Sistema guardado'); D.refrescar();
    });
  };
  el.querySelector('#tr-sis-q').oninput = (e) => { F.sisQ = e.target.value; pinta(); };
  pinta();
}
function incentivosHtml(t, D) {
  const hoy = new Date().toISOString().slice(0, 7);
  const lst = D.INC.filter((i) => i.trabajador_id === t.id).sort((a, b) => b.desde.localeCompare(a.desde));
  const F = C.S.trF; const ed = F.incEd;
  const v = ed && ed !== 'nuevo' ? lst.find((i) => i.id === ed) : null;
  const form = ed ? `<div class="tr-form">
      <label>Concepto<input class="input" id="ti-c" value="${esc(v?.concepto || '')}" placeholder="Responsable de salón, acuerdo personal…"></label>
      <label>Importe al mes (€)<input class="input" id="ti-i" type="number" step="0.01" value="${v ? v.importe : ''}"></label>
      <label>Desde (mes de venta)<input class="input" id="ti-d" type="month" value="${v ? v.desde.slice(0, 7) : hoy}"></label>
      <label>Hasta (vacío = sin fecha)<input class="input" id="ti-h" type="month" value="${v?.hasta ? v.hasta.slice(0, 7) : ''}"></label>
      <label style="grid-column:1/-1">Motivo<input class="input" id="ti-m" value="${esc(v?.motivo || '')}"></label>
      <div style="grid-column:1/-1;display:flex;gap:8px"><button class="btn primary" id="ti-ok">Guardar</button><button class="btn" id="ti-no">Cancelar</button>${v ? '<button class="btn" id="ti-del">Borrar</button>' : ''}</div></div>` : '';
  const filas = lst.map((i) => {
    const vig = i.desde.slice(0, 7) <= hoy && (!i.hasta || i.hasta.slice(0, 7) >= hoy);
    return `<tr data-i="${i.id}"><td class="l">${esc(i.concepto)}</td><td data-v="${i.importe}">${eur(+i.importe)}</td><td class="l" data-v="${i.desde.replace(/-/g, '')}">${mesTxt(i.desde)}</td><td class="l" data-v="${(i.hasta || '9999').replace(/-/g, '')}">${i.hasta ? mesTxt(i.hasta) : 'Sin fecha'}</td><td class="l">${vig ? '<span class="pg-ok">Vigente</span>' : i.desde.slice(0, 7) > hoy ? 'Empieza más adelante' : '<span class="sub">Vencido</span>'}</td><td class="l">${esc(i.motivo || '')}</td></tr>`;
  }).join('');
  return `<div class="tr-card"><div class="tr-card-h"><h3>Incentivos y acuerdos</h3><button class="btn" id="ti-nuevo">Añadir incentivo</button></div>
    <p class="sub" style="margin:0 0 8px">Se suman a lo que da su sistema en cada mes de venta dentro de sus fechas. Si tiene fecha de fin, deja de calcularse el mes siguiente.</p>
    ${form}${lst.length ? `<div class="tr-wrap"><table class="tr-t"><thead><tr><th class="l">Concepto</th><th>Importe al mes</th><th class="l">Desde</th><th class="l">Hasta</th><th class="l">Estado</th><th class="l">Motivo</th></tr></thead><tbody>${filas}</tbody></table></div>` : (ed ? '' : '<p class="sub">Sin incentivos.</p>')}</div>`;
}
function bindIncentivos(el, t, D) {
  const F = C.S.trF;
  el.querySelector('#ti-nuevo').onclick = () => { F.incEd = 'nuevo'; D.refrescar(); };
  el.querySelectorAll('tr[data-i]').forEach((tr) => tr.onclick = () => { F.incEd = +tr.dataset.i; D.refrescar(); });
  if (!F.incEd) return;
  const val = (id) => el.querySelector(id).value.trim();
  const guarda = async (extra = {}) => {
    const p = { id: F.incEd === 'nuevo' ? null : F.incEd, trabajador_id: t.id, concepto: val('#ti-c'), importe: +val('#ti-i'), desde: val('#ti-d') + '-01', hasta: val('#ti-h') ? val('#ti-h') + '-01' : null, motivo: val('#ti-m'), ...extra };
    if (!extra.borrar && (!p.concepto || !isFinite(p.importe) || !val('#ti-d'))) return C.toast?.('Pon concepto, importe y desde');
    if (!extra.borrar && p.hasta && p.hasta < p.desde) return C.toast?.('«Hasta» no puede ser antes que «desde»');
    const { error } = await C.sb.rpc('trabajador_incentivo_guardar', { p });
    if (error) return C.err(error);
    F.incEd = null; D.refrescar();
  };
  el.querySelector('#ti-ok').onclick = () => guarda();
  el.querySelector('#ti-no').onclick = () => { F.incEd = null; D.refrescar(); };
  el.querySelector('#ti-del')?.addEventListener('click', () => guarda({ borrar: true }));
}

/* ---------- incidencias del mes y comprobación de la nómina ---------- */
// La supervisora anota a lo largo del mes lo que RRHH tiene que saber para la nómina (bajas, vacaciones, permisos,
// descuentos por un trabajo mal hecho, premios…). Si no se anota nada, no hay nada que contar. Van en la prenómina
// con las comisiones e incentivos, y cuando llega la nómina se comprueba sola que RRHH las ha recogido.
const TIPOS = { baja: 'Baja (IT)', vacaciones: 'Vacaciones', permiso: 'Permiso o ausencia', descuento: 'Descuento', abono: 'Abono o premio', horas_extra: 'Horas extra', otro: 'Otra' };
const COD_BAJA = [450, 451, 452, 455];           // prestación a cargo de la empresa, enfermedad, accidente, complemento ILT
const COD_VAC = [252, 274];                       // promedio de comisiones / promedio de vacaciones
const COD_ABONO = [93, 126, 167, 190, 229];       // gratificaciones, diferencias, atrasos
const COD_DESC = [798];                           // diferencia mes anterior (descuento)
const mesAnt = (m) => { const y = +m.slice(0, 4), mm = +m.slice(5, 7); return mm === 1 ? `${y - 1}-12-01` : `${y}-${String(mm - 1).padStart(2, '0')}-01`; };
const lin = (n, cods) => (n?.lineas || []).filter((l) => cods.includes(l.cod));
const diasBaja = (n) => lin(n, [451, 452]).reduce((s, l) => s + (+l.cuantia || 0), 0);
// Resumen de las líneas de la nómina que no son sueldo ni comisión: bajas, vacaciones, gratificaciones, descuentos.
function lineasTxt(n) {
  const r = [];
  const db = diasBaja(n); if (db) r.push(`Baja ${nf(db, 0)} días`);
  if (lin(n, COD_VAC).length) r.push('Promedio de vacaciones');
  for (const l of lin(n, [...COD_ABONO, ...COD_DESC, 703, 708, 791])) r.push(`${capital(l.concepto)} ${eur(l.devengo ?? -l.deduccion)}`);
  return r.join(' · ');
}
// Descuentos y abonos anotados para un mes de venta: se suman a lo que su sistema da ese mes.
const ajusteIncidencias = (inci, tid, mes) => inci.filter((i) => i.trabajador_id === tid && i.mes.slice(0, 7) === mes && i.importe != null && (i.tipo === 'descuento' || i.tipo === 'abono'))
  .reduce((s, i) => s + +i.importe, 0);

// ¿Está recogida la incidencia en la nómina? Devuelve {estado: ok | falta | espera | manual, txt}.
function comprobarIncidencia(i, porMes, difCom) {
  if (i.nomina_estado === 'reflejada') return { estado: 'ok', txt: 'Confirmada a mano' };
  if (i.nomina_estado === 'no_reflejada') return { estado: 'falta', txt: 'No la recogió RRHH (marcado a mano)' };
  const n0 = porMes.get(i.mes), n1 = porMes.get(mesSig(i.mes));
  if (i.tipo === 'baja') {
    if (!n0 && !n1) return { estado: 'espera', txt: 'Falta la nómina' };
    const d = diasBaja(n0) + diasBaja(n1);
    if (!d && !lin(n0, COD_BAJA).length && !lin(n1, COD_BAJA).length) return { estado: 'falta', txt: 'La nómina no trae la baja' };
    if (i.dias && Math.abs(d - +i.dias) > 1) return { estado: 'falta', txt: `La nómina trae ${nf(d, 0)} días de baja y se anotaron ${nf(+i.dias, 0)}` };
    return { estado: 'ok', txt: `Baja de ${nf(d, 0)} días en la nómina` };
  }
  if (i.tipo === 'vacaciones') {
    if (lin(n0, COD_VAC).length || lin(n1, COD_VAC).length) return { estado: 'ok', txt: 'Promedio de vacaciones en la nómina' };
    return { estado: 'manual', txt: 'La nómina no suele mostrar las vacaciones: confírmalo tú' };
  }
  if ((i.tipo === 'descuento' || i.tipo === 'abono') && i.importe != null) {
    if (!n1) return { estado: 'espera', txt: 'Falta la nómina del mes siguiente' };
    const imp = +i.importe;
    const linea = [...lin(n0, i.tipo === 'abono' ? COD_ABONO : COD_DESC), ...lin(n1, i.tipo === 'abono' ? COD_ABONO : COD_DESC)]
      .find((l) => Math.abs(Math.abs(l.devengo ?? l.deduccion ?? 0) - Math.abs(imp)) <= 1);
    if (linea) return { estado: 'ok', txt: `En la nómina como «${capital(linea.concepto)}»` };
    if (difCom != null && Math.abs(difCom) <= 5) return { estado: 'ok', txt: 'Las comisiones pagadas ya lo recogen' };
    return { estado: 'falta', txt: difCom == null ? 'No se ve en la nómina' : `Las comisiones pagadas no lo recogen (diferencia ${eur(difCom)})` };
  }
  return { estado: 'manual', txt: 'Confírmalo tú con la nómina' };
}

// Comprobación de cada nómina: comisiones de su mes de venta (el anterior) según su sistema, incentivos e incidencias,
// y que las incidencias del mes estén recogidas. Devuelve Map(mes de la nómina → {ok, motivos}).
function difComision(t, cm, D, porMes, mesVenta) {
  const c = cm.find((x) => x.mes.slice(0, 7) === mesVenta); if (!c) return null;
  const sis = D.sisPorId.get(t.sistema_id);
  const r = sis ? calcularSistema(sis.params, +c.servicios, +c.productos, { mes: mesVenta, variante: c.variante, marcas: c.marcas }) : calcular(c.variante, +c.servicios, +c.productos, mesVenta);
  const calc = r.total + incDelMes(D.INC, t.id, mesVenta).reduce((x, i) => x + +i.importe, 0) + ajusteIncidencias(D.INCI, t.id, mesVenta);
  const nom = porMes.get(mesSig(c.mes)); if (!nom) return null;
  const d = desglose(nom);
  return d.servicios + d.productos + d.fijo - calc;
}
function comprobarNominas(t, fin, cm, D) {
  const porMes = new Map(fin.map((n) => [n.mes, n]));
  const inci = D.INCI.filter((i) => i.trabajador_id === t.id);
  const out = new Map();
  for (const n of fin) {
    const motivos = [];
    const dc = difComision(t, cm, D, porMes, mesAnt(n.mes).slice(0, 7));
    if (dc != null && Math.abs(dc) > 5) motivos.push(`Comisiones ${dc > 0 ? '+' : ''}${eur(dc)} frente a su sistema`);
    for (const i of inci.filter((x) => x.mes === n.mes || (x.mes === mesAnt(n.mes) && (x.tipo === 'descuento' || x.tipo === 'abono')))) {
      const c = comprobarIncidencia(i, porMes, i.mes === mesAnt(n.mes) ? dc : difComision(t, cm, D, porMes, i.mes.slice(0, 7)));
      if (c.estado !== 'ok') motivos.push(`${TIPOS[i.tipo]}: ${c.txt}`);
    }
    out.set(n.mes, { ok: !motivos.length, motivos });
  }
  return out;
}

function incidenciasHtml(t, fin, cm, D) {
  const F = C.S.trF; const ed = F.inciEd;
  const lst = D.INCI.filter((i) => i.trabajador_id === t.id).sort((a, b) => b.mes.localeCompare(a.mes) || b.id - a.id);
  const v = ed && ed !== 'nuevo' ? lst.find((i) => i.id === ed) : null;
  const tipo = F.inciTipo || v?.tipo || 'baja';
  const hoy = new Date().toISOString().slice(0, 7);
  const conImporte = tipo === 'descuento' || tipo === 'abono';
  const form = ed ? `<div class="tr-chips" id="tn-tipos">${Object.entries(TIPOS).map(([k, x]) => `<button class="tr-chip ${k === tipo ? 'on' : ''}" data-k="${k}">${x}</button>`).join('')}</div>
    <div class="tr-form">
      <label>Mes de la nómina<input class="input" id="tn-mes" type="month" value="${v ? v.mes.slice(0, 7) : hoy}"></label>
      <label>Desde (opcional)<input class="input" id="tn-d" type="date" value="${v?.desde || ''}"></label>
      <label>Hasta (opcional)<input class="input" id="tn-h" type="date" value="${v?.hasta || ''}"></label>
      <label>Días${tipo === 'baja' || tipo === 'vacaciones' || tipo === 'permiso' ? '' : ' (opcional)'}<input class="input" id="tn-dias" type="number" step="0.5" min="0" value="${v?.dias ?? ''}"></label>
      ${conImporte ? `<label>Importe (€) ${tipo === 'descuento' ? 'a descontar' : 'a abonar'}<input class="input" id="tn-imp" type="number" step="0.01" min="0" value="${v?.importe != null ? Math.abs(+v.importe) : ''}"></label>` : ''}
      <label style="grid-column:1/-1">Qué pasó<input class="input" id="tn-txt" value="${esc(v?.descripcion || '')}" placeholder="${tipo === 'descuento' ? 'Servicio de mechas repetido por queja de la clienta' : tipo === 'baja' ? 'Baja por enfermedad' : ''}"></label>
      <div style="grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" id="tn-ok">Guardar</button><button class="btn" id="tn-no">Cancelar</button>${v ? '<button class="btn" id="tn-del">Borrar</button>' : ''}</div></div>` : '';
  const porMes = new Map(fin.map((n) => [n.mes, n]));
  const filas = lst.map((i) => {
    const c = comprobarIncidencia(i, porMes, difComision(t, cm, D, porMes, i.mes.slice(0, 7)));
    const cls = c.estado === 'ok' ? 'pg-ok' : c.estado === 'falta' ? 'tr-menos' : 'sub';
    const fechas = i.desde ? `${fecha(i.desde)}${i.hasta ? ' – ' + fecha(i.hasta) : ''}` : '';
    const rev = isAdmin() && c.estado !== 'ok' && c.estado !== 'espera' ? ` <button class="tr-open" data-rev="${i.id}" data-e="reflejada">Está en la nómina</button> <button class="tr-open" data-rev="${i.id}" data-e="no_reflejada">No está</button>`
      : isAdmin() && i.nomina_estado !== 'pendiente' ? ` <button class="tr-open" data-rev="${i.id}" data-e="pendiente">Deshacer</button>` : '';
    return `<tr><td class="l" data-v="${i.mes.replace(/-/g, '')}">${mesTxt(i.mes)}</td><td class="l">${TIPOS[i.tipo]}</td><td class="l">${fechas}</td><td data-v="${i.dias ?? ''}">${i.dias != null ? nf(+i.dias, i.dias % 1 ? 1 : 0) : ''}</td>
      <td data-v="${i.importe ?? ''}" class="${i.importe < 0 ? 'tr-menos' : i.importe > 0 ? 'tr-mas' : ''}">${i.importe != null ? eur(+i.importe) : ''}</td><td class="l">${esc(i.descripcion || '')}</td>
      <td class="l"><span class="sub">${esc(i.created_by || '')}</span></td><td class="l"><span class="${cls}">${esc(c.txt)}</span>${rev}</td><td><button class="tr-open" data-ed="${i.id}">Editar</button></td></tr>`;
  }).join('');
  return `<div class="tr-card"><div class="tr-card-h"><h3>Incidencias del mes</h3><button class="btn" id="tn-nuevo">Anotar incidencia</button></div>
    <p class="sub" style="margin:0 0 8px">La supervisora anota aquí lo que RRHH debe tener en cuenta en la nómina: bajas, vacaciones, permisos, descuentos por un trabajo mal hecho, premios… Si no se anota nada, no hay nada que contar. Van en la prenómina, y cuando llega la nómina se comprueba sola si RRHH las ha recogido.</p>
    ${form}${lst.length ? `<div class="tr-wrap"><table class="tr-t"><thead><tr><th class="l">Mes</th><th class="l">Tipo</th><th class="l">Fechas</th><th>Días</th><th>Importe</th><th class="l">Qué pasó</th><th class="l">Anotada por</th><th class="l">En la nómina</th><th data-nosort></th></tr></thead><tbody>${filas}</tbody></table></div>` : (ed ? '' : '<p class="sub">Sin incidencias anotadas.</p>')}</div>`;
}
function bindIncidencias(el, t, D) {
  const F = C.S.trF;
  el.querySelector('#tn-nuevo').onclick = () => { F.inciEd = 'nuevo'; F.inciTipo = null; D.refrescar(); };
  el.querySelectorAll('[data-ed]').forEach((b) => b.onclick = () => { F.inciEd = +b.dataset.ed; F.inciTipo = null; D.refrescar(); });
  el.querySelectorAll('[data-rev]').forEach((b) => b.onclick = async () => {
    const { error } = await C.sb.rpc('trabajador_incidencia_revisar', { p_id: +b.dataset.rev, p_estado: b.dataset.e, p_nota: null });
    if (error) return C.err(error);
    D.refrescar();
  });
  if (!F.inciEd) return;
  const val = (id) => el.querySelector(id)?.value.trim() ?? '';
  // Cambiar de tipo conserva lo escrito.
  el.querySelectorAll('#tn-tipos [data-k]').forEach((b) => b.onclick = () => {
    const keep = { mes: val('#tn-mes'), d: val('#tn-d'), h: val('#tn-h'), dias: val('#tn-dias'), txt: val('#tn-txt') };
    F.inciTipo = b.dataset.k; D.refrescar();
    requestAnimationFrame(() => { const q = (id, x) => { const e = el.querySelector(id); if (e && x) e.value = x; }; q('#tn-mes', keep.mes); q('#tn-d', keep.d); q('#tn-h', keep.h); q('#tn-dias', keep.dias); q('#tn-txt', keep.txt); });
  });
  // Días a partir de las fechas, si no se han puesto.
  const autoDias = () => { const d = val('#tn-d'), h = val('#tn-h'), e = el.querySelector('#tn-dias'); if (d && h && e && !e.value && h >= d) e.value = Math.round((new Date(h) - new Date(d)) / 864e5) + 1; };
  el.querySelector('#tn-d').onchange = autoDias; el.querySelector('#tn-h').onchange = autoDias;
  const guarda = async (extra = {}) => {
    const v = F.inciEd === 'nuevo' ? null : D.INCI.find((i) => i.id === F.inciEd);
    const tipo = F.inciTipo || v?.tipo || 'baja';
    const imp = val('#tn-imp');
    const p = { id: v?.id ?? null, trabajador_id: t.id, mes: val('#tn-mes') + '-01', tipo, desde: val('#tn-d') || null, hasta: val('#tn-h') || null,
      dias: val('#tn-dias') || null, importe: imp === '' ? null : (tipo === 'descuento' ? -Math.abs(+imp) : Math.abs(+imp)), descripcion: val('#tn-txt'), ...extra };
    if (!extra.borrar) {
      if (!val('#tn-mes')) return C.toast?.('Pon el mes de la nómina');
      if (p.desde && p.hasta && p.hasta < p.desde) return C.toast?.('«Hasta» no puede ser antes que «desde»');
      if ((tipo === 'descuento' || tipo === 'abono') && (imp === '' || !isFinite(+imp))) return C.toast?.('Pon el importe');
      if (!p.descripcion && !p.dias && !p.desde) return C.toast?.('Cuenta qué pasó o pon las fechas');
    }
    const { error } = await C.sb.rpc('trabajador_incidencia_guardar', { p });
    if (error) return C.err(error);
    F.inciEd = null; F.inciTipo = null; D.refrescar();
  };
  el.querySelector('#tn-ok').onclick = () => guarda();
  el.querySelector('#tn-no').onclick = () => { F.inciEd = null; F.inciTipo = null; D.refrescar(); };
  el.querySelector('#tn-del')?.addEventListener('click', () => guarda({ borrar: true }));
}

/* ---------- prenómina para RRHH ----------
   Una fila por trabajador para la nómina del mes P: comisiones de las ventas del mes anterior según su sistema,
   incentivos vigentes, descuentos y abonos anotados para ese mes de venta, y las incidencias del mes P
   (bajas, vacaciones, permisos…). Es una propuesta: no se manda a nadie desde aquí. */
// Conceptos de nómina de comisión (código A3 de cada sociedad): servicios, producto y Total 2.
// 103 (THP) y 313 (JLD «ventas») son producto; 042 es la comisión de mánager y va aparte.
const CONC_SERV = new Set(['060', '035', '102', '181', '318', '245']);
const CONC_PROD = new Set(['066', '043', '103', '313']);
const CONC_TXT = { '060': 'comisión servicios', '035': 'comisiones', '066': 'comisión producto', '043': 'comisión producto', '245': 'Total 2', '067': 'fijo de responsable',
  '012': 'plus festivos', '061': 'prima', '062': 'prima recepción', '063': 'prima gestión', '064': 'comisión recepción', '065': 'comisión limpieza', '167': 'diferencia comisiones',
  '190': 'atrasos', '042': 'comisión de mánager', '023': 'domingos', '037': 'festivos', '126': 'diferencia', '044': 'disponibilidad', '074': 'prima', '057': 'plus transporte', '105': 'recepción', '114': 'prima recepción', '115': 'prima recepción', '116': 'prima gestión', '117': 'complemento temporal', '218': 'cuidado', '219': 'suplencia', '220': 'prima', '604': 'dietas', '611': 'kilometraje', '618': 'locomoción', '229': 'gratificación', '225': 'plus variable', '615': 'dietas', '616': 'kilometraje', '617': 'locomoción', '791': 'anticipo', '244': 'plus digital', '246': 'calzado' };
const conceptoTxt = (k) => CONC_TXT[k] || '';
// Sociedades (CIF de la nómina).
const SOCIEDADES = { B56676919: 'Provalliance Canarias', A08698151: 'ISUC (Llongueras y OMC)', B83167437: 'THP (LL y FP Madrid-Barcelona)', B63261135: 'JLD Salons',
  A15145659: 'Loida', B65169997: 'Peldom', B65181521: 'B65181521', B20443883: 'B20443883' };
const socTxt = (cif) => (cif ? SOCIEDADES[cif] || cif : 'Sin sociedad');
const VER_CLS = { ok: 'pg-ok', dif: 'tr-menos', pend: 'tr-menos', sin: 'sub', na: 'sub' };

function filasPrenomina(D, X, nomMes) {
  const venta = mesAnt(nomMes).slice(0, 7);
  const v3 = mesAnt(mesAnt(venta + '-01')).slice(0, 7);
  // En plantilla del salón: con ventas en los 3 meses hasta el de venta (aunque este mes vendan 0).
  const activos = new Set(X.CM.filter((x) => x.mes.slice(0, 7) >= v3 && x.mes.slice(0, 7) <= venta && (+x.servicios || +x.productos)).map((x) => x.trabajador_id));
  const out = [];
  for (const t of D.T) {
    const c = X.CM.find((x) => x.trabajador_id === t.id && x.mes.slice(0, 7) === venta);
    const incis = D.INCI.filter((i) => i.trabajador_id === t.id && (i.mes === nomMes || (i.mes.slice(0, 7) === venta && (i.tipo === 'descuento' || i.tipo === 'abono'))));
    const incs = incDelMes(D.INC, t.id, venta);
    const vr = (D.VAR || []).filter((v) => v.trabajador_id === t.id && v.mes === nomMes);
    if (!c && !incis.length && !incs.length && !vr.length && !activos.has(t.id)) continue;
    const sis = D.sisPorId.get(t.sistema_id);
    const r = c && sis ? calcularSistema(sis.params, +c.servicios, +c.productos, { mes: venta, variante: c.variante, marcas: c.marcas }) : null;
    const inc = incs.reduce((x, i) => x + +i.importe, 0);
    const ajI = ajusteIncidencias(D.INCI, t.id, venta);
    const avisos = [];
    if (!c) avisos.push(activos.has(t.id) ? 'Sin ventas este mes' : 'Sin ventas cargadas');
    else if (!sis) avisos.push('Sin sistema comprobado: comisión pendiente');
    if (c?.variante === 'vac1' || c?.variante === 'vac2') avisos.push(VARIANTES[c.variante]);
    const txtInci = incis.filter((i) => !(i.tipo === 'descuento' || i.tipo === 'abono')).map((i) =>
      `${TIPOS[i.tipo]}${i.dias != null ? ' ' + nf(+i.dias, i.dias % 1 ? 1 : 0) + ' días' : ''}${i.desde ? ` (${fecha(i.desde)}${i.hasta ? '–' + fecha(i.hasta) : ''})` : ''}${i.descripcion ? ': ' + i.descripcion : ''}`);
    const txtAj = incis.filter((i) => (i.tipo === 'descuento' || i.tipo === 'abono') && i.importe != null).map((i) => `${TIPOS[i.tipo]} ${eur(+i.importe)}${i.descripcion ? ': ' + i.descripcion : ''}`);
    const txtInc = incs.map((i) => `${i.concepto} ${eur(+i.importe)}`);
    const cs = r ? r.servicios + r.bono : null, cp = r ? r.productos : null;
    // Lo que RRHH ha puesto en su Excel de variables para la asesoría (por concepto de nómina).
    const rrS = vr.filter((v) => CONC_SERV.has(v.concepto)).reduce((x, v) => x + +v.importe, 0);
    const rrP = vr.filter((v) => CONC_PROD.has(v.concepto)).reduce((x, v) => x + +v.importe, 0);
    const otros = vr.filter((v) => !CONC_SERV.has(v.concepto) && !CONC_PROD.has(v.concepto)).map((v) => `${v.concepto} ${conceptoTxt(v.concepto)} ${eur(+v.importe)}`);
    const rr = vr.some((v) => CONC_SERV.has(v.concepto) || CONC_PROD.has(v.concepto)) ? rrS + rrP : (vr.length ? 0 : null);
    // Manda la sociedad del archivo de RRHH de ese mes (la ficha puede tener la de una nómina antigua).
    const empresa = vr[0]?.empresa_cif || t.empresa_cif || null;
    const hayArchivo = (D.VAR || []).some((v) => v.mes === nomMes && v.empresa_cif === empresa);
    const com = r ? cs + cp : null;
    // Se compara con lo que RRHH mete en los conceptos de comisión, que a veces incluye incentivos o pluses (p. ej. responsables).
    const extra = inc + ajI;
    const comp = r ? com + extra : null;
    const dS = r ? rrS - cs - extra : null, dP = r ? rrP - cp : null;
    const donde = () => {
      const p = [];
      if (Math.abs(dS) > 5) p.push(`servicios ${dS > 0 ? '+' : ''}${eur(dS)}${dS > 0 && Math.abs(dS - Math.round(dS / 50) * 50) < 0.01 ? ' (cifra redonda: ¿plus o incentivo?)' : ''}`);
      if (Math.abs(dP) > 5) p.push(`producto ${dP > 0 ? '+' : ''}${eur(dP)}`);
      return p.join(' · ');
    };
    const man = (D.VER || []).find((v) => v.trabajador_id === t.id && v.mes === nomMes);
    let ver;
    if (man?.estado === 'verificado') ver = { k: 'ok', txt: 'Verificado a mano', nota: man.nota, por: man.por };
    else if (!hayArchivo) ver = { k: 'sin', txt: 'Falta el archivo de RRHH' };
    else if (com == null && !rr) ver = { k: 'na', txt: 'Sin comisión' };
    else if (com == null) ver = { k: 'pend', txt: 'RRHH paga y no hay cálculo' };
    else if (Math.abs(comp - (rr || 0)) <= 5) ver = { k: 'ok', txt: extra ? 'Coincide (con incentivos)' : 'Coincide' };
    else ver = { k: 'dif', txt: `RRHH ${eur((rr || 0) - comp)}`, nota: donde() };
    if (man?.estado === 'revisar') ver = { ...ver, k: ver.k === 'ok' ? 'dif' : ver.k, txt: ver.txt + ' · a revisar', nota: man.nota, por: man.por };
    out.push({ t, empresa, salon: X.locs.get(t.local_id) || capital(t.centro || '') || '—', sis: sis?.codigo || '', serv: c ? +c.servicios : null, prod: c ? +c.productos : null,
      cs, cp, inc, ajI, total: r ? cs + cp + inc + ajI : (inc + ajI) || null, pendiente: !!c && !sis, incid: txtInci, ajustes: txtAj, incentivos: txtInc, avisos,
      com, rr, rrS, rrP, otros, ver, manual: man?.estado || null, c, r, sis, vr, dS, dP, extra });
  }
  return out.sort((a, b) => a.salon.localeCompare(b.salon, 'es') || a.t.nombre.localeCompare(b.t.nombre, 'es'));
}

const mesCorto = (m) => (m ? MESES[+m.slice(5, 7) - 1].slice(0, 3).toLowerCase() + '.' : '');
function renderPrenomina(el, sid, D, X) {
  const F = C.S.trF;
  // Meses de nómina posibles: el siguiente a cada mes con ventas cargadas.
  const meses = [...new Set(X.CM.map((c) => mesSig(c.mes)))].sort().reverse().slice(0, 6);
  // Por defecto, la última nómina cuyo mes de venta ya está cerrado (hoy: comisión de noviembre, nómina de diciembre).
  const hoyMes = new Date().toISOString().slice(0, 7);
  if (!F.preMes || !meses.includes(F.preMes)) F.preMes = meses.find((m) => mesAnt(m).slice(0, 7) < hoyMes) || meses[0];
  const todasF = F.preMes ? filasPrenomina(D, X, F.preMes) : [];
  const socs = [...new Set(todasF.map((f) => f.empresa || ''))].sort((a, b) => socTxt(a).localeCompare(socTxt(b), 'es'));
  if (F.preSoc != null && !socs.includes(F.preSoc)) F.preSoc = null;
  const filas = todasF.filter((f) => F.preSoc == null || (f.empresa || '') === F.preSoc);
  const salones = [...new Set(filas.map((f) => f.salon))];
  if (F.preSalon && !salones.includes(F.preSalon)) F.preSalon = null;
  const venta = F.preMes ? mesAnt(F.preMes) : null;
  const vis = filas.filter((f) => (!F.preSalon || f.salon === F.preSalon) && (!F.preSolo || f.incid.length || f.ajustes.length || f.avisos.length)
    && (!F.preVer || f.ver.k === F.preVer));
  const cerrado = venta && venta.slice(0, 7) < new Date().toISOString().slice(0, 7);
  const nVer = (k, a = vis) => a.filter((f) => f.ver.k === k).length;
  const totRR = vis.reduce((s, f) => s + (f.rr || 0), 0), totCom = vis.reduce((s, f) => s + (f.com || 0), 0);
  const socResumen = socs.map((cif) => { const a = todasF.filter((f) => (f.empresa || '') === cif); return { cif, n: a.length, ok: nVer('ok', a), dif: nVer('dif', a) + nVer('pend', a), sin: nVer('sin', a),
    com: a.reduce((s, f) => s + (f.com || 0), 0), rr: a.reduce((s, f) => s + (f.rr || 0), 0) }; });
  const sum = (k) => vis.reduce((s, f) => s + (f[k] || 0), 0);
  const tot = { cs: sum('cs'), cp: sum('cp'), inc: sum('inc'), ajI: sum('ajI'), total: sum('total') };
  const nPend = vis.filter((f) => f.pendiente).length, nInci = vis.filter((f) => f.incid.length).length;
  const n2 = (v) => nf(v, 2);
  const td = (v, cero = '—') => `<td data-v="${v ?? ''}">${v == null ? '—' : v ? n2(v) : cero.replace(' €', '')}</td>`;
  const lista = (a, cls = '') => a.length ? `<span class="${cls}">${a.map(esc).join('<br>')}</span>` : '';
  const conSalon = !F.preSalon;
  const totV = { serv: sum('serv'), prod: sum('prod') };
  // Columna del Excel de RRHH (A3) donde va cada concepto, según el archivo de cada trabajador: D, E, F…
  const colDe = (f, k) => { const pl = (D.A3 || []).find((p) => p.nombre_archivo === f.vr[0]?.nombre_archivo && p.empresa_cif === f.vr[0]?.empresa_cif);
    const i = pl ? pl.conceptos.findIndex((c) => c.codigo === k) : -1; return i < 0 ? '' : String.fromCharCode(68 + i); };
  const colsTxt = (f, set) => [...new Set(f.vr.filter((v) => set.has(v.concepto)).map((v) => colDe(f, v.concepto)).filter(Boolean))].join(', ');
  // Conceptos de RRHH que no son comisión (incentivos, primas, pluses…): una columna por concepto.
  const otrosK = [...new Set(vis.flatMap((f) => f.vr.filter((v) => !CONC_SERV.has(v.concepto) && !CONC_PROD.has(v.concepto)).map((v) => v.concepto)))].sort();
  const TOL = 5;
  const celCom = (f, v, d, rrv, set) => {
    if (f.pendiente) return '<td class="l"><span class="tr-menos">Pendiente</span></td>';
    if (v == null) return `<td>${rrv ? `<span class="tr-menos pn-s">RRHH ${eur(rrv)}</span>` : '—'}</td>`;
    const ok = f.vr.length ? (Math.abs(d) <= TOL ? `<span class="pg-ok" title="${Math.abs(d) > 0.009 ? 'Diferencia ' + eur(d) : 'Igual que RRHH'}">✓</span>` : `<div class="tr-menos pn-s" title="RRHH pone ${eur(rrv)} en la columna ${colsTxt(f, set)} de su Excel">RRHH ${n2(rrv)}${colsTxt(f, set) ? ' · ' + colsTxt(f, set) : ''}</div>`) : '';
    return `<td data-v="${v}">${n2(v)} ${ok}</td>`;
  };
  const body = vis.map((f) => {
    const oc = (k) => { const x = f.vr.filter((v) => v.concepto === k).reduce((a, v) => a + +v.importe, 0); return `<td data-v="${x || ''}">${x ? `${n2(x)}<span class="pn-s"> ${colDe(f, k) || '?'}</span>` : ''}</td>`; };
    return `<tr data-t="${f.t.id}"><td class="l pn-nom" title="${esc(f.t.dni || '')}${f.sis ? ' · sistema ' + esc(f.sis) : ''}"><b>${esc(capital(f.t.nombre))}</b>${f.sis ? ` <span class="pn-s">${esc(f.sis)}</span>` : ''}</td>${conSalon ? `<td class="l pn-sal" title="${esc(f.salon)}">${esc(f.salon)}</td>` : ''}
    ${td(f.serv, '0,00 €')}${td(f.prod, '0,00 €')}${celCom(f, f.cs, f.dS, f.rrS, CONC_SERV)}${celCom(f, f.cp, f.dP, f.rrP, CONC_PROD)}
    <td data-v="${f.extra || ''}" class="${f.ajI < 0 ? 'tr-menos' : ''}">${f.extra ? n2(f.extra) : ''}</td>
    ${otrosK.map(oc).join('')}
    <td data-v="${f.ver.k}" class="l"><span class="${VER_CLS[f.ver.k]} pn-s">${f.ver.k === 'ok' ? 'OK' : esc(f.ver.k === 'dif' ? 'Revisar' : f.ver.txt)}</span> <button class="pn-mk" data-ver="${f.t.id}" data-est="${f.manual === 'verificado' ? '' : 'verificado'}" title="${f.manual === 'verificado' ? 'Quitar la marca' : 'Marcar como verificado'}">${f.manual === 'verificado' ? '✕' : '✓'}</button></td>
    <td class="l pn-n">${(() => { const n = [...f.avisos, ...f.incid, ...f.ajustes, ...f.incentivos]; return n.length ? `<span title="${esc(n.join('\n'))}" class="${f.avisos.length ? 'tr-menos' : ''}">${esc(n[0])}${n.length > 1 ? ` <b>+${n.length - 1}</b>` : ''}</span>` : ''; })()}</td></tr>`;
  }).join('') || `<tr><td class="l" colspan="${9 + otrosK.length}"><div class="empty">Nadie en este filtro.</div></td></tr>`;
  const sumK = (k) => vis.reduce((a, f) => a + f.vr.filter((v) => v.concepto === k).reduce((x, v) => x + +v.importe, 0), 0);
  const pie = vis.length ? `<tfoot><tr><td class="l"><b>Total · ${nf(vis.length, 0)}</b></td>${conSalon ? '<td></td>' : ''}<td><b>${n2(totV.serv)}</b></td><td><b>${n2(totV.prod)}</b></td><td><b>${n2(tot.cs)}</b></td><td><b>${n2(tot.cp)}</b></td><td><b>${n2(tot.inc + tot.ajI)}</b></td>${otrosK.map((k) => `<td><b>${n2(sumK(k))}</b></td>`).join('')}<td></td><td></td></tr></tfoot>` : '';
  const thead = `<tr><th class="l">Trabajador</th>${conSalon ? '<th class="l">Salón</th>' : ''}<th title="Servicios sin IVA ni IGIC (€)">Serv.<br>s/tax</th><th title="Productos sin IVA ni IGIC (€)">Prod.<br>s/tax</th><th title="Comisión de servicios de Silaquia; ✓ = igual que RRHH (±${TOL} €)">Com. serv.</th><th title="Comisión de producto de Silaquia; ✓ = igual que RRHH (±${TOL} €)">Com. prod.</th><th title="Incentivos, descuentos y abonos anotados en Silaquia">Incent.</th>${otrosK.map((k) => `<th title="Concepto ${k} del Excel de RRHH: ${esc(conceptoTxt(k))}. La letra junto al importe es su columna en ese Excel.">${k}<br>${esc(conceptoTxt(k))}</th>`).join('')}<th class="l">Estado</th><th class="l">Notas</th></tr>`;
  const opt = (v, t, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`;
  const nA3 = (cif) => (D.A3 || []).filter((p) => p.empresa_cif === cif).length;
  el.innerHTML = `<div class="page">${C.headHtml(F.preMes ? `Comisiones de ${mesTxt(venta).toLowerCase()} · nómina de ${mesTxt(F.preMes).toLowerCase()}` : 'Comisiones', 'Cálculo de Silaquia comparado con el archivo de variables de RRHH. Solo lo ves tú; no se envía a nadie desde aquí.', '<button class="btn" id="pn-csv">Descargar para Excel</button> <button class="btn" id="pn-back">‹ Volver</button>')}
    ${F.preMes ? `<div class="pn-bar">
      <label>Mes de las comisiones<select id="pn-mes">${meses.map((m) => opt(m, `${mesTxt(mesAnt(m))}${mesAnt(m).slice(0, 7) < hoyMes ? '' : ' (en curso)'} · nómina de ${mesTxt(m).toLowerCase()}`, F.preMes)).join('')}</select></label>
      <label>Sociedad<select id="pn-soc">${opt('*', 'Todas', F.preSoc == null ? '*' : '')}${socs.map((c) => opt(c, socTxt(c), F.preSoc)).join('')}</select></label>
      <label>Salón<select id="pn-sal">${opt('', `Todos (${salones.length})`, F.preSalon || '')}${[...salones].sort((x, y) => x.localeCompare(y, 'es')).map((x) => opt(x, x, F.preSalon)).join('')}</select></label>
      <label>Comparación con RRHH<select id="pn-ver">${opt('', 'Todos', F.preVer || '')}${[['ok', 'Coinciden'], ['dif', 'No coinciden'], ['pend', 'RRHH paga sin cálculo'], ['na', 'Sin comisión'], ['sin', 'Falta el archivo de RRHH']].map(([k, t]) => opt(k, `${t} (${nVer(k, filas)})`, F.preVer || '')).join('')}</select></label>
      <label class="pn-chk"><input type="checkbox" id="pn-solo" ${F.preSolo ? 'checked' : ''}> Solo con incidencias o avisos</label>
    </div>
    <p class="pn-est">${cerrado ? `<span class="pg-ok">Mes cerrado</span> Ventas de ${mesTxt(venta).toLowerCase()} completas: cálculo definitivo.` : `<span class="tr-menos">Mes en curso</span> Las ventas de ${mesTxt(venta).toLowerCase()} aún no están cerradas.`} <span class="sub">Ventas sin IVA ni IGIC. Salen todos los que vendieron en los últimos 3 meses, aunque este mes tengan 0.</span></p>
    <div class="tr-k pn-k"><div><div class="t">Trabajadores</div><div class="v">${nf(vis.length, 0)}</div></div><div><div class="t">Ventas servicios / productos</div><div class="v">${eur(totV.serv)} <span class="sub">/ ${eur(totV.prod)}</span></div></div><div><div class="t">Comisión servicios / producto</div><div class="v">${eur(tot.cs)} <span class="sub">/ ${eur(tot.cp)}</span></div></div><div><div class="t">Total Silaquia / RRHH</div><div class="v">${eur(totCom)} <span class="sub">/ ${eur(totRR)}</span></div></div><div><div class="t">Coinciden con RRHH</div><div class="v">${nf(nVer('ok'), 0)} <span class="sub">de ${nf(vis.length - nVer('sin') - nVer('na'), 0)}</span></div></div><div><div class="t">Sin sistema</div><div class="v ${nPend ? 'tr-menos' : ''}">${nf(nPend, 0)}</div></div></div>
    <details class="pn-soc" ${F.preSoc == null && !F.preSalon ? 'open' : ''}><summary>Por sociedad y Excel para la asesoría</summary>
    <div class="tr-wrap"><table class="tr-t"><thead><tr><th class="l">Sociedad</th><th>Trab.</th><th>Silaquia</th><th>RRHH</th><th>Diferencia</th><th>Coinciden</th><th>No coinciden</th><th class="l">Archivo RRHH</th><th class="l">Excel asesoría</th></tr></thead><tbody>
    ${socResumen.map((x) => `<tr data-soc="${esc(x.cif)}" class="${F.preSoc === x.cif ? 'sel' : ''}"><td class="l"><b>${esc(socTxt(x.cif))}</b></td><td>${nf(x.n, 0)}</td><td data-v="${x.com}">${eur(x.com)}</td><td data-v="${x.rr}">${x.sin === x.n ? '—' : eur(x.rr)}</td><td data-v="${x.com - x.rr}">${x.sin === x.n ? '—' : eur(x.com - x.rr)}</td><td><span class="pg-ok">${nf(x.ok, 0)}</span></td><td class="${x.dif ? 'tr-menos' : ''}">${nf(x.dif, 0)}</td><td class="l">${x.sin === x.n ? '<span class="sub">Falta</span>' : 'Cargado'}</td><td class="l">${nA3(x.cif) ? `<button class="tr-open" data-a3="${esc(x.cif)}">Descargar ${nA3(x.cif)} ${nA3(x.cif) === 1 ? 'archivo' : 'archivos'} + comparación</button>` : '<span class="sub">Sin formato</span>'}</td></tr>`).join('')}
    </tbody></table></div></details>
    <div class="tr-wrap pn-wrap"><table class="tr-t pn-t"><thead>${thead}</thead><tbody>${body}</tbody>${pie}</table></div>
    <p class="sub" style="margin-top:8px">Sin sistema comprobado la comisión queda «Pendiente»: no se calcula con una tabla supuesta. Pulsa un trabajador para abrir su ficha; ✓ lo marca como verificado a mano.</p>`
    : '<div class="card"><div class="empty">Aún no hay ventas cargadas para calcular comisiones.</div></div>'}
  </div>`;
  C.bindMenu?.(el);
  el.querySelector('#pn-back').onclick = () => { F.vista = null; D.refrescar(); };
  const on = (id, fn) => el.querySelector(id)?.addEventListener('change', (e) => { fn(e.target); D.refrescar(); });
  on('#pn-mes', (x) => { F.preMes = x.value; });
  on('#pn-soc', (x) => { F.preSoc = x.value === '*' ? null : x.value; F.preSalon = null; });
  on('#pn-sal', (x) => { F.preSalon = x.value || null; });
  on('#pn-ver', (x) => { F.preVer = x.value || null; });
  on('#pn-solo', (x) => { F.preSolo = x.checked; });
  el.querySelectorAll('[data-soc]').forEach((b) => b.onclick = () => { F.preSoc = b.dataset.soc === '*' || F.preSoc === b.dataset.soc && b.tagName === 'TR' ? null : b.dataset.soc; F.preSalon = null; D.refrescar(); });
  el.querySelectorAll('[data-a3]').forEach((b) => b.onclick = async (ev) => {
    ev.stopPropagation();
    const cif = b.dataset.a3, nom = socTxt(cif);
    const A = await import('./archivos.js?v=20261224sil'); if (!(await A.puedeExportar('variables_a3', `Variables ${nom} ${F.preMes.slice(0, 7)}`))) return;
    const fs = todasF.filter((f) => (f.empresa || '') === cif);
    const { error } = await C.sb.rpc('prenomina_exportar', { p_mes: F.preMes, p_filas: fs.length, p_total: Math.round(fs.reduce((s, f) => s + (f.com || 0), 0) * 100) / 100 });
    if (error) return C.err(error);
    try {
      const E = await import('./a3-export.js?v=20261224sil');
      const r = await E.descargarSociedad(cif, nom, todasF, D.A3, D.VAR, F.preMes);
      C.toast?.(`${r.archivos} archivos, ${r.trabajadores} trabajadores${r.sinCodigo ? ` · ${r.sinCodigo} sin código A3 (ver Comparación)` : ''}`);
    } catch (e) { C.err(e); }
  });
  el.querySelectorAll('[data-ver]').forEach((b) => b.onclick = async (ev) => {
    ev.stopPropagation();
    const { error } = await C.sb.rpc('trabajador_comision_verificar', { p_trabajador: +b.dataset.ver, p_mes: F.preMes, p_estado: b.dataset.est || null, p_nota: null });
    if (error) return C.err(error);
    D.refrescar();
  });
  el.querySelectorAll('tr[data-t]').forEach((tr) => tr.onclick = () => { F.vista = null; F.sel = +tr.dataset.t; D.refrescar(); el.scrollTop = 0; });
  el.querySelector('#pn-csv').onclick = async () => {
    if (!vis.length) return C.toast?.('No hay filas que descargar');
    const A = await import('./archivos.js?v=20261224sil'); if (!(await A.puedeExportar('prenomina', 'Prenómina ' + F.preMes.slice(0, 7)))) return;
    const { error } = await C.sb.rpc('prenomina_exportar', { p_mes: F.preMes, p_filas: vis.length, p_total: Math.round(tot.total * 100) / 100 });
    if (error) return C.err(error);
    const n2 = (v) => v == null ? '' : (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const cab = ['Trabajador', 'DNI', 'Salón', 'Sistema', 'Servicios sin impuesto', 'Productos sin impuesto', 'Comisión servicios', 'Comisión producto', 'Incentivos', 'Descuentos y abonos', 'Total', 'Comisión RRHH', 'Verificado', 'Sociedad', 'Incidencias y conceptos', 'Avisos'];
    const lineas = vis.map((f) => [q(capital(f.t.nombre)), q(f.t.dni), q(f.salon), q(f.sis), n2(f.serv), n2(f.prod), f.pendiente ? q('Pendiente') : n2(f.cs), f.pendiente ? q('Pendiente') : n2(f.cp), n2(f.inc), n2(f.ajI), n2(f.total), n2(f.rr), q(f.ver.txt), q(socTxt(f.empresa)), q([...f.incid, ...f.ajustes, ...f.incentivos, ...f.otros].join(' · ')), q(f.avisos.join(' · '))].join(';'));
    const blob = new Blob(['\ufeff' + [cab.map(q).join(';'), ...lineas].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `prenomina-${F.preMes.slice(0, 7)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
}

/* ---------- tabla maestra de sistemas ---------- */
function resumenParams(p) {
  const tr = p?.tramos || [];
  if (!tr.length) return 'Sin tabla';
  const pcts = tr.map((t) => +t.pct).filter((x) => x > 0);
  const r = [`${tr.length} tramo${tr.length > 1 ? 's' : ''}`];
  if (pcts.length) r.push(`${nf(Math.min(...pcts), 1)}–${nf(Math.max(...pcts), 1)} %`);
  r.push(`desde ${nf(+tr[0].desde, 0)} €`);
  if (p.resta) r.push(`− ${nf(+p.resta, 0)} €`);
  if (p.producto?.pct) r.push(`producto ${nf(+p.producto.pct, 0)} %`);
  if (p.vacaciones) r.push('con hoja de vacaciones');
  return r.join(' · ');
}
function renderSistemas(el, sid, D) {
  const F = C.S.trF;
  const nT = new Map(); D.T.forEach((t) => t.sistema_id && nT.set(t.sistema_id, (nT.get(t.sistema_id) || 0) + 1));
  const filas = D.SIS.map((x) => `<tr data-s="${x.id}" class="${x.activo ? '' : 'old'}"><td class="l">${esc(x.codigo)}</td><td class="l"><b>${esc(x.nombre)}</b>${x.activo ? '' : ' · inactivo'}</td><td class="l">${esc(x.ambito || '')}</td><td class="l">${esc(resumenParams(x.params))}</td><td class="l" data-v="${x.estado}">${estadoPill(x.estado)}</td><td data-v="${nT.get(x.id) || 0}">${nT.get(x.id) || '—'}</td></tr>`).join('');
  el.innerHTML = `<div class="page">${C.headHtml('Sistemas de comisión', 'Tabla maestra: cada sistema tiene su ficha y se enlaza con la ficha de cada trabajador. Para un acuerdo personal, duplica uno y cámbialo.', '<button class="btn" id="ts-back">‹ Trabajadores</button> <button class="btn primary" id="ts-nuevo">Nuevo sistema</button>')}
    <div class="tr-wrap"><table class="tr-t"><thead><tr><th class="l">Código</th><th class="l">Sistema</th><th class="l">Dónde se aplica</th><th class="l">Cálculo</th><th class="l">Estado</th><th>Trabajadores</th></tr></thead><tbody>${filas}</tbody></table></div></div>`;
  C.bindMenu?.(el);
  el.querySelector('#ts-back').onclick = () => { F.vista = null; F.sis = null; D.refrescar(); };
  el.querySelector('#ts-nuevo').onclick = () => { F.sis = 'nuevo'; F.sisBorr = null; D.refrescar(); };
  el.querySelectorAll('tr[data-s]').forEach((tr) => tr.onclick = () => { F.sis = +tr.dataset.s; F.sisBorr = null; D.refrescar(); el.scrollTop = 0; });
}
function renderSistema(el, sid, D, s) {
  const F = C.S.trF;
  // Borrador en memoria mientras se edita (se guarda con el botón).
  if (!F.sisBorr || F.sisBorr._id !== (s?.id ?? 'nuevo')) F.sisBorr = s ? { _id: s.id, nombre: s.nombre, ambito: s.ambito || '', descripcion: s.descripcion || '', estado: s.estado, activo: s.activo, basado_en: s.basado_en, params: JSON.parse(JSON.stringify(s.params || {})) }
    : { _id: 'nuevo', nombre: '', ambito: '', descripcion: '', estado: 'pendiente', activo: true, params: { modo: 'todo', tramos: [{ desde: 0, pct: 10, bono: 0 }], producto: { pct: 10 } } };
  const B = F.sisBorr, P = B.params; P.tramos ||= []; P.producto ||= {}; P.total2 ||= [];
  const asignados = D.T.filter((t) => s && t.sistema_id === s.id);
  const base = s?.basado_en ? D.sisPorId.get(s.basado_en) : null;
  const inp = (k, v, extra = '') => `<input class="input" data-k="${k}" value="${esc(v ?? '')}" ${extra}>`;
  const tr = P.tramos.map((t, i) => `<tr><td>${inp(`tramos.${i}.desde`, t.desde, 'type="number" step="0.01"')}</td><td>${inp(`tramos.${i}.pct`, t.pct, 'type="number" step="0.001"')}</td><td>${inp(`tramos.${i}.bono`, t.bono, 'type="number" step="0.01"')}</td><td><button class="tr-open" data-del="tramos.${i}">Quitar</button></td></tr>`).join('');
  const t2 = P.total2.map((t, i) => `<tr><td>${inp(`total2.${i}.desde`, t.desde, 'type="number" step="0.01"')}</td><td>${inp(`total2.${i}.importe`, t.importe, 'type="number" step="0.01"')}</td><td><button class="tr-open" data-del="total2.${i}">Quitar</button></td></tr>`).join('');
  const aj = (P.ajustes || []).map((a) => `desde ${esc(a.desde_mes)} los tramos suben ${nf(+a.suma, 0)} €`).join(' · ');
  const lst = (k, a, pct = false) => `<input class="input" data-list="${k}" data-pct="${pct ? 1 : ''}" value="${esc((a || []).map((x) => String(pct ? +(x * 100).toFixed(4) : x).replace('.', ',')).join(' · '))}">`;
  const vacCard = (k, t) => { const v = P.vacaciones[k]; return `<div><h4 style="margin:8px 0">${t}</h4><div class="tr-form">
      <label>Base de servicios (€)${inp(`vacaciones.${k}.base`, v.base, 'type="number" step="0.01"')}</label>
      <label>Coeficiente sobre la base${inp(`vacaciones.${k}.coef`, v.coef, 'type="number" step="0.000001"')}</label>
      <label>Salario base que se resta (€)${inp(`vacaciones.${k}.salario`, v.salario, 'type="number" step="0.01"')}</label>
      <label>Mínimo total (€)${inp(`vacaciones.${k}.minimo`, v.minimo, 'type="number" step="0.01"')}</label>
      <label>Escalón de la curva (€)${inp(`vacaciones.${k}.escalon`, v.escalon, 'type="number" step="1"')}</label>
      <label>% sobre lo que pasa del mínimo, por cada 1.000 €${lst(`vacaciones.${k}.pcts`, v.pcts)}</label>
      <label>Objetivo 2 (€) por nivel${lst(`vacaciones.${k}.objetivo`, v.objetivo)}</label>
      <label style="grid-column:1/-1">Curva: % de cada escalón desde la base${lst(`vacaciones.${k}.curva`, v.curva, true)}</label></div></div>`; };
  const chips = (k, opts, cur) => Object.entries(opts).map(([v, t]) => `<button class="tr-chip ${cur === v ? 'on' : ''}" data-set="${k}" data-v="${v}">${t}</button>`).join('');
  el.innerHTML = `<div class="page">${C.headHtml(s ? `${esc(s.codigo)} · ${esc(s.nombre)}` : 'Nuevo sistema de comisión', s ? `${estadoPill(s.estado)}${base ? ` · basado en ${esc(base.codigo)} · ${esc(base.nombre)}` : ''}${s.updated_by ? ` · cambiado por ${esc(s.updated_by)}` : ''}` : 'Rellena la ficha y guarda.', `<button class="btn" id="ts-back">‹ ${F.volverA ? 'Volver al trabajador' : 'Sistemas'}</button>${s ? ' <button class="btn" id="ts-dup">Duplicar para un acuerdo</button>' : ''} <button class="btn primary" id="ts-save">Guardar</button>`)}
    <div class="tr-card"><div class="tr-form">
      <label>Nombre${inp('nombre', B.nombre)}</label>
      <label>Dónde se aplica${inp('ambito', B.ambito)}</label>
      <label style="grid-column:1/-1">Descripción<textarea class="input" data-k="descripcion" rows="3">${esc(B.descripcion)}</textarea></label>
      <div style="grid-column:1/-1"><div class="sub">Estado</div><div class="tr-chips">${chips('estado', ESTADO, B.estado)}</div></div>
      <div style="grid-column:1/-1"><div class="sub">Activo (se puede asignar)</div><div class="tr-chips">${chips('activo', { true: 'Sí', false: 'No' }, String(B.activo))}</div></div>
    </div></div>
    <div class="tr-card"><h3>Cálculo</h3><div class="tr-form">
      <label>Factor sobre la venta (1 = toda; 0,8448 = × 0,88 × 0,96)${inp('factor', P.factor ?? 1, 'type="number" step="0.0001"')}</label>
      <label>Factor para mirar el tramo (1,21 si la tabla va con IVA)${inp('factor_tramos', P.factor_tramos ?? 1, 'type="number" step="0.0001"')}</label>
      <label>Restar salario base o fijo (€)${inp('resta', P.resta ?? 0, 'type="number" step="0.01"')}</label>
      <label>Sumar plus fijo (€)${inp('suma', P.suma ?? 0, 'type="number" step="0.01"')}</label>
      <div style="grid-column:1/-1"><div class="sub">Cómo se aplica el %</div><div class="tr-chips">${chips('modo', MODOS, P.modo || 'todo')}</div></div>
    </div>
    <div class="tr-wrap" style="margin-top:10px"><table class="tr-t" data-nosort><thead><tr><th>Desde (€)</th><th>%</th><th>Bono fijo (€)</th><th></th></tr></thead><tbody>${tr}</tbody></table></div>
    <button class="btn" id="ts-addtr" style="margin-top:8px">Añadir tramo</button>${aj ? `<p class="sub">Subidas de umbral: ${aj}.</p>` : ''}
    <h3 style="margin-top:10px">Producto</h3><div class="tr-form">
      <label>% de la venta de producto${inp('producto.pct', P.producto.pct ?? '', 'type="number" step="0.01"')}</label>
      <label>% si no llega al mínimo (vacío = igual)${inp('producto.pct_bajo', P.producto.pct_bajo ?? '', 'type="number" step="0.01"')}</label>
      <label>Mínimo de servicios (€ o «umbral» = primer tramo)${inp('producto.minimo', P.producto.minimo ?? '')}</label></div>
    <h3 style="margin-top:10px">Total 2 (bono por facturación total)</h3>
    ${P.total2.length ? `<div class="tr-wrap"><table class="tr-t" data-nosort><thead><tr><th>Desde (€)</th><th>Importe (€)</th><th></th></tr></thead><tbody>${t2}</tbody></table></div>` : '<p class="sub">Sin Total 2.</p>'}
    <button class="btn" id="ts-addt2" style="margin-top:8px">Añadir tramo de Total 2</button></div>
    <div class="tr-card"><div class="tr-card-h"><h3>Meses con vacaciones</h3>${P.vacaciones ? '<button class="btn" id="ts-vacdel">Quitar hoja de vacaciones</button>' : '<button class="btn" id="ts-vacadd">Añadir hoja de vacaciones</button>'}</div>
    ${P.vacaciones ? `<p class="sub" style="margin:0 0 6px">Si el trabajador tuvo 1 o 2 semanas de vacaciones en el mes, la comisión de servicios se calcula con esta hoja: base × coeficiente − salario base, más la curva por escalones desde la base, más el % sobre lo que pasa del mínimo total y el Objetivo 2. El producto va al 8 % (5 % si no llega a la base). En la ficha del trabajador se marca el mes como «1 semana» o «2 semanas de vacaciones».</p>${vacCard('s1', '1 semana de vacaciones (Nivel 1)')}${vacCard('s2', '2 semanas de vacaciones (Nivel 2)')}` : '<p class="sub">Este sistema no tiene hoja de vacaciones: el mes se calcula siempre con la tabla.</p>'}</div>
    <div class="tr-card"><h3>Probar</h3><div class="tr-form">
      <label>Servicios sin impuesto (€)<input class="input" id="ts-ps" type="number" step="0.01" value="${F.prS ?? 6000}"></label>
      <label>Productos sin impuesto (€)<input class="input" id="ts-pp" type="number" step="0.01" value="${F.prP ?? 400}"></label>
      <label>Mes<input class="input" id="ts-pm" type="month" value="${F.prM || new Date().toISOString().slice(0, 7)}"></label></div>
      ${P.vacaciones ? `<div class="tr-chips">${Object.entries({ '': 'Mes completo', vac1: '1 semana de vacaciones', vac2: '2 semanas de vacaciones' }).map(([v, t]) => `<button class="tr-chip ${(F.prV || '') === v ? 'on' : ''}" data-prv="${v}">${t}</button>`).join('')}</div>` : ''}
      <p id="ts-pr" style="font-size:15px"></p></div>
    ${s ? `<div class="tr-card"><h3>Trabajadores con este sistema (${asignados.length})</h3>${asignados.length ? `<div class="tr-chips">${asignados.map((t) => `<button class="tr-chip" data-t="${t.id}">${esc(capital(t.nombre))}</button>`).join('')}</div>` : '<p class="sub">Nadie todavía. Se asigna desde la ficha del trabajador.</p>'}</div>` : ''}
  </div>`;
  C.bindMenu?.(el);
  const setPath = (k, v) => { const ks = k.split('.'); let o = B; if (!['nombre', 'ambito', 'descripcion'].includes(ks[0])) o = P; else { B[k] = v; return; } for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]] ||= {}; o[ks[ks.length - 1]] = v; };
  const numOr = (v) => (v === '' ? '' : (isFinite(+v) ? +v : v));
  const prueba = () => {
    const r = calcularSistema(P, +el.querySelector('#ts-ps').value || 0, +el.querySelector('#ts-pp').value || 0, { mes: el.querySelector('#ts-pm').value, variante: P.vacaciones ? F.prV || null : null });
    el.querySelector('#ts-pr').innerHTML = `Servicios <b>${eur(r.servicios)}</b>${r.bono ? ` + bono <b>${eur(r.bono)}</b>` : ''} + producto <b>${eur(r.productos)}</b> = <b>${eur(r.total)}</b>${r.pct ? ` <span class="sub">(tramo al ${nf(r.pct * 100, 1)} %)</span>` : ''}`;
  };
  el.querySelectorAll('[data-k]').forEach((i) => i.oninput = () => { const k = i.dataset.k; setPath(k, ['nombre', 'ambito', 'descripcion', 'producto.minimo'].includes(k) ? (k === 'producto.minimo' ? numOr(i.value) : i.value) : numOr(i.value)); prueba(); });
  el.querySelectorAll('[data-list]').forEach((i) => i.oninput = () => { const pc = !!i.dataset.pct; const a = i.value.split(/[·;|\s]+/).filter(Boolean).map((x) => +x.replace(',', '.')).filter((x) => isFinite(x)).map((x) => pc ? x / 100 : x); setPath(i.dataset.list, a); prueba(); });
  el.querySelectorAll('[data-prv]').forEach((b) => b.onclick = () => { F.prV = b.dataset.prv || null; renderSistema(el, sid, D, s); });
  el.querySelector('#ts-vacadd')?.addEventListener('click', () => { P.vacaciones = JSON.parse(JSON.stringify(VAC_DEF)); renderSistema(el, sid, D, s); });
  el.querySelector('#ts-vacdel')?.addEventListener('click', () => { delete P.vacaciones; F.prV = null; renderSistema(el, sid, D, s); });
  el.querySelectorAll('[data-set]').forEach((b) => b.onclick = () => { const k = b.dataset.set, v = b.dataset.v; if (k === 'modo') P.modo = v; else if (k === 'activo') B.activo = v === 'true'; else B[k] = v; renderSistema(el, sid, D, s); });
  el.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => { const [k, i] = b.dataset.del.split('.'); P[k].splice(+i, 1); renderSistema(el, sid, D, s); });
  el.querySelector('#ts-addtr').onclick = () => { const l = P.tramos[P.tramos.length - 1]; P.tramos.push({ desde: l ? +l.desde + 500 : 0, pct: l ? +l.pct : 0, bono: 0 }); renderSistema(el, sid, D, s); };
  el.querySelector('#ts-addt2').onclick = () => { const l = P.total2[P.total2.length - 1]; P.total2.push({ desde: l ? +l.desde + 1000 : 5000, importe: l ? +l.importe + 100 : 100 }); renderSistema(el, sid, D, s); };
  ['#ts-ps', '#ts-pp', '#ts-pm'].forEach((id) => el.querySelector(id).oninput = () => { F.prS = el.querySelector('#ts-ps').value; F.prP = el.querySelector('#ts-pp').value; F.prM = el.querySelector('#ts-pm').value; prueba(); });
  prueba();
  el.querySelectorAll('.tr-chip[data-t]').forEach((b) => b.onclick = () => { F.vista = null; F.sis = null; F.sel = +b.dataset.t; D.refrescar(); });
  el.querySelector('#ts-back').onclick = () => { F.sisBorr = null; if (F.volverA) { F.sel = F.volverA; F.volverA = null; F.vista = null; } F.sis = null; D.refrescar(); };
  const limpio = () => { const q = JSON.parse(JSON.stringify(P)); q.tramos = (q.tramos || []).filter((t) => t.desde !== '' && t.pct !== ''); if (!q.total2?.length) delete q.total2; return q; };
  el.querySelector('#ts-save').onclick = async () => {
    if (!B.nombre.trim()) return C.toast?.('Ponle un nombre');
    const { data: id, error } = await C.sb.rpc('comision_sistema_guardar', { p: { id: s?.id ?? null, nombre: B.nombre.trim(), ambito: B.ambito, descripcion: B.descripcion, estado: B.estado, activo: B.activo, basado_en: B.basado_en ?? null, params: limpio() } });
    if (error) return C.err(error);
    C.toast?.('Sistema guardado'); F.sis = id; F.sisBorr = null; D.refrescar();
  };
  el.querySelector('#ts-dup')?.addEventListener('click', async () => {
    const { data: id, error } = await C.sb.rpc('comision_sistema_guardar', { p: { nombre: B.nombre + ' (acuerdo)', ambito: B.ambito, descripcion: B.descripcion, estado: B.estado, activo: true, basado_en: s.id, params: limpio() } });
    if (error) return C.err(error);
    C.toast?.('Copia creada: cámbiala y guarda'); F.sis = id; F.sisBorr = null; D.refrescar();
  });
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

function filasDelIndice(csv, files, lineas) {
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
    const [dd, mm] = String(r['Correo'] || '').split('-');
    const correo = r['Fecha'] || (dd && mm ? `2026-${mm}-${dd}` : null);
    const conceptos = String(r['Comisión en nómina'] || '').split(/\s*[|;]\s*/).filter(Boolean).map((c) => { const m = c.match(/^(.*)\s([\d.]+,\d\d)$/); return m ? { concepto: m[1].trim(), importe: num(m[2]) } : null; }).filter(Boolean);
    const centro = (r['Centro'] || '').trim();
    out.push({
      dni: r['DNI'] || r['Trabajador'], nombre: r['Trabajador'], cif: r['CIF'] || 'B56676919',
      mes: r['Mes'] + '-01', correo, estado: r['Versión'] === 'final' ? 'final' : 'sustituida',
      liquido: sumLiq(r['Líquido']), comision: conceptos.length ? conceptos.reduce((s, c) => s + c.importe, 0) : null, conceptos,
      centro, local_id: (r['Local'] ? +r['Local'] : null) || CENTRO_LOCAL[centro.normalize('NFC')] || null, origen: r['Origen'], file,
      lineas: lineas?.[r['Archivo']] || null,
    });
  }
  return { out, falta };
}

export async function renderCarga(el, sid, ctx) {
  C = ctx || C; css();
  if (!isAdmin()) { el.innerHTML = `<div class="page">${C.headHtml('', '')}<div class="card"><div class="empty">Solo el administrador carga nóminas.</div></div></div>`; return; }
  el.innerHTML = `<div class="page">${C.headHtml('', 'Elige la carpeta «por-trabajador» (Descargas › nominas-2026 o nominas-canarias-2026): una carpeta por trabajador, un PDF por mes y el índice.', '<button class="btn" id="tr-ver">Ver trabajadores</button>')}
    <label class="tr-drop"><input type="file" id="tr-dir" webkitdirectory directory multiple hidden><b>Elegir la carpeta «por-trabajador»</b><br><span class="sub">Se suben los PDF a un almacén privado (solo tú) y se guarda cada nómina en la ficha de su trabajador. Si vuelves a cargar, se actualiza sin duplicar.</span></label>
    <div id="tr-prev" style="margin-top:10px"></div>
    <label class="tr-drop" style="margin-top:10px"><input type="file" id="tr-com" accept=".json" hidden><b>Cargar la comprobación de comisiones</b><br><span class="sub">Archivo comisiones-canarias-2026.json (ventas de Dunasoft por estilista y mes, variante de cálculo y lo pagado).</span></label>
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
    if (!idx) { prev.innerHTML = '<div class="card"><div class="empty">En esa carpeta no está el índice (indice-nominas-….csv). Elige la carpeta «por-trabajador».</div></div>'; return; }
    // Líneas de cada nómina (devengos y deducciones), si la carpeta trae lineas-nominas*.json junto al índice.
    const fl = files.find((f) => /^lineas-nominas.*\.json$/i.test(f.name));
    const lineas = fl ? JSON.parse(await fl.text()) : null;
    const fuente = idx.name.replace(/^indice-|\.csv$/gi, '');
    const { out, falta } = filasDelIndice(parseCSV(await idx.text()), files.filter((f) => /\.pdf$/i.test(f.name)), lineas);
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
          window.__sqActivo?.(); hechos++; bar.style.width = (hechos / out.length * 90) + '%'; msg.textContent = `Subidos ${hechos} de ${out.length}…`;
        }
      };
      await Promise.all(Array.from({ length: 6 }, trabajador));
      const ok = out.filter((r) => r.archivo_ref).map(({ file, ...r }) => r);
      let n = 0;
      for (let i = 0; i < ok.length; i += 100) {
        const { data, error } = await C.sb.rpc('nominas_cargar', { p: { fuente, filas: ok.slice(i, i + 100) } });
        if (error) { C.err(error); go.textContent = 'Error al guardar'; return; }
        n += data.nominas; bar.style.width = (90 + (i + 100) / ok.length * 10) + '%';
      }
      bar.style.width = '100%';
      msg.innerHTML = `Hecho: ${nf(n, 0)} nóminas guardadas.${errores.length ? ` <span class="pg-bad">${errores.length} no se pudieron subir:</span><br>${errores.slice(0, 10).map(esc).join('<br>')}` : ''}`;
      go.textContent = 'Ver trabajadores'; go.disabled = false; go.onclick = () => { location.hash = 'trabajadores-' + sid; };
    };
  };
}
