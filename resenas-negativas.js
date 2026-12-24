/* Synqalia · Locations · Reseñas negativas por gestionar y respuestas automáticas (Jaime, 23/12/2026).
   · «Negativas por gestionar»: las de 1 a 3★ de mis salones. Fichas conectadas → su caso (se responde en la ficha del salón);
     fichas leídas por Places → «Lo he gestionado» con lo hablado, que queda en el Historial del local (google_negativa_gestionar).
   · «Respuestas automáticas»: lo que ha contestado la IA en las de 4-5★, para revisarlo y corregirlo en la ficha del salón.
   La estrella de la franja (estrella.js) cuenta lo mismo que la primera vista (rpc google_negativas). */

const EST = { nuevo: 'Nuevo', pedido: 'Pedido al AM', propuesta: 'Respuesta lista para publicar' };

export async function vNegativas(H, P) {
  const { C, esc, fecha, estrellas, enAmbito, nf } = H;
  const { data, error } = await C.sb.rpc('google_negativas');
  if (error) throw error;
  const items = (data?.items || []).filter((x) => enAmbito(+x.local_id));
  if (!items.length) return '<div class="card"><div class="empty">No hay reseñas negativas por gestionar en estos salones. ✓</div></div>';
  const card = (x) => {
    const cab = `<div class="gr-row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><span><a href="#" data-gr-local="${+x.local_id}" style="font-weight:700">${esc(x.salon || '')}</a> · ${estrellas(+x.estrellas)} · <span class="muted">${esc(x.autor || 'Anónimo')} · ${x.fecha ? esc(fecha(x.fecha)) : ''}</span></span>
      <span class="pill ${x.tipo === 'caso' && x.estado === 'propuesta' ? 'ok' : 'warn'}">${x.tipo === 'caso' ? esc(EST[x.estado] || x.estado) : 'Leída por Google Places'}</span></div>`;
    const txt = `<div style="white-space:pre-wrap">${esc(x.texto || '(sin texto)')}</div>`;
    const prop = x.propuesta ? `<div class="muted" style="font-size:13px"><b>Respuesta propuesta:</b> ${esc(x.propuesta)}</div>` : '';
    const acc = x.tipo === 'caso'
      ? `<div class="gr-row" style="gap:8px"><button class="btn sm primary" data-ng-abrir="${+x.local_id}">${x.estado === 'propuesta' ? 'Revisar y publicar' : 'Responder'}</button></div>`
      : `<div class="gr-row" style="gap:8px;flex-wrap:wrap"><button class="btn sm primary" data-ng-gest="${+x.local_id}" data-ng-clave="${esc(x.clave)}">Lo he gestionado</button>${x.uri ? `<a class="btn sm" href="${esc(x.uri)}" target="_blank" rel="noopener">Ver en Google</a>` : ''}
         <span class="muted" style="font-size:12px">Esta ficha no está conectada: no se puede responder desde Synqalia. Habla con el ${x.propio ? 'salón' : 'franquiciado'} y anota qué se ha hecho.</span></div>`;
    return `<div class="grg-case bad">${cab}${txt}${prop}${acc}</div>`;
  };
  return `<p class="muted" style="margin:0 0 10px">${nf(items.length)} reseñas de 1 a 3★ por gestionar. Las de fichas conectadas se responden desde la ficha del salón; las demás se dan por gestionadas cuando anotas lo hablado, que queda en el Historial del local.</p>${items.map(card).join('')}`;
}

export async function vAuto(H, P) {
  const { C, esc, fecha, estrellas, enAmbito, locs, nf } = H;
  const dias = +P.auDias || 30;
  const desde = new Date(Date.now() - dias * 864e5).toISOString();
  const { data, error } = await C.sb.from('google_resenas').select('id,local_id,estrellas,texto,autor,creada,respuesta,respuesta_at')
    .eq('publicada_por', 'synqalia (IA automática)').gte('respuesta_at', desde).order('respuesta_at', { ascending: false }).limit(500);
  if (error) throw error;
  const R = (data || []).filter((r) => enAmbito(+r.local_id));
  const sel = `<label class="muted" style="font-size:13px">Periodo <select class="input" data-ng-dias>${[[7, 'Últimos 7 días'], [30, 'Últimos 30 días'], [90, 'Últimos 90 días']].map(([k, t]) => `<option value="${k}" ${k === dias ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  const fila = (r) => `<div class="grg-case ok"><div class="gr-row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><span><a href="#" data-gr-local="${+r.local_id}" style="font-weight:700">${esc(locs.get(+r.local_id) || '')}</a> · ${estrellas(+r.estrellas)} · <span class="muted">${esc(r.autor || 'Anónimo')} · ${r.creada ? esc(fecha(r.creada)) : ''}</span></span>
      <span class="muted" style="font-size:12px">Contestada ${r.respuesta_at ? esc(fecha(r.respuesta_at)) : ''}</span></div>
    <div style="white-space:pre-wrap">${esc(r.texto || '(sin texto)')}</div>
    <div style="white-space:pre-wrap;border-left:3px solid #15803d;padding-left:10px"><b>Respuesta de la IA:</b> ${esc(r.respuesta || '')}</div>
    <div><button class="btn sm" data-ng-abrir="${+r.local_id}">Corregir en la ficha del salón</button></div></div>`;
  return `<div class="gr-row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px"><p class="muted" style="margin:0">${nf(R.length)} reseñas de 4-5★ contestadas por la IA. Si alguna no te gusta, ábrela en la ficha del salón y cámbiala: se cambia también en Google.</p>${sel}</div>
    ${R.map(fila).join('') || '<div class="card"><div class="empty">La IA no ha contestado ninguna reseña en este periodo.</div></div>'}`;
}

export function bind(el, again, H, abrir) {
  const { C, P } = H;
  el.querySelectorAll('[data-ng-abrir]').forEach((b) => b.onclick = () => abrir(b.dataset.ngAbrir, 'res'));
  el.querySelectorAll('[data-ng-dias]').forEach((s) => s.onchange = () => { P.auDias = +s.value; again(); });
  el.querySelectorAll('[data-ng-gest]').forEach((b) => b.onclick = async () => {
    const nota = prompt('¿Qué se ha hecho con esta reseña? (queda en el Historial del salón)');
    if (nota == null || !nota.trim()) return;
    b.disabled = true;
    const { error } = await C.sb.rpc('google_negativa_gestionar', { p_local: +b.dataset.ngGest, p_clave: b.dataset.ngClave, p_nota: nota.trim() });
    if (error) { b.disabled = false; return C.err(error); }
    C.toast('Anotado en el Historial del salón');
    try { window.dispatchEvent(new CustomEvent('sq-estrella')); } catch {}
    again();
  });
}
