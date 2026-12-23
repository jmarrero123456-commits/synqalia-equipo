/* Synqalia · Mi trabajo: «Obras para aprobar»
   Tarjeta en Inicio con las obras de Works que esperan aprobación (data.aprobacion.estado = 'pedida').
   Solo la ve un administrador; decidir pasa por la función obra_decidir del servidor (comprueba el rol y deja auditoría). */
(function () {
  'use strict';
  const DEC = { aprobada: 'Aprobar', otra_oferta: 'Otra oferta', pospuesta: 'Posponer', rechazada: 'Rechazar' };
  const eur = (n) => (n == null || n === '' ? '—' : Number(n).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' }));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let admin = null, salones = {}, busy = false, timer = null;

  function css() {
    if (document.getElementById('oa-css')) return;
    const s = document.createElement('style'); s.id = 'oa-css';
    s.textContent = `
    .oa-list { display:grid; gap:8px; }
    .oa-r { border:1px solid var(--line, #dfe3ee); border-radius:12px; padding:10px 12px; display:grid; gap:6px; }
    .oa-r .t { font-weight:700; color:inherit; text-decoration:none; } .oa-r .t:hover { text-decoration:underline; }
    .oa-r .d { font-size:12.5px; opacity:.75; }
    .oa-r .a { display:flex; gap:6px; flex-wrap:wrap; }
    .oa-r .a button { font:inherit; font-size:12.5px; border:1px solid var(--line, #dfe3ee); background:transparent; color:inherit; border-radius:8px; padding:5px 10px; cursor:pointer; }
    .oa-r .a button.p { background:#0f766e; border-color:#0f766e; color:#fff; font-weight:700; }
    .oa-r .a button.x { color:#c62f3b; }
    .oa-r .a button:disabled { opacity:.5; cursor:default; }`;
    document.head.appendChild(s);
  }
  function slot() {
    let card = document.getElementById('oa-card');
    if (card) return card;
    const day = document.querySelector('.in-day'); if (!day) return null;
    card = document.createElement('section'); card.className = 'in-card'; card.id = 'oa-card'; card.hidden = true;
    card.setAttribute('aria-label', 'Obras para aprobar');
    const next = document.getElementById('in-next');
    if (next && next.parentNode === day) next.after(card); else day.prepend(card);
    return card;
  }
  async function esAdmin(sb) {
    if (admin != null) return admin;
    const { data: u } = await sb.auth.getUser(); const email = (u && u.user && u.user.email || '').toLowerCase();
    if (!email) return false;
    const { data } = await sb.from('members').select('role').ilike('email', email).maybeSingle();
    admin = !!data && data.role === 'admin'; return admin;
  }
  async function cargar() {
    const sb = window.__sb; if (!sb || busy) return; busy = true;
    try {
      if (!(await esAdmin(sb))) return;
      const { data, error } = await sb.from('items').select('id,board_id,name,data,updated_at').eq('data->aprobacion->>estado', 'pedida').is('parent_id', null).order('updated_at', { ascending: false }).limit(30);
      if (error) return;
      const ids = [...new Set((data || []).map((i) => i.data && i.data.salon).filter(Boolean))].filter((id) => !(id in salones));
      if (ids.length) { const r = await sb.from('salones').select('id,nombre').in('id', ids); (r.data || []).forEach((s) => { salones[s.id] = s.nombre; }); }
      pintar(data || []);
    } finally { busy = false; }
  }
  function pintar(list) {
    const card = slot(); if (!card) return;
    css();
    card.hidden = !list.length;
    if (!list.length) { card.replaceChildren(); return; }
    const total = list.reduce((a, i) => a + (Number((i.data.aprobacion || {}).importe ?? i.data.presupuesto_total) || 0), 0);
    card.innerHTML = `<div class="in-h"><h2>Obras para aprobar</h2><a class="in-link" href="./?z=equipo#space-works">Works ›</a></div>
      <p style="margin:0 2px 8px;font-size:13px;opacity:.75">${list.length} obra${list.length === 1 ? '' : 's'} · ${eur(total)}</p>
      <div class="oa-list">${list.map((i) => { const ap = i.data.aprobacion || {}; const f = i.data.quien_paga === 'Franquiciado' || i.data.origen === 'Franquiciado';
        return `<div class="oa-r" data-id="${i.id}"><a class="t" href="./?z=equipo&item=${i.id}#board-${i.board_id}">${esc(i.name)}</a>
          <span class="d">${eur(ap.importe ?? i.data.presupuesto_total)}${i.data.salon && salones[i.data.salon] ? ' · ' + esc(salones[i.data.salon]) : ''}${f ? ' · paga el franquiciado' : ''}${i.data.proveedor ? ' · ' + esc(i.data.proveedor) : ''}</span>
          <span class="a">${Object.entries(DEC).map(([k, l]) => `<button type="button" data-d="${k}" class="${k === 'aprobada' ? 'p' : k === 'rechazada' ? 'x' : ''}">${l}</button>`).join('')}</span></div>`; }).join('')}</div>`;
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('#oa-card [data-d]'); if (!b) return;
    const row = b.closest('[data-id]'); const id = Number(row.dataset.id); const d = b.dataset.d;
    let nota = null;
    if (d !== 'aprobada') { nota = window.prompt(d === 'pospuesta' ? 'Motivo o hasta cuándo' : 'Comentario para Olga', ''); if (nota === null) return; }
    row.querySelectorAll('button').forEach((x) => { x.disabled = true; });
    const { error } = await window.__sb.rpc('obra_decidir', { p_item: id, p_decision: d, p_nota: nota || null });
    if (error) { row.querySelectorAll('button').forEach((x) => { x.disabled = false; }); window.alert('No se ha podido guardar: ' + error.message); return; }
    cargar(); window.dispatchEvent(new Event('sq-avisos-leidos')); // baja el número de la franja
  });
  function arranca() {
    if (!window.__sb || !document.querySelector('.in-day')) { setTimeout(arranca, 1500); return; }
    cargar();
    window.addEventListener('sq-avisos', () => setTimeout(cargar, 600)); // decidida desde la franja
    clearInterval(timer); timer = setInterval(cargar, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arranca); else arranca();
})();
