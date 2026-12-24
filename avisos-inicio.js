/* Synqalia · Inicio: «Avisos»
   Lo mismo que los iconos de arriba (campana.js, función mis_avisos), en una tarjeta:
   - «Te toca decidir»: cuántas peticiones hay de cada departamento; pulsar abre esas en la franja,
   - los documentos que esperan tu firma,
   - lo que te toca decidir (las obras de Works no: tienen al lado su tarjeta con los botones, obras-aprobar.js),
   - los vencimientos (tus tareas no: ya están en Inicio),
   - los mensajes: decisiones sobre lo que has pedido, comunicados, menciones y respuestas.
   Pulsar te lleva a la ficha (o a la pantalla de la decisión). Los avisos los crea el servidor; aquí solo se leen y se marcan. */
(function () {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TIPO = { mencion: 'te ha mencionado', tablero: 'ha avisado a todo el tablero', respuesta: 'ha respondido' };
  let busy = false, timer = null, verTodo = false, sinLeer = [], members = null, boards = null, chan = null;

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
    .av-dep { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:10px; }
    .av-dep button { display:flex; align-items:center; gap:8px; min-height:44px; padding:5px 13px 5px 7px; border:1px solid var(--line, #dfe3ee); border-radius:12px; background:transparent; color:inherit; font:inherit; font-size:13.5px; font-weight:700; cursor:pointer; }
    .av-dep button:hover { border-color:#0073ea; }
    .av-dep .ic { width:30px; height:30px; border-radius:50%; display:grid; place-items:center; color:#fff; }
    .av-dep em { font-style:normal; font-weight:800; font-size:16px; color:#d6334c; }
    .av-r .ic.sq-dp { color:#fff; }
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
      const A = window.SQAvisos; if (!A) return;
      const { data: d, error } = await A.leer(sb);
      if (error || !d) return;
      const venc = d.alarmas.filter((a) => a.tipo !== 'tareas' && a.tipo !== 'nota' && (verTodo || !a.leido));
      sinLeer = d.sin_leer.concat(venc.filter((a) => a.tipo === 'aviso' && !a.leido).map((a) => a.id));
      pintar(d.mensajes.filter((a) => verTodo || !a.read_at), d.peticiones.filter((p) => p.tipo !== 'obra'), venc, A.deptos(d.peticiones), A.firmas(d));
      suscribir(sb);
    } finally { busy = false; }
  }
  function pintar(list, pend, venc, deps, firmas) {
    const card = slot(); if (!card || card.querySelector('.sq-dec[data-modo]')) return; // decidiendo una petición: no se repinta
    css(); window.SQAvisos.css();
    card.hidden = !firmas.length && !list.length && !pend.length && !venc.length && !deps.length && !verTodo;
    if (card.hidden) { card.replaceChildren(); return; }
    card.innerHTML = `<div class="in-h"><h2>Avisos${sinLeer.length ? `<span class="av-n">${sinLeer.length}</span>` : ''}</h2>
      <span class="av-tools"><button type="button" data-av="pend" class="${verTodo ? '' : 'on'}">Sin leer</button><button type="button" data-av="todo" class="${verTodo ? 'on' : ''}">Todas</button>${sinLeer.length ? '<button type="button" data-av="leer">Marcar todo leído</button>' : ''}</span></div>
      ${firmas.length ? `<div class="av-list" style="margin-bottom:8px">${firmas.map((f) => `<a class="av-r nl" href="${esc(window.SQAvisos.hrefFirma(f))}" style="background:rgba(226,68,92,.06)">
          <span class="ic" style="background:#b0356f;font-size:14px">✎</span>
          <span><span class="h"><b>Te toca firmar:</b> ${esc(f.titulo)}</span><span class="x" style="display:block">${esc(f.texto || '')}</span></span>
          <span class="t">${ago(f.desde)}</span></a>`).join('')}</div>` : ''}
      ${deps.length ? `<div class="av-dep" role="group" aria-label="Te toca decidir">${deps.map((x) => `<button type="button" data-dep="${x.k}">${window.SQAvisos.redondo(x.k)}${esc(x.nombre)} <em>${x.n}</em></button>`).join('')}</div>` : ''}
      ${pend.length ? `<div class="av-list" style="margin-bottom:8px">${pend.map((p) => `<a class="av-r nl" href="${esc(window.SQAvisos.href(p))}" style="background:rgba(226,68,92,.06)">
          ${window.SQAvisos.redondo(window.SQAvisos.depto(p))}
          <span><span class="h"><b>Te toca decidir:</b> ${esc(p.titulo)}</span>
          <span class="x" style="display:block">${esc(p.texto)}${p.de ? ' · pide ' + esc(p.de) : ''}</span></span>
          <span class="t">${ago(p.desde)}</span></a>${window.SQAvisos.decidir(p)}`).join('')}</div>` : ''}
      ${venc.length ? `<div class="av-list" style="margin-bottom:8px">${venc.map((a) => `<a class="av-r${a.leido ? '' : ' nl'}"${a.tipo === 'aviso' ? ` data-aid="${a.id}"` : ''} href="${esc(a.enlace ? window.SQAvisos.href(a) : './?z=equipo')}">
          <span class="ic" style="background:#fdab3d;font-size:14px">!</span>
          <span><span class="h"><b>${esc(a.titulo)}</b></span><span class="x" style="display:block">${esc(a.texto || '')}</span></span>
          <span class="t">${ago(a.desde)}</span></a>`).join('')}</div>` : ''}
      <div class="av-list">${list.map((a) => {
        if (a.titulo) {
          const A = window.SQAvisos; const c = A ? A.tono(a) : ['•', '#8891aa'];
          return `<a class="av-r${a.read_at ? '' : ' nl'}" data-aid="${a.id}" href="${esc(a.enlace ? window.SQAvisos.href(a) : a.item_id ? `./?z=equipo&item=${a.item_id}#board-${a.board_id}` : 'mi.html')}">
          <span class="ic" style="background:${esc(c[1])};font-size:14px">${esc(c[0])}</span>
          <span><span class="h"><b>${esc(a.titulo)}</b></span>
          <span class="x" style="display:block">${esc(a.texto || '')}</span></span>
          <span class="t">${ago(a.created_at)}</span></a>`;
        }
        const m = members[(a.actor_email || '').toLowerCase()] || {}; const nm = m.name || a.actor_email;
        return `<a class="av-r${a.read_at ? '' : ' nl'}" data-aid="${a.id}" href="./?z=equipo&item=${a.item_id}&com=1#board-${a.board_id}">
          <span class="ic" style="background:${esc(m.color || '#8891aa')}">${esc(ini(nm))}</span>
          <span><span class="h"><b>${esc(nm.split(' ')[0])}</b> ${TIPO[a.tipo] || ''}</span>
          <span class="w" style="display:block">${esc(boards[a.board_id] || '')} · ${esc(a.ficha || '')}</span>
          <span class="x" style="display:block">${esc(a.comentario || '')}</span></span>
          <span class="t">${ago(a.created_at)}</span></a>`; }).join('') || (firmas.length || pend.length || venc.length || deps.length ? '' : '<p style="margin:4px 2px;font-size:13px;opacity:.7">No tienes avisos pendientes.</p>')}</div>`;
  }
  function suscribir(sb) {
    if (chan) return;
    chan = sb.channel('avisos-inicio').on('postgres_changes', { event: '*', schema: 'public', table: 'avisos' }, () => { clearTimeout(timer._t); timer._t = setTimeout(cargar, 600); }).subscribe();
  }
  document.addEventListener('click', async (e) => {
    const dep = e.target.closest('#av-card [data-dep]');
    if (dep) { setTimeout(() => window.SQAvisos.abrir(dep.dataset.dep), 0); return; } // después de este clic: si no, la franja lo toma por un clic fuera y cierra
    const t = e.target.closest('#av-card [data-av]');
    if (t) {
      e.preventDefault();
      if (t.dataset.av === 'leer') { await window.SQAvisos.marcar(window.__sb, sinLeer); leidos(); }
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
    if (!window.__sb || !window.SQAvisos || !document.querySelector('.in-day')) { setTimeout(arranca, 1500); return; }
    timer = {};
    cargar();
    setInterval(cargar, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arranca); else arranca();
})();
