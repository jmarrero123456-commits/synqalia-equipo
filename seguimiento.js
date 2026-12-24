/* Synqalia · Red · Seguimiento de salones
   - Un seguimiento es mensual (cifras y cuestionario corto), anual (cuestionario completo) o una conversación sobre un
     tema. Se crea desde la lista o desde la ficha del local y queda en su Historial (formulario: seguimiento-form.js).
   - Cierres mensuales (cifras de Maxneo, importadas de Excel sin API) con el comentario del AM.
   Todo cuelga del local (local_id). Quién ve y escribe lo decide el servidor (local_ve / red_permisos «historial»).
   Fotos por lib/storage (bucket privado «red», enlaces firmados que caducan). */
import * as FB from './franq-buscar.js?v=1';
import { redStorage, isRedRef } from './storage.js?v=20261222t';
import { abrirSeguimiento, editarPreguntas, nota1, colorNota, porBloques } from './seguimiento-form.js?v=20261224fq';

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const yo = () => String(C.S.me?.email || '').toLowerCase();
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const hoy = () => new Date().toISOString().slice(0, 10);
const eur = (n) => (n == null || n === '' ? '' : new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' }).format(+n));
const pct = (n) => (n == null || !isFinite(n) ? '' : (n >= 0 ? '+' : '') + Math.round(n * 100) + '%');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesTxt = (m) => (m ? MESES[+String(m).slice(5, 7) - 1] + ' ' + String(m).slice(0, 4) : '');
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}-01`;
const mesAnterior = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return ym(d.getFullYear(), d.getMonth() + 1); };
const restaAnio = (m) => ym(+m.slice(0, 4) - 1, +m.slice(5, 7));
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const num = (v) => (v == null || v === '' ? null : typeof v === 'number' ? v : +String(v).replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const quien = (e) => C.member(e)?.name || e || '';

function css() {
  if (document.getElementById('sg-css')) return;
  const s = document.createElement('style'); s.id = 'sg-css';
  s.textContent = `
  .sg-v { border:1px solid var(--line); border-radius:12px; padding:9px 12px; background:var(--panel); display:grid; gap:8px; }
  .sg-v .m { color:var(--muted); font-size:12.5px; display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
  .sg-v .x { white-space:pre-wrap; }
  .sg-fotos { display:flex; gap:6px; flex-wrap:wrap; } .sg-fotos img { width:96px; height:72px; object-fit:cover; border-radius:8px; border:1px solid var(--line); cursor:zoom-in; background:var(--soft); }
  .sg-ac { display:grid; gap:4px; } .sg-ac label { display:flex; gap:8px; align-items:center; font-size:13.5px; } .sg-ac .late { color:var(--bad); }
  .sg-ac .done { text-decoration:line-through; color:var(--muted); }
  .sg-co { border-top:1px dashed var(--line); padding-top:6px; display:grid; gap:4px; font-size:13px; } .sg-co b { font-weight:600; }
  .sg-n { display:inline-block; min-width:36px; text-align:center; border-radius:6px; padding:1px 7px; font-weight:700; color:#111; }
  .sg-bar { display:grid; grid-template-columns:minmax(0,200px) minmax(60px,1fr) 34px 60px; gap:10px; align-items:center; font-size:13px; } .sg-bar i { height:8px; border-radius:4px; background:var(--line); overflow:hidden; } .sg-bar i u { display:block; height:100%; }
  .sg-det summary { cursor:pointer; font-size:13px; color:var(--accent); } .sg-det .q { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:2px 10px; padding:5px 0; border-bottom:1px solid var(--line); font-size:13px; } .sg-det .q small { grid-column:1/-1; color:var(--muted); }
  table.sg-t { width:100%; border-collapse:collapse; font-size:13px; } table.sg-t th { text-align:right; font-size:11px; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); padding:8px 6px; border-bottom:1px solid var(--line); position:sticky; top:0; background:var(--panel); white-space:nowrap; }
  table.sg-t td { padding:6px; border-bottom:1px solid var(--line); text-align:right; white-space:nowrap; } table.sg-t .l { text-align:left; } table.sg-t tr[data-l] { cursor:pointer; } table.sg-t tr[data-l]:hover td { background:var(--soft); }
  table.sg-t .bad { color:var(--bad); } table.sg-t .ok { color:var(--ok); }
  .sg-fq { display:flex; gap:8px; align-items:baseline; font-size:12px; color:var(--muted); } .sg-fq button { border:0; background:none; padding:2px 0; font:inherit; color:var(--accent); cursor:pointer; text-align:left; } .sg-fq button:hover { text-decoration:underline; }
  @media (max-width:600px) { .sg-bar { grid-template-columns:minmax(0,130px) minmax(40px,1fr) 30px 44px; gap:6px; } }
  `;
  document.head.appendChild(s);
}

/* ================= Historial de la ficha: todo en una lista por fecha ================= */
const EV_TXT = { visita: 'Visita', llamada: 'Llamada', comentario: 'Comentario', acuerdo: 'Acuerdo', cambio: 'Cambio' };
const nombreTipo = (x) => (x.tipo === 'revision' ? 'Mensual' : x.tipo === 'anual' ? 'Anual' : x.tipo === 'conversacion' ? x.como || 'Conversación' : 'Visita');
const FILTROS = [['', 'Todo'], ['revision', 'Mensuales'], ['anual', 'Anuales'], ['conversacion', 'Conversaciones y notas'], ['cambio', 'Cambios de la ficha']];
const chipNota = (n) => (n == null ? '' : `<span class="sg-n" style="background:${colorNota(n)}">${nota1(n)}</span>`);

// Al ver una conversación en la ficha, su aviso de Mensajes se da por leído aunque no se haya entrado desde él.
// Con «Ver como» no se marca nada: es solo lectura.
async function avisosLeidos(el, localId) {
  if (window.__sqVc) return;
  const vistas = new Set([...el.querySelectorAll('[data-ir]')].map((x) => x.dataset.ir)); if (!vistas.size) return;
  const { data } = await C.sb.from('avisos').select('id,enlace').eq('company_id', EMPRESA()).like('enlace', `%#local-${localId}-%`).is('read_at', null);
  const ids = (data || []).filter((a) => vistas.has(a.enlace.split('-').pop())).map((a) => a.id); if (!ids.length) return;
  const { error } = await C.sb.from('avisos').update({ read_at: new Date().toISOString() }).in('id', ids);
  if (!error) window.dispatchEvent(new Event('sq-avisos-leidos'));
}

export async function fichaSeguimiento(el, local, eventos, puede, ctx, again) {
  C = ctx || C; css();
  const localId = local.id; const sb = C.sb; const co = EMPRESA();
  const [v, a, cm, ci] = await Promise.all([
    sb.from('local_visitas').select('*').eq('company_id', co).eq('local_id', localId).order('fecha', { ascending: false }).order('id', { ascending: false }).limit(200),
    sb.from('local_acciones').select('*').eq('company_id', co).eq('local_id', localId).order('estado').order('fecha_limite', { nullsFirst: false }),
    sb.from('local_comentarios').select('*').eq('company_id', co).eq('local_id', localId).order('created_at'),
    sb.from('local_cierres').select('*').eq('company_id', co).eq('local_id', localId).order('mes', { ascending: false }).limit(24),
  ]);
  for (const r of [v, a, cm, ci]) if (r.error) throw r.error;
  const visitas = v.data || []; const acciones = a.data || []; const coms = cm.data || []; const cierres = ci.data || [];
  const escribe = puede.has('historial');
  const abiertas = acciones.filter((x) => x.estado === 'pendiente');
  const C24 = new Map(cierres.map((c) => [c.mes, c]));
  const fotoHtml = (f) => `<img data-foto="${esc(f.ref)}" alt="${esc(f.nombre || 'foto')}" loading="lazy">`;
  const accHtml = (x) => `<label><input type="checkbox" data-acc="${x.id}" ${x.estado === 'hecha' ? 'checked' : ''} ${escribe || String(x.responsable_email || '').toLowerCase() === yo() ? '' : 'disabled'}><span class="${x.estado === 'hecha' ? 'done' : x.fecha_limite && x.fecha_limite < hoy() ? 'late' : ''}">${esc(x.texto)}${x.responsable ? ' · ' + esc(x.responsable) : ''}${x.fecha_limite ? ' · ' + fd(x.fecha_limite) : ''}</span></label>`;
  const respHtml = (x) => {
    const rs = x.respuestas || []; if (!rs.length) return '';
    const ant = x.tipo === 'anual' ? visitas.find((y) => y.tipo === 'anual' && y.estado === 'cerrada' && y.id !== x.id && y.fecha < x.fecha) : null;
    const pa = new Map(ant ? porBloques(ant.respuestas).map((b) => [b.bloque, b.media]) : []);
    const bajas = rs.filter((r) => r.nota && r.nota <= 2);
    const q = (r) => `<div class="q"><span>${esc(r.texto)}</span>${r.nota ? chipNota(r.nota) : `<b>${r.na ? 'No aplica' : esc(r.dato || '—')}</b>`}${r.comentario ? `<small>${esc(r.comentario)}</small>` : ''}</div>`;
    return `${x.tipo === 'anual' ? porBloques(rs).filter((b) => b.media != null).map((b) => { const d = pa.get(b.bloque) == null ? null : b.media - pa.get(b.bloque);
      return `<div class="sg-bar"><span>${esc(b.bloque)}</span><i><u style="width:${b.media * 20}%;background:${colorNota(b.media)}"></u></i><b>${nota1(b.media)}</b><span class="muted" title="Respecto a la anual anterior">${d == null || Math.abs(d) < 0.05 ? '' : (d > 0 ? '+' : '−') + nota1(Math.abs(d))}</span></div>`; }).join('') : ''}
      ${bajas.length ? `<div class="sg-det"><b style="font-size:13px">A mejorar (${bajas.length})</b>${bajas.map(q).join('')}</div>` : ''}
      <details class="sg-det"><summary>Ver todas las respuestas (${rs.length})</summary>${porBloques(rs).map((b) => `<div style="margin-top:8px"><b style="font-size:13px">${esc(b.bloque)}</b>${b.filas.map(q).join('')}</div>`).join('')}</details>`;
  };
  const vHtml = (x) => {
    const acs = acciones.filter((y) => y.visita_id === x.id); const cs = coms.filter((y) => y.visita_id === x.id); const ci = x.tipo === 'revision' ? C24.get(x.mes) : null;
    const mio = isAdmin() || (escribe && x.autor_email === yo()); const bor = x.estado === 'borrador';
    return `<div class="sg-v" data-ir="c${x.id}"><div class="m"><b style="color:var(--ink)">${esc(nombreTipo(x))}${x.tipo === 'revision' ? ' de ' + esc(mesTxt(x.mes)) : ''}</b>${x.tema ? `<span style="color:var(--ink)">${esc(x.tema)}</span>` : ''}${chipNota(x.nota)}${bor ? '<span class="tag">Borrador</span>' : ''}<span>${fd(x.fecha)}</span><span>${esc(x.autor || quien(x.autor_email))}</span>${x.tipo === 'revision' && x.como ? `<span>${esc(x.como)}</span>` : ''}${mio ? `<button class="btn sm" data-ved="${x.id}">${bor ? 'Continuar' : 'Editar'}</button><button class="btn sm ghost" data-vdel="${x.id}">Borrar</button>` : ''}</div>
      ${ci ? `<div class="m">Cierre: ventas ${eur(ci.ventas)}${C24.get(restaAnio(x.mes))?.ventas ? ` (${pct(ci.ventas / C24.get(restaAnio(x.mes)).ventas - 1)} vs año anterior)` : ''}${ci.clientes ? ` · ${Math.round(ci.clientes)} clientes` : ''}${ci.ticket_medio ? ` · ticket ${eur(ci.ticket_medio)}` : ''}</div>` : ''}
      ${x.resumen ? `<div class="x">${esc(x.resumen)}</div>` : ''}
      ${x.proximos_pasos ? `<div class="x"><b>Próximos pasos.</b> ${esc(x.proximos_pasos)}</div>` : ''}${x.objetivos ? `<div class="x"><b>Objetivos.</b> ${esc(x.objetivos)}</div>` : ''}
      ${respHtml(x)}
      ${(x.fotos || []).length ? `<div class="sg-fotos">${x.fotos.map(fotoHtml).join('')}</div>` : ''}
      ${acs.length ? `<div class="sg-ac">${acs.map(accHtml).join('')}</div>` : ''}
      ${bor ? '' : `<div class="sg-co">${cs.map((y) => `<div><b>${esc(quien(y.autor_email))}</b> · <span class="muted">${C.ago(y.created_at)}</span><div style="white-space:pre-wrap">${esc(y.texto)}</div></div>`).join('')}
        <form data-com="${x.id}" style="display:flex;gap:6px"><input class="input" name="t" placeholder="Comentar o responder…" required><button class="btn sm">Enviar</button></form></div>`}</div>`;
  };
  const eHtml = (e) => `<div class="sg-v"><div class="m"><b style="color:var(--ink)">${esc(EV_TXT[e.tipo] || e.tipo)}</b><span>${fd(e.fecha)}</span><span>${esc(e.autor || quien(e.autor_email))}</span></div><div class="x">${esc(e.texto || '')}</div></div>`;
  const lista = [...visitas.map((x) => ({ k: x.tipo === 'visita' ? 'conversacion' : x.tipo, f: x.fecha, c: x.created_at, h: () => vHtml(x) })),
    ...(eventos || []).map((e) => ({ k: e.tipo === 'cambio' ? 'cambio' : 'conversacion', f: e.fecha, c: e.created_at, h: () => eHtml(e) })),
    // notas sueltas (sin seguimiento): p. ej. las que anota Acuerdos al aprobar
    ...coms.filter((y) => !y.visita_id).map((y) => ({ k: 'conversacion', f: String(y.created_at).slice(0, 10), c: y.created_at, h: () => `<div class="sg-v" data-ir="n${y.id}"><div class="m"><b style="color:var(--ink)">Nota</b><span>${fd(String(y.created_at).slice(0, 10))}</span><span>${esc(quien(y.autor_email))}</span></div><div class="x" style="white-space:pre-wrap">${esc(y.texto)}</div></div>` }))]
    .sort((x, y) => String(y.f).localeCompare(String(x.f)) || String(y.c).localeCompare(String(x.c)));
  const F = C.S.sgFil || '';
  const ver = lista.filter((x) => !F || x.k === F);
  el.innerHTML = `<div class="card" data-sec="conv" style="display:flex;gap:10px;align-items:end;flex-wrap:wrap"><label class="field" style="flex:0 1 240px"><span>Mostrar</span><select class="input" id="sg-fil">${FILTROS.map(([k, t]) => `<option value="${k}" ${k === F ? 'selected' : ''}>${t} (${k ? lista.filter((x) => x.k === k).length : lista.length})</option>`).join('')}</select></label><span style="flex:1"></span>${escribe ? '<button class="btn primary" id="sg-nuevo">Nuevo seguimiento</button>' : ''}</div>
    ${abiertas.length ? `<div class="card" data-sec="acc"><h3>Acciones abiertas (${abiertas.length})</h3><div class="sg-ac">${abiertas.map(accHtml).join('')}</div></div>` : ''}
    <div data-sec="conv" style="display:grid;gap:10px">${ver.map((x) => x.h()).join('') || `<div class="card"><div class="empty">${lista.length ? 'Nada de este tipo.' : 'Aún no hay seguimientos ni notas.'}</div></div>`}</div>
    ${cierres.length ? `<div class="card" data-sec="cie"><h3>Cierres mensuales</h3><div class="lc-wrap" style="max-height:340px"><table class="sg-t"><thead><tr><th class="l">Mes</th><th>Ventas</th><th>vs año ant.</th><th>Servicios</th><th>Producto</th><th>Clientes</th><th>Ticket</th><th class="l">Comentario del mes</th></tr></thead><tbody>
      ${cierres.map((c) => { const p = C24.get(restaAnio(c.mes)); const d = p?.ventas ? c.ventas / p.ventas - 1 : null;
        return `<tr><td class="l">${esc(mesTxt(c.mes))}</td><td>${eur(c.ventas)}</td><td class="${d == null ? '' : d < 0 ? 'bad' : 'ok'}">${pct(d)}</td><td>${eur(c.ventas_servicios)}</td><td>${eur(c.ventas_producto)}</td><td>${c.clientes == null ? '' : Math.round(c.clientes)}</td><td>${eur(c.ticket_medio)}</td><td class="l" style="white-space:normal;min-width:220px">${escribe ? `<textarea class="input" data-cie="${c.id}" rows="2" placeholder="Qué explica el mes y qué se va a hacer">${esc(c.comentario || '')}</textarea>` : esc(c.comentario || '')}${c.comentario_por ? `<div class="muted" style="font-size:11px">${esc(quien(c.comentario_por))} · ${fd(c.comentario_at)}</div>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div></div>` : ''}`;
  // si se llega desde un aviso, se va a esa conversación (si aún no está en la copia guardada, se busca al refrescar)
  const ir = C.S.sgIr && el.querySelector(`[data-ir="${C.S.sgIr}"]`);
  if (ir) { C.S.sgIr = null; ir.style.outline = '2px solid var(--accent)'; requestAnimationFrame(() => ir.scrollIntoView({ block: 'center' })); }
  avisosLeidos(el, localId).catch(() => {});
  const abre = (o) => abrirSeguimiento(C, { local, hecho: again, ...o }).catch((e) => C.err(e));
  el.querySelector('#sg-fil').onchange = (e) => { C.S.sgFil = e.target.value; again(); };
  const nv = el.querySelector('#sg-nuevo'); if (nv) nv.onclick = () => abre({});
  // fotos con enlace firmado
  const st = redStorage(sb);
  el.querySelectorAll('img[data-foto]').forEach(async (im) => { try { if (isRedRef(im.dataset.foto)) { im.src = await st.url(im.dataset.foto); im.onclick = () => window.open(st.ver(im.dataset.foto), '_blank', 'noopener'); } } catch (e) { im.alt = 'sin acceso'; } });
  el.querySelectorAll('[data-ved]').forEach((b) => b.onclick = () => abre({ visita: visitas.find((x) => x.id === +b.dataset.ved) }));
  el.querySelectorAll('[data-acc]').forEach((cb) => cb.onchange = async () => { const { error } = await sb.from('local_acciones').update({ estado: cb.checked ? 'hecha' : 'pendiente', hecha_at: cb.checked ? new Date().toISOString() : null }).eq('company_id', co).eq('id', +cb.dataset.acc); if (error) { cb.checked = !cb.checked; return C.err(error); } again(); });
  el.querySelectorAll('form[data-com]').forEach((fm) => fm.onsubmit = async (e) => { e.preventDefault(); const t = fm.t.value.trim(); if (!t) return; const { error } = await sb.from('local_comentarios').insert({ company_id: co, local_id: localId, visita_id: +fm.dataset.com, autor_email: yo(), texto: t }); if (error) return C.err(error); again(); });
  el.querySelectorAll('[data-vdel]').forEach((b) => b.onclick = async () => { if (!(await C.confirmBox('Borrar', 'Se borra el seguimiento con sus comentarios. Las acciones se mantienen.'))) return; const { error } = await sb.from('local_visitas').delete().eq('company_id', co).eq('id', +b.dataset.vdel); if (error) return C.err(error); again(); });
  el.querySelectorAll('[data-cie]').forEach((t) => t.onchange = async () => { const { error } = await sb.rpc('cierre_comentar', { p_id: +t.dataset.cie, p_texto: t.value.trim() }); if (error) return C.err(error); C.toast('Comentario guardado'); });
}

/* ================= vista Seguimiento (los salones de cada AM) ================= */
const amKey = (l) => (l.responsable_email ? String(l.responsable_email).toLowerCase() : l.responsable ? 'n:' + l.responsable : '-');
const SG_COLS = [
  ['salon', 'Salón', 'l', (x) => x.l.nombre], ['dni', 'ID de salón', 'l', (x) => x.l.dni], ['marca', 'Marca', 'l', (x) => x.l.marca],
  ['modelo', 'Modelo', 'l', (x) => (x.l.propio ? 'Propio' : 'Franquicia')], ['ciudad', 'Ciudad', 'l', (x) => x.l.ciudad || x.l.provincia],
  ['lleva', 'Lleva', 'l', (x) => x.l.responsable], ['ventas', 'Ventas', '', (x) => x.c?.ventas], ['vsant', 'vs año ant.', '', (x) => x.dv],
  ['ticket', 'Ticket', '', (x) => x.c?.ticket_medio], ['clientes', 'Clientes', '', (x) => x.c?.clientes], ['compras', 'Compras central', '', (x) => x.cm || null],
  ['deuda', 'Deuda vencida', '', (x) => (x.d ? +x.d.deuda_vencida : null)], ['anual', 'Última anual', 'l', (x) => x.anual?.fecha], ['notaanual', 'Nota anual', '', (x) => (x.anual?.nota == null ? null : +x.anual.nota)],
  ['conv', 'Última conversación', 'l', (x) => x.conv?.fecha], ['ultrev', 'Último mensual', 'l', (x) => x.ultRev?.fecha], ['acciones', 'Acciones abiertas', '', (x) => x.acs.length || null],
  ['vencidas', 'Acciones vencidas', '', (x) => x.venc || null], ['rev', 'Mensual', 'l', (x) => x.rev?.fecha],
];
const SG_DEF = ['salon', 'marca', 'lleva', 'ventas', 'vsant', 'ticket', 'compras', 'deuda', 'rev', 'anual', 'notaanual', 'conv', 'acciones'];
const colsVis = () => { try { const v = JSON.parse(localStorage.getItem('sg-cols2') || 'null'); if (Array.isArray(v) && v.length) return v; } catch { /* nada */ } return SG_DEF; };

export async function renderSeguimiento(el, sid, ctx) {
  C = ctx || C; css();
  const F = (C.S.sgF ||= { mes: mesAnterior(), am: isAdmin() ? '' : yo(), modelo: sid === 'propios' ? 'propio' : sid === 'franquicias' ? 'franquicia' : '', q: '', orden: 'salon', dir: 1 });
  el.innerHTML = `<div class="page">${C.headHtml('Seguimiento', 'Cargando…')}</div>`;
  const sb = C.sb; const co = EMPRESA(); const m = F.mes; const m1 = restaAnio(m);
  const vivos = (C.S.salones || []).filter((l) => l.estado === 'explotacion' && (!F.modelo || (F.modelo === 'propio' ? l.propio : !l.propio)));
  const locs = vivos.filter((l) => !F.am || amKey(l) === F.am);
  const ids = locs.map((l) => l.id);
  const sel = async (t, cols, f) => { const out = []; for (let i = 0; i < ids.length; i += 150) { let q = sb.from(t).select(cols).eq('company_id', co).in('local_id', ids.slice(i, i + 150)); q = f ? f(q) : q; const { data } = await q; out.push(...(data || [])); } return out; };
  const pFq = FB.franquiciados(C, co);
  const [ci, vi, ac, de, cp] = ids.length ? await Promise.all([
    sel('local_cierres', 'id,local_id,mes,ventas,clientes,ticket_medio,comentario', (q) => q.in('mes', [m, m1])),
    sel('local_visitas', 'id,local_id,tipo,fecha,mes,nota,como', (q) => q.eq('estado', 'cerrada').order('fecha', { ascending: false })),
    sel('local_acciones', 'id,local_id,estado,fecha_limite', (q) => q.eq('estado', 'pendiente')),
    sel('deuda_salon', 'local_id,fecha_corte,deuda_vencida:deuda_neta', (q) => q.order('fecha_corte', { ascending: false })),
    sel('compras_mes', 'local_id,mes,importe,proveedor', (q) => q.eq('proveedor', 'central').in('mes', [m, m1])),
  ]) : [[], [], [], [], []];
  const fq = await pFq;
  const g = (arr, id) => arr.filter((x) => x.local_id === id);
  // Área managers: los que llevan algún salón abierto (con o sin usuario en Synqalia), según el modelo elegido.
  const amMap = new Map(); vivos.forEach((l) => { const k = amKey(l); if (!amMap.has(k)) amMap.set(k, [k === '-' ? 'Sin asignar' : l.responsable || l.responsable_email, 0, !l.responsable_email && k !== '-']); amMap.get(k)[1]++; });
  const ams = [...amMap.entries()].sort((a, z) => (a[0] === '-') - (z[0] === '-') || String(a[1][0]).localeCompare(String(z[1][0])));
  const todas = locs.map((l) => {
    const c = g(ci, l.id).find((x) => x.mes === m); const c1 = g(ci, l.id).find((x) => x.mes === m1);
    const vis = g(vi, l.id); const anual = vis.find((x) => x.tipo === 'anual'); const conv = vis.find((x) => x.tipo === 'conversacion'); const rev = vis.find((x) => x.tipo === 'revision' && x.mes === m); const ultRev = vis.find((x) => x.tipo === 'revision');
    const acs = g(ac, l.id); const venc = acs.filter((x) => x.fecha_limite && x.fecha_limite < hoy()).length;
    const d = g(de, l.id)[0]; const cm = g(cp, l.id).filter((x) => x.mes === m).reduce((s, x) => s + +x.importe, 0); const cm1 = g(cp, l.id).filter((x) => x.mes === m1).reduce((s, x) => s + +x.importe, 0);
    const dv = c?.ventas && c1?.ventas ? c.ventas / c1.ventas - 1 : null;
    return { l, c, c1, anual, conv, rev, ultRev, acs, venc, d, cm, cm1, dv };
  });
  const vis = colsVis(); const COLS_ON = SG_COLS.filter(([k]) => vis.includes(k));
  const hechas = todas.filter((x) => x.rev).length;
  const nuevo = (o) => abrirSeguimiento(C, { locales: vivos, hecho: () => renderSeguimiento(el, sid, C), ...o }).catch((e) => C.err(e));
  // Debajo del salón, su franquiciado y el código: al pulsar el nombre quedan solo sus salones (Jaime 24/12)
  const franqHtml = (l) => {
    if (l.propio) return '';
    const f = fq.get(l.id), n = f?.nombre || l.franquiciado || ''; if (!n && !f?.codigo) return '';
    return `<div class="sg-fq">${n ? `<button type="button" data-fq="${esc(n)}" title="Ver todos los salones de ${esc(n)}">${esc(n)}</button>` : ''}${f?.codigo ? `<span title="Código del franquiciado">${esc(f.codigo)}</span>` : ''}</div>`;
  };
  const draw = () => {
    const col = SG_COLS.find(([k]) => k === F.orden) || SG_COLS[0]; const get = col[3];
    const filas = todas.filter((x) => FB.casa(F.q, [x.l.nombre, x.l.dni, x.l.marca, x.l.ciudad, x.l.provincia, x.l.responsable, x.l.franquiciado, x.l.sociedad, fq.get(x.l.id)?.codigo, ...(fq.get(x.l.id)?.nombres || [])]))
      .sort((a, z) => { const va = get(a); const vz = get(z); if (va == null || va === '') return vz == null || vz === '' ? 0 : 1; if (vz == null || vz === '') return -1; return (typeof va === 'number' && typeof vz === 'number' ? va - vz : String(va).localeCompare(String(vz), 'es', { numeric: true })) * F.dir; });
    const cell = (k, x) => {
      switch (k) {
        case 'salon': return esc(x.l.nombre) + franqHtml(x.l);
        case 'dni': return `<span class="lc-dni">${esc(x.l.dni || '')}</span>`;
        case 'marca': return esc(x.l.marca || ''); case 'modelo': return x.l.propio ? 'Propio' : 'Franquicia';
        case 'ciudad': return esc(x.l.ciudad || x.l.provincia || ''); case 'lleva': return esc(x.l.responsable || '');
        case 'ventas': return eur(x.c?.ventas); case 'vsant': return x.dv == null ? '' : `<span class="${x.dv < 0 ? 'bad' : 'ok'}">${pct(x.dv)}</span>`;
        case 'ticket': return eur(x.c?.ticket_medio); case 'clientes': return x.c?.clientes ?? '';
        case 'compras': return `${x.cm ? eur(x.cm) : ''}${x.cm && x.cm1 ? ` <span class="muted">(${pct(x.cm / x.cm1 - 1)})</span>` : ''}`;
        case 'deuda': return x.d ? `<span class="${+x.d.deuda_vencida > 0 ? 'bad' : ''}">${eur(x.d.deuda_vencida)}</span>` : '';
        case 'anual': return x.anual ? fd(x.anual.fecha) : '<span class="muted">nunca</span>'; case 'notaanual': return chipNota(x.anual?.nota);
        case 'conv': return x.conv ? `${fd(x.conv.fecha)}${x.conv.como ? ` <span class="muted">${esc(x.conv.como)}</span>` : ''}` : '<span class="muted">nunca</span>';
        case 'ultrev': return x.ultRev ? `${fd(x.ultRev.fecha)} <span class="muted">(${esc(mesTxt(x.ultRev.mes))})</span>` : '<span class="muted">nunca</span>';
        case 'acciones': return x.acs.length || ''; case 'vencidas': return x.venc ? `<span class="bad">${x.venc}</span>` : '';
        case 'rev': return x.rev ? `✓ ${fd(x.rev.fecha)}` : `<button class="btn sm" data-rev="${x.l.id}">Hacer</button>`;
      }
      return '';
    };
    const th = ([k, t, c]) => `<th class="${c}" data-sort="${k}" style="cursor:pointer;user-select:none" title="Ordenar">${esc(k === 'ventas' ? 'Ventas ' + MESES[+m.slice(5, 7) - 1].slice(0, 3) : t)}${F.orden === k ? (F.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    el.querySelector('#sg-tb').innerHTML = `<table class="sg-t"><thead><tr>${COLS_ON.map(th).join('')}</tr></thead><tbody>
      ${filas.map((x) => `<tr data-l="${x.l.id}">${COLS_ON.map(([k, , c]) => `<td class="${c}">${cell(k, x)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${COLS_ON.length}" class="l"><div class="empty">No hay salones con estos filtros. Los salones se asignan a cada AM en la etapa abierta de su ficha («Lo lleva»).</div></td></tr>`}
    </tbody></table>`;
    el.querySelector('#sg-n').textContent = `${filas.length} salones`;
    el.querySelectorAll('[data-sort]').forEach((h) => h.onclick = () => { if (F.orden === h.dataset.sort) F.dir = -F.dir; else { F.orden = h.dataset.sort; F.dir = ['ventas', 'vsant', 'ticket', 'clientes', 'compras', 'deuda', 'acciones', 'vencidas', 'notaanual'].includes(F.orden) ? -1 : 1; } draw(); });
    el.querySelectorAll('tr[data-l]').forEach((tr) => tr.onclick = (e) => { const f = e.target.closest('[data-fq]'); if (f) { const qi = el.querySelector('#sg-q'); clearTimeout(F.t); qi.value = F.q = f.dataset.fq; draw(); return; } const r = e.target.closest('[data-rev]'); if (r) { e.stopPropagation(); nuevo({ local: vivos.find((l) => l.id === +tr.dataset.l), tipo: 'revision', mes: m }); return; } C.S.lcTab = 'seguimiento'; location.hash = 'local-' + tr.dataset.l; });
  };
  el.innerHTML = `<div class="page">${C.headHtml('Seguimiento', `${esc(mesTxt(m))}: ${hechas} de ${todas.length} salones con el mensual hecho`, '<button class="btn primary" id="sg-nuevo">Nuevo seguimiento</button>')}
    <div class="lc-bar">
      <input class="input" type="month" id="sg-mes" value="${m.slice(0, 7)}" style="width:auto">
      ${isAdmin() ? `<select class="input" id="sg-am" style="width:auto"><option value="">Todos los área managers</option>${ams.map(([k, [n, cnt, sinUsr]]) => `<option value="${esc(k)}" ${k === F.am ? 'selected' : ''}>${esc(n)} (${cnt})${sinUsr ? ' · sin usuario' : ''}</option>`).join('')}</select>` : ''}
      <select class="input" id="sg-mod" aria-label="Tipo de salón" style="width:auto">${[['', 'Propios y franquicias'], ['propio', 'Propios'], ['franquicia', 'Franquicias']].map(([k, t]) => `<option value="${k}" ${(F.modelo || '') === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <input class="input" type="search" id="sg-q" aria-label="Buscar" placeholder="Buscar franquiciado, salón, código, ciudad…" value="${esc(F.q || '')}" style="width:300px;max-width:100%">
      <details class="sg-colsel" style="position:relative"><summary class="btn" style="list-style:none">Columnas</summary>
        <div style="position:absolute;z-index:5;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:8px 12px;display:grid;gap:4px;min-width:200px;box-shadow:0 6px 20px rgba(0,0,0,.12)">
        ${SG_COLS.map(([k, t]) => `<label style="display:flex;gap:6px;font-size:13px"><input type="checkbox" data-col="${k}" ${vis.includes(k) ? 'checked' : ''} ${k === 'salon' ? 'disabled' : ''}> ${esc(t)}</label>`).join('')}
        <button class="btn sm ghost" id="sg-coldef">Volver a las de siempre</button></div></details>
      <span class="sub" id="sg-n"></span>
      ${isAdmin() ? `<button class="btn" id="sg-preg">Preguntas</button><button class="btn" id="sg-up">Cargar cierres de Maxneo</button><input type="file" id="sg-file" accept=".xlsx,.xls,.csv" hidden>` : ''}
    </div>
    <div class="lc-wrap" id="sg-tb"></div>
    <p class="sub" style="margin-top:10px">Pulsa el título de una columna para ordenar (otra vez, al revés) y elige en «Columnas» cuáles ver. Pulsa un salón para abrir su ficha en «Historial», o el nombre de su franquiciado para ver solo sus salones.</p>
  </div>`;
  draw();
  const S = (s) => el.querySelector(s);
  S('#sg-nuevo').onclick = () => nuevo({});
  if (S('#sg-preg')) S('#sg-preg').onclick = () => editarPreguntas(C).catch((e) => C.err(e));
  S('#sg-mes').onchange = (e) => { if (e.target.value) { F.mes = e.target.value + '-01'; renderSeguimiento(el, sid, C); } };
  S('#sg-am') && (S('#sg-am').onchange = (e) => { F.am = e.target.value; renderSeguimiento(el, sid, C); });
  const mod = el.querySelector('#sg-mod'); mod.onchange = () => { F.modelo = mod.value; F.am = isAdmin() ? '' : F.am; renderSeguimiento(el, sid, C); };
  const qi = S('#sg-q'); qi.oninput = () => { F.q = qi.value; clearTimeout(F.t); F.t = setTimeout(draw, 150); };
  el.querySelectorAll('[data-col]').forEach((x) => x.onchange = () => { const v = [...el.querySelectorAll('[data-col]:checked')].map((y) => y.dataset.col); localStorage.setItem('sg-cols2', JSON.stringify(['salon', ...v.filter((k) => k !== 'salon')])); renderSeguimiento(el, sid, C); });
  S('#sg-coldef').onclick = (e) => { e.preventDefault(); localStorage.removeItem('sg-cols2'); renderSeguimiento(el, sid, C); };
  const up = S('#sg-up'); if (up) { const fi = S('#sg-file'); up.onclick = () => fi.click(); fi.onchange = () => fi.files[0] && importarCierres(fi.files[0], () => renderSeguimiento(el, sid, C)); }
}

/* ================= importación de cierres (Excel de Maxneo, sin API) ================= */
async function xlsxLib() {
  if (window.XLSX) return window.XLSX;
  await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar el lector de Excel')); document.head.appendChild(s); });
  return window.XLSX;
}
const COLS = { salon: /^(salon|centro|tienda|peluqueria|local|nombre)/, mes: /^(mes|periodo|fecha|month)/, ventas: /^(ventas|facturacion|total ventas|venta total|ingresos|importe)( total)?( sin iva| neto| base)?$/, ventas_servicios: /servicio/, ventas_producto: /producto|reventa/, clientes: /^(clientes|n clientes|num clientes|numero de clientes|visitas|tickets)/, ticket_medio: /ticket( medio)?/, horas: /^horas/ };
const mesDe = (v, anioDef) => {
  if (v instanceof Date) return ym(v.getFullYear(), v.getMonth() + 1);
  const s = norm(v); let x;
  if ((x = String(v ?? '').match(/^(\d{4})-(\d{2})/))) return ym(x[1], +x[2]);
  if ((x = String(v ?? '').match(/^(\d{1,2})[/.-](\d{4})$/))) return ym(x[2], +x[1]);
  const i = MESES.findIndex((n) => s.startsWith(n) || s.startsWith(n.slice(0, 3)));
  if (i >= 0) { const y = (s.match(/(\d{4})/) || [])[1] || anioDef; return y ? ym(y, i + 1) : null; }
  if (/^\d{1,2}$/.test(s) && anioDef) return ym(anioDef, +s);
  return null;
};
export function leerCierres(XLSX, wb, mesDef) {
  for (const n of wb.SheetNames) {
    const A = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null });
    const hi = A.slice(0, 20).findIndex((r) => (r || []).some((c) => COLS.salon.test(norm(c))) && (r || []).some((c) => COLS.ventas.test(norm(c)) || /ventas|facturacion/.test(norm(c))));
    if (hi < 0) continue;
    const H = A[hi].map(norm); const K = {};
    for (const [k, re] of Object.entries(COLS)) K[k] = H.findIndex((c) => re.test(c));
    if (K.ventas < 0) K.ventas = H.findIndex((c) => /ventas|facturacion/.test(c) && !/servicio|producto/.test(c));
    if (K.salon < 0 || K.ventas < 0) continue;
    const out = [];
    for (const r of A.slice(hi + 1)) {
      if (!r || r[K.salon] == null || /^total/i.test(String(r[K.salon]))) continue;
      const mes = K.mes >= 0 ? mesDe(r[K.mes], mesDef?.slice(0, 4)) : mesDef; if (!mes) continue;
      const datos = {}; H.forEach((h, j) => { if (h && !Object.values(K).includes(j) && r[j] != null && r[j] !== '') datos[A[hi][j]] = r[j]; });
      out.push({ nombre: String(r[K.salon]).trim(), mes, ventas: num(r[K.ventas]), ventas_servicios: K.ventas_servicios >= 0 ? num(r[K.ventas_servicios]) : null, ventas_producto: K.ventas_producto >= 0 ? num(r[K.ventas_producto]) : null, clientes: K.clientes >= 0 ? num(r[K.clientes]) : null, ticket_medio: K.ticket_medio >= 0 ? num(r[K.ticket_medio]) : null, horas: K.horas >= 0 ? num(r[K.horas]) : null, datos });
    }
    if (out.length) return out;
  }
  throw new Error('No encuentro una hoja con una columna de salón (o centro) y otra de ventas (o facturación).');
}
async function importarCierres(file, done) {
  try {
    const XLSX = await xlsxLib();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    let filas;
    try { filas = leerCierres(XLSX, wb, null); } catch (e) { throw e; }
    if (filas.some((f) => !f.mes) || !filas.length) {
      const m = await C.ask('Mes del cierre', 'El fichero no dice el mes. Escríbelo (AAAA-MM):', (C.S.sgF?.mes || mesAnterior()).slice(0, 7));
      if (!m || !/^\d{4}-\d{2}$/.test(m)) return; filas = leerCierres(XLSX, wb, m + '-01');
    }
    // casar por nombre: código «maxneo» confirmado, si no nombre del local (normalizado)
    const { data: cods } = await C.sb.from('local_codigos').select('local_id,codigo').eq('company_id', EMPRESA()).eq('sistema', 'maxneo');
    const porCod = new Map((cods || []).map((c) => [norm(c.codigo), c.local_id]));
    const vivos = (C.S.salones || []).filter((l) => l.estado !== 'descartado');
    const porNom = new Map(); for (const l of vivos) { const k = norm(l.nombre); porNom.set(k, porNom.has(k) ? -1 : l.id); }
    for (const f of filas) { const k = norm(f.nombre); const id = porCod.get(k) ?? porNom.get(k); f.local_id = id > 0 ? id : null; }
    const meses = [...new Set(filas.map((f) => f.mes))].sort(); const sin = filas.filter((f) => !f.local_id);
    if (!(await C.confirmBox('Cargar cierres', `${filas.length} filas de ${meses.map(mesTxt).join(', ')}. Casan con su local ${filas.length - sin.length}; ${sin.length} quedan sin local (podrás asignarlos). Los cierres ya cargados de esos meses se sustituyen, pero se conservan los comentarios.`))) return;
    const { data: c, error: e1 } = await C.sb.from('cierres_cargas').insert({ company_id: EMPRESA(), archivo: file.name, desde: meses[0], hasta: meses.at(-1), filas: filas.length, sin_local: sin.length }).select('id').single(); if (e1) throw e1;
    const casados = filas.filter((f) => f.local_id).map(({ nombre, ...f }) => ({ ...f, company_id: EMPRESA(), carga_id: c.id, nombre_origen: nombre }));
    for (let i = 0; i < casados.length; i += 300) { const { error } = await C.sb.from('local_cierres').upsert(casados.slice(i, i + 300), { onConflict: 'company_id,local_id,mes' }); if (error) throw error; }
    await C.sb.from('local_cierres').delete().eq('company_id', EMPRESA()).is('local_id', null).in('mes', meses);
    if (sin.length) { const { error } = await C.sb.from('local_cierres').insert(sin.map(({ nombre, local_id, ...f }) => ({ ...f, company_id: EMPRESA(), carga_id: c.id, nombre_origen: nombre, local_id: null }))); if (error) throw error; }
    C.toast(`Cierres cargados${sin.length ? ` · ${sin.length} sin local: ${sin.slice(0, 5).map((s) => s.nombre).join(', ')}${sin.length > 5 ? '…' : ''}` : ''}`);
    if (sin.length) await asignarSueltos([...new Set(sin.map((s) => s.nombre))]);
    done && done();
  } catch (e) { C.err(e); }
}
async function asignarSueltos(nombres) {
  for (const n of nombres) {
    const q = await C.ask('Salón sin local', `«${n}» no casa con ninguna ficha. Escribe su ID de salón (LC-00123) para asignarlo, o deja vacío para saltarlo:`, '');
    if (!q) continue;
    const m = String(q).match(/LC-?0*(\d+)/i); if (!m) { C.toast('Escribe el ID de salón'); continue; }
    const { error } = await C.sb.rpc('cierres_asignar', { p_nombre: n, p_local: +m[1] }); if (error) C.err(error);
  }
}
