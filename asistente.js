/* Synqalia · Asistente — pregunta lo que quieras sobre lo que pasa por Synqalia
   (correo, Teams, reuniones y catch-ups, tareas, notas, agenda y fichas de Equipo).
   La función «asistente» busca y lee los datos con la sesión del usuario y responde con las fuentes.
   Conversaciones guardadas en personal_docs, col «asistente» (privadas).
   07/12/2026 · Asistente ampliado, como un chat de IA general: responde cualquier pregunta, busca en internet cuando
   hace falta (la IA decide sola), lee adjuntos (PDF, imágenes, Excel/CSV/texto), escribe la respuesta en directo con
   «Detener» y elige el nivel de IA (Automático por defecto; Básica o Avanzada a mano). Los adjuntos no se guardan:
   se quedan en memoria mientras la conversación sigue abierta y se vuelven a mandar con cada pregunta. */
(async () => {
  const view = document.getElementById('view-asistente');
  if (!view || window.__sqAsistente) return;
  window.__sqAsistente = true;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const newId = () => 'ia' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const nowIso = () => new Date().toISOString();
  const IC = {
    spark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l1.8 4.7 4.7 1.8-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.8z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>',
    mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
    send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-6 16-2.5-6.5z"/><path d="m11.5 13.5 3-3"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
    retry: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.4-5.7L20 8.5"/><path d="M20 3.5v5h-5"/></svg>',
    clip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.5 3.5 0 0 1 5 5L10.3 18a2 2 0 0 1-2.8-2.8l7.9-7.9"/></svg>',
    globe: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  };
  const NIVELES = { auto: 'Automático', basico: 'IA básica', avanzado: 'IA avanzada' };
  const MAX_ARCHIVO = 15 * 1024 * 1024; // por archivo; el servidor admite unos 24 MB en total por pregunta
  const COL_LABEL = { correos: 'Correo', teams: 'Teams', catchups: 'Reunión', tareas: 'Tarea', agenda: 'Agenda', lb_notas: 'Nota', respuestas: 'Respuesta', decisiones: 'Decisión', equipo: 'Equipo', brief: 'Resumen del día', invitaciones: 'Convocatoria', ficha: 'Ficha' };

  view.removeAttribute('style');
  view.classList.add('sqa');
  view.innerHTML = '<p class="note">Cargando el asistente…</p>';

  /* ---------- botón flotante (móvil) ---------- */
  const fab = document.createElement('button');
  fab.type = 'button'; fab.className = 'sqa-fab'; fab.title = 'Pregúntale al asistente'; fab.setAttribute('aria-label', 'Asistente');
  fab.innerHTML = IC.spark;
  fab.addEventListener('click', () => { location.hash = '#asistente'; window.__sqAsistenteGo && window.__sqAsistenteGo(); });
  document.body.appendChild(fab);
  const syncFab = () => { fab.hidden = location.hash === '#asistente' || !!document.querySelector('.login'); };
  addEventListener('hashchange', syncFab); syncFab();

  await window.__sqReady;
  const sb = window.__sb;
  if (!sb) { view.innerHTML = '<p class="note">Sin conexión: el asistente necesita red.</p>'; return; }
  const yo = window.__sqSesion ? await window.__sqSesion.usuario() : null;
  const uid = yo?.id;
  if (!uid) return;

  const S = {
    chats: [], cur: null, busy: false, showList: false, inp: null, rec: null,
    nivel: ['auto', 'basico', 'avanzado'].includes(localStorage.getItem('sq-ia-nivel')) ? localStorage.getItem('sq-ia-nivel') : 'auto',
    miNivel: null, // nivel de IA de la persona (ninguno | basico | avanzado), de «IA y saldo»
    adj: [],       // adjuntos preparados para la próxima pregunta
    ctl: null,     // para «Detener»
    live: null,    // respuesta que se está escribiendo: { texto, pasos, busquedas }
  };

  /* ---------- datos ---------- */
  async function loadChats() {
    const { data } = await sb.from('personal_docs').select('id,data,updated_at').eq('col', 'asistente').order('updated_at', { ascending: false }).limit(60);
    S.chats = (data || []).map((r) => ({ id: r.id, ...r.data }));
  }
  async function saveChat(c) {
    c.actualizada = nowIso();
    // los adjuntos no se guardan: solo su nombre
    const data = { titulo: c.titulo, creada: c.creada, actualizada: c.actualizada, mensajes: c.mensajes.slice(-40).map(({ _adj, ...m }) => m) };
    const { error } = await sb.from('personal_docs').upsert({ owner: uid, col: 'asistente', id: c.id, data }, { onConflict: 'owner,col,id' });
    if (error) console.warn('asistente: no se pudo guardar', error.message);
  }
  async function delChat(id) {
    await sb.from('personal_docs').delete().eq('col', 'asistente').eq('id', id);
    S.chats = S.chats.filter((c) => c.id !== id);
    if (S.cur && S.cur.id === id) S.cur = null;
    render();
  }

  /* ---------- Markdown sencillo + fuentes ---------- */
  function inline(s, cites) {
    let t = esc(s);
    t = t.replace(/\[\[([a-z_]+):([^\]\s]+)\]\]/g, (_, col, id) => {
      const k = col + ':' + id; let n = cites.order.indexOf(k);
      if (n < 0) { cites.order.push(k); n = cites.order.length - 1; }
      return '<button type="button" class="sqa-cite" data-col="' + esc(col) + '" data-id="' + esc(id) + '" title="' + esc((cites.map[k] || {}).titulo || COL_LABEL[col] || col) + '">' + (n + 1) + '</button>';
    });
    t = t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
    t = t.replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return t;
  }
  function md(text, fuentes) {
    const cites = { order: [], map: Object.fromEntries((fuentes || []).map((f) => [f.col + ':' + f.id, f])) };
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    let html = '', i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (/^\s*$/.test(l)) { i++; continue; }
      if (/^```/.test(l)) { const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; html += '<pre class="sqa-pre">' + esc(buf.join('\n')) + '</pre>'; continue; }
      const h = l.match(/^(#{1,4})\s+(.*)/);
      if (h) { html += '<h' + (h[1].length <= 2 ? 3 : 4) + '>' + inline(h[2], cites) + '</h' + (h[1].length <= 2 ? 3 : 4) + '>'; i++; continue; }
      if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        const head = cells(l); i += 2; const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
        html += '<div class="sqa-tw"><table><thead><tr>' + head.map((c) => '<th>' + inline(c, cites) + '</th>').join('') + '</tr></thead><tbody>' +
          rows.map((r) => '<tr>' + r.map((c) => '<td>' + inline(c, cites) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
        continue;
      }
      if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
        const ordered = /^\s*\d+[.)]/.test(l); const items = [];
        while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) {
          let it = lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, ''); const sub = /^\s{2,}/.test(lines[i]); i++;
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) it += ' ' + lines[i++].trim();
          items.push({ it, sub });
        }
        html += (ordered ? '<ol>' : '<ul>') + items.map((x) => '<li' + (x.sub ? ' class="sub"' : '') + '>' + inline(x.it, cites) + '</li>').join('') + (ordered ? '</ol>' : '</ul>');
        continue;
      }
      if (/^>\s?/.test(l)) { const buf = []; while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, '')); html += '<blockquote>' + buf.map((b) => inline(b, cites)).join('<br>') + '</blockquote>'; continue; }
      if (/^---+\s*$/.test(l)) { html += '<hr>'; i++; continue; }
      const buf = [l]; i++;
      while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*([-*•]|\d+[.)])\s|>|\s*\|)/.test(lines[i])) buf.push(lines[i++]);
      html += '<p>' + buf.map((b) => inline(b, cites)).join('<br>') + '</p>';
    }
    const list = cites.order.map((k, n) => { const f = cites.map[k] || { col: k.split(':')[0], id: k.split(':').slice(1).join(':') }; return { n: n + 1, ...f }; });
    return { html, list };
  }
  const plain = (t) => String(t || '').replace(/\s*\[\[[a-z_]+:[^\]\s]+\]\]/g, '').replace(/\*\*([^*]+)\*\*/g, '$1');
  const fdate = (s) => { if (!s) return ''; const d = new Date(String(s).length <= 10 ? s + 'T12:00' : s); return isNaN(d) ? String(s) : d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, ''); };

  function openSource(col, id) {
    if (col === 'correos' && window.__sqOpenMail) { window.__sqOpenMail(id); return; }
    if (col === 'ficha') { location.href = './?z=equipo&item=' + encodeURIComponent(id); return; }
    const go = { tareas: 'tareas', catchups: 'catchups', agenda: 'reuniones', invitaciones: 'reuniones', lb_notas: 'notas', teams: 'mensajes', respuestas: 'correo', decisiones: 'correo', equipo: 'catchups', brief: 'hoy' }[col] || 'hoy';
    location.hash = '#' + go;
  }

  /* ---------- dictado ---------- */
  function paintMic() {
    const on = !!S.rec;
    const b = view.querySelector('.sqa-mic'); if (b) { b.classList.toggle('on', on); b.innerHTML = on ? IC.stop : IC.mic; }
    const it = view.querySelector('.sqa-intro'); if (it) { let p = it.querySelector('p'); if (on && !p) { p = document.createElement('p'); it.appendChild(p); } if (p) { if (on) p.textContent = '● Te escucho… pulsa el micrófono para terminar y te respondo.'; else p.remove(); } }
  }
  // Pulsar para hablar; al pulsar otra vez se para y la pregunta sale sola.
  function toggleMic(opts) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { S.inp && S.inp.focus(); return; }
    if (S.rec) { S.rec.want = false; S.rec.send = !(opts && opts.noSend); try { S.rec.r.stop(); } catch (e) {} return; }
    if (S.busy) return;
    if (window.__sqRecording) { S.inp && S.inp.focus(); return; }
    const r = new SR(); r.lang = 'es-ES'; r.continuous = true; r.interimResults = true;
    const base = S.inp && S.inp.value.trim() ? S.inp.value.trim() + ' ' : '';
    let fin = '';
    S.rec = { r, want: true, send: false };
    r.onresult = (e) => { let inter = ''; for (let k = e.resultIndex; k < e.results.length; k++) { const t = e.results[k][0].transcript; if (e.results[k].isFinal) fin += t + ' '; else inter += t; } if (S.inp) { S.inp.value = (base + fin + inter).replace(/\s+/g, ' ').trimStart(); grow(); } };
    r.onend = () => {
      if (S.rec && S.rec.want) { try { r.start(); return; } catch (e) {} }
      const send = S.rec && S.rec.send; S.rec = null; window.__sqRecording = false; paintMic();
      if (send && S.inp && S.inp.value.trim()) ask(S.inp.value); else if (S.inp && matchMedia('(pointer: fine)').matches) S.inp.focus();
    };
    r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') { if (S.rec) { S.rec.want = false; S.rec.send = false; } } };
    window.__sqRecording = true;
    try { r.start(); } catch (e) { S.rec = null; window.__sqRecording = false; }
    paintMic();
  }
  const grow = () => { const t = S.inp; if (!t) return; t.style.height = '40px'; if (t.scrollHeight > 44) t.style.height = Math.min(t.scrollHeight, 160) + 'px'; };

  /* ---------- adjuntos ---------- */
  const leer = (f, como) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(r.error); r[como](f); });
  let _xlsx = null;
  const cargarXlsx = () => _xlsx || (_xlsx = new Promise((ok, ko) => { if (window.XLSX) return ok(window.XLSX); const sc = document.createElement('script'); sc.src = 'vendor/xlsx.full.min.js'; sc.onload = () => ok(window.XLSX); sc.onerror = ko; document.head.appendChild(sc); }));
  async function imagenLigera(f) {
    // Fotos del móvil: se reducen a 1600 px (JPEG) para que pesen poco y gasten menos IA.
    const url = await leer(f, 'readAsDataURL');
    if (f.size < 1.2 * 1024 * 1024 && /^image\/(png|jpeg|gif|webp)$/.test(f.type)) return { media_type: f.type, datos: String(url).split(',')[1] };
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return { media_type: 'image/jpeg', datos: cv.toDataURL('image/jpeg', 0.85).split(',')[1] };
  }
  async function prepararAdjunto(f) {
    const nombre = f.name || 'adjunto';
    if (f.size > MAX_ARCHIVO) throw new Error('«' + nombre + '» pesa demasiado (máximo 15 MB)');
    if (f.type === 'application/pdf' || /\.pdf$/i.test(nombre)) return { tipo: 'pdf', nombre, media_type: 'application/pdf', datos: String(await leer(f, 'readAsDataURL')).split(',')[1] };
    if (/^image\//.test(f.type)) return { tipo: 'imagen', nombre, ...(await imagenLigera(f)) };
    if (/\.(xlsx|xlsm|xls|ods)$/i.test(nombre)) {
      const X = await cargarXlsx(); const wb = X.read(await leer(f, 'readAsArrayBuffer'), { type: 'array' });
      const texto = wb.SheetNames.map((h) => '## Hoja: ' + h + '\n' + X.utils.sheet_to_csv(wb.Sheets[h], { blankrows: false })).join('\n\n');
      return { tipo: 'texto', nombre, texto };
    }
    if (/^text\//.test(f.type) || /\.(csv|txt|md|json|tsv)$/i.test(nombre)) return { tipo: 'texto', nombre, texto: String(await leer(f, 'readAsText')) };
    throw new Error('«' + nombre + '»: de momento puedo leer PDF, imágenes, Excel, CSV y texto');
  }
  async function añadirArchivos(files) {
    for (const f of [...files].slice(0, 8)) {
      try { S.adj.push(await prepararAdjunto(f)); } catch (e) { alert(e.message || e); }
    }
    pintarAdjuntos();
  }
  function pintarAdjuntos() {
    const box = view.querySelector('.sqa-adjs'); if (!box) return;
    box.hidden = !S.adj.length;
    box.innerHTML = S.adj.map((a, i) => '<span class="sqa-adj"><b>' + (a.tipo === 'pdf' ? 'PDF' : a.tipo === 'imagen' ? 'IMG' : 'TXT') + '</b><span>' + esc(a.nombre) + '</span><button type="button" data-i="' + i + '" aria-label="Quitar ' + esc(a.nombre) + '">' + IC.x + '</button></span>').join('');
    box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { S.adj.splice(Number(b.dataset.i), 1); pintarAdjuntos(); }));
  }

  /* ---------- preguntar (respuesta en directo) ---------- */
  async function enDirecto(body, alEvento, signal) {
    const A = window.__sqSesion;
    const r = await fetch(A.urlFuncion('asistente'), {
      method: 'POST', signal,
      headers: { Authorization: 'Bearer ' + (await A.token()), apikey: A.clave(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, stream: true }),
    });
    if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); const e = new Error(j.error || ('Error ' + r.status)); e.code = j.code; throw e; }
    // Servidor sin respuesta en directo (versión anterior de la función): llega todo de una vez en JSON.
    if (!/event-stream/.test(r.headers.get('content-type') || '')) {
      const j = await r.json().catch(() => ({}));
      if (j.error) { const e = new Error(j.error); e.code = j.code; throw e; }
      alEvento('texto', { t: j.answer || '' }); alEvento('fin', j); return;
    }
    const lector = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await lector.read(); if (done) break;
      buf += value; let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const trozo = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = (trozo.match(/^event: (.*)$/m) || [])[1]; const d = trozo.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
        if (!ev) continue; let datos = {}; try { datos = JSON.parse(d); } catch (e) {}
        alEvento(ev, datos);
      }
    }
  }
  let _pinta = 0;
  function pintarEnDirecto() {
    if (_pinta) return;
    _pinta = requestAnimationFrame(() => {
      _pinta = 0;
      const el = view.querySelector('.sqa-msg.live'); if (!el || !S.live) return;
      el.innerHTML = liveHtml();
    });
  }
  function liveHtml() {
    const L = S.live;
    const paso = L.busquedas.length ? IC.globe + '<span>Buscando en internet: «' + esc(L.busquedas[L.busquedas.length - 1]) + '»</span>' : L.pasos.length ? '<i></i><i></i><i></i><span>' + esc(L.pasos[L.pasos.length - 1]) + '</span>' : '<i></i><i></i><i></i><span>Pensando…</span>';
    return '<div class="sqa-ans">' + (L.texto ? md(L.texto, []).html.replace(/<\/(p|li|td)>(?![\s\S]*<\/(p|li|td)>)/, '<span class="sqa-caret"></span></$1>') : '') +
      '<div class="sqa-wait' + (L.texto ? ' mini' : '') + '">' + paso + '</div>' +
      '<div class="sqa-acts"><button type="button" class="btn sqa-stop">' + IC.stop + 'Detener</button></div></div>';
  }
  async function ask(q) {
    q = String(q || '').trim(); if ((!q && !S.adj.length) || S.busy) return;
    if (!q) q = S.adj.length === 1 ? 'Revisa este archivo y dime lo importante.' : 'Revisa estos archivos y dime lo importante.';
    if (S.rec) { S.rec.want = false; S.rec.send = false; try { S.rec.r.stop(); } catch (e) {} }
    if (!S.cur) { S.cur = { id: newId(), titulo: q.slice(0, 80), creada: nowIso(), mensajes: [] }; S.chats.unshift(S.cur); }
    const um = { rol: 'user', texto: q, en: nowIso() };
    if (S.adj.length) { um._adj = S.adj; um.adjuntos = S.adj.map((a) => ({ nombre: a.nombre, tipo: a.tipo })); S.adj = []; }
    S.cur.mensajes.push(um);
    S.busy = true; S.showList = false; if (S.inp) S.inp.value = '';
    S.live = { texto: '', pasos: [], busquedas: [], nivel: null };
    S.ctl = new AbortController();
    render(); scrollEnd();
    const c = S.cur;
    let msg = null;
    try {
      const messages = c.mensajes.filter((m) => !m.error).map((m) => ({ role: m.rol === 'user' ? 'user' : 'assistant', content: m.texto, ...(m._adj ? { adjuntos: m._adj } : {}) }));
      await enDirecto({ messages, nivel: S.nivel }, (ev, d) => {
        const L = S.live; if (!L) return;
        if (ev === 'texto') { L.texto += d.t || ''; pintarEnDirecto(); }
        else if (ev === 'reinicia') { L.texto = ''; pintarEnDirecto(); }
        else if (ev === 'paso') { L.pasos.push(d.paso); pintarEnDirecto(); }
        else if (ev === 'busqueda') { L.busquedas.push(d.consulta); pintarEnDirecto(); }
        else if (ev === 'nivel') { L.nivel = d.nivel; }
        else if (ev === 'fin') msg = { rol: 'ia', texto: d.answer, fuentes: d.fuentes || [], pasos: d.pasos || [], busquedas: d.busquedas || 0, nivel: d.ia?.nivel, aviso: d.ia?.aviso, en: nowIso() };
        else if (ev === 'error') { const e = new Error(d.error || 'error'); e.code = d.code; throw e; }
      }, S.ctl.signal);
      if (!msg) throw new Error('la respuesta se ha cortado');
    } catch (e) {
      if (e.name === 'AbortError') {
        const t = S.live && S.live.texto.trim();
        msg = t ? { rol: 'ia', texto: t + '\n\n_(Respuesta detenida)_', fuentes: [], pasos: S.live.pasos, en: nowIso() } : { rol: 'ia', error: true, texto: 'Respuesta detenida.', en: nowIso() };
      } else if (e.code === 'sin_ia') { S.miNivel = 'ninguno'; msg = { rol: 'ia', error: true, sinIa: true, texto: e.message, en: nowIso() }; }
      else msg = { rol: 'ia', error: true, texto: 'No he podido responder: ' + (e.message || e) + '. Vuelve a intentarlo.', en: nowIso() };
    }
    c.mensajes.push(msg);
    S.busy = false; S.live = null; S.ctl = null;
    if (!msg.error) saveChat(c);
    render(); scrollEnd(true);
  }
  const scrollEnd = (toAnswer) => requestAnimationFrame(() => {
    const box = view.querySelector('.sqa-thread'); if (!box) return;
    const last = box.querySelector('.sqa-msg.ia:last-child');
    if (toAnswer && last) last.scrollIntoView({ block: 'start', behavior: 'smooth' }); else window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  });

  /* ---------- pintar ---------- */
  function render() {
    const c = S.cur;
    const hasSR = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    const draft = S.inp ? S.inp.value : '';
    view.innerHTML = '';
    const root = document.createElement('div'); root.className = 'sqa-root' + (S.showList ? ' list-open' : '');
    root.innerHTML =
      '<aside class="sqa-hist"><div class="sqa-hist-top"><b>Consultas</b><button type="button" class="btn sqa-new">' + IC.plus + 'Nueva</button></div>' +
      (S.chats.length ? '<div class="sqa-hist-list">' + S.chats.map((h) => '<div class="sqa-h' + (c && c.id === h.id ? ' on' : '') + '" data-id="' + esc(h.id) + '"><button type="button" class="sqa-h-open"><span>' + esc(h.titulo || 'Consulta') + '</span><small>' + esc(fdate(h.actualizada || h.creada)) + ' · ' + ((h.mensajes || []).filter((m) => m.rol === 'user').length) + ' preg.' + ((h.mensajes || []).some((m) => m.nivel === 'avanzado') ? ' · IA avanzada' : '') + '</small></button><button type="button" class="sqa-h-del" title="Borrar consulta" aria-label="Borrar consulta">' + IC.trash + '</button></div>').join('') + '</div>'
        : '<p class="note">Aquí quedarán tus consultas.</p>') + '</aside>' +
      '<section class="sqa-main">' +
        '<div class="sqa-head"><button type="button" class="sqa-hbtn sqa-toggle" title="Consultas anteriores">' + IC.list + '<span>Consultas</span></button>' +
        '<div class="sqa-title">' + IC.spark + '<b>' + esc(c ? c.titulo : 'Asistente') + '</b></div>' +
        (c ? '<button type="button" class="sqa-hbtn sqa-new">' + IC.plus + '<span>Nueva</span></button>' : '') + '</div>' +
        '<div class="sqa-thread">' + (S.miNivel === 'ninguno' && !c ? sinIa() : c ? c.mensajes.map(msgHtml).join('') : intro()) + (S.busy && S.live ? '<div class="sqa-msg ia live">' + liveHtml() + '</div>' : '') + '</div>' +
        (S.miNivel === 'ninguno' ? '' :
        '<form class="sqa-ask"><div class="sqa-adjs" hidden></div><textarea rows="1" placeholder="Pregunta lo que quieras" aria-label="Tu pregunta"></textarea>' +
        '<div class="sqa-tools"><button type="button" class="sqa-clip" title="Adjuntar PDF, imagen o Excel" aria-label="Adjuntar PDF, imagen o Excel">' + IC.clip + '</button>' +
        '<input type="file" class="sqa-file" hidden multiple accept=".pdf,image/*,.xlsx,.xlsm,.xls,.ods,.csv,.tsv,.txt,.md,.json">' +
        '<label class="sqa-nivel"><span class="sqa-sr">Nivel de IA</span><select aria-label="Nivel de IA">' + Object.entries(NIVELES).map(([k, v]) => '<option value="' + k + '"' + (S.nivel === k ? ' selected' : '') + (k === 'avanzado' && S.miNivel && S.miNivel !== 'avanzado' ? ' disabled' : '') + '>' + v + (k === 'avanzado' && S.miNivel && S.miNivel !== 'avanzado' ? ' (no la tienes)' : '') + '</option>').join('') + '</select></label>' +
        '<span class="sqa-sp"></span>' +
        (hasSR ? '<button type="button" class="sqa-mic" title="Dictar" aria-label="Dictar">' + IC.mic + '</button>' : '') +
        '<button type="submit" class="sqa-send" title="Preguntar" aria-label="Preguntar"' + (S.busy ? ' disabled' : '') + '>' + IC.send + '</button></div></form>' +
        '<p class="sqa-foot">Mira tu Synqalia o busca en internet según lo que preguntes. La IA puede equivocarse: revisa los datos importantes en las fuentes.</p>') +
      '</section>';
    view.appendChild(root);
    S.inp = root.querySelector('textarea');
    const stop = root.querySelector('.sqa-thread'); stop.addEventListener('click', (e) => { if (e.target.closest('.sqa-stop') && S.ctl) S.ctl.abort(); });
    if (!S.inp) return;
    S.inp.value = draft; grow();
    S.inp.addEventListener('input', grow);
    const file = root.querySelector('.sqa-file');
    root.querySelector('.sqa-clip').addEventListener('click', () => file.click());
    file.addEventListener('change', () => { if (file.files.length) añadirArchivos(file.files); file.value = ''; });
    S.inp.addEventListener('paste', (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); añadirArchivos(fs); } });
    root.querySelector('.sqa-ask').addEventListener('dragover', (e) => e.preventDefault());
    root.querySelector('.sqa-ask').addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer?.files?.length) añadirArchivos(e.dataTransfer.files); });
    root.querySelector('.sqa-nivel select').addEventListener('change', (e) => { S.nivel = e.target.value; localStorage.setItem('sq-ia-nivel', S.nivel); });
    pintarAdjuntos();
    S.inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); ask(S.inp.value); } });
    root.querySelector('.sqa-ask').addEventListener('submit', (e) => { e.preventDefault(); ask(S.inp.value); });
    const mic = root.querySelector('.sqa-mic'); if (mic) { if (S.rec) { mic.classList.add('on'); mic.innerHTML = IC.stop; } mic.addEventListener('click', () => toggleMic()); }
    root.querySelectorAll('.sqa-new').forEach((b) => b.addEventListener('click', () => { if (S.busy) return; S.cur = null; S.showList = false; render(); }));
    root.querySelector('.sqa-toggle').addEventListener('click', () => { S.showList = !S.showList; root.classList.toggle('list-open', S.showList); });
    root.querySelectorAll('.sqa-h').forEach((el) => {
      el.querySelector('.sqa-h-open').addEventListener('click', () => { if (S.busy) return; S.cur = S.chats.find((h) => h.id === el.dataset.id) || null; S.showList = false; render(); scrollEnd(); });
      el.querySelector('.sqa-h-del').addEventListener('click', () => { if (confirm('¿Borrar esta consulta?')) delChat(el.dataset.id); });
    });
    root.querySelectorAll('.sqa-cite, button.sqa-src').forEach((b) => b.addEventListener('click', () => openSource(b.dataset.col, b.dataset.id)));
    root.querySelectorAll('.sqa-copy').forEach((b) => b.addEventListener('click', async () => {
      const m = c && c.mensajes[Number(b.dataset.i)]; if (!m) return;
      try { await navigator.clipboard.writeText(plain(m.texto)); b.textContent = '✓ Copiado'; setTimeout(() => { b.innerHTML = IC.copy + 'Copiar'; }, 1600); } catch (e) {}
    }));
    root.querySelectorAll('.sqa-retry').forEach((b) => b.addEventListener('click', () => {
      const ms = c.mensajes; const lastQ = [...ms].reverse().find((m) => m.rol === 'user');
      while (ms.length && ms[ms.length - 1].rol !== 'user') ms.pop(); if (ms.length) ms.pop();
      if (lastQ) ask(lastQ.texto);
    }));
  }
  function intro() {
    return '<div class="sqa-intro"><div class="sqa-orb">' + IC.spark + '</div><h3>¿En qué te ayudo?</h3>' +
      '<div class="sqa-sub">Pregúntame lo que quieras. Si trata de tu trabajo, miro tu correo, Teams, reuniones, tareas, notas y Equipo; si hace falta, busco en internet. También leo PDF, Excel e imágenes, redacto textos y te ayudo a pensar. Siempre te digo de dónde sale cada dato.</div>' +
      (S.rec ? '<p>● Te escucho… pulsa el micrófono para terminar y te respondo.</p>' : '') + '</div>';
  }
  function sinIa() {
    return '<div class="sqa-intro"><div class="sqa-orb">' + IC.spark + '</div><h3>No tienes la IA de Synqalia activada</h3>' +
      '<div class="sqa-sub">Con ella puedes chatear con la IA, buscar en internet, subir documentos y preguntar por todo lo que pasa en tu Synqalia. La activa el administrador de tu empresa.</div>' +
      '<p><a class="btn" href="#ia">Ver IA y saldo</a></p></div>';
  }
  function msgHtml(m, i) {
    if (m.rol === 'user') return '<div class="sqa-msg user">' + ((m.adjuntos || []).length ? '<div class="sqa-adjs">' + m.adjuntos.map((a) => '<span class="sqa-adj"><b>' + (a.tipo === 'pdf' ? 'PDF' : a.tipo === 'imagen' ? 'IMG' : 'TXT') + '</b><span>' + esc(a.nombre) + '</span></span>').join('') + '</div>' : '') + '<div class="sqa-bub">' + esc(m.texto).replace(/\n/g, '<br>') + '</div></div>';
    if (m.error) return '<div class="sqa-msg ia err"><div class="sqa-ans"><p>' + esc(m.texto) + '</p><div class="sqa-acts">' + (m.sinIa ? '<a class="btn" href="#ia">Ver IA y saldo</a>' : '<button type="button" class="btn sqa-retry">' + IC.retry + 'Reintentar</button>') + '</div></div></div>';
    const r = md(m.texto, (m.fuentes || []).filter((f) => f.col !== 'web'));
    const webs = (m.fuentes || []).filter((f) => f.col === 'web' && /^https?:\/\//.test(f.url || ''));
    const nWeb = r.list.length;
    const webHtml = webs.map((f, k) => '<a class="sqa-src web" href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer"><em>' + (nWeb + k + 1) + '</em><span class="k">Web</span><span class="t">' + esc(f.titulo || f.url) + '</span><span class="d">' + esc((() => { try { return new URL(f.url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } })()) + '</span></a>').join('');
    const meta = [m.busquedas ? IC.globe + 'Ha buscado en internet' + (m.busquedas > 1 ? ' (' + m.busquedas + ' búsquedas)' : '') : '', m.nivel ? 'Respondió la ' + (m.nivel === 'avanzado' ? 'IA avanzada' : 'IA básica') : ''].filter(Boolean);
    const metaHtml = (meta.length ? '<p class="sqa-meta">' + meta.join(' · ') + '</p>' : '') + (m.aviso ? '<p class="sqa-meta aviso">' + esc(m.aviso) + '</p>' : '');
    const src = (r.list.length || webs.length) ? '<div class="sqa-srcs"><span class="sqa-srcs-l">Fuentes</span>' + r.list.map((f) => '<button type="button" class="sqa-src" data-col="' + esc(f.col) + '" data-id="' + esc(f.id) + '"><em>' + f.n + '</em><span class="k">' + esc(COL_LABEL[f.col] || f.col) + '</span><span class="t">' + esc(f.titulo || f.id) + '</span>' + (f.fecha ? '<span class="d">' + esc(fdate(f.fecha)) + '</span>' : '') + '</button>').join('') + webHtml + '</div>' : '';
    const pasos = (m.pasos || []).length ? '<details class="sqa-steps"><summary>Cómo lo he buscado · ' + m.pasos.length + ' pasos</summary><ol>' + m.pasos.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ol></details>' : '';
    return '<div class="sqa-msg ia"><div class="sqa-ans">' + metaHtml + r.html + src + '<div class="sqa-acts"><button type="button" class="btn sqa-copy" data-i="' + i + '">' + IC.copy + 'Copiar</button>' + pasos + '</div></div></div>';
  }

  await loadChats();
  // Nivel de IA de la persona (para el selector y la pantalla «sin IA»)
  try { const { data } = await sb.functions.invoke('ia-saldo', { body: { action: 'estado' } }); if (data && data.nivel) S.miNivel = data.nivel; } catch (e) {}
  if (S.miNivel && S.miNivel !== 'avanzado' && S.nivel === 'avanzado') S.nivel = 'auto';
  render();
  // Entrar en el Asistente (botón ✨, menú lateral o «Más»): consulta nueva y vacía. No escucha hasta pulsar el micrófono;
  // al pulsarlo otra vez se para y la pregunta se envía sola.
  // Las consultas anteriores siguen en «Consultas».
  window.__sqAsistenteGo = () => {
    if (S.busy) return;
    if (S.rec) { S.rec.want = false; S.rec.send = false; try { S.rec.r.stop(); } catch (e) {} }
    S.cur = null; S.showList = false; if (S.inp) S.inp.value = '';
    render();
  };
  document.addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('[data-view="asistente"], [data-go="asistente"]'); if (t) window.__sqAsistenteGo(); });
  // Inicio: preguntar desde la portada. En el PC y la tablet la respuesta sale allí mismo; la consulta queda guardada en «Consultas».
  window.__sqAsistenteApi = {
    async ask(chatId, q) {
      q = String(q || '').trim(); if (!q) return null;
      let c = chatId ? S.chats.find((h) => h.id === chatId) : null;
      if (!c) { c = { id: newId(), titulo: q.slice(0, 80), creada: nowIso(), mensajes: [] }; S.chats.unshift(c); }
      c.mensajes.push({ rol: 'user', texto: q, en: nowIso() });
      let msg;
      try {
        const messages = c.mensajes.filter((m) => !m.error).slice(-12).map((m) => ({ role: m.rol === 'user' ? 'user' : 'assistant', content: m.texto }));
        const { data, error } = await sb.functions.invoke('asistente', { body: { messages } });
        if (error) { let t = error.message; try { const b = await error.context.json(); t = b.error || t; } catch (e) {} throw new Error(t); }
        msg = { rol: 'ia', texto: data.answer, fuentes: data.fuentes || [], pasos: data.pasos || [], en: nowIso() };
      } catch (e) {
        msg = { rol: 'ia', error: true, texto: 'No he podido responder: ' + (e.message || e) + '. Vuelve a intentarlo.', en: nowIso() };
      }
      c.mensajes.push(msg);
      if (!msg.error) saveChat(c); else { c.mensajes.splice(-2, 2); if (!c.mensajes.length) S.chats = S.chats.filter((h) => h !== c); }
      if (S.cur && S.cur.id === c.id && location.hash === '#asistente') render();
      return { chatId: c.id, msg };
    },
    html: (msg) => md(msg.texto, msg.fuentes),
    label: (col) => COL_LABEL[col] || col,
    openSource,
    open(chatId) { S.cur = S.chats.find((h) => h.id === chatId) || null; S.showList = false; location.hash = '#asistente'; render(); scrollEnd(); },
    go(q) { location.hash = '#asistente'; window.__sqAsistenteGo(); if (q) ask(q); },
  };
  // si se sale del Asistente con el micrófono abierto, se para sin enviar
  addEventListener('hashchange', () => { if (location.hash !== '#asistente' && S.rec) toggleMic({ noSend: true }); });
  if (location.hash === '#asistente') { /* entrada directa por enlace: sin micrófono automático (el navegador pide un toque) */ }
})();
