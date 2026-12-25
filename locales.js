import * as FB from './franq-buscar.js?v=1';
import * as DD from './deuda.js?v=20261224fqc';
import * as CP from './compras.js?v=20261224fqc';
import * as SG from './seguimiento.js?v=20261224sil';
import * as RT from './retro.js?v=3';
import * as PG from './pyg.js?v=20261224sil';
import { redStorage, isRedRef } from './storage.js?v=20261224sil';
import * as MS from './maestro.js?v=20261224fqc';
import { abrirSeguimiento } from './seguimiento-form.js?v=20261224sil';
import * as GR from './resenas.js?v=20261224fqc';
import * as RL from './red-lista.js?v=20261224fqc';
import * as LX from './locales-exportar.js?v=1';
import * as CT from './contratos.js?v=20261222esp';
import * as FQ from './franquiciado.js?v=20261224fq';
import * as CE from './cuenta-explotacion.js?v=20261224sil';
import * as PU from './pulima.js?v=20261225act';
/* Synqalia · Red · Ficha única del local
   Cada local físico tiene un ID de salón fijo (LC-00001) y su ficha con historial: etapas (marca, propio/franquicia,
   titular y quién lo lleva), códigos en otros sistemas, interacciones y fichas enlazadas (obras, Expansión).
   Quién ve cada local lo decide el servidor (local_ve) y qué sección puede tocar cada perfil, red_permisos. */

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
/* Gestión mensual de la ficha de Google con el franquiciado: es una conversación del Historial con este tema.
   Con una de este mes, el salón sale de la lista del Resumen de Franquicias hasta el mes siguiente (franq_resumen). */
const TEMA_GOOGLE = 'Reseñas de Google';
async function gestionGoogle(id) {
  const { data } = await C.sb.from('local_visitas').select('fecha,como,resumen,autor,autor_email').eq('company_id', EMPRESA()).eq('local_id', id).eq('estado', 'cerrada').eq('tema', TEMA_GOOGLE).order('fecha', { ascending: false }).order('id', { ascending: false }).limit(1);
  const v = data?.[0]; const hoy = new Date(); const mes = hoy.toLocaleDateString('es-ES', { month: 'long' });
  const hecha = v && v.fecha >= `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-01`;
  const que = v ? `${esc(C.fmtD(v.fecha))} · ${esc(v.como || 'Conversación')} · ${esc(v.autor || v.autor_email || '')}${v.resumen ? `: ${esc(v.resumen)}` : ''}` : '';
  return `<div class="card" style="display:flex;gap:10px 16px;flex-wrap:wrap;align-items:center"><div style="flex:1 1 320px;min-width:0"><h3 style="margin:0">${hecha ? `Reseñas habladas con el franquiciado en ${mes}` : `Hablar de sus reseñas con el franquiciado: ${mes}`}</h3><p class="sub" style="margin:4px 0 0">${hecha ? que : `Anota lo que has hablado sobre sus reseñas y queda gestionada hasta el mes que viene.${que ? ` La última: ${que}` : ''}`}</p></div><button class="btn ${hecha ? '' : 'primary'}" id="lc-gest">${hecha ? 'Añadir otra' : 'Registrar la gestión'}</button></div>`;
}
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const hoy = () => new Date().toISOString().slice(0, 10);
const RED = ['agenda', 'franquicias', 'propios'];
export const isRed = (sid) => RED.includes(sid);
const ESTADO = { explotacion: ['En explotación', '#00c875'], estudio: ['En estudio', '#579bfc'], apertura: ['En apertura', '#a25ddc'], cerrado: ['Cerrado', '#7f8794'], descartado: ['Descartado', '#c4c4c4'] };
const SISTEMA = { cco_pyg: 'P&L de salones · CCO', comisiones: 'Comisiones · tienda', cco_x3: 'Contabilidad · CCO X3 (salón)', tercero_pedido: 'Contabilidad · tercero X3 pedido (salón)', codigo_cliente: 'Código cliente (maestro)', loreal: "L'Oréal · SoldTo", wella: 'Wella · ship-to', ghd: 'GHD', maxneo: 'Maxneo', central_compras: 'Central de compras', otro: 'Otro' };
const SECCIONES = ['datos', 'etapas', 'codigos', 'historial', 'obras', 'expedientes', 'deuda', 'compras', 'mantenimiento', 'retroplanning'];
const SEC_TXT = { datos: 'Datos del local', etapas: 'Etapas (marca, modelo, titular, quién lo lleva)', codigos: 'Códigos de otros sistemas', historial: 'Historial (visitas, llamadas, acuerdos)', obras: 'Obras', expedientes: 'Expedientes de Expansión', deuda: 'Deuda', compras: 'Compras y objetivos', mantenimiento: 'Presupuestos de mantenimiento', retroplanning: 'Retroplanning (apertura, adquisición, traspaso)' };

export function css() {
  if (document.getElementById('lc-css')) return;
  const s = document.createElement('style'); s.id = 'lc-css';
  s.textContent = `
  .lc-bar { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:8px; }
  .lc-bar .input { max-width:280px; }
  .lc-chips { display:flex; gap:4px; flex-wrap:wrap; }
  .lc-chips button { border:1px solid var(--line); background:var(--panel); border-radius:999px; padding:4px 11px; font:inherit; font-size:12.5px; cursor:pointer; color:var(--muted); }
  .lc-chips button[aria-pressed="true"] { background:var(--ink); color:var(--panel); border-color:var(--ink); }
  .lc-wrap { overflow:auto; max-height:calc(100vh - 215px); border:1px solid var(--line); border-radius:14px; background:var(--panel); }
  table.lc-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.lc-t th { text-align:left; font-size:11px; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); font-weight:700; padding:8px; border-bottom:1px solid var(--line); position:sticky; top:0; background:var(--panel); z-index:1; }
  table.lc-t td { padding:7px 8px; border-bottom:1px solid var(--line); vertical-align:middle; }
  table.lc-t tr[data-l] { cursor:pointer; } table.lc-t tr[data-l]:hover td { background:var(--soft); }
  .lc-dni { font-family:ui-monospace,Menlo,monospace; font-size:12px; color:var(--muted); white-space:nowrap; }
  .lc-st { display:inline-flex; align-items:center; gap:6px; font-size:12.5px; white-space:nowrap; } .lc-st i { width:8px; height:8px; border-radius:50%; display:inline-block; }
  .lc-rev { color:var(--warn); font-weight:700; font-size:12px; }
  .lc-vence { display:inline-block; margin-left:6px; padding:1px 7px; border-radius:999px; color:#fff; font-size:11px; font-weight:600; white-space:nowrap; }
  .lc-head { display:flex; gap:2px 12px; flex-wrap:wrap; align-items:center; font-size:13px; } .lc-head .lc-dni { color:inherit; } .band .head p:has(.lc-head) { white-space:normal; }
  .lc-nav { display:flex; gap:8px; flex-wrap:wrap; align-items:center; justify-content:space-between; } .lc-nav .lc-tabs { margin-bottom:0; } .lc-nav .acts { display:flex; gap:8px; flex-wrap:wrap; }
  @media (max-width:860px) { .lc-bt { display:none; } .lc-tabs button { padding:5px 9px; } }
  .lc-ac { display:flex; gap:8px 12px; flex-wrap:wrap; align-items:center; background:#e3f8f5; color:#0b3d38; border:1px solid #9fdcd3; border-radius:12px; padding:8px 12px; font-size:14px; } .lc-ac span { flex:1 1 240px; }
  .lc-fila { display:flex; gap:8px 14px; flex-wrap:wrap; align-items:center; } .lc-fila > div { flex:1 1 280px; } .lc-fila h3 { margin:0; }
  .lc-fotos { display:grid; grid-template-columns:repeat(auto-fill,minmax(180px,1fr)); gap:10px; }
  .lc-fotos figure { margin:0; } .lc-fotos img { width:100%; aspect-ratio:4/3; object-fit:cover; border-radius:8px; background:var(--soft); cursor:zoom-in; display:block; }
  .lc-fotos figcaption { font-size:12px; color:var(--muted); margin-top:4px; display:flex; gap:6px; align-items:center; }
  .lc-tabs { display:flex; gap:4px; background:var(--soft); border:1px solid var(--line); border-radius:10px; padding:3px; width:max-content; max-width:100%; flex-wrap:wrap; margin-bottom:10px; }
  .lc-tabs button { border:0; background:none; padding:6px 12px; border-radius:8px; font:inherit; font-size:13.5px; cursor:pointer; color:var(--muted); }
  .lc-tabs button[aria-selected="true"] { background:var(--panel); color:var(--ink); font-weight:700; box-shadow:0 1px 2px rgba(0,0,0,.08); }
  .lc-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(220px,1fr)); gap:10px 10px; }
  .lc-grid label { display:grid; align-content:start; gap:3px; font-size:12px; color:var(--muted); }
  .lc-grid .v { font-size:14px; color:var(--ink); min-height:20px; }
  .lc-tl { display:grid; gap:0; border-left:2px solid var(--line); margin-left:6px; }
  .lc-tl .e { position:relative; padding:4px 0 14px 16px; }
  .lc-tl .e:before { content:''; position:absolute; left:-7px; top:8px; width:12px; height:12px; border-radius:50%; background:var(--panel); border:2px solid var(--accent); }
  .lc-tl .e.on:before { background:var(--accent); }
  .lc-tl .e b { display:block; } .lc-tl .e span { color:var(--muted); font-size:12.5px; }
  .lc-ev { display:grid; gap:8px; }
  .lc-ev .r { border:1px solid var(--line); border-radius:12px; padding:9px 12px; background:var(--panel); display:grid; gap:4px; }
  .lc-ev .r .m { color:var(--muted); font-size:12px; display:flex; gap:8px; flex-wrap:wrap; }
  .lc-ev .r .x { white-space:pre-wrap; }
  .lc-form { display:grid; gap:8px; grid-template-columns:repeat(auto-fill,minmax(180px,1fr)); align-items:end; }
  .lc-form textarea { grid-column:1 / -1; min-height:70px; }
  .lc-note { background:#fff6e5; border:1px solid #f5d08a; color:#7a4b00; border-radius:12px; padding:9px 12px; font-size:13px; display:flex; gap:10px; align-items:center; justify-content:space-between; flex-wrap:wrap; margin-bottom:8px; }
  .lc-perm td, .lc-perm th { text-align:center; } .lc-perm td:first-child, .lc-perm th:first-child { text-align:left; }
  `;
  document.head.appendChild(s);
}

/* ---------- navegación ---------- */
export function sideButtons(sid, cur, ctx) {
  C = ctx || C; // la barra lateral se pinta antes que cualquier pantalla de este módulo
  if (!isRed(sid)) return '';
  const lbl = sid === 'agenda' ? 'Locales' : 'Mis salones';
  let h = `<button data-lcv="locales" aria-current="${cur('locales', sid)}">${lbl}</button>`;
  if (sid === 'propios' || (sid === 'agenda' && isAdmin())) h += `<button data-lcv="pyg" aria-current="${cur('pyg', sid)}">Resultados de salones</button>`;
  if (sid === 'propios' || (sid === 'agenda' && isAdmin())) h += `<button data-lcv="equipo" aria-current="${cur('equipo', sid)}">Dashboard de salones</button>`;
  if (sid === 'propios' || (sid === 'agenda' && isAdmin())) h += `<button data-lcv="stock" aria-current="${cur('stock', sid)}">Stock de salones</button>`;
  if (sid === 'propios' || sid === 'franquicias' || (sid === 'agenda' && isAdmin())) h += `<button data-lcv="resenas" aria-current="${cur('resenas', sid)}">Locations</button>`;
  if ((sid === 'propios' || sid === 'agenda') && isAdmin()) h += `<button data-lcv="trabajadores" aria-current="${cur('trabajadores', sid)}">Trabajadores</button>`;
  if (sid === 'franquicias' || (sid === 'agenda' && (isAdmin() || (C.S.spaces || []).some((x) => x.id === 'franquicias')))) h += `<button data-lcv="deuda" aria-current="${cur('deuda', sid)}">Deuda</button>`;
  h += `<button data-lcv="seguimiento" aria-current="${cur('seguimiento', sid)}">Seguimiento</button>`;
  if (sid !== 'agenda' || isAdmin()) h += `<button data-lcv="compras" aria-current="${cur('compras', sid)}">Compras y objetivos</button>`;
  if (sid === 'franquicias' || (sid === 'agenda' && isAdmin())) h += `<button data-lcv="club" aria-current="${cur('club', sid)}">Club 100</button>`;
  if (sid === 'agenda' && isAdmin()) h += `<button data-lcv="redpermisos" aria-current="${cur('redpermisos', sid)}">Permisos de la ficha</button>`;
  return h;
}
// Las cargas van al final de todo el menú (después de Maestro de salones), solo para Jaime,
// en Red y en Salones propios.
export function cargasButtons(sid, cur, ctx) {
  C = ctx || C; // abriendo directamente en Marketing o Educación nadie ha dado antes el contexto
  if (!isAdmin() || (sid !== 'agenda' && sid !== 'propios')) return '';
  return '<div class="sec">Cargas</div>'
    + `<button data-lcv="pygcarga" aria-current="${cur('pygcarga', sid)}">Carga del P&amp;L</button>`
    + `<button data-lcv="equipocarga" aria-current="${cur('equipocarga', sid)}">Carga de Maxneo</button>`
    + `<button data-lcv="stockcarga" aria-current="${cur('stockcarga', sid)}">Carga del stock</button>`
    + `<button data-lcv="nominascarga" aria-current="${cur('nominascarga', sid)}">Carga de nóminas</button>`;
}
export function goView(kind, sid) { C.S.view = { kind, id: sid }; location.hash = kind + '-' + sid; }
export function goLocal(id) { location.hash = 'local-' + id; }

/* ---------- fin de contrato (franquicias) ---------- */
export function venceTag(fin, nota) {
  if (!fin && !nota) return '';
  const d = fin ? Math.round((new Date(fin + 'T12:00:00') - Date.now()) / 864e5) : null;
  const col = d != null && d < 0 ? '#e2445c' : d != null && d <= 365 ? '#fdab3d' : '#9aa3b2';
  const t = d == null ? '' : d < 0 ? `venció ${fd(fin)}` : `vence ${fd(fin)}`;
  return `<span class="lc-vence" style="background:${col}" title="Fin del contrato de franquicia">${esc([t, nota].filter(Boolean).join(' · '))}</span>`;
}

// Celda «Fin de contrato» de la lista: rojo si ya venció, naranja si vence en un año o menos.
function venceCel(c) {
  if (!c?.fin_contrato) return '<td title="Sin fecha de contrato registrada"><span class="muted">—</span></td>';
  const f = new Date(c.fin_contrato + 'T12:00:00'), d = Math.round((f - Date.now()) / 864e5);
  const col = d < 0 ? '#e2445c' : d <= 365 ? '#fdab3d' : '';
  const nota = c.contrato_nota ? `<span class="rl-sub">${esc(c.contrato_nota)}</span>` : '';
  return `<td data-v="${+f}" style="white-space:nowrap">${col ? `<span class="lc-vence" style="background:${col};margin-left:0" title="${d < 0 ? 'Contrato vencido' : 'Vence en un año o menos'}">${esc(fd(c.fin_contrato))}</span>` : esc(fd(c.fin_contrato))}${nota}</td>`;
}

/* ---------- datos ---------- */
async function loadLocales() {
  const [{ data, error }, fq] = await Promise.all([C.sb.from('locales')
    .select('id,dni,nombre,marca,propio,estado,ciudad,provincia,franquiciado,sociedad,responsable,responsable_email,revisar,revisar_nota,centro_comercial')
    .eq('company_id', EMPRESA()).order('nombre').limit(5000), FB.nombres(C, EMPRESA())]);
  if (error) { C.err(error); return []; }
  C.S.locales = (data || []).map((l) => ({ ...l, fq: fq.get(l.id) || '' }));
  return C.S.locales;
}

/* ---------- lista ---------- */
export async function renderLista(el, sid, ctx) {
  C = ctx || C; css(); RL.css();
  const sp = C.space(sid);
  el.innerHTML = `<div class="page">${C.headHtml('', 'Cargando…')}</div>`;
  const [all, exporta, ui, cto] = await Promise.all([loadLocales(), LX.puede(C), C.sb.rpc('locales_ultima_interaccion'), C.sb.from('local_etapas').select('local_id,fin_contrato,contrato_nota').eq('company_id', EMPRESA()).is('hasta', null).not('fin_contrato', 'is', null)]);
  const contrato = new Map((cto.data || []).map((r) => [r.local_id, r]));
  const ultima = new Map((ui.data || []).map((r) => [r.local_id, r.fecha]));
  const F = (C.S.lcF ||= {});
  const fijo = sid === 'propios' ? 'propio' : sid === 'franquicias' ? 'franquicia' : null;
  const me = C.S.me.email.toLowerCase();
  // Un área manager solo ve sus salones: sin filtros que no le aplican y sin la columna «Lo lleva».
  const depto = isAdmin() || C.S.spaceMembers?.some((m) => ['works', 'expansion'].includes(m.space_id) && m.email.toLowerCase() === me);
  const dosModelos = all.some((l) => l.propio) && all.some((l) => !l.propio);
  const todosMios = all.length > 0 && all.every((l) => (l.responsable_email || '').toLowerCase() === me);
  if (!depto && !['vivos', 'cerrado', 'todos'].includes(F.estado || 'vivos')) F.estado = 'vivos';
  // Área managers por nombre: algunos no tienen usuario, y hay fichas de la misma persona con y sin correo.
  const amDe = (l) => (l.responsable || l.responsable_email || '').trim().toLowerCase();
  const deTipo = all.filter((l) => !fijo || (fijo === 'propio') === !!l.propio);
  const ams = [...new Map(deTipo.filter(amDe).map((l) => [amDe(l), (l.responsable || l.responsable_email).trim()])).entries()].sort((a, z) => a[1].localeCompare(z[1], 'es'));
  if (deTipo.some((l) => !amDe(l))) ams.push(['-', 'Sin área manager']);
  if (F.am && !ams.some(([k]) => k === F.am)) F.am = '';
  const hace = (f) => { if (!f) return '<span class="muted">—</span>'; const d = Math.round((Date.now() - new Date(f + 'T12:00:00')) / 864e5); return `<span title="${esc(fd(f))}" style="${d > 45 ? 'color:var(--warn);font-weight:600' : ''}">${d <= 0 ? 'Hoy' : d === 1 ? 'Ayer' : 'Hace ' + d + ' días'}</span>`; };
  const draw = () => {
    const modelo = fijo || F.modelo || 'todos';
    const est = F.estado || 'vivos';
    const q = (F.q || '').trim().toLowerCase();
    // Las columnas siguen al filtro: «Modelo» solo si se mezclan los dos y el contrato solo si hay franquicias.
    const verModelo = dosModelos && modelo === 'todos';
    const verContrato = modelo !== 'propio' && all.some((l) => !l.propio);
    const esAm = (l) => !F.am || (amDe(l) || '-') === F.am;
    const list = all.filter((l) => (modelo === 'todos' || (modelo === 'propio') === !!l.propio)
      && (est === 'todos' || (est === 'vivos' ? ['explotacion', 'apertura'].includes(l.estado) : est === 'revisar' ? l.revisar : l.estado === est))
      && esAm(l)
      && (!F.mios || (l.responsable_email || '').toLowerCase() === me)
      && FB.casa(q, [l.nombre, l.dni, l.ciudad, l.provincia, l.franquiciado, l.sociedad, l.responsable, l.marca, l.fq]));
    const cnt = (f) => all.filter((l) => (modelo === 'todos' || (modelo === 'propio') === !!l.propio) && esAm(l) && f(l)).length;
    const estados = [['vivos', `Abiertos (${cnt((l) => ['explotacion', 'apertura'].includes(l.estado))})`], ...(depto ? [['estudio', `En estudio (${cnt((l) => l.estado === 'estudio')})`]] : []), ['cerrado', `Cerrados (${cnt((l) => l.estado === 'cerrado')})`], ...(depto ? [['revisar', `Por revisar (${cnt((l) => l.revisar)})`]] : []), ['todos', 'Todos']];
    const modelos = [['todos', 'Propios y franquicias'], ['propio', 'Propios'], ['franquicia', 'Franquicias']];
    const sub = `${list.length} de ${all.length} locales que puedes ver · cada uno con su ID de salón y su historial`;
    el.innerHTML = `<div class="page">${C.headHtml('', esc(sub), isAdmin() || C.S.spaceMembers?.some((m) => ['works', 'expansion'].includes(m.space_id) && m.email.toLowerCase() === me) ? '<button class="btn primary" id="lc-new">+ Nuevo local</button>' : '')}
      <div class="rl-bar">
        <label class="rl-f rl-q"><span>Buscar</span><input class="input" id="lc-q" placeholder="Local, ID de salón, franquiciado…" value="${esc(F.q || '')}"></label>
        ${fijo || !dosModelos ? '' : RL.sel(C, 'lc-modelo', 'Tipo', modelo, modelos)}
        ${todosMios || ams.length < 2 ? '' : RL.sel(C, 'lc-am', 'Área manager', F.am || '', [['', 'Todos'], ...ams])}
        ${RL.sel(C, 'lc-estado', 'Situación', est, estados)}
        ${todosMios ? '' : `<label style="font-size:13px;display:flex;gap:6px;align-items:center;padding-bottom:8px"><input type="checkbox" id="lc-mios" ${F.mios ? 'checked' : ''}> Solo los que llevo yo</label>`}
        ${exporta ? `<span style="margin-left:auto;display:flex;gap:8px"><button class="btn" id="lc-print-b" ${list.length ? '' : 'disabled'}>Imprimir</button><button class="btn" id="lc-xls" ${list.length ? '' : 'disabled'}>Exportar a Excel</button></span>` : ''}
      </div>
      <div class="lc-wrap"><table class="lc-t"><thead><tr><th>ID de salón</th><th>Local</th><th>Marca</th>${verModelo ? '<th>Modelo</th>' : ''}<th>Titular</th>${verContrato ? '<th>Fin de contrato</th>' : ''}<th>Situación</th><th>Ciudad</th>${todosMios ? '' : '<th>Lo lleva</th>'}<th>Última interacción</th></tr></thead><tbody>
      ${list.map((l) => { const [t, c] = ESTADO[l.estado] || [l.estado, '#ccc']; return `<tr data-l="${l.id}"><td class="lc-dni">${esc(l.dni || '')}</td><td><b>${esc(l.nombre || '')}</b>${l.revisar ? ' <span class="lc-rev" title="' + esc(l.revisar_nota || '') + '">· revisar</span>' : ''}</td><td>${esc(l.marca || '')}</td>${verModelo ? `<td>${l.propio ? 'Propio' : 'Franquicia'}</td>` : ''}<td>${esc((l.propio ? l.sociedad : l.franquiciado) || '')}</td>${verContrato ? venceCel(l.propio ? null : contrato.get(l.id)) : ''}<td><span class="lc-st"><i style="background:${c}"></i>${esc(t)}</span></td><td>${esc(l.ciudad || l.provincia || '')}</td>${todosMios ? '' : `<td>${esc(l.responsable || '')}</td>`}<td>${hace(ultima.get(l.id))}</td></tr>`; }).join('') || '<tr><td colspan="${7 + verModelo + verContrato + !todosMios}"><div class="empty">No hay locales con estos filtros.</div></td></tr>'}
      </tbody></table></div></div>`;
    const qi = el.querySelector('#lc-q');
    qi.oninput = () => { F.q = qi.value; clearTimeout(F.t); F.t = setTimeout(() => { draw(); const n = el.querySelector('#lc-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); };
    for (const k of ['modelo', 'am', 'estado']) { const x = el.querySelector('#lc-' + k); if (x) x.onchange = () => { F[k] = x.value; draw(); }; }
    const sacar = (fn) => async (e) => {
      const b = e.currentTarget; b.disabled = true;
      // en el orden que se ve en pantalla (la cabecera puede haberlo cambiado)
      const porId = new Map(list.map((l) => [String(l.id), l]));
      const filas = [...el.querySelectorAll('tr[data-l]')].map((tr) => porId.get(tr.dataset.l)).filter(Boolean);
      const de = (ops, v) => (ops.find(([k]) => k === v)?.[1] || 'Todos').replace(/ \(\d+\)$/, '');
      const filtros = { Tipo: de(modelos, modelo), 'Área manager': de(ams, F.am), Situación: de(estados, est), ...(F.mios ? { 'Solo los que llevo yo': 'Sí' } : {}), ...(q ? { Búsqueda: F.q.trim() } : {}) };
      const cols = [
        { t: 'ID de salón', w: 12, v: (l) => l.dni }, { t: 'Local', w: 38, v: (l) => l.nombre }, { t: 'Marca', w: 20, v: (l) => l.marca },
        { t: 'Tipo', w: 11, v: (l) => (l.propio ? 'Propio' : 'Franquicia') }, { t: 'Titular', w: 34, v: (l) => (l.propio ? l.sociedad : l.franquiciado) },
        ...(verContrato ? [{ t: 'Fin de contrato', w: 15, v: (l) => (l.propio ? '' : fd(contrato.get(l.id)?.fin_contrato)) }] : []),
        { t: 'Situación', w: 15, v: (l) => ESTADO[l.estado]?.[0] || l.estado }, { t: 'Ciudad', w: 20, v: (l) => l.ciudad }, { t: 'Provincia', w: 16, v: (l) => l.provincia },
        { t: 'Área manager', w: 22, v: (l) => l.responsable || l.responsable_email }, { t: 'Última interacción', w: 17, v: (l) => fd(ultima.get(l.id)) },
      ];
      try { await fn(C, filas, cols, filtros); } catch (err) { C.err(err); }
      b.disabled = false;
    };
    const pb = el.querySelector('#lc-print-b'); if (pb) pb.onclick = sacar(LX.imprimir);
    const xb = el.querySelector('#lc-xls'); if (xb) xb.onclick = sacar(LX.excel);
    const mi = el.querySelector('#lc-mios'); if (mi) mi.onchange = (e) => { F.mios = e.target.checked; draw(); };
    el.querySelectorAll('tr[data-l]').forEach((r) => r.onclick = () => goLocal(r.dataset.l));
    const nb = el.querySelector('#lc-new'); if (nb) nb.onclick = () => nuevoLocal(fijo);
    C.bindMenu?.(el);
    if (sid === 'propios') PG.bloqueResumen(el, sid, C).catch(() => {});
  };
  draw();
}

async function nuevoLocal(modelo) {
  // Un salón (propio o franquicia) solo se da de alta con la aprobación del director de salones.
  if (modelo && !isAdmin()) return MS.pedirModal(C, 'alta', null, [...new Set((C.S.locales || []).map((l) => l.marca).filter(Boolean))].sort(), () => {});
  const nombre = await C.ask('Nuevo local', 'Nombre del local (p. ej. «LL CC Plaza Norte» o la dirección)');
  if (!nombre) return;
  const iguales = await MS.parecidos(C, { nombre });
  if (iguales.length && !(await C.confirmBox('Puede que este local ya exista', `Se parece a: ${iguales.map(MS.parecidoTxt).join(' · ')}. Si es otro, confírmalo y se crea.`))) return;
  const row = { company_id: EMPRESA(), nombre, propio: modelo !== 'franquicia', estado: modelo ? 'explotacion' : 'estudio', origen: 'synqalia', updated_by: C.S.me.email };
  const { data, error } = await C.sb.from('locales').insert(row).select('id').single();
  if (error) return C.err(error);
  goLocal(data.id);
}

/* ---------- ficha ---------- */
/* Segunda fila de la ficha: las opciones de cada pestaña. Cada bloque del cuerpo lleva data-sec con su opción; las que no
   tienen nada que enseñar no salen. Google y Compras ponen las suyas (GR.fichaOpciones, CP.PROVEEDORES). */
const SUBS = {
  resumen: [['datos', 'Datos del local'], ['plano', 'Plano'], ['serv', 'Royalty y servicios']],
  franquiciado: [['persona', 'Persona'], ['empresa', 'Empresa'], ['otros', 'Sus otros locales']],
  historial: [['conv', 'Conversaciones'], ['acc', 'Acciones abiertas'], ['cie', 'Cierres mensuales'], ['etapas', 'Etapas del local']],
  explota: CE.OPCIONES,
  deuda: [['sit', 'Situación'], ['evo', 'Evolución'], ['fac', 'Facturas pendientes'], ['mayor', 'Mayor']],
};
function pintaSub(el, tab, subs) {
  const fila = el.querySelector('.sub2'); if (!fila) return;
  const hay = tab === 'google' ? subs : subs.filter(([k]) => el.querySelector(`[data-sec="${k}"]`));
  const act = hay.some(([k]) => k === C.S.lcSub[tab]) ? C.S.lcSub[tab] : hay[0]?.[0];
  fila.hidden = hay.length < 2;
  fila.innerHTML = hay.map(([k, t]) => `<button role="tab" data-sub="${k}" aria-selected="${k === act}">${esc(t)}</button>`).join('');
  if (tab !== 'google') el.querySelectorAll('[data-sec]').forEach((x) => { x.hidden = x.dataset.sec !== act; });
  C.remide();
}
export async function renderFicha(el, id, ctx) {
  C = ctx || C; css(); FQ.css();
  id = +id;
  // Al cambiar de pestaña no se quita nada de arriba: se atenúa lo de debajo hasta que llegan los datos (Jaime 23/12)
  const misma = C.S.lcVista === id && !!el.querySelector('.lc-nav');
  if (misma) C.espera(el, ''); else el.innerHTML = `<div class="page">${C.headHtml('', 'Cargando…')}</div>`;
  if (C.S.lcVista !== id) { C.S.lcSub = {}; C.S.lcVista = id; }
  if (C.S.sgIr) C.S.lcSub.historial = 'conv'; // desde un aviso se abre esa conversación
  const turno = (C.S.lcTurno = (C.S.lcTurno || 0) + 1);
  const sb = C.sb;
  const [lo, et, co, ev, pu, xr, gs, fir, ct, fqd] = await Promise.all([
    sb.from('locales').select('*').eq('company_id', EMPRESA()).eq('id', id).maybeSingle(),
    sb.from('local_etapas').select('*').eq('company_id', EMPRESA()).eq('local_id', id).order('desde', { ascending: false, nullsFirst: false }),
    sb.from('local_codigos').select('*').eq('company_id', EMPRESA()).eq('local_id', id).order('sistema'),
    sb.from('local_eventos').select('*').eq('company_id', EMPRESA()).eq('local_id', id).order('fecha', { ascending: false }).order('created_at', { ascending: false }).limit(300),
    sb.rpc('local_secciones', { p_id: id }),
    sb.from('xima_docs').select('id, nombre:data->>nombre, modo:data->>modo, estado:data->>estado').eq('company_id', EMPRESA()).eq('col', 'projects').eq('data->>local_id', String(id)),
    sb.from('grupo_sociedades').select('codigo,nombre').eq('company_id', EMPRESA()).eq('activa', true).order('nombre'),
    PU.datosFicha(id, C).catch(() => null), // Pulima es opcional: si falla, la ficha se ve igual
    CT.datosFicha(id, C).catch((e) => { C.err(e); return { contratos: [], nivel: null }; }),
    FQ.datosFranquiciado(id, C).catch(() => null), // sin acceso al local, lo dice la propia ficha
  ]);
  const SOCS = gs.data || [];
  const socNom = (c) => SOCS.find((x) => x.codigo === c)?.nombre || c || '';
  const xima = (xr.data || []);
  const l = lo.data;
  if (!l) { el.innerHTML = `<div class="page">${C.headHtml('', '')}<div class="card"><h3>No puedes ver este local</h3><p class="sub">O no existe, o no está entre los locales que llevas. Si crees que deberías verlo, díselo a Jaime.</p></div></div>`; return; }
  const puede = new Set(pu.data || []);
  const etapas = (et.data || []).sort((a, z) => (a.hasta ? 1 : 0) - (z.hasta ? 1 : 0) || String(z.desde || '').localeCompare(String(a.desde || '')));
  const codigos = co.data || []; const eventos = ev.data || [];
  const items = (C.S.items || []).filter((it) => !it.parent_id && (String(it.data?.local_id ?? '') === String(id) || (String(it.data?.salon ?? '') === String(id) && C.board(it.board_id)?.space_id === 'works')));
  const [et_t, et_c] = ESTADO[l.estado] || [l.estado, '#ccc'];
  const actual = etapas.find((e) => !e.hasta);
  // Pestañas en el orden que pidió Jaime: ficha, cuentas, historial y seguimiento, expedientes, deuda (solo franquicias), compras, fotos, códigos.
  const meL = C.S.me.email.toLowerCase();
  const llevaLocal = [l.responsable_email, actual?.responsable_email].some((x) => (x || '').toLowerCase() === meL);
  const tabs = [['resumen', 'Ficha del local']];
  if (!l.propio && actual?.modelo === 'franquicia') tabs.push(['franquiciado', 'Franquiciado']);
  if (l.propio && (isAdmin() || [l.responsable_email, actual?.responsable_email].some((x) => (x || '').toLowerCase() === meL))) tabs.push(['cuenta', 'Dashboard']);
  if (isAdmin() || [l.responsable_email, actual?.responsable_email].some((x) => (x || '').toLowerCase() === meL)) tabs.push(['google', 'Google']);
  // La ven el administrador y quien lleva el salón (Jaime, 24/12/2026); la base de datos lo comprueba con ce_ve()
  const veCuenta = !l.propio && actual?.modelo === 'franquicia' && (isAdmin() || llevaLocal);
  if (veCuenta) tabs.push(['explota', 'Cuenta de explotación']);
  tabs.push(['historial', 'Historial'], ['expedientes', `Expedientes (${items.length + xima.length})`]);
  if (!l.propio && (puede.has('deuda') || isAdmin())) tabs.push(['deuda', 'Deuda']);
  if (!l.propio && (isAdmin() || llevaLocal || puede.has('deuda'))) tabs.push(['acuerdos', 'Acuerdos']);
  if (fir) tabs.push(['firmas', 'Firmas']);
  if (ct.contratos.length || ct.nivel === 'documento') tabs.push(['contratos', 'Contratos']);
  tabs.push(['compras', 'Compras'], ['fotos', 'Fotos'], ['codigos', `Códigos (${codigos.length})`]);
  if (C.S.lcTab === 'retro') C.S.lcTab = 'expedientes'; // el retroplanning cuelga de cada proyecto
  if (C.S.lcTab === 'seguimiento') C.S.lcTab = 'historial'; // Seguimiento va ahora dentro de Historial
  const tab = tabs.some(([k]) => k === (C.S.lcTab || 'resumen')) ? (C.S.lcTab || 'resumen') : 'resumen';
  const st = redStorage(sb);
  const editaArch = isAdmin() || puede.has('datos') || puede.has('historial');
  let body = '', petHtml = '', accHtml = '', gOp = null;
  let subs = SUBS[tab] || (tab === 'compras' ? [['todos', 'Todos'], ...Object.entries(CP.PROVEEDORES)] : []); // opciones de la segunda fila
  // Lo que espera decisión se ve en cualquier pestaña: quien llega desde el aviso no tiene que buscarlo
  const { data: pets } = await sb.from('local_peticiones').select('*').eq('company_id', EMPRESA()).eq('local_id', id).eq('estado', 'pendiente');
  petHtml = ((pets || []).length ? `<div class="lc-note" style="display:block">${MS.peticionesHtml(pets, new Map([[id, l]]), C)}</div>` : '');
  if (tab === 'resumen') {
    const pidePuede = isAdmin() || puede.has('datos') || puede.has('historial');
    const pendTipos = new Set((pets || []).map((p) => p.tipo));
    accHtml = (pidePuede ? `<div class="acts" data-sec="datos">${['estudio', 'apertura'].includes(l.estado) && !pendTipos.has('apertura') ? `<button class="btn" data-pedir="apertura">${isAdmin() ? 'Abrir el salón' : 'Pedir apertura'}</button>` : ''}${['explotacion', 'apertura'].includes(l.estado) && !pendTipos.has('cierre') ? `<button class="btn" data-pedir="cierre">${isAdmin() ? 'Cerrar el salón' : 'Pedir cierre'}</button>` : ''}</div>` : '');
    const { data: planos } = await sb.from('local_archivos').select('*').eq('company_id', EMPRESA()).eq('local_id', id).eq('tipo', 'plano').order('created_at', { ascending: false });
    const plano = (planos || [])[0];
    const esCC = l.ubicacion === 'centro_comercial';
    const carpetaOk = /^https:\/\//i.test(l.carpeta || '');
    const { data: roy } = await sb.from('local_royalty').select('mes,importe,fuente').eq('company_id', EMPRESA()).eq('local_id', id).order('mes');
    const royHtml = (() => {
      const r = (roy || []).filter((x) => +x.importe); if (!r.length) return '';
      const n = (x) => Math.round(+x).toLocaleString('es-ES', { useGrouping: 'always' }) + ' €';
      const MS3 = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
      const anio = r[r.length - 1].mes.slice(0, 4); const ra = r.filter((x) => x.mes.startsWith(anio));
      const tot = ra.reduce((s, x) => s + +x.importe, 0); const u = r[r.length - 1];
      const mlab = (m) => MS3[+m.slice(5, 7) - 1] + ' ' + m.slice(2, 4);
      return `<div class="card" data-sec="serv"><h3>Royalty</h3><p class="sub">Solo información. Fuente: ${esc(u.fuente || 'Finanzas')}.</p><div class="lc-grid">
        <label>Último mes (${esc(mlab(u.mes))})<span class="v">${n(u.importe)}</span></label>
        <label>Media mensual ${anio}<span class="v">${n(tot / ra.length)}</span></label>
        <label>Total ${anio} (${ra.length} meses)<span class="v">${n(tot)}</span></label></div>
        <div style="overflow-x:auto;margin-top:8px"><table class="lc-t" data-nosort style="font-size:12.5px"><thead><tr>${ra.map((x) => `<th style="text-align:right">${esc(mlab(x.mes))}</th>`).join('')}</tr></thead><tbody><tr>${ra.map((x) => `<td style="text-align:right">${Math.round(+x.importe).toLocaleString('es-ES', { useGrouping: 'always' })}</td>`).join('')}</tr></tbody></table></div></div>`;
    })();
    const V = (k, t, v) => `<label>${esc(t)}${puede.has('datos') && k ? `<input class="input" data-k="${k}" value="${esc(l[k] ?? '')}">` : `<span class="v">${esc(v ?? l[k] ?? '')}</span>`}</label>`;
    // Servicios contratados por el franquiciado (Jaime 22/12): hoy, la gestión de la ficha de Google (acuerdo GG firmado),
    // con enlace al acuerdo, desde cuándo, cuota y fin. Lo ve quien puede ver el acuerdo (admin, su AM, aprobador; RLS acuerdo_ve).
    let servHtml = '';
    if (!l.propio) {
      const [{ data: gg }, { data: et }] = await Promise.all([
        sb.from('acuerdos').select('id,numero,estado,importe,desde,hasta,datos,firmado_at').eq('company_id', EMPRESA()).eq('local_id', id).eq('tipo', 'gestion_google').in('estado', ['firmado', 'aprobado', 'en_firma']).order('created_at', { ascending: false }).limit(1),
        sb.from('local_etapas').select('fin_contrato').eq('local_id', id).is('hasta', null).limit(1),
      ]);
      const a = (gg || [])[0];
      if (a) {
        const firm = a.estado === 'firmado', cuota = +(a.datos?.cuota_mes ?? a.importe) || 0, finFr = (et || [])[0]?.fin_contrato;
        const fin = a.hasta ? fd(a.hasta) : `Indefinido${finFr ? ` (como mucho, hasta el fin del contrato de franquicia: ${fd(finFr)})` : ''}`;
        servHtml = `<div class="card" data-sec="serv"><h3>Servicios contratados</h3><table class="lc-t"><thead><tr><th>Servicio</th><th>Acuerdo</th><th>Desde</th><th>Firmado</th><th>Cuota</th><th>Fin</th></tr></thead><tbody>
          <tr><td><b>Gestión de la ficha de Google</b>${firm ? '' : ' <span class="tag muted">pendiente de firma</span>'}</td><td class="lc-dni"><a href="acuerdos.html?id=${a.id}">${esc(a.numero || 'Ver')}</a></td>
          <td>${esc(fd(a.datos?.inicio || a.desde))}</td><td>${esc(firm ? fd(a.firmado_at) : '—')}</td>
          <td class="n">${cuota.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' })} €/mes + IVA</td><td>${esc(fin)}</td></tr></tbody></table>
          <p class="sub" style="margin:8px 0 0">Se da de baja por escrito con 15 días de preaviso, y termina sola si acaba la franquicia o el salón deja de estar en explotación.</p></div>`;
      }
    }
    const negHtml = veCuenta ? await CE.datosFicha(id, C).then((x) => CE.negocioHtml(x, C), (e) => { console.error(e); return ''; }) : ''; // sin ella, la ficha se ve igual
    body = `${servHtml}<div class="card" data-sec="datos"><h3>Datos del local</h3><div class="lc-grid">
      ${V('nombre', 'Nombre comercial')}
      <label>Situación${isAdmin() ? `<select class="input" data-k="estado">${Object.entries(ESTADO).map(([k, [t]]) => `<option value="${k}" ${k === l.estado ? 'selected' : ''}>${t}</option>`).join('')}</select>` : `<span class="v">${esc(et_t)}</span>`}</label>
      <label>Ubicación${puede.has('datos') ? `<select class="input" data-k="ubicacion"><option value="">— Sin indicar —</option><option value="centro_comercial" ${esCC ? 'selected' : ''}>Centro comercial</option><option value="calle" ${l.ubicacion === 'calle' ? 'selected' : ''}>Calle</option></select>` : `<span class="v">${esCC ? 'Centro comercial' : l.ubicacion === 'calle' ? 'Calle' : ''}</span>`}</label>
      ${esCC ? V('centro_comercial', 'Nombre del centro comercial') : ''}
      ${V('direccion', 'Dirección')}${V('num_local', 'Nº de local')}${V('cp', 'Código postal')}${V('ciudad', 'Ciudad')}${V('provincia', 'Provincia')}${V('zona', 'Zona')}${V('telefono', 'Teléfono del salón')}${V('email', 'Correo del salón')}${V('m2', 'm²')}
      ${l.datos?.direccion_fuente ? `<p class="sub" style="grid-column:1/-1;margin:0">Dirección tomada de ${esc(l.datos.direccion_fuente)}. Corrígela si no es la del salón.</p>` : ''}
      <label>Carpeta de SharePoint${puede.has('datos') ? `<input class="input" data-k="carpeta" value="${esc(l.carpeta ?? '')}" placeholder="Pega aquí el enlace de la carpeta">` : ''}${carpetaOk ? `<a href="${esc(l.carpeta)}" target="_blank" rel="noopener" style="font-size:13px">Abrir la carpeta</a>` : puede.has('datos') ? '' : '<span class="v"></span>'}</label>
    </div></div>
    <div class="card lc-fila" data-sec="plano"><div><h3>Plano base del local</h3><p class="sub">El PDF acotado de la planta, el que siempre se pide. Se guarda el último que se sube.</p></div>
      ${plano ? `<button class="btn" data-arch="${esc(plano.ref)}">Abrir ${esc(plano.nombre || 'plano')}</button><span class="sub">Subido el ${esc(fd(plano.created_at))}${plano.subido_por ? ' por ' + esc(C.member(plano.subido_por)?.name || plano.subido_por) : ''}</span>` : '<span class="sub">Todavía no hay plano.</span>'}
      ${editaArch ? `<button class="btn ${plano ? 'ghost' : 'primary'}" id="lc-plano-up">${plano ? 'Sustituir plano' : 'Subir plano (PDF)'}</button><input type="file" id="lc-plano-f" accept="application/pdf,.pdf" hidden>` : ''}
      </div>
    <div class="card" data-sec="datos"><h3>Hoy</h3><div class="lc-grid">
      <label>Marca<span class="v">${esc(l.marca || '')}</span></label>
      <label>Modelo<span class="v">${l.propio ? 'Propio' : 'Franquicia'}</span></label>
      <label>${l.propio ? 'Sociedad' : 'Franquiciado'}<span class="v">${esc((l.propio ? l.sociedad : l.franquiciado) || actual?.titular || '')}</span></label>
      <label>Lo lleva${puede.has('etapas') || isAdmin() ? `<select class="input" id="lc-resp"><option value="">— Sin asignar —</option>${(C.S.members || []).slice().sort((a, z) => String(a.name).localeCompare(String(z.name))).map((m) => `<option value="${esc(m.email.toLowerCase())}" ${(l.responsable_email || '').toLowerCase() === m.email.toLowerCase() ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}${l.responsable && !l.responsable_email ? `<option value="" selected>${esc(l.responsable)} (sin usuario)</option>` : ''}</select>` : `<span class="v">${esc(l.responsable || '')}</span>`}</label>
      ${!l.propio && actual ? `<label>Franquiciador (empresa del grupo del contrato)${puede.has('etapas') || isAdmin() ? `<select class="input" id="lc-franq"><option value="">— Sin indicar —</option>${SOCS.map((x) => `<option value="${esc(x.codigo)}" ${x.codigo === actual.franquiciador ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select>` : `<span class="v">${esc(socNom(actual.franquiciador))}</span>`}</label>` : ''}
      ${!l.propio && actual ? `<label>Fin del contrato de franquicia${puede.has('etapas') || isAdmin() ? `<input class="input" type="date" id="lc-fincto" value="${esc(actual.fin_contrato || '')}">` : `<span class="v">${actual.fin_contrato ? esc(fd(actual.fin_contrato)) : ''}</span>`}${venceTag(actual.fin_contrato, actual.contrato_nota) ? `<span>${venceTag(actual.fin_contrato, actual.contrato_nota)}</span>` : ''}${actual.inicio_contrato ? `<small>Firmado el ${esc(fd(actual.inicio_contrato))}</small>` : ''}</label>` : ''}
      ${actual?.tercero_x3 ? `<label>Tercero X3 facturado (cliente)<span class="v">${esc(actual.tercero_x3)}</span></label>` : ''}
      ${actual?.cif ? `<label>CIF / NIF / NIE<span class="v">${esc(actual.cif)}</span></label>` : ''}
      ${l.datos?.lfl ? `<label>LFL / CL / OP<span class="v">${esc(l.datos.lfl)}</span></label>` : ''}
    </div>${l.datos?.nota ? `<p class="sub" style="margin-top:10px;white-space:pre-wrap">${esc(l.datos.nota)}</p>` : ''}
    <p class="sub" style="margin-top:10px">Para cambiar marca, modelo, titular o quién lo lleva, se abre una etapa nueva en Historial: así el local guarda todo su recorrido.</p></div>
    ${negHtml}${royHtml}`;
  } else if (tab === 'franquiciado') {
    const plan = await DD.planFranquiciado(id, C);
    body = (plan ? `<div data-sec="persona" style="display:grid;gap:12px">${plan}</div>` : '') + FQ.fichaHtml(fqd, l, { edita: isAdmin() || puede.has('datos'), enlaza: isAdmin() || puede.has('etapas') }, C);
  } else if (tab === 'historial') {
    const etForm = puede.has('etapas') ? `<details class="card"><summary style="cursor:pointer;font-weight:700">Nueva etapa (cambio de marca, de modelo, de titular o de quién lo lleva)</summary><form class="lc-form" id="lc-etf" style="margin-top:10px">
      <label class="field"><span>Desde</span><input class="input" type="date" name="desde" value="${hoy()}" required></label>
      <label class="field"><span>Marca</span><input class="input" name="marca" value="${esc(l.marca || '')}"></label>
      <label class="field"><span>Modelo</span><select class="input" name="modelo"><option value="propio" ${l.propio ? 'selected' : ''}>Propio</option><option value="franquicia" ${!l.propio ? 'selected' : ''}>Franquicia</option></select></label>
      <label class="field"><span>Titular (sociedad o franquiciado)</span><input class="input" name="titular" value="${esc(actual?.titular || '')}"></label>
      <label class="field"><span>Tercero X3 facturado</span><input class="input" name="tercero_x3" value="${esc(actual?.tercero_x3 || '')}"></label>
      <label class="field"><span>Franquiciador (si es franquicia)</span><select class="input" name="franquiciador"><option value="">—</option>${SOCS.map((x) => `<option value="${esc(x.codigo)}" ${x.codigo === actual?.franquiciador ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select></label>
      <label class="field"><span>Lo lleva</span><select class="input" name="resp"><option value="">—</option>${(C.S.members || []).map((m) => `<option value="${esc(m.email)}" ${(actual?.responsable_email || '').toLowerCase() === m.email.toLowerCase() ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Renta €/mes</span><input class="input" name="renta" inputmode="decimal" value="${esc(actual?.renta ?? '')}"></label>
      <textarea class="input" name="notas" placeholder="Notas de esta etapa (motivo del cambio, condiciones…)"></textarea>
      <div><button class="btn primary">Abrir etapa</button></div></form></details>` : '';
    body = `<div style="display:grid;gap:10px">
      <div style="display:grid;gap:10px"><div id="lc-seg" style="display:grid;gap:10px"><div class="card"><div class="empty">Cargando seguimiento…</div></div></div></div>
      <div data-sec="etapas" style="display:grid;gap:10px"><div class="card"><h3>Etapas del local</h3><div class="lc-tl">${etapas.map((e) => `<div class="e ${e.hasta ? '' : 'on'}"><b>${esc([e.marca, e.modelo === 'propio' ? 'Propio' : e.modelo === 'franquicia' ? 'Franquicia' : ''].filter(Boolean).join(' · '))}</b><span>${e.desde ? 'Desde ' + esc(fd(e.desde)) : 'Desde (sin fecha)'}${e.hasta ? ' hasta ' + esc(fd(e.hasta)) : ' · actual'}</span>${e.titular ? `<span style="display:block">${esc(e.titular)}</span>` : ''}${e.responsable ? `<span style="display:block">Lo lleva ${esc(e.responsable)}</span>` : ''}${e.notas ? `<span style="display:block">${esc(e.notas)}</span>` : ''}</div>`).join('') || '<div class="empty" style="padding-left:16px">Sin etapas.</div>'}</div></div>${etForm}</div></div>`;
  } else if (tab === 'expedientes') {
    const xl = xima.map((x) => `<div class="r" data-xima="${esc(x.id)}"><span class="t">${esc(x.nombre || x.id)}</span><span class="tag muted">Xima · ${x.modo === 'inversion' ? 'Sólo obra' : 'Estudio'}</span><span class="d">${esc(x.estado || '')}</span></div>`).join('');
    body = `<div class="card"><h3>Fichas enlazadas</h3><p class="sub">Obras de Works, fichas de Expansión y estudios de Xima de este local.</p><div class="rows">${items.map((it) => { const b = C.board(it.board_id); return `<div class="r" data-open="${it.id}"><span class="t">${esc(it.name)}</span><span class="tag muted">${esc((C.space(b?.space_id)?.name || '') + ' · ' + (b?.name || ''))}</span><span class="d">${esc(C.groupOf(b, it.group_id)?.title || '')}</span></div>`; }).join('')}${xl}${items.length + xima.length ? '' : '<div class="empty">No hay fichas enlazadas que puedas ver.</div>'}</div>
      ${puede.has('expedientes') ? `<div class="lc-form" style="margin-top:8px"><label class="field"><span>Enlazar un estudio de Xima</span><select class="input" id="lc-xsel"><option value="">Cargando estudios…</option></select></label><div><button class="btn" id="lc-xgo">Enlazar</button></div></div>` : ''}</div><div id="lc-retro" style="display:grid;gap:10px;margin-top:10px"></div>`;
  } else if (tab === 'fotos') {
    const [fa, fv] = await Promise.all([
      sb.from('local_archivos').select('*').eq('company_id', EMPRESA()).eq('local_id', id).eq('tipo', 'foto').order('created_at', { ascending: false }),
      sb.from('local_visitas').select('fecha, fotos').eq('company_id', EMPRESA()).eq('local_id', id).order('fecha', { ascending: false }).limit(60),
    ]);
    const fotos = (fa.data || []).map((f) => ({ ...f, origen: 'local' }));
    (fv.data || []).forEach((v) => (v.fotos || []).forEach((f) => fotos.push({ ref: f.ref, nombre: f.nombre, created_at: v.fecha, origen: 'visita' })));
    const puedeQuitar = isAdmin() || puede.has('datos');
    body = `<div class="card"><h3>Fotos del local</h3><p class="sub">Las que se suben aquí y las de las visitas de seguimiento.</p>
      ${editaArch ? `<div style="margin:8px 0 12px"><button class="btn primary" id="lc-foto-up">Subir fotos</button><input type="file" id="lc-foto-f" accept="image/*" multiple hidden></div>` : ''}
      <div class="lc-fotos">${fotos.filter((f) => isRedRef(f.ref)).map((f) => `<figure><img data-foto="${esc(f.ref)}" alt="${esc(f.nombre || 'Foto del local')}"><figcaption>${f.origen === 'visita' ? 'Visita · ' : ''}${esc(fd(f.created_at))}${f.origen === 'local' && puedeQuitar ? ` <button class="btn sm ghost" data-fdel="${f.id}">Quitar</button>` : ''}</figcaption></figure>`).join('') || '<div class="empty">Aún no hay fotos.</div>'}</div></div>`;
  } else if (tab === 'cuenta') {
    body = await PG.fichaCuenta(id, l, puede.has('datos'), C);
  } else if (tab === 'explota') {
    body = CE.cuerpo();
  } else if (tab === 'google') {
    gOp = await GR.fichaOpciones(id, C);
    subs = gOp.opciones;
    const s = C.S.lcSub.google;
    body = subs.some(([k]) => k === s) && s !== 'resumen' ? await GR.fichaOpcion(gOp, s, C)
      : (l.propio ? '' : await gestionGoogle(id)) + await GR.fichaGoogle(id, C);
  } else if (tab === 'compras') {
    body = await CP.fichaCompras(id, C);
  } else if (tab === 'deuda') {
    body = await DD.fichaDeuda(id, C);
  } else if (tab === 'acuerdos') {
    // Bonificaciones y planes de pago del salón: el área manager los pide desde aquí y los aprueba su responsable (acuerdos.html)
    const { data: acs } = await sb.from('acuerdos').select('id,tipo,numero,estado,importe,desde,hasta,datos,propuesto_por,propuesto_at,created_at')
      .eq('company_id', EMPRESA()).eq('local_id', id).order('created_at', { ascending: false });
    const EST = { borrador: 'Borrador', pendiente: 'Pendiente de aprobar', devuelto: 'Devuelto para cambios', rechazado: 'Rechazado', aprobado: 'Aprobado', en_firma: 'En firma', firmado: 'Firmado', anulado: 'Anulado', caducado: 'Caducado' };
    const que = (a) => a.tipo === 'gestion_google'
      ? `Gestión de la ficha de Google · ${(+(a.datos?.cuota_mes ?? a.importe) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €/mes + IVA · desde ${fd(a.datos?.inicio || a.desde)}`
      : a.tipo === 'renovacion'
      ? `Renovación del contrato · ${a.datos?.duracion || '?'} años desde ${fd(a.datos?.inicio)}`
      : a.tipo === 'conjunto'
      ? `Acuerdo conjunto · deuda ${Math.round(+a.importe || 0).toLocaleString('es-ES', { useGrouping: 'always' })} €${+a.datos?.quita ? ', quita ' + Math.round(+a.datos.quita).toLocaleString('es-ES', { useGrouping: 'always' }) + ' €' : ''}, ${(a.datos?.calendario || []).length} cuotas${a.datos?.porcentaje ? ', royalty −' + a.datos.porcentaje + ' %' : ''}`
      : a.tipo === 'plan_pago'
      ? `Plan de pago · ${Math.round(+a.importe || 0).toLocaleString('es-ES', { useGrouping: 'always' })} € en ${(a.datos?.calendario || []).length} cuotas`
      : `Bonificación de royalty · ${a.datos?.porcentaje ? a.datos.porcentaje + ' %' : a.datos?.importe_mes ? Math.round(+a.datos.importe_mes).toLocaleString('es-ES', { useGrouping: 'always' }) + ' €/mes' : ''} · ${fd(a.desde)} – ${fd(a.hasta)}`;
    const dni = encodeURIComponent(l.dni || '');
    body = `<div class="card"><h3>Acuerdos con el franquiciado</h3>
      <p class="sub">Pide aquí una bonificación de royalty, un plan de pago o la gestión de su ficha de Google. Lo aprueba tu responsable; si necesita documento, después se firma con Silaquia.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 14px"><a class="btn primary" href="acuerdos.html?nuevo=bonificacion&local=${dni}">Pedir bonificación</a><a class="btn" href="acuerdos.html?nuevo=plan_pago&local=${dni}">Pedir plan de pago</a><a class="btn" href="acuerdos.html?nuevo=gestion_google&local=${dni}">Acordar la gestión de la ficha de Google</a><a class="btn" href="acuerdos.html?nuevo=renovacion&local=${dni}">Renovar el contrato</a><a class="btn" href="acuerdos.html?nuevo=conjunto&local=${dni}">Acuerdo conjunto</a></div>
      ${(acs || []).length ? `<table class="lc-t"><thead><tr><th>Número</th><th>Qué</th><th>Estado</th><th>Pedido</th></tr></thead><tbody>
      ${acs.map((a) => `<tr><td class="lc-dni"><a href="acuerdos.html?id=${a.id}">${esc(a.numero || 'Ver')}</a></td><td>${esc(que(a))}${a.datos?.sin_firma ? ' <span class="muted">· sin firma</span>' : ''}</td><td>${esc(EST[a.estado] || a.estado)}</td><td>${esc(fd(a.propuesto_at || a.created_at))}</td></tr>`).join('')}
      </tbody></table>` : '<div class="empty">Aún no hay acuerdos de este salón en Silaquia.</div>'}</div>`;
  } else if (tab === 'firmas') {
    body = PU.fichaHtml(fir, C);
  } else if (tab === 'contratos') {
    body = await CT.fichaContratos(id, ct, C);
  } else if (tab === 'codigos') {
    body = `<div class="card"><h3>Códigos en otros sistemas</h3><p class="sub">Con estos códigos se casan las importaciones (deuda, compras, ventas). Los «sugeridos» se buscaron por nombre: confírmalos.</p>
      <table class="lc-t"><thead><tr><th>Sistema</th><th>Código</th><th>Nombre en ese sistema</th><th>Estado</th>${puede.has('codigos') ? '<th></th>' : ''}</tr></thead><tbody>
      ${codigos.map((c) => `<tr><td>${esc(SISTEMA[c.sistema] || c.sistema)}</td><td class="lc-dni">${esc(c.codigo)}</td><td>${esc(c.nombre || '')}</td><td>${c.verificado ? 'Confirmado' : '<span class="lc-rev">Sugerido</span>'}</td>${puede.has('codigos') ? `<td style="white-space:nowrap">${c.verificado ? '' : `<button class="btn sm" data-cok="${c.id}">Confirmar</button> `}<button class="btn sm ghost" data-cdel="${c.id}">Quitar</button></td>` : ''}</tr>`).join('') || '<tr><td colspan="5"><div class="empty">Sin códigos.</div></td></tr>'}
      </tbody></table>
      ${puede.has('codigos') ? `<form class="lc-form" id="lc-cof" style="margin-top:8px"><label class="field"><span>Sistema</span><select class="input" name="sistema">${Object.entries(SISTEMA).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label><label class="field"><span>Código</span><input class="input" name="codigo" required></label><label class="field"><span>Nombre en ese sistema</span><input class="input" name="nombre"></label><div><button class="btn primary">Añadir código</button></div></form>` : ''}</div>`;
  }
  const back = C.S.lcBack || (C.space('agenda') ? 'locales-agenda' : 'locales-' + (C.space('franquicias') ? 'franquicias' : 'propios'));
  const backTxt = C.modulo() || C.S.lcBackTxt || 'Locales'; // el módulo marcado en el menú
  const cab = `<span class="lc-head"><span class="lc-dni" style="font-size:13px">${esc(l.dni || '')}</span><span class="lc-st"><i style="background:${et_c}"></i>${esc(et_t)}</span><span>${esc(l.marca || '')}</span><span>${l.propio ? 'Propio' : 'Franquicia'}</span>${l.ciudad ? `<span>${esc(l.ciudad)}</span>` : ''}${l.responsable ? `<span>Lo lleva ${esc(l.responsable)}</span>` : ''}${l.propio ? '' : FQ.cabHtml(fqd, l, C)}</span>`;
  // Si se llega estudiando un acuerdo (acuerdos.html lo apunta), barra fija para volver a decidirlo
  let ac = null; try { ac = JSON.parse(sessionStorage.getItem('sq-acuerdo') || 'null'); } catch { /* sin almacenamiento */ }
  if (ac && (+ac.local !== id || Date.now() - ac.t > 4 * 3600e3)) ac = null;
  const acHtml = ac ? `<div class="lc-ac"><span>${ac.pendiente ? 'Estás estudiando un acuerdo pendiente' : 'Vienes de un acuerdo'}: <b>${esc(ac.tipo)}</b> · ${esc(ac.quien)}</span><a class="btn primary" href="acuerdos.html?id=${+ac.id}">← Volver al acuerdo${ac.pendiente ? ' para decidir' : ''}</a><button class="btn ghost sm" id="lc-acx" aria-label="Quitar este aviso" title="Quitar este aviso">✕</button></div>` : '';
  if (turno !== C.S.lcTurno || !el.isConnected) return; // ya se ha pulsado otra pestaña
  const arriba = C.S.lcArriba; C.S.lcArriba = false;
  el.innerHTML = `<div class="page">${C.headHtml(l.nombre || 'Local', cab, `<a class="btn" id="lc-back" aria-label="Volver a ${esc(backTxt)}" href="#${esc(back)}">←<span class="lc-bt"> Volver a ${esc(backTxt)}</span></a>`)}
    <div class="lc-nav"><div class="lc-tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${esc(t)}</button>`).join('')}</div></div><div class="sub2" role="tablist" aria-label="Opciones de la pestaña" hidden></div>
    ${l.propio ? '' : FQ.salonesHtml(fqd, l, C)}
    ${acHtml}
    ${l.revisar ? `<div class="lc-note"><span><b>Por revisar.</b> ${esc(l.revisar_nota || '')}</span>${puede.has('datos') ? '<button class="btn sm" id="lc-revok">Ya está revisado</button>' : ''}</div>` : ''}
    <div id="fq-av"></div>
    ${accHtml}${petHtml}${body}</div>`;
  if (arriba) el.scrollTop = 0;
  pintaSub(el, tab, subs);
  const md = el.querySelector('.band .mod'); if (md) md.onclick = () => el.querySelector('#lc-back').click();
  // volver con el historial del navegador (mantiene filtros, orden y posición de la pantalla anterior)
  const bk = el.querySelector('#lc-back'); if (bk) bk.onclick = (e) => { if (C.S.lcBackHist && history.length > 1) { e.preventDefault(); history.back(); } };
  const again = () => renderFicha(el, id, C);
  const acx = el.querySelector('#lc-acx'); if (acx) acx.onclick = () => { try { sessionStorage.removeItem('sq-acuerdo'); } catch { /* da igual */ } acx.closest('.lc-ac').remove(); };
  el.querySelectorAll('[data-arch]').forEach((b) => b.onclick = async () => { try { window.open(st.ver(b.dataset.arch), '_blank', 'noopener'); } catch (e) { C.err(e); } });
  el.querySelectorAll('img[data-foto]').forEach(async (im) => { try { im.src = await st.url(im.dataset.foto); im.onclick = () => window.open(st.ver(im.dataset.foto), '_blank', 'noopener'); } catch (e) { im.alt = 'sin acceso'; } });
  const subir = async (files, tipo) => {
    for (const file of files) {
      if (file.size > 25 * 1024 * 1024) { C.toast(`«${file.name}» pasa de 25 MB`); continue; }
      try {
        const ref = await st.upload(EMPRESA(), id, file);
        const { error } = await sb.from('local_archivos').insert({ company_id: EMPRESA(), local_id: id, tipo, ref, nombre: file.name, subido_por: C.S.me.email });
        if (error) throw error;
      } catch (e) { C.err(e); return; }
    }
    C.toast(tipo === 'plano' ? 'Plano guardado' : 'Fotos guardadas'); again();
  };
  el.querySelectorAll('[data-pedir]').forEach((b) => b.onclick = () => MS.pedirModal(C, b.dataset.pedir, { id, nombre: l.nombre }, [], again));
  MS.bindPeticiones(el, C, again);
  const pf = el.querySelector('#lc-plano-f');
  if (pf) { el.querySelector('#lc-plano-up').onclick = () => pf.click(); pf.onchange = () => pf.files.length && subir([pf.files[0]], 'plano'); }
  const ff = el.querySelector('#lc-foto-f');
  if (ff) { el.querySelector('#lc-foto-up').onclick = () => ff.click(); ff.onchange = () => ff.files.length && subir([...ff.files], 'foto'); }
  el.querySelectorAll('[data-fdel]').forEach((b) => b.onclick = async (ev) => { ev.stopPropagation(); if (!confirm('¿Quitar esta foto de la ficha?')) return; const { error } = await sb.from('local_archivos').delete().eq('company_id', EMPRESA()).eq('id', +b.dataset.fdel); if (error) return C.err(error); again(); });
  if (tab === 'cuenta') PG.bindFicha(el, id, l, C);
  el.querySelector('[data-explota]')?.addEventListener('click', () => { C.S.lcSub.explota = 'datos'; el.querySelector('.lc-tabs [data-tab="explota"]')?.click(); });
  if (tab === 'explota') CE.abrir(el, id, l, C, again).catch((e) => { const c = el.querySelector('#ce-cab'); if (c) c.innerHTML = '<div class="card"><div class="empty">No se ha podido cargar la cuenta de explotación. Vuelve a abrir la pestaña.</div></div>'; C.err(e); });
  if (tab === 'google') { if (subs.length && (C.S.lcSub.google || 'resumen') !== 'resumen') GR.bindOpcion(el, C, again); else GR.bindFichaGoogle(el, id, C, again); }
  const gg = el.querySelector('#lc-gest'); if (gg) gg.onclick = () => abrirSeguimiento(C, { local: l, locales: [l], tipo: 'conversacion', tema: TEMA_GOOGLE, hecho: again }).catch((e) => C.err(e));
  if (tab === 'contratos') CT.bindFicha(el, ct, C, again);
  if (tab === 'firmas') PU.bindFicha(el, l, fqd, fir, C, again);
  const sgEl = el.querySelector('#lc-seg'); if (sgEl) SG.fichaSeguimiento(sgEl, l, eventos, puede, C, again).then(() => { if (sgEl.isConnected) pintaSub(el, tab, subs); }).catch((e) => { sgEl.innerHTML = '<div class="card"><div class="empty">No se ha podido cargar el historial. Vuelve a abrir la pestaña.</div></div>'; C.err(e); });
  const rtEl = el.querySelector('#lc-retro'); if (rtEl) RT.fichaRetro(rtEl, id, puede, C, again).catch((e) => C.err(e));
  if (tab === 'franquiciado') FQ.bind(el, id, C, again);
  // Aviso de datos que faltan en la ficha, para quien la abra (Jaime 22/12)
  const avisaFalta = () => FQ.repintaAviso(el, FQ.faltan(fqd, l, !l.propio && actual?.modelo === 'franquicia'), tab, el.querySelector('.sub2 [aria-selected="true"]')?.dataset.sub || SUBS[tab]?.[0][0], isAdmin() || puede.has('datos'), C, (t, s) => { C.S.lcTab = t; C.S.lcSub[t] = s; C.S.lcArriba = true; again(); });
  avisaFalta();
  C.bindMenu?.(el);
  el.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { C.S.lcTab = b.dataset.tab; C.S.lcArriba = true; again(); });
  el.querySelector('.sub2').onclick = (e) => { const b = e.target.closest('[data-sub]'); if (!b) return;
    C.S.lcSub[tab] = b.dataset.sub; pintaSub(el, tab, subs); avisaFalta(); el.scrollTop = 0; el.querySelector(`.sub2 [data-sub="${b.dataset.sub}"]`)?.focus({ preventScroll: true });
    if (tab === 'google') { C.S.lcArriba = true; again(); } };
  el.querySelectorAll('[data-open]').forEach((r) => r.onclick = () => C.openItem(+r.dataset.open));
  el.querySelectorAll('[data-xima]').forEach((r) => r.onclick = () => { location.href = 'xima.html#proyecto-' + encodeURIComponent(r.dataset.xima); });
  const xsel = el.querySelector('#lc-xsel');
  if (xsel) {
    sb.from('xima_docs').select('id, nombre:data->>nombre').eq('company_id', EMPRESA()).eq('col', 'projects').is('data->>local_id', null).order('id').then(({ data }) => {
      const list = (data || []).sort((a, z) => String(a.nombre || '').localeCompare(String(z.nombre || '')));
      xsel.innerHTML = list.length ? '<option value="">—</option>' + list.map((x) => `<option value="${esc(x.id)}">${esc(x.nombre || x.id)}</option>`).join('') : '<option value="">No hay estudios sin local (o no tienes Xima)</option>';
    });
    el.querySelector('#lc-xgo').onclick = async () => {
      if (!xsel.value) return;
      const { error } = await sb.rpc('local_xima_enlazar', { p_doc: xsel.value, p_local: id });
      if (error) return C.err(error);
      C.toast('Estudio enlazado'); again();
    };
  }
  const upd = async (patch) => { const { error } = await sb.from('locales').update({ ...patch, updated_by: C.S.me.email }).eq('company_id', EMPRESA()).eq('id', id); if (error) { C.err(error); return false; } C.toast('Guardado'); return true; };
  el.querySelectorAll('[data-k]').forEach((x) => x.onchange = async () => { let v = x.value.trim(); if (x.dataset.k === 'm2') v = v ? +v.replace(',', '.') : null; if (await upd({ [x.dataset.k]: v === '' ? null : v })) { l[x.dataset.k] = v || null; avisaFalta(); } if (['estado', 'nombre', 'ubicacion', 'carpeta'].includes(x.dataset.k)) again(); });
  const rs = el.querySelector('#lc-resp');
  if (rs) rs.onchange = async () => {
    const nom = rs.value ? (C.S.members || []).find((m) => m.email.toLowerCase() === rs.value)?.name : 'nadie';
    if (!(await C.confirmBox('Cambiar quién lo lleva', `El local pasará a ${nom}. Queda anotado en el historial y desde ahora lo verá en sus salones.`))) { again(); return; }
    const { error } = await sb.rpc('local_cambiar_responsable', { p_local: id, p_email: rs.value || null });
    if (error) return C.err(error);
    C.toast('Cambiado'); again();
  };
  const fc = el.querySelector('#lc-fincto');
  if (fc && actual) fc.onchange = async () => {
    const { error } = await sb.from('local_etapas').update({ fin_contrato: fc.value || null, updated_by: C.S.me.email }).eq('company_id', EMPRESA()).eq('id', actual.id);
    if (error) { C.err(error); again(); return; }
    await sb.from('local_eventos').insert({ company_id: EMPRESA(), local_id: id, tipo: 'cambio', fecha: hoy(), texto: 'Fin del contrato: ' + (fc.value ? fd(fc.value) : 'sin indicar'), autor_email: C.S.me.email.toLowerCase(), autor: C.S.me.name });
    C.toast('Guardado'); again();
  };
  const fq = el.querySelector('#lc-franq');
  if (fq && actual) fq.onchange = async () => {
    const { error } = await sb.from('local_etapas').update({ franquiciador: fq.value || null, updated_by: C.S.me.email }).eq('company_id', EMPRESA()).eq('id', actual.id);
    if (error) { C.err(error); again(); return; }
    await sb.from('local_eventos').insert({ company_id: EMPRESA(), local_id: id, tipo: 'cambio', fecha: hoy(), texto: 'Franquiciador: ' + (fq.value ? socNom(fq.value) : 'sin indicar'), autor_email: C.S.me.email.toLowerCase(), autor: C.S.me.name });
    C.toast('Guardado');
  };
  const rv = el.querySelector('#lc-revok'); if (rv) rv.onclick = async () => { if (await upd({ revisar: false })) again(); };
  const etf = el.querySelector('#lc-etf');
  if (etf) etf.onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(etf); const re = f.get('resp'); const mm = (C.S.members || []).find((x) => x.email === re);
    const row = { company_id: EMPRESA(), local_id: id, desde: f.get('desde'), marca: f.get('marca') || null, modelo: f.get('modelo'), titular: f.get('titular') || null, tercero_x3: f.get('tercero_x3') || null, franquiciador: f.get('modelo') === 'franquicia' ? (f.get('franquiciador') || null) : null, responsable: mm?.name || null, responsable_email: re ? re.toLowerCase() : null, renta: f.get('renta') ? +String(f.get('renta')).replace(',', '.') : null, notas: f.get('notas') || null, origen: 'synqalia', updated_by: C.S.me.email };
    // mismo titular (cambia la marca o quién lo lleva): sigue el mismo franquiciado
    if (row.modelo === 'franquicia' && actual?.modelo === 'franquicia' && (row.titular || '') === (actual.titular || '')) { row.franq_persona_id = actual.franq_persona_id; row.franq_empresa_id = actual.franq_empresa_id; }
    if (!(await C.confirmBox('Abrir etapa', 'La etapa actual se cerrará con esta fecha y el local pasará a mostrar estos datos.'))) return;
    const { error } = await sb.from('local_etapas').insert(row); if (error) return C.err(error); again();
  };
  const cof = el.querySelector('#lc-cof');
  if (cof) cof.onsubmit = async (e) => { e.preventDefault(); const f = new FormData(cof); const { error } = await sb.from('local_codigos').insert({ company_id: EMPRESA(), local_id: id, sistema: f.get('sistema'), codigo: String(f.get('codigo')).trim(), nombre: f.get('nombre') || null, verificado: true, updated_by: C.S.me.email }); if (error) return C.err(error); again(); };
  el.querySelectorAll('[data-cok]').forEach((b) => b.onclick = async () => { const { error } = await sb.from('local_codigos').update({ verificado: true, nota: null, updated_by: C.S.me.email }).eq('company_id', EMPRESA()).eq('id', +b.dataset.cok); if (error) return C.err(error); again(); });
  el.querySelectorAll('[data-cdel]').forEach((b) => b.onclick = async () => { if (!(await C.confirmBox('Quitar código', 'Las importaciones dejarán de casar este código con el local.'))) return; const { error } = await sb.from('local_codigos').delete().eq('company_id', EMPRESA()).eq('id', +b.dataset.cdel); if (error) return C.err(error); again(); });
}

/* ---------- permisos por sección (solo administrador) ---------- */
export async function renderPermisos(el, sid, ctx) {
  C = ctx || C; css();
  const { data, error } = await C.sb.from('red_permisos').select('*').eq('company_id', EMPRESA());
  if (error) return C.err(error);
  const has = (p, s) => (data || []).some((r) => r.perfil === p && r.seccion === s && r.editar);
  const PERF = [['am', 'Área manager (sus locales)'], ['works', 'Works'], ['expansion', 'Expansión']];
  el.innerHTML = `<div class="page">${C.headHtml('', 'Qué sección puede cambiar cada perfil. Ver, lo ven todos los que tienen acceso al local.')}
    <div class="card"><table class="lc-t lc-perm"><thead><tr><th>Sección</th>${PERF.map(([, t]) => `<th>${esc(t)}</th>`).join('')}</tr></thead><tbody>
    ${SECCIONES.map((s) => `<tr><td>${esc(SEC_TXT[s])}</td>${PERF.map(([p]) => `<td><input type="checkbox" data-p="${p}" data-s="${s}" ${has(p, s) ? 'checked' : ''}></td>`).join('')}</tr>`).join('')}
    </tbody></table><p class="sub" style="margin-top:10px">Quién ve cada local: tú todos; cada área manager los que lleva hoy; Works todos los propios y los franquiciados con obra; Expansión los que estudia o abre y, después de la firma, los que tienen su ficha enlazada (en lectura).</p></div><div id="ct-perm" style="display:grid;gap:10px;margin-top:10px"></div></div>`;
  CT.permisosContratos(el.querySelector('#ct-perm'), C).catch((e) => C.err(e));
  C.bindMenu?.(el);
  el.querySelectorAll('[data-p]').forEach((x) => x.onchange = async () => {
    const { error: e2 } = await C.sb.from('red_permisos').upsert({ company_id: EMPRESA(), perfil: x.dataset.p, seccion: x.dataset.s, editar: x.checked }, { onConflict: 'company_id,perfil,seccion' });
    if (e2) { C.err(e2); x.checked = !x.checked; } else C.toast('Guardado');
  });
}
