/* Synqalia · Reseñas de Google, fase 2 (20/12/2026): gestionar la ficha de Google como Overall (Uberall).
   Pestañas: Casos (reseñas de 1 a 3★: marketing → AM → publicar), Bandeja (respuesta en bloque con IA), Ficha (datos,
   horario, festivos en bloque y cambios que hace Google), Fotos, Publicaciones, Estadísticas, QR y Ajustes.
   Las llamadas a Google las hace la función «google-gestion»; aquí solo se leen tablas (RLS) y se llaman RPC con auditoría.
   Quién: admin y marketing (google_gestores) toda la red; cada área manager sus salones (propone respuestas en Casos y,
   si se le permite, publica). */
import { googleStorage } from './storage.js?v=20261224sil';
import qrcode from './vendor/qrcode.js';
import * as AN from './resenas-analisis.js?v=20261224rk2';

let C, H;
const esc = (s) => C.esc(s);
const EST_CASO = { nuevo: ['Nuevo', 'warn'], pedido: ['Pedido al AM', 'warn'], propuesta: ['Lista para publicar', 'ok'], publicado: ['Publicado', 'ok'], cerrado: ['Cerrado', ''] };
const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const DIAS_G = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const CAT = { COVER: 'Portada', LOGO: 'Logo', EXTERIOR: 'Fachada', INTERIOR: 'Interior', AT_WORK: 'Trabajando', TEAMS: 'Equipo', PRODUCT: 'Producto', ADDITIONAL: 'Otras' };
const BOTON = { '': 'Sin botón', BOOK: 'Reservar', CALL: 'Llamar', LEARN_MORE: 'Más información' };
const hm = (t) => (t ? String(t.hours || 0).padStart(2, '0') + ':' + String(t.minutes || 0).padStart(2, '0') : '');
const horas = (d) => (d ? Math.round((Date.now() - Date.parse(d)) / 36e5) : null);
const sel = (key, label, val, opts, attr = 'data-grd') => `<label>${label}<select class="input" ${attr}="${key}">${opts.map(([k, t]) => `<option value="${esc(k)}" ${String(k) === String(val) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;

export function css() {
  if (document.getElementById('grg-css')) return;
  const s = document.createElement('style'); s.id = 'grg-css';
  s.textContent = `
  .grg-case { border:1px solid var(--line); border-radius:14px; padding:14px; margin-bottom:8px; background:var(--panel); display:grid; gap:10px; }
  .grg-case.bad { border-left:4px solid #b91c1c; } .grg-case.ok { border-left:4px solid #15803d; }
  .grg-case textarea, .grg-b textarea { width:100%; min-height:84px; box-sizing:border-box; }
  .grg-hist { font-size:12px; color:var(--muted); display:grid; gap:2px; }
  .grg-b { border-top:1px solid var(--line); padding:12px 0; display:grid; grid-template-columns:28px 1fr; gap:10px; } .grg-b:first-child { border-top:0; }
  .grg-b input[type=checkbox] { width:18px; height:18px; margin-top:3px; }
  .grg-cols { display:flex; flex-wrap:wrap; gap:12px; } .grg-cols > .card { flex:999 1 520px; min-width:0; } .grg-cols > .card.lado { flex:1 1 320px; }
  .grg-form { display:grid; gap:10px; } .grg-form .two { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
  .grg-form label { display:grid; gap:4px; font-size:12px; color:var(--muted); }
  .grg-hr { display:grid; grid-template-columns:110px 1fr 1fr; gap:6px; align-items:center; font-size:13px; }
  .grg-fotos { display:grid; grid-template-columns:repeat(auto-fill,minmax(120px,1fr)); gap:8px; }
  .grg-fotos figure { margin:0; position:relative; } .grg-fotos img { width:100%; aspect-ratio:1; object-fit:cover; border-radius:8px; display:block; background:var(--soft); }
  .grg-fotos figcaption { font-size:11px; color:var(--muted); display:flex; justify-content:space-between; gap:4px; margin-top:2px; }
  .grg-qr { display:grid; grid-template-columns:repeat(auto-fill,minmax(230px,1fr)); gap:10px; }
  .grg-qr .p { border:1px solid var(--line); border-radius:14px; padding:14px; text-align:center; display:grid; gap:6px; justify-items:center; background:#fff; color:#1f2430; }
  .grg-qr svg { width:160px; height:160px; }
  .grg-qrprev { display:flex; align-items:center; justify-content:center; background:var(--soft,#eef0f3); border-radius:12px; min-height:420px; padding:12px; }
  .grg-chk { display:grid; grid-template-columns:repeat(auto-fill,minmax(220px,1fr)); gap:4px 10px; max-height:220px; overflow:auto; border:1px solid var(--line); border-radius:10px; padding:8px; font-size:13px; }
  .grg-chk label { display:flex; gap:6px; align-items:center; }
  .grg-pub { display:grid; grid-template-columns:minmax(0,1fr) 360px; gap:18px; align-items:start; } @media (max-width:900px) { .grg-pub { grid-template-columns:1fr; } }
  .grg-lbl { font-size:11.5px; font-weight:700; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); margin-bottom:8px; }
  .grg-prev { border:1px solid #dadce0; border-radius:12px; overflow:hidden; font-family:Arial,sans-serif; background:#fff; color:#202124; }
  .grg-prev .h { padding:10px 12px; display:flex; gap:10px; align-items:center; font-size:14px; } .grg-prev .av { width:32px; height:32px; border-radius:50%; background:#e8eaed; flex:none; }
  .grg-prev .m { font-size:12px; color:#5f6368; } .grg-prev .img { aspect-ratio:4/3; background:#e8eaed; display:flex; align-items:center; justify-content:center; color:#5f6368; font-size:13px; }
  .grg-prev .img img { width:100%; height:100%; object-fit:cover; display:block; }
  .grg-prev .tt { padding:10px 12px 0; font-size:16px; font-weight:700; } .grg-prev .tt:empty, .grg-prev .fe:empty, .grg-prev .cu:empty { display:none; }
  .grg-prev .fe { padding:2px 12px 0; font-size:12px; color:#5f6368; } .grg-prev .tx { padding:10px 12px; font-size:14px; line-height:1.45; white-space:pre-wrap; }
  .grg-prev .cu { margin:0 12px 10px; padding:8px; border:1px dashed #5f6368; border-radius:8px; font-size:13px; text-align:center; }
  .grg-prev .bt { padding:0 12px 12px; } .grg-prev .bt span { display:inline-block; border:1px solid #dadce0; border-radius:18px; padding:7px 16px; color:#1a73e8; font-size:14px; font-weight:700; }
  @media print { body * { visibility:hidden; } #grg-print, #grg-print * { visibility:visible; } #grg-print { position:absolute; inset:0; }
    #grg-print .p { break-inside:avoid; page-break-inside:avoid; border:1px solid #999; margin:0 0 12mm; padding:12mm; } #grg-print svg { width:60mm; height:60mm; } }
  `;
  document.head.appendChild(s);
}

async function fn(op, extra = {}) { return H.fn(op, extra, 'google-gestion'); }
const ok = (r) => { const m = Object.entries(r || {}).filter(([, v]) => v !== 'ok' && !(v && v.name)); return m.length ? m.map(([k, v]) => `${H.locs.get(+k) || k}: ${typeof v === 'string' ? v : v.error}`).join(' · ') : ''; };
async function conectadas() {
  const { data, error } = await C.sb.from('google_fichas').select('id,local_id,titulo,datos,datos_at,resena_uri,place_id,fotos_at,stats_at,last_error').eq('company_id', H.empresa()).eq('origen', 'gbp').not('local_id', 'is', null);
  if (error) throw error;
  return (data || []).filter((f) => H.enAmbito(f.local_id)).sort((a, b) => (H.locs.get(a.local_id) || '').localeCompare(H.locs.get(b.local_id) || ''));
}
const sinConectadas = () => `<div class="card"><div class="empty">Aún no hay fichas de Google conectadas. Cuando Google apruebe el acceso, conéctalas en la pestaña Conexión y aquí aparecerán.</div></div>`;

/* ===================== Casos ===================== */
export async function vCasos(P) {
  const est = P.caEst || 'abiertos', mios = P.caMios || '';
  let q = C.sb.from('google_casos').select('*').eq('company_id', H.empresa()).order('created_at', { ascending: false }).limit(200);
  if (est === 'abiertos') q = q.in('estado', ['nuevo', 'pedido', 'propuesta']); else if (est !== 'todos') q = q.eq('estado', est);
  if (mios) q = q.eq('asignado_email', C.S.me?.email);
  const { data: K, error } = await q; if (error) throw error;
  const casos = (K || []).filter((k) => H.enAmbito(k.local_id));
  const ids = casos.map((k) => k.resena_id);
  const R = ids.length ? (await C.sb.from('google_resenas').select('id,local_id,estrellas,texto,autor,creada,respuesta,borrador,tono,temas,resumen').in('id', ids)).data || [] : [];
  const men = await H.menciones(ids);
  const rm = new Map(R.map((r) => [r.id, r]));
  C.S.grgCasos = casos; C.S.grgCasosR = rm;
  const yo = String(C.S.me?.email || '').toLowerCase();
  const card = (k) => {
    const r = rm.get(k.resena_id) || {}; const [t, c] = EST_CASO[k.estado] || [k.estado, ''];
    const abierto = ['nuevo', 'pedido', 'propuesta'].includes(k.estado);
    const mio = k.asignado_email === yo;
    const h = horas(k.asignado_at);
    const texto = k.propuesta || r.borrador || '';
    const ms = (men.get(r.id) || []).filter((m) => m.estado !== 'descartada').map((m) => m.profesional || m.nombre);
    const puedePublicar = H.gestor || H.amPublica;
    return `<div class="grg-case ${k.estado === 'propuesta' || k.estado === 'publicado' ? 'ok' : abierto ? 'bad' : ''}" data-caso="${k.id}">
      <div class="gr-row" style="justify-content:space-between"><div class="gr-row"><b>${esc(H.locs.get(k.local_id) || '')}</b>${H.estrellas(r.estrellas)}<span class="gr-tag ${c}">${t}</span>${ms.length ? `<span class="gr-tag">Nombra a ${esc(ms.join(', '))}</span>` : ''}</div>
        <span class="muted" style="font-size:12px">${abierto ? `Lo tiene <b>${esc(k.asignado_email || 'nadie')}</b>${h != null ? ` · hace ${h} h` : ''}` : H.fecha(k.publicado_at || k.updated_at)}</span></div>
      <div>${r.texto ? esc(r.texto) : '<span class="muted">Sin texto, solo estrellas.</span>'} <span class="muted" style="font-size:12px">· ${esc(r.autor || 'Anónimo')} · ${H.fecha(r.creada)}</span></div>
      ${r.resumen ? `<div class="muted" style="font-size:12.5px">IA: ${esc(r.resumen)}</div>` : ''}
      ${k.nota_interna ? `<div class="gr-note" style="margin:0"><b>Qué pasó (interno, no se publica):</b> ${esc(k.nota_interna)}</div>` : ''}
      ${r.respuesta ? `<div class="gr-rev" style="padding:0"><div class="rp"><b>Respuesta publicada</b><br>${esc(r.respuesta)}</div></div>` : ''}
      ${abierto ? `<label class="field" style="margin:0"><span>${k.estado === 'propuesta' ? `Respuesta propuesta por ${esc(k.propuesta_por || '')}` : 'Respuesta (borrador)'}</span><textarea class="input" data-ctx="${k.id}">${esc(texto)}</textarea></label>
        ${!H.gestor ? `<label class="field" style="margin:0"><span>Qué pasó (interno, solo lo ve marketing)</span><textarea class="input" data-cnota="${k.id}" style="min-height:60px">${esc(k.nota_interna || '')}</textarea></label>
          <label class="gr-row" style="font-size:13px"><input type="checkbox" data-chab="${k.id}"> Ya lo he hablado con la trabajadora</label>` : ''}
        <div class="gr-row">
          <button class="btn sm ghost" data-cia="${k.id}">${texto ? 'Rehacer con IA' : 'Preparar con IA'}</button>
          ${puedePublicar ? `<button class="btn sm primary" data-cpub="${k.id}">Publicar en Google</button>` : ''}
          ${!H.gestor && (mio || !puedePublicar) ? `<button class="btn sm ${puedePublicar ? '' : 'primary'}" data-cprop="${k.id}">Enviar a marketing</button>` : ''}
          ${H.gestor ? `<button class="btn sm" data-cpedir="${k.id}">Pedir respuesta a…</button>` : ''}
          ${H.gestor && k.estado === 'propuesta' ? `<button class="btn sm ghost" data-cdev="${k.id}">Devolver al AM</button>` : ''}
          ${H.gestor ? `<button class="btn sm ghost" data-ccer="${k.id}">Cerrar sin responder</button>` : ''}
        </div>` : H.gestor && k.estado === 'cerrado' ? `<div><button class="btn sm ghost" data-creab="${k.id}">Reabrir</button></div>` : ''}
      <details><summary class="muted" style="font-size:12px;cursor:pointer">Historial</summary><div class="grg-hist">${(k.historial || []).map((x) => `<span>${H.fecha(x.at)} ${String(x.at || '').slice(11, 16)} · ${esc(x.por || '')} · ${esc(x.accion || '')}${x.texto ? ': ' + esc(x.texto) : ''}</span>`).join('')}</div></details>
    </div>`;
  };
  const n = (e) => casos.filter((k) => k.estado === e).length;
  return `<div class="gr-f">${sel('caEst', 'Cuáles', est, [['abiertos', 'Abiertos'], ['nuevo', 'Nuevos'], ['pedido', 'Pedidos al AM'], ['propuesta', 'Listos para publicar'], ['publicado', 'Publicados'], ['cerrado', 'Cerrados'], ['todos', 'Todos']])}
      ${sel('caMios', 'De quién', mios, [['', 'Todos'], ['1', 'Los que tengo yo']])}</div>
    <p class="sub">Cada reseña de 1 a 3 estrellas abre un caso. ${H.gestor ? 'Puedes publicarla tú o pedir la respuesta al área manager; cuando la proponga, vuelve aquí lista para publicar.' : 'Propón la respuesta y cuenta qué pasó: marketing la revisa y la publica.'} Recordatorio a las 24 h y aviso a dirección a las 48 h.</p>
    ${est === 'abiertos' ? `<div class="muted" style="font-size:12.5px;margin-bottom:8px">Nuevos: <b>${n('nuevo')}</b> · Pedidos al AM: <b>${n('pedido')}</b> · Listos para publicar: <b>${n('propuesta')}</b></div>` : ''}
    ${casos.map(card).join('') || '<div class="card"><div class="empty">No hay casos en este estado.</div></div>'}`;
}
function bindCasos(el, again) {
  const val = (a, id) => el.querySelector(`[${a}="${id}"]`)?.value?.trim() || '';
  const acc = async (p) => { const { error } = await C.sb.rpc('google_caso_accion', { p }); if (error) return C.err(error); again(); };
  el.querySelectorAll('[data-cia]').forEach((b) => b.onclick = async () => {
    const k = C.S.grgCasos.find((x) => x.id === +b.dataset.cia); b.disabled = true; b.textContent = 'Preparando…';
    try { const r = await fn('borradores', { ids: [k.resena_id] }); const t = r.borradores?.[k.resena_id]; if (t) el.querySelector(`[data-ctx="${k.id}"]`).value = t; else C.toast('La IA no ha devuelto borrador'); }
    catch (e) { C.err(e); } b.disabled = false; b.textContent = 'Rehacer con IA';
  });
  el.querySelectorAll('[data-cpub]').forEach((b) => b.onclick = async () => {
    const k = C.S.grgCasos.find((x) => x.id === +b.dataset.cpub); const t = val('data-ctx', k.id);
    if (!t) return C.toast('Escribe la respuesta');
    if (!(await C.confirmBox('Publicar en Google', 'La respuesta será pública en la ficha del salón.'))) return;
    b.disabled = true;
    try { const r = await fn('publicar', { items: [{ id: k.resena_id, texto: t }] }); const e = r.res?.[k.resena_id]; if (e !== 'ok') return C.err(new Error(e)); C.toast('Publicada en Google'); again(); }
    catch (e) { C.err(e); b.disabled = false; }
  });
  el.querySelectorAll('[data-cprop]').forEach((b) => b.onclick = () => { const id = +b.dataset.cprop; acc({ accion: 'proponer', id, texto: val('data-ctx', id), nota: val('data-cnota', id), hablado: !!el.querySelector(`[data-chab="${id}"]`)?.checked }); });
  el.querySelectorAll('[data-cpedir]').forEach((b) => b.onclick = () => pedirModal(C.S.grgCasos.find((x) => x.id === +b.dataset.cpedir), again));
  el.querySelectorAll('[data-cdev]').forEach((b) => b.onclick = async () => { const nota = await C.promptBox?.('Devolver al AM', '¿Qué hay que cambiar?') ?? prompt('¿Qué hay que cambiar?'); if (nota == null) return; acc({ accion: 'devolver', id: +b.dataset.cdev, nota }); });
  el.querySelectorAll('[data-ccer]').forEach((b) => b.onclick = async () => { if (!(await C.confirmBox('Cerrar sin responder', 'El caso se cierra sin publicar respuesta (p. ej. reseña falsa denunciada a Google).'))) return; acc({ accion: 'cerrar', id: +b.dataset.ccer }); });
  el.querySelectorAll('[data-creab]').forEach((b) => b.onclick = () => acc({ accion: 'reabrir', id: +b.dataset.creab }));
}
function pedirModal(k, again) {
  const l = H.locInfo.get(k.local_id) || {};
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal"><form class="box" style="max-width:520px"><h3>Pedir la respuesta</h3>
    <p class="sub" style="margin:0">${esc(l.nombre || '')}${l.responsable ? ` · lo lleva ${esc(l.responsable)}` : ''}</p>
    <label class="field"><span>A quién (correo). Vacío = el área manager del salón</span><input class="input" name="para" placeholder="${esc(l.responsable_email || 'correo@empresa.com')}"></label>
    <label class="field"><span>Mensaje (opcional)</span><textarea class="input" name="nota" rows="3">Cuéntame qué pasó y propón la respuesta, por favor.</textarea></label>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn ghost" id="grg-x">Cancelar</button><button class="btn primary">Pedir</button></div></form></div>`;
  const f = root.querySelector('form');
  root.querySelector('#grg-x').onclick = () => { root.innerHTML = ''; };
  f.onsubmit = async (e) => { e.preventDefault();
    const { error } = await C.sb.rpc('google_caso_accion', { p: { accion: 'pedir', id: k.id, para: f.para.value.trim(), nota: f.nota.value.trim() } });
    if (error) return C.err(error); root.innerHTML = ''; C.toast('Pedida'); again(); };
}

/* ===================== Bandeja (respuesta en bloque) ===================== */
export async function vBandeja(P) {
  const dias = +P.bdDias || 30, est = P.bdEst || 'sin', loc = P.bdLoc || '';
  let q = C.sb.from('google_resenas').select('id,local_id,estrellas,texto,autor,creada,respuesta,respuesta_estado,borrador,borrador_por,tono,temas,borrada_at').eq('company_id', H.empresa())
    .gte('creada', H.haceDias(dias)).is('borrada_at', null).order('creada', { ascending: false }).limit(300);
  if (est === 'sin') q = q.is('respuesta', null); if (est === 'neg') q = q.lte('estrellas', 3); if (est === 'pos') q = q.gte('estrellas', 4); if (est === 'con') q = q.not('respuesta', 'is', null);
  if (loc) q = q.eq('local_id', +loc);
  const { data, error } = await q; if (error) throw error;
  const R = (data || []).filter((r) => H.enAmbito(r.local_id));
  const men = await H.menciones(R.map((r) => r.id));
  C.S.grRevs = R;
  const pub = H.gestor || H.amPublica;
  const opts = [...H.locs.entries()].filter(([id]) => H.enAmbito(id)).sort((a, b) => a[1].localeCompare(b[1]));
  const filtros = `<div class="gr-f">${sel('bdDias', 'Periodo', dias, [7, 30, 90, 365].map((d) => [d, `Últimos ${d} días`]))}
    ${sel('bdEst', 'Cuáles', est, [['sin', 'Sin responder'], ['todas', 'Todas'], ['neg', '1 a 3 estrellas'], ['pos', '4 y 5 estrellas'], ['con', 'Ya respondidas']])}
    ${H.P?.v === 'salon' ? '' : sel('bdLoc', 'Salón', loc, [['', 'Todos'], ...opts])}</div>`;
  if (est !== 'sin' || !pub) return `${filtros}${!pub && est === 'sin' ? '<p class="sub">Las de 1 a 3 estrellas se responden desde Casos. Las demás las publica marketing.</p>' : ''}<div class="card">${R.map((r) => H.revHtml(r, men, H.locs, true)).join('') || '<div class="empty">No hay reseñas con estos filtros.</div>'}</div>`;
  const row = (r) => {
    const neg = r.estrellas <= 3;
    return `<div class="grg-b">${neg ? '<span title="Se gestiona en Casos">⚑</span>' : `<input type="checkbox" data-bsel="${r.id}" aria-label="Seleccionar" ${r.borrador ? 'checked' : ''}>`}
      <div style="display:grid;gap:6px;min-width:0"><div class="gr-row" style="font-size:12.5px;color:var(--muted)">${H.estrellas(r.estrellas)}<span>${esc(r.autor || 'Anónimo')}</span><span>${H.fecha(r.creada)}</span><b>${esc(H.locs.get(r.local_id) || '')}</b>
        ${(men.get(r.id) || []).filter((m) => m.estado !== 'descartada').map((m) => `<span class="gr-tag ok">Nombra a ${esc(m.profesional || m.nombre)}</span>`).join('')}${neg ? '<span class="gr-tag bad">Está en Casos</span>' : ''}</div>
        ${r.texto ? `<div>${esc(r.texto)}</div>` : '<div class="muted" style="font-size:13px">Sin texto, solo estrellas.</div>'}
        ${neg ? '' : `<textarea class="input" data-btx="${r.id}" placeholder="Respuesta (pulsa «Preparar con IA» o escríbela)">${esc(r.borrador || '')}</textarea>${r.borrador_por ? `<span class="muted" style="font-size:11.5px">Borrador ${r.borrador_por === 'ia' ? 'de la IA' : 'de ' + esc(r.borrador_por)} · ${H.fecha(r.borrador_at)}</span>` : ''}`}
      </div></div>`;
  };
  const pos = R.filter((r) => r.estrellas >= 4);
  return `${filtros}<div class="card"><div class="gr-row" style="justify-content:space-between;margin-bottom:6px"><b>${H.nf(R.length)} sin responder</b>
      <div class="gr-row"><button class="btn sm ghost" data-bsall>Seleccionar las ${H.nf(pos.length)} de 4 y 5★</button><button class="btn sm" data-bia>Preparar con IA las seleccionadas</button><button class="btn sm primary" data-bpub>Publicar las seleccionadas</button></div></div>
    ${R.map(row).join('') || '<div class="empty">No hay reseñas sin responder. ¡Bien!</div>'}</div>`;
}
function bindBandeja(el, again) {
  const marcadas = () => [...el.querySelectorAll('[data-bsel]:checked')].map((c) => +c.dataset.bsel);
  el.querySelector('[data-bsall]')?.addEventListener('click', () => el.querySelectorAll('[data-bsel]').forEach((c) => { c.checked = true; }));
  el.querySelector('[data-bia]')?.addEventListener('click', async (e) => {
    const ids = marcadas(); if (!ids.length) return C.toast('Marca alguna reseña');
    const b = e.currentTarget; b.disabled = true; let hechas = 0;
    try { for (let i = 0; i < ids.length; i += 10) { b.textContent = `Preparando ${Math.min(i + 10, ids.length)} de ${ids.length}…`; const r = await fn('borradores', { ids: ids.slice(i, i + 10) });
      for (const [id, t] of Object.entries(r.borradores || {})) { const x = el.querySelector(`[data-btx="${id}"]`); if (x) x.value = t; hechas++; } } C.toast(`${hechas} borradores listos: revísalos y publica`); }
    catch (er) { C.err(er); } b.disabled = false; b.textContent = 'Preparar con IA las seleccionadas';
  });
  el.querySelector('[data-bpub]')?.addEventListener('click', async (e) => {
    const items = marcadas().map((id) => ({ id, texto: el.querySelector(`[data-btx="${id}"]`)?.value.trim() || '' }));
    const vacias = items.filter((x) => !x.texto).length;
    if (!items.length) return C.toast('Marca alguna reseña'); if (vacias) return C.toast(`${vacias} seleccionadas no tienen respuesta`);
    if (!(await C.confirmBox('Publicar en Google', `Se publican ${items.length} respuestas en las fichas de Google.`))) return;
    const b = e.currentTarget; b.disabled = true;
    try { const r = await fn('publicar', { items }); const mal = Object.entries(r.res || {}).filter(([, v]) => v !== 'ok'); C.toast(mal.length ? `${items.length - mal.length} publicadas; ${mal.length} con error: ${mal[0][1]}` : `${items.length} respuestas publicadas`); again(); }
    catch (er) { C.err(er); b.disabled = false; }
  });
}

/* ===================== Ficha: datos, horario, festivos y cambios ===================== */
// Horario especial por fecha de un salón (22/12/2026): lo que hay hoy en Google (datos.specialHours) y añadir o quitar fechas.
const fG = (x) => `${x.year}-${String(x.month).padStart(2, '0')}-${String(x.day).padStart(2, '0')}`;
function especiales(f, FE) {
  const hoyS = new Date().toISOString().slice(0, 10);
  const per = (f.datos?.specialHours?.specialHourPeriods || []).map((p) => ({ dia: fG(p.startDate), cerrado: !!p.closed, abre: hm(p.openTime), cierra: hm(p.closeTime) }))
    .filter((p) => p.dia >= hoyS).sort((a, b) => a.dia.localeCompare(b.dia));
  // motivo: el último festivo nuestro que cubre ese día en este salón
  const motivo = (d) => (FE || []).filter((x) => !x.quitar && (x.salones || []).includes(f.local_id) && x.dia <= d && (x.fin || x.dia) >= d).slice(-1)[0]?.nombre || '';
  return `<div class="card lado"><h3 style="margin-top:0">Horario especial por fecha</h3>
    <p class="sub" style="margin-top:0">El horario de cada día de la semana no cambia. Aquí, solo los días con horario distinto en este salón (para muchos salones a la vez, «Festivos en bloque»).</p>
    <form class="grg-form" id="grg-esp"><div class="two"><label>Desde<input class="input" type="date" name="dia" min="${hoyS}" required></label><label>Hasta<input class="input" type="date" name="fin" min="${hoyS}"></label></div>
      <div class="two"><label>Horario<select class="input" name="cerrado"><option value="0">Abierto con otro horario</option><option value="1">Cerrado</option></select></label><label>Motivo<input class="input" name="nombre" placeholder="Nochebuena, obras…" maxlength="80"></label></div>
      <div class="two" data-esph><label>Abre<input class="input" type="time" name="abre"></label><label>Cierra<input class="input" type="time" name="cierra"></label></div>
      <button class="btn primary">Añadir y enviar a Google</button></form>
    <div class="gr-wrap" style="margin-top:8px"><table class="gr-t"><thead><tr><th class="l">Fecha</th><th class="l">Motivo</th><th class="l">Horario</th><th class="l"></th></tr></thead><tbody>
      ${per.map((p) => `<tr><td class="l" data-v="${p.dia}">${H.fecha(p.dia)}</td><td class="l">${esc(motivo(p.dia))}</td><td class="l">${p.cerrado ? 'Cerrado' : `${p.abre} a ${p.cierra}`}</td><td class="l"><button class="btn sm ghost" data-espq="${p.dia}">Quitar</button></td></tr>`).join('')
        || `<tr><td colspan="4"><div class="empty">Sin fechas especiales${f.datos_at ? '' : ' (pulsa «Leer ahora de Google»)'}.</div></td></tr>`}</tbody></table></div></div>`;
}
export async function vFicha(P) {
  const F = await conectadas(); if (!F.length) return sinConectadas();
  const loc = +P.fiLoc || F[0].local_id; const f = F.find((x) => x.local_id === loc) || F[0];
  const [{ data: CA }, { data: FE }] = await Promise.all([
    C.sb.from('google_cambios').select('*').eq('company_id', H.empresa()).eq('estado', 'pendiente').order('created_at', { ascending: false }),
    C.sb.from('google_festivos').select('*').eq('company_id', H.empresa()).gte('dia', H.haceDias(30)).order('dia'),
  ]);
  const d = f.datos || {};
  const per = d.regularHours?.periods || [];
  const hr = DIAS_G.map((g, i) => { const p = per.find((x) => x.openDay === g); return { i, abre: hm(p?.openTime), cierra: hm(p?.closeTime) }; });
  const cambios = (CA || []).filter((c) => H.enAmbito(c.local_id));
  const val = (v) => (v == null ? '—' : typeof v === 'string' ? v : v.primaryPhone || v.description || (v.periods ? v.periods.map((p) => `${p.openDay.slice(0, 2)} ${hm(p.openTime)}-${hm(p.closeTime)}`).join(', ') : JSON.stringify(v).slice(0, 160)));
  const marcas = [...new Set(F.map((x) => H.locInfo.get(x.local_id)?.marca).filter(Boolean))].sort();
  // partes: en un salón, cambios + datos; en la zona, solo cambios o solo festivos
  const parte = P.v === 'salon' ? 'salon' : P.v === 'cambios' ? 'cambios' : P.v === 'festivos' ? 'festivos' : 'todo';
  const verCam = parte !== 'festivos', verDatos = parte === 'salon' || parte === 'todo', verFest = parte === 'festivos' || parte === 'todo';
  if (parte === 'cambios' && !cambios.length) return '<div class="card"><div class="empty">Google no ha cambiado nada en tus fichas. Si cambia el horario, el teléfono o la web, aparecerá aquí para aceptarlo o devolverlo al nuestro.</div></div>';
  return `${verDatos ? `<div class="gr-f">${parte === 'salon' ? '' : sel('fiLoc', 'Salón', f.local_id, F.map((x) => [x.local_id, H.locs.get(x.local_id) || x.titulo]))}
      <button class="btn sm ghost" data-fleer="${f.local_id}">Leer ahora de Google</button><span class="muted" style="font-size:12px">Leída ${f.datos_at ? H.fecha(f.datos_at) : 'nunca'}</span></div>` : ''}
    ${verCam && cambios.length ? `<div class="card" style="margin-bottom:10px"><h3 style="margin-top:0">Cambios en las fichas que no hemos hecho nosotros (${cambios.length})</h3>
      <div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Fecha</th><th class="l">Salón</th><th class="l">Qué</th><th class="l">Nuestro</th><th class="l">${'Ahora en Google'}</th><th class="l"></th></tr></thead><tbody>
      ${cambios.map((c) => `<tr><td class="l">${H.fecha(c.created_at)}</td><td class="l">${esc(H.locs.get(c.local_id) || '')}</td><td class="l">${esc(c.campo)}${c.origen === 'pendiente' ? ' <span class="gr-tag warn">propuesto</span>' : ''}</td><td class="l">${esc(val(c.antes))}</td><td class="l pg-bad">${esc(val(c.ahora))}</td>
        <td class="l"><div class="gr-row"><button class="btn sm ghost" data-fcam="${c.id}" data-a="aceptar">Aceptar</button><button class="btn sm" data-fcam="${c.id}" data-a="revertir">Devolver al nuestro</button></div></td></tr>`).join('')}</tbody></table></div></div>` : ''}
    <div class="grg-cols">${verDatos ? `<div class="card"><h3 style="margin-top:0">Datos de la ficha</h3>
      ${f.datos ? `<form class="grg-form" id="grg-datos"><div class="two"><label>Nombre en Google<input class="input" name="title" value="${esc(d.title || '')}"></label>
        <label>Teléfono<input class="input" name="telefono" value="${esc(d.phoneNumbers?.primaryPhone || '')}"></label>
        <label>Web<input class="input" name="web" value="${esc(d.websiteUri || '')}"></label><label>Estado en Google<input class="input" value="${esc(d.openInfo?.status === 'CLOSED_PERMANENTLY' ? 'Cerrado permanentemente' : d.openInfo?.status === 'CLOSED_TEMPORARILY' ? 'Cerrado temporalmente' : 'Abierto')}" disabled></label></div>
        <label>Descripción (máx. 750)<textarea class="input" name="descripcion" maxlength="750" rows="4">${esc(d.profile?.description || '')}</textarea></label>
        <b style="font-size:13px">Horario habitual (vacío = cerrado)</b>
        ${hr.map((h) => `<div class="grg-hr"><span>${DIAS[h.i]}</span><input class="input" type="time" name="a${h.i}" value="${h.abre}" aria-label="${DIAS[h.i]} abre"><input class="input" type="time" name="c${h.i}" value="${h.cierra}" aria-label="${DIAS[h.i]} cierra"></div>`).join('')}
        <div class="gr-row" style="justify-content:flex-end"><button class="btn primary">Guardar y enviar a Google</button></div></form>` : '<div class="empty">Aún no se han leído los datos de esta ficha. Pulsa «Leer ahora de Google».</div>'}
    </div>` : ''}
    ${parte === 'salon' ? especiales(f, FE) : ''}
    ${verFest ? `<div class="card ${parte === 'festivos' ? '' : 'lado'}" style="${parte === 'festivos' ? 'max-width:760px' : ''}"><h3 style="margin-top:0">Festivos en bloque</h3><p class="sub" style="margin-top:0">Un horario especial para muchos salones a la vez.</p>
      <form class="grg-form" id="grg-fest"><div class="two"><label>Día<input class="input" type="date" name="dia" required></label><label>Nombre<input class="input" name="nombre" placeholder="Reyes"></label></div>
        <label>Horario<select class="input" name="cerrado"><option value="1">Cerrado</option><option value="0">Abierto con horario</option></select></label>
        <div class="two"><label>Abre<input class="input" type="time" name="abre"></label><label>Cierra<input class="input" type="time" name="cierra"></label></div>
        <label>Marcar<select class="input" id="grg-fmarca"><option value="">Elegir…</option><option value="*">Todos</option>${marcas.map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>
        <div class="grg-chk">${F.map((x) => `<label><input type="checkbox" name="s" value="${x.local_id}" data-marca="${esc(H.locInfo.get(x.local_id)?.marca || '')}">${esc(H.locs.get(x.local_id) || x.titulo)}</label>`).join('')}</div>
        <button class="btn primary">Aplicar en Google</button></form>
      ${(FE || []).length ? `<div style="margin-top:8px;display:grid;gap:4px;font-size:13px"><b>Festivos cargados</b>${FE.filter((x) => !x.quitar).map((x) => `<span>${H.fecha(x.dia)}${x.fin ? ' a ' + H.fecha(x.fin) : ''} ${esc(x.nombre || '')} · ${x.cerrado ? 'cerrado' : `${x.abre}-${x.cierra}`} · ${x.salones.length} salones · <span class="${x.estado === 'aplicado' ? 'pg-ok' : x.estado === 'con_errores' ? 'pg-bad' : ''}">${x.estado.replace('_', ' ')}</span></span>`).join('')}</div>` : ''}
    </div>` : ''}</div>`;
}
function bindFicha(el, again, P) {
  el.querySelector('[data-fleer]')?.addEventListener('click', async (e) => { e.currentTarget.disabled = true; try { await fn('datos_leer', { local_id: +e.currentTarget.dataset.fleer }); again(); } catch (er) { C.err(er); e.currentTarget.disabled = false; } });
  el.querySelectorAll('[data-fcam]').forEach((b) => b.onclick = async () => { b.disabled = true; try { await fn('cambio', { id: +b.dataset.fcam, accion: b.dataset.a }); C.toast('Hecho'); again(); } catch (er) { C.err(er); b.disabled = false; } });
  const fd = el.querySelector('#grg-datos');
  if (fd) fd.onsubmit = async (e) => { e.preventDefault();
    const horario = DIAS.map((_, i) => ({ dia: i, abre: fd['a' + i].value, cierra: fd['c' + i].value })).filter((h) => h.abre && h.cierra);
    if (!(await C.confirmBox('Enviar a Google', 'Se cambian los datos públicos de la ficha del salón.'))) return;
    try { await fn('datos_guardar', { local_id: +P.fiLoc || +el.querySelector('[data-grd="fiLoc"]').value, campos: { title: fd.title.value, telefono: fd.telefono.value, web: fd.web.value, descripcion: fd.descripcion.value, horario } }); C.toast('Guardado en Google'); again(); }
    catch (er) { C.err(er); } };
  const fe = el.querySelector('#grg-esp');
  if (fe) {
    const loc = +P.fiLoc;
    const ver = () => { fe.querySelector('[data-esph]').style.display = fe.cerrado.value === '1' ? 'none' : ''; };
    fe.cerrado.onchange = ver; ver();
    fe.dia.onchange = () => { if (!fe.fin.value || fe.fin.value < fe.dia.value) fe.fin.value = fe.dia.value; fe.fin.min = fe.dia.value; };
    const aplicar = async (p, msg) => {
      const { data: id, error } = await C.sb.rpc('google_gestion_guardar', { p: { tipo: 'festivo', salones: [loc], ...p } });
      if (error) return C.err(error);
      try { const r = await fn('festivo', { id }); const m = ok(r.res); C.toast(m ? 'Con errores: ' + m : msg); } catch (er) { C.err(er); } again();
    };
    fe.onsubmit = async (e) => { e.preventDefault();
      const cerrado = fe.cerrado.value === '1'; if (!cerrado && !(fe.abre.value && fe.cierra.value)) return C.toast('Pon la hora de abrir y cerrar');
      const fin = fe.fin.value && fe.fin.value !== fe.dia.value ? fe.fin.value : '';
      if (fin && (Date.parse(fin) - Date.parse(fe.dia.value)) / 864e5 > 30) return C.toast('Como mucho 31 días seguidos');
      fe.querySelector('button.primary').disabled = true;
      await aplicar({ dia: fe.dia.value, fin, nombre: fe.nombre.value, cerrado, abre: fe.abre.value, cierra: fe.cierra.value }, 'Enviado a Google'); };
    el.querySelectorAll('[data-espq]').forEach((b) => b.onclick = async () => {
      if (!(await C.confirmBox('Quitar fecha', `El ${H.fecha(b.dataset.espq)} vuelve al horario de siempre en Google.`))) return;
      b.disabled = true; await aplicar({ dia: b.dataset.espq, quitar: true, nombre: 'Quitar' }, 'Quitado en Google'); });
  }
  const fm = el.querySelector('#grg-fmarca');
  if (fm) fm.onchange = () => el.querySelectorAll('#grg-fest [name=s]').forEach((c) => { c.checked = fm.value === '*' || (fm.value && c.dataset.marca === fm.value); });
  const ff = el.querySelector('#grg-fest');
  if (ff) ff.onsubmit = async (e) => { e.preventDefault();
    const salones = [...ff.querySelectorAll('[name=s]:checked')].map((c) => +c.value);
    if (!salones.length) return C.toast('Marca algún salón');
    const cerrado = ff.cerrado.value === '1'; if (!cerrado && !(ff.abre.value && ff.cierra.value)) return C.toast('Pon la hora de abrir y cerrar');
    if (!(await C.confirmBox('Aplicar festivo', `Se cambia el horario del ${H.fecha(ff.dia.value)} en ${salones.length} fichas de Google.`))) return;
    const { data: id, error } = await C.sb.rpc('google_gestion_guardar', { p: { tipo: 'festivo', dia: ff.dia.value, nombre: ff.nombre.value, cerrado, abre: ff.abre.value, cierra: ff.cierra.value, salones } });
    if (error) return C.err(error);
    try { const r = await fn('festivo', { id }); const m = ok(r.res); C.toast(m ? 'Con errores: ' + m : 'Festivo aplicado en Google'); } catch (er) { C.err(er); } again(); };
}

/* ===================== Fotos ===================== */
export async function vFotos(P) {
  const F = await conectadas(); if (!F.length) return sinConectadas();
  const { data: M, error } = await C.sb.from('google_fotos').select('id,local_id,origen,categoria,url,miniatura,creada,vistas').eq('company_id', H.empresa()).limit(5000);
  if (error) throw error;
  const fotos = (M || []).filter((m) => H.enAmbito(m.local_id));
  const loc = +P.foLoc || 0;
  const filas = F.map((f) => { const x = fotos.filter((m) => m.local_id === f.local_id), pr = x.filter((m) => m.origen === 'propia');
    const ult = pr.map((m) => m.creada).sort().pop(); const meses = ult ? (Date.now() - Date.parse(ult)) / (30 * 864e5) : 99;
    const avisos = [pr.length < 10 && 'pocas fotos', !pr.some((m) => m.categoria === 'COVER') && 'sin portada', !pr.some((m) => m.categoria === 'LOGO') && 'sin logo', meses > 3 && 'ninguna nueva en 3 meses'].filter(Boolean);
    return { f, n: pr.length, c: x.length - pr.length, ult, avisos }; });
  const enSalon = H.P?.v === 'salon';
  const det = loc ? fotos.filter((m) => m.local_id === loc).sort((a, b) => String(b.creada).localeCompare(String(a.creada))) : [];
  if (enSalon) { const r = filas.find((x) => x.f.local_id === loc); if (!r) return '<div class="card"><div class="empty">Sin ficha conectada.</div></div>';
    return `<div class="card"><div class="gr-row" style="justify-content:space-between"><div class="gr-row"><b>${r.n} fotos nuestras · ${r.c} de clientes</b>${r.avisos.length ? r.avisos.map((a) => `<span class="gr-tag warn">${a}</span>`).join(' ') : '<span class="gr-tag ok">Bien</span>'}</div>
      ${H.puede(loc) ? `<form class="gr-row" id="grg-up"><select class="input" name="cat">${Object.entries(CAT).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select><input type="file" name="f" accept="image/jpeg,image/png" multiple required><button class="btn sm primary">Subir a Google</button></form>` : ''}</div>
      <div class="grg-fotos" style="margin-top:8px">${det.map((m) => `<figure><img src="${esc(m.miniatura || m.url || '')}" alt="${esc(CAT[m.categoria] || 'Foto')}" loading="lazy" referrerpolicy="no-referrer"><figcaption><span>${m.origen === 'cliente' ? 'Cliente' : esc(CAT[m.categoria] || 'Nuestra')} · ${H.fecha(m.creada)}</span>${H.puede(loc) && m.origen === 'propia' ? `<button class="btn sm ghost" data-fodel="${m.id}" aria-label="Borrar foto">✕</button>` : ''}</figcaption></figure>`).join('') || '<div class="empty">Sin fotos.</div>'}</div>
      <p class="muted" style="font-size:12.5px;margin-bottom:0">Regla: al menos 10 fotos nuestras, con portada y logo, y una nueva cada 3 meses. Las de clientes no se borran desde aquí; si alguna no cumple las normas, se denuncia en Google.</p></div>`; }
  return `<div class="card" style="margin-bottom:10px"><div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Salón</th><th>Fotos nuestras</th><th>Fotos de clientes</th><th>Última nuestra</th><th class="l">Avisos</th></tr></thead><tbody>
    ${filas.map((r) => `<tr data-folo="${r.f.local_id}" style="cursor:pointer"><td class="l"><b>${esc(H.locs.get(r.f.local_id) || '')}</b></td><td>${r.n}</td><td>${r.c}</td><td data-v="${r.ult || ''}">${r.ult ? H.fecha(r.ult) : '—'}</td>
      <td class="l">${r.avisos.length ? r.avisos.map((a) => `<span class="gr-tag warn">${a}</span>`).join(' ') : '<span class="gr-tag ok">Bien</span>'}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted" style="font-size:12.5px;margin-bottom:0">Regla: al menos 10 fotos nuestras, con portada y logo, y una nueva cada 3 meses. Las fotos de los clientes no se pueden borrar desde aquí; si alguna no cumple las normas, se denuncia en Google.</p></div>
    ${false ? `<div class="card"><div class="gr-row" style="justify-content:space-between"><h3 style="margin:0">${esc(H.locs.get(loc) || '')}</h3>
      ${H.gestor ? `<form class="gr-row" id="grg-up"><select class="input" name="cat">${Object.entries(CAT).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select><input type="file" name="f" accept="image/jpeg,image/png" multiple required><button class="btn sm primary">Subir a Google</button></form>` : ''}</div>
      <div class="grg-fotos" style="margin-top:8px">${det.map((m) => `<figure><img src="${esc(m.miniatura || m.url || '')}" alt="${esc(CAT[m.categoria] || 'Foto')}" loading="lazy" referrerpolicy="no-referrer"><figcaption><span>${m.origen === 'cliente' ? 'Cliente' : esc(CAT[m.categoria] || 'Nuestra')} · ${H.fecha(m.creada)}</span>${H.gestor && m.origen === 'propia' ? `<button class="btn sm ghost" data-fodel="${m.id}" aria-label="Borrar foto">✕</button>` : ''}</figcaption></figure>`).join('') || '<div class="empty">Sin fotos.</div>'}</div></div>`
      : '<p class="sub">Pulsa un salón para ver sus fotos y subir nuevas.</p>'}`;
}
function bindFotos(el, again, P) {
  el.querySelectorAll('[data-folo]').forEach((r) => r.onclick = () => { P.v = 'salon'; P.loc = +r.dataset.folo; P.stab = 'fot'; again(); });
  el.querySelectorAll('[data-fodel]').forEach((b) => b.onclick = async () => { if (!(await C.confirmBox('Borrar foto', 'Se borra de la ficha de Google.'))) return; try { await fn('foto_borrar', { id: +b.dataset.fodel }); again(); } catch (e) { C.err(e); } });
  const f = el.querySelector('#grg-up');
  if (f) f.onsubmit = async (e) => { e.preventDefault(); const b = f.querySelector('button'); b.disabled = true;
    try { for (const file of f.f.files) { if (file.size > 10 * 1048576) throw new Error(`${file.name}: máximo 10 MB`); b.textContent = 'Subiendo ' + file.name + '…';
      const ref = await googleStorage(C.sb).upload(H.empresa(), file); await fn('foto_subir', { local_id: +P.foLoc, ref, categoria: f.cat.value }); } C.toast('Fotos subidas a Google'); again(); }
    catch (er) { C.err(er); b.disabled = false; b.textContent = 'Subir a Google'; } };
}

/* ===================== Publicaciones ===================== */
export async function vPosts() {
  const F = await conectadas(); if (!F.length) return sinConectadas();
  const [{ data: PO, error }, { data: PL }] = await Promise.all([
    C.sb.from('google_posts').select('*').eq('company_id', H.empresa()).neq('estado', 'borrada').order('publicar_at', { ascending: false }).limit(100),
    C.sb.from('google_plantillas').select('*').eq('company_id', H.empresa()).order('nombre'),
  ]);
  if (error) throw error;
  const marcas = [...new Set(F.map((x) => H.locInfo.get(x.local_id)?.marca).filter(Boolean))].sort();
  const plantillas = (PL || []).filter((t) => !t.marca || marcas.includes(t.marca));
  POST_PL = plantillas; POST_F = F;
  const hace30 = Date.now() - 30 * 864e5;
  const yo = String(C.S.me?.email || '').toLowerCase(), mia = (p) => String(p.created_by || '').toLowerCase() === yo;
  const pend = (PO || []).filter((p) => p.estado === 'pendiente').length;
  const sinPublicar = F.filter((f) => !(PO || []).some((p) => p.estado === 'publicada' && Date.parse(p.publicada_at) > hace30 && (p.salones || []).includes(f.local_id)));
  return `<div class="card" style="margin-bottom:10px"><div class="grg-pub">
    <form class="grg-form" id="grg-post"><h3 style="margin:0">Nueva publicación</h3>
      <label>Plantilla<select class="input" name="pl"><option value="">En blanco</option>${plantillas.map((t) => `<option value="${t.id}">${esc((t.marca ? t.marca + ' · ' : '') + t.nombre)}</option>`).join('')}</select></label>
      <div class="two"><label>Tipo<select class="input" name="tipo"><option value="STANDARD">Novedad</option><option value="OFFER">Oferta</option><option value="EVENT">Evento</option></select></label>
      <label>Título (oferta y evento)<input class="input" name="titulo" maxlength="58"></label></div>
      <label>Texto (máx. 1.500; {salon} pone el nombre de cada salón)<textarea class="input" name="texto" maxlength="1500" rows="5" required></textarea></label>
      <div class="two"><label>Desde<input class="input" type="date" name="inicio"></label><label>Hasta<input class="input" type="date" name="fin"></label></div>
      <div class="two"><label>Botón<select class="input" name="boton">${Object.entries(BOTON).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label><label>Enlace del botón<input class="input" name="url" placeholder="https://"></label></div>
      <div class="two"><label>Código de cupón (oferta)<input class="input" name="cupon"></label><label>Foto (JPG o PNG)<input type="file" name="foto" accept="image/jpeg,image/png"></label></div>
      <label>Publicar el<input class="input" type="datetime-local" name="cuando"></label>
      ${F.length > 1 ? `<label>Marcar<select class="input" id="grg-pmarca"><option value="">Elegir…</option><option value="*">Todos</option>${marcas.map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>` : ''}
      <div class="grg-chk" ${F.length === 1 ? 'style="display:none"' : ''}>${F.map((x) => `<label><input type="checkbox" name="s" value="${x.local_id}" data-marca="${esc(H.locInfo.get(x.local_id)?.marca || '')}" ${F.length === 1 ? 'checked' : ''}>${esc(H.locs.get(x.local_id) || x.titulo)}</label>`).join('')}</div>
      ${H.gestor ? '' : '<p class="muted" style="font-size:12.5px;margin:0">Marketing la revisa antes de que salga en Google; te avisamos al aprobarla.</p>'}
      <div class="gr-row"><button class="btn primary">${H.gestor ? 'Programar' : 'Enviar a marketing'}</button>${H.gestor ? '<button type="button" class="btn ghost" data-plsave>Guardar como plantilla</button>' : ''}</div></form>
    <div><div class="grg-lbl">Así se verá en Google Maps</div>
      <div class="grg-prev" id="grg-prev"><div class="h"><div class="av"></div><div><b data-pv="salon"></b><div class="m">Hace un momento</div></div></div>
        <div class="img" data-pv="img">Sin foto</div><div class="tt" data-pv="titulo"></div><div class="fe" data-pv="fechas"></div><div class="tx" data-pv="texto"></div>
        <div class="cu" data-pv="cupon"></div><div class="bt"><span data-pv="boton"></span></div></div>
      <p class="muted" style="font-size:12px">Google puede recortar la foto a 4:3. Las novedades duran 7 días; las ofertas y eventos, hasta su fecha de fin.</p></div>
  </div></div>
  <div class="card"><h3 style="margin-top:0">Publicaciones${pend ? ` <span class="gr-tag warn">${pend} pendiente${pend > 1 ? 's' : ''} de aprobar</span>` : ''}</h3>
      ${sinPublicar.length && F.length > 1 ? `<div class="gr-note">Sin publicar en el último mes: ${sinPublicar.map((f) => esc(H.locs.get(f.local_id) || '')).join(', ')}</div>` : ''}
      <div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Fecha</th><th class="l">Publicación</th><th>Salones</th><th class="l">Estado</th><th class="l"></th></tr></thead><tbody>
      ${(PO || []).filter((p) => F.length > 1 || (p.salones || []).includes(F[0].local_id)).sort((a, b) => (b.estado === 'pendiente') - (a.estado === 'pendiente')).map((p) => `<tr><td class="l" data-v="${p.publicar_at}">${H.fecha(p.publicar_at)} ${String(p.publicar_at).slice(11, 16)}</td><td class="l"><b>${esc(p.titulo || '')}</b> ${esc(String(p.texto).slice(0, 90))}</td><td>${(p.salones || []).length}</td>
        <td class="l"><span class="gr-tag ${p.estado === 'publicada' ? 'ok' : p.estado === 'con_errores' ? 'bad' : p.estado === 'pendiente' ? 'warn' : ''}" title="${esc(ok(p.resultado))}">${p.estado === 'pendiente' ? 'pendiente de aprobar' : p.estado.replace('_', ' ')}</span>${p.estado === 'pendiente' && p.created_by ? `<div class="muted" style="font-size:12px">Propuesta por ${esc(p.created_by)}</div>` : ''}</td>
        <td class="l">${p.estado === 'pendiente' ? (H.gestor ? `<div class="gr-row"><button class="btn sm primary" data-pok="${p.id}">Aprobar</button><button class="btn sm ghost" data-pno="${p.id}">No aprobar</button></div>` : mia(p) ? `<button class="btn sm ghost" data-pdel="${p.id}">Retirar</button>` : '')
          : H.gestor && ['programada', 'con_errores'].includes(p.estado) ? `<div class="gr-row"><button class="btn sm" data-pya="${p.id}">Publicar ya</button>${p.estado === 'programada' ? `<button class="btn sm ghost" data-pdel="${p.id}">Anular</button>` : ''}</div>`
          : p.estado === 'programada' && mia(p) ? `<button class="btn sm ghost" data-pdel="${p.id}">Anular</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">Aún no hay publicaciones.</div></td></tr>'}
      </tbody></table></div>
      <h3>Plantillas (${H.nf(plantillas.length)})</h3>
      ${plantillas.length ? `<div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Marca</th><th class="l">Plantilla</th><th class="l">Tipo</th><th class="l">Texto</th><th class="l"></th></tr></thead><tbody>
        ${plantillas.map((t) => `<tr><td class="l">${esc(t.marca || 'Todas')}</td><td class="l"><b>${esc(t.nombre)}</b></td><td class="l">${{ STANDARD: 'Novedad', OFFER: 'Oferta', EVENT: 'Evento' }[t.tipo]}</td><td class="l">${esc(String(t.texto).slice(0, 80))}</td>
          <td class="l"><div class="gr-row"><button class="btn sm" data-pluse="${t.id}">Usar</button>${H.gestor ? `<button class="btn sm ghost" data-pldel="${t.id}">Borrar</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>`
        : `<p class="muted" style="font-size:13px">${H.gestor ? 'Escribe una publicación y pulsa «Guardar como plantilla» para reutilizarla en todos los salones de la marca.' : 'Marketing prepara las plantillas de cada marca.'}</p>`}
  </div>`;
}
let POST_PL = [], POST_F = [];
function bindPosts(el, again) {
  const f = el.querySelector('#grg-post'); if (!f) return;
  const fm = el.querySelector('#grg-pmarca');
  if (fm) fm.onchange = () => { el.querySelectorAll('#grg-post [name=s]').forEach((c) => { c.checked = fm.value === '*' || (fm.value && c.dataset.marca === fm.value); }); prev(); };
  el.querySelectorAll('[data-pya]').forEach((b) => b.onclick = async () => { b.disabled = true; try { const r = await fn('post', { id: +b.dataset.pya }); const m = ok(r.res); C.toast(m ? 'Con errores: ' + m : 'Publicada'); again(); } catch (e) { C.err(e); b.disabled = false; } });
  const decidir = async (b, tipo, nota) => { b.disabled = true; const { error } = await C.sb.rpc('google_gestion_guardar', { p: { tipo, id: +(b.dataset.pok || b.dataset.pno), nota } });
    if (error) { b.disabled = false; return C.err(error); } C.toast(tipo === 'post_aprobar' ? 'Aprobada: sale en los próximos minutos' : 'Devuelta a quien la propuso'); again(); };
  el.querySelectorAll('[data-pok]').forEach((b) => b.onclick = () => decidir(b, 'post_aprobar', ''));
  el.querySelectorAll('[data-pno]').forEach((b) => b.onclick = () => { const nota = prompt('¿Por qué no se aprueba? (lo verá quien la propuso)', ''); if (nota === null) return; decidir(b, 'post_rechazar', nota); });
  el.querySelectorAll('[data-pdel]').forEach((b) => b.onclick = async () => { const { error } = await C.sb.rpc('google_gestion_guardar', { p: { tipo: 'post', borrar: true, id: +b.dataset.pdel } }); if (error) return C.err(error); again(); });
  let fotoRef = '', fotoUrl = '';
  const pv = (k) => f.parentElement.parentElement.querySelector(`[data-pv="${k}"]`);
  const marcados = () => [...f.querySelectorAll('[name=s]:checked')].map((c) => +c.value);
  function prev() {
    const ids = marcados(), fi = POST_F.find((x) => x.local_id === ids[0]);
    const nom = fi ? (fi.datos?.title || fi.titulo || H.locs.get(fi.local_id) || '') : 'Tu salón';
    const pon = (t) => String(t || '').replaceAll('{salon}', nom);
    pv('salon').textContent = nom + (ids.length > 1 ? ` (y ${ids.length - 1} más)` : '');
    const tipo = f.tipo.value;
    pv('titulo').textContent = tipo !== 'STANDARD' ? pon(f.titulo.value) : '';
    pv('fechas').textContent = tipo !== 'STANDARD' && f.inicio.value ? `${H.fecha(f.inicio.value)}${f.fin.value ? ' – ' + H.fecha(f.fin.value) : ''}` : '';
    pv('texto').textContent = pon(f.texto.value) || 'El texto de la publicación aparece aquí.';
    pv('cupon').textContent = tipo === 'OFFER' && f.cupon.value ? 'Código: ' + f.cupon.value : '';
    pv('boton').textContent = f.boton.value ? BOTON[f.boton.value] : ''; pv('boton').style.display = f.boton.value ? '' : 'none';
    const file = f.foto.files[0]; const src = file ? URL.createObjectURL(file) : fotoUrl;
    pv('img').innerHTML = src ? `<img src="${esc(src)}" alt="Foto de la publicación">` : 'Sin foto';
  }
  f.addEventListener('input', prev); f.addEventListener('change', (e) => { if (e.target.name === 'foto' && f.foto.files[0]) { fotoRef = ''; fotoUrl = ''; } prev(); });
  async function usar(id) {
    const t = POST_PL.find((x) => x.id === +id); if (!t) return;
    f.pl.value = t.id; f.tipo.value = t.tipo; f.titulo.value = t.titulo || ''; f.texto.value = t.texto || ''; f.boton.value = t.boton || ''; f.url.value = t.boton_url || '';
    f.foto.value = ''; fotoRef = t.foto_ref || ''; fotoUrl = '';
    if (fotoRef) { try { fotoUrl = await googleStorage(C.sb).url(fotoRef, 3600); } catch { fotoUrl = ''; } }
    if (fm && t.marca) { fm.value = t.marca; fm.onchange(); } else prev();
    f.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  f.pl.onchange = () => { if (f.pl.value) usar(f.pl.value); else { fotoRef = ''; fotoUrl = ''; prev(); } };
  el.querySelectorAll('[data-pluse]').forEach((b) => b.onclick = () => usar(b.dataset.pluse));
  el.querySelectorAll('[data-pldel]').forEach((b) => b.onclick = async () => {
    if (!(await C.confirmBox('Borrar plantilla', 'Las publicaciones ya hechas no cambian.'))) return;
    const { error } = await C.sb.rpc('google_gestion_guardar', { p: { tipo: 'plantilla', borrar: true, id: +b.dataset.pldel } }); if (error) return C.err(error); again(); });
  const subirFoto = async () => (f.foto.files[0] ? googleStorage(C.sb).upload(H.empresa(), f.foto.files[0]) : fotoRef);
  const plsave = el.querySelector('[data-plsave]');
  if (plsave) plsave.onclick = async (e) => {
    if (!f.texto.value.trim()) return C.toast('Escribe el texto');
    const marcas = [...new Set(marcados().map((id) => H.locInfo.get(id)?.marca).filter(Boolean))];
    const nombre = prompt('Nombre de la plantilla', f.titulo.value || f.texto.value.slice(0, 40)); if (!nombre) return;
    const b = e.currentTarget; b.disabled = true;
    try {
      const { error } = await C.sb.rpc('google_gestion_guardar', { p: { tipo: 'plantilla', id: f.pl.value || '', nombre, marca: marcas.length === 1 ? marcas[0] : '', tipo_post: f.tipo.value, titulo: f.titulo.value, texto: f.texto.value,
        boton: f.boton.value, boton_url: f.url.value, foto_ref: await subirFoto() } });
      if (error) throw error; C.toast(f.pl.value ? 'Plantilla actualizada' : 'Plantilla guardada' + (marcas.length === 1 ? ' para ' + marcas[0] : '')); again();
    } catch (er) { C.err(er); b.disabled = false; } };
  f.onsubmit = async (e) => { e.preventDefault();
    const salones = marcados();
    if (!salones.length) return C.toast('Marca algún salón');
    if (f.tipo.value !== 'STANDARD' && (!f.titulo.value.trim() || !f.inicio.value)) return C.toast('Una oferta o evento necesita título y fechas');
    if (f.boton.value && f.boton.value !== 'CALL' && !/^https:\/\//.test(f.url.value)) return C.toast('El botón necesita un enlace https://');
    const b = f.querySelector('button.primary'); b.disabled = true;
    try {
      const { error } = await C.sb.rpc('google_gestion_guardar', { p: { tipo: 'post', tipo_post: f.tipo.value, titulo: f.titulo.value, texto: f.texto.value, boton: f.boton.value, boton_url: f.url.value,
        foto_ref: await subirFoto(), inicio: f.inicio.value, fin: f.fin.value, cupon: f.cupon.value, salones, publicar_at: f.cuando.value ? new Date(f.cuando.value).toISOString() : '' } });
      if (error) throw error; C.toast(!H.gestor ? 'Enviada a marketing para aprobar' : f.cuando.value ? 'Programada' : 'Se publica en los próximos minutos'); again();
    } catch (er) { C.err(er); b.disabled = false; } };
  prev();
}

/* ===================== Estadísticas ===================== */
export async function vStats(P) {
  const dias = +P.stDias || 30;
  const fin = H.haceDias(2), ini = H.haceDias(2 + dias), ini0 = H.haceDias(2 + 2 * dias);
  const [S, B] = await Promise.all([
    H.todas(() => C.sb.from('google_stats_dia').select('local_id,dia,vistas_maps,vistas_busqueda,llamadas,rutas,web,reservas').eq('company_id', H.empresa()).gt('dia', ini0).lte('dia', fin)),
    H.todas(() => C.sb.from('google_busquedas_mes').select('local_id,mes,busqueda,veces,menos_de').eq('company_id', H.empresa()).gte('mes', H.haceDias(70))),
  ]);
  const st = S.filter((s) => H.enAmbito(s.local_id));
  if (!st.length) return `<div class="card"><div class="empty">Todavía no hay estadísticas. Se leen cada día de Google en cuanto las fichas estén conectadas.</div></div>`;
  const K = ['vistas_maps', 'vistas_busqueda', 'llamadas', 'rutas', 'web', 'reservas'];
  const NOM = { vistas_maps: 'Vistas en Maps', vistas_busqueda: 'Vistas en Búsqueda', llamadas: 'Llamadas', rutas: 'Cómo llegar', web: 'Clics a la web', reservas: 'Reservas' };
  const suma = (rows) => { const o = {}; K.forEach((k) => { o[k] = rows.reduce((s, r) => s + (r[k] || 0), 0); }); return o; };
  const act = suma(st.filter((s) => s.dia > ini)), ant = suma(st.filter((s) => s.dia <= ini));
  const varp = (a, b) => (b ? Math.round((a - b) / b * 100) : null);
  const locsS = [...new Set(st.map((s) => s.local_id))];
  const filas = locsS.map((l) => ({ l, ...suma(st.filter((s) => s.local_id === l && s.dia > ini)), top: B.filter((b) => b.local_id === l).sort((a, b) => (b.veces || b.menos_de || 0) - (a.veces || a.menos_de || 0))[0]?.busqueda || '' }));
  return `<div class="gr-f">${sel('stDias', 'Periodo', dias, [[7, 'Últimos 7 días'], [30, 'Últimos 30 días'], [90, 'Últimos 90 días']])}<span class="muted" style="font-size:12px">Google da los datos con 2 o 3 días de retraso. Comparado con los ${dias} días anteriores.</span></div>
    <div class="gr-k">${K.map((k) => { const v = varp(act[k], ant[k]); return `<div><div class="t">${NOM[k]}</div><div class="v">${H.nf(act[k])}</div><div class="s ${v > 0 ? 'pg-ok' : v < 0 ? 'pg-bad' : ''}">${v == null ? '—' : (v > 0 ? '+' : '') + v + ' %'}</div></div>`; }).join('')}</div>
    <div class="card"><div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Salón</th>${K.map((k) => `<th>${NOM[k]}</th>`).join('')}<th class="l">Búsqueda principal (mes pasado)</th></tr></thead><tbody>
    ${filas.map((r) => `<tr data-l="${r.l}"><td class="l"><b>${esc(H.locs.get(r.l) || '')}</b></td>${K.map((k) => `<td>${H.nf(r[k])}</td>`).join('')}<td class="l">${esc(r.top)}</td></tr>`).join('')}</tbody></table></div></div>`;
}

/* ===================== QR para pedir reseñas ===================== */
const enlaceResena = (f) => f.resena_uri || (f.place_id ? 'https://search.google.com/local/writereview?placeid=' + encodeURIComponent(f.place_id) : '');
function qrSvg(url) {
  const q = qrcode(0, 'M'); q.addData(url); q.make();
  const n = q.getModuleCount(); let p = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) p += `M${c + 4},${r + 4}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="Código QR para dejar una reseña" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${p}" fill="#111"/></svg>`;
}
// Diseñador de carteles (22/12/2026, Jaime): tamaño en cm, fondo de color o imagen propia, textos y PDF a tamaño real
// con 3 mm de sangrado (un salón por página). La imagen se queda en el navegador: no se sube a ningún sitio.
const TAM = { a5: ['A5 (14,8 × 21 cm)', 14.8, 21, 7], a4: ['A4 (21 × 29,7 cm)', 21, 29.7, 10], a6: ['A6 (10,5 × 14,8 cm)', 10.5, 14.8, 5], mesa: ['Cartel de mesa (10 × 15 cm)', 10, 15, 5],
  peg: ['Pegatina (10 × 10 cm)', 10, 10, 5.5], otro: ['Otro tamaño', 0, 0, 0] };
const QD = { tam: 'a5', w: 14.8, h: 21, q: 7, fondo: '#14171f', tinta: '#ffffff', acento: '#c9a86a', marca: '', titulo: '¿Qué tal te hemos dejado?', pie: 'Escanea y cuéntalo en Google. Si te ha atendido alguien en especial, nómbralo.', img: null, imgUrl: '', velo: 35, salones: 'uno' };
let QR_F = [];
export async function vQr() {
  const { data, error } = await C.sb.from('google_fichas').select('local_id,origen,resena_uri,place_id').eq('company_id', H.empresa()).not('local_id', 'is', null);
  if (error) throw error;
  const porLocal = new Map();
  for (const f of data || []) if (H.enAmbito(f.local_id) && enlaceResena(f) && (!porLocal.has(f.local_id) || f.origen === 'gbp')) porLocal.set(f.local_id, f);
  const F = [...porLocal.values()].filter((f) => H.locInfo.get(f.local_id)?.estado === 'explotacion').sort((a, b) => (H.locs.get(a.local_id) || '').localeCompare(H.locs.get(b.local_id) || ''));
  if (!F.length) return `<div class="card"><div class="empty">Ningún salón tiene aún su ficha de Google localizada.</div></div>`;
  QR_F = F;
  const marcas = [...new Set(F.map((f) => H.locInfo.get(f.local_id)?.marca).filter(Boolean))];
  if (!QD.marca || !QD._auto) { QD.marca = marcas.length === 1 ? marcas[0].toUpperCase() : QD.marca; QD._auto = true; }
  const uno = F.length === 1;
  const inp = (k, lbl, v, extra = '') => `<label>${lbl}<input class="input" data-qd="${k}" value="${esc(v)}" ${extra}></label>`;
  return `<div class="card" style="margin-bottom:10px"><div class="grg-pub" style="grid-template-columns:minmax(0,1fr) 420px">
    <div class="grg-form"><h3 style="margin:0">Diseñador de cartel</h3>
      <label>Tamaño<select class="input" data-qd="tam">${Object.entries(TAM).map(([k, t]) => `<option value="${k}" ${k === QD.tam ? 'selected' : ''}>${t[0]}</option>`).join('')}</select></label>
      <div class="two" style="grid-template-columns:repeat(3,minmax(0,1fr))">${inp('w', 'Ancho (cm)', QD.w, 'type="number" step="0.1" min="4" max="100"')}${inp('h', 'Alto (cm)', QD.h, 'type="number" step="0.1" min="4" max="150"')}${inp('q', 'QR (cm)', QD.q, 'type="number" step="0.1" min="2" max="40"')}</div>
      <div class="two" style="grid-template-columns:repeat(3,minmax(0,1fr))"><label>Fondo<input class="input" type="color" data-qd="fondo" value="${QD.fondo}"></label><label>Texto<input class="input" type="color" data-qd="tinta" value="${QD.tinta}"></label><label>Marca<input class="input" type="color" data-qd="acento" value="${QD.acento}"></label></div>
      <div class="two"><label>Imagen de fondo (JPG o PNG)<input type="file" data-qd="img" accept="image/jpeg,image/png"></label><label>Oscurecer la imagen (%)<input class="input" type="number" min="0" max="90" data-qd="velo" value="${QD.velo}"></label></div>
      ${inp('marca', 'Marca (arriba)', QD.marca)}${inp('titulo', 'Texto principal', QD.titulo)}${inp('pie', 'Texto pequeño', QD.pie)}
      ${uno ? '' : `<label>Salones<select class="input" data-qd="salones"><option value="uno" ${QD.salones === 'uno' ? 'selected' : ''}>Uno</option><option value="todos" ${QD.salones === 'todos' ? 'selected' : ''}>Todos los de la lista (${H.nf(F.length)} páginas)</option></select></label>
        <label data-qduno>Salón<select class="input" data-qd="loc">${F.map((f) => `<option value="${f.local_id}">${esc(H.locs.get(f.local_id) || '')}</option>`).join('')}</select></label>`}
      <div class="gr-row"><button class="btn primary" data-qrpdf>Descargar PDF para imprenta</button><button class="btn ghost" data-qrprint>Imprimir carteles sencillos</button></div>
      <p class="muted" style="font-size:12.5px;margin:0">PDF a tamaño real con 3 mm de sangrado por lado. Cada QR abre «Escribir una reseña» de la ficha de su salón. Normas de Google: se pide a todos los clientes, no solo a los contentos, y nunca a cambio de un premio o descuento.</p>
    </div>
    <div class="grg-qrprev"><div id="grg-qrcart"></div></div></div></div>
    <div id="grg-print" style="display:none">${F.map((f) => `<div class="p"><b>${esc(H.locs.get(f.local_id) || '')}</b>${qrSvg(enlaceResena(f))}<div style="font-size:17px;font-weight:700">${esc(QD.titulo)}</div><div style="font-size:12.5px">${esc(QD.pie)}</div></div>`).join('')}</div>
    <div class="card"><b>Enlaces para WhatsApp o el ticket</b><div class="gr-wrap"><table class="gr-t"><tbody>${F.map((f) => `<tr><td class="l">${esc(H.locs.get(f.local_id) || '')}</td><td class="l"><a href="${esc(enlaceResena(f))}" target="_blank" rel="noopener">${esc(enlaceResena(f))}</a></td></tr>`).join('')}</tbody></table></div></div>`;
}
const num = (v, d) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : d; };
function qrPrevia(el) {
  const box = el.querySelector('#grg-qrcart'); if (!box) return;
  const f = QR_F.find((x) => x.local_id === +(el.querySelector('[data-qd="loc"]')?.value || 0)) || QR_F[0];
  const esc2 = 380 / Math.max(QD.w, QD.h), cm = (x) => Math.round(x * esc2);
  const W = cm(QD.w), Hh = cm(QD.h), base = Math.min(QD.w, QD.h);
  box.style.cssText = `width:${W}px;height:${Hh}px;background:${QD.fondo} ${QD.imgUrl ? `url("${QD.imgUrl}") center/cover` : ''};color:${QD.tinta};position:relative;overflow:hidden;border-radius:4px;box-shadow:0 6px 20px rgba(0,0,0,.18)`;
  box.innerHTML = `${QD.imgUrl ? `<div style="position:absolute;inset:0;background:#000;opacity:${QD.velo / 100}"></div>` : ''}
    <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:space-evenly;text-align:center;padding:${cm(base * 0.07)}px;box-sizing:border-box">
      <div style="font:700 ${cm(base * 0.045)}px Arial,sans-serif;letter-spacing:.2em;color:${QD.acento}">${esc(QD.marca)}</div>
      <div style="font:800 ${cm(base * 0.085)}px/1.15 Arial,sans-serif">${esc(QD.titulo)}</div>
      <div style="width:${cm(QD.q)}px;height:${cm(QD.q)}px;background:#fff;padding:${cm(QD.q * 0.04)}px;box-sizing:border-box;border-radius:4px">${qrSvg(enlaceResena(f)).replace('<svg ', '<svg style="width:100%;height:100%" ')}</div>
      <div style="font:400 ${cm(base * 0.042)}px/1.35 Arial,sans-serif;max-width:85%">${esc(QD.pie)}</div>
      <div style="font:700 ${cm(base * 0.04)}px Arial,sans-serif;opacity:.85">${esc(H.locs.get(f.local_id) || '')}</div></div>`;
}
async function qrPdf() {
  const { PDFDocument, StandardFonts, rgb } = await import('./vendor/pdf-lib.esm.min.js');
  const pdf = await PDFDocument.create(); pdf.setTitle('Carteles QR de reseñas');
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold), reg = await pdf.embedFont(StandardFonts.Helvetica);
  const PT = 72 / 2.54, SANG = 0.3 * PT;
  const col = (h) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
  let img = null;
  if (QD.img) { const b = new Uint8Array(await QD.img.arrayBuffer()); img = QD.img.type === 'image/png' ? await pdf.embedPng(b) : await pdf.embedJpg(b); }
  const sel = document.querySelector('[data-qd="loc"]');
  const lista = QD.salones === 'todos' || QR_F.length === 1 ? QR_F : QR_F.filter((f) => f.local_id === +(sel?.value || QR_F[0].local_id));
  const W = QD.w * PT, Hh = QD.h * PT, base = Math.min(W, Hh);
  // texto sin caracteres que Helvetica estándar no sabe pintar
  const t = (s) => String(s || '').replace(/[^\x20-\x7E\u00A0-\u00FF€]/g, '');
  const lineas = (txt, font, size, max) => { const out = []; let cur = ''; for (const w of t(txt).split(/\s+/)) { const p = cur ? cur + ' ' + w : w; if (font.widthOfTextAtSize(p, size) > max && cur) { out.push(cur); cur = w; } else cur = p; } if (cur) out.push(cur); return out; };
  for (const f of lista) {
    const pg = pdf.addPage([W + 2 * SANG, Hh + 2 * SANG]);
    pg.setTrimBox(SANG, SANG, W, Hh); pg.setBleedBox(0, 0, W + 2 * SANG, Hh + 2 * SANG);
    pg.drawRectangle({ x: 0, y: 0, width: W + 2 * SANG, height: Hh + 2 * SANG, color: col(QD.fondo) });
    if (img) {
      const s = Math.max((W + 2 * SANG) / img.width, (Hh + 2 * SANG) / img.height), iw = img.width * s, ih = img.height * s;
      pg.drawImage(img, { x: (W + 2 * SANG - iw) / 2, y: (Hh + 2 * SANG - ih) / 2, width: iw, height: ih });
      if (QD.velo > 0) pg.drawRectangle({ x: 0, y: 0, width: W + 2 * SANG, height: Hh + 2 * SANG, color: rgb(0, 0, 0), opacity: QD.velo / 100 });
    }
    const cx = SANG + W / 2, maxW = W * 0.84;
    const centro = (txt, font, size, y, color) => { const w = font.widthOfTextAtSize(txt, size); pg.drawText(txt, { x: cx - w / 2, y, size, font, color }); };
    // bloques de arriba abajo, repartidos como en la vista previa
    const q = QD.q * PT, sM = base * 0.045, sT = base * 0.085, sP = base * 0.042, sS = base * 0.04;
    const lT = lineas(QD.titulo, bold, sT, maxW), lP = lineas(QD.pie, reg, sP, maxW);
    const alturas = [QD.marca ? sM : 0, lT.length * sT * 1.15, q, lP.length * sP * 1.35, sS];
    const libre = Hh * 0.86 - alturas.reduce((a, b) => a + b, 0), hueco = Math.max(4, libre / 6);
    let y = SANG + Hh - Hh * 0.07 - hueco;
    if (QD.marca) { y -= sM; centro(t(QD.marca), bold, sM, y, col(QD.acento)); }
    y -= hueco; lT.forEach((l) => { y -= sT; centro(l, bold, sT, y, col(QD.tinta)); y -= sT * 0.15; });
    y -= hueco; y -= q;
    const qr = qrcode(0, 'M'); qr.addData(enlaceResena(f)); qr.make();
    const n = qr.getModuleCount(), pad = q * 0.04, mod = (q - 2 * pad) / n, x0 = cx - q / 2;
    pg.drawRectangle({ x: x0, y, width: q, height: q, color: rgb(1, 1, 1) });
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) pg.drawRectangle({ x: x0 + pad + c * mod, y: y + q - pad - (r + 1) * mod, width: mod + 0.05, height: mod + 0.05, color: rgb(0.07, 0.07, 0.07) });
    y -= hueco; lP.forEach((l) => { y -= sP; centro(l, reg, sP, y, col(QD.tinta)); y -= sP * 0.35; });
    y -= hueco; centro(t(H.locs.get(f.local_id) || ''), bold, sS, Math.max(SANG + Hh * 0.04, y - sS), col(QD.tinta));
  }
  const bytes = await pdf.save();
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  a.download = lista.length === 1 ? `cartel-resenas-${(H.locs.get(lista[0].local_id) || 'salon').replace(/[^\w]+/g, '-').toLowerCase()}.pdf` : 'carteles-resenas.pdf';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function bindQr(el) {
  el.querySelector('[data-qrprint]')?.addEventListener('click', () => { const p = el.querySelector('#grg-print'); p.style.display = 'block'; window.print(); p.style.display = 'none'; });
  const uno = () => { const u = el.querySelector('[data-qduno]'); if (u) u.style.display = QD.salones === 'todos' ? 'none' : ''; };
  el.querySelectorAll('[data-qd]').forEach((i) => i.addEventListener(i.type === 'file' || i.tagName === 'SELECT' ? 'change' : 'input', () => {
    const k = i.dataset.qd;
    if (k === 'img') { const f = i.files[0]; if (QD.imgUrl) URL.revokeObjectURL(QD.imgUrl); QD.img = f || null; QD.imgUrl = f ? URL.createObjectURL(f) : ''; }
    else if (k === 'tam') { QD.tam = i.value; const t = TAM[i.value]; if (t[1]) { QD.w = t[1]; QD.h = t[2]; QD.q = t[3]; ['w', 'h', 'q'].forEach((x) => { el.querySelector(`[data-qd="${x}"]`).value = QD[x]; }); } }
    else if (['w', 'h', 'q'].includes(k)) { QD[k] = num(i.value, QD[k]); QD.q = Math.min(QD.q, Math.min(QD.w, QD.h) * 0.8); if (k !== 'q') { QD.tam = 'otro'; el.querySelector('[data-qd="tam"]').value = 'otro'; } }
    else if (k === 'velo') QD.velo = Math.min(90, Math.max(0, +i.value || 0));
    else if (k !== 'loc') QD[k] = i.value;
    uno(); qrPrevia(el);
  }));
  el.querySelector('[data-qrpdf]')?.addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; try { await qrPdf(); } catch (er) { C.err(er); } b.disabled = false; });
  uno(); qrPrevia(el);
}

/* ===================== Ajustes ===================== */
export async function vAjustes() {
  const [{ data: R }, { data: T }, { data: G }] = await Promise.all([
    C.sb.from('google_reglas').select('*').eq('company_id', H.empresa()).maybeSingle(),
    C.sb.from('google_tonos').select('*').eq('company_id', H.empresa()),
    C.sb.from('google_gestores').select('*').eq('company_id', H.empresa()).order('email'),
  ]);
  const r = R || { auto_sin_texto: false, ia_con_texto: true, auto_con_texto: false, horas_auto: 2, negativas_a: 'marketing', am_publica: false, horas_recordar: 24, horas_escalar: 48 };
  const marcas = [...new Set([...H.locInfo.values()].filter((l) => l.estado === 'explotacion' && H.enAmbito(l.id)).map((l) => l.marca).filter(Boolean))].sort();
  const tono = (m) => (T || []).find((t) => t.marca === m) || {};
  const adm = H.isAdmin();
  return `<div class="grg-cols">
    <div class="card lado"><h3 style="margin-top:0">Reglas de respuesta</h3>
      <form class="grg-form" id="grg-reglas">
        <label class="gr-row" style="font-size:13px;color:inherit"><input type="checkbox" name="auto" ${r.auto_sin_texto ? 'checked' : ''} ${adm ? '' : 'disabled'}> 4 y 5★ sin texto: se responden solas con la frase de la marca (si la marca no tiene, un «¡Muchas gracias!» estándar)</label>
        <label class="gr-row" style="font-size:13px;color:inherit"><input type="checkbox" name="ia" ${r.ia_con_texto ? 'checked' : ''} ${adm ? '' : 'disabled'}> 4 y 5★ con texto: borrador de la IA listo para aprobar</label>
        <label class="gr-row" style="font-size:13px;color:inherit"><input type="checkbox" name="autoia" ${r.auto_con_texto ? 'checked' : ''} ${adm ? '' : 'disabled'}> 4 y 5★ con texto: publicar sola la respuesta de la IA pasadas
          <input class="input" type="number" min="0" max="72" name="hauto" value="${r.horas_auto ?? 2}" style="width:64px" ${adm ? '' : 'disabled'}> horas (mientras, puedes cambiarla en la bandeja)</label>
        <p class="muted" style="font-size:12px;margin:0">Las de 1 a 3★ nunca se contestan solas: abren un caso. Solo se contestan solas las de los últimos 14 días.</p>
        <label>Las de 1 a 3★ van primero a<select class="input" name="neg" ${adm ? '' : 'disabled'}><option value="marketing" ${r.negativas_a === 'marketing' ? 'selected' : ''}>Marketing (y marketing decide si se la pide al AM)</option><option value="am" ${r.negativas_a === 'am' ? 'selected' : ''}>Directamente al área manager del salón</option></select></label>
        <label class="gr-row" style="font-size:13px;color:inherit"><input type="checkbox" name="amp" ${r.am_publica ? 'checked' : ''} ${adm ? '' : 'disabled'}> Todos los área managers pueden publicar sin pasar por marketing</label>
        <div class="two"><label>Recordar al cabo de (h)<input class="input" type="number" min="1" name="hr" value="${r.horas_recordar}" ${adm ? '' : 'disabled'}></label><label>Avisar a dirección a las (h)<input class="input" type="number" min="1" name="he" value="${r.horas_escalar}" ${adm ? '' : 'disabled'}></label></div>
        ${adm ? '<button class="btn primary">Guardar reglas</button>' : ''}</form>
      ${adm ? `<h3>Cuenta a la que nos invitan los franquiciados</h3><p class="sub" style="margin-top:0">Sale en la guía para darnos de alta y en el acuerdo de gestión de la ficha. Es la cuenta de Google que administra las fichas.</p>
        <form class="gr-row" id="grg-alta"><input class="input" name="email" type="email" value="${esc(r.email_alta || '')}" placeholder="cuenta@empresa.com" style="flex:1;min-width:180px"><button class="btn sm">Guardar</button></form>` : ''}
      ${adm ? `<h3>Quién gestiona las reseñas</h3><p class="sub" style="margin-top:0">Marketing ve y gestiona toda la red. «AM que publica» puede publicar en sus salones sin pasar por marketing.</p>
        <div style="display:grid;gap:6px;font-size:13px">${(G || []).map((g) => `<div class="gr-row" style="justify-content:space-between"><span>${esc(g.email)} · ${g.rol === 'marketing' ? 'Marketing' : 'AM que publica'}</span><button class="btn sm ghost" data-gdel="${esc(g.email)}">Quitar</button></div>`).join('') || '<span class="muted">Nadie todavía: los casos te llegan a ti.</span>'}</div>
        <form class="gr-row" id="grg-gest" style="margin-top:8px"><input class="input" name="email" type="email" placeholder="correo@empresa.com" required style="flex:1;min-width:180px"><select class="input" name="rol"><option value="marketing">Marketing</option><option value="am_publica">AM que publica</option></select><button class="btn sm">Añadir</button></form>` : ''}
    </div>
    <div class="card"><h3 style="margin-top:0">Tono por marca</h3><p class="sub" style="margin-top:0">La IA escribe los borradores con estas instrucciones. En la firma, {salon} se cambia por el nombre del salón.</p>
      ${marcas.map((m) => { const t = tono(m); return `<form class="grg-form" data-tono="${esc(m)}" style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px"><b>${esc(m)}</b>
        <label>Cómo hablamos<textarea class="input" name="tono" rows="2" placeholder="Cercano, de tú, agradecido. Nunca ofrecer descuentos.">${esc(t.tono || '')}</textarea></label>
        <div class="two"><label>Firma<input class="input" name="firma" value="${esc(t.firma || '')}" placeholder="Equipo ${esc(m)} {salon}"></label><label>Respuesta a 4-5★ sin texto<input class="input" name="gracias" value="${esc(t.gracias || '')}" placeholder="¡Muchas gracias por tus estrellas! Te esperamos pronto."></label></div>
        <div class="gr-row" style="justify-content:flex-end"><button class="btn sm">Guardar ${esc(m)}</button></div></form>`; }).join('')}
    </div></div>`;
}
function bindAjustes(el, again) {
  const g = async (p, msg) => { const { error } = await C.sb.rpc('google_gestion_guardar', { p }); if (error) return C.err(error); C.toast(msg); again(); };
  const fr = el.querySelector('#grg-reglas');
  if (fr) fr.onsubmit = (e) => { e.preventDefault(); g({ tipo: 'reglas', auto_sin_texto: fr.auto.checked, ia_con_texto: fr.ia.checked || fr.autoia.checked, auto_con_texto: fr.autoia.checked, horas_auto: +fr.hauto.value, negativas_a: fr.neg.value, am_publica: fr.amp.checked, horas_recordar: +fr.hr.value, horas_escalar: +fr.he.value }, 'Reglas guardadas'); };
  el.querySelectorAll('form[data-tono]').forEach((f) => f.onsubmit = (e) => { e.preventDefault(); g({ tipo: 'tono', marca: f.dataset.tono, tono: f.tono.value, firma: f.firma.value, gracias: f.gracias.value }, 'Tono guardado'); });
  const fa = el.querySelector('#grg-alta');
  if (fa) fa.onsubmit = async (e) => { e.preventDefault(); const { error } = await C.sb.rpc('google_email_alta_guardar', { p_email: fa.email.value }); if (error) return C.err(error); C.toast('Cuenta guardada'); again(); };
  const fg = el.querySelector('#grg-gest');
  if (fg) fg.onsubmit = (e) => { e.preventDefault(); g({ tipo: 'gestor', email: fg.email.value, rol: fg.rol.value }, 'Añadido'); };
  el.querySelectorAll('[data-gdel]').forEach((b) => b.onclick = () => g({ tipo: 'gestor', email: b.dataset.gdel, borrar: true }, 'Quitado'));
}

/* ===================== entrada ===================== */
export async function vista(tab, h, P) {
  H = h; C = h.C; css();
  if (tab === 'casos') return vCasos(P);
  if (tab === 'bandeja') return vBandeja(P);
  if (tab === 'ficha') return vFicha(P);
  if (tab === 'fotos') return vFotos(P);
  if (tab === 'posts') return vPosts(P);
  if (tab === 'stats') return vStats(P);
  if (tab === 'qr') return vQr(P);
  if (tab === 'ajustes') return vAjustes(P);
  if (tab === 'temas') return AN.vTemas(h, P);
  if (tab === 'comp') return AN.vComp(h, P);
  return '';
}
export function bind(tab, el, again, P) {
  if (tab === 'casos') bindCasos(el, again);
  if (tab === 'bandeja') bindBandeja(el, again);
  if (tab === 'ficha') bindFicha(el, again, P);
  if (tab === 'fotos') bindFotos(el, again, P);
  if (tab === 'posts') bindPosts(el, again);
  if (tab === 'qr') bindQr(el);
  if (tab === 'ajustes') bindAjustes(el, again);
  if (tab === 'comp') AN.bindComp(el, again, P);
}
