/* Synqalia · Inicio: «Avisos»
   - Decisiones sobre lo que has pedido (obra aprobada o rechazada, presupuesto devuelto, saldo de IA…)
     y peticiones que te llegan para aprobar (desde el 15/12/2026; disparadores de 20261215100000_avisos_decisiones.sql).
   - Actualizaciones del equipo en las que te han mencionado (@persona o @tablero) o han respondido a algo tuyo.
   Pulsar te lleva a la ficha (o a la pantalla de la decisión). Los avisos los crea el servidor; aquí solo se
   leen y se marcan como leídos. El sobre y la campana de arriba (campana.js) enseñan los mismos avisos, separados. */
(function () {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TIPO = { mencion: 'te ha mencionado', tablero: 'ha avisado a todo el tablero', respuesta: 'ha respondido' };
  let busy = false, timer = null, verTodo = false, members = null, boards = null, chan = null;

  function css() {
    if (document.getElementById('av-css')) return;
    const s = document.createElement('style'); s.id = 'av-css';
    s.textContent = `
    .av-list { display:grid; gap:6px; }
    .av-r { display:grid; grid-template-columns:30px 1fr auto; gap:10px; align-items:start; padding:9px 10px; border:1px solid var(--line, #dfe3ee); border-radius:12px; color:inherit; text-decoration:none; }
    .av-r:hover { border-color:#0073ea; }
    .av-r.nl { background:rgba(0,115,234,.06); border-color:rgba(0,115,234,.35); }
    .av-r .ic { width:30px; height:30px; border-radius:50%; display:grid; place-items:center; color:#fff; font-size:12px; font-weight:700; }
    .av-r .h { font-size:13px; } .av-r .h b { font-weight:700; }
    .av-r .w { font-size:12px; opacity:.7; margin-top:1px; }
    .av-r .x { font-size:13px; margin-top:4px; opacity:.9; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; white-space:pre-wrap; }
    .av-r .t { font-size:11.5px; opacity:.6; white-space:nowrap; }
    .av-tools { display:flex; gap:8px; align-items:center; }
    .av-tools button { font:inherit; font-size:12.5px; border:1px solid var(--line, #dfe3ee); background:transparent; color:inherit; border-radius:8px; padding:3px 9px; cursor:pointer; }
    .av-tools button.on { border-color:#0073ea; color:#0073ea; font-weight:700; }
    .av-n { background:#0073ea; color:#fff; border-radius:999px; padding:1px 8px; font-size:12px; font-weight:700; margin-left:6px; }`;
    document.head.appendChild(s);
  }
  function slot() {
    let card = document.getElementById('av-card');
    if (card) return card;
    const day = document.querySelector('.in-day'); if (!day) return null;
    card = document.createElement('section'); card.className = 'in-card'; card.id = 'av-card'; card.hidden = true;
    card.setAttribute('aria-label', 'Avisos');
    const next = document.getElementById('in-next');
    if (next && next.parentNode === day) next.after(card); else day.prepend(card);
    return card;
  }
  const ago = (t) => { const s = (Date.now() - new Date(t)) / 1000; if (s < 60) return 'ahora'; if (s < 3600) return Math.floor(s / 60) + ' min'; if (s < 86400) return Math.floor(s / 3600) + ' h'; if (s < 86400 * 7) return Math.floor(s / 86400) + ' d'; return new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }); };
  const ini = (n) => String(n || '?').split(/[\s.@]+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');

  async function cargar() {
    const sb = window.__sb; if (!sb || busy) return; busy = true;
    try {
      if (!members) { const r = await sb.from('members').select('email,name,color'); members = {}; (r.data || []).forEach((m) => { members[m.email.toLowerCase()] = m; }); }
      if (!boards) { const r = await sb.from('boards').select('id,name'); boards = {}; (r.data || []).forEach((b) => { boards[b.id] = b.name; }); }
      let q = sb.from('avisos').select('id,tipo,titulo,texto,enlace,item_id,board_id,actor_email,created_at,read_at,comment:comments(body),item:items(name,parent_id)').order('created_at', { ascending: false }).limit(verTodo ? 60 : 30);
      const A = window.SQAvisos; if (A) q = q.or(A.NO_SEG); // los de seguridad van en Seguridad y descargas (ver campana.js)
      if (!verTodo) q = q.is('read_at', null);
      const { data, error } = await q;
      if (error) return;
      let pend = []; try { const pr = await sb.rpc('mis_pendientes'); if (!pr.error && Array.isArray(pr.data)) pend = pr.data; } catch (e) {}
      const lista = A ? A.sinRepetir(data || [], pend) : data || [];
      let sinLeer = lista.filter((a) => !a.read_at).length;
      if (verTodo) { let cq = sb.from('avisos').select('id', { count: 'exact', head: true }).is('read_at', null); if (A) cq = cq.or(A.NO_SEG); const r = await cq; sinLeer = r.count || 0; }
      pintar(lista, sinLeer, pend);
      suscribir(sb);
    } finally { busy = false; }
  }
  function pintar(list, sinLeer, pend = []) {
    const card = slot(); if (!card) return;
    css();
    card.hidden = !list.length && !pend.length && !verTodo;
    if (card.hidden) { card.replaceChildren(); return; }
    card.innerHTML = `<div class="in-h"><h2>Avisos${sinLeer ? `<span class="av-n">${sinLeer}</span>` : ''}</h2>
      <span class="av-tools"><button type="button" data-av="pend" class="${verTodo ? '' : 'on'}">Sin leer</button><button type="button" data-av="todo" class="${verTodo ? 'on' : ''}">Todas</button>${sinLeer ? '<button type="button" data-av="leer">Marcar todo leído</button>' : ''}</span></div>
      ${pend.length ? `<div class="av-list" style="margin-bottom:8px">${pend.map((p) => `<a class="av-r nl" href="${esc(p.enlace)}" style="background:rgba(226,68,92,.06)">
          <span class="ic" style="background:#e2445c;font-size:14px">!</span>
          <span><span class="h"><b>Te toca decidir:</b> ${esc(p.titulo)}</span>
          <span class="x" style="display:block">${esc(p.texto)}${p.de ? ' · pide ' + esc(p.de) : ''}</span></span>
          <span class="t">${ago(p.desde)}</span></a>`).join('')}</div>` : ''}
      <div class="av-list">${list.map((a) => {
        if (a.titulo) {
          const A = window.SQAvisos; const c = A ? A.tono(a) : ['•', '#8891aa'];
          return `<a class="av-r${a.read_at ? '' : ' nl'}" data-aid="${a.id}" href="${esc(a.enlace || (a.item_id ? `./?z=equipo&item=${a.item_id}#board-${a.board_id}` : 'mi.html'))}">
          <span class="ic" style="background:${esc(c[1])};font-size:14px">${esc(c[0])}</span>
          <span><span class="h"><b>${esc(a.titulo)}</b></span>
          <span class="x" style="display:block">${esc(a.texto || '')}</span></span>
          <span class="t">${ago(a.created_at)}</span></a>`;
        }
        const m = members[(a.actor_email || '').toLowerCase()] || {}; const nm = m.name || a.actor_email;
        return `<a class="av-r${a.read_at ? '' : ' nl'}" data-aid="${a.id}" href="./?z=equipo&item=${a.item_id}&com=1#board-${a.board_id}">
          <span class="ic" style="background:${esc(m.color || '#8891aa')}">${esc(ini(nm))}</span>
          <span><span class="h"><b>${esc(nm.split(' ')[0])}</b> ${TIPO[a.tipo] || ''}</span>
          <span class="w" style="display:block">${esc(boards[a.board_id] || '')} · ${a.item?.parent_id ? '↳ ' : ''}${esc(a.item?.name || '')}</span>
          <span class="x" style="display:block">${esc(a.comment?.body || '')}</span></span>
          <span class="t">${ago(a.created_at)}</span></a>`; }).join('') || '<p style="margin:4px 2px;font-size:13px;opacity:.7">No tienes avisos pendientes.</p>'}</div>`;
  }
  function suscribir(sb) {
    if (chan) return;
    chan = sb.channel('avisos-inicio').on('postgres_changes', { event: '*', schema: 'public', table: 'avisos' }, () => { clearTimeout(timer._t); timer._t = setTimeout(cargar, 600); }).subscribe();
  }
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('#av-card [data-av]');
    if (t) {
      e.preventDefault();
      if (t.dataset.av === 'leer') { let u = window.__sb.from('avisos').update({ read_at: new Date().toISOString() }).is('read_at', null); if (window.SQAvisos) u = u.or(window.SQAvisos.NO_SEG); await u; leidos(); }
      else verTodo = t.dataset.av === 'todo';
      cargar(); return;
    }
    const a = e.target.closest('#av-card [data-aid]');
    if (a) {
      // Se marca leído antes de salir de la página (si no, el navegador corta la petición)
      e.preventDefault(); const go = a.getAttribute('href');
      try { await window.__sb.from('avisos').update({ read_at: new Date().toISOString() }).eq('id', Number(a.dataset.aid)).is('read_at', null); } catch (er) {}
      leidos(); location.href = go;
    }
  });
  // La campana y esta tarjeta se avisan entre sí al marcar como leído
  function leidos() { try { window.dispatchEvent(new CustomEvent('sq-avisos-leidos')); } catch (e) {} }
  window.addEventListener('sq-avisos', () => { clearTimeout(timer && timer._t); if (timer) timer._t = setTimeout(cargar, 600); });
  function arranca() {
    if (!window.__sb || !document.querySelector('.in-day')) { setTimeout(arranca, 1500); return; }
    timer = {};
    cargar();
    setInterval(cargar, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arranca); else arranca();
})();
