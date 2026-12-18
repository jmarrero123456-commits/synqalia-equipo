/* Synqalia · Expansión · Adquisiciones
   Una adquisición es una operación (Operaciones 26) con Tipo «Adquisición», colgada del local.
   · Lista «Adquisiciones» del grupo de trabajo: en el orden en que se trabajan (data.adq_orden), con fase, documentos,
     último contacto y siguiente paso.
   · Pestaña «Adquisición» en la ficha: datos del vendedor y de la operación, documentos pedidos/recibidos (lista
     estándar adq_plantilla copiada a adq_docs) e interacciones con el vendedor (adq_interacciones).
   Todo cambio pasa por funciones adq_* del servidor, que comprueban empresa y acceso al tablero y lo apuntan en
   audit_log. Los archivos van por lib/storage (teamStorage: bucket privado, enlaces firmados que caducan). */
import * as FS from './storage.js?v=1';

let C;
const esc = (s) => C.esc(s);
export const TIPO = 'Adquisición';
export const esAdq = (it) => !!it && !it.parent_id && it.data?.tipo === TIPO;
const hoy = () => new Date().toISOString().slice(0, 10);
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const quien = (e) => (e ? C.member(e)?.name || e : '—');
const yo = () => String(C.S.me?.email || '').toLowerCase();
const AREAS = ['Financiera', 'Legal', 'Laboral', 'Otros'];
export const EST = {
  por_pedir: ['Por pedir', '#eef0f5', '#3b4258'], pedido: ['Pedido', '#dbe4ff', '#1e3a8a'], recibido: ['Recibido', '#d6f5e3', '#14532d'],
  revisado: ['Revisado OK', '#1f7a4c', '#fff'], incidencia: ['Con incidencia', '#fde2e2', '#8f1d1d'], no_aplica: ['No aplica', 'transparent', '#5d6680'],
};
const TIPOS_INT = { llamada: 'Llamada', reunion: 'Reunión', visita: 'Visita al salón', correo: 'Correo', whatsapp: 'WhatsApp',
  oferta: 'Oferta enviada', contraoferta: 'Contraoferta / precio pedido', documentos: 'Documentos', nota: 'Nota' };
const vencido = (d) => d.estado === 'pedido' && d.plazo && d.plazo < hoy();
const fmtE = (n) => (n == null || n === '' ? '—' : C.fmtE(n));

function css() {
  if (document.getElementById('adq-css')) return;
  const s = document.createElement('style'); s.id = 'adq-css';
  s.textContent = `
  .adq { display:grid; gap:14px; }
  .adq h3 { margin:0; font-size:15px; }
  .adq .card { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:14px; display:grid; gap:10px; }
  .adq-kv { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:10px; }
  .adq-enl { margin-top:10px; padding:10px; border:1px dashed var(--line); border-radius:10px; display:grid; gap:8px; font-size:13px; }
  .adq-link { display:flex; gap:6px; } .adq-link input { flex:1; font:inherit; font-size:12px; padding:6px 8px; border:1px solid var(--line); border-radius:8px; background:var(--panel); color:var(--ink); }
  .adq-kv label { display:grid; gap:4px; font-size:12px; color:var(--muted); }
  .adq-kv input, .adq-kv select { font:inherit; font-size:13px; padding:6px 8px; border:1px solid var(--line); border-radius:8px; background:var(--panel); color:var(--ink); }
  .adq-areas { display:flex; gap:8px; flex-wrap:wrap; }
  .adq-areas button { font:inherit; text-align:left; border:1px solid var(--line); background:var(--panel); color:var(--ink); border-radius:10px; padding:8px 12px; cursor:pointer; min-width:120px; }
  .adq-areas button[aria-pressed="true"] { border:2px solid var(--accent); background:var(--accent-soft); }
  .adq-areas b { display:block; font-size:13px; } .adq-areas span { font-size:12px; color:var(--muted); }
  .adq-bar { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  .adq-bar .grow { flex:1; }
  .adq-bar select, .adq-bar input { font:inherit; font-size:13px; padding:5px 8px; border:1px solid var(--line); border-radius:8px; background:var(--panel); color:var(--ink); }
  table.adq-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.adq-t th { text-align:left; font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); padding:6px; border-bottom:1px solid var(--line); }
  table.adq-t td { padding:6px; border-bottom:1px solid var(--line); vertical-align:top; }
  table.adq-t tr.blq td { background:var(--soft); font-weight:700; font-size:12px; color:var(--muted); text-transform:uppercase; letter-spacing:.03em; }
  table.adq-t tr.na td { color:var(--muted); } table.adq-t tr.na .tx { text-decoration:line-through; }
  table.adq-t select, table.adq-t input[type=date] { font-size:12.5px; padding:3px 5px; border:1px solid var(--line); border-radius:6px; background:var(--panel); color:var(--ink); }
  .adq-est { padding:2px 8px; border-radius:99px; font-size:12px; font-weight:700; white-space:nowrap; }
  .adq-tag { font-size:10.5px; font-weight:800; border-radius:6px; padding:1px 5px; margin-left:6px; letter-spacing:.03em; white-space:nowrap; }
  .adq-tag.p { background:#fde2e2; color:#8f1d1d; } .adq-tag.q { border:1px solid #a78bfa; color:#5b21b6; }
  .adq-late { color:var(--bad); font-weight:700; }
  .adq-files { display:flex; flex-wrap:wrap; gap:6px; margin-top:4px; font-size:12px; }
  .adq-up { font-size:12px; color:var(--accent); cursor:pointer; text-decoration:underline; }
  .adq-note { font-size:12px; color:var(--muted); margin-top:3px; white-space:pre-wrap; }
  .adq-tl { display:grid; gap:10px; }
  .adq-tl .ev { display:grid; grid-template-columns:10px 1fr; gap:10px; }
  .adq-tl .ev i { width:10px; height:10px; border-radius:50%; background:var(--accent); margin-top:5px; }
  .adq-tl .ev .b { border-bottom:1px solid var(--line); padding-bottom:8px; font-size:13px; }
  .adq-tl .ev .m { color:var(--muted); }
  .adq-tl .ev .sg { color:var(--accent); font-weight:700; font-size:12px; margin-top:3px; }
  .adq-form { display:grid; gap:8px; }
  .adq-form .row { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:8px; }
  .adq-form label { display:grid; gap:3px; font-size:12px; color:var(--muted); }
  .adq-form input, .adq-form select, .adq-form textarea { font:inherit; font-size:13px; padding:6px 8px; border:1px solid var(--line); border-radius:8px; background:var(--panel); color:var(--ink); }
  .adq-form textarea { min-height:60px; }
  .adq-sub { display:flex; gap:4px; border-bottom:1px solid var(--line); }
  .adq-sub button { font:inherit; font-size:13px; font-weight:700; padding:8px 12px; border:0; background:none; color:var(--muted); border-bottom:3px solid transparent; cursor:pointer; }
  .adq-sub button[aria-selected="true"] { color:var(--accent); border-bottom-color:var(--accent); }
  .adq-prog { height:6px; background:var(--line); border-radius:4px; width:110px; margin-top:4px; overflow:hidden; } .adq-prog i { display:block; height:100%; background:var(--accent); }
  .adq-list td .mv { display:flex; flex-direction:column; gap:2px; } .adq-list td .mv button { font-size:11px; padding:0 6px; line-height:16px; }
  @media (max-width:700px) { table.adq-t .hm { display:none; } }`;
  document.head.appendChild(s);
}

/* ---------------- barra lateral y lista ---------------- */
// Grupos de trabajo con algún tablero que tenga la opción «Adquisición» en su columna Tipo.
const tablerosAdq = (sid) => (C?.S.boards || []).filter((b) => b.space_id === sid && (b.columns || []).some((c) => c.key === 'tipo' && (c.options || []).some((o) => o.label === TIPO)));
export function sideButton(sid, cur, ctx) {
  C = ctx || C; if (!tablerosAdq(sid).length) return '';
  const n = C.S.items.filter((i) => esAdq(i) && tablerosAdq(sid).some((b) => b.id === i.board_id) && !C.board(i.board_id).groups.find((g) => g.id === i.group_id)?.closed).length;
  return `<button data-adqv="adquisiciones" aria-current="${cur('adquisiciones', sid)}"><span>Adquisiciones</span>${n ? `<span class="n">${n}</span>` : ''}</button>`;
}
export function goView(sid) { C.S.view = { kind: 'adquisiciones', id: sid }; location.hash = 'adquisiciones-' + sid; }

const ordenar = (xs) => xs.slice().sort((a, z) => (a.data.adq_orden ?? 1e9) - (z.data.adq_orden ?? 1e9) || (a.position || 0) - (z.position || 0) || a.id - z.id);

export async function renderLista(el, sid, ctx) {
  C = ctx; css();
  const bs = tablerosAdq(sid);
  const fase = C.S.adqFase || 'abiertas';
  const todas = C.S.items.filter((i) => esAdq(i) && bs.some((b) => b.id === i.board_id));
  const cerrada = (i) => !!C.board(i.board_id).groups.find((g) => g.id === i.group_id)?.closed;
  const lista = ordenar(todas.filter((i) => fase === 'todas' ? true : fase === 'abiertas' ? !cerrada(i) : i.group_id === fase));
  const grupos = bs[0]?.groups || [];
  el.innerHTML = `<div class="page">${C.headHtml('Adquisiciones', 'Salones que estudiamos comprar, en el orden en que se trabajan. Cada una es una operación de tipo «Adquisición» colgada de su local.', bs.length ? '<button class="btn primary" id="adqnew">+ Nueva adquisición</button>' : '')}
    <div class="adq">
      <div class="adq-bar"><label>Fase <select id="adqf"><option value="abiertas" ${fase === 'abiertas' ? 'selected' : ''}>Abiertas</option>${grupos.map((g) => `<option value="${esc(g.id)}" ${fase === g.id ? 'selected' : ''}>${esc(g.title)}</option>`).join('')}<option value="todas" ${fase === 'todas' ? 'selected' : ''}>Todas</option></select></label><span class="grow"></span><span class="msg">${lista.length} ${lista.length === 1 ? 'adquisición' : 'adquisiciones'}</span></div>
      <div class="card" style="padding:0;overflow-x:auto"><table class="adq-t adq-list"><thead><tr><th>Orden</th><th>Adquisición · local</th><th>Fase</th><th>Documentos</th><th class="hm">Último contacto</th><th>Siguiente paso</th><th class="hm">Responsable</th></tr></thead>
      <tbody id="adqrows">${lista.map((it, i) => filaLista(it, i, lista.length)).join('') || `<tr><td colspan="7"><div class="empty">No hay adquisiciones${fase === 'abiertas' ? ' abiertas' : ''}. Crea una con «+ Nueva adquisición» o pon Tipo «Adquisición» en una operación.</div></td></tr>`}</tbody></table></div>
      <p class="msg">El orden se cambia con las flechas. Los documentos y el trato con el vendedor están en la pestaña «Adquisición» de cada ficha.</p>
    </div></div>`;
  C.bindMenu(el);
  el.querySelector('#adqf').onchange = (e) => { C.S.adqFase = e.target.value; renderLista(el, sid, C); };
  el.querySelector('#adqnew')?.addEventListener('click', () => nueva(bs[0]));
  el.querySelectorAll('[data-adqopen]').forEach((a) => a.onclick = (e) => { e.preventDefault(); C.openItem(+a.dataset.adqopen, { tab: 'adq' }); });
  el.querySelectorAll('[data-mv]').forEach((b) => b.onclick = async () => {
    const [id, d] = b.dataset.mv.split(':').map(Number); const i = lista.findIndex((x) => x.id === id); const j = i + d;
    if (i < 0 || j < 0 || j >= lista.length) return;
    const nueva = lista.slice(); [nueva[i], nueva[j]] = [nueva[j], nueva[i]];
    b.disabled = true;
    for (let k = 0; k < nueva.length; k++) if (nueva[k].data.adq_orden !== k + 1) await C.setField(nueva[k].id, 'adq_orden', k + 1);
    renderLista(el, sid, C);
  });
  if (lista.length) {
    const { data } = await C.sb.rpc('adq_resumen', { p_items: lista.map((x) => x.id) });
    (data || []).forEach((r) => {
      const td = el.querySelector(`[data-docs="${r.item_id}"]`); if (td) td.innerHTML = r.total ? `<b>${r.recibidos} de ${r.total}</b><div class="adq-prog"><i style="width:${Math.round(100 * r.recibidos / r.total)}%"></i></div>${r.vencidos ? `<div class="adq-late" style="font-size:12px">${r.vencidos} vencido${r.vencidos > 1 ? 's' : ''}</div>` : ''}${r.prioritarios_pend ? `<div style="font-size:12px;color:var(--muted)">${r.prioritarios_pend} prioritario${r.prioritarios_pend > 1 ? 's' : ''} pendiente${r.prioritarios_pend > 1 ? 's' : ''}</div>` : ''}` : '<span class="msg">Sin lista</span>';
      const uc = el.querySelector(`[data-uc="${r.item_id}"]`); if (uc) { const dias = r.ultimo ? Math.round((Date.now() - new Date(r.ultimo)) / 864e5) : null; uc.innerHTML = r.ultimo ? `${fd(r.ultimo)}${dias >= 7 ? `<div class="adq-late" style="font-size:12px">${dias} días sin contacto</div>` : ''}` : '<span class="msg">—</span>'; }
    });
  }
}
function filaLista(it, i, n) {
  const b = C.board(it.board_id); const g = b.groups.find((x) => x.id === it.group_id);
  const loc = it.data.local_id ? { nombre: C.salonName ? C.salonName(+it.data.local_id) : '' } : null;
  return `<tr><td><div style="display:flex;gap:6px;align-items:center"><b style="font-size:16px">${i + 1}</b><span class="mv"><button class="btn ghost sm" data-mv="${it.id}:-1" ${i === 0 ? 'disabled' : ''} aria-label="Subir">▲</button><button class="btn ghost sm" data-mv="${it.id}:1" ${i === n - 1 ? 'disabled' : ''} aria-label="Bajar">▼</button></span></div></td>
    <td><a href="#" data-adqopen="${it.id}"><b>${esc(it.name)}</b></a>${it.data.local_id ? `<div class="msg"><a href="#local-${+it.data.local_id}">Local ${esc(loc?.nombre || '#' + it.data.local_id)}</a></div>` : '<div class="msg">Sin local enlazado</div>'}${it.data.vendedor_nombre ? `<div class="msg">Vende: ${esc(it.data.vendedor_nombre)}</div>` : ''}</td>
    <td>${g ? `<span class="pill" style="background:${esc(g.color)}">${esc(g.title)}</span>` : ''}</td>
    <td data-docs="${it.id}"><span class="msg">…</span></td>
    <td class="hm" data-uc="${it.id}"><span class="msg">…</span></td>
    <td>${it.data.adq_siguiente ? `${esc(it.data.adq_siguiente)}<div class="msg">${it.data.adq_siguiente_fecha ? `<span class="${it.data.adq_siguiente_fecha < hoy() ? 'adq-late' : ''}">${fd(it.data.adq_siguiente_fecha)}</span>` : ''}${it.data.adq_siguiente_quien ? ' · ' + esc(quien(it.data.adq_siguiente_quien).split(' ')[0]) : ''}</div>` : '<span class="msg">—</span>'}</td>
    <td class="hm">${esc(quien(it.data.adq_responsable).split(' ')[0])}</td></tr>`;
}
async function nueva(b) {
  if (!b) return;
  const name = await C.ask('Nueva adquisición', 'Nombre (salón o sociedad que se compra)'); if (!name) return;
  const g = b.groups.find((x) => x.id === 'estudio') || b.groups[0];
  const orden = Math.max(0, ...C.S.items.filter(esAdq).map((i) => i.data.adq_orden || 0)) + 1;
  const it = await C.createItem(b, g.id, name, { data: { tipo: TIPO, titulo: name, adq_orden: orden } }); if (!it) return;
  const { error } = await C.sb.rpc('adq_iniciar', { p_item: it.id }); if (error) C.err(error);
  await refrescaFicha(it.id);
  C.openItem(it.id, { tab: 'adq' });
}
async function refrescaFicha(id) {
  const { data } = await C.sb.from('items').select('*').eq('id', id).maybeSingle();
  const it = C.S.items.find((i) => i.id === id); if (data && it) Object.assign(it, data);
}

/* ---------------- pestaña de la ficha ---------------- */
const T = {}; // estado de la pestaña por ficha: { sub, area, filtro, sel:Set, docs, ints, cargando }
export function tabHtml() { css(); return '<div class="adq" id="adqtab"><div class="empty">Cargando…</div></div>'; }
export async function bindTab(root, b, it, ctx, soloLectura) {
  C = ctx; css();
  const st = (T[it.id] ||= { sub: 'docs', area: 'Legal', filtro: 'todos', sel: new Set() });
  const [d, x] = await Promise.all([
    C.sb.from('adq_docs').select('*').eq('item_id', it.id).eq('company_id', C.S.me.company_id || 'provalliance').order('area').order('orden').order('id'),
    C.sb.from('adq_interacciones').select('*').eq('item_id', it.id).eq('company_id', C.S.me.company_id || 'provalliance').order('fecha', { ascending: false }),
  ]);
  if (d.error) return C.err(d.error);
  st.docs = d.data || []; st.ints = x.data || [];
  const en = await C.sb.from('adq_enlaces').select('id, creado_por, caduca_at, ultimo_uso_at, usos, created_at').eq('item_id', it.id).is('anulado_at', null).gt('caduca_at', new Date().toISOString()).order('created_at', { ascending: false });
  st.enlaces = en.error ? [] : (en.data || []);
  if (st.docs.length && !st.docs.some((r) => r.area === st.area)) st.area = st.docs[0].area;
  pinta(root, b, it, soloLectura);
}
async function recarga(root, b, it, soloLectura) { await refrescaFicha(it.id); await bindTab(root, b, it, C, soloLectura); }

function pinta(root, b, it, ro) {
  const box = root.querySelector('#adqtab'); if (!box) return;
  const st = T[it.id];
  const dis = ro ? 'disabled' : '';
  const miembros = (C.S.members || []).slice().sort((a, z) => String(a.name).localeCompare(String(z.name)));
  const opt = (sel) => '<option value="">—</option>' + miembros.map((m) => `<option value="${esc(m.email.toLowerCase())}" ${String(sel || '').toLowerCase() === m.email.toLowerCase() ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
  const D = it.data;
  const ficha = `<div class="card"><h3>Datos de la adquisición</h3><div class="adq-kv">
    <label>Responsable<select data-f="adq_responsable" ${dis}>${opt(D.adq_responsable)}</select></label>
    <label>Vendedor<input data-f="vendedor_nombre" value="${esc(D.vendedor_nombre || '')}" placeholder="Persona o sociedad" ${dis}></label>
    <label>Teléfono del vendedor<input data-f="vendedor_tel" value="${esc(D.vendedor_tel || '')}" inputmode="tel" ${dis}></label>
    <label>Correo del vendedor<input data-f="vendedor_email" type="email" value="${esc(D.vendedor_email || '')}" ${dis}></label>
    <label>Precio pedido (€)<input data-f="adq_pedido" data-num="1" value="${D.adq_pedido ?? ''}" inputmode="decimal" ${dis}></label>
    <label>Nuestra oferta (€)<input data-f="adq_oferta" data-num="1" value="${D.adq_oferta ?? ''}" inputmode="decimal" ${dis}></label>
    <label>Fecha objetivo de firma<input data-f="adq_fecha_firma" type="date" value="${esc(D.adq_fecha_firma || '')}" ${dis}></label>
  </div>${enlaceHtml(st, ro)}${D.local_id ? `<p class="msg">Local: <a href="#local-${+D.local_id}">abrir la ficha del local</a>. Para el estudio de inversión, usa Xima desde el local.</p>` : '<p class="msg">Enlaza el local en la pestaña Datos (columna «Local») para verlo en su ficha y en Xima.</p>'}</div>`;
  const sub = `<div class="adq-sub" role="tablist"><button data-sub="docs" aria-selected="${st.sub === 'docs'}">Documentos (${st.docs.filter((r) => ['recibido', 'revisado', 'incidencia'].includes(r.estado)).length}/${st.docs.filter((r) => r.estado !== 'no_aplica').length})</button><button data-sub="int" aria-selected="${st.sub === 'int'}">Vendedor e interacciones (${st.ints.length})</button></div>`;
  box.innerHTML = ficha + sub + (st.sub === 'docs' ? docsHtml(it, st, ro) : intHtml(it, st, ro, opt));
  bindPinta(root, b, it, ro);
}

function docsHtml(it, st, ro) {
  if (!st.docs.length) return `<div class="card"><p>Esta adquisición aún no tiene lista de documentos.</p>${ro ? '' : '<div><button class="btn primary" id="adqini">Cargar la lista estándar (financiera, legal y laboral)</button></div>'}</div>`;
  const cnt = (a) => { const xs = a === 'Todo' ? st.docs : st.docs.filter((r) => r.area === a); const v = xs.filter((r) => r.estado !== 'no_aplica'); return [xs.length, v.filter((r) => ['recibido', 'revisado', 'incidencia'].includes(r.estado)).length, v.length, xs.filter(vencido).length]; };
  const areas = [...AREAS.filter((a) => st.docs.some((r) => r.area === a)), 'Todo'];
  let xs = st.area === 'Todo' ? st.docs : st.docs.filter((r) => r.area === st.area);
  if (st.filtro === 'pendientes') xs = xs.filter((r) => ['por_pedir', 'pedido'].includes(r.estado));
  else if (st.filtro === 'vencidos') xs = xs.filter(vencido);
  else if (st.filtro === 'prioritarios') xs = xs.filter((r) => r.prioritario);
  else if (st.filtro === 'recibidos') xs = xs.filter((r) => ['recibido', 'revisado', 'incidencia'].includes(r.estado));
  let rows = ''; let blq = null;
  for (const r of xs) {
    const kb = (st.area === 'Todo' ? r.area + ' · ' : '') + r.bloque;
    if (kb !== blq) { blq = kb; rows += `<tr class="blq"><td colspan="5">${esc(kb)}</td></tr>`; }
    const [lb, bg, fg] = EST[r.estado] || EST.por_pedir;
    rows += `<tr class="${r.estado === 'no_aplica' ? 'na' : ''}">
      <td style="width:26px">${ro ? '' : `<input type="checkbox" data-sel="${r.id}" ${st.sel.has(r.id) ? 'checked' : ''} aria-label="Elegir">`}</td>
      <td><span class="tx">${esc(r.texto)}</span>${r.prioritario ? '<span class="adq-tag p">PRIORITARIO</span>' : ''}${r.tipo === 'pregunta' ? '<span class="adq-tag q">PREGUNTA</span>' : ''}
        ${r.quien || r.formato ? `<div class="adq-note">${esc([r.quien, r.formato].filter(Boolean).join(' · '))}</div>` : ''}
        ${r.respuesta ? `<div class="adq-note"><b>Respuesta:</b> ${esc(r.respuesta)}</div>` : ''}${r.nota ? `<div class="adq-note"><b>Nota:</b> ${esc(r.nota)}</div>` : ''}
        <div class="adq-files">${(r.archivos || []).map((u, k) => `<span><a href="#" data-sq="${esc(u)}">📎 ${esc(FS.refName(u))}</a>${ro ? '' : ` <button class="btn ghost sm" data-rmf="${r.id}:${k}" aria-label="Quitar archivo" title="Quitar">✕</button>`}</span>`).join('')}
        ${ro ? '' : `<label class="adq-up">⬆ Subir<input type="file" data-upf="${r.id}" multiple hidden></label><button class="btn ghost sm" data-nota="${r.id}">${r.tipo === 'pregunta' ? 'Respuesta / nota' : 'Nota'}</button>${r.plantilla_id ? '' : `<button class="btn ghost sm danger" data-del="${r.id}">Borrar</button>`}`}</div></td>
      <td>${ro ? `<span class="adq-est" style="background:${bg};color:${fg}">${lb}</span>` : `<select data-est="${r.id}" aria-label="Estado">${Object.entries(EST).map(([k, v]) => `<option value="${k}" ${k === r.estado ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>`}</td>
      <td class="hm">${r.pedido_at ? fd(r.pedido_at) : '—'}</td>
      <td>${ro ? (r.plazo ? fd(r.plazo) : '—') : `<input type="date" data-plazo="${r.id}" value="${esc(r.plazo || '')}" aria-label="Plazo">`}${vencido(r) ? '<div class="adq-late" style="font-size:12px">Vencido</div>' : ''}${r.recibido_at ? `<div class="msg">Recibido ${fd(r.recibido_at)}</div>` : ''}</td></tr>`;
  }
  const nsel = st.sel.size;
  return `<div class="adq-areas">${areas.map((a) => { const [n, rec, val, ven] = cnt(a); return `<button data-area="${esc(a)}" aria-pressed="${st.area === a}"><b>${esc(a)} · ${n}</b><span>${rec} de ${val} recibidos${ven ? ` · <span class="adq-late">${ven} vencidos</span>` : ''}</span></button>`; }).join('')}</div>
    <div class="adq-bar"><label>Mostrar <select id="adqfil">${[['todos', 'Todo'], ['pendientes', 'Pendientes'], ['vencidos', 'Vencidos'], ['prioritarios', 'Prioritarios'], ['recibidos', 'Recibidos']].map(([k, l]) => `<option value="${k}" ${st.filtro === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label><span class="grow"></span>
      ${ro ? '' : `<button class="btn sm" id="adqadd">+ Añadir documento o pregunta</button>`}</div>
    ${ro ? '' : `<div class="adq-bar card" style="padding:10px"><b>${nsel ? `${nsel} elegido${nsel > 1 ? 's' : ''}` : 'Elige líneas'}</b>
      <button class="btn sm" id="adqselall">Elegir los pendientes de esta vista</button>${nsel ? '<button class="btn ghost sm" id="adqselnone">Quitar selección</button>' : ''}<span class="grow"></span>
      <label>Plazo <input type="date" id="adqplazo" value="${esc(st.plazo || '')}"></label>
      <button class="btn primary sm" id="adqpedir" ${nsel ? '' : 'disabled'}>Pedir al vendedor</button>
      <button class="btn sm" data-bulk="recibido" ${nsel ? '' : 'disabled'}>Recibidos</button>
      <button class="btn sm" data-bulk="no_aplica" ${nsel ? '' : 'disabled'}>No aplica</button></div>`}
    <div class="card" style="padding:0;overflow-x:auto"><table class="adq-t"><thead><tr><th></th><th>Documento o pregunta</th><th>Estado</th><th class="hm">Pedido</th><th>Plazo</th></tr></thead><tbody>${rows || '<tr><td colspan="5"><div class="empty">Nada que mostrar con este filtro.</div></td></tr>'}</tbody></table></div>
    <p class="msg">«Pedir al vendedor» marca las líneas como pedidas con su plazo, prepara el correo en tu programa de correo con la lista y lo apunta en las interacciones. El aviso de vencidos llega a la campana del responsable.</p>`;
}

function intHtml(it, st, ro, opt) {
  const now = new Date(); now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return `${ro ? '' : `<div class="card"><h3>Registrar interacción</h3><form class="adq-form" id="adqint">
      <div class="row"><label>Tipo<select name="tipo">${Object.entries(TIPOS_INT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label>Fecha<input type="datetime-local" name="fecha" value="${now.toISOString().slice(0, 16)}"></label>
        <label>Con<input name="con" value="${esc(it.data.vendedor_nombre || '')}"></label>
        <label>Importe (€, en ofertas)<input name="importe" inputmode="decimal"></label></div>
      <label>Qué se habló<textarea name="resumen" required></textarea></label>
      <div class="row"><label>Siguiente paso<input name="siguiente" placeholder="Qué hay que hacer"></label>
        <label>Para cuándo<input type="date" name="siguiente_fecha"></label>
        <label>Quién<select name="siguiente_quien">${opt(yo())}</select></label></div>
      <div><button class="btn primary">Guardar</button></div></form></div>`}
    <div class="card"><h3>Historial con el vendedor</h3><div class="adq-tl">${st.ints.map((r) => `<div class="ev"><i></i><div class="b">
      <div><b>${esc(TIPOS_INT[r.tipo] || r.tipo)}</b> <span class="m">· ${esc(new Date(r.fecha).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }))} · ${esc(quien(r.autor))}${r.con ? ' con ' + esc(r.con) : ''}</span>${r.importe != null ? ` · <b>${fmtE(r.importe)}</b>` : ''}
      ${!ro && (r.autor === yo() || C.S.me.role === 'admin') ? `<button class="btn ghost sm danger" data-delint="${r.id}" style="float:right">Borrar</button>` : ''}</div>
      <div style="white-space:pre-wrap;margin-top:3px">${esc(r.resumen)}</div>
      ${r.siguiente ? `<div class="sg">Siguiente paso: ${esc(r.siguiente)}${r.siguiente_fecha ? ' · ' + fd(r.siguiente_fecha) : ''}${r.siguiente_quien ? ' · ' + esc(quien(r.siguiente_quien)) : ''}</div>` : ''}
    </div></div>`).join('') || '<div class="empty">Aún no hay interacciones.</div>'}</div></div>`;
}

function bindPinta(root, b, it, ro) {
  const st = T[it.id]; const box = root.querySelector('#adqtab'); const sb = C.sb;
  const re = () => pinta(root, b, it, ro);
  const rl = () => recarga(root, b, it, ro);
  const fallo = (e) => { C.err(e); rl(); };
  box.querySelectorAll('[data-sub]').forEach((x) => x.onclick = () => { st.sub = x.dataset.sub; re(); });
  box.querySelectorAll('[data-area]').forEach((x) => x.onclick = () => { st.area = x.dataset.area; st.sel.clear(); re(); });
  const fil = box.querySelector('#adqfil'); if (fil) fil.onchange = () => { st.filtro = fil.value; re(); };
  box.querySelectorAll('[data-enl]').forEach((x) => x.onclick = async () => {
    const k = x.dataset.enl;
    if (k === 'copiar') { try { await navigator.clipboard.writeText(st.link); C.toast('Enlace copiado'); } catch { box.querySelector('.adq-link input')?.select(); } return; }
    x.disabled = true;
    if (k === 'crear') { if (await nuevoEnlace(it)) C.toast('Enlace creado: cópialo y mándaselo al vendedor'); }
    if (k === 'anular') { const { error } = await sb.rpc('adq_enlace_anular', { p_item: it.id }); if (error) return fallo(error); st.link = null; C.toast('Enlaces anulados: el vendedor ya no puede entrar'); }
    rl();
  });
  if (ro) return;
  box.querySelectorAll('[data-f]').forEach((inp) => inp.onchange = async () => {
    let v = inp.value.trim();
    if (inp.dataset.num) { v = v === '' ? null : Number(v.replace(/\./g, '').replace(',', '.')); if (v != null && !Number.isFinite(v)) return C.toast('Escribe un importe válido'); }
    await C.setField(it.id, inp.dataset.f, v === '' ? null : v);
  });
  box.querySelector('#adqini')?.addEventListener('click', async (e) => {
    e.target.disabled = true; const { data, error } = await sb.rpc('adq_iniciar', { p_item: it.id });
    if (error) return fallo(error); C.toast(`${data} líneas cargadas`); rl();
  });
  box.querySelectorAll('[data-sel]').forEach((c) => c.onchange = () => { const id = +c.dataset.sel; c.checked ? st.sel.add(id) : st.sel.delete(id); re(); });
  box.querySelector('#adqselall')?.addEventListener('click', () => {
    const xs = (st.area === 'Todo' ? st.docs : st.docs.filter((r) => r.area === st.area)).filter((r) => ['por_pedir', 'pedido'].includes(r.estado));
    xs.forEach((r) => st.sel.add(r.id)); re();
  });
  box.querySelector('#adqselnone')?.addEventListener('click', () => { st.sel.clear(); re(); });
  const pl = box.querySelector('#adqplazo'); if (pl) pl.onchange = () => { st.plazo = pl.value; };
  const cambia = async (ids, cambios, msg) => { const { error } = await sb.rpc('adq_doc_cambiar', { p_ids: ids, p_cambios: cambios }); if (error) return fallo(error); if (msg) C.toast(msg); rl(); };
  box.querySelectorAll('[data-est]').forEach((s) => s.onchange = () => cambia([+s.dataset.est], { estado: s.value }));
  box.querySelectorAll('[data-plazo]').forEach((s) => s.onchange = () => cambia([+s.dataset.plazo], { plazo: s.value || null }));
  box.querySelectorAll('[data-bulk]').forEach((x) => x.onclick = async () => { const ids = [...st.sel]; st.sel.clear(); await cambia(ids, { estado: x.dataset.bulk }, `${ids.length} líneas actualizadas`); });
  box.querySelector('#adqpedir')?.addEventListener('click', () => pedir(it, [...st.sel], st.plazo, rl));
  box.querySelectorAll('[data-nota]').forEach((x) => x.onclick = async () => {
    const r = st.docs.find((d) => d.id === +x.dataset.nota); if (!r) return;
    const campo = r.tipo === 'pregunta' ? 'respuesta' : 'nota';
    const v = await C.ask(r.tipo === 'pregunta' ? 'Respuesta del vendedor' : 'Nota', r.texto, r[campo] || ''); if (v == null) return;
    cambia([r.id], { [campo]: v });
  });
  box.querySelectorAll('[data-del]').forEach((x) => x.onclick = async () => {
    if (!(await C.confirmBox('¿Borrar esta línea?', 'Se quita de esta adquisición. Queda apuntado en el registro.'))) return;
    const { error } = await sb.rpc('adq_doc_borrar', { p_id: +x.dataset.del }); if (error) return fallo(error); rl();
  });
  box.querySelectorAll('[data-upf]').forEach((inp) => inp.onchange = async () => {
    const r = st.docs.find((d) => d.id === +inp.dataset.upf); if (!r || !inp.files.length) return;
    C.toast('Subiendo…');
    try {
      const refs = []; for (const f of inp.files) refs.push(await FS.teamStorage(sb).upload(b.id, it.id, f));
      const est = ['por_pedir', 'pedido'].includes(r.estado) ? { estado: 'recibido' } : {};
      await cambia([r.id], { archivos: [...(r.archivos || []), ...refs], ...est }, refs.length > 1 ? `${refs.length} archivos subidos` : 'Archivo subido');
    } catch (e) { fallo(e); }
  });
  box.querySelectorAll('[data-rmf]').forEach((x) => x.onclick = async () => {
    const [id, k] = x.dataset.rmf.split(':').map(Number); const r = st.docs.find((d) => d.id === id); if (!r) return;
    if (!(await C.confirmBox('¿Quitar el archivo?', FS.refName(r.archivos[k])))) return;
    const ref = r.archivos[k]; const arch = r.archivos.filter((_, i) => i !== k);
    await cambia([id], { archivos: arch }); try { await FS.teamStorage(sb).remove(ref); } catch {}
  });
  box.querySelector('#adqadd')?.addEventListener('click', async () => {
    const t = await C.ask('Añadir a la lista', 'Documento o pregunta'); if (!t) return;
    const area = st.area === 'Todo' ? 'Otros' : st.area;
    const pregunta = /\?\s*$/.test(t) || /^¿/.test(t);
    const { error } = await sb.rpc('adq_doc_nuevo', { p_item: it.id, p_area: area, p_bloque: 'Añadidos', p_texto: t, p_tipo: pregunta ? 'pregunta' : 'documento', p_prioritario: false });
    if (error) return fallo(error); rl();
  });
  const f = box.querySelector('#adqint');
  if (f) f.onsubmit = async (e) => {
    e.preventDefault(); const fdx = Object.fromEntries(new FormData(f).entries());
    if (fdx.importe) { const n = Number(String(fdx.importe).replace(/\./g, '').replace(',', '.')); if (!Number.isFinite(n)) return C.toast('Importe no válido'); fdx.importe = n; }
    if (fdx.fecha) fdx.fecha = new Date(fdx.fecha).toISOString();
    f.querySelector('button').disabled = true;
    const { error } = await sb.rpc('adq_interaccion_nueva', { p_item: it.id, p_datos: fdx });
    if (error) return fallo(error); C.toast('Interacción guardada'); rl();
  };
  box.querySelectorAll('[data-delint]').forEach((x) => x.onclick = async () => {
    if (!(await C.confirmBox('¿Borrar la interacción?', 'Queda apuntado en el registro.'))) return;
    const { error } = await sb.rpc('adq_interaccion_borrar', { p_id: +x.dataset.delint }); if (error) return fallo(error); rl();
  });
}

// Enlace privado para que el vendedor suba los documentos pedidos (vendedor.html). El token solo se ve al crearlo.
const urlVendedor = (tok) => location.origin + location.pathname.replace(/[^/]*$/, '') + 'vendedor.html?t=' + encodeURIComponent(tok);
function enlaceHtml(st, ro) {
  const xs = st.enlaces || [];
  const uso = xs.find((e) => e.ultimo_uso_at);
  return `<div class="adq-enl"><b>Página del vendedor</b> <span class="msg" style="display:inline">${xs.length
    ? `${xs.length === 1 ? 'Un enlace activo' : xs.length + ' enlaces activos'} hasta el ${fd(xs[0].caduca_at)}${uso ? ` · entró por última vez el ${fd(uso.ultimo_uso_at)}` : ' · aún no ha entrado'}`
    : 'Sin enlace activo. Se crea solo al pulsar «Pedir al vendedor».'}</span>
    ${st.link ? `<div class="adq-link"><input readonly value="${esc(st.link)}"><button class="btn sm" data-enl="copiar">Copiar</button></div>` : ''}
    ${ro ? '' : `<div><button class="btn sm" data-enl="crear">${xs.length ? 'Crear otro enlace' : 'Crear enlace'}</button>${xs.length ? ' <button class="btn sm" data-enl="anular">Anular enlaces</button>' : ''}</div>`}</div>`;
}
async function nuevoEnlace(it) {
  const { data, error } = await C.sb.rpc('adq_enlace_crear', { p_item: it.id, p_dias: 60 });
  if (error) { C.err(error); return null; }
  return (T[it.id].link = urlVendedor(data));
}

// Pide al vendedor las líneas elegidas: las marca como pedidas con su plazo, abre el correo con la lista
// (desde el programa de correo de quien pide) y lo apunta como interacción.
async function pedir(it, ids, plazo, rl) {
  const st = T[it.id]; if (!ids.length) return;
  const xs = st.docs.filter((r) => ids.includes(r.id));
  const { error } = await C.sb.rpc('adq_doc_cambiar', { p_ids: ids, p_cambios: { estado: 'pedido', ...(plazo ? { plazo } : {}) } });
  if (error) return C.err(error);
  const link = st.link || await nuevoEnlace(it);
  let txt = `Hola${it.data.vendedor_nombre ? ' ' + it.data.vendedor_nombre : ''}:\n\nPara avanzar con el estudio de la compra, necesitamos la siguiente documentación${plazo ? ` antes del ${fd(plazo)}` : ''}:\n`;
  let blq = null;
  for (const r of xs) { const k = r.area + ' · ' + r.bloque; if (k !== blq) { blq = k; txt += `\n${k.toUpperCase()}\n`; } txt += `- ${r.texto}${r.tipo === 'pregunta' ? ' (contestar por escrito)' : ''}\n`; }
  txt += link ? `\nPuede subir cada documento y contestar las preguntas en esta página privada (no la reenvíe, da acceso a la lista; vale 60 días):\n${link}\n` : '';
  txt += '\nCualquier duda, quedo a su disposición.\n\nUn saludo.';
  const asunto = `Documentación para la compra · ${it.name}`;
  await C.sb.rpc('adq_interaccion_nueva', { p_item: it.id, p_datos: { tipo: 'correo', con: it.data.vendedor_nombre || '', resumen: `Pedidos ${xs.length} documentos/preguntas${plazo ? ` con plazo ${fd(plazo)}` : ''}.` } });
  st.sel.clear();
  try { await navigator.clipboard.writeText(txt); } catch {}
  const to = it.data.vendedor_email || '';
  const url = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(txt)}`;
  if (url.length < 1900) location.href = url;
  C.toast(url.length < 1900 ? 'Correo preparado (también copiado)' : 'Lista copiada: pégala en un correo al vendedor');
  rl();
}
