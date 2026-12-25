/* Synqalia · Reseñas de Google por salón (20/12/2026)
   - Cada mañana la función «google-resenas» lee de Google la nota y las reseñas de cada salón (segundo plano).
     La IA de Synqalia lee cada reseña nueva: tono, temas y nombres del equipo (casados con la plantilla del salón).
   - Pantalla «Reseñas de Google» (Salones propios y Red): Salones, Alarmas, Reseñas, Equipo, Retos y Conexión (admin).
   - Pestaña «Google» en la ficha del local: nota, evolución, alarmas y últimas reseñas, con «Responder en Google».
   - Retos: «N reseñas positivas que te nombren = X €». Al cerrar, el premio pasa a la ficha del trabajador como incentivo.
   - Salones sin ficha conectada: la función busca su ficha en Google (Places API) y lee cada semana la nota, el número
     de reseñas y 5 reseñas destacadas («solo lectura»). Si el salón tiene ficha conectada, manda la conectada.
   Quién ve qué: el administrador toda la red; cada área manager sus salones (RLS con pyg_locales()) y, solo en el mapa, los demás
   salones de España sin poder abrirlos (rpc mapa_salones).
   Fase 2 (resenas-gestion.js, función google-gestion): Casos (1-3★: marketing → AM → publicar), Bandeja con respuesta en bloque,
   Ficha (datos, horario, festivos, cambios de Google), Fotos, Publicaciones, Estadísticas, QR y Ajustes. Marketing = google_gestores. */
import * as GG from './resenas-gestion.js?v=20261224sil';
import * as IF from './resenas-informe.js?v=20261222a4';
import * as FB from './franq-buscar.js?v=1';
import * as MP from './resenas-mapa.js?v=20261224fqc';
import * as NG from './resenas-negativas.js?v=20261224sil';
import * as VI from './resenas-visibilidad.js?v=20261224sil';
import * as WB from './resenas-web.js?v=20261224sil';

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const nf = (n, d = 0) => (n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' }));
const eur = (n) => (n == null || !isFinite(n) ? '—' : nf(n, Number(n) % 1 ? 2 : 0) + ' €');
const fecha = (d) => (d ? String(d).slice(8, 10) + '/' + String(d).slice(5, 7) + '/' + String(d).slice(0, 4) : '—');
const dia = (d) => d.toISOString().slice(0, 10);
const haceDias = (n) => dia(new Date(Date.now() - n * 864e5));
const estrellas = (n) => `<span class="gr-st" title="${n} estrellas">${'★'.repeat(n || 0)}<span class="off">${'★'.repeat(5 - (n || 0))}</span></span>`;
const TONO = { positivo: ['Positiva', 'ok'], neutro: ['Neutra', 'n'], negativo: ['Negativa', 'bad'] };

function css() {
  if (document.getElementById('gr-css')) return;
  const s = document.createElement('style'); s.id = 'gr-css';
  s.textContent = `
  .gr-st { color:#f5a400; letter-spacing:1px; white-space:nowrap; } .gr-st .off { color:var(--line); }
  .gr-k { display:grid; grid-template-columns:repeat(auto-fill,minmax(170px,1fr)); gap:10px; margin-bottom:10px; }
  .gr-k > div { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:9px 12px; }
  .gr-k .t { font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; }
  .gr-k .v { font-size:24px; font-weight:800; margin-top:4px; } .gr-k .s { font-size:12px; color:var(--muted); margin-top:3px; }
  .gr-tabs { display:flex; gap:4px; background:var(--soft); border:1px solid var(--line); border-radius:10px; padding:3px; width:max-content; max-width:100%; flex-wrap:wrap; margin-bottom:10px; }
  .gr-tabs button { border:0; background:none; padding:6px 12px; border-radius:8px; font:inherit; font-size:13.5px; cursor:pointer; color:var(--muted); }
  .gr-tabs button[aria-selected="true"] { background:var(--panel); color:var(--ink); font-weight:700; box-shadow:0 1px 2px rgba(0,0,0,.08); }
  .gr-wrap { overflow-x:auto; background:var(--panel); border:1px solid var(--line); border-radius:12px; }
  table.gr-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.gr-t th, table.gr-t td { padding:7px 10px; border-bottom:1px solid var(--line); text-align:right; white-space:nowrap; }
  table.gr-t th { font-size:11px; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); background:var(--soft); }
  table.gr-t .l { text-align:left; } table.gr-t tr[data-l] { cursor:pointer; } table.gr-t tr[data-l]:hover td { background:var(--soft); }
  .gr-tag { display:inline-block; font-size:12px; font-weight:700; padding:1px 8px; border-radius:999px; background:var(--soft); color:var(--muted); }
  .gr-tag.ok { background:#e6f4ea; color:#15803d; } .gr-tag.bad { background:#fdecea; color:#b91c1c; } .gr-tag.warn { background:#fff7ed; color:#b45309; }
  .gr-rev { border-top:1px solid var(--line); padding:12px 0; display:grid; gap:6px; } .gr-rev:first-child { border-top:0; }
  .gr-rev .m { display:flex; gap:8px; align-items:center; flex-wrap:wrap; font-size:12.5px; color:var(--muted); }
  .gr-rev .x { white-space:pre-wrap; } .gr-rev .rp { border-left:3px solid var(--line); padding-left:10px; color:var(--muted); font-size:13px; white-space:pre-wrap; }
  .gr-men { display:inline-flex; gap:4px; align-items:center; border:1px solid var(--line); border-radius:999px; padding:1px 4px 1px 9px; font-size:12px; background:var(--panel); }
  .gr-men button { border:0; background:none; cursor:pointer; font:inherit; font-size:12px; padding:2px 5px; border-radius:6px; color:var(--muted); } .gr-men button:hover { background:var(--soft); color:var(--ink); }
  .gr-men.confirmada { border-color:#86efac; } .gr-men.descartada { opacity:.5; text-decoration:line-through; }
  .gr-alarm { border-left:4px solid #b91c1c; }
  .gr-bar { height:8px; background:var(--soft); border-radius:4px; flex:1; min-width:60px; } .gr-bar i { display:block; height:100%; border-radius:4px; background:#15803d; }
  .gr-kc { cursor:pointer; } .gr-kc:hover { outline:2px solid var(--line); }
  .gr-row { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .gr-f { display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-bottom:8px; }
  .gr-f label { display:grid; gap:3px; font-size:11px; color:var(--muted); font-weight:700; text-transform:uppercase; }
  .gr-note { background:#fff7ed; border:1px solid #fed7aa; border-radius:12px; padding:9px 12px; font-size:13px; margin-bottom:10px; }
  .gr-spark { display:block; width:100%; height:60px; }
  .gr-avisos { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:10px; margin-bottom:10px; }
  .gr-aviso { display:grid; gap:2px; text-align:left; cursor:pointer; font:inherit; color:inherit; padding:12px 14px; margin:0; }
  .gr-aviso:hover:not(:disabled) { outline:2px solid var(--line); } .gr-aviso:disabled { cursor:default; opacity:.6; }
  .gr-aviso .t, .gr-cab .t { font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); font-weight:700; }
  .gr-aviso .v { font-size:26px; font-weight:800; } .gr-aviso .s { font-size:12px; color:var(--muted); }
  .gr-her { position:relative; }
  .gr-pop { position:absolute; right:0; top:calc(100% + 6px); z-index:30; width:min(540px, 88vw); background:var(--panel); border:1px solid var(--line); border-radius:14px; box-shadow:0 14px 40px rgba(13,27,51,.2); padding:12px; display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; }
  .gr-pop[hidden] { display:none; } .gr-pop b { display:block; font-size:12px; color:var(--muted); padding:0 8px 4px; } .gr-pop button { display:block; width:100%; text-align:left; border:0; background:none; font:inherit; font-size:13.5px; color:inherit; padding:7px 8px; border-radius:8px; cursor:pointer; } .gr-pop button:hover, .gr-pop [aria-current] { background:var(--accent-soft); color:var(--accent); }
  .gr-f.todos label { flex:1 1 120px; max-width:210px; min-width:0; } .gr-f.todos .input { width:100%; } .gr-f .input.on { border-color:var(--accent); background:var(--accent-soft); font-weight:700; }
  .gr-cab { display:flex; gap:18px; align-items:center; flex-wrap:wrap; margin:10px 0 12px; } .gr-cab .v { font-size:22px; font-weight:800; }
  `;
  document.head.appendChild(s);
}

async function fn(op, extra = {}, funcion = 'google-resenas') {
  const { data, error } = await C.sb.functions.invoke(funcion, { body: { op, ...extra } });
  if (error) { let m = error.message; try { const j = await error.context.json(); m = j.error || j.message || m; } catch {} throw new Error(m); } // «Ver como» responde con message
  if (data?.error) throw new Error(data.error);
  return data;
}
async function todas(q) {
  const out = []; for (let i = 0; ; i += 1000) { const { data, error } = await q().range(i, i + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) return out; }
}

/* ---------- modal para responder ---------- */
function responder(r, again) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal"><form class="box" style="max-width:560px"><h3>Responder en Google</h3>
    <p class="sub" style="margin:0;color:var(--muted)">${estrellas(r.estrellas)} ${esc(r.autor || 'Anónimo')}: «${esc(String(r.texto || '').slice(0, 300))}»</p>
    <label class="field"><span>Respuesta pública (la verá cualquiera en Google)</span><textarea class="input" name="t" rows="6" style="min-height:120px">${esc(r.respuesta || '')}</textarea></label>
    <div style="display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap">${r.respuesta ? '<button type="button" class="btn ghost" id="gr-del">Quitar respuesta</button>' : '<span></span>'}
    <span style="display:flex;gap:8px"><button type="button" class="btn" id="cx">Cancelar</button><button class="btn primary">Publicar en Google</button></span></div></form></div>`;
  const f = root.querySelector('form'); f.t.focus();
  const close = () => { root.innerHTML = ''; };
  root.querySelector('#cx').onclick = close;
  const enviar = async (texto) => { try { await fn('responder', { id: r.id, texto }); C.toast(texto ? 'Respuesta publicada en Google' : 'Respuesta quitada'); close(); again(); } catch (e) { C.err(e); } };
  f.onsubmit = (e) => { e.preventDefault(); const t = f.t.value.trim(); if (!t) return C.toast('Escribe la respuesta'); enviar(t); };
  const d = root.querySelector('#gr-del'); if (d) d.onclick = async () => { if (await C.confirmBox('Quitar respuesta', 'Se borra la respuesta pública en Google.')) enviar(''); };
}

/* ---------- una reseña ---------- */
function revHtml(r, men, locs, conLocal) {
  const t = TONO[r.tono];
  const ms = (men.get(r.id) || []);
  return `<div class="gr-rev"><div class="m">${estrellas(r.estrellas)}<span>${esc(r.autor || 'Anónimo')}</span><span>${fecha(r.creada)}</span>
    ${conLocal ? `<a data-loc="${r.local_id}" style="cursor:pointer">${esc(locs.get(r.local_id) || '')}</a>` : ''}
    ${t ? `<span class="gr-tag ${t[1]}">${t[0]}</span>` : '<span class="gr-tag">Sin leer por la IA</span>'}${(r.temas || []).map((x) => `<span class="gr-tag">${esc(x)}</span>`).join('')}
    ${r.borrada_at ? '<span class="gr-tag warn">Ya no está en Google</span>' : ''}</div>
    ${r.texto ? `<div class="x">${esc(r.texto)}</div>` : '<div class="muted" style="font-size:13px">Sin texto, solo estrellas.</div>'}
    ${ms.length ? `<div class="gr-row">${ms.map((m) => `<span class="gr-men ${m.estado}" title="${m.estado === 'sugerida' ? 'Sugerida por la IA: confírmala o descártala' : m.estado === 'confirmada' ? 'Confirmada' : 'Descartada'}">${esc(m.profesional || m.nombre)}${m.profesional && m.profesional !== m.nombre ? ` <span class="muted">(«${esc(m.nombre)}»)</span>` : ''} · ${m.puntos > 0 ? '+' : ''}${m.puntos}
      ${m.estado !== 'confirmada' ? `<button data-men="${m.id}" data-e="confirmada" title="Confirmar">✓</button>` : ''}${m.estado !== 'descartada' ? `<button data-men="${m.id}" data-e="descartada" title="Descartar">✕</button>` : `<button data-men="${m.id}" data-e="sugerida" title="Recuperar">↺</button>`}</span>`).join('')}</div>` : ''}
    ${r.respuesta ? `<div class="rp"><b>Respuesta del salón</b>${r.respuesta_estado && r.respuesta_estado !== 'APPROVED' ? ` · ${r.respuesta_estado === 'PENDING' ? 'pendiente de Google' : 'rechazada por Google'}` : ''}<br>${esc(r.respuesta)}</div>` : ''}
    ${r.borrada_at ? '' : `<div><button class="btn sm" data-resp="${r.id}">${r.respuesta ? 'Cambiar respuesta' : 'Responder en Google'}</button></div>`}</div>`;
}
function bindRevs(el, revs, again) {
  el.querySelectorAll('[data-resp]').forEach((b) => b.onclick = () => responder(revs.find((r) => r.id === +b.dataset.resp), again));
  el.querySelectorAll('[data-men]').forEach((b) => b.onclick = async () => {
    const { error } = await C.sb.rpc('google_mencion_marcar', { p: { id: +b.dataset.men, estado: b.dataset.e } });
    if (error) return C.err(error); again();
  });
  el.querySelectorAll('[data-loc]').forEach((a) => a.onclick = () => { C.S.lcTab = 'google'; location.hash = 'local-' + a.dataset.loc; });
}
async function menciones(ids) {
  const m = new Map(); if (!ids.length) return m;
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await C.sb.from('google_menciones').select('id,resena_id,nombre,profesional,prof_key,trabajador_id,estado,puntos').in('resena_id', ids.slice(i, i + 300));
    if (error) throw error;
    for (const x of data || []) { if (!m.has(x.resena_id)) m.set(x.resena_id, []); m.get(x.resena_id).push(x); }
  }
  return m;
}

/* ---------- evolución de la nota (línea) ---------- */
function spark(serie) {
  if (serie.length < 2) return '';
  const xs = serie.map((p) => +p.nota); const mn = Math.min(...xs) - 0.05, mx = Math.max(...xs) + 0.05;
  const pts = serie.map((p, i) => `${(i / (serie.length - 1)) * 100},${55 - ((+p.nota - mn) / (mx - mn || 1)) * 50}`).join(' ');
  return `<svg class="gr-spark" viewBox="0 0 100 60" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#1a73e8" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>
    <div class="gr-row muted" style="font-size:12px;justify-content:space-between"><span>${fecha(serie[0].dia)}: ${nf(serie[0].nota, 2)}</span><span>${fecha(serie.at(-1).dia)}: ${nf(serie.at(-1).nota, 2)}</span></div>`;
}

/* ---------- pestaña «Google» en la ficha del local ---------- */
export async function fichaGoogle(localId, ctx) {
  C = ctx || C; css();
  const [F, N, R, A, LO] = await Promise.all([
    C.sb.from('google_fichas').select('id,origen,titulo,maps_uri,nota,total,leida_at,resenas_places,place_id,busqueda,last_error').eq('company_id', EMPRESA()).eq('local_id', localId),
    C.sb.from('google_nota_dia').select('dia,nota,total').eq('company_id', EMPRESA()).eq('local_id', localId).gte('dia', haceDias(180)).order('dia'),
    C.sb.from('google_resenas').select('id,local_id,estrellas,texto,autor,creada,respuesta,respuesta_estado,tono,temas,borrada_at').eq('company_id', EMPRESA()).eq('local_id', localId).order('creada', { ascending: false }).limit(30),
    C.sb.from('google_alarmas').select('id,resena_id,motivo,estado,created_at').eq('company_id', EMPRESA()).eq('local_id', localId).eq('estado', 'abierta'),
    C.sb.from('locales').select('id,dni,propio,responsable_email').eq('company_id', EMPRESA()).eq('id', localId).maybeSingle(),
  ]);
  const f = (F.data || []).filter((x) => x.origen === 'gbp' || x.place_id).sort((a, b) => (a.origen === 'gbp' ? 0 : 1) - (b.origen === 'gbp' ? 0 : 1))[0];
  // franquicia: el mismo recuadro «Acordar la gestión de la ficha de Google» que en Locations (Jaime 22/12: hablando con el franquiciado desde su ficha)
  const l = LO.data, best = (F.data || []).reduce((a, x) => (!a || pesoF(x) > pesoF(a) ? x : a), null);
  const caja = l && !l.propio && (isAdmin() || String(l.responsable_email || '').toLowerCase() === String(C.S.me?.email || '').toLowerCase()) ? await gestionFranq(l, estF(best)) : '';
  // enlazar la ficha pegando el enlace de Google Maps (Jaime 22/12): el AM del salón si aún no tiene; corregirla, solo el administrador
  const mio = !!l && String(l.responsable_email || '').toLowerCase() === String(C.S.me?.email || '').toLowerCase();
  if (f && f.origen === 'places') return caja + fichaPlaces(f, N.data || []) + (isAdmin() ? `<details class="card" style="margin-top:12px"><summary style="cursor:pointer;font-weight:700">¿No es la ficha de este salón? Cambiarla</summary>${enlazarHtml(localId, true)}</details>` : '');
  if (!f) return `${caja}<div class="card"><h3>Enlazar su ficha de Google</h3>${isAdmin() || mio ? enlazarHtml(localId, false)
    : '<div class="empty">Este salón aún no tiene su ficha de Google enlazada. Puede enlazarla el área manager que lo lleva o un administrador.</div>'}</div>`;
  const revs = R.data || []; const men = await menciones(revs.map((r) => r.id));
  const serie = N.data || []; const n90 = serie.find((p) => p.dia >= haceDias(90));
  const ult30 = revs.filter((r) => r.creada >= haceDias(30));
  C.S.grFicha = { revs };
  return `${caja}<div class="gr-k">
      <div><div class="t">Nota en Google</div><div class="v">${nf(f.nota, 1)} ${estrellas(Math.round(f.nota || 0))}</div><div class="s">${nf(f.total)} reseñas${f.leida_at ? ' · leído ' + fecha(f.leida_at) : ''}</div></div>
      <div><div class="t">Hace 90 días</div><div class="v">${n90 ? nf(n90.nota, 1) : '—'}</div><div class="s">${n90 && f.nota != null ? (f.nota - n90.nota >= 0 ? '+' : '') + nf(f.nota - n90.nota, 2) : 'aún sin histórico'}</div></div>
      <div><div class="t">Últimos 30 días</div><div class="v">${ult30.length}</div><div class="s">${ult30.filter((r) => r.estrellas <= 2).length} negativas · ${ult30.filter((r) => !r.respuesta).length} sin responder</div></div>
    </div>
    ${(A.data || []).map((a) => `<div class="card gr-alarm" style="margin-bottom:8px"><b>Alarma abierta</b> · ${esc(a.motivo || '')}<div style="margin-top:8px"><button class="btn sm" data-alc="${a.id}" data-e="hablada">Hablado con la trabajadora</button> <button class="btn sm ghost" data-alc="${a.id}" data-e="descartada">Descartar</button></div></div>`).join('')}
    ${serie.length > 1 ? `<div class="card" style="margin-bottom:8px"><h3>Evolución de la nota</h3>${spark(serie)}</div>` : ''}
    <div class="card"><h3>Últimas reseñas</h3>${f.maps_uri ? `<p class="sub"><a href="${esc(f.maps_uri)}" target="_blank" rel="noopener">Ver la ficha en Google Maps</a></p>` : ''}
    ${revs.map((r) => revHtml(r, men, new Map(), false)).join('') || '<div class="empty">Sin reseñas.</div>'}</div>`;
}
function enlazarHtml(localId, cambiar) {
  return `<p class="sub" style="margin-top:6px">${cambiar ? 'Pega el enlace correcto de Google Maps.' : 'Busca el salón en Google Maps, copia el enlace (Compartir › Copiar enlace, o la dirección del navegador) y pégalo aquí.'} También vale escribir el nombre y la ciudad.</p>
    <div class="gr-row" style="flex-wrap:wrap"><input class="input" data-enlq="${localId}" placeholder="https://maps.app.goo.gl/…  o  nombre del salón y ciudad" style="min-width:320px;flex:1"><button class="btn sm primary" data-enlb="${localId}">Buscar</button></div>
    <div data-enlr="${localId}" style="margin-top:10px"></div>`;
}
function bindEnlazar(el, again) {
  el.querySelectorAll('[data-enlb]').forEach((b) => b.onclick = async () => {
    const id = +b.dataset.enlb, q = el.querySelector(`[data-enlq="${id}"]`), out = el.querySelector(`[data-enlr="${id}"]`);
    if (!q.value.trim()) return C.toast('Pega el enlace de Google Maps');
    b.disabled = true; b.textContent = 'Buscando…';
    try {
      const r = await fn('enlazar_buscar', { local_id: id, texto: q.value.trim() }, 'google-places');
      out.innerHTML = `<div style="display:grid;gap:8px">${r.candidatos.map((c) => `<div class="gr-row" style="justify-content:space-between;border:1px solid var(--line,#e5e7eb);border-radius:10px;padding:8px 10px">
        <div><b>${esc(c.nombre)}</b><div class="muted" style="font-size:12.5px">${esc(c.direccion)}${c.maps_uri ? ` · <a href="${esc(c.maps_uri)}" target="_blank" rel="noopener">ver en Maps</a>` : ''}</div></div>
        <button class="btn sm primary" data-enlok="${esc(c.place_id)}">Es esta, enlazar</button></div>`).join('')}</div>`;
      out.querySelectorAll('[data-enlok]').forEach((k) => k.onclick = async () => {
        k.disabled = true;
        try { const x = await fn('enlazar', { local_id: id, place_id: k.dataset.enlok }, 'google-places'); C.toast(x.leida?.nota != null ? `Enlazada: ${nf(x.leida.nota, 1)} con ${nf(x.leida.total)} reseñas` : 'Enlazada'); again(); }
        catch (e) { C.err(e); k.disabled = false; } });
    } catch (e) { C.err(e); }
    b.disabled = false; b.textContent = 'Buscar';
  });
}
// salón sin ficha conectada: lo que da Google Maps a cualquiera (nota, nº de reseñas y 5 reseñas destacadas)
function fichaPlaces(f, serie) {
  const rs = f.resenas_places || [];
  C.S.grFicha = { revs: [] };
  return `<div class="gr-note">Ficha de Google no conectada: Silaquia la lee cada semana como la ve cualquier cliente en Google Maps (nota, número de reseñas y 5 reseñas destacadas). Para ver todas las reseñas, responderlas y contar menciones del equipo hay que conectar la cuenta que administra la ficha.</div>
    <div class="gr-k">
      <div><div class="t">Nota en Google</div><div class="v">${nf(f.nota, 1)} ${estrellas(Math.round(f.nota || 0))}</div><div class="s">${nf(f.total)} reseñas${f.leida_at ? ' · leído ' + fecha(f.leida_at) : ' · pendiente de leer'}</div></div>
      <div><div class="t">Hace un mes</div><div class="v">${serie.length > 1 ? nf(serie[0].nota, 1) : '—'}</div><div class="s">${serie.length > 1 && f.nota != null ? (f.nota - serie[0].nota >= 0 ? '+' : '') + nf(f.nota - serie[0].nota, 2) + ' · ' + (f.total - serie[0].total >= 0 ? '+' : '') + nf(f.total - serie[0].total) + ' reseñas' : 'aún sin histórico'}</div></div>
    </div>
    <div class="card"><h3>Reseñas destacadas en Google</h3>${f.maps_uri ? `<p class="sub"><a href="${esc(f.maps_uri)}" target="_blank" rel="noopener">Ver la ficha en Google Maps</a></p>` : ''}
    ${rs.map((r) => `<div class="gr-rev"><div class="m">${estrellas(r.estrellas || 0)}<span>${r.autor_uri ? `<a href="${esc(r.autor_uri)}" target="_blank" rel="noopener">${esc(r.autor || 'Anónimo')}</a>` : esc(r.autor || 'Anónimo')}</span><span>${esc(r.hace || fecha(r.fecha))}</span></div>
      ${r.texto ? `<div class="x">${esc(r.texto)}</div>` : '<div class="muted" style="font-size:13px">Sin texto, solo estrellas.</div>'}</div>`).join('') || '<div class="empty">Sin reseñas todavía.</div>'}
    <p class="muted" style="font-size:11px;margin:8px 0 0">Datos de Google Maps.</p></div>`;
}
export function bindFichaGoogle(el, localId, ctx, again) {
  C = ctx || C;
  bindRevs(el, C.S.grFicha?.revs || [], again);
  bindAlarmas(el, again);
  bindEnlazar(el, again);
  IF.init({ C, fn, empresa: EMPRESA }); IF.bind(el);
}
function bindAlarmas(el, again) {
  el.querySelectorAll('[data-alc]').forEach((b) => b.onclick = async () => {
    let nota = '';
    if (b.dataset.e !== 'abierta') { nota = await C.ask(b.dataset.e === 'hablada' ? 'Hablado con la trabajadora' : 'Descartar alarma', 'Nota (qué se habló o por qué se descarta)', ''); if (nota == null) return; }
    const { error } = await C.sb.rpc('google_alarma_cerrar', { p_id: +b.dataset.alc, p_estado: b.dataset.e, p_nota: nota });
    if (error) return C.err(error); C.toast('Alarma actualizada'); again();
  });
}

/* ---------- pantalla «Reseñas de Google» ----------
   Navegación (22/12, Jaime: «salón por salón»):
   · Entrada = lista de salones con filtros (Tipo, Marca, Lo lleva, Ficha, Nota) y 4 avisos que cuentan solo lo filtrado.
   · Pulsar un salón = su ficha de Google, con pestañas: Reseñas, Horario y datos, Fotos, Publicaciones, Estadísticas y QR.
   · Los avisos y «Acciones en bloque» abren la vista de toda la zona filtrada (casos, sin responder, festivos…).
   · Equipo y Retos son vistas de red; Ajustes y Conexión, tras el engranaje. Los salones cerrados no aparecen nunca. */
const ZONA = { negativas: 'Reseñas negativas por gestionar (1 a 3★)', auto: 'Respuestas automáticas de la IA (4-5★)', bandeja: 'Reseñas sin responder', casos: 'Casos abiertos (1 a 3★)', cambios: 'Cambios que ha hecho Google', fotos: 'Fotos de las fichas',
  festivos: 'Festivos en bloque', posts: 'Publicaciones', stats: 'Estadísticas', temas: 'Temas de las reseñas', comp: 'Competencia cercana', ia: 'Visibilidad en IA', web: 'Web: visitas y reservas', qr: 'Carteles QR', equipo: 'Equipo: menciones en reseñas', retos: 'Retos', ajustes: 'Ajustes', conexion: 'Conexión con Google' };
const PESTANAS = { res: 'Reseñas', hor: 'Horario y datos', fot: 'Fotos', pub: 'Publicaciones', est: 'Estadísticas', tem: 'Temas', com: 'Competencia', qr: 'QR' };
const pesoF = (x) => (x.origen === 'gbp' ? (gbpMal(x) ? 1.5 : 3) : x.place_id ? 2 : 1);
const estF = (f) => (!f ? 'nob' : f.origen === 'gbp' ? (gbpMal(f) ? 'sinp' : 'con') : f.place_id ? 'lec' : f.busqueda === 'descartada' ? 'sin' : 'eleg');

export async function render(el, sid, ctx) {
  C = ctx || C; css(); GG.css();
  const P = (C.S.grF ||= { v: '' });
  if (P.v == null) P.v = '';
  if (!P.sVista) { try { P.sVista = localStorage.getItem('sq-loc-vista') || 'lista'; } catch { P.sVista = 'lista'; } }
  const qs = new URLSearchParams(location.search).get('gr');
  try { const pv = sessionStorage.getItem('sq-loc-v'); if (pv) { sessionStorage.removeItem('sq-loc-v'); if (ZONA[pv]) P.v = pv; } } catch {} // la estrella de la franja abre «Negativas por gestionar»
  if (qs) { P.v = 'conexion'; C.toast(qs === 'ok' ? 'Cuenta de Google conectada. Pulsa «Traer fichas de Google».' : qs); history.replaceState(null, '', location.pathname + location.search.replace(/([?&])gr=[^&]*&?/, '$1').replace(/[?&]$/, '') + location.hash); }
  const qw = new URLSearchParams(location.search).get('gw'); // vuelta de Google al conectar Analytics
  if (qw) { P.v = 'web'; C.toast(qw === 'ok' ? 'Google Analytics conectado' : qw); history.replaceState(null, '', location.pathname + location.search.replace(/([?&])gw=[^&]*&?/, '$1').replace(/[?&]$/, '') + location.hash); }
  C.S.grSub2 = ''; const turno = (C.S.grTurno = (C.S.grTurno || 0) + 1);
  C.espera(el, `<div class="page">${C.headHtml('Locations', 'Cargando…')}</div>`);
  const again = () => render(el, sid, C);
  C.S.grMapa = null;
  let body = '', gestor = isAdmin(), amPublica = isAdmin(), L = [];
  try {
    const [{ data: L0 }, eg, rg, mg, fq] = await Promise.all([
      C.sb.from('locales').select('id,dni,nombre,marca,propio,responsable,responsable_email,estado,ciudad,franquiciado,provincia,pais,es_salon').eq('company_id', EMPRESA()).limit(5000),
      isAdmin() ? Promise.resolve({ data: true }) : C.sb.rpc('google_es_gestor'),
      C.sb.from('google_reglas').select('am_publica').eq('company_id', EMPRESA()).maybeSingle(),
      C.sb.from('google_gestores').select('rol').eq('company_id', EMPRESA()).eq('email', String(C.S.me?.email || '').toLowerCase()),
      FB.nombres(C, EMPRESA()),
    ]);
    L = L0 || [];
    gestor = isAdmin() || eg.data === true;
    if (gestor && !isAdmin()) { const { data: GL, error: eL } = await C.sb.rpc('google_locales'); if (eL) throw eL; L = GL || []; }
    amPublica = gestor || !!rg.data?.am_publica || (mg.data || []).some((x) => x.rol === 'am_publica');
    if ((P.v === 'ajustes' && !gestor) || (P.v === 'conexion' && !isAdmin()) || (['festivos', 'posts', 'cambios', 'ia', 'web'].includes(P.v) && !gestor)) P.v = '';
    L.forEach((l) => { l.fq = fq.get(l.id) || ''; }); // persona y empresa franquiciada, para buscar
    const locs = new Map(L.map((l) => [l.id, l.nombre]));
    const locInfo = new Map(L.map((l) => [l.id, l]));
    // cada área manager solo ve sus salones (propios o franquiciados); el admin y marketing, todos. Nunca los cerrados.
    let mios = null;
    if (!gestor) { const { data: M, error: eM } = await C.sb.rpc('pyg_locales'); if (eM) throw eM; mios = new Set((M || []).map((x) => +(x?.pyg_locales ?? x))); }
    const enAmbito0 = (id) => { const l = locInfo.get(id); if (!l || l.es_salon === false || l.estado !== 'explotacion' || (mios && !mios.has(id))) return false; return sid === 'propios' ? !!l.propio : sid === 'franquicias' ? !l.propio : true; };
    // filtros de la lista (zona): Tipo, Marca, Lo lleva y Buscar
    const enZona = (id) => { if (!enAmbito0(id)) return false; const l = locInfo.get(id);
      return (!P.sTipo || (P.sTipo === 'propio') === !!l.propio) && (!P.sMarca || l.marca === P.sMarca) && (!P.sAm || l.responsable === P.sAm) && (!P.sFr || l.franquiciado === P.sFr) && (!P.sZo || !P.zoDe || P.zoDe.get(id) === P.sZo) && FB.casa(P.sQ, [l.dni, l.nombre, l.ciudad, P.zoDe?.get(id), l.marca, l.responsable, l.franquiciado, l.fq]); };
    const enAmbito = P.v === 'salon' ? (id) => id === +P.loc && enAmbito0(id) : P.v && !['retos', 'ajustes', 'conexion', 'ia', 'web'].includes(P.v) ? enZona : enAmbito0;
    C.S.grH = { C, locs, locInfo, enAmbito, gestor, amPublica, puede: (id) => gestor || !!(mios && mios.has(+id)), isAdmin, empresa: EMPRESA, esc, nf, fecha, estrellas, haceDias, menciones, revHtml, todas, fn, P };
    if (P.v === '') body = await vSalones(locInfo, enAmbito0, P, gestor, mios);
    else if (P.v === 'salon') body = await vSalon(P, locInfo, enAmbito0, gestor);
    else {
      let z = '';
      if (P.v === 'equipo') z = await vEquipo(locs, enAmbito, P);
      else if (P.v === 'retos') z = await vRetos(locs, P, L);
      else if (P.v === 'conexion') z = await vConexion(L);
      else if (P.v === 'negativas') z = await NG.vNegativas(C.S.grH, P);
      else if (P.v === 'auto') z = await NG.vAuto(C.S.grH, P);
      else if (P.v === 'ia') z = await VI.vVisibilidad(C.S.grH, P);
      else if (P.v === 'web') z = await WB.vWeb(C.S.grH, P);
      else z = await GG.vista(P.v === 'cambios' || P.v === 'festivos' ? 'ficha' : P.v, C.S.grH, P);
      body = cabZona(P, gestor) + z;
    }
  } catch (e) { body = `<div class="card"><div class="empty">${esc(e.message || e)}</div></div>`; }
  if (turno !== C.S.grTurno || !el.isConnected) return; // ya se ha pulsado otra opción
  el.innerHTML = `<div class="page">${C.headHtml(P.v === 'salon' ? L.find((x) => x.id === +P.loc)?.nombre || '' : '', 'La presencia de cada salón en Google: reseñas, ficha, publicaciones y competencia. Se lee de Google cada mañana.')}
    ${barra(P, gestor)}${C.S.grSub2 || ''}
    ${body}</div>`;
  C.bindMenu?.(el);
  bindBarra(el, P, again);
  const abrir = (id, tab) => { P.v = 'salon'; P.loc = +id; P.stab = tab || 'res'; P.bdLoc = ''; P.caEst = 'abiertos'; P.bdEst = 'sin'; again(); };
  el.querySelectorAll('[data-grv]').forEach((b) => b.onclick = () => { P.v = b.dataset.grv; P.bdLoc = ''; if (P.v === 'bandeja') { P.bdEst = 'sin'; P.bdDias = 30; } if (P.v === 'casos') P.caEst = 'abiertos'; again(); });
  el.querySelectorAll('[data-gr-volver]').forEach((b) => b.onclick = (e) => { e.preventDefault(); P.v = ''; again(); });
  if (P.v === 'negativas' || P.v === 'auto') NG.bind(el, again, C.S.grH, abrir);
  el.querySelectorAll('[data-grst]').forEach((b) => b.onclick = () => { P.stab = b.dataset.grst; again(); });
  el.querySelectorAll('tr[data-l], span[data-l]').forEach((r) => r.onclick = () => abrir(r.dataset.l, r.dataset.tab));
  el.querySelectorAll('[data-gr-local]').forEach((a) => a.onclick = (e) => { e.preventDefault(); C.S.lcTab = 'google'; C.S.lcBack = 'resenas-' + sid; C.S.lcBackTxt = 'Locations'; location.hash = 'local-' + a.dataset.grLocal; });
  el.querySelectorAll('[data-grd]').forEach((s) => s.onchange = () => { P[s.dataset.grd] = s.value; again(); });
  el.querySelector('[data-gr-falta]')?.addEventListener('click', (e) => { e.preventDefault(); P.sEst = 'falta'; again(); });
  el.querySelector('[data-gr-limpia]')?.addEventListener('click', () => { MP.LIMPIA.forEach((k) => { P[k] = ''; }); again(); });
  el.querySelectorAll('[data-gr-conx]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); P.v = 'conexion'; again(); });
  if (P.v === '' && C.S.grMapa) MP.montar(el, C.S.grMapa, P, { sb: C.sb, toast: C.toast, abrir, ficha: (id) => { C.S.lcBack = 'resenas-' + sid; C.S.lcBackTxt = 'Locations'; location.hash = 'local-' + id; } }).catch((e) => C.err(e));
  bindRevs(el, C.S.grRevs || [], again);
  bindAlarmas(el, again);
  if (P.v === 'retos') bindRetos(el, again);
  if (P.v === 'ia') VI.bindVisibilidad(el, again, P);
  if (P.v === 'web') WB.bindWeb(el, again, P);
  if (P.v === 'conexion') bindConexion(el, again, L_cache);
  const cxq = el.querySelector('#gr-cxq');
  if (cxq) cxq.oninput = () => { const q = cxq.value.trim().toLowerCase(); el.querySelectorAll('.gr-t tbody tr').forEach((tr) => { const t = [...tr.cells].slice(0, 2).map((c) => c.textContent).join(' ').toLowerCase(); tr.style.display = !q || t.includes(q) ? '' : 'none'; }); };
  IF.init({ C, fn, empresa: EMPRESA }); IF.bind(el);
  if (P.v === 'salon') {
    const t = C.S.grSalonBind || [];
    t.forEach((k) => (k === 'google' ? bindFichaGoogle(el, +P.loc, C, again) : GG.bind(k, el, again, P)));
  } else if (P.v && !['equipo', 'retos', 'conexion', 'ia', 'web'].includes(P.v)) GG.bind(P.v === 'cambios' || P.v === 'festivos' ? 'ficha' : P.v, el, again, P);
}
let L_cache = [];

// barra de Locations: Lista | Mapa y todo lo demás en «Herramientas» (Jaime 22/12: optimizar el menú)
const HERR = [['Trabajar en bloque', [['negativas', 'Negativas por gestionar'], ['bandeja', 'Responder reseñas'], ['festivos', 'Festivos y horarios', 1], ['posts', 'Publicar en varios salones', 1], ['fotos', 'Fotos de las fichas', 1]]],
  ['Analizar', [['auto', 'Respuestas automáticas'], ['stats', 'Estadísticas'], ['temas', 'Temas de las reseñas'], ['comp', 'Competencia cercana'], ['ia', 'Visibilidad en IA', 1], ['web', 'Web (Google Analytics)', 1], ['qr', 'Carteles QR']]],
  ['Equipo y ajustes', [['equipo', 'Menciones al equipo'], ['retos', 'Retos'], ['ajustes', 'Ajustes', 1], ['conexion', 'Conexión con Google', 2]]]];
function barra(P, gestor) {
  const ve = (n) => !n || (n === 1 ? gestor : isAdmin()), mapa = P.v === '' && P.sVista !== 'lista', lista = P.v === '' && !mapa;
  return `<div class="gr-row gr-barra"><div class="gr-tabs" role="tablist"><button data-gr-vista="lista" aria-pressed="${lista}" aria-selected="${lista}">Lista</button><button data-gr-vista="mapa" aria-pressed="${mapa}" aria-selected="${mapa}">Mapa</button></div><span style="flex:1"></span>
    <div class="gr-her"><button class="btn sm" data-gr-her aria-expanded="false">Herramientas ▾</button><div class="gr-pop" hidden>${HERR.map(([t, a]) => { const x = a.filter((o) => ve(o[2])); return x.length ? `<div><b>${t}</b>${x.map(([k, n]) => `<button data-grv="${k}" ${P.v === k ? 'aria-current="true"' : ''}>${n}</button>`).join('')}</div>` : ''; }).join('')}</div></div></div>`;
}
let cierraPop = null;
function bindBarra(el, P, again) {
  el.querySelectorAll('[data-gr-vista]').forEach((b) => b.onclick = () => { P.v = ''; P.sVista = b.dataset.grVista; try { localStorage.setItem('sq-loc-vista', P.sVista); } catch {} again(); });
  const b = el.querySelector('[data-gr-her]'), pop = el.querySelector('.gr-pop'); if (!b) return;
  const pon = (v) => { pop.hidden = !v; b.setAttribute('aria-expanded', v); };
  b.onclick = (e) => { e.stopPropagation(); pon(pop.hidden); };
  if (cierraPop) { document.removeEventListener('click', cierraPop); document.removeEventListener('keydown', cierraPop); }
  cierraPop = (e) => { if (e.type === 'click' ? !pop.contains(e.target) : e.key === 'Escape') pon(false); };
  document.addEventListener('click', cierraPop); document.addEventListener('keydown', cierraPop);
}

// cabecera de las vistas de zona: volver, título y a qué salones afecta el filtro
function cabZona(P, gestor) {
  const red = ['retos', 'ajustes', 'conexion', 'ia', 'web'].includes(P.v);
  const f = [P.sTipo === 'propio' ? 'Propios' : P.sTipo === 'franq' ? 'Franquicias' : '', P.sMarca, P.sAm, P.sFr, P.sZo, P.sQ ? '«' + P.sQ + '»' : ''].filter(Boolean);
  const sub = P.v === 'ajustes' || P.v === 'conexion' ? (isAdmin() ? `<div class="gr-tabs" role="tablist" style="margin:8px 0 0"><button data-grv="ajustes" aria-selected="${P.v === 'ajustes'}">Ajustes</button><button data-grv="conexion" aria-selected="${P.v === 'conexion'}">Conexión con Google</button></div>` : '') : '';
  return `<div style="margin-bottom:8px"><a href="#" data-gr-volver style="font-weight:700;text-decoration:none">← Volver a salones</a>
    <h3 style="margin:8px 0 0">${esc(ZONA[P.v] || '')}</h3>${red ? '' : `<div class="muted" style="font-size:12.5px">${f.length ? 'Solo los salones del filtro: ' + esc(f.join(' · ')) : 'Todos tus salones abiertos'}</div>`}${sub}</div>`;
}

// ficha conectada (Business Profile) a la que Google no da permiso: está en la cuenta pero sin verificar o sin ser administrador
const gbpMal = (f) => f.origen === 'gbp' && !!f.last_error && /403|permission|permiso/i.test(f.last_error);

/* ---------- lista de salones (entrada) ---------- */
async function vSalones(locInfo, enAmbito0, P, gestor, mios) {
  const enMapa = P.sVista === 'mapa';
  // en el mapa, el área manager ve juntos todos sus salones, propios y franquiciados, aunque entre desde un solo grupo
  const enAmbito = enMapa && mios ? (id) => mios.has(id) && locInfo.get(id)?.estado === 'explotacion' && locInfo.get(id).es_salon !== false : enAmbito0;
  const si = (f) => (enMapa ? Promise.resolve([]) : todas(f)); // el mapa solo necesita el estado de la ficha
  const [F, N, R, K, CA, FO] = await Promise.all([
    todas(() => C.sb.from('google_fichas').select('id,local_id,origen,place_id,nota,total,leida_at,busqueda,last_error,titulo,gstat:datos->openInfo->>status').eq('company_id', EMPRESA()).not('local_id', 'is', null)),
    si(() => C.sb.from('google_nota_dia').select('local_id,dia,nota').eq('company_id', EMPRESA()).gte('dia', haceDias(92)).lte('dia', haceDias(88))),
    si(() => C.sb.from('google_resenas').select('local_id,respuesta').eq('company_id', EMPRESA()).gte('creada', haceDias(30)).is('borrada_at', null).is('respuesta', null)),
    si(() => C.sb.from('google_casos').select('local_id').eq('company_id', EMPRESA()).in('estado', ['nuevo', 'pedido', 'propuesta'])),
    si(() => C.sb.from('google_cambios').select('local_id').eq('company_id', EMPRESA()).eq('estado', 'pendiente')),
    si(() => C.sb.from('google_fotos').select('local_id,categoria,creada').eq('company_id', EMPRESA()).eq('origen', 'propia')),
  ]);
  const porLocal = new Map();
  for (const f of F) { if (!enAmbito(f.local_id)) continue; const y = porLocal.get(f.local_id); if (!y || pesoF(f) > pesoF(y)) porLocal.set(f.local_id, f); }
  const cuenta = (arr) => { const m = new Map(); arr.forEach((x) => m.set(x.local_id, (m.get(x.local_id) || 0) + 1)); return m; };
  const nSin = cuenta(R), nCas = cuenta(K), nCam = cuenta(CA);
  const fotosMal = (id) => { const x = FO.filter((m) => m.local_id === id); const ult = x.map((m) => m.creada).sort().pop();
    return x.length < 10 || !x.some((m) => m.categoria === 'COVER') || !ult || Date.now() - Date.parse(ult) > 90 * 864e5; };
  const n90 = new Map(); N.forEach((p) => n90.set(p.local_id, p.nota));
  const ESTADO = { con: 'Administrada', sinp: 'Conectada sin permiso', lec: 'Solo lectura', eleg: 'Por elegir', sin: 'Sin ficha en Google', nob: 'Sin buscar aún' };
  const all = [...locInfo.values()].filter((l) => enAmbito(l.id)).map((l) => {
    const f = porLocal.get(l.id), est = estF(f), con = est === 'con';
    return { id: l.id, dni: l.dni || '', nombre: l.nombre || '', marca: l.marca || '', am: l.responsable || '', ciudad: l.ciudad || '', tipo: l.propio ? 'propio' : 'franq', est, con, fr: l.franquiciado || '', fq: l.fq || '', provincia: l.provincia || '', pais: l.pais || '',
      g: f?.gstat || '', nota: f?.nota ?? null, total: f?.total ?? null, d90: f?.nota != null && n90.has(l.id) ? f.nota - n90.get(l.id) : null,
      sin: con ? nSin.get(l.id) || 0 : null, casos: con ? nCas.get(l.id) || 0 : null, cam: con ? nCam.get(l.id) || 0 : 0, fot: con && fotosMal(l.id) };
  });
  if (!all.length) return `<div class="card"><div class="empty">No hay salones abiertos en este ámbito.</div></div>`;
  await MP.situar(all, C.sb, EMPRESA(), todas);
  P.zoDe = new Map(all.map((r) => [r.id, r.zona]));
  if (enMapa && mios) { all.forEach((r) => { r.fuera = !enAmbito0(r.id); }); all.push(...await MP.ajenos(C.sb, all)); }
  if (enMapa) { C.S.grMapa = all; return '<div class="gr-f todos" data-gr-filtros></div><div data-gr-mapa></div>'; }
  const est = P.sEst || '', nota = P.sNota || '';
  const base = all.filter((r) => MP.pasa(r, P, 'sEst'));
  const rows = base.filter((r) => (!est || (est === 'falta' ? !['con', 'lec'].includes(r.est) : r.est === est))
    && (!nota || (r.nota != null && (nota === 'b4' ? r.nota < 4 : nota === '4a45' ? r.nota >= 4 && r.nota < 4.5 : r.nota >= 4.5))))
    .sort((a, b) => (b.con - a.con) || (b.sin || 0) + (b.casos || 0) - (a.sin || 0) - (a.casos || 0) || a.nombre.localeCompare(b.nombre));
  const adm = base.filter((r) => r.con);
  const conNota = base.filter((r) => r.nota != null);
  const media = conNota.length ? conNota.reduce((s, r) => s + r.nota * (r.total || 1), 0) / conNota.reduce((s, r) => s + (r.total || 1), 0) : null;
  const suma = (k) => adm.reduce((s, r) => s + (+r[k] || 0), 0);
  const aviso = (v, t, n, s) => `<button class="card gr-aviso" data-grv="${v}" ${adm.length ? '' : 'disabled'}><span class="t">${t}</span><span class="v" style="color:${n ? '#c2410c' : 'inherit'}">${nf(n)}</span><span class="s">${s}</span></button>`;
  const falta = base.filter((r) => !['con', 'lec'].includes(r.est)).length;
  const fNota = `<label>Nota<select class="input ${nota ? 'on' : ''}" data-grd="sNota">${[['', 'Todas'], ['b4', 'Menos de 4'], ['4a45', 'De 4 a 4,4'], ['45', '4,5 o más']].map(([k, t]) => `<option value="${k}" ${k === nota ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  return `<div class="gr-f todos">${MP.filtrosHtml(all, P, fNota)}</div>
    <div class="gr-avisos">
      ${aviso('bandeja', 'Sin responder', suma('sin'), `últimos 30 días · ${nf(adm.filter((r) => r.sin).length)} salones`)}
      ${aviso('casos', 'Casos abiertos', suma('casos'), 'reseñas de 1 a 3★')}
      ${gestor ? aviso('cambios', 'Cambios de Google', suma('cam'), 'hechos por Google, por revisar') : ''}
      ${aviso('fotos', 'Fichas a mejorar', adm.filter((r) => r.fot).length, 'pocas fotos, sin portada o sin novedades')}
    </div>
    <div class="muted" style="font-size:12.5px;margin:0 0 10px">Los avisos cuentan solo los salones del filtro y las fichas administradas. Nota media ${nf(media, 2)} (${nf(conNota.length)} salones con nota) · <b>${nf(adm.length)}</b> administradas · ${nf(base.filter((r) => r.est === 'lec').length)} solo lectura${falta ? ` · <a href="#" data-gr-falta>${nf(falta)} sin ficha</a>` : ''} · <b>${nf(rows.length)}</b> en la lista</div>
    <div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Salón</th><th class="l">Tipo</th><th class="l">Marca</th><th class="l">Lo lleva</th><th class="l">Ficha</th><th class="l">En Google</th><th>Nota</th><th>Variación 90 días</th><th>Reseñas</th><th>Sin responder</th><th>Casos abiertos</th></tr></thead><tbody>
    ${rows.map((r) => `<tr data-l="${r.id}"><td class="l"><b>${esc(r.nombre)}</b>${r.ciudad ? ` <span class="muted" style="font-size:12px">${esc(r.ciudad)}</span>` : ''}</td><td class="l">${r.tipo === 'propio' ? 'Propio' : 'Franquicia'}</td><td class="l">${esc(r.marca)}</td><td class="l">${esc(r.am)}</td>
      <td class="l">${r.est === 'con' ? '<span class="gr-tag ok" title="Conectada con permiso de Google: se responde y se cambia la ficha desde Silaquia">Administrada</span>' : r.est === 'lec' ? '<span class="gr-tag" title="Solo nota y 5 reseñas destacadas, leídas de Google Maps">Solo lectura</span>'
        : `<span class="gr-tag ${r.est === 'sin' ? '' : 'warn'}">${ESTADO[r.est]}</span>${isAdmin() ? ' <button class="btn sm ghost" data-gr-conx title="Elegir o buscar su ficha en Conexión">Elegir</button>' : ''}`}</td>
      <td class="l">${r.g === 'CLOSED_PERMANENTLY' ? '<span class="gr-tag bad">Cerrado en Google</span>' : r.g === 'CLOSED_TEMPORARILY' ? '<span class="gr-tag warn">Cerrado temporalmente</span>' : r.g ? 'Abierto' : '—'}</td>
      <td data-v="${r.nota ?? ''}"><b>${nf(r.nota, 1)}</b></td>
      <td data-v="${r.d90 ?? ''}" class="${r.d90 > 0 ? 'pg-ok' : r.d90 < 0 ? 'pg-bad' : ''}">${r.d90 == null ? '—' : (r.d90 > 0 ? '+' : '') + nf(r.d90, 2)}</td><td data-v="${r.total ?? ''}">${r.total == null ? '—' : nf(r.total)}</td>
      <td data-v="${r.sin ?? ''}">${r.sin == null ? '—' : r.sin ? `<b>${nf(r.sin)}</b>` : '0'}</td><td data-v="${r.casos ?? ''}">${r.casos == null ? '—' : r.casos ? `<span class="gr-tag bad">${nf(r.casos)}</span>` : '0'}</td></tr>`).join('') || '<tr><td colspan="11"><div class="empty">Ningún salón con estos filtros.</div></td></tr>'}
    </tbody></table></div>
    <p class="muted" style="font-size:12.5px">Pulsa un salón para trabajar su ficha. «Administrada»: se responde, se cambia el horario, fotos y publicaciones desde aquí. «Solo lectura»: nota y 5 reseñas de Google Maps; para trabajarla hay que conectar la cuenta de Google que la administra.</p>`;
}

/* Lo de debajo de cada opción de la ficha de Google de un salón: lo usan Locations y la ficha del local. */
async function pestana(P, id, adm, est) {
  let body = '';
  if (P.stab === 'res') {
    if (adm) {
      const { count } = await C.sb.from('google_casos').select('id', { count: 'exact', head: true }).eq('company_id', EMPRESA()).eq('local_id', id).in('estado', ['nuevo', 'pedido', 'propuesta']);
      P.caEst = 'abiertos'; P.bdLoc = '';
      const casos = count ? `<h3 style="margin:0 0 8px">Casos abiertos (${nf(count)})</h3>${await GG.vista('casos', C.S.grH, P)}<h3 style="margin:18px 0 8px">Reseñas</h3>` : '';
      body = casos + await GG.vista('bandeja', C.S.grH, P);
      C.S.grSalonBind = count ? ['casos', 'bandeja'] : ['bandeja'];
    } else {
      body = (est === 'sinp' ? '<div class="gr-note">Esta ficha está en tu cuenta de Google pero sin permiso (sin verificar): la buena la administra otra cuenta. Hasta conectarla se ve como la ve un cliente.</div>' : '') + await fichaGoogle(id, C);
      C.S.grSalonBind = ['google'];
    }
  } else if (P.stab === 'hor') { P.fiLoc = id; body = await GG.vista('ficha', C.S.grH, P); C.S.grSalonBind = ['ficha']; }
  else if (P.stab === 'fot') { P.foLoc = id; body = await GG.vista('fotos', C.S.grH, P); C.S.grSalonBind = ['fotos']; }
  else if (P.stab === 'pub') { body = await GG.vista('posts', C.S.grH, P); C.S.grSalonBind = ['posts']; }
  else if (P.stab === 'est') { body = await GG.vista('stats', C.S.grH, P); }
  else if (P.stab === 'tem') { body = await GG.vista('temas', C.S.grH, P); }
  else if (P.stab === 'com') { body = await GG.vista('comp', C.S.grH, P); C.S.grSalonBind = ['comp']; }
  else if (P.stab === 'qr') { body = await GG.vista('qr', C.S.grH, P); C.S.grSalonBind = ['qr']; }
  return body;
}
/* Google dentro de la ficha del local (Jaime 23/12): las mismas opciones que en Locations, sin salir de la ficha.
   «Resumen» es lo que ya se veía aquí: nota, evolución, alarmas y últimas reseñas. */
export async function fichaOpciones(localId, ctx) {
  C = ctx || C;
  const id = +localId;
  const [{ data: F }, { data: l }] = await Promise.all([
    C.sb.from('google_fichas').select('id,origen,place_id,last_error,busqueda,gstat:datos->openInfo->>status').eq('company_id', EMPRESA()).eq('local_id', id),
    C.sb.from('locales').select('id,dni,nombre,marca,propio,responsable,responsable_email,estado,ciudad,franquiciado,provincia,pais').eq('company_id', EMPRESA()).eq('id', id).maybeSingle(),
  ]);
  const f = (F || []).reduce((a, x) => (!a || pesoF(x) > pesoF(a) ? x : a), null), est = estF(f);
  // las opciones de trabajo piden que el salón esté abierto, igual que en Locations
  const claves = !l || l.estado !== 'explotacion' ? [] : est === 'con' ? ['res', 'hor', 'fot', 'pub', 'est', 'tem', 'com', 'qr'] : f?.place_id ? ['com', 'qr'] : [];
  return { l, est, opciones: claves.length ? [['resumen', 'Resumen'], ...claves.map((k) => [k, PESTANAS[k]])] : [] };
}
export async function fichaOpcion(op, stab, ctx) {
  C = ctx || C; css(); GG.css();
  const { l, est } = op, id = l.id, P = (C.S.grFi ||= {});
  if (P.loc !== id) C.S.grFi = Object.assign(P, { v: 'salon', loc: id, bdEst: 'sin', caEst: 'abiertos', bdLoc: '' });
  P.stab = stab;
  const [eg, rg, mg] = await Promise.all([
    isAdmin() ? { data: true } : C.sb.rpc('google_es_gestor'),
    C.sb.from('google_reglas').select('am_publica').eq('company_id', EMPRESA()).maybeSingle(),
    C.sb.from('google_gestores').select('rol').eq('company_id', EMPRESA()).eq('email', String(C.S.me?.email || '').toLowerCase()),
  ]);
  const gestor = isAdmin() || eg.data === true, amPublica = gestor || !!rg.data?.am_publica || (mg.data || []).some((x) => x.rol === 'am_publica');
  let mio = gestor;
  if (!gestor) { const { data: M, error } = await C.sb.rpc('pyg_locales'); if (error) throw error; mio = (M || []).some((x) => +(x?.pyg_locales ?? x) === id); }
  if (!mio) return '<div class="card"><div class="empty">Este salón no está en tu lista.</div></div>';
  C.S.grSalonBind = [];
  C.S.grH = { C, locs: new Map([[id, l.nombre]]), locInfo: new Map([[id, l]]), enAmbito: (x) => +x === id, gestor, amPublica, puede: (x) => +x === id, isAdmin, empresa: EMPRESA, esc, nf, fecha, estrellas, haceDias, menciones, revHtml, todas, fn, P };
  return pestana(P, id, est === 'con', est);
}
export function bindOpcion(el, ctx, again) {
  C = ctx || C; const P = C.S.grFi;
  el.querySelectorAll('[data-grd]').forEach((s) => s.onchange = () => { P[s.dataset.grd] = s.value; again(); });
  bindRevs(el, C.S.grRevs || [], again); bindAlarmas(el, again);
  IF.init({ C, fn, empresa: EMPRESA }); IF.bind(el);
  (C.S.grSalonBind || []).forEach((k) => GG.bind(k, el, again, P));
}

/* ---------- un salón: su ficha de Google ---------- */
async function vSalon(P, locInfo, enAmbito, gestor) {
  const id = +P.loc, l = locInfo.get(id);
  C.S.grSalonBind = [];
  if (!l || !enAmbito(id)) { return `<a href="#" data-gr-volver style="font-weight:700;text-decoration:none">← Volver a salones</a><div class="card" style="margin-top:8px"><div class="empty">Este salón no está en tu lista o está cerrado.</div></div>`; }
  const { data: F, error } = await C.sb.from('google_fichas').select('id,origen,place_id,nota,total,leida_at,maps_uri,last_error,busqueda,gstat:datos->openInfo->>status').eq('company_id', EMPRESA()).eq('local_id', id);
  if (error) throw error;
  const f = (F || []).reduce((a, x) => (!a || pesoF(x) > pesoF(a) ? x : a), null);
  const est = estF(f), adm = est === 'con';
  const tabs = adm ? ['res', 'hor', 'fot', 'pub', 'est', 'tem', 'com', 'qr'] /* el AM gestiona horario y fotos de sus salones y propone publicaciones (Jaime 22/12) */ : f?.place_id ? ['res', 'com', 'qr'] : ['res'];
  if (!tabs.includes(P.stab)) P.stab = 'res';
  C.S.grSub2 = `<div class="sub2" role="tablist" aria-label="Ficha de Google del salón">${tabs.map((t) => `<button role="tab" data-grst="${t}" aria-selected="${t === P.stab}">${PESTANAS[t]}</button>`).join('')}</div>`;
  let body = await pestana(P, id, adm, est);
  const g = f?.gstat === 'CLOSED_PERMANENTLY' ? '<span class="pg-bad">● Cerrado en Google</span>' : f?.gstat === 'CLOSED_TEMPORARILY' ? '<span class="pg-bad">● Cerrado temporalmente</span>' : f?.gstat ? '<span class="pg-ok">● Abierto</span>' : '—';
  const k = (t, v) => `<div><div class="t">${t}</div><div class="v">${v}</div></div>`;
  return `<a href="#" data-gr-volver style="font-weight:700;text-decoration:none">← Volver a salones</a>
    <div class="card gr-cab"><div style="flex:1;min-width:240px"><h2 style="margin:0">${esc(l.nombre)}</h2>
      <div class="muted" style="font-size:13px">${[l.marca, l.ciudad, l.propio ? 'Propio' : 'Franquicia', l.responsable ? 'lo lleva ' + l.responsable : ''].filter(Boolean).map(esc).join(' · ')}</div>
      <div style="margin-top:6px">${adm ? '<span class="gr-tag ok">Administrada</span>' : est === 'lec' ? '<span class="gr-tag">Solo lectura</span>' : `<span class="gr-tag warn">${est === 'sinp' ? 'Conectada sin permiso' : 'Sin ficha enlazada'}</span>`}
        <a href="#" data-gr-local="${id}" style="font-size:13px;margin-left:8px">Ficha del local ›</a></div></div>
      ${k('Nota', f?.nota != null ? nf(f.nota, 1) + ' ' + estrellas(Math.round(f.nota)) : '—')}${k('Reseñas', nf(f?.total))}${k('En Google', g)}
      ${f?.maps_uri ? `<a href="${esc(f.maps_uri)}" target="_blank" rel="noopener" style="font-weight:700">Ver en Maps ↗</a>` : ''}</div>
    ${!l.propio && (isAdmin() || String(l.responsable_email || '').toLowerCase() === String(C.S.me?.email || '').toLowerCase()) ? await gestionFranq(l, est) : ''}
    ${!adm && P.stab === 'res' && isAdmin() && est !== 'lec' ? '<p class="sub"><button class="btn sm" data-gr-conx>Enlazar su ficha en Conexión</button></p>' : ''}${body}`;
}

// Franquicias (22/12, Jaime): gestionamos la ficha de Google del franquiciado solo con su autorización firmada
// (acuerdo «Gestión de la ficha de Google», GG-AAAA-NNNN, en Acuerdos). Aquí se inicia y se ve en qué punto está.
async function gestionFranq(l, est) {
  const { data } = await C.sb.from('acuerdos').select('numero,estado,datos,firmado_at').eq('company_id', EMPRESA()).eq('tipo', 'gestion_google').eq('local_id', l.id).neq('estado', 'anulado').order('created_at', { ascending: false }).limit(1);
  const a = (data || [])[0];
  const alta = `acuerdos.html?nuevo=gestion_google&local=${encodeURIComponent(l.dni || '')}`;
  const cuota = a?.datos?.cuota_mes != null ? ` · ${nf(a.datos.cuota_mes, 2)} €/mes` : '';
  let paso, txt, btn = '';
  if (!a || ['rechazado', 'caducado'].includes(a.estado)) { paso = 0; txt = 'Sin autorización del franquiciado para gestionar su ficha.'; btn = l.dni ? `<a class="btn sm primary" href="${alta}">Acordar la gestión de la ficha de Google</a>` : '<span class="muted">Falta el ID de salón en la ficha del local.</span>'; }
  else if (a.estado !== 'firmado') { paso = 1; txt = `Acuerdo ${esc(a.numero || '')} ${['borrador', 'pendiente', 'devuelto'].includes(a.estado) ? 'pendiente de aprobación' : 'pendiente de firma'}${cuota}.`; btn = `<a class="btn sm" href="acuerdos.html">Ver en Acuerdos</a>`; }
  else if (est !== 'con') { paso = 2; txt = `Firmado ${a.firmado_at ? 'el ' + fecha(a.firmado_at) : ''} (${esc(a.numero || '')}${cuota}). Falta que el franquiciado añada nuestra cuenta como Administrador en su Perfil de Empresa › Personas y acceso.`; }
  else { paso = 3; txt = `Gestionada por nosotros · ${esc(a.numero || '')}${cuota}.`; }
  const pasos = ['Acordar', 'Firma', 'Conectar la ficha', 'Gestionada'].map((t, i) => `<span class="gr-tag ${i < paso ? 'ok' : i === paso ? 'warn' : ''}">${i + 1}. ${t}</span>`).join(' ');
  // informe para convencer y guía de alta (22/12/2026): mientras la ficha no la gestionemos nosotros
  if (paso < 3) btn = `<span class="gr-row" style="flex-wrap:wrap">${IF.botones(l)}${btn}</span>`;
  return `<div class="card" style="margin:0 0 8px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:260px"><b>Gestión de la ficha de Google</b> <span style="margin-left:6px">${pasos}</span>
    <div class="muted" style="font-size:13px;margin-top:4px">${txt}</div></div>${btn}</div>`;
}

async function vEquipo(locs, enAmbito, P) {
  const dias = +P.eqDias || 90;
  const { data, error } = await C.sb.rpc('google_puntos', { p_desde: haceDias(dias), p_hasta: dia(new Date()) });
  if (error) throw error;
  const rows = (data || []).filter((r) => enAmbito(r.local_id)).sort((a, b) => b.puntos - a.puntos);
  return `<div class="gr-f"><label>Periodo<select class="input" data-grd="eqDias">${[30, 90, 180, 365].map((d) => `<option value="${d}" ${d === dias ? 'selected' : ''}>Últimos ${d} días</option>`).join('')}</select></label></div>
    <p class="sub">Menciones en reseñas de Google: +1 punto en reseñas de 4 o 5 estrellas, −2 en las de 1 o 2. Las menciones que sugiere la IA cuentan salvo que se descarten.</p>
    <div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Profesional</th><th class="l">Salón</th><th>Positivas</th><th>Neutras</th><th>Negativas</th><th>Puntos</th></tr></thead><tbody>
    ${rows.map((r) => `<tr data-l="${r.local_id}"><td class="l">${esc(r.profesional)}${r.prof_key?.startsWith('nm:') ? ' <span class="gr-tag warn" title="No se ha casado con nadie de la plantilla del salón">sin casar</span>' : ''}</td><td class="l">${esc(locs.get(r.local_id) || '')}</td>
      <td>${r.positivas}</td><td>${r.neutras}</td><td>${r.negativas ? `<span class="gr-tag bad">${r.negativas}</span>` : '0'}</td><td><b>${r.puntos > 0 ? '+' : ''}${r.puntos}</b></td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">Aún no hay menciones del equipo en este periodo.</div></td></tr>'}
    </tbody></table></div>`;
}

/* ---------- retos ---------- */
async function vRetos(locs, P, L) {
  const { data: R, error } = await C.sb.from('google_retos').select('*').eq('company_id', EMPRESA()).order('desde', { ascending: false });
  if (error) throw error;
  if (P.reto === 'nuevo' || (P.reto && P.editar)) return retoForm((R || []).find((r) => r.id === P.reto) || null, L);
  const sel = (R || []).find((r) => r.id === P.reto) || (R || []).find((r) => r.activo) || (R || [])[0];
  let prog = '';
  if (sel) {
    const { data: G, error: e2 } = await C.sb.rpc('google_reto_progreso', { p_reto: sel.id });
    if (e2) throw e2;
    const rows = G || [];
    const tot = rows.reduce((s, r) => s + Number(r.importe || 0), 0);
    prog = `<div class="card" style="margin-top:8px"><div class="gr-row" style="justify-content:space-between"><h3 style="margin:0">${esc(sel.nombre)}</h3>
      ${isAdmin() ? `<span class="gr-row"><button class="btn sm" data-reto-ed="${sel.id}">Editar</button>${sel.hasta < dia(new Date()) ? `<button class="btn sm primary" data-reto-pagar="${sel.id}">Pasar premios a incentivos</button>` : ''}</span>` : ''}</div>
      <p class="sub">${sel.cuantas} reseñas de ${sel.estrellas_min} o más estrellas que nombren a la persona = ${eur(sel.importe)}${sel.tope ? ` · tope ${eur(sel.tope)} por persona` : ''} · del ${fecha(sel.desde)} al ${fecha(sel.hasta)} · ${sel.ambito === 'propios' ? 'salones propios' : sel.ambito === 'todos' ? 'todos los salones' : (sel.locales || []).length + ' salones'} · cuentan las que siguen publicadas a los ${sel.dias_espera} días. Total ganado: <b>${eur(tot)}</b>.</p>
      <div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Profesional</th><th class="l">Salón</th><th>Reseñas que cuentan</th><th>En espera</th><th class="l">Progreso</th><th>Premio</th><th class="l">Incentivo</th></tr></thead><tbody>
      ${rows.map((r) => { const resto = r.resenas % sel.cuantas; const pct = Math.min(100, (resto / sel.cuantas) * 100); return `<tr><td class="l">${esc(r.profesional || '')}</td><td class="l">${esc(locs.get(r.local_id) || '')}</td><td>${r.resenas}</td><td>${r.en_espera || 0}</td>
        <td class="l" style="min-width:160px"><div class="gr-row"><div class="gr-bar"><i style="width:${pct}%"></i></div><span class="muted" style="font-size:12px">${sel.cuantas - resto} para el siguiente</span></div></td><td><b>${eur(r.importe)}</b></td>
        <td class="l">${r.pagado != null ? '<span class="gr-tag ok">En su ficha</span>' : r.trabajador_id ? '' : '<span class="gr-tag warn" title="Sin ficha de trabajador: el premio no se puede pasar solo">sin ficha</span>'}</td></tr>`; }).join('') || '<tr><td colspan="7"><div class="empty">Aún nadie tiene reseñas que cuenten.</div></td></tr>'}
      </tbody></table></div></div>`;
  }
  return `<div class="gr-note">Google prohíbe premiar al cliente por dejar una reseña o pedir reseñas solo a quien va a hablar bien. El premio es para la trabajadora, nunca para el cliente, y solo cuentan las reseñas que siguen publicadas pasados los días de espera.</div>
    <div class="gr-row">${(R || []).length ? `<label class="field" style="margin:0"><span>Reto</span><select class="input" data-grd="reto">${(R || []).map((r) => `<option value="${r.id}" ${sel && r.id === sel.id ? 'selected' : ''}>${esc(r.nombre)}${r.activo ? '' : ' (inactivo)'}</option>`).join('')}</select></label>` : ''}
    ${isAdmin() ? '<button class="btn primary" data-reto-nuevo>Nuevo reto</button>' : ''}</div>
    ${prog || '<div class="card" style="margin-top:8px"><div class="empty">Todavía no hay retos.</div></div>'}`;
}
function retoForm(r, L) {
  const hoyD = new Date(); const ini = dia(new Date(hoyD.getFullYear(), hoyD.getMonth(), 1, 12)); const fin = dia(new Date(hoyD.getFullYear(), hoyD.getMonth() + 1, 0, 12));
  const v = r || { nombre: '', desde: ini, hasta: fin, estrellas_min: 4, cuantas: 10, importe: 50, tope: '', dias_espera: 15, ambito: 'propios', locales: [], activo: true };
  const props = L.filter((l) => l.propio).sort((a, b) => a.nombre.localeCompare(b.nombre));
  return `<form class="card" id="gr-reto" style="display:grid;gap:10px;max-width:760px"><h3 style="margin:0">${r ? 'Editar reto' : 'Nuevo reto'}</h3>
    <div class="gr-f" style="margin:0">
      <label style="flex:1 1 260px">Nombre<input class="input" name="nombre" required value="${esc(v.nombre)}" placeholder="Reseñas que te nombran · diciembre"></label>
      <label>Desde<input class="input" type="date" name="desde" required value="${esc(v.desde)}"></label><label>Hasta<input class="input" type="date" name="hasta" required value="${esc(v.hasta)}"></label></div>
    <div class="gr-f" style="margin:0">
      <label>Reseñas por premio<input class="input" type="number" min="1" name="cuantas" required value="${esc(v.cuantas)}" style="width:110px"></label>
      <label>Premio (€)<input class="input" type="number" min="0" step="0.01" name="importe" required value="${esc(v.importe)}" style="width:110px"></label>
      <label>Tope por persona (€)<input class="input" type="number" min="0" step="0.01" name="tope" value="${esc(v.tope ?? '')}" placeholder="sin tope" style="width:130px"></label>
      <label>Estrellas mínimas<select class="input" name="estrellas_min">${[5, 4, 3].map((n) => `<option ${+v.estrellas_min === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Días de espera<input class="input" type="number" min="0" name="dias_espera" value="${esc(v.dias_espera)}" style="width:100px"></label></div>
    <div class="gr-f" style="margin:0"><label>Salones<select class="input" name="ambito">${[['propios', 'Todos los propios'], ['todos', 'Toda la red'], ['locales', 'Elegir salones']].map(([k, t]) => `<option value="${k}" ${v.ambito === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label style="flex-direction:row;display:flex;gap:6px;align-items:center;text-transform:none"><input type="checkbox" name="activo" ${v.activo ? 'checked' : ''}> Activo</label></div>
    <div id="gr-locs" ${v.ambito === 'locales' ? '' : 'hidden'} style="max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:8px;columns:2 220px">
      ${props.map((l) => `<label style="display:block;font-size:13px"><input type="checkbox" name="loc" value="${l.id}" ${(v.locales || []).includes(l.id) ? 'checked' : ''}> ${esc(l.nombre)}</label>`).join('')}</div>
    <div class="gr-row" style="justify-content:space-between">${r ? '<button type="button" class="btn ghost" id="gr-reto-del">Borrar reto</button>' : '<span></span>'}<span class="gr-row"><button type="button" class="btn" id="gr-reto-cx">Cancelar</button><button class="btn primary">Guardar</button></span></div></form>`;
}
function bindRetos(el, again) {
  const P = C.S.grF;
  const n = el.querySelector('[data-reto-nuevo]'); if (n) n.onclick = () => { P.reto = 'nuevo'; P.editar = false; again(); };
  const s = el.querySelector('[data-grd="reto"]'); if (s) s.onchange = () => { P.reto = +s.value; P.editar = false; again(); };
  el.querySelectorAll('[data-reto-ed]').forEach((b) => b.onclick = () => { P.reto = +b.dataset.retoEd; P.editar = true; again(); });
  el.querySelectorAll('[data-reto-pagar]').forEach((b) => b.onclick = async () => {
    if (!(await C.confirmBox('Pasar premios a incentivos', 'Cada premio ganado se apunta como incentivo en la ficha del trabajador (una sola vez por persona).'))) return;
    const { data, error } = await C.sb.rpc('google_reto_pagar', { p_reto: +b.dataset.retoPagar });
    if (error) return C.err(error);
    const sin = (data?.sin_ficha || []).length;
    C.toast(`${data?.personas || 0} premios pasados (${eur(data?.importe || 0)})${sin ? ` · ${sin} sin ficha de trabajador` : ''}`); again();
  });
  const f = el.querySelector('#gr-reto'); if (!f) return;
  const id = P.reto === 'nuevo' ? null : P.reto;
  f.ambito.onchange = () => { el.querySelector('#gr-locs').hidden = f.ambito.value !== 'locales'; };
  el.querySelector('#gr-reto-cx').onclick = () => { P.reto = id || null; P.editar = false; again(); };
  const del = el.querySelector('#gr-reto-del');
  if (del) del.onclick = async () => { if (!(await C.confirmBox('Borrar reto', 'Se borra el reto. Si ya se pasó a incentivos, no se puede borrar.'))) return; const { error } = await C.sb.rpc('google_reto_guardar', { p: { id, borrar: true } }); if (error) return C.err(error); P.reto = null; P.editar = false; again(); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const p = { id, nombre: f.nombre.value.trim(), desde: f.desde.value, hasta: f.hasta.value, cuantas: +f.cuantas.value, importe: +f.importe.value, tope: f.tope.value,
      estrellas_min: +f.estrellas_min.value, dias_espera: +f.dias_espera.value, ambito: f.ambito.value, activo: f.activo.checked,
      locales: f.ambito.value === 'locales' ? [...f.querySelectorAll('input[name=loc]:checked')].map((x) => +x.value) : null };
    if (p.hasta < p.desde) return C.toast('La fecha final va después de la inicial');
    const { data, error } = await C.sb.rpc('google_reto_guardar', { p });
    if (error) return C.err(error);
    C.toast('Reto guardado'); P.reto = data; P.editar = false; again();
  };
}

/* ---------- conexión con Google (admin) ---------- */
async function vConexion(L) {
  L_cache = L;
  const [e, pe] = await Promise.all([fn('estado'), fn('estado', {}, 'google-places').catch((x) => ({ error: x.message }))]);
  Object.assign(e, { places: pe.places || [], places_configurado: !!pe.places_configurado, places_error: pe.error });
  // solo salones abiertos con nosotros (en explotación)
  const opts = L.filter((l) => l.estado === 'explotacion').sort((a, b) => a.nombre.localeCompare(b.nombre));
  const fichas = e.fichas || [];
  const sinCasar = fichas.filter((f) => !f.local_id).length;
  return `${e.configurado ? '' : '<div class="gr-note">Falta configurar las claves de Google (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y TOKEN_KEY) en el servidor.</div>'}
    <div class="card" style="margin-bottom:8px"><h3>Cuenta de Google</h3>
    <p class="sub">Conecta la cuenta de Google que administra las fichas de los salones (la de Google Business Profile). Silaquia solo lee las fichas y publica las respuestas que escribáis aquí.
      En la consola de Google Cloud, la dirección de vuelta autorizada debe ser <code>${esc(e.redirect || '')}</code>.</p>
    ${(e.conexiones || []).map((c) => `<div class="gr-row" style="margin:6px 0"><b>${esc(c.email)}</b><span class="muted" style="font-size:12px">conectada por ${esc(c.conectado_por || '')} el ${fecha(c.connected_at)}</span>
      ${c.last_error ? `<span class="gr-tag bad">${esc(c.last_error)}</span>` : '<span class="gr-tag ok">Conectada</span>'}<button class="btn sm ghost" data-gdesc="${esc(c.id)}">Desconectar</button></div>`).join('') || '<div class="empty" style="margin:6px 0">Ninguna cuenta conectada.</div>'}
    <div class="gr-row" style="margin-top:10px"><button class="btn primary" id="gr-con">Conectar cuenta de Google</button>${(e.conexiones || []).length ? '<button class="btn" id="gr-fichas">Traer fichas de Google</button><button class="btn" id="gr-leer">Leer reseñas ahora</button>' : ''}</div></div>
    <div class="card" style="margin-bottom:8px"><label style="display:flex;gap:8px;align-items:center;font-weight:700">Buscar salón<input class="input" id="gr-cxq" placeholder="Nombre o ciudad" style="max-width:320px"></label>
      <p class="muted" style="font-size:12.5px;margin:6px 0 0">Filtra las listas de abajo. Para enlazar la ficha de un salón también puedes ir a su pestaña Google y pegar el enlace de Google Maps.</p></div>
    ${placesHtml(e, opts)}
    <div class="card"><h3>Fichas conectadas ↔ salones</h3><p class="sub">${fichas.length} fichas${sinCasar ? `, <b>${sinCasar} sin salón</b>` : ''}. Las que se casaron solas por el nombre salen como «automático»: revísalas. Solo se leen las fichas casadas con un salón.</p>
    <div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Ficha en Google</th><th class="l">Dirección</th><th class="l">Salón de Silaquia</th><th class="l">Casado</th><th>Nota</th><th>Reseñas</th><th class="l">Última lectura</th></tr></thead><tbody>
    ${fichas.map((f) => `<tr><td class="l">${f.maps_uri ? `<a href="${esc(f.maps_uri)}" target="_blank" rel="noopener">${esc(f.titulo || '')}</a>` : esc(f.titulo || '')}</td><td class="l" style="white-space:normal;max-width:280px">${esc(f.direccion || '')}</td>
      <td class="l"><select class="input" data-gcasar="${f.id}" style="min-width:200px"><option value="">— Sin salón —</option>${opts.map((l) => `<option value="${l.id}" ${l.id === f.local_id ? 'selected' : ''}>${esc(l.nombre)}</option>`).join('')}</select></td>
      <td class="l">${!f.local_id ? '' : f.verificado ? '<span class="gr-tag ok">Confirmado</span>' : `<span class="gr-tag warn">Automático</span> <button class="btn sm" data-gok="${f.id}" data-l="${f.local_id}">Confirmar</button>`}</td>
      <td>${nf(f.nota, 1)}</td><td>${nf(f.total)}</td><td class="l">${f.last_error ? `<span class="gr-tag bad" title="${esc(f.last_error)}">Error</span> ` : ''}${fecha(f.leida_at)}</td></tr>`).join('') || '<tr><td colspan="7"><div class="empty">Pulsa «Traer fichas de Google» después de conectar la cuenta.</div></td></tr>'}
    </tbody></table></div></div>`;
}
// salones de toda la red buscados en Google (Places API): solo nota y 5 reseñas destacadas
function placesHtml(e, L) {
  const nom = new Map(L.map((l) => [l.id, l.nombre + (l.ciudad ? ` (${l.ciudad})` : '')]));
  const abiertos = new Set(L.map((l) => l.id)); // L ya trae solo los salones en explotación
  const pl = (e.places || []).filter((f) => abiertos.has(f.local_id));
  const n = (b) => pl.filter((f) => f.busqueda === b).length;
  const dudosas = pl.filter((f) => f.busqueda === 'dudosa' || f.busqueda === 'sin_resultado').sort((a, b) => (nom.get(a.local_id) || '').localeCompare(nom.get(b.local_id) || ''));
  const auto = pl.filter((f) => f.busqueda === 'casada' && !f.verificado).sort((a, b) => (nom.get(a.local_id) || '').localeCompare(nom.get(b.local_id) || ''));
  const fila = (f, conf) => `<tr><td class="l">${esc(nom.get(f.local_id) || '')}</td>
    <td class="l" style="white-space:normal;min-width:320px">${conf ? `${f.maps_uri ? `<a href="${esc(f.maps_uri)}" target="_blank" rel="noopener">${esc(f.titulo || '')}</a>` : esc(f.titulo || '')}<div class="muted" style="font-size:12px">${esc(f.direccion || '')}</div>` : ''}
      ${(f.candidatos || []).filter((c) => !conf || c.place_id !== undefined).length && !conf ? `<select class="input" data-gpl="${f.id}" style="min-width:300px"><option value="">— Elige la ficha de Google —</option>${(f.candidatos || []).map((c) => `<option value="${esc(c.place_id)}">${esc(c.nombre)} · ${esc(c.direccion)}</option>`).join('')}</select>` : conf ? '' : '<span class="muted">Google no ha encontrado nada</span>'}</td>
    <td class="l">${conf ? `<button class="btn sm" data-gplok="${f.id}" data-p="${esc(f.place_id || '')}">Es correcta</button> ` : ''}<button class="btn sm ghost" data-gpl0="${f.id}" title="El salón no tiene ficha en Google: no se vuelve a buscar ni se lee.">No tiene ficha</button>
      <div class="gr-row" style="margin-top:6px"><input class="input" data-gplq="${f.id}" placeholder="Buscar a mano: nombre y ciudad, o pega el enlace de Google Maps" style="min-width:320px;flex:1"><button class="btn sm" data-gplm="${f.id}">Buscar</button></div></td></tr>`;
  return `<div class="card" style="margin-bottom:8px"><h3>Resto de salones (búsqueda en Google)</h3>
    <p class="sub">Para los salones sin ficha conectada, Silaquia busca su ficha en Google y lee cada semana (de madrugada) la nota, el número de reseñas y 5 reseñas destacadas (lo que ve cualquiera en Google Maps). Google no deja guardar esos datos más de 30 días.</p>
    ${e.places_error ? `<div class="gr-note">${esc(e.places_error)}</div>` : e.places_configurado ? '' : '<div class="gr-note">Falta guardar la clave de la Places API (GOOGLE_PLACES_KEY) en el servidor.</div>'}
    <div class="gr-row" style="margin:8px 0"><span class="gr-tag ok">${n('casada')} encontradas</span><span class="gr-tag warn">${n('dudosa')} por elegir</span><span class="gr-tag">${n('sin_resultado')} sin resultado</span><span class="gr-tag">${n('descartada')} sin ficha</span>
      <button class="btn sm" id="gr-plb">Buscar salones pendientes</button><button class="btn sm" id="gr-pll">Leer notas ahora</button></div>
    ${dudosas.length ? `<h4 style="margin:12px 0 6px">Por elegir (${dudosas.length})</h4><div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Salón</th><th class="l">Ficha de Google</th><th class="l"></th></tr></thead><tbody>${dudosas.map((f) => fila(f, false)).join('')}</tbody></table></div>` : ''}
    ${auto.length ? `<h4 style="margin:12px 0 6px">Encontradas solas, sin revisar (${auto.length})</h4><div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Salón</th><th class="l">Ficha de Google</th><th class="l"></th></tr></thead><tbody>${auto.map((f) => fila(f, true)).join('')}</tbody></table></div>` : ''}
  </div>`;
}
function bindConexion(el, again0) {
  // al volver a pintar, quedarse en el mismo sitio de la lista (se eligen fichas una tras otra)
  const again = async () => {
    const m = document.querySelector('main'); const y = m ? m.scrollTop : window.scrollY;
    await again0();
    if (m) m.scrollTop = y; else window.scrollTo(0, y);
  };
  const pb = el.querySelector('#gr-plb'); if (pb) pb.onclick = async () => { pb.disabled = true; pb.textContent = 'Buscando…'; try { const r = await fn('places_buscar', { lote: 40 }, 'google-places'); C.toast(`${r.buscados} buscados: ${r.casados} encontrados, ${r.dudosos} por elegir, ${r.sin_resultado} sin resultado${r.restantes ? ` · quedan ${r.restantes} (vuelve a pulsar o se harán solos esta noche)` : ''}`); } catch (e) { C.err(e); } again(); };
  const pll = el.querySelector('#gr-pll'); if (pll) pll.onclick = async () => { pll.disabled = true; pll.textContent = 'Leyendo…'; try { const r = await fn('places_leer', { lote: 60 }, 'google-places'); C.toast(`${r.leidas} notas leídas${r.errores?.length ? ` · ${r.errores.length} con error` : ''}`); } catch (e) { C.err(e); } again(); };
  const elegir = async (id, place_id) => {
    try {
      const r = await fn('places_elegir', { id, place_id }, 'google-places');
      const l = r.leida;
      C.toast(!place_id ? 'Marcado sin ficha: no se vuelve a buscar' : l && !l.error ? `Ficha enlazada y leída: ${nf(l.nota, 1)} ★ con ${nf(l.total)} reseñas` : 'Ficha enlazada; la nota se leerá esta noche');
    } catch (e) { C.err(e); }
    again();
  };
  const manual = async (id) => {
    const q = el.querySelector(`[data-gplq="${id}"]`); const b = el.querySelector(`[data-gplm="${id}"]`);
    if (!q.value.trim()) return C.toast('Escribe el nombre y la ciudad, o pega el enlace de Google Maps');
    b.disabled = true; b.textContent = 'Buscando…';
    try {
      const r = await fn('places_manual', { id, texto: q.value.trim() }, 'google-places');
      // con un enlace que da una sola ficha, se enlaza directamente
      if (r.porEnlace && r.candidatos.length === 1) return elegir(id, r.candidatos[0].place_id);
      C.toast(`${r.candidatos.length} resultados: elige la ficha en el desplegable`);
    } catch (e) { C.err(e); }
    again();
  };
  el.querySelectorAll('[data-gplm]').forEach((b) => b.onclick = () => manual(+b.dataset.gplm));
  el.querySelectorAll('[data-gplq]').forEach((q) => q.onkeydown = (ev) => { if (ev.key === 'Enter') manual(+q.dataset.gplq); });
  el.querySelectorAll('[data-gpl]').forEach((s) => s.onchange = () => s.value && elegir(+s.dataset.gpl, s.value));
  el.querySelectorAll('[data-gplok]').forEach((b) => b.onclick = () => elegir(+b.dataset.gplok, b.dataset.p));
  el.querySelectorAll('[data-gpl0]').forEach((b) => b.onclick = () => elegir(+b.dataset.gpl0, ''));
  el.querySelectorAll('[data-gplre]').forEach((b) => b.onclick = async () => { b.disabled = true; try { await fn('places_rebuscar', { local_id: +b.dataset.gplre }, 'google-places'); } catch (e) { C.err(e); } again(); });
  const con = el.querySelector('#gr-con'); if (con) con.onclick = async () => { try { const { url } = await fn('conectar'); location.href = url; } catch (e) { C.err(e); } };
  const fi = el.querySelector('#gr-fichas'); if (fi) fi.onclick = async () => { fi.disabled = true; fi.textContent = 'Trayendo…'; try { const { r } = await fn('fichas'); C.toast(r.map((x) => `${x.fichas} fichas, ${x.casadas} casadas solas`).join(' · ')); } catch (e) { C.err(e); } again(); };
  const le = el.querySelector('#gr-leer'); if (le) le.onclick = async () => { le.disabled = true; le.textContent = 'Leyendo…'; try { const r = await fn('leer'); C.toast(`${r.fichas} fichas leídas, ${r.resenas} reseñas${r.errores?.length ? ` · ${r.errores.length} con error` : ''}`); } catch (e) { C.err(e); } again(); };
  el.querySelectorAll('[data-gdesc]').forEach((b) => b.onclick = async () => { if (!(await C.confirmBox('Desconectar Google', 'Silaquia dejará de leer las reseñas hasta que se vuelva a conectar.'))) return; try { await fn('desconectar', { id: b.dataset.gdesc }); } catch (e) { C.err(e); } again(); });
  const casar = async (ficha, local) => { const { error } = await C.sb.rpc('google_ficha_casar', { p_ficha: ficha, p_local: local }); if (error) return C.err(error); again(); };
  el.querySelectorAll('[data-gcasar]').forEach((s) => s.onchange = () => casar(+s.dataset.gcasar, s.value ? +s.value : null));
  el.querySelectorAll('[data-gok]').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); casar(+b.dataset.gok, +b.dataset.l); });
}
