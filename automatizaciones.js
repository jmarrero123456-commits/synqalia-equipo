/* Synqalia · Automatizaciones (Administración, solo administrador)
   Todo lo que Synqalia hace solo, en una lista: cuándo salta, a quién llega, si funciona, y sus plazos para cambiarlos.
   Los textos y límites salen del servidor (automatizacion_catalogo); auto_panel lee, auto_guardar y auto_volver escriben
   (comprueban que eres administrador, guardan la versión anterior y lo apuntan en audit_log). Ruta: #automatizaciones */
import * as CM from './comunicaciones.js?v=20261224sil';

let C, P = null, EL = null, SEC = 'lista', TXT = '', AREA = '', NIV = '';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NIVEL = { ajuste: 'La puedes ajustar', ver: 'Solo consulta' };
const nivel = (a) => (a.nivel === 'ajuste' ? 'ajuste' : 'ver');
const fdt = (t) => (t ? new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const nombre = (e) => C.member(e)?.name || e;
const min = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
async function rpc(fn, args) { const { data, error } = await C.sb.rpc(fn, args); if (error) throw error; return data; }

function css() {
  if (document.getElementById('au-css')) return;
  const s = document.createElement('style'); s.id = 'au-css';
  s.textContent = `
.au-tabs { display:flex; gap:16px; border-bottom:1px solid var(--line); overflow-x:auto; scrollbar-width:none; }
.au-tabs button { border:0; background:none; padding:9px 0; min-height:40px; font:inherit; font-size:14px; color:var(--muted); cursor:pointer; border-bottom:3px solid transparent; white-space:nowrap; }
.au-tabs button[aria-selected="true"] { color:var(--ink); font-weight:800; border-bottom-color:var(--accent); }
.au-fil { display:flex; gap:8px; flex-wrap:wrap; } .au-fil input { flex:1 1 200px; } .au-fil select { flex:0 1 200px; }
.au-t { width:100%; border-collapse:collapse; } .au-t th { text-align:left; font-size:12.5px; color:var(--muted); padding:9px 12px; }
.au-t td { border-top:1px solid var(--line); padding:9px 12px; vertical-align:top; font-size:14px; }
.au-t tr[data-c] { cursor:pointer; } .au-t tr[data-c]:hover { background:var(--soft); }
.au-n { border:0; background:none; padding:0; font:inherit; font-weight:700; color:var(--ink); text-align:left; cursor:pointer; }
.au-c { display:inline-block; border-radius:99px; padding:2px 9px; font-size:12px; font-weight:700; white-space:nowrap; background:var(--soft); color:var(--muted); }
.au-c.ajuste { background:var(--accent-soft); color:var(--accent); } .au-c.ok { color:var(--ok); } .au-c.mal { color:var(--bad); } .au-c.pausa { color:var(--warn); }
.au-m { font-size:12.5px; color:var(--muted); }
.au-d { width:min(560px,100%); max-height:90vh; overflow:auto; display:grid; gap:12px; } .au-d h3 { margin:0; }
.au-r { display:flex; justify-content:space-between; gap:12px; align-items:center; border-top:1px solid var(--line); padding:8px 0; font-size:14px; }
.au-r > span:first-child { color:var(--muted); } .au-r input[type=number] { width:100px; text-align:right; } .au-r > :last-child { text-align:right; }
.au-p { display:flex; gap:6px 14px; flex-wrap:wrap; } .au-p label { display:flex; gap:7px; align-items:center; font-size:13.5px; min-height:32px; }
.au-p input, .au-r input[type=checkbox] { width:19px; height:19px; accent-color:var(--accent); }
.au-e { color:var(--bad); font-size:13.5px; } .au-e:empty { display:none; }
.au-b { display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap; }
@media (max-width:700px) { .au-fil select { flex:1 1 100%; } .au-t thead { display:none; } .au-t tr { display:grid; padding:9px 0; border-top:1px solid var(--line); } .au-t td { border:0; padding:2px 12px; } }`;
  document.head.appendChild(s);
}

// Estado honrado: solo se dice lo que se sabe. Una tarea con horario que llama a otro servicio solo confirma que salió la llamada.
function estado(a) {
  if (a.cfg && !a.cfg.activa) return ['pausa', 'En pausa'];
  const e = a.estado; if (!a.tarea) return ['', 'Encendida'];
  if (!e) return ['', 'Sin datos'];
  if (!e.activa) return ['mal', 'Parada'];
  if (e.bien === false) return ['mal', 'Falló la última vez'];
  return e.ultima ? ['ok', 'En marcha'] : ['', 'Sin datos'];
}
const valor = (f, v) => (f.tipo === 'lista' ? (f.op.find((o) => o[0] === v) || [])[1] || v : `${Number(v).toLocaleString('es-ES')} ${f.u || ''}`.trim());
const ficha = (k) => P.lista.find((a) => a.clave === k);

export async function render(el, ctx) {
  C = ctx || C; css(); EL = el;
  if (C.S.me?.role !== 'admin') { C.go({ kind: 'home' }); return; }
  if (!P) pinta('<div class="card"><div class="empty">Cargando…</div></div>');
  try { P = await rpc('auto_panel'); } catch (e) { if (C.S.view.kind === 'automatizaciones') pinta(`<div class="card"><div class="empty">No se ha podido cargar: ${esc(e.message)}</div></div>`); return; }
  if (C.S.view.kind === 'automatizaciones') pinta();
}

function pinta(cuerpo) {
  EL.innerHTML = `<div class="page">${C.headHtml('Automatizaciones', 'Lo que Silaquia hace solo: cuándo salta, a quién le llega y qué puedes ajustar.')}${cuerpo || `
    <nav class="au-tabs" role="tablist">${[['lista', 'Todas'], ['tipos', 'Peticiones con aprobación'], ['registro', 'Registro']].map(([k, t]) => `<button role="tab" data-sec="${k}" aria-selected="${SEC === k}">${t}</button>`).join('')}</nav><div id="au-b"></div>`}</div>`;
  C.bindMenu?.(EL);
  if (cuerpo) return;
  EL.querySelectorAll('[data-sec]').forEach((b) => b.onclick = () => { SEC = b.dataset.sec; pinta(); });
  ({ lista: pLista, tipos: pTipos, registro: pRegistro })[SEC](EL.querySelector('#au-b'));
}

function pLista(b) {
  const areas = [...new Set(P.lista.map((a) => a.area))].sort((x, y) => x.localeCompare(y, 'es'));
  b.innerHTML = `<div style="display:grid;gap:10px"><div class="au-fil"><input class="input" type="search" id="au-q" placeholder="Buscar" aria-label="Buscar" value="${esc(TXT)}">
    <select class="input" id="au-a" aria-label="Área"><option value="">Todas las áreas</option>${areas.map((a) => `<option ${a === AREA ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
    <select class="input" id="au-v" aria-label="Qué puedes hacer"><option value="">Todas</option>${Object.entries(NIVEL).map(([k, t]) => `<option value="${k}" ${k === NIV ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="card" style="padding:0"><table class="au-t"><thead><tr><th>Automatización</th><th>Área</th><th>Cuándo</th><th>A quién</th><th>Estado</th><th>Qué puedes hacer</th></tr></thead><tbody id="au-l"></tbody></table></div><div class="au-m" id="au-n"></div></div>`;
  const filas = () => {
    const L = P.lista.filter((a) => (!AREA || a.area === AREA) && (!NIV || nivel(a) === NIV) && (!TXT || min(`${a.nombre} ${a.area} ${a.cuando} ${a.a_quien}`).includes(min(TXT))));
    b.querySelector('#au-l').innerHTML = L.map((a) => {
      const [k, t] = estado(a); const cf = a.nivel === 'ajuste' ? a.campos.map((f) => valor(f, a.cfg.valores[f.k])).join(' · ') : '';
      return `<tr data-c="${esc(a.clave)}"><td><button class="au-n">${esc(a.nombre)}</button>${cf ? `<div class="au-m">${esc(cf)}</div>` : ''}</td><td style="white-space:nowrap">${esc(a.area)}</td><td>${esc(a.cuando)}</td><td>${esc(a.a_quien)}</td><td><span class="au-c ${k}">${t}</span></td><td><span class="au-c ${nivel(a)}">${NIVEL[nivel(a)]}</span></td></tr>`;
    }).join('') || '<tr><td colspan="6">Nada coincide con la búsqueda.</td></tr>';
    b.querySelector('#au-n').textContent = `${L.length} de ${P.lista.length}`;
    b.querySelectorAll('tr[data-c]').forEach((r) => r.onclick = () => abre(r.dataset.c));
  };
  b.querySelector('#au-q').oninput = (e) => { TXT = e.target.value; filas(); };
  b.querySelector('#au-a').onchange = (e) => { AREA = e.target.value; filas(); };
  b.querySelector('#au-v').onchange = (e) => { NIV = e.target.value; filas(); };
  filas();
}

function abre(clave) {
  const a = ficha(clave), aj = a.nivel === 'ajuste', e = a.estado, [k, t] = estado(a), root = document.getElementById('modal-root');
  const gente = P.reciben?.[clave] || [], tam = a.cfg?.tambien || [], ult = P.versiones.find((v) => v.clave === clave);
  const campo = (f) => { const v = a.cfg.valores[f.k]; return `<label class="au-r"><span>${esc(f.t)}</span><span>${f.tipo === 'lista'
    ? `<select class="input" data-k="${esc(f.k)}">${f.op.map((o) => `<option value="${esc(o[0])}" ${o[0] === v ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`
    : `<input class="input" type="number" step="1" required min="${+f.min}" max="${+f.max}" data-k="${esc(f.k)}" value="${esc(v)}"> ${esc(f.u || '')}`}</span></label>`; };
  root.innerHTML = `<div class="modal"><form class="box au-d" role="dialog" aria-modal="true" aria-label="${esc(a.nombre)}"><h3>${esc(a.nombre)}</h3>${a.nota ? `<p class="sub" style="margin:0">${esc(a.nota)}</p>` : ''}
    <div><div class="au-r"><span>Cuándo</span><span>${esc(a.cuando)}</span></div><div class="au-r"><span>A quién</span><span>${esc(a.a_quien)}</span></div>
      <div class="au-r"><span>Estado</span><span><span class="au-c ${k}">${t}</span></span></div>
      ${e?.ultima ? `<div class="au-r"><span>Última vez que se puso en marcha</span><span>${fdt(e.ultima)}${e.fallos ? `<br><span class="au-m">${e.fallos} ${e.fallos === 1 ? 'fallo' : 'fallos'} en 7 días</span>` : ''}</span></div>` : ''}
      ${a.ultima ? `<div class="au-r"><span>Último resultado</span><span>${a.ultima.avisos ? `${a.ultima.avisos} ${a.ultima.avisos === 1 ? 'caso avisado' : 'casos avisados'}` : 'Nada que avisar'} · ${fdt(a.ultima.at)}</span></div>` : ''}
      ${aj && a.pausable ? `<label class="au-r"><span>Encendida</span><input type="checkbox" name="activa" ${a.cfg.activa ? 'checked' : ''}></label>` : ''}${aj ? a.campos.map(campo).join('') : ''}</div>
    ${aj && a.tambien ? `<div><b style="font-size:14px">Avisar también a</b>${gente.length ? `<div class="au-p">${gente.map((g) => `<label><input type="checkbox" name="tam" value="${esc(g.email)}" ${tam.includes(g.email) ? 'checked' : ''}> ${esc(g.nombre)}</label>`).join('')}</div>` : '<div class="au-m">Nadie más tiene permiso para ver esta información.</div>'}</div>` : ''}
    ${a.enlace ? `<a href="${esc(a.enlace)}">${esc(a.enlace_txt || 'Abrir')}</a>` : ''}<div class="au-e" role="alert"></div>
    <div class="au-b">${aj && ult ? '<button type="button" class="btn" id="au-v0">Deshacer el último cambio</button>' : ''}<button type="button" class="btn" id="au-x">${aj ? 'Cancelar' : 'Cerrar'}</button>${aj ? '<button class="btn primary">Guardar</button>' : ''}</div></form></div>`;
  const f = root.querySelector('form'), cerrar = () => { root.innerHTML = ''; };
  const hacer = async (fn, msg) => {
    const bs = [...f.querySelectorAll('button')]; bs.forEach((x) => x.disabled = true); f.querySelector('.au-e').textContent = '';
    try { await fn(); } catch (x) { f.querySelector('.au-e').textContent = x.message; bs.forEach((y) => y.disabled = false); return; }
    cerrar(); C.toast(msg); await render(EL);
  };
  f.querySelector('#au-x').onclick = cerrar;
  root.querySelector('.modal').onclick = (ev) => { if (ev.target === ev.currentTarget) cerrar(); };
  f.querySelector('#au-v0')?.addEventListener('click', () => hacer(() => rpc('auto_volver', { p_version: ult.id }), 'Vuelve a estar como antes'));
  f.onsubmit = (ev) => {
    ev.preventDefault(); if (!aj) return cerrar();
    const p = { valores: Object.fromEntries([...f.querySelectorAll('[data-k]')].map((i) => [i.dataset.k, i.value])) };
    if (a.pausable) p.activa = f.elements.activa.checked;
    if (a.tambien) p.tambien = [...f.querySelectorAll('[name=tam]:checked')].map((i) => i.value);
    hacer(() => rpc('auto_guardar', { p_clave: clave, p }), 'Guardado');
  };
}

function pTipos(b) {
  const quien = (e) => (!e ? 'Nadie' : e === 'responsable' ? 'Responsables del grupo' : nombre(e));
  b.innerHTML = `<div style="display:grid;gap:10px"><div class="card"><h3>Crear o cambiar un tipo de petición</h3><p class="sub">Eliges el formulario, quién aprueba y quién lo hace después. Al aprobarse, a esa persona le llega la tarea, y quien lo pidió recibe la respuesta.</p>
    <div class="au-fil"><select class="input" id="au-g" aria-label="Grupo">${C.S.spaces.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select><button class="btn primary" id="au-ed">Abrir sus tipos de petición</button></div></div>
    <div class="card" style="padding:0">${P.circuitos.length ? `<table class="au-t"><thead><tr><th>Tipo de petición</th><th>Grupo</th><th>Aprueba</th><th>Lo hace</th><th>Sin decidir</th><th>Total</th></tr></thead><tbody>${P.circuitos.map((c) => `<tr data-g="${esc(c.space_id)}" style="cursor:pointer"><td><button class="au-n">${esc(c.nombre)}</button>${c.activo ? '' : ' <span class="au-c">Inactivo</span>'}</td><td>${esc(c.grupo)}</td><td>${esc(quien(c.aprobador))}</td><td>${esc(quien(c.ejecutor))}</td><td>${c.pendientes}</td><td>${c.total}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Todavía no hay ningún tipo de petición.</div>'}</div></div>`;
  const abrir = (sid) => CM.editarTipos(sid, C, () => render(EL)).catch((e) => C.toast(e.message));
  b.querySelector('#au-ed').onclick = () => abrir(b.querySelector('#au-g').value);
  b.querySelectorAll('[data-g]').forEach((r) => r.onclick = () => abrir(r.dataset.g));
}

// Qué cambió entre dos versiones, en palabras
function cambios(v) {
  const a = ficha(v.clave), x = [];
  if (v.antes.activa !== v.ahora.activa) x.push(v.ahora.activa ? 'Encendida' : 'En pausa');
  for (const f of a?.campos || []) if (v.antes.valores[f.k] !== v.ahora.valores[f.k]) x.push(`${f.t}: de ${valor(f, v.antes.valores[f.k])} a ${valor(f, v.ahora.valores[f.k])}`);
  const t0 = v.antes.tambien || [], t1 = v.ahora.tambien || [];
  t1.filter((e) => !t0.includes(e)).forEach((e) => x.push(`Avisa también a ${nombre(e)}`)); t0.filter((e) => !t1.includes(e)).forEach((e) => x.push(`Ya no avisa a ${nombre(e)}`));
  return x.join(' · ');
}
function pRegistro(b) {
  const mal = P.lista.filter((a) => a.estado?.fallos);
  const tareas = [...new Map(mal.map((a) => [a.tarea, a])).values()];
  b.innerHTML = `<div style="display:grid;gap:10px"><div class="card" style="padding:0">${P.versiones.length ? `<table class="au-t"><thead><tr><th>Cuándo</th><th>Automatización</th><th>Qué cambió</th><th>Quién</th></tr></thead><tbody>${P.versiones.map((v) => `<tr><td data-v="${esc(v.created_at)}">${fdt(v.created_at)}</td><td><b>${esc(ficha(v.clave)?.nombre || v.clave)}</b></td><td>${esc(cambios(v))}</td><td>${esc(v.nombre || v.por)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nadie ha cambiado nada todavía.</div>'}</div>
    <div class="card"><h3>Fallos de los últimos 7 días</h3>${tareas.length ? tareas.map((a) => `<div class="au-r"><b>${esc(P.lista.filter((x) => x.tarea === a.tarea).map((x) => x.nombre).join(' · '))}</b><span>${a.estado.fallos}${a.estado.bien ? ' · ya funciona' : ''}</span></div>`).join('') : '<p class="sub">Ninguno.</p>'}</div></div>`;
}
