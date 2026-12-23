/* Synqalia · Educación (20/12/2026): el planning de formación de la red (antes «FormaProv») como grupo de Equipo.
   - Planning: el mes en cuadrícula, una columna por formador (propios, colaboradores como GHD o Wella, externos), como el Excel.
   - Formaciones: lista con cupo, mínimo, lista de espera y riesgo de cancelación. Ficha de cada formación con su enlace
     público de inscripción (formacion.html), apuntar personas, pasar lista, horas a RRHH y notas.
   - Convocatorias: correo a los encargados de los salones destinatarios y a sus área managers. Se pone en cola y sale en
     segundo plano (función «educacion»); cada destinatario recibe el suyo con el enlace de inscripción.
   - Recursos (formadores), Salones y encargados (contactos de cada local), Horas para RRHH y Permisos.
   A quién va dirigida una formación: propios/franquicias, marcas, zonas, área managers y salones sueltos, sobre los locales
   de Synqalia en explotación (no hay otra lista de salones). Quién ve y hace qué lo decide la base de datos (edu_rol). */
import * as FB from './franq-buscar.js?v=1';
import * as RL from './red-lista.js?v=20261223fqb';

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
export const ES = 'educacion';
export const esEdu = (sid) => sid === ES;

/* ---------- fechas ---------- */
const hoy0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const D = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const diff = (d) => Math.round((d - hoy0()) / 864e5);
const fmt = (d) => d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtS = (d) => d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const fdt = (t) => new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const rel = (d) => { const n = diff(d); if (n === 0) return 'hoy'; if (n === 1) return 'mañana'; if (n === -1) return 'ayer'; return n > 0 ? `en ${n} días` : `hace ${-n} días`; };
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const nf = (n) => Number(n || 0).toLocaleString('es-ES', { useGrouping: 'always', maximumFractionDigits: 2 });
function laborables(start, n) { const out = []; const d = new Date(start); while (out.length < n) { if (d.getDay() % 6) out.push(new Date(d)); d.setDate(d.getDate() + 1); } return out; }
function rango(a, b) { if (b < a) [a, b] = [b, a]; const out = []; const d = new Date(a); while (d <= b) { if (d.getDay() % 6) out.push(new Date(d)); d.setDate(d.getDate() + 1); } return out; }

/* ---------- horario (Canarias = Península − 1 h todo el año) ---------- */
const mover = (t, h) => { const [H, M] = t.split(':').map(Number); const m = ((H + h) * 60 + M + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
function horaEn(s, region) { if (!s.hIni) return ''; const d = (s.tz || 'peninsula') === region ? 0 : region === 'canarias' ? -1 : 1; return `${mover(s.hIni, d)}${s.hFin ? '–' + mover(s.hFin, d) : ''} h`; }
function horario(s, regiones) {
  if (!s.hIni) return s.horarioTxt || '';
  const R = regiones instanceof Set ? regiones : new Set(regiones || []);
  if (R.size !== 1 || s.online) return `${horaEn(s, 'peninsula')} Península · ${horaEn(s, 'canarias')} Canarias`;
  const r = [...R][0]; return horaEn(s, r) + (r === 'canarias' ? ' (hora canaria)' : '');
}
function horasEntre(a, b) { if (!a || !b) return null; const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); const d = (h2 * 60 + m2 - h1 * 60 - m1) / 60; return d > 0 ? Math.round(d * 4) / 4 : null; }

/* ---------- destinatarios (misma regla que edu_elegible en la base de datos) ---------- */
const AUDK = ['modelos', 'marcas', 'zonas', 'ams', 'salones'];
const audVacia = (a) => !a || AUDK.every((k) => !(a[k] || []).length);
function elegible(a0, l) {
  const a = a0 || {}; const L = (k) => (Array.isArray(a[k]) ? a[k] : []);
  const [m, b, z, am, sl] = AUDK.map(L);
  if (!m.length && !b.length && !z.length && !am.length && !sl.length) return true;
  const f = (m.length + b.length + z.length + am.length > 0) && (!m.length || m.includes(l.propio ? 'propio' : 'franquicia'))
    && (!b.length || b.includes(l.marca)) && (!z.length || z.includes(l.zona)) && (!am.length || am.includes(l.am_email));
  return f || sl.includes(String(l.id));
}
function audTexto(a0) {
  const a = a0 || {}; const p = [];
  if ((a.modelos || []).length === 1) p.push(a.modelos[0] === 'propio' ? 'Salones propios' : 'Franquicias');
  if ((a.marcas || []).length) p.push(a.marcas.slice().sort().join(', '));
  if ((a.zonas || []).length) p.push(a.zonas.map((z) => 'Zona ' + z).join(', '));
  if ((a.ams || []).length) p.push(a.ams.map((e) => 'Área de ' + (E.amNombre[e] || e)).join(', '));
  if ((a.salones || []).length) p.push((p.length ? '+ ' : '') + a.salones.length + ' salón(es) concretos');
  return p.join(' · ') || 'Toda la red';
}

/* ---------- constantes ---------- */
const NIVELES = { 1: { c: '#558ED5', n: 'Nivel 1' }, 2: { c: '#F79646', n: 'Nivel 2' }, 3: { c: '#D60093', n: 'Nivel 3' }, 4: { c: '#92D050', n: 'Nivel 4' } };
const TIPOS = { propio: 'Formador propio', colaborador: 'Colaborador / proveedor', externo: 'Persona externa' };
const ROLES = { formacion: 'Equipo de Formación', rrhh: 'RRHH', am: 'Área manager', consulta: 'Consulta' };
const MOTIVOS = ['Visitas a salones', 'Reunión', 'Preparación de formación', 'Seminario / evento', 'Escuela', 'Inventario', 'Vacaciones', 'Viaje', 'Otro'];
const RRHH = { pendiente: 'Pendiente de decidir', regularizar: 'Regularizar en nómina/cuadrante', recupera: 'Recupera horas en salón', justificada: 'Ausencia justificada' };
const SECS = [
  ['planning', 'Planning', 'todos'], ['formaciones', 'Formaciones', 'todos'], ['convocatorias', 'Convocatorias', 'formacion'],
  ['recursos', 'Recursos y formadores', 'formacion'], ['salones', 'Salones y encargados', 'formacion'], ['horas', 'Horas para RRHH', 'rrhh'],
  ['permisos', 'Permisos', 'formacion'],
];

/* ---------- estado ---------- */
const E = {
  rol: null, t: 0, RES: [], SAL: [], SES: [], CONV: [], ENV: {}, PERM: [], amNombre: {}, salById: {},
  y: hoy0().getFullYear(), m: hoy0().getMonth() + 1, resF: 'all', verBloq: true, para: { marca: '', zona: '' },
  lista: { q: '', nivel: '', tipo: '', st: '', cuando: 'proximas' }, comp: { tipo: 'convocatoria', ids: [] }, aEnc: true, aAm: true, extra: '',
  resTipo: '', salQ: '', salF: { marca: '', zona: '', modelo: '', contacto: '' }, horasF: 'pendiente', ag: null,
};
const F = () => E.rol === 'formacion';
const puedeApuntar = () => ['formacion', 'rrhh', 'am'].includes(E.rol);
const nombreR = (r) => !r ? '—' : r.tipo === 'colaborador' ? r.empresa : `${r.nombre} ${r.apellidos}`.trim();
const subR = (r) => !r ? '' : r.tipo === 'propio' ? 'Propio' + (r.sede ? ' · ' + r.sede : '') : r.tipo === 'colaborador' ? 'Colaborador' : 'Externo' + (r.empresa ? ' · ' + r.empresa : '');
const RM = (id) => E.RES.find((r) => r.id === id);
const SM = (id) => E.SES.find((s) => s.id === id);
const esForm = (s) => s.tipo === 'formacion';
const libres = (s) => Math.max(0, s.max - s.ins.length);
const horasTot = (s) => s.hDia * s.fechas.length;
const salonesDe = (s) => E.SAL.filter((l) => elegible(s.aud, l));
const regionesDe = (s) => new Set(salonesDe(s).map((l) => l.region));
const hTxt = (s) => horario(s, regionesDe(s));
const paraFiltro = (s, marca, zona) => (!marca && !zona) || salonesDe(s).some((l) => (!marca || l.marca === marca) && (!zona || l.zona === zona));
const proximas = () => E.SES.filter((s) => esForm(s) && s.estado !== 'cancelada' && diff(s.inicio) >= 0).sort((a, b) => a.inicio - b.inicio);
const enlace = (tok) => `${location.origin}/formacion.html?s=${tok}`;
const enlaceConv = (tok) => `${location.origin}/formacion.html?c=${tok}`;
function sem(s) {
  if (!esForm(s)) return null;
  if (s.estado === 'cancelada') return { c: 'mute', t: 'Cancelada', k: 'x' };
  const n = diff(s.inicio), i = s.ins.length;
  if (diff(s.fin) < 0) return { c: 'info', t: 'Realizada', k: 'd' };
  if (n < 0) return { c: 'info', t: 'En curso', k: 'g' };
  if (i >= s.max) return { c: 'ok', t: 'Completa', k: 'g' };
  if (i < s.min && n <= 10) return { c: 'bad', t: 'Riesgo de cancelación', k: 'r' };
  if (i < s.min) return { c: 'warn', t: 'Por debajo del mínimo', k: 'a' };
  return { c: 'ok', t: 'Confirmada', k: 'g' };
}
function contraste(hex) { if (!hex) return '#141a2e'; const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16); return (r * 299 + g * 587 + b * 114) / 1000 < 150 ? '#fff' : '#141a2e'; }
function colorCelda(s) { let bg = s.color; if (!bg || bg === 'FFFFFF') bg = s.tipo === 'festivo' ? '7F7F7F' : s.nivel ? NIVELES[s.nivel].c.slice(1) : 'E6EAFC'; return `background:#${bg};color:${contraste(bg)}`; }

/* ---------- estilos (variables de Synqalia) ---------- */
function css() {
  RL.css();
  if (document.getElementById('ed-css')) return;
  const s = document.createElement('style'); s.id = 'ed-css';
  s.textContent = `
  .ed-pill { display:inline-flex; align-items:center; gap:4px; font-size:12px; font-weight:700; padding:2px 9px; border-radius:999px; background:var(--soft); color:var(--muted); white-space:nowrap; border:1px solid transparent; }
  .ed-pill.ok { background:#e6f4ea; color:#15803d; } .ed-pill.bad { background:#fdecea; color:#b91c1c; } .ed-pill.warn { background:#fff7ed; color:#b45309; }
  .ed-pill.info { background:var(--accent-soft); color:var(--accent); } .ed-pill.mute { background:var(--soft); color:var(--muted); border-color:var(--line); }
  label.ed-pill { cursor:pointer; } label.ed-pill input { display:none; }
  .ed-nv { display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:6px; vertical-align:0; }
  .ed-wrap { overflow:auto; max-height:calc(100vh - 250px); border:1px solid var(--line); border-radius:14px; background:var(--panel); }
  table.ed-plan { border-collapse:separate; border-spacing:0; font-size:11.5px; min-width:100%; }
  .ed-plan th { position:sticky; top:0; background:var(--ink); color:var(--panel); font-weight:600; padding:7px 6px; min-width:128px; text-align:center; z-index:3; border-right:1px solid rgba(255,255,255,.12); font-size:11.5px; }
  .ed-plan th.col { background:#4a5170; } .ed-plan th small { display:block; font-weight:400; opacity:.7; font-size:10px; }
  .ed-plan th[data-ag] { cursor:pointer; } .ed-plan th[data-ag]:hover { text-decoration:underline; }
  .ed-plan th.d, .ed-plan td.d { position:sticky; left:0; z-index:4; min-width:62px; width:62px; }
  .ed-plan td.d { background:var(--soft); font-weight:600; z-index:2; color:var(--muted); text-align:left; padding:4px 6px; border-right:1px solid var(--line); }
  .ed-plan td.d b { color:var(--ink); font-size:13px; margin-right:3px; }
  .ed-plan td { border-bottom:1px solid var(--line); border-right:1px solid var(--line); padding:2px; height:38px; vertical-align:top; }
  .ed-plan tr.we td { background:#eceef4; } .ed-plan tr.we td.d { background:#e3e6ee; }
  .ed-plan tr.hoy td.d { background:var(--accent); color:#fff; } .ed-plan tr.hoy td.d b { color:#fff; } .ed-plan tr.hoy td { border-top:2px solid var(--accent); }
  .ed-plan tr.pas td:not(.d) { background:#eef0f4; } .ed-plan tr.pas .ed-c { opacity:.45; filter:grayscale(.5); } .ed-plan tr.pas .ed-c:hover { opacity:.85; }
  .ed-plan td[data-new] { cursor:pointer; } .ed-plan td[data-new]:hover { background:var(--accent-soft); }
  .ed-c { border-radius:6px; padding:3px 5px; min-height:32px; cursor:pointer; position:relative; line-height:1.25; font-weight:500; overflow:hidden; margin-bottom:2px; }
  .ed-c:hover { outline:2px solid var(--accent); } .ed-c.cx { text-decoration:line-through; opacity:.75; }
  .ed-c.blk, .ed-hatch { background:repeating-linear-gradient(45deg,#e3e6ee 0 6px,#f5f6fa 6px 12px) !important; color:#4a5170; font-style:italic; }
  .ed-c .bd { position:absolute; right:3px; bottom:2px; font-size:10px; font-weight:700; padding:0 4px; border-radius:6px; background:rgba(255,255,255,.92); color:#222; }
  .ed-c .bd.r { background:#b91c1c; color:#fff; } .ed-c .bd.a { background:#f2b33d; color:#222; } .ed-c .bd.g { background:#15803d; color:#fff; }
  .ed-leg { display:flex; gap:10px; flex-wrap:wrap; margin:10px 0 0; font-size:12px; color:var(--muted); }
  .ed-leg span { display:inline-flex; align-items:center; gap:5px; } .ed-leg i { width:12px; height:12px; border-radius:3px; display:inline-block; }
  .ed-mes { display:flex; align-items:center; gap:6px; } .ed-mes b { min-width:140px; text-align:center; font-size:15px; }
  .ed-cards { display:grid; gap:10px; }
  .ed-card { background:var(--panel); border:1px solid var(--line); border-radius:14px; padding:9px 12px; }
  .ed-card.clic { cursor:pointer; } .ed-card.clic:hover { border-color:var(--accent); } .ed-card.pas { opacity:.6; }
  .ed-card .tt { font-weight:700; font-size:14.5px; } .ed-card .mt { color:var(--muted); font-size:12.5px; margin-top:3px; line-height:1.45; }
  .ed-row { display:flex; justify-content:space-between; align-items:flex-start; gap:10px; }
  .ed-bar { height:7px; background:var(--soft); border-radius:4px; overflow:hidden; margin-top:8px; } .ed-bar i { display:block; height:100%; border-radius:4px; }
  .ed-alert { border-left:4px solid var(--bad); }
  .ed-sheet { width:min(720px,100%) !important; max-height:calc(100vh - 32px); overflow:auto; gap:10px !important; }
  .ed-sheet.wide { width:min(980px,100%) !important; }
  .ed-sheet h3 { display:flex; align-items:center; gap:6px; padding-right:30px; }
  .ed-x { position:absolute; right:12px; top:10px; border:0; background:none; font-size:22px; cursor:pointer; color:var(--muted); }
  .ed-sheet .box-in { position:relative; }
  .ed-g2 { display:grid; grid-template-columns:1fr 1fr; gap:10px; } @media (max-width:640px) { .ed-g2 { grid-template-columns:1fr; } }
  .ed-btns { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  .ed-chk { display:flex; gap:8px; align-items:center; font-size:13.5px; padding:4px 0; cursor:pointer; }
  .ed-chk input { width:auto; }
  .ed-sec { font-size:11px; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); font-weight:700; margin:2px 0 6px; }
  .ed-ins { border-top:1px solid var(--line); padding:9px 0; } .ed-ins:first-of-type { border-top:0; }
  .ed-link { display:flex; gap:6px; align-items:center; background:var(--soft); border:1px solid var(--line); border-radius:10px; padding:6px 8px; margin-top:8px; }
  .ed-link code { flex:1; font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ed-nota { border-left:3px solid var(--line); padding:4px 10px; margin:6px 0; font-size:13.5px; white-space:pre-wrap; }
  .ed-aud { display:grid; gap:10px; }
  .ed-aud details { border:1px solid var(--line); border-radius:10px; background:var(--panel); }
  .ed-aud summary { cursor:pointer; padding:8px 10px; font-size:13px; display:flex; justify-content:space-between; gap:8px; list-style:none; }
  .ed-aud summary::-webkit-details-marker { display:none; }
  .ed-aud summary span { color:var(--muted); font-size:11px; letter-spacing:.04em; text-transform:uppercase; font-weight:700; }
  .ed-aud .opts { max-height:200px; overflow:auto; padding:4px 10px 8px; border-top:1px solid var(--line); columns:2 220px; }
  .ed-aud .opts label { display:flex; gap:6px; align-items:center; font-size:13px; padding:2px 0; break-inside:avoid; cursor:pointer; }
  .ed-aud .opts input { width:auto; }
  .ed-sum { background:var(--accent-soft); border-radius:10px; padding:8px 12px; font-size:13px; }
  .ed-sum a { color:var(--accent); font-weight:600; cursor:pointer; }
  .ed-tz { background:var(--soft); border:1px solid var(--line); border-radius:10px; padding:8px 12px; font-size:13px; display:grid; gap:3px; }
  .ed-lst { display:grid; gap:6px; font-size:12.5px; max-height:220px; overflow:auto; } .ed-lst b { font-size:13px; }
  .ed-cal { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)) repeat(2,minmax(0,.55fr)); gap:4px; }
  .ed-cal .h { font-size:11px; color:var(--muted); text-align:center; font-weight:700; padding:2px; }
  .ed-cal .day { background:var(--panel); border:1px solid var(--line); border-radius:8px; min-height:78px; padding:4px; cursor:pointer; font-size:11px; position:relative; user-select:none; min-width:0; overflow:hidden; }
  .ed-cal .day.we { background:#eceef4; } .ed-cal .day.out { visibility:hidden; } .ed-cal .day.pas { opacity:.45; }
  .ed-cal .day.sel { outline:2px solid var(--accent); background:var(--accent-soft); }
  .ed-cal .day.hoy .n { background:var(--accent); color:#fff; border-radius:10px; padding:0 6px; }
  .ed-cal .n { font-weight:700; font-size:12px; display:inline-block; }
  .ed-cal .ev { border-radius:4px; padding:1px 4px; margin-top:2px; line-height:1.2; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .ed-selbar { position:sticky; bottom:0; background:var(--ink); color:var(--panel); border-radius:12px; padding:9px 12px; display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
  .ed-selbar .input { width:auto; font-size:12.5px; }
  .ed-stack { display:flex; height:12px; border-radius:6px; overflow:hidden; background:var(--soft); min-width:140px; }
  .ed-mail { border:1px solid var(--line); border-radius:14px; overflow:hidden; background:var(--panel); }
  .ed-mail .mh { padding:10px 14px; border-bottom:1px solid var(--line); font-size:13px; background:var(--soft); }
  .ed-mail .mb { padding:14px; font-size:13.5px; line-height:1.5; display:grid; gap:10px; }
  .ed-mail .ms { border:1px solid var(--line); border-radius:10px; padding:8px 10px; }
  .ed-cta { display:inline-block; background:var(--accent); color:#fff; border-radius:9px; padding:8px 14px; font-weight:700; width:max-content; }
  .ed-tpl { width:100%; min-height:160px; font-family:ui-monospace,Menlo,monospace; font-size:12px; }
  .ed-vacio { text-align:center; color:var(--muted); padding:28px 10px; }
  .ed-intro { color:var(--muted); font-size:13px; margin:0 0 8px; }
  `;
  document.head.appendChild(s);
}

/* ---------- datos ---------- */
async function todas(q) {
  const out = []; for (let i = 0; ; i += 1000) { const { data, error } = await q().range(i, i + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) return out; }
}
async function cargar(force) {
  if (!force && E.t && Date.now() - E.t < 60000) return;
  const sb = C.sb;
  const { data: rol, error: re } = await sb.rpc('edu_rol'); if (re) throw re;
  E.rol = rol || 'none';
  if (E.rol === 'none') { E.t = Date.now(); return; }
  const desde = iso(new Date(hoy0().getFullYear() - 1, hoy0().getMonth(), 1));
  const [res, sal, ses, ins, notas, fq] = await Promise.all([
    todas(() => sb.from('edu_recursos').select('*').order('orden')),
    sb.rpc('edu_salones'),
    todas(() => sb.from('edu_sesiones').select('*').gte('fin', desde).order('inicio')),
    todas(() => sb.from('edu_inscripciones').select('*').neq('estado', 'cancelado').order('created_at')),
    todas(() => sb.from('edu_notas').select('*').order('created_at')),
    FB.nombres(C, EMPRESA()),
  ]);
  if (sal.error) throw sal.error;
  E.RES = res.sort((a, b) => (a.tipo === 'propio' ? 0 : 1) - (b.tipo === 'propio' ? 0 : 1) || a.orden - b.orden || nombreR(a).localeCompare(nombreR(b)));
  E.SAL = (sal.data || []).map((l) => ({ ...l, fq: fq.get(l.id) || '' })).sort((a, b) => a.nombre.localeCompare(b.nombre));
  E.salById = Object.fromEntries(E.SAL.map((l) => [l.id, l]));
  E.amNombre = {}; E.SAL.forEach((l) => { if (l.am_email) E.amNombre[l.am_email] = l.am_nombre || l.am_email; });
  const porS = {}; ins.forEach((e) => (porS[e.sesion_id] ||= []).push(e));
  const nPorS = {}; notas.forEach((n) => (nPorS[n.sesion_id] ||= []).push(n));
  E.SES = ses.map((s) => {
    const fechas = (s.dias || []).map(D).sort((a, b) => a - b); const mias = porS[s.id] || [];
    return { id: s.id, tipo: s.tipo, res: s.recurso_id, fechas, inicio: fechas[0], fin: fechas[fechas.length - 1], titulo: s.titulo, nivel: s.nivel, color: s.color,
      online: s.online, max: s.plazas_max, min: s.plazas_min, hDia: +s.horas_dia, horarioTxt: s.horario_texto || '', hIni: s.hora_inicio ? s.hora_inicio.slice(0, 5) : '',
      hFin: s.hora_fin ? s.hora_fin.slice(0, 5) : '', tz: s.zona_horaria || 'peninsula', aud: s.destinatarios || {}, lugar: s.lugar || '', modelo: s.modelo || '',
      llevar: s.llevar || [], estado: s.estado, token: s.token,
      ins: mias.filter((e) => e.estado === 'inscrito'), espera: mias.filter((e) => e.estado === 'espera'), notas: nPorS[s.id] || [] };
  }).filter((s) => s.fechas.length);
  if (F()) {
    const [cv, pm, env] = await Promise.all([
      sb.from('edu_convocatorias').select('*').order('created_at', { ascending: false }).limit(100),
      sb.from('edu_permisos').select('*').order('email'),
      todas(() => sb.from('edu_envios').select('convocatoria_id,estado').not('convocatoria_id', 'is', null)),
    ]);
    E.CONV = cv.data || []; E.PERM = pm.data || [];
    E.ENV = {}; env.forEach((x) => { const o = (E.ENV[x.convocatoria_id] ||= { pendiente: 0, enviado: 0, error: 0, omitido: 0 }); o[x.estado] = (o[x.estado] || 0) + 1; });
  }
  E.t = Date.now();
}
async function recargar() { E.t = 0; await cargar(true); }
async function hacer(fn, ok) {
  try { const r = await fn(); if (ok) C.toast(typeof ok === 'function' ? ok(r) : ok); return r; }
  catch (e) { C.err(e); throw e; }
}
const q = async (p) => { const { data, error } = await p; if (error) throw error; return data; };

/* ---------- menú lateral y navegación ---------- */
export function sideButtons(sid, cur) {
  if (!esEdu(sid)) return '';
  const rol = E.rol || (C?.S?.me?.role === 'admin' ? 'formacion' : null);
  const ve = (k) => k === 'todos' ? true : k === 'rrhh' ? ['formacion', 'rrhh'].includes(rol) : rol === 'formacion';
  return SECS.filter(([, , k]) => ve(k)).map(([id, t]) => `<button data-edv="${id}" aria-current="${cur('edu', id)}">${esc0(t)}</button>`).join('');
}
const esc0 = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function goView(sec) { location.hash = 'edu-' + sec; }

let pintado = null, turno = 0;
export async function render(el, v, ctx) {
  C = ctx; css(); const mio = ++turno;
  const sec = v.id || 'resumen';
  const titulo = sec === 'resumen' ? 'Educación' : (SECS.find((x) => x[0] === sec)?.[1] || 'Educación');
  el.innerHTML = C.headHtml(titulo, 'Planning de formación de la red') + '<div class="content" id="ed-body"><p class="ed-vacio">Cargando…</p></div>';
  C.bindMenu(el);
  const body = el.querySelector('#ed-body');
  try { await cargar(); } catch (e) { body.innerHTML = `<p class="ed-vacio">No se ha podido cargar Educación: ${esc(e.message || e)}</p>`; return; }
  if (mio !== turno || !el.isConnected) return;   // se cambió de pantalla mientras cargaba
  if (pintado !== E.rol) { pintado = E.rol; C.renderMain(); return; }   // el menú depende del rol
  if (E.rol === 'none') { body.innerHTML = '<p class="ed-vacio">No tienes acceso al grupo Educación. Pide acceso al administrador.</p>'; return; }
  const sub = el.querySelector('.band .head p'); if (sub) sub.innerHTML = `Planning de formación de la red · <b>${esc(ROLES[E.rol] || E.rol)}</b>`;
  pintar(body, sec);
}
function pintar(body, sec) {
  const S = { resumen: vResumen, planning: vPlanning, formaciones: vFormaciones, convocatorias: vConv, recursos: vRecursos, salones: vSalones, horas: vHoras, permisos: vPermisos };
  const fn = S[sec] || vResumen;
  if (['convocatorias', 'recursos', 'salones', 'permisos'].includes(sec) && !F()) { body.innerHTML = '<p class="ed-vacio">Solo el equipo de Formación.</p>'; return; }
  if (sec === 'horas' && !['formacion', 'rrhh'].includes(E.rol)) { body.innerHTML = '<p class="ed-vacio">Solo el equipo de Formación y RRHH.</p>'; return; }
  body.dataset.sec = sec;
  fn(body);
}
const otraVez = () => { const b = document.getElementById('ed-body'); if (b) pintar(b, b.dataset.sec); };
const conRecarga = async () => { await recargar(); otraVez(); };

/* ---------- filtros comunes ---------- */
const marcas = () => [...new Set(E.SAL.map((l) => l.marca).filter(Boolean))].sort();
const zonas = () => [...new Set(E.SAL.map((l) => l.zona).filter(Boolean))].sort();
const ams = () => Object.entries(E.amNombre).sort((a, b) => a[1].localeCompare(b[1]));
const sel = (id, label, value, opts) => RL.sel(C, id, label, value, opts);
const filtrosPara = () => sel('ed-pm', 'Dirigidas a la marca', E.para.marca, [['', 'Todas'], ...marcas().map((m) => [m, m])]) + sel('ed-pz', 'Zona', E.para.zona, [['', 'Todas'], ...zonas().map((z) => [z, z])]);
function bindPara(el) {
  const a = el.querySelector('#ed-pm'), b = el.querySelector('#ed-pz');
  if (a) a.onchange = () => { E.para.marca = a.value; otraVez(); };
  if (b) b.onchange = () => { E.para.zona = b.value; otraVez(); };
}
const mesNav = () => `<div class="ed-mes"><button class="btn sm" data-mes="-1" aria-label="Mes anterior">‹</button><b>${MESES[E.m - 1]} ${E.y}</b><button class="btn sm" data-mes="1" aria-label="Mes siguiente">›</button><button class="btn sm" id="ed-hoy">Hoy</button></div>`;
function bindMes(el) {
  el.querySelectorAll('[data-mes]').forEach((b) => b.onclick = () => { const t = E.y * 12 + E.m - 1 + +b.dataset.mes; E.y = Math.floor(t / 12); E.m = t % 12 + 1; otraVez(); });
  const h = el.querySelector('#ed-hoy'); if (h) h.onclick = () => { E.y = hoy0().getFullYear(); E.m = hoy0().getMonth() + 1; otraVez(); };
}

/* =================== RESUMEN =================== */
function kpis() {
  const up = proximas(); const plazas = up.reduce((a, s) => a + s.max, 0), cub = up.reduce((a, s) => a + Math.min(s.ins.length, s.max), 0);
  const riesgo = up.filter((s) => sem(s).k === 'r'); const canc = E.SES.filter((s) => esForm(s) && s.estado === 'cancelada' && diff(s.inicio) >= 0).length;
  return { up, riesgo, html: `<div class="rl-kpis">
    <div><span>Formaciones por delante</span><b>${nf(up.length)}</b></div>
    <div><span>Plazas cubiertas</span><b>${plazas ? Math.round(cub / plazas * 100) : 0} %</b><small>${nf(cub)} de ${nf(plazas)}</small></div>
    <div><span>En riesgo de cancelarse</span><b class="${riesgo.length ? 'bad' : ''}">${nf(riesgo.length)}</b><small>bajo el mínimo a 10 días o menos</small></div>
    <div><span>Canceladas</span><b>${nf(canc)}</b></div></div>` };
}
function vResumen(el) {
  const k = kpis(); const pend = E.SES.flatMap((s) => s.ins.filter((e) => e.asistencia === 'no_asistio' && e.rrhh === 'pendiente')).length;
  const q14 = k.up.filter((s) => diff(s.inicio) <= 14);
  el.innerHTML = `${k.html}
  ${F() && k.riesgo.length ? `<div class="ed-card ed-alert" style="margin-bottom:8px"><div class="tt">${k.riesgo.length} formaciones pueden caerse por falta de inscritos</div>
    <div class="mt">${k.riesgo.slice(0, 5).map((s) => esc(s.titulo) + ' (' + fmtS(s.inicio) + ', ' + s.ins.length + '/' + s.min + ' mín.)').join(' · ')}${k.riesgo.length > 5 ? '…' : ''}</div>
    <div class="ed-btns" style="margin-top:8px"><button class="btn primary sm" id="ed-remR">Recordatorio para llenar plazas</button></div></div>` : ''}
  ${['formacion', 'rrhh'].includes(E.rol) && pend ? `<div class="ed-card" style="margin-bottom:8px"><div class="ed-row"><div><div class="tt">${pend} no asistencias pendientes de decidir</div><div class="mt">Horas de formación que RRHH tiene que regularizar, recuperar o justificar.</div></div><button class="btn sm" data-ir="horas">Ver horas</button></div></div>` : ''}
  <div class="ed-row" style="margin:6px 0 10px"><div class="ed-sec">Próximos 14 días (${q14.length})</div><div class="ed-btns"><button class="btn sm" data-ir="planning">Planning</button><button class="btn sm" data-ir="formaciones">Todas las formaciones</button>${F() ? '<button class="btn primary sm" id="ed-nueva">+ Programar formación</button>' : ''}</div></div>
  <div class="ed-cards">${q14.map(tarjeta).join('') || '<p class="ed-vacio">No hay formaciones en los próximos 14 días.</p>'}</div>`;
  el.querySelectorAll('[data-ir]').forEach((b) => b.onclick = () => goView(b.dataset.ir));
  el.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => abrirSesion(b.dataset.s));
  const r = el.querySelector('#ed-remR'); if (r) r.onclick = () => { E.comp = { tipo: 'recordatorio', ids: k.riesgo.map((s) => s.id) }; goView('convocatorias'); };
  const n = el.querySelector('#ed-nueva'); if (n) n.onclick = () => formSesion();
}
function tarjeta(s) {
  const r = RM(s.res), se = sem(s), pct = Math.min(100, s.ins.length / Math.max(1, s.max) * 100), barC = se.k === 'r' ? 'var(--bad)' : se.k === 'a' ? '#f2b33d' : 'var(--ok)';
  return `<div class="ed-card clic ${diff(s.fin) < 0 ? 'pas' : ''}" data-s="${s.id}"><div class="ed-row"><div>
    <div class="tt">${s.nivel ? `<span class="ed-nv" style="background:${NIVELES[s.nivel].c}"></span>` : ''}${esc(s.titulo)}</div>
    <div class="mt">${fmt(s.inicio)}${s.fechas.length > 1 ? ' → ' + fmt(s.fin) + ' (' + s.fechas.length + ' días)' : ''} · ${rel(s.inicio)}${hTxt(s) ? ' · ' + esc(hTxt(s)) : ''}<br>${esc(nombreR(r))}${s.online ? ' · Online' : s.lugar ? ' · ' + esc(s.lugar) : ''} · Dirigida a: ${esc(audTexto(s.aud))}</div></div>
    <span class="ed-pill ${se.c}">${se.t}</span></div>
    ${s.estado !== 'cancelada' ? `<div class="ed-bar"><i style="width:${pct}%;background:${barC}"></i></div><div class="mt">${s.ins.length}/${s.max} inscritos · mínimo ${s.min}${s.espera.length ? ' · ' + s.espera.length + ' en espera' : ''}${diff(s.inicio) >= 0 ? ' · ' + libres(s) + ' plazas libres' : ''}</div>` : ''}</div>`;
}

/* =================== PLANNING =================== */
function vPlanning(el) {
  const y = E.y, m = E.m, nd = new Date(y, m, 0).getDate();
  const enMes = (d) => d.getFullYear() === y && d.getMonth() + 1 === m;
  const ms = E.SES.filter((s) => s.fechas.some(enMes) && (s.tipo !== 'bloqueo' || (F() && E.verBloq)) && (!esForm(s) || paraFiltro(s, E.para.marca, E.para.zona)));
  let cols = E.RES.filter((r) => r.activo && (r.fijo || ms.some((s) => s.res === r.id && s.tipo !== 'festivo')));
  if (E.resF === 'own') cols = cols.filter((r) => r.tipo === 'propio'); if (E.resF === 'col') cols = cols.filter((r) => r.tipo !== 'propio');
  const idx = {}; ms.forEach((s) => s.fechas.forEach((d) => { if (enMes(d)) (idx[s.res + '|' + d.getDate()] ||= []).push(s); }));
  let h = `<div class="rl-bar">${mesNav()}
    ${sel('ed-rf', 'Formadores', E.resF, [['all', 'Todos'], ['own', 'Formadores propios'], ['col', 'Colaboradores y externos']])}${filtrosPara()}
    ${F() ? `<label class="rl-f"><span>Bloqueos</span><select class="input" id="ed-vb"><option value="1" ${E.verBloq ? 'selected' : ''}>Ver</option><option value="0" ${E.verBloq ? '' : 'selected'}>Ocultar</option></select></label>
      <span style="flex:1"></span><button class="btn primary" id="ed-nueva">+ Programar formación</button><button class="btn" id="ed-bloq">Bloquear agenda</button>` : ''}</div>
    <p class="ed-intro">${F() ? 'Pulsa una formación para abrirla, una casilla vacía para programar o bloquear, o el nombre de un formador para ver su agenda.' : 'Pulsa una formación para ver los detalles' + (puedeApuntar() ? ' o apuntar a alguien.' : '.')}</p>`;
  if (!cols.length) { el.innerHTML = h + `<p class="ed-vacio">No hay formadores. ${F() ? 'Da de alta formadores en Recursos y formadores.' : ''}</p>`; bindPlanning(el); return; }
  h += `<div class="ed-wrap"><table class="ed-plan" data-nosort><thead><tr><th class="d">Día</th>${cols.map((r) => `<th class="${r.tipo === 'propio' ? '' : 'col'}" ${F() && r.tipo !== 'colaborador' ? `data-ag="${r.id}" title="Abrir su agenda"` : ''}>${esc(nombreR(r))}<small>${esc(subR(r))}</small></th>`).join('')}</tr></thead><tbody>`;
  const hoy = hoy0();
  for (let d = 1; d <= nd; d++) {
    const dt = new Date(y, m - 1, d), wd = dt.getDay(), we = wd === 0 || wd === 6, esHoy = iso(dt) === iso(hoy), pas = dt < hoy;
    h += `<tr class="${we ? 'we' : ''} ${esHoy ? 'hoy' : ''} ${pas ? 'pas' : ''}"><td class="d"><b>${d}</b>${DS[wd]}</td>`;
    cols.forEach((r) => {
      const ss = idx[r.id + '|' + d] || [];
      h += `<td ${F() && !ss.length && !pas && !we ? `data-new="${r.id}|${iso(dt)}"` : ''}>` + ss.map((s) => {
        const pri = iso(s.inicio) === iso(dt) || d === 1; const se = sem(s); const blk = s.tipo === 'bloqueo';
        const bd = se && pri && se.k !== 'x' ? `<span class="bd ${se.k === 'd' ? '' : se.k}">${s.ins.length}/${s.max}</span>` : '';
        return `<div class="ed-c ${s.estado === 'cancelada' ? 'cx' : ''} ${blk ? 'blk' : ''}" style="${blk ? '' : colorCelda(s)}" data-s="${s.id}" title="${esc(s.titulo + (esForm(s) ? ' · ' + audTexto(s.aud) + (s.hIni ? ' · ' + hTxt(s) : '') : ''))}">${blk ? '🔒 ' : ''}${esc(s.titulo.length > 46 ? s.titulo.slice(0, 44) + '…' : s.titulo)}${bd}</div>`;
      }).join('') + '</td>';
    });
    h += '</tr>';
  }
  h += `</tbody></table></div><div class="ed-leg">${Object.values(NIVELES).map((l) => `<span><i style="background:${l.c}"></i>${l.n}</span>`).join('')}<span><i style="background:#7F7F7F"></i>Festivo</span>
    ${F() && E.verBloq ? '<span><i class="ed-hatch"></i>Bloqueo (solo Formación)</span>' : ''}<span><b>8/10</b> inscritos/cupo</span></div>`;
  el.innerHTML = h; bindPlanning(el);
}
function bindPlanning(el) {
  bindMes(el); bindPara(el);
  const rf = el.querySelector('#ed-rf'); if (rf) rf.onchange = () => { E.resF = rf.value; otraVez(); };
  const vb = el.querySelector('#ed-vb'); if (vb) vb.onchange = () => { E.verBloq = vb.value === '1'; otraVez(); };
  const n = el.querySelector('#ed-nueva'); if (n) n.onclick = () => formSesion();
  const b = el.querySelector('#ed-bloq'); if (b) b.onclick = () => formBloqueo();
  el.querySelectorAll('[data-s]').forEach((x) => x.onclick = (ev) => { ev.stopPropagation(); abrirSesion(x.dataset.s); });
  el.querySelectorAll('[data-new]').forEach((x) => x.onclick = () => { const [r, d] = x.dataset.new.split('|'); elegirAccion(r, d); });
  el.querySelectorAll('[data-ag]').forEach((x) => x.onclick = () => agenda(x.dataset.ag));
}

/* =================== FORMACIONES =================== */
function vFormaciones(el) {
  const k = kpis(); const L = E.lista;
  let list = E.SES.filter(esForm);
  if (L.cuando === 'proximas') list = list.filter((s) => diff(s.fin) >= 0);
  else if (L.cuando === 'pasadas') list = list.filter((s) => diff(s.fin) < 0);
  const qq = L.q.toLowerCase();
  if (qq) list = list.filter((s) => [s.titulo, nombreR(RM(s.res)), s.lugar].join(' ').toLowerCase().includes(qq));
  if (L.nivel) list = list.filter((s) => String(s.nivel) === L.nivel);
  if (L.tipo) list = list.filter((s) => L.tipo === 'own' ? RM(s.res)?.tipo === 'propio' : RM(s.res)?.tipo !== 'propio');
  if (L.st) list = list.filter((s) => sem(s).k === L.st);
  if (E.para.marca || E.para.zona) list = list.filter((s) => paraFiltro(s, E.para.marca, E.para.zona));
  list.sort((a, b) => L.cuando === 'pasadas' ? b.inicio - a.inicio : a.inicio - b.inicio);
  el.innerHTML = `${k.html}<div class="rl-bar">
    <label class="rl-f rl-q"><span>Buscar</span><input class="input" id="ed-q" placeholder="Formación, formador o lugar" value="${esc(L.q)}"></label>
    ${sel('ed-cu', 'Cuándo', L.cuando, [['proximas', 'Próximas y en curso'], ['pasadas', 'Ya realizadas'], ['todas', 'Todas']])}
    ${sel('ed-nl', 'Nivel', L.nivel, [['', 'Todos'], ...[1, 2, 3, 4].map((n) => [String(n), 'Nivel ' + n])])}
    ${sel('ed-tp', 'Formador', L.tipo, [['', 'Propios y colaboradores'], ['own', 'Propios'], ['col', 'Colaboradores / externos']])}
    ${sel('ed-st', 'Estado', L.st, [['', 'Cualquiera'], ['r', 'Riesgo de cancelación'], ['a', 'Bajo mínimo'], ['g', 'Confirmadas / completas'], ['d', 'Realizadas'], ['x', 'Canceladas']])}
    ${filtrosPara()}${F() ? '<span style="flex:1"></span><button class="btn primary" id="ed-nueva">+ Programar formación</button>' : ''}</div>
  ${list.length ? `<div class="lc-wrap"><table class="lc-t"><thead><tr><th>Fecha</th><th>Formación</th><th>Formador</th><th>Horario</th><th>Dirigida a</th><th class="n">Inscritos</th><th class="n">Mínimo</th><th class="n">Libres</th><th class="n">Espera</th><th>Estado</th></tr></thead><tbody>
    ${list.map((s) => { const se = sem(s); return `<tr data-l data-s="${s.id}" class="${diff(s.fin) < 0 ? 'muted' : ''}"><td data-v="${iso(s.inicio)}" style="white-space:nowrap">${fmtS(s.inicio)}${s.fechas.length > 1 ? ' → ' + fmtS(s.fin) : ''}</td>
      <td>${s.nivel ? `<span class="ed-nv" style="background:${NIVELES[s.nivel].c}"></span>` : ''}<b>${esc(s.titulo)}</b><span class="rl-sub">${s.online ? 'Online' : esc(s.lugar || '')}</span></td>
      <td>${esc(nombreR(RM(s.res)))}</td><td style="white-space:nowrap">${esc(hTxt(s))}</td><td>${esc(audTexto(s.aud))}</td>
      <td class="n">${s.ins.length}/${s.max}</td><td class="n">${s.min}</td><td class="n">${diff(s.inicio) >= 0 && s.estado !== 'cancelada' ? libres(s) : '—'}</td><td class="n">${s.espera.length || ''}</td>
      <td><span class="ed-pill ${se.c}">${se.t}</span></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="ed-vacio">Sin resultados.</p>'}`;
  const qi = el.querySelector('#ed-q'); qi.oninput = () => { L.q = qi.value; clearTimeout(qi._t); qi._t = setTimeout(() => { otraVez(); const n = document.getElementById('ed-q'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 300); };
  [['ed-cu', 'cuando'], ['ed-nl', 'nivel'], ['ed-tp', 'tipo'], ['ed-st', 'st']].forEach(([id, k2]) => { const s = el.querySelector('#' + id); s.onchange = () => { L[k2] = s.value; otraVez(); }; });
  bindPara(el);
  const n = el.querySelector('#ed-nueva'); if (n) n.onclick = () => formSesion();
  el.querySelectorAll('tr[data-s]').forEach((x) => x.onclick = () => abrirSesion(x.dataset.s));
}

/* =================== ventana (modal) =================== */
function hoja(html, wide) {
  const r = document.getElementById('modal-root');
  r.innerHTML = `<div class="modal"><div class="box ed-sheet ${wide ? 'wide' : ''}"><div class="box-in"><button class="ed-x" id="ed-x" aria-label="Cerrar">×</button>${html}</div></div></div>`;
  r.querySelector('#ed-x').onclick = cerrar;
  r.querySelector('.modal').onclick = (e) => { if (e.target.classList.contains('modal')) cerrar(); };
  return r.querySelector('.box-in');
}
function cerrar() { const r = document.getElementById('modal-root'); if (r) r.innerHTML = ''; E.ag = null; otraVez(); }
const $m = (s) => document.querySelector('#modal-root ' + s);
const $$m = (s) => [...document.querySelectorAll('#modal-root ' + s)];
async function copiar(t) { try { await navigator.clipboard.writeText(t); C.toast('Enlace copiado'); } catch { prompt('Copia el enlace:', t); } }
async function confirmar(titulo, texto) { return C.confirmBox(titulo, texto); }

/* =================== FICHA DE LA FORMACIÓN =================== */
function abrirSesion(id) {
  const s = SM(id); if (!s) return cerrar();
  if (s.tipo === 'bloqueo' && F()) return formBloqueo(null, null, s.id);
  const r = RM(s.res), se = sem(s), pas = diff(s.fin) < 0, emp = diff(s.inicio) <= 0;
  let h = `<h3>${s.nivel ? `<span class="ed-nv" style="background:${NIVELES[s.nivel].c}"></span>` : ''}${esc(s.titulo)}</h3>
  <div class="mt" style="color:var(--muted);font-size:13px">${fmt(s.inicio)}${s.fechas.length > 1 ? ' → ' + fmt(s.fin) : ''} · ${s.fechas.length} día(s) · ${nf(horasTot(s))} h · ${esc(nombreR(r))} (${(TIPOS[r?.tipo] || '').toLowerCase()})${hTxt(s) ? '<br>Horario: ' + esc(hTxt(s)) : ''}${s.lugar ? '<br>Lugar: ' + esc(s.lugar) : ''}</div>`;
  if (!esForm(s)) { hoja(h + `<div class="ed-card">${s.tipo === 'festivo' ? 'Festivo.' : esc(s.titulo)}</div>`); return; }
  h += `<div class="ed-btns"><span class="ed-pill ${se.c}">${se.t}</span>${s.nivel ? `<span class="ed-pill mute">${NIVELES[s.nivel].n}</span>` : ''}<span class="ed-pill mute">${s.online ? 'Online' : 'Presencial'}</span></div>
  <div class="ed-card"><div class="ed-row"><div><div class="ed-sec">Dirigida a</div><div>${esc(audTexto(s.aud))}</div></div><button class="btn sm" id="ed-verS">${salonesDe(s).length} salones</button></div><div id="ed-audL"></div></div>`;
  if (F()) h += `<div class="ed-btns"><button class="btn sm" id="ed-edit">Editar formación</button><button class="btn sm" id="ed-dup">Duplicar</button>${s.estado !== 'cancelada' && !pas ? '<button class="btn sm danger" id="ed-canc">Cancelar formación</button>' : ''}<button class="btn sm danger" id="ed-del">Eliminar</button></div>`;
  h += `<div class="ed-card"><div class="ed-row"><div class="ed-sec">Cupo</div><b>${s.ins.length}/${s.max}</b></div>
    <div class="ed-bar"><i style="width:${Math.min(100, s.ins.length / Math.max(1, s.max) * 100)}%;background:${se.k === 'r' ? 'var(--bad)' : se.k === 'a' ? '#f2b33d' : 'var(--ok)'}"></i></div>
    <div class="mt" style="color:var(--muted);font-size:13px;margin-top:6px">${libres(s)} plazas libres · mínimo ${s.min}${s.modelo ? '<br>Modelo: ' + esc(s.modelo) : ''}${s.llevar.length ? '<br>Hay que llevar: ' + esc(s.llevar.join(', ')) : ''}</div></div>`;
  if (s.estado !== 'cancelada' && !emp) {
    h += `<div class="ed-card"><div class="ed-sec">Enlace de inscripción</div><div style="font-size:13px;color:var(--muted)">Compártelo por correo, WhatsApp o Teams: cualquier salón destinatario puede apuntar a su equipo sin usuario, hasta completar el cupo.</div>
      <div class="ed-link"><code>${esc(enlace(s.token))}</code><button class="btn sm" id="ed-cp">Copiar</button><a class="btn sm" href="${esc(enlace(s.token))}" target="_blank" rel="noopener">Abrir</a></div></div>`;
  } else if (pas) h += '<div class="ed-card" style="color:var(--muted);font-size:13px">Formación ya realizada: la inscripción está cerrada. Puedes pasar lista y añadir notas.</div>';
  if (s.estado !== 'cancelada' && !pas) h += `<div class="ed-btns">${puedeApuntar() && !emp ? '<button class="btn primary" id="ed-add">+ Apuntar persona</button>' : ''}${F() && !emp ? '<button class="btn" id="ed-conv">Enviar convocatoria</button><button class="btn" id="ed-rem">Recordatorio de plazas</button>' : ''}</div>`;
  h += `<div class="ed-card"><div class="ed-sec">Inscritos (${s.ins.length})</div>`;
  if (!s.ins.length) h += '<div style="color:var(--muted);font-size:13px;padding:6px 0">Aún no hay nadie apuntado.</div>';
  s.ins.forEach((e) => {
    h += `<div class="ed-ins"><div class="ed-row"><div><b>${esc(e.persona)}</b> <span style="color:var(--muted);font-size:12.5px">${e.puesto ? '· ' + esc(e.puesto) : ''}</span>
      <div style="color:var(--muted);font-size:12.5px">${esc(e.salon)}${e.email ? ' · ' + esc(e.email) : ''}${e.telefono ? ' · ' + esc(e.telefono) : ''} · vía ${esc(e.origen)}</div></div>
      ${F() ? `<button class="btn sm" data-baja="${e.id}">${emp ? 'Quitar' : 'Dar de baja'}</button>` : ''}</div>`;
    if (emp) {
      h += `<div class="ed-btns" style="margin-top:6px">${F() ? `<button class="btn sm ${e.asistencia === 'asistio' ? 'primary' : ''}" data-as="${e.id}:asistio">Asistió</button><button class="btn sm ${e.asistencia === 'no_asistio' ? 'danger' : ''}" data-as="${e.id}:no_asistio" ${e.asistencia === 'no_asistio' ? 'style="border-color:var(--bad);color:var(--bad)"' : ''}>No asistió</button>`
        : `<span class="ed-pill ${e.asistencia === 'asistio' ? 'ok' : e.asistencia === 'no_asistio' ? 'bad' : 'info'}">${e.asistencia === 'asistio' ? 'Asistió' : e.asistencia === 'no_asistio' ? 'No asistió' : 'Pendiente de pasar lista'}</span>`}
        ${e.asistencia === 'no_asistio' ? (['formacion', 'rrhh'].includes(E.rol) ? `<select class="input" style="width:auto" data-rh="${e.id}">${Object.entries(RRHH).map(([k, v]) => `<option value="${k}" ${e.rrhh === k ? 'selected' : ''}>RRHH · ${nf(horasTot(s))} h · ${v}</option>`).join('')}</select>` : `<span class="ed-pill bad">${nf(horasTot(s))} h · ${RRHH[e.rrhh] || 'a RRHH'}</span>`) : ''}</div>`;
    } else {
      const ck = (k, on, txt) => `<label class="ed-pill ${on ? 'ok' : 'mute'}" ${F() ? '' : 'style="cursor:default"'}><input type="checkbox" data-ck="${e.id}:${k}" ${on ? 'checked' : ''} ${F() ? '' : 'disabled'}>${on ? '✓' : '○'} ${txt}</label>`;
      h += `<div class="ed-btns" style="margin-top:6px">${ck('confirmado', e.confirmado, 'Confirmado')}${s.modelo ? ck('modelo_ok', e.modelo_ok, 'Modelo' + (e.modelo_nombre ? ': ' + esc(e.modelo_nombre) : '')) : ''}${ck('recursos_ok', e.recursos_ok, 'Lleva lo necesario')}
        <span class="ed-pill info">${[7, 2, 1].filter((o) => diff(s.inicio) <= o).length}/3 recordatorios</span></div>`;
    }
    h += '</div>';
  });
  if (s.espera.length) h += `<div class="ed-sec" style="margin-top:10px">Lista de espera (${s.espera.length})</div>` + s.espera.map((e, i) => `<div class="ed-row" style="padding:4px 0;font-size:13px"><span>${i + 1}. ${esc(e.persona)} · ${esc(e.salon)}</span>${F() ? `<button class="btn sm" data-baja="${e.id}">Quitar</button>` : ''}</div>`).join('');
  h += `</div><div class="ed-card"><div class="ed-sec">Notas y aclaraciones</div>
    ${s.notas.map((n) => `<div class="ed-nota">${esc(n.texto)}<div style="color:var(--muted);font-size:12px">${esc(n.autor)} · ${fdt(n.created_at)}</div></div>`).join('') || '<div style="color:var(--muted);font-size:13px">Sin notas.</div>'}
    ${puedeApuntar() ? `<div style="display:flex;gap:6px;margin-top:8px"><input class="input" id="ed-nt" placeholder="${pas ? 'Ej. repetir el módulo de color en enero' : 'Ej. cambio de aula; traer secador propio'}"><button class="btn primary sm" id="ed-ntok">Añadir</button></div>` : ''}</div>`;
  if (!pas && s.estado !== 'cancelada') h += '<p style="color:var(--muted);font-size:12.5px;margin:0">Los inscritos con email reciben la confirmación y recordatorios automáticos 7, 2 y 1 día antes.</p>';
  hoja(h);
  const otra = async () => { await recargar(); abrirSesion(id); };
  const on = (sel2, f) => { const x = $m(sel2); if (x) x.onclick = f; };
  on('#ed-cp', () => copiar(enlace(s.token)));
  on('#ed-verS', () => { const x = $m('#ed-audL'); x.innerHTML = x.innerHTML ? '' : listaSalones(salonesDe(s)); });
  on('#ed-add', () => formApuntar(id));
  on('#ed-conv', () => { E.comp = { tipo: 'convocatoria', ids: [id] }; document.getElementById('modal-root').innerHTML = ''; goView('convocatorias'); });
  on('#ed-rem', () => { E.comp = { tipo: 'recordatorio', ids: [id] }; document.getElementById('modal-root').innerHTML = ''; goView('convocatorias'); });
  on('#ed-edit', () => formSesion(null, null, id));
  on('#ed-dup', () => formSesion(s.res, iso(s.inicio), id, true));
  on('#ed-canc', async () => {
    if (!(await confirmar(`¿Cancelar «${s.titulo}»?`, `Se avisará por correo a los ${s.ins.length + s.espera.length} inscritos que dejaron su email.`))) return abrirSesion(id);
    await hacer(async () => { await q(C.sb.from('edu_sesiones').update({ estado: 'cancelada' }).eq('id', id)); return q(C.sb.rpc('edu_avisar', { p_sesion: id, p_tipo: 'cancelacion' })); }, (n) => `Formación cancelada · aviso a ${n} inscritos en cola`).catch(() => {});
    otra();
  });
  on('#ed-del', async () => {
    if (!(await confirmar(`¿Eliminar «${s.titulo}»?`, s.ins.length ? `Tiene ${s.ins.length} inscritos: se borrarán también. No se puede deshacer.` : 'No se puede deshacer.'))) return abrirSesion(id);
    await hacer(() => q(C.sb.from('edu_sesiones').delete().eq('id', id)), 'Formación eliminada').catch(() => {});
    await recargar(); cerrar();
  });
  $$m('[data-baja]').forEach((b) => b.onclick = async () => { await hacer(() => q(C.sb.from('edu_inscripciones').update({ estado: 'cancelado' }).eq('id', b.dataset.baja)), 'Baja registrada · si había lista de espera, entra la siguiente persona').catch(() => {}); otra(); });
  $$m('[data-ck]').forEach((c) => c.onchange = async () => { const [eid, k] = c.dataset.ck.split(':'); await hacer(() => q(C.sb.from('edu_inscripciones').update({ [k]: c.checked }).eq('id', eid))).catch(() => {}); otra(); });
  $$m('[data-as]').forEach((b) => b.onclick = async () => { const [eid, v] = b.dataset.as.split(':'); await hacer(() => q(C.sb.from('edu_inscripciones').update({ asistencia: v }).eq('id', eid)), v === 'no_asistio' ? `No asistencia · ${nf(horasTot(s))} h pasan a RRHH` : 'Asistencia registrada').catch(() => {}); otra(); });
  $$m('[data-rh]').forEach((x) => x.onchange = async () => { await hacer(() => q(C.sb.from('edu_inscripciones').update({ rrhh: x.value }).eq('id', x.dataset.rh)), 'Decisión de RRHH guardada').catch(() => {}); otra(); });
  on('#ed-ntok', async () => { const t = $m('#ed-nt').value.trim(); if (!t) return; await hacer(() => q(C.sb.from('edu_notas').insert({ company_id: EMPRESA(), sesion_id: id, texto: t, autor: C.S.me.name || C.S.me.email, autor_email: String(C.S.me.email).toLowerCase() }))).catch(() => {}); otra(); });
}
function listaSalones(list) {
  if (!list.length) return '<p style="color:var(--bad);font-size:13px">Ningún salón cumple estos criterios.</p>';
  const by = {}; list.forEach((l) => (by[l.marca || 'Sin marca'] ||= []).push(l));
  return `<div class="ed-lst" style="margin-top:8px">${Object.keys(by).sort().map((k) => `<div><b>${esc(k)}</b> <span style="color:var(--muted)">(${by[k].length})</span><div style="color:var(--muted)">${by[k].map((l) => esc(l.nombre) + (l.propio ? '' : ' (franquicia)') + (l.region === 'canarias' ? ' · Canarias' : '')).join(' · ')}</div></div>`).join('')}</div>`;
}

/* ---------- apuntar persona ---------- */
function formApuntar(id) {
  const s = SM(id), lleno = libres(s) === 0;
  const box = hoja(`<h3>Apuntar a ${esc(s.titulo)}</h3><div style="color:var(--muted);font-size:13px">${fmt(s.inicio)} · ${libres(s)} plazas libres de ${s.max}</div>
  ${lleno ? '<div class="rl-aviso">Cupo completo: la persona quedará en <b>lista de espera</b>.</div>' : ''}
  <label class="field"><span>Salón *</span><select id="ed-fs"></select></label>
  ${F() && !audVacia(s.aud) ? '<label class="ed-chk"><input type="checkbox" id="ed-fall"> Mostrar también salones que no son destinatarios (excepción)</label>' : ''}
  <div class="ed-g2"><label class="field"><span>Nombre y apellidos *</span><input id="ed-fn" list="ed-dl"></label><datalist id="ed-dl"></datalist>
  <label class="field"><span>Puesto</span><input id="ed-fr" placeholder="Estilista, técnica de color…"></label>
  <label class="field"><span>Email (para confirmación y recordatorios)</span><input id="ed-fe" type="email"></label><label class="field"><span>Móvil</span><input id="ed-fp"></label></div>
  ${s.modelo ? `<label class="field"><span>Modelo que llevará (${esc(s.modelo)})</span><input id="ed-fm" placeholder="Nombre del modelo o «pendiente»"></label>` : ''}
  ${s.llevar.length ? `<label class="ed-chk"><input type="checkbox" id="ed-fx"> Llevará: ${esc(s.llevar.join(', '))}</label>` : ''}
  <div class="ed-btns"><button class="btn" id="ed-back">Volver</button><button class="btn primary" id="ed-fok">${lleno ? 'Apuntar a lista de espera' : 'Confirmar inscripción'}</button></div>`);
  $m('#ed-back').onclick = () => abrirSesion(id);
  const fill = () => { const all = $m('#ed-fall')?.checked; const el = salonesDe(s); const mis = E.rol === 'am' ? el.filter((l) => l.am_email === String(C.S.me.email).toLowerCase()) : [];
    const opt = (l, x) => `<option value="${l.id}">${esc(l.nombre)}${l.dni ? ' · ' + esc(l.dni) : ''}${l.propio ? '' : ' (franquicia)'}${x || ''}</option>`;
    $m('#ed-fs').innerHTML = '<option value="">Elige salón…</option>' + (mis.length ? `<optgroup label="Mis salones">${mis.map((l) => opt(l)).join('')}</optgroup><optgroup label="Resto de destinatarios">` : '')
      + (all ? E.SAL : el).filter((l) => !mis.includes(l)).map((l) => opt(l, all && !el.includes(l) ? ' · fuera de destinatarios' : '')).join('') + (mis.length ? '</optgroup>' : ''); };
  fill(); const fa = $m('#ed-fall'); if (fa) fa.onchange = fill;
  // nombres del equipo del salón (plantilla de trabajadores, si está cargada) para no escribirlos a mano
  $m('#ed-fs').onchange = async () => {
    const lid = $m('#ed-fs').value; $m('#ed-dl').innerHTML = ''; if (!lid) return;
    try { const { data } = await C.sb.from('trabajadores').select('nombre').eq('local_id', lid).limit(200); $m('#ed-dl').innerHTML = (data || []).map((t) => `<option value="${esc(t.nombre)}">`).join(''); } catch { /* sin plantilla: se escribe a mano */ }
  };
  $m('#ed-fok').onclick = async () => {
    const lid = $m('#ed-fs').value, n = $m('#ed-fn').value.trim();
    if (!lid) return C.toast('Elige el salón'); if (!n) return C.toast('Escribe el nombre');
    const r = await hacer(() => q(C.sb.rpc('edu_inscribir', { p_sesion: id, p_local: +lid, p_persona: n, p_puesto: $m('#ed-fr').value, p_email: $m('#ed-fe').value, p_telefono: $m('#ed-fp').value, p_modelo: $m('#ed-fm')?.value || '', p_recursos_ok: !!$m('#ed-fx')?.checked })),
      (x) => x.estado === 'inscrito' ? 'Inscripción hecha' : `En lista de espera (puesto ${x.puesto_espera})`).catch(() => null);
    if (!r) return; await recargar(); abrirSesion(id);
  };
}

/* ---------- destinatarios: desplegables con casillas (sin botoncitos) ---------- */
function selectorDest(inicial, onChange) {
  const A = { modelos: [], marcas: [], zonas: [], ams: [], salones: [], ...JSON.parse(JSON.stringify(inicial || {})) };
  const grupo = (k, titulo, opts) => {
    const n = A[k].length; const txt = n ? opts.filter(([v]) => A[k].includes(v)).map(([, t]) => t).slice(0, 3).join(', ') + (n > 3 ? ` y ${n - 3} más` : '') : 'Cualquiera';
    return `<details ${A[k]._open ? 'open' : ''} data-g="${k}"><summary><span>${titulo}</span><b style="font-weight:600">${esc(txt)}</b></summary><div class="opts">${opts.map(([v, t]) => `<label><input type="checkbox" data-ak="${k}" value="${esc(v)}" ${A[k].includes(v) ? 'checked' : ''}>${esc(t)}</label>`).join('')}</div></details>`;
  };
  const html = () => {
    const el = E.SAL.filter((l) => elegible(A, l)); const can = el.filter((l) => l.region === 'canarias').length;
    return `<div class="ed-aud">
      ${grupo('modelos', 'Tipo', [['propio', 'Salones propios'], ['franquicia', 'Franquicias']])}
      ${grupo('marcas', 'Marca', marcas().map((m) => [m, m]))}
      ${grupo('zonas', 'Zona', zonas().map((z) => [z, z]))}
      ${grupo('ams', 'Área manager', ams().map(([e, n]) => [e, n]))}
      ${grupo('salones', 'Salones concretos (se suman)', E.SAL.map((l) => [String(l.id), l.nombre + (l.dni ? ' · ' + l.dni : '')]))}
      <div class="ed-sum"><b>${audVacia(A) ? 'Toda la red' : esc(audTexto(A))}</b> → <a id="ed-asee">${el.length} salones</a>${can ? ` · ${can} en Canarias` : ''}${!audVacia(A) ? ' · <a id="ed-aclr">quitar filtros</a>' : ''}
        <div style="color:var(--muted);font-size:12px;margin-top:3px">Dentro de cada desplegable vale cualquiera; entre desplegables se tienen que cumplir todos. Los salones concretos se suman.</div><div id="ed-al"></div></div></div>`;
  };
  const montar = () => {
    const box = $m('#ed-aud'); const abiertos = new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.g));
    box.innerHTML = html(); abiertos.forEach((g) => { const d = box.querySelector(`details[data-g="${g}"]`); if (d) d.open = true; });
    box.querySelectorAll('[data-ak]').forEach((c) => c.onchange = () => { const k = c.dataset.ak; A[k] = c.checked ? [...A[k], c.value] : A[k].filter((x) => x !== c.value); montar(); onChange(); });
    box.querySelector('#ed-asee').onclick = () => { const l = box.querySelector('#ed-al'); l.innerHTML = l.innerHTML ? '' : listaSalones(E.SAL.filter((x) => elegible(A, x))); };
    const cl = box.querySelector('#ed-aclr'); if (cl) cl.onclick = () => { AUDK.forEach((k) => A[k] = []); montar(); onChange(); };
  };
  return { montar, valor: () => { const o = {}; AUDK.forEach((k) => { if (A[k].length) o[k] = A[k]; }); return o; }, regiones: () => new Set(E.SAL.filter((l) => elegible(A, l)).map((x) => x.region)) };
}

/* ---------- programar / editar formación ---------- */
function opcionesR(selId, soloPersonas) {
  return Object.entries(TIPOS).filter(([k]) => !soloPersonas || k !== 'colaborador').map(([k, v]) => `<optgroup label="${v}">${E.RES.filter((r) => r.tipo === k && (r.activo || r.id === selId)).map((r) => `<option value="${r.id}" ${r.id === selId ? 'selected' : ''}>${esc(nombreR(r))}</option>`).join('')}</optgroup>`).join('');
}
function formSesion(res, fecha, editId, dup) {
  const s = editId ? SM(editId) : null; const ed = s && !dup;
  const def = fecha || iso(new Date(Math.max(new Date(hoy0().getFullYear(), hoy0().getMonth(), hoy0().getDate() + 7), new Date(E.y, E.m - 1, 1))));
  hoja(`<h3>${ed ? 'Editar formación' : dup ? 'Duplicar formación' : 'Programar formación'}</h3>
  <div class="ed-sec">1 · Formación</div>
  <label class="field"><span>Nombre *</span><input id="nT" value="${esc(s ? s.titulo : '')}" placeholder="Ej. Nivel 1 Formación básica de corte"></label>
  <div class="ed-g2"><label class="field"><span>Formador / colaborador *</span><select id="nR">${opcionesR(s ? s.res : res || E.RES[0]?.id)}</select></label>
  <label class="field"><span>Nivel</span><select id="nL"><option value="">Sin nivel</option>${[1, 2, 3, 4].map((l) => `<option value="${l}" ${s && s.nivel === l ? 'selected' : ''}>Nivel ${l}</option>`).join('')}</select></label></div>
  <label class="field"><span>Lugar</span><input id="nP" value="${esc(s ? s.lugar : '')}" placeholder="Academia, salón, ciudad u online"></label>
  <label class="ed-chk"><input type="checkbox" id="nOn" ${s && s.online ? 'checked' : ''}> Online</label>
  <div class="ed-sec">2 · Fechas y horario</div>
  <div class="ed-g2"><label class="field"><span>Primer día *</span><input type="date" id="nD" value="${ed ? iso(s.inicio) : def}"></label>
  <label class="field"><span>Nº de días (laborables)</span><input type="number" id="nN" value="${s ? s.fechas.length : 1}" min="1" max="20"></label>
  <label class="field"><span>Hora de inicio *</span><input type="time" id="nS" value="${esc(s && s.hIni || '09:30')}"></label>
  <label class="field"><span>Hora de fin *</span><input type="time" id="nE" value="${esc(s && s.hFin || '17:30')}"></label>
  <label class="field"><span>Las horas son de…</span><select id="nTz"><option value="peninsula" ${!s || s.tz !== 'canarias' ? 'selected' : ''}>Hora peninsular</option><option value="canarias" ${s && s.tz === 'canarias' ? 'selected' : ''}>Hora canaria</option></select></label>
  <label class="field"><span>Horas que computan por día</span><input type="number" id="nHd" value="${s ? s.hDia : 7}" min="0.5" step="0.25"></label></div>
  <div class="ed-tz" id="tzPrev"></div>
  <div class="ed-sec">3 · ¿A quién va dirigida?</div>
  ${!E.SAL.length ? '<div class="rl-aviso">No hay salones en explotación en Synqalia: irá dirigida a toda la red.</div>' : ''}<div id="ed-aud"></div>
  <div class="ed-sec">4 · Plazas y requisitos</div>
  <div class="ed-g2"><label class="field"><span>Plazas máximas</span><input type="number" id="nMax" value="${s ? s.max : 10}" min="1"></label>
  <label class="field"><span>Mínimo para celebrarla</span><input type="number" id="nMin" value="${s ? s.min : 5}" min="0"></label></div>
  <label class="field"><span>Requisito de modelo (vacío si no hace falta)</span><input id="nM" value="${esc(s ? s.modelo : '')}"></label>
  <label class="field"><span>Qué hay que llevar (separado por comas)</span><input id="nRe" value="${esc(s ? s.llevar.join(', ') : 'Uniforme completo, Herramientas propias')}"></label>
  ${ed && s.ins.length + s.espera.length ? `<label class="ed-chk"><input type="checkbox" id="nAv" checked> Avisar por correo a los ${s.ins.length + s.espera.length} inscritos si cambian la fecha, el horario o el lugar</label>` : ''}
  <div class="ed-btns">${ed ? '<button class="btn" id="nBack">Volver</button>' : ''}<button class="btn primary" id="nOk">${ed ? 'Guardar cambios' : 'Programar'}</button></div>`, true);
  if ($m('#nBack')) $m('#nBack').onclick = () => abrirSesion(s.id);
  const prev = () => {
    const st = $m('#nS').value, en = $m('#nE').value, tz = $m('#nTz').value; const regs = pk.regiones();
    const dos = $m('#nOn').checked || regs.size !== 1 || !regs.has(tz);
    const h = horasEntre(st, en); if (!st) { $m('#tzPrev').innerHTML = ''; return; }
    const o = { hIni: st, hFin: en, tz };
    $m('#tzPrev').innerHTML = `${dos ? `<div><b>Península:</b> ${horaEn(o, 'peninsula')}</div><div><b>Canarias:</b> ${horaEn(o, 'canarias')}</div>` : `<div>${horaEn(o, [...regs][0] || tz)}</div>`}
      ${dos && ($m('#nOn').checked || regs.size > 1) ? '<div style="color:var(--muted)">Se mostrará con las dos horas en la convocatoria, los recordatorios y la página de inscripción.</div>' : ''}
      ${h ? `<div style="color:var(--muted)">${nf(h)} h de duración${+$m('#nHd').value !== h ? ` · <a class="lk" style="cursor:pointer" id="useH">contar ${nf(h)} h al día</a>` : ''}</div>` : '<div style="color:var(--bad)">La hora de fin tiene que ser posterior al inicio.</div>'}`;
    const u = $m('#useH'); if (u) u.onclick = () => { $m('#nHd').value = h; prev(); };
  };
  const pk = selectorDest(s ? s.aud : {}, prev); pk.montar();
  ['#nS', '#nE', '#nTz', '#nOn', '#nHd'].forEach((x) => $m(x).addEventListener('change', prev)); prev();
  if (!s) $m('#nE').addEventListener('change', () => { const h = horasEntre($m('#nS').value, $m('#nE').value); if (h) { $m('#nHd').value = h; prev(); } });
  $m('#nOk').onclick = async () => {
    const t = $m('#nT').value.trim(); if (!t) return C.toast('Pon el nombre'); if (!$m('#nD').value) return C.toast('Pon la fecha'); if (!$m('#nR').value) return C.toast('Elige el formador');
    if (!$m('#nS').value || !$m('#nE').value || !horasEntre($m('#nS').value, $m('#nE').value)) return C.toast('Revisa el horario (inicio y fin)');
    const fechas = laborables(D($m('#nD').value), Math.max(1, +$m('#nN').value || 1)); const lv = +$m('#nL').value || null;
    const row = { company_id: EMPRESA(), tipo: 'formacion', recurso_id: $m('#nR').value, titulo: t, nivel: lv, color: lv ? NIVELES[lv].c.slice(1) : (s ? s.color : null),
      dias: fechas.map(iso), online: $m('#nOn').checked, plazas_max: Math.max(1, +$m('#nMax').value || 10), plazas_min: Math.max(0, +$m('#nMin').value || 0),
      hora_inicio: $m('#nS').value, hora_fin: $m('#nE').value, zona_horaria: $m('#nTz').value, horario_texto: '', horas_dia: Math.max(0.5, +$m('#nHd').value || 7),
      lugar: $m('#nP').value.trim(), destinatarios: pk.valor(), modelo: $m('#nM').value.trim(), llevar: $m('#nRe').value.split(',').map((x) => x.trim()).filter(Boolean) };
    const cambia = ed && (iso(s.inicio) !== row.dias[0] || s.fechas.length !== row.dias.length || s.lugar !== row.lugar || s.hIni !== row.hora_inicio || s.hFin !== row.hora_fin || s.tz !== row.zona_horaria);
    let nuevo;
    try {
      if (ed) nuevo = await q(C.sb.from('edu_sesiones').update(row).eq('id', s.id).select('id').single());
      else nuevo = await q(C.sb.from('edu_sesiones').insert({ ...row, estado: 'abierta', created_by: String(C.S.me.email).toLowerCase() }).select('id').single());
    } catch (e) { return C.err(e); }
    C.toast(ed ? 'Cambios guardados' : 'Formación programada: ya puedes compartir el enlace');
    if (cambia && $m('#nAv')?.checked) { try { const n = await q(C.sb.rpc('edu_avisar', { p_sesion: s.id, p_tipo: 'cambio' })); C.toast(`Aviso del cambio a ${n} inscritos en cola`); } catch (e) { C.err(e); } }
    E.y = fechas[0].getFullYear(); E.m = fechas[0].getMonth() + 1; await recargar(); abrirSesion(nuevo.id);
  };
}

/* ---------- bloqueos y agenda del formador ---------- */
function elegirAccion(res, fecha) {
  const r = RM(res);
  hoja(`<h3>${esc(nombreR(r))} · ${fmt(D(fecha))}</h3><div class="ed-btns"><button class="btn primary" id="chF">+ Programar formación</button>
  ${r.tipo !== 'colaborador' ? '<button class="btn" id="chB">Bloquear de fecha a fecha</button><button class="btn" id="chA">Ver su agenda</button>' : ''}</div>`);
  $m('#chF').onclick = () => formSesion(res, fecha);
  if ($m('#chB')) $m('#chB').onclick = () => formBloqueo(res, fecha);
  if ($m('#chA')) $m('#chA').onclick = () => agenda(res, D(fecha));
}
function formBloqueo(res, fecha, editId, hasta) {
  const b = editId ? SM(editId) : null; const de = b ? iso(b.inicio) : fecha || iso(hoy0()), a = b ? iso(b.fin) : hasta || de;
  hoja(`<h3>${b ? 'Editar bloqueo' : 'Bloquear agenda'}</h3>
  <div style="color:var(--muted);font-size:13px">Solo lo ve el equipo de Formación. El resto solo ve las formaciones.</div>
  <label class="field"><span>Persona del equipo</span><select id="bR">${opcionesR(b ? b.res : res || E.RES.find((r) => r.tipo === 'propio')?.id, true)}</select></label>
  <div class="ed-g2"><label class="field"><span>Desde</span><input type="date" id="bD" value="${de}"></label><label class="field"><span>Hasta</span><input type="date" id="bH" value="${a}"></label></div>
  <div id="bInfo" style="font-size:13px;color:var(--muted)"></div>
  <label class="field"><span>Motivo</span><select id="bT">${MOTIVOS.map((t) => `<option>${t}</option>`).join('')}</select></label>
  <label class="field"><span>Detalle (opcional)</span><input id="bX" value="${esc(b ? b.titulo : '')}" placeholder="Ej. Visitas OMC Madrid"></label>
  <div class="ed-btns"><button class="btn primary" id="bOk">${b ? 'Guardar' : 'Bloquear'}</button>${b ? '<button class="btn danger" id="bDel">Quitar bloqueo</button>' : ''}<button class="btn" id="bAg">Ver su agenda</button></div>`);
  const info = () => { if ($m('#bH').value < $m('#bD').value) $m('#bH').value = $m('#bD').value; const x = D($m('#bD').value), z = D($m('#bH').value); const n = rango(x, z).length;
    const choca = E.SES.filter((s) => s !== b && s.res === $m('#bR').value && esForm(s) && s.estado !== 'cancelada' && s.fechas.some((d) => d >= x && d <= z));
    $m('#bInfo').innerHTML = `${n} día(s) laborable(s)` + (choca.length ? ` · <b style="color:var(--bad)">coincide con: ${choca.map((s) => esc(s.titulo)).join(', ')}</b>` : ''); };
  ['#bD', '#bH', '#bR'].forEach((x) => $m(x).onchange = info); info();
  $m('#bAg').onclick = () => agenda($m('#bR').value, D($m('#bD').value));
  $m('#bOk').onclick = async () => {
    const fechas = rango(D($m('#bD').value), D($m('#bH').value)); if (!fechas.length) return C.toast('El rango no tiene días laborables');
    const row = { company_id: EMPRESA(), tipo: 'bloqueo', recurso_id: $m('#bR').value, titulo: $m('#bX').value.trim() || $m('#bT').value, dias: fechas.map(iso), plazas_max: 0, plazas_min: 0, horas_dia: 0 };
    try { if (b) await q(C.sb.from('edu_sesiones').update(row).eq('id', b.id)); else await q(C.sb.from('edu_sesiones').insert({ ...row, created_by: String(C.S.me.email).toLowerCase() })); } catch (e) { return C.err(e); }
    C.toast(`Agenda bloqueada · ${fechas.length} día(s)`); E.verBloq = true; await recargar(); E.ag ? agenda(row.recurso_id, fechas[0]) : cerrar();
  };
  if ($m('#bDel')) $m('#bDel').onclick = async () => { try { await q(C.sb.from('edu_sesiones').delete().eq('id', b.id)); } catch (e) { return C.err(e); } C.toast('Bloqueo quitado'); await recargar(); E.ag ? agenda(b.res, b.inicio) : cerrar(); };
}
function agenda(resId, foco) {
  const r = RM(resId);
  if (!E.ag || E.ag.res !== resId) { const f = foco || new Date(E.y, E.m - 1, 1); E.ag = { res: resId, y: f.getFullYear(), m: f.getMonth(), sel: null, ancla: null }; }
  else if (foco) { E.ag.y = foco.getFullYear(); E.ag.m = foco.getMonth(); }
  const { y, m } = E.ag; const nd = new Date(y, m + 1, 0).getDate(); const lead = (new Date(y, m, 1).getDay() + 6) % 7;
  const mias = E.SES.filter((s) => s.res === resId && s.fechas.some((d) => d.getFullYear() === y && d.getMonth() === m));
  const by = {}; mias.forEach((s) => s.fechas.forEach((d) => { if (d.getFullYear() === y && d.getMonth() === m) (by[d.getDate()] ||= []).push(s); }));
  const sl = E.ag.sel; const enSel = (d) => sl && d >= sl[0] && d <= sl[1];
  let cel = ''; for (let i = 0; i < lead; i++) cel += '<div class="day out"></div>';
  for (let d = 1; d <= nd; d++) { const dt = new Date(y, m, d), we = !(dt.getDay() % 6);
    cel += `<div class="day ${we ? 'we' : ''} ${dt < hoy0() ? 'pas' : ''} ${iso(dt) === iso(hoy0()) ? 'hoy' : ''} ${enSel(dt) ? 'sel' : ''}" data-day="${iso(dt)}"><span class="n">${d}</span>${(by[d] || []).map((s) => `<div class="ev ${s.tipo === 'bloqueo' ? 'ed-hatch' : ''}" ${s.tipo === 'bloqueo' ? '' : `style="${colorCelda(s)}"`} data-ev="${s.id}" title="${esc(s.titulo)}">${s.tipo === 'bloqueo' ? '🔒 ' : ''}${esc(s.titulo)}</div>`).join('')}</div>`; }
  const cnt = (k) => mias.filter((s) => s.tipo === k && s.estado !== 'cancelada').reduce((a, s) => a + s.fechas.filter((d) => d.getMonth() === m && d.getDay() % 6).length, 0);
  const nSel = sl ? rango(sl[0], sl[1]).length : 0;
  hoja(`<h3>Agenda de ${esc(nombreR(r))}</h3>
  <div style="color:var(--muted);font-size:13px">${esc(subR(r))} · ${cnt('formacion')} días de formación y ${cnt('bloqueo')} bloqueados en ${MESES[m].toLowerCase()}. <b>Pulsa un día y luego otro para elegir un rango.</b></div>
  <div class="ed-btns"><div class="ed-mes"><button class="btn sm" id="agP">‹</button><b>${MESES[m]} ${y}</b><button class="btn sm" id="agN">›</button></div>
   <select class="input" id="agR" style="width:auto">${E.RES.filter((x) => x.activo && x.tipo !== 'colaborador').map((x) => `<option value="${x.id}" ${x.id === resId ? 'selected' : ''}>${esc(nombreR(x))}</option>`).join('')}</select></div>
  <div class="ed-cal">${['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((x) => `<div class="h">${x}</div>`).join('')}${cel}</div>
  ${sl ? `<div class="ed-selbar"><b>${fmtS(sl[0])}${iso(sl[0]) !== iso(sl[1]) ? ' → ' + fmtS(sl[1]) : ''}</b><span style="opacity:.75">${nSel} día(s) laborable(s)</span>
    <select class="input" id="sbT">${MOTIVOS.map((t) => `<option>${t}</option>`).join('')}</select><input class="input" id="sbX" placeholder="Detalle (opcional)" style="flex:1;min-width:120px">
    <button class="btn sm" id="sbB">Bloquear</button><button class="btn sm primary" id="sbF">+ Formación</button><button class="btn sm" id="sbC">Limpiar</button></div>` : ''}`, true);
  $m('#agP').onclick = () => { E.ag.m--; if (E.ag.m < 0) { E.ag.m = 11; E.ag.y--; } agenda(resId); };
  $m('#agN').onclick = () => { E.ag.m++; if (E.ag.m > 11) { E.ag.m = 0; E.ag.y++; } agenda(resId); };
  $m('#agR').onchange = (ev) => { const st = { y: E.ag.y, m: E.ag.m }; E.ag = null; agenda(ev.target.value, new Date(st.y, st.m, 1)); };
  $$m('[data-ev]').forEach((x) => x.onclick = (ev) => { ev.stopPropagation(); const s = SM(x.dataset.ev); if (s.tipo === 'bloqueo') formBloqueo(null, null, s.id); else abrirSesion(s.id); });
  $$m('[data-day]').forEach((x) => x.onclick = () => { const d = D(x.dataset.day);
    if (!E.ag.ancla || (E.ag.sel && iso(E.ag.sel[0]) !== iso(E.ag.sel[1]))) { E.ag.ancla = d; E.ag.sel = [d, d]; } else { const a = E.ag.ancla; E.ag.sel = d < a ? [d, a] : [a, d]; E.ag.ancla = null; }
    agenda(resId); });
  if (sl) {
    $m('#sbC').onclick = () => { E.ag.sel = null; E.ag.ancla = null; agenda(resId); };
    $m('#sbB').onclick = async () => { const fechas = rango(sl[0], sl[1]); if (!fechas.length) return C.toast('El rango no tiene días laborables');
      try { await q(C.sb.from('edu_sesiones').insert({ company_id: EMPRESA(), tipo: 'bloqueo', recurso_id: resId, titulo: $m('#sbX').value.trim() || $m('#sbT').value, dias: fechas.map(iso), plazas_max: 0, plazas_min: 0, horas_dia: 0, created_by: String(C.S.me.email).toLowerCase() })); } catch (e) { return C.err(e); }
      C.toast(`Bloqueados ${fechas.length} día(s)`); E.ag.sel = null; E.verBloq = true; await recargar(); agenda(resId); };
    $m('#sbF').onclick = () => { const st = iso(sl[0]); E.ag = null; formSesion(resId, st); setTimeout(() => { const n = $m('#nN'); if (n) n.value = Math.max(1, nSel); }, 0); };
  }
}

/* =================== CONVOCATORIAS =================== */
function destinos() {
  const ss = E.comp.ids.map(SM).filter(Boolean);
  const sal = E.SAL.filter((l) => ss.some((x) => elegible(x.aud, l)));
  const enc = new Set(sal.filter((x) => x.encargado_email).map((x) => x.encargado_email));
  const am = new Set(sal.map((x) => x.am_email).filter(Boolean));
  return { sal, enc, am };
}
function textos() {
  const ss = E.comp.ids.map(SM).filter(Boolean).sort((a, b) => a.inicio - b.inicio); const rec = E.comp.tipo === 'recordatorio';
  return { ss, asunto: rec ? `Últimas plazas: ${ss.length === 1 ? ss[0].titulo : ss.length + ' formaciones'}` : `Nueva convocatoria de formación${ss.length === 1 ? ': ' + ss[0].titulo : ' (' + ss.length + ' formaciones)'}`,
    intro: rec ? 'Todavía quedan plazas libres en estas formaciones. Si alguien de tu equipo puede aprovecharlas, apúntalo desde el enlace: las plazas se asignan por orden hasta completar el cupo.'
      : 'Os compartimos las próximas formaciones. Desde el enlace podéis apuntar a las personas de vuestro salón; las plazas se asignan por orden de inscripción hasta completar el cupo.' };
}
function vConv(el) {
  const up = proximas(); const t = textos(); const extra = E.extra.split(/[\s,;]+/).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
  const d = destinos(); const nRec = new Set([...(E.aEnc ? d.enc : []), ...(E.aAm ? d.am : []), ...extra.map((x) => x.toLowerCase())]).size;
  const sinMail = d.sal.filter((x) => !x.encargado_email).length;
  el.innerHTML = `<div class="ed-g2" style="align-items:start"><div style="display:grid;gap:10px">
    <div class="ed-card"><div class="ed-sec">1 · Tipo de correo</div>${sel('ed-ct', 'Correo', E.comp.tipo, [['convocatoria', 'Nueva convocatoria'], ['recordatorio', 'Recordatorio de plazas libres']])}</div>
    <div class="ed-card"><div class="ed-sec">2 · Formaciones (${E.comp.ids.length})</div>
      <div class="ed-btns" style="margin:6px 0"><button class="btn sm" id="ed-sl">Con plazas libres (14 días)</button><button class="btn sm" id="ed-sr">En riesgo</button><button class="btn sm" id="ed-sn">Ninguna</button></div>
      <div style="max-height:340px;overflow:auto">${up.slice(0, 120).map((s) => { const se = sem(s); return `<label class="ed-chk" style="align-items:flex-start"><input type="checkbox" data-ci="${s.id}" ${E.comp.ids.includes(s.id) ? 'checked' : ''}><span style="flex:1">${esc(s.titulo)}<span class="rl-sub">${fmtS(s.inicio)} · ${esc(nombreR(RM(s.res)))} · ${s.ins.length}/${s.max} · ${esc(audTexto(s.aud))}</span></span><span class="ed-pill ${se.c}">${libres(s)} libres</span></label>`; }).join('') || '<div style="color:var(--muted)">No hay formaciones futuras.</div>'}</div></div>
    <div class="ed-card"><div class="ed-sec">3 · Destinatarios (${nRec})</div>
      <p style="color:var(--muted);font-size:13px;margin:0 0 6px">Salen solos según a quién va dirigida cada formación: <b>${d.sal.length} salones</b>${sinMail ? ` · <a class="lk" style="cursor:pointer;color:var(--bad)" id="ed-sinm">${sinMail} sin email de encargado</a>` : ''}.</p>
      <label class="ed-chk"><input type="checkbox" id="ed-aenc" ${E.aEnc ? 'checked' : ''}> Encargados de esos salones (${d.enc.size})</label>
      <label class="ed-chk"><input type="checkbox" id="ed-aam" ${E.aAm ? 'checked' : ''}> Sus área managers (${d.am.size})</label>
      <label class="field"><span>Otros correos (separados por coma)</span><input id="ed-xtra" value="${esc(E.extra)}" placeholder="rrhh@…, direccion@…"></label></div>
  </div><div style="display:grid;gap:10px">
    <div class="ed-mail"><div class="mh">Asunto: <b>${esc(t.asunto)}</b></div><div class="mb"><div>Hola:</div><div>${esc(t.intro)}</div>
      ${t.ss.map((s) => `<div class="ms"><b>${esc(s.titulo)}</b><div style="color:var(--muted);font-size:12.5px">${fmt(s.inicio)}${s.fechas.length > 1 ? ' → ' + fmt(s.fin) : ''}${s.hIni ? ' · ' + esc(hTxt(s)) : ''}<br>Dirigida a: ${esc(audTexto(s.aud))} · ${esc(nombreR(RM(s.res)))} · ${s.online ? 'Online' : esc(s.lugar || 'Presencial')}${s.modelo ? ' · con modelo' : ''}</div><span class="ed-pill ${libres(s) <= 2 ? 'bad' : 'ok'}">${libres(s)} plazas libres</span></div>`).join('') || '<div style="color:var(--muted)">Elige al menos una formación.</div>'}
      <span class="ed-cta">Inscribir a mi equipo →</span></div></div>
    <div class="ed-btns"><button class="btn primary" id="ed-send" ${t.ss.length && nRec ? '' : 'disabled'}>Enviar a ${nRec} destinatarios</button></div>
    <p style="color:var(--muted);font-size:12.5px;margin:0">Cada destinatario recibe su correo por separado, sin ver a los demás, con un enlace de inscripción sin usuario. Los correos salen en segundo plano en los minutos siguientes.</p>
  </div></div>
  <div class="ed-sec" style="margin-top:12px">Correos enviados</div>
  ${E.CONV.length ? `<div class="lc-wrap"><table class="lc-t"><thead><tr><th>Fecha</th><th>Tipo</th><th>Asunto</th><th class="n">Destinatarios</th><th class="n">Enviados</th><th class="n">Pendientes</th><th class="n">Con error</th><th></th></tr></thead><tbody>
    ${E.CONV.map((c) => { const st = E.ENV[c.id] || {}; return `<tr><td data-v="${c.created_at}">${fdt(c.created_at)}</td><td>${c.tipo === 'recordatorio' ? 'Recordatorio de plazas' : 'Convocatoria'}</td><td>${esc(c.asunto)}</td><td class="n">${c.destinatarios}</td><td class="n">${st.enviado || 0}</td><td class="n">${st.pendiente || 0}</td><td class="n ${st.error ? 'bad' : ''}">${st.error || 0}</td><td><button class="btn sm" data-cpm="${c.token}">Copiar enlace</button></td></tr>`; }).join('')}</tbody></table></div>
    <div class="ed-btns" style="margin-top:8px"><button class="btn sm" id="ed-ya">Enviar ya los pendientes</button></div>` : '<p class="ed-vacio">Todavía no se ha enviado ningún correo.</p>'}`;
  el.querySelector('#ed-ct').onchange = (ev) => { E.comp.tipo = ev.target.value; otraVez(); };
  el.querySelectorAll('[data-ci]').forEach((c) => c.onchange = () => { E.comp.ids = c.checked ? [...E.comp.ids, c.dataset.ci] : E.comp.ids.filter((x) => x !== c.dataset.ci); otraVez(); });
  el.querySelector('#ed-sl').onclick = () => { E.comp.ids = up.filter((s) => libres(s) > 0 && diff(s.inicio) <= 14).map((s) => s.id); otraVez(); };
  el.querySelector('#ed-sr').onclick = () => { E.comp.ids = up.filter((s) => sem(s).k === 'r').map((s) => s.id); otraVez(); };
  el.querySelector('#ed-sn').onclick = () => { E.comp.ids = []; otraVez(); };
  el.querySelector('#ed-aenc').onchange = (ev) => { E.aEnc = ev.target.checked; otraVez(); };
  el.querySelector('#ed-aam').onchange = (ev) => { E.aAm = ev.target.checked; otraVez(); };
  const xt = el.querySelector('#ed-xtra'); xt.onchange = () => { E.extra = xt.value; otraVez(); };
  const sm = el.querySelector('#ed-sinm'); if (sm) sm.onclick = () => { E.salF.contacto = 'sin'; goView('salones'); };
  el.querySelectorAll('[data-cpm]').forEach((b) => b.onclick = () => copiar(enlaceConv(b.dataset.cpm)));
  el.querySelector('#ed-send').onclick = async () => {
    const tx = textos();
    if (!(await confirmar(`¿Enviar ${tx.ss.length === 1 ? 'la convocatoria' : 'las ' + tx.ss.length + ' formaciones'} a ${nRec} destinatarios?`, 'Cada uno recibe su correo con el enlace de inscripción. No se puede deshacer.'))) return otraVez();
    const r = await hacer(() => q(C.sb.rpc('edu_convocar', { p_tipo: E.comp.tipo, p_sesiones: E.comp.ids, p_encargados: E.aEnc, p_ams: E.aAm, p_extra: extra, p_asunto: tx.asunto, p_intro: tx.intro })),
      (x) => `${x.destinatarios} correos en cola: salen en los próximos minutos`).catch(() => null);
    if (!r) return;
    C.sb.functions.invoke('educacion', { body: { op: 'enviar' } }).catch(() => {});   // adelanta el primer lote; el resto lo envía el programador
    E.comp.ids = []; E.extra = ''; await conRecarga();
  };
  const ya = el.querySelector('#ed-ya'); if (ya) ya.onclick = async () => {
    try { const { data, error } = await C.sb.functions.invoke('educacion', { body: { op: 'enviar' } }); if (error) throw error; if (data?.error) throw new Error(data.error); C.toast(`Enviados ${data.enviados} · con error ${data.errores}`); } catch (e) { C.err(e); }
    conRecarga();
  };
}

/* =================== RECURSOS =================== */
function vRecursos(el) {
  const y = E.y, m = E.m; const enM = (d) => d.getFullYear() === y && d.getMonth() + 1 === m;
  const ms = E.SES.filter((s) => s.fechas.some(enM)); let lab = 0; for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) if (new Date(y, m - 1, d).getDay() % 6) lab++;
  const ocup = (r) => { const mias = ms.filter((s) => s.res === r.id && s.estado !== 'cancelada'); const cnt = (k) => mias.filter((s) => s.tipo === k).reduce((a, s) => a + s.fechas.filter((d) => enM(d) && d.getDay() % 6).length, 0);
    const f = cnt('formacion'), b = cnt('bloqueo'), fe = cnt('festivo'); return { f, b, fe, libre: Math.max(0, lab - f - b - fe), n: mias.filter(esForm).length, ins: mias.filter(esForm).reduce((x, s) => x + s.ins.length, 0) }; };
  const list = E.RES.filter((r) => !E.resTipo || r.tipo === E.resTipo);
  el.innerHTML = `<div class="rl-bar">${mesNav()}${sel('ed-rt', 'Tipo', E.resTipo, [['', 'Todos'], ...Object.entries(TIPOS)])}<span style="flex:1"></span>
    <button class="btn primary" id="ed-addR">+ Nuevo recurso</button><button class="btn" id="ed-tplR">Plantilla / importar</button></div>
  <p class="ed-intro">Quien imparte: alguien del equipo, una persona externa o un proveedor (GHD, Skeyndor, Wella…) cuya formación coordináis.</p>
  <div class="lc-wrap"><table class="lc-t"><thead><tr><th>Recurso</th><th>Tipo</th><th>Contacto</th><th>Ocupación de ${MESES[m - 1].toLowerCase()}</th><th></th></tr></thead><tbody>
  ${list.map((r) => { const o = ocup(r); return `<tr style="${r.activo ? '' : 'opacity:.5'}"><td><b>${esc(nombreR(r))}</b><span class="rl-sub">${esc(r.tipo === 'colaborador' ? (r.nombre || r.apellidos ? 'Contacto: ' + r.nombre + ' ' + r.apellidos : '') : r.empresa)}${r.especialidad ? ' · ' + esc(r.especialidad) : ''}</span></td>
    <td><span class="ed-pill ${r.tipo === 'propio' ? 'info' : r.tipo === 'colaborador' ? 'warn' : 'mute'}">${TIPOS[r.tipo]}</span>${r.sede ? `<span class="rl-sub">${esc(r.sede)}</span>` : ''}${r.coordinador ? `<span class="rl-sub">Coordina: ${esc(r.coordinador)}</span>` : ''}${r.activo ? '' : '<span class="rl-sub">Inactivo</span>'}</td>
    <td class="muted">${esc(r.email) || '—'}<span class="rl-sub">${esc(r.telefono)}</span></td>
    <td data-v="${o.f}">${r.tipo === 'propio' ? `<div class="ed-stack"><i style="width:${o.f / lab * 100}%;background:var(--accent)"></i><i style="width:${o.b / lab * 100}%;background:#9aa2b8"></i><i style="width:${o.fe / lab * 100}%;background:#cfd4e0"></i></div><span class="rl-sub">${o.f} d formación · ${o.b} d bloqueados · ${o.libre} d libres</span>` : `<span class="rl-sub">${o.n} sesiones · ${o.ins} inscritos</span>`}</td>
    <td style="white-space:nowrap">${r.tipo !== 'colaborador' ? `<button class="btn sm" data-ag="${r.id}">Agenda</button> ` : ''}<button class="btn sm" data-er="${r.id}">Editar</button></td></tr>`; }).join('')}</tbody></table></div>
  <div class="ed-leg"><span><i style="background:var(--accent)"></i>Formación</span><span><i style="background:#9aa2b8"></i>Bloqueos</span><span><i style="background:#cfd4e0"></i>Festivo</span><span><i style="background:var(--soft);border:1px solid var(--line)"></i>Libre</span></div>`;
  bindMes(el);
  el.querySelector('#ed-rt').onchange = (ev) => { E.resTipo = ev.target.value; otraVez(); };
  el.querySelector('#ed-addR').onclick = () => formRecurso();
  el.querySelector('#ed-tplR').onclick = plantillaRecursos;
  el.querySelectorAll('[data-er]').forEach((b) => b.onclick = () => formRecurso(b.dataset.er));
  el.querySelectorAll('[data-ag]').forEach((b) => b.onclick = () => agenda(b.dataset.ag));
}
function formRecurso(id) {
  const r = id ? RM(id) : { tipo: 'propio', nombre: '', apellidos: '', empresa: '', sede: '', email: '', telefono: '', especialidad: '', coordinador: '', activo: true, fijo: true };
  const usado = id && E.SES.some((s) => s.res === id);
  hoja(`<h3>${id ? 'Editar recurso' : 'Nuevo recurso'}</h3>
  <label class="field"><span>Tipo</span><select id="rT">${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}" ${r.tipo === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
  <label class="field"><span id="rCompL">Empresa</span><input id="rComp" value="${esc(r.empresa)}" placeholder="Ej. GHD, Skeyndor…"></label>
  <div class="ed-g2"><label class="field"><span id="rFL">Nombre</span><input id="rF" value="${esc(r.nombre)}"></label><label class="field"><span id="rLL">Apellidos</span><input id="rL" value="${esc(r.apellidos)}"></label>
  <label class="field"><span>Sede / zona</span><input id="rS" value="${esc(r.sede)}" placeholder="Madrid, Barcelona, Nacional…"></label><label class="field"><span>Especialidad</span><input id="rSp" value="${esc(r.especialidad)}"></label>
  <label class="field"><span>Email</span><input id="rE" value="${esc(r.email)}"></label><label class="field"><span>Teléfono</span><input id="rP" value="${esc(r.telefono)}"></label></div>
  <label class="field" id="rCoW"><span>Coordinador interno</span><input id="rCo" value="${esc(r.coordinador)}"></label>
  <label class="ed-chk"><input type="checkbox" id="rPin" ${r.fijo ? 'checked' : ''}> Mostrar siempre su columna en el planning</label>
  <label class="ed-chk"><input type="checkbox" id="rA" ${r.activo ? 'checked' : ''}> Activo</label>
  <div class="ed-btns"><button class="btn primary" id="rOk">${id ? 'Guardar' : 'Crear recurso'}</button>${id ? `<button class="btn danger" id="rDel">${usado ? 'Desactivar' : 'Eliminar'}</button>` : ''}</div>`);
  const sync = () => { const t = $m('#rT').value; $m('#rCompL').textContent = t === 'colaborador' ? 'Empresa / proveedor *' : 'Empresa (opcional)'; $m('#rFL').textContent = t === 'colaborador' ? 'Nombre del contacto' : 'Nombre *'; $m('#rLL').textContent = t === 'colaborador' ? 'Apellidos del contacto' : 'Apellidos'; $m('#rCoW').style.display = t === 'propio' ? 'none' : ''; };
  $m('#rT').onchange = sync; sync();
  $m('#rOk').onclick = async () => {
    const row = { company_id: EMPRESA(), tipo: $m('#rT').value, empresa: $m('#rComp').value.trim(), nombre: $m('#rF').value.trim(), apellidos: $m('#rL').value.trim(), sede: $m('#rS').value.trim(), especialidad: $m('#rSp').value.trim(), email: $m('#rE').value.trim(), telefono: $m('#rP').value.trim(), coordinador: $m('#rCo').value.trim(), fijo: $m('#rPin').checked, activo: $m('#rA').checked };
    if (row.tipo === 'colaborador' && !row.empresa) return C.toast('Indica la empresa'); if (row.tipo !== 'colaborador' && !row.nombre) return C.toast('Indica el nombre');
    try { if (id) await q(C.sb.from('edu_recursos').update(row).eq('id', id)); else await q(C.sb.from('edu_recursos').insert({ ...row, orden: E.RES.length })); } catch (e) { return C.err(e); }
    C.toast(id ? 'Recurso actualizado' : 'Recurso creado'); await recargar(); cerrar();
  };
  if ($m('#rDel')) $m('#rDel').onclick = async () => { try { if (usado) await q(C.sb.from('edu_recursos').update({ activo: false }).eq('id', id)); else await q(C.sb.from('edu_recursos').delete().eq('id', id)); } catch (e) { return C.err(e); } C.toast(usado ? 'Desactivado (tiene histórico)' : 'Eliminado'); await recargar(); cerrar(); };
}
function cajaPlantilla(titulo, ayuda, tpl, importar) {
  hoja(`<h3>${esc(titulo)}</h3><div style="color:var(--muted);font-size:13px">${ayuda}</div>
  <textarea class="input ed-tpl" id="tplT">${esc(tpl)}</textarea>
  <div class="ed-btns"><button class="btn" id="tplC">Copiar plantilla</button><label class="btn" style="cursor:pointer">Subir CSV<input type="file" id="tplF" accept=".csv,.txt" hidden></label><button class="btn primary" id="tplI">Importar filas</button></div>`);
  $m('#tplC').onclick = () => copiar(tpl);
  $m('#tplF').onchange = (ev) => { const f = ev.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { $m('#tplT').value = rd.result; }; rd.readAsText(f); };
  $m('#tplI').onclick = async () => { const rows = $m('#tplT').value.trim().split(/\r?\n/).slice(1).filter((l) => l.trim()).map((l) => l.split(/[;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''))); await importar(rows); };
}
const TPL_RES = 'tipo;empresa;nombre;apellidos;sede;especialidad;email;telefono;coordinador\npropio;Provalliance;Laura;García López;Madrid;Color;laura.garcia@empresa.com;600000000;\ncolaborador;GHD;Marta;Ruiz;Nacional;Herramientas;formacion@ghd.com;;Jaime\nexterno;Estudio NL;Nuria;Lavand;Madrid;Tratamientos;;;Jaime';
function plantillaRecursos() {
  cajaPlantilla('Plantilla de recursos', 'Una fila por formador o proveedor, separada por punto y coma. Tipo: <b>propio</b>, <b>colaborador</b> o <b>externo</b>.', TPL_RES, async (rows) => {
    const ok = rows.filter((c) => TIPOS[(c[0] || '').toLowerCase()] && ((c[0] || '').toLowerCase() === 'colaborador' ? c[1] : c[2])).map((c, i) => ({ company_id: EMPRESA(), tipo: c[0].toLowerCase(), empresa: c[1] || '', nombre: c[2] || '', apellidos: c[3] || '', sede: c[4] || '', especialidad: c[5] || '', email: c[6] || '', telefono: c[7] || '', coordinador: c[8] || '', activo: true, fijo: c[0].toLowerCase() !== 'colaborador', orden: E.RES.length + i }));
    if (!ok.length) return C.toast('No hay filas válidas');
    try { await q(C.sb.from('edu_recursos').insert(ok)); } catch (e) { return C.err(e); }
    C.toast(`${ok.length} recursos importados${rows.length - ok.length ? ' · ' + (rows.length - ok.length) + ' filas con errores' : ''}`); await recargar(); cerrar();
  });
}

/* =================== SALONES Y ENCARGADOS =================== */
function vSalones(el) {
  const f = E.salF;
  const list = E.SAL.filter((l) => FB.casa(E.salQ, [l.nombre, l.dni, l.marca, l.am_nombre, l.encargado, l.encargado_email, l.fq])
    && (!f.marca || l.marca === f.marca) && (!f.zona || l.zona === f.zona) && (!f.modelo || (f.modelo === 'propio') === l.propio)
    && (!f.contacto || (f.contacto === 'sin' ? !l.encargado_email : !!l.encargado_email)));
  const sin = E.SAL.filter((l) => !l.encargado_email).length;
  el.innerHTML = `<p class="ed-intro">Los salones son los locales de Synqalia en explotación (ficha del local). Aquí solo se añade el encargado/a de cada salón y su email, que recibe las convocatorias junto con su área manager.</p>
  <div class="rl-bar"><label class="rl-f rl-q"><span>Buscar</span><input class="input" id="ed-sq" value="${esc(E.salQ)}" placeholder="Salón, franquiciado, AM, encargado…"></label>
    ${sel('ed-sm', 'Marca', f.marca, [['', 'Todas'], ...marcas().map((m) => [m, m])])}${sel('ed-sz', 'Zona', f.zona, [['', 'Todas'], ...zonas().map((z) => [z, z])])}
    ${sel('ed-so', 'Tipo', f.modelo, [['', 'Propios y franquicias'], ['propio', 'Propios'], ['franquicia', 'Franquicias']])}
    ${sel('ed-sc', 'Encargado', f.contacto, [['', 'Todos'], ['sin', `Sin email (${sin})`], ['con', 'Con email']])}
    <span style="flex:1"></span><button class="btn" id="ed-tplS">Plantilla / importar encargados</button></div>
  <div class="lc-wrap"><table class="lc-t"><thead><tr><th>ID de salón</th><th>Salón</th><th>Marca</th><th>Tipo</th><th>Zona</th><th>Área manager</th><th>Encargado/a</th><th>Email del encargado</th></tr></thead><tbody>
  ${list.map((l) => `<tr data-l data-sal="${l.id}"><td class="lc-dni">${esc(l.dni || '')}</td><td><b>${esc(l.nombre)}</b></td><td>${esc(l.marca)}</td><td>${l.propio ? 'Propio' : 'Franquicia'}</td><td>${esc(l.zona)}${l.region === 'canarias' && l.zona !== 'Canarias' ? ' (Canarias)' : ''}</td><td>${esc(l.am_nombre)}</td><td>${esc(l.encargado) || '<span class="muted">—</span>'}</td><td>${esc(l.encargado_email) || '<span class="bad">Sin email</span>'}</td></tr>`).join('')}</tbody></table></div>
  <p style="color:var(--muted);font-size:12.5px">${list.length} salones. Pulsa uno para poner o cambiar su encargado/a.</p>`;
  const sq = el.querySelector('#ed-sq'); sq.oninput = () => { E.salQ = sq.value; clearTimeout(sq._t); sq._t = setTimeout(() => { otraVez(); const n = document.getElementById('ed-sq'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 300); };
  [['ed-sm', 'marca'], ['ed-sz', 'zona'], ['ed-so', 'modelo'], ['ed-sc', 'contacto']].forEach(([id, k]) => { el.querySelector('#' + id).onchange = (ev) => { f[k] = ev.target.value; otraVez(); }; });
  el.querySelector('#ed-tplS').onclick = plantillaSalones;
  el.querySelectorAll('[data-sal]').forEach((r) => r.onclick = () => formContacto(+r.dataset.sal));
}
function formContacto(id) {
  const l = E.salById[id];
  hoja(`<h3>${esc(l.nombre)}</h3><div style="color:var(--muted);font-size:13px">${esc(l.dni || '')} · ${esc(l.marca)} · ${l.propio ? 'Propio' : 'Franquicia'} · AM: ${esc(l.am_nombre || '—')}</div>
  <div class="ed-g2"><label class="field"><span>Encargado/a</span><input id="cN" value="${esc(l.encargado)}"></label><label class="field"><span>Email</span><input id="cE" type="email" value="${esc(l.encargado_email)}"></label></div>
  <div class="ed-btns"><button class="btn primary" id="cOk">Guardar</button></div>`);
  $m('#cOk').onclick = async () => {
    const e = $m('#cE').value.trim().toLowerCase(); if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return C.toast('Revisa el email');
    try { await q(C.sb.from('edu_contactos').upsert({ local_id: id, company_id: EMPRESA(), nombre: $m('#cN').value.trim(), email: e, updated_at: new Date().toISOString(), updated_by: String(C.S.me.email).toLowerCase() })); } catch (x) { return C.err(x); }
    C.toast('Encargado guardado'); await recargar(); cerrar();
  };
}
function plantillaSalones() {
  const tpl = 'id_salon;salon;encargado;email\n' + E.SAL.slice(0, 3).map((l) => `${l.dni || ''};${l.nombre};${l.encargado || 'Nombre Apellido'};${l.encargado_email || 'salon@empresa.com'}`).join('\n');
  cajaPlantilla('Encargados de salón', 'Una fila por salón, separada por punto y coma. Se casa por <b>ID de salón</b> o, si no lo hay, por el nombre exacto del salón.', tpl, async (rows) => {
    const porDni = Object.fromEntries(E.SAL.filter((l) => l.dni).map((l) => [l.dni.toLowerCase(), l])); const porNom = Object.fromEntries(E.SAL.map((l) => [l.nombre.toLowerCase(), l]));
    const ok = [], mal = [];
    rows.forEach((c) => { const l = porDni[(c[0] || '').toLowerCase()] || porNom[(c[1] || '').toLowerCase()]; const e = (c[3] || '').toLowerCase();
      if (!l || (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) mal.push(c[1] || c[0]); else ok.push({ local_id: l.id, company_id: EMPRESA(), nombre: c[2] || '', email: e, updated_at: new Date().toISOString(), updated_by: String(C.S.me.email).toLowerCase() }); });
    if (!ok.length) return C.toast('No se ha casado ninguna fila con un salón');
    try { await q(C.sb.from('edu_contactos').upsert(ok)); } catch (e) { return C.err(e); }
    C.toast(`${ok.length} encargados guardados${mal.length ? ' · sin casar: ' + mal.slice(0, 5).join(', ') + (mal.length > 5 ? '…' : '') : ''}`); await recargar(); cerrar();
  });
}

/* =================== HORAS PARA RRHH =================== */
function vHoras(el) {
  const filas = E.SES.flatMap((s) => s.ins.filter((e) => e.asistencia === 'no_asistio').map((e) => ({ s, e }))).filter((x) => !E.horasF || x.e.rrhh === E.horasF).sort((a, b) => b.s.inicio - a.s.inicio);
  const tot = filas.reduce((a, x) => a + horasTot(x.s), 0);
  el.innerHTML = `<p class="ed-intro">Cada no asistencia llega aquí con sus horas para decidir si se regulariza en nómina o cuadrante, si la persona las recupera en el salón o si estuvo justificada.</p>
  <div class="rl-bar">${sel('ed-hf', 'Decisión', E.horasF, [['pendiente', 'Pendientes de decidir'], ['', 'Todas'], ...Object.entries(RRHH).filter(([k]) => k !== 'pendiente')])}<span style="flex:1"></span><span style="font-size:13px;color:var(--muted)">${filas.length} personas · ${nf(tot)} h</span></div>
  ${filas.length ? `<div class="lc-wrap"><table class="lc-t"><thead><tr><th>Fecha</th><th>Formación</th><th>Persona</th><th>Salón</th><th class="n">Horas</th><th>Decisión de RRHH</th></tr></thead><tbody>
  ${filas.map(({ s, e }) => `<tr><td data-v="${iso(s.inicio)}">${fmtS(s.inicio)}</td><td><a class="lk" style="cursor:pointer" data-s="${s.id}">${esc(s.titulo)}</a></td><td><b>${esc(e.persona)}</b><span class="rl-sub">${esc(e.puesto)}</span></td><td>${esc(e.salon)}</td><td class="n">${nf(horasTot(s))}</td>
    <td><select class="input" style="width:auto" data-rh="${e.id}">${Object.entries(RRHH).map(([k, v]) => `<option value="${k}" ${e.rrhh === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>` : '<p class="ed-vacio">No hay no asistencias con este filtro.</p>'}`;
  el.querySelector('#ed-hf').onchange = (ev) => { E.horasF = ev.target.value; otraVez(); };
  el.querySelectorAll('[data-s]').forEach((a) => a.onclick = () => abrirSesion(a.dataset.s));
  el.querySelectorAll('[data-rh]').forEach((x) => x.onchange = async () => { await hacer(() => q(C.sb.from('edu_inscripciones').update({ rrhh: x.value }).eq('id', x.dataset.rh)), 'Decisión de RRHH guardada').catch(() => {}); conRecarga(); });
}

/* =================== PERMISOS =================== */
function vPermisos(el) {
  const miembros = (C.S.spaceMembers || []).filter((x) => x.space_id === ES);
  const nom = (e) => C.member?.(e)?.name || (C.S.members || []).find((m) => String(m.email).toLowerCase() === String(e).toLowerCase())?.name || e;
  el.innerHTML = `<p class="ed-intro">Quién hace qué en Educación. El administrador y los responsables del grupo son siempre <b>Equipo de Formación</b>. Las personas del grupo que llevan salones entran como <b>Área manager</b> (ven y apuntan gente de los salones destinatarios); el resto, en <b>Consulta</b>. Aquí das el permiso de Formación o de RRHH a quien lo necesite. Para añadir personas al grupo, usa «Equipo y accesos».</p>
  <div class="lc-wrap"><table class="lc-t"><thead><tr><th>Persona</th><th>Email</th><th>Permiso</th><th></th></tr></thead><tbody>
  ${E.PERM.map((p) => `<tr><td><b>${esc(nom(p.email))}</b></td><td class="muted">${esc(p.email)}</td><td>${esc(ROLES[p.rol])}</td><td><button class="btn sm danger" data-qp="${esc(p.email)}">Quitar</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nadie con permiso propio todavía.</td></tr>'}</tbody></table></div>
  <div class="rl-bar" style="margin-top:8px"><label class="rl-f"><span>Persona</span><select class="input" id="ed-pe"><option value="">Elige…</option>${(C.S.members || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name))).map((m) => `<option value="${esc(String(m.email).toLowerCase())}">${esc(m.name || m.email)}</option>`).join('')}</select></label>
    ${sel('ed-pr', 'Permiso', 'rrhh', [['rrhh', 'RRHH'], ['formacion', 'Equipo de Formación']])}<button class="btn primary" id="ed-pok">Dar permiso</button></div>
  <div class="ed-sec" style="margin-top:10px">Personas del grupo Educación (${miembros.length})</div>
  <div style="font-size:13px;color:var(--muted)">${miembros.map((x) => esc(nom(x.email)) + (x.rol === 'responsable' ? ' (responsable)' : '')).join(' · ') || 'Todavía no hay nadie en el grupo además del administrador.'}</div>`;
  el.querySelector('#ed-pok').onclick = async () => { const e = el.querySelector('#ed-pe').value; if (!e) return C.toast('Elige la persona');
    try { await q(C.sb.from('edu_permisos').upsert({ company_id: EMPRESA(), email: e, rol: el.querySelector('#ed-pr').value, created_by: String(C.S.me.email).toLowerCase() })); } catch (x) { return C.err(x); }
    C.toast('Permiso guardado'); conRecarga(); };
  el.querySelectorAll('[data-qp]').forEach((b) => b.onclick = async () => { try { await q(C.sb.from('edu_permisos').delete().eq('company_id', EMPRESA()).eq('email', b.dataset.qp)); } catch (x) { return C.err(x); } C.toast('Permiso quitado'); conRecarga(); });
}
