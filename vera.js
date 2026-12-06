/* Synqalia · Vera (02/12/2026): la asistente prepara tus reuniones del día.
   En el Inicio, debajo de la próxima reunión, enseña su preparación: de qué va, qué se habló la última vez,
   qué está pendiente y qué conviene sacar, con las fuentes. «Escuchar» lo lee con voz femenina.
   «Todo el día» abre la preparación de todas las reuniones de hoy.
   Los datos los prepara la función «vera» del servidor (una vez por día; se rehace sola si cambia la agenda).
   El nombre está en un solo sitio: window.SQ_AGENTE_NOMBRE (por defecto «Vera») y la variable AGENTE_NOMBRE del servidor. */
(function () {
  const NOMBRE = window.SQ_AGENTE_NOMBRE || 'Vera';
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };
  const fmt = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d);
  const hoyISO = () => fmt(new Date());
  const mananaISO = () => fmt(new Date(Date.now() + 864e5));
  // Por fecha: { doc, cargando, error, ultima }. Hoy, y mañana cuando ya no quedan reuniones hoy.
  const S = {};
  const st = (f) => (S[f] = S[f] || { doc: null, cargando: false, error: '', ultima: 0 });

  // ---------- voz femenina ----------
  const FEM = /(elvira|helena|laura|luc[ií]a|m[oó]nica|paulina|paloma|marisol|ximena|dalia|elena|sabina|carmen|isabel|conchita|esperanza|google español|female|mujer|eea|eeb|eec)/i;
  const MASC = /(pablo|jorge|[aá]lvaro|diego|ra[uú]l|enrique|carlos|juan|alonso|male|hombre|eed|eef|tomas|tom[aá]s)/i;
  function vozFemenina() {
    const ss = window.speechSynthesis; if (!ss) return null;
    const es = ss.getVoices().filter((v) => /^es/i.test(v.lang));
    const esES = es.filter((v) => /^es[-_]ES/i.test(v.lang));
    return esES.find((v) => FEM.test(v.name)) || es.find((v) => FEM.test(v.name)) || esES.find((v) => !MASC.test(v.name)) || es.find((v) => !MASC.test(v.name)) || es[0] || null;
  }
  function hablar(texto, alAcabar) {
    const ss = window.speechSynthesis; if (!ss) return false;
    ss.cancel();
    const u = new SpeechSynthesisUtterance(String(texto).replace(/[«»*_#]/g, ''));
    u.lang = 'es-ES'; u.rate = 1.03; u.pitch = 1.05;
    const v = vozFemenina(); if (v) u.voice = v;
    if (alAcabar) { u.onend = alAcabar; u.onerror = alAcabar; }
    ss.speak(u); return true;
  }
  if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = () => {}; // carga la lista de voces
  window.SQ_AGENTE = { nombre: NOMBRE, vozFemenina, hablar };

  // ---------- estilos ----------
  const css = el('style'); css.textContent = `
  .vr-box{margin-top:12px;border-top:1px solid color-mix(in srgb,currentColor 12%,transparent);padding-top:10px}
  .vr-h{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;font:700 12px/1.2 Manrope,system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;opacity:.75}
  .vr-av{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(135deg,#5fe0cf,#8b7cf6);color:#062b27;font:800 12px/1 Manrope,system-ui,sans-serif;flex:none;letter-spacing:0;text-transform:none}
  .vr-h .vr-sp{flex:1}
  .vr-h button{border:0;background:none;color:inherit;font:700 12px/1 Manrope,system-ui,sans-serif;cursor:pointer;padding:6px 8px;border-radius:8px;opacity:.9;text-transform:none;letter-spacing:0}
  .vr-h button:hover{background:color-mix(in srgb,currentColor 10%,transparent)}
  .vr-p{margin:8px 0 0;font-size:14px;line-height:1.45}
  .vr-l{margin:6px 0 0;padding-left:18px;font-size:13.5px;line-height:1.4}
  .vr-l li{margin:2px 0}
  .vr-k{font-weight:700;font-size:12.5px;margin-top:8px;opacity:.8}
  .vr-f{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
  .vr-f span{font-size:12px;padding:3px 8px;border-radius:999px;background:color-mix(in srgb,currentColor 8%,transparent);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .vr-muted{font-size:13px;opacity:.7;margin-top:6px}
  .vr-dlg{position:fixed;inset:0;z-index:90;background:rgba(10,14,24,.45);display:grid;place-items:center;padding:16px}
  .vr-card{background:#fff;color:#161b26;border-radius:16px;max-width:720px;width:100%;max-height:86vh;overflow:auto;padding:18px 20px;box-shadow:0 20px 60px rgba(0,0,0,.3)}
  .vr-card h3{margin:0 0 4px;font:800 18px/1.2 Manrope,system-ui,sans-serif}
  .vr-card .vr-r{padding:12px 0;border-top:1px solid #eef0f4}
  .vr-card .vr-t{font:700 15px/1.3 Manrope,system-ui,sans-serif}
  .vr-card .vr-x{float:right;border:0;background:#f1f4f8;border-radius:8px;padding:6px 10px;cursor:pointer;font-weight:700}
  @media (prefers-color-scheme: dark){.vr-card{background:#141a24;color:#e8ecf3}.vr-card .vr-r{border-color:#253041}.vr-card .vr-x{background:#253041;color:#e8ecf3}}`;
  document.head.appendChild(css);

  // ---------- datos ----------
  const puede = () => !window.SQV || window.SQV.puede('asistente');
  async function cargar(forzar, fecha) {
    fecha = fecha || hoyISO(); const S = st(fecha);
    const sb = window.__sb; if (!sb || S.cargando || !puede()) return;
    if (window.__sqVc) return; // «Ver como»: solo lectura, no se genera nada
    S.cargando = true; S.error = ''; avisar();
    try {
      const { data, error } = await sb.functions.invoke('vera', { body: { fecha, forzar: !!forzar } });
      if (error) {
        let msg = error.message || 'No disponible';
        try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) {}
        S.error = msg;
      } else S.doc = data;
    } catch (e) { S.error = 'Sin conexión'; }
    S.cargando = false; S.ultima = Date.now(); avisar();
  }
  // Lo guardado, sin gastar IA (al arrancar)
  async function leerGuardado(fecha) {
    fecha = fecha || hoyISO(); const S = st(fecha);
    const sb = window.__sb; if (!sb || !puede()) return;
    try {
      const { data } = await sb.from('personal_docs').select('data').eq('col', 'vera').eq('id', fecha).maybeSingle();
      if (data && data.data) { S.doc = data.data; avisar(); }
    } catch (e) {}
  }
  function avisar() { try { document.dispatchEvent(new CustomEvent('sq-vera')); } catch (e) {} }

  const claveDe = (e) => String(e.enlace || `${e.inicio}|${e.titulo}`);
  const reunionDe = (e, f) => { const d = st(f || hoyISO()).doc; return d && Array.isArray(d.reuniones) ? d.reuniones.find((r) => r.clave === claveDe(e)) : null; };
  const COLS = { correos: 'Correo', teams: 'Teams', catchups: 'Reunión', tareas: 'Tarea', lb_notas: 'Nota', plaud: 'Grabación', ficha: 'Equipo', agenda: 'Agenda', respuestas: 'Respuesta', decisiones: 'Decisión' };

  function textoParaLeer(r) {
    return [r.titulo + '.', r.de_que_va, r.ultima_vez ? 'La última vez: ' + r.ultima_vez : '',
      r.pendiente && r.pendiente.length ? 'Pendiente: ' + r.pendiente.join('. ') + '.' : '',
      r.conviene && r.conviene.length ? 'Conviene: ' + r.conviene.join('. ') + '.' : ''].filter(Boolean).join(' ');
  }
  function cuerpo(r, host) {
    if (r.personal) { host.appendChild(el('div', 'vr-muted', 'Cita personal: no la preparo.')); return; }
    if (r.de_que_va) host.appendChild(el('p', 'vr-p', r.de_que_va));
    if (r.ultima_vez) { host.appendChild(el('div', 'vr-k', 'La última vez')); host.appendChild(el('p', 'vr-p', r.ultima_vez)); }
    const lista = (t, xs) => { if (!xs || !xs.length) return; host.appendChild(el('div', 'vr-k', t)); const ul = el('ul', 'vr-l'); xs.forEach((x) => ul.appendChild(el('li', '', x))); host.appendChild(ul); };
    lista('Pendiente', r.pendiente); lista('Conviene sacar', r.conviene);
    if (r.fuentes && r.fuentes.length) { const f = el('div', 'vr-f'); r.fuentes.forEach((x) => f.appendChild(el('span', '', (COLS[x.col] || x.col) + ' · ' + (x.titulo || '')))); host.appendChild(f); }
  }

  // ---------- en la tarjeta de la próxima reunión ----------
  function slot(nx, e) {
    if (!nx || !e || !puede()) return;
    const f = hoyISO(), S = st(f);
    const box = el('div', 'vr-box');
    const h = el('div', 'vr-h'); h.appendChild(el('span', 'vr-av', NOMBRE[0])); h.appendChild(el('span', '', NOMBRE + ' · preparación')); h.appendChild(el('span', 'vr-sp'));
    box.appendChild(h);
    const r = reunionDe(e);
    if (r) {
      if (!r.personal && window.speechSynthesis) { const b = el('button', '', 'Escuchar'); b.type = 'button'; b.onclick = () => { if (window.speechSynthesis.speaking) { window.speechSynthesis.cancel(); b.textContent = 'Escuchar'; return; } b.textContent = 'Parar'; hablar(textoParaLeer(r), () => { b.textContent = 'Escuchar'; }); }; h.appendChild(b); }
      const n = S.doc.reuniones.filter((x) => !x.personal).length;
      if (n > 1) { const b = el('button', '', 'Todo el día (' + n + ')'); b.type = 'button'; b.onclick = () => abrirDia(f); h.appendChild(b); }
      cuerpo(r, box);
    } else if (S.cargando) box.appendChild(el('div', 'vr-muted', NOMBRE + ' está preparando tus reuniones de hoy…'));
    else if (S.error) { box.appendChild(el('div', 'vr-muted', S.error)); const b = el('button', '', 'Reintentar'); b.type = 'button'; b.onclick = () => cargar(true, f); h.appendChild(b); }
    else { const b = el('button', '', 'Prepárame la reunión'); b.type = 'button'; b.onclick = () => cargar(true, f); h.appendChild(b); box.appendChild(el('div', 'vr-muted', 'Aún no la he preparado.')); }
    nx.appendChild(box);
  }

  // ---------- cuando ya no quedan reuniones hoy: las de mañana ----------
  function slotManana(nx) {
    if (!nx || !puede() || window.__sqVc) return;
    const f = mananaISO(), S = st(f);
    if (!S.doc && !S.cargando && !S.error && Date.now() - S.ultima > 60000) { st(f).ultima = Date.now(); leerGuardado(f).then(() => cargar(false, f)); }
    const rs = S.doc && Array.isArray(S.doc.reuniones) ? S.doc.reuniones : [];
    if (S.doc && !rs.length) return; // mañana no hay reuniones
    nx.hidden = false; nx.replaceChildren();
    const top = el('div', 'in-next-top'); top.appendChild(el('span', 'in-next-k', 'Mañana')); nx.appendChild(top);
    const utiles = rs.filter((r) => !r.personal);
    nx.appendChild(el('div', 'in-next-t', rs.length ? (rs.length === 1 ? '1 reunión' : rs.length + ' reuniones') + (rs[0] ? ' · la primera a las ' + rs[0].inicio : '') : 'Tus reuniones de mañana'));
    const box = el('div', 'vr-box');
    const h = el('div', 'vr-h'); h.appendChild(el('span', 'vr-av', NOMBRE[0])); h.appendChild(el('span', '', NOMBRE + ' · preparación')); h.appendChild(el('span', 'vr-sp')); box.appendChild(h);
    if (utiles.length) {
      const r = utiles[0];
      if (window.speechSynthesis) { const b = el('button', '', 'Escuchar'); b.type = 'button'; b.onclick = () => { if (window.speechSynthesis.speaking) { window.speechSynthesis.cancel(); b.textContent = 'Escuchar'; return; } b.textContent = 'Parar'; hablar('Mañana tienes ' + utiles.length + (utiles.length === 1 ? ' reunión. ' : ' reuniones. ') + utiles.map(textoParaLeer).join(' '), () => { b.textContent = 'Escuchar'; }); }; h.appendChild(b); }
      const b2 = el('button', '', 'Todas (' + utiles.length + ')'); b2.type = 'button'; b2.onclick = () => abrirDia(f); h.appendChild(b2);
      box.appendChild(el('div', 'vr-k', r.inicio + '–' + r.fin + ' · ' + r.titulo));
      cuerpo(r, box);
    } else if (S.cargando) box.appendChild(el('div', 'vr-muted', NOMBRE + ' está preparando tus reuniones de mañana…'));
    else if (S.error) { box.appendChild(el('div', 'vr-muted', S.error)); const b = el('button', '', 'Reintentar'); b.type = 'button'; b.onclick = () => cargar(true, f); h.appendChild(b); }
    else if (rs.length) box.appendChild(el('div', 'vr-muted', 'Son citas personales: no las preparo.'));
    else { const b = el('button', '', 'Prepárame mañana'); b.type = 'button'; b.onclick = () => cargar(true, f); h.appendChild(b); }
    nx.appendChild(box);
  }

  // ---------- todas las reuniones de hoy ----------
  function abrirDia(fecha) {
    fecha = fecha || hoyISO(); const S = st(fecha);
    if (!S.doc) return;
    const dlg = el('div', 'vr-dlg'); const card = el('div', 'vr-card');
    const x = el('button', 'vr-x', 'Cerrar'); x.type = 'button'; x.onclick = () => { window.speechSynthesis && window.speechSynthesis.cancel(); dlg.remove(); };
    card.appendChild(x); card.appendChild(el('h3', '', NOMBRE + ' · tus reuniones de ' + (fecha === hoyISO() ? 'hoy' : fecha === mananaISO() ? 'mañana' : fecha)));
    const gen = S.doc.generado ? new Date(S.doc.generado).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '';
    card.appendChild(el('div', 'vr-muted', gen ? 'Preparado a las ' + gen + '.' : ''));
    const rh = el('button', 'vr-x', 'Rehacer'); rh.type = 'button'; rh.style.marginRight = '6px'; rh.onclick = () => { dlg.remove(); cargar(true, fecha); }; card.insertBefore(rh, x.nextSibling);
    S.doc.reuniones.forEach((r) => { const d = el('div', 'vr-r'); d.appendChild(el('div', 'vr-t', r.inicio + '–' + r.fin + ' · ' + r.titulo)); cuerpo(r, d); card.appendChild(d); });
    dlg.appendChild(card); dlg.addEventListener('click', (ev) => { if (ev.target === dlg) x.onclick(); });
    document.addEventListener('keydown', function esc(ev) { if (ev.key === 'Escape') { x.onclick(); document.removeEventListener('keydown', esc); } });
    document.body.appendChild(dlg);
  }

  window.__sqVera = { slot, slotManana, cargar, abrirDia, estado: () => S };

  // ---------- arranque: lo guardado al momento; después, al día con la agenda (sin gastar IA si no ha cambiado) ----------
  let intentos = 0;
  (function espera() {
    if (!window.__sb) { if (++intentos < 60) setTimeout(espera, 250); return; }
    leerGuardado().then(() => setTimeout(() => cargar(false), 2500));
    setInterval(() => { if (!document.hidden && Date.now() - st(hoyISO()).ultima > 30 * 60 * 1000) cargar(false); }, 5 * 60 * 1000);
  })();
})();
