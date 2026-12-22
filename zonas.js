/* Synqalia · cambio de módulo al instante (21/12/2026)
   Mi trabajo (mi.html), Equipo (index.html) y Xima (xima.html) son tres páginas. Antes, pasar de una a otra cargaba la
   página entera y volvía a leer todos sus datos. Ahora la primera que se abre se queda como base y las otras se cargan
   por detrás en un marco a pantalla completa: cambiar de módulo es solo enseñar uno y esconder el otro, y cada uno
   sigue donde estaba (filtros, ficha abierta, altura).

   - Los enlaces y los «location.href = …» de siempre siguen valiendo: se interceptan con la Navigation API del navegador.
     Si el navegador no la tiene, no se hace nada y se cambia de página como antes.
   - La dirección, el título y el botón atrás son los del módulo que se ve.
   - Un módulo escondido se comporta como una pestaña en segundo plano (document.hidden): no marca mensajes como leídos
     ni refresca hasta que se vuelve a él.
   - Con versión nueva publicada, el módulo escondido se recarga solo, sin tocar el que se está usando.
   Se carga en la cabecera, antes que el resto. Las páginas pueden dar window.__sqAbrir(url) → true si saben abrir esa
   dirección sin recargarse, y window.__sqSinGuardar() → true si tienen algo a medias. */
(function () {
  'use strict';
  var PAG = { mi: 'mi.html', equipo: './?z=equipo', xima: 'xima.html' };
  var html = document.documentElement;
  function zonaDe(u) {
    var p = u.pathname.replace(/^.*\//, '');
    if (p === 'mi.html') return 'mi';
    if (p === 'xima.html') return 'xima';
    if (p === '' || p === 'index.html') return 'equipo';
    return null;
  }
  // «./» sin z=equipo es la entrada (decide adónde ir) y ?next= o ?code= son del inicio de sesión: eso, siempre página entera
  function esZona(u) { var z = zonaDe(u); return z === 'equipo' && u.searchParams.get('z') !== 'equipo' ? null : z; }
  var yo = zonaDe(location);
  if (!yo || !window.navigation || !navigation.addEventListener) return;
  // APAGADO (21/12, 23:55): cargar los módulos por detrás ahogaba la base de datos (37 s en la tablet). Se cambia de página como
  // antes de la PR 420. Para probarlo en un navegador concreto: localStorage['sq-zonas'] = '1' y recargar.
  try { if (localStorage.getItem('sq-zonas') !== '1') return; } catch (e) { return; }
  var base = window;
  try { if (window.parent !== window && window.parent.__sqZonas) base = window.parent; } catch (e) { return; }
  if (base === window && window.parent !== window) return; // metida en otra página que no es Synqalia
  var marco = base !== window;
  if (marco) html.classList.add('sq-marco');

  /* ---------- visible o en segundo plano ---------- */
  var B = marco ? base.__sqZonas : (window.__sqZonas = { base: yo, vista: yo });
  var real = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
  var aLaVista = function () { return B.vista === yo; };
  var estado = function () { return aLaVista() ? real.get.call(document) : 'hidden'; };
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: estado });
  Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return estado() === 'hidden'; } });

  function sencilla(u) { // solo pide el módulo, sin nada concreto dentro
    if (u.hash.length > 1) return false;
    var n = 0; u.searchParams.forEach(function (v, k) { if (k !== 'z') n++; }); return !n;
  }
  // Abre una dirección en un módulo ya cargado sin recargarlo; false si no sabe
  function abreEn(w, u) {
    if (sencilla(u)) return true;
    if (w.document.readyState !== 'complete') return false;
    try { if (w.__sqAbrir && w.__sqAbrir(u.href)) return true; } catch (e) { console.error(e); return false; }
    var n = 0; u.searchParams.forEach(function (v, k) { if (k !== 'z') n++; });
    if (n || zonaDe(u) === 'xima') return false;
    w.location.hash = u.hash; return true;
  }

  navigation.addEventListener('navigate', function (e) {
    if (B.directo || !e.cancelable || e.hashChange || e.destination.sameDocument || e.formData || e.downloadRequest !== null && e.downloadRequest !== undefined) return;
    var u; try { u = new URL(e.destination.url); } catch (er) { return; }
    if (!/^https?:$/.test(u.protocol)) return;
    if (e.navigationType === 'reload') {
      if (!marco && B.vista !== yo) { e.preventDefault(); B.caduca = true; return; } // escondida: se recarga al volver a ella
      if (marco && aLaVista()) { e.preventDefault(); B.directo = true; base.location.reload(); } // recargar es recargar toda la app
      return;
    }
    if (e.navigationType !== 'push' && e.navigationType !== 'replace') return;
    var z = u.origin === location.origin ? esZona(u) : null;
    if (!marco && e.navigationType === 'replace') return; // la entrada y el inicio de sesión
    if (z && z !== yo) {
      e.preventDefault();
      if (!marco || aLaVista()) B.ve(z, u.href);
      return;
    }
    if (z === yo) {
      if (e.navigationType === 'replace') return;
      if (sencilla(u)) { e.preventDefault(); if (yo === 'mi') location.hash = 'hoy'; return; }
      if (abreEn(window, u)) e.preventDefault();
      return;
    }
    if (marco) { // otra página (acuerdos, inicio de sesión, Microsoft, Google…): se abre entera, no dentro del marco
      e.preventDefault();
      if (aLaVista()) base.location.href = u.href;
    }
  });

  document.addEventListener('pointerover', function (e) {
    var a = e.target.closest && e.target.closest('.sq-switch a[href]'); if (a) B.acerca(esZona(new URL(a.href)));
  }, { passive: true });

  if (marco) {
    // La dirección y el título de arriba siguen a los del módulo que se ve
    navigation.addEventListener('currententrychange', function () { if (aLaVista()) B.apunta(); });
    addEventListener('DOMContentLoaded', function () {
      var t = document.querySelector('title');
      if (t) new MutationObserver(function () { if (aLaVista()) base.document.title = document.title; }).observe(t, { childList: true, characterData: true, subtree: true });
    });
    return;
  }

  /* ================= a partir de aquí, solo la página base ================= */
  var marcos = {}; // zona → { f: iframe, uid, v: versión }
  var tactil = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  var st = document.createElement('style');
  st.textContent = '.sqz-f{position:fixed;inset:0;width:100%;height:100%;border:0;z-index:8000;background:#f4f6f9;visibility:hidden;pointer-events:none}'
    + '.sqz-f.ve{visibility:visible;pointer-events:auto}'
    + 'html.sqz-fuera{overflow:hidden}html.sqz-fuera body>*:not(.sqz-f):not(.sqv-ring):not(.sq-meetalert){visibility:hidden!important;pointer-events:none!important}'
    + 'html.sqz-fuera .sq-meetalert{z-index:9002}'; // llamada entrante y aviso de reunión de Mi trabajo se ven en cualquier módulo
  document.head.appendChild(st);

  function quien() { // persona con sesión abierta en este dispositivo
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^sb-.*-auth-token$/.test(k)) { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v && v.user && v.user.id || null; } } } catch (e) {}
    return null;
  }
  var miUid = quien();

  /* ---------- dirección y botón atrás ---------- */
  var push0 = history.pushState.bind(history), rep0 = history.replaceState.bind(history);
  var miUrl = location.href, miEstado = history.state;
  // Escondida, la base no toca la dirección (es la del módulo que se ve): se apunta para cuando vuelva
  history.pushState = function (s, t, u) { if (B.vista !== yo) { miEstado = s; if (u != null) miUrl = new URL(u, location.href).href; return; } push0(s, t, u); };
  history.replaceState = function (s, t, u) { if (B.vista !== yo) { miEstado = s; if (u != null) miUrl = new URL(u, location.href).href; return; } rep0(s, t, u); };
  B.apunta = function () {
    var m = marcos[B.vista]; if (!m) return;
    try { var h = m.f.contentWindow.location.href; if (/^https?:/.test(h) && zonaDe(new URL(h)) === B.vista) rep0({ sqz: B.vista }, '', h); if (m.f.contentDocument.title) document.title = m.f.contentDocument.title; } catch (e) {}
  };
  var miTitulo = document.title, callaHasta = 0;
  function calla(e) { if (B.vista !== yo || Date.now() < callaHasta) e.stopImmediatePropagation(); }
  addEventListener('popstate', function (e) {
    var z = e.state && e.state.sqz || yo;
    if (z !== yo && !marcos[z]) { B.directo = true; location.reload(); return; }
    if (z !== B.vista) { callaHasta = Date.now() + 300; pinta(z); }
    calla(e);
  }, true);
  addEventListener('hashchange', calla, true);

  function avisaVista(w) { try { w.document.dispatchEvent(new w.Event('visibilitychange', { bubbles: true })); } catch (e) {} }
  function pinta(z) {
    var antes = B.vista; if (antes === z) return;
    if (antes === yo) miTitulo = document.title;
    B.vista = z;
    html.classList.toggle('sqz-fuera', z !== yo);
    for (var k in marcos) marcos[k].f.classList.toggle('ve', k === z);
    avisaVista(antes === yo ? window : marcos[antes] ? marcos[antes].f.contentWindow : window);
    var w = z === yo ? window : marcos[z].f.contentWindow;
    avisaVista(w);
    if (z === yo) document.title = miTitulo || document.title; else try { document.title = marcos[z].f.contentDocument.title || document.title; } catch (e) {}
    try { w.focus(); } catch (e) {}
  }

  function crea(z, url) {
    var f = document.createElement('iframe');
    f.className = 'sqz-f'; f.title = { mi: 'Mi trabajo', equipo: 'Equipo', xima: 'Xima' }[z];
    f.allow = 'microphone; camera; display-capture; clipboard-read; clipboard-write; fullscreen; autoplay; web-share; picture-in-picture';
    var m = marcos[z] = { f: f, uid: quien(), v: null };
    f.src = new URL(url || PAG[z], location.href).href;
    document.body.appendChild(f);
    version(z).then(function (v) { m.v = v; });
    return m;
  }
  function quita(z) { if (marcos[z]) { marcos[z].f.remove(); delete marcos[z]; } }

  function entera(u) { B.directo = true; setTimeout(function () { B.directo = false; }, 3000); location.href = u; }

  // Enseña un módulo. url: dirección pedida (con ficha, pestaña…) o vacía para seguir donde estaba.
  B.ve = function (z, url) {
    var u = new URL(url || PAG[z], location.href), uid = quien();
    if (z === yo) {
      if (B.caduca || uid !== miUid) { if (sencilla(u)) u = new URL(miUrl); B.vista = yo; html.classList.remove('sqz-fuera'); if (u.href.split('#')[0] === location.href.split('#')[0]) { rep0(null, '', u.href); location.reload(); } else entera(u.href); return; }
      if (B.vista !== yo) { push0(miEstado, '', miUrl); pinta(yo); }
      if (!abreEn(window, u)) entera(u.href);
      return;
    }
    // En móvil y tableta Mi trabajo es siempre la base (teclado, avisos, llamadas): si no lo es, página entera
    if (!uid || (z === 'mi' && tactil)) { entera(u.href); return; }
    var m = marcos[z];
    if (m && m.uid !== uid) { quita(z); m = null; }
    if (!m) m = crea(z, u.href);
    else { var bien = false; try { bien = abreEn(m.f.contentWindow, u); } catch (e) {} if (!bien) m.f.src = u.href; }
    if (B.vista === z) return;
    if (B.vista === yo) { miUrl = location.href; miEstado = history.state; }
    push0({ sqz: z }, '', u.href);
    pinta(z); B.apunta();
  };
  // Mi trabajo pide salir delante (contestar una llamada, abrir las notas de una reunión)
  B.alFrente = function () { if (B.vista !== 'mi' && (yo === 'mi' || marcos.mi)) B.ve('mi'); };

  /* ---------- versión nueva publicada ---------- */
  function version(z) {
    return fetch(new URL(PAG[z], location.href).href, { method: 'HEAD', cache: 'no-store' }).then(function (r) { return r.ok ? r.headers.get('last-modified') || r.headers.get('etag') : null; }, function () { return null; });
  }
  var miVersion = null;
  function ocupado(w) { // algo a medias: no se recarga
    try {
      if (w.__sqRecording || (w.__sqSinGuardar && w.__sqSinGuardar()) || w.document.querySelector('.sqv')) return true;
      return [].some.call(w.document.querySelectorAll('textarea, [contenteditable="true"]'), function (n) { return n.offsetParent && String(n.value != null ? n.value : n.textContent).trim(); });
    } catch (e) { return false; }
  }
  function repasa() {
    if (real.get.call(document) !== 'visible' || !navigator.onLine) return;
    [yo].concat(Object.keys(marcos)).forEach(function (z) {
      version(z).then(function (v) {
        if (!v) return;
        if (z === yo) { if (!miVersion) miVersion = v; else if (v !== miVersion && B.vista !== yo && !ocupado(window)) B.caduca = true; return; }
        var m = marcos[z]; if (!m) return;
        if (!m.v) { m.v = v; return; }
        if (v !== m.v && B.vista !== z && !ocupado(m.f.contentWindow)) { m.v = v; m.f.contentWindow.location.reload(); }
      });
    });
  }
  setInterval(repasa, 5 * 60000);

  /* ---------- precarga ---------- */
  function precarga() {
    if (!quien() || (navigator.connection && navigator.connection.saveData)) return;
    version(yo).then(function (v) { miVersion = v; });
    var cola = ['equipo', 'mi', 'xima'].filter(function (z) {
      if (z === yo || marcos[z]) return false;
      return z !== 'xima' && !(tactil && z === 'mi'); // Xima se empieza a cargar al acercarse a su botón: así no compite con el arranque
    });
    (function sigue() {
      var z = cola.shift(); if (!z) return;
      if (!marcos[z]) { if (!quien()) return; crea(z).f.addEventListener('load', function () { setTimeout(sigue, 5000); }, { once: true }); } else sigue();
    })();
  }
  B.acerca = function (z) { if (z && z !== yo && !marcos[z] && quien() && !(tactil && z === 'mi')) crea(z); };
  addEventListener('load', function () { setTimeout(function () { (window.requestIdleCallback || setTimeout)(precarga, { timeout: 3000 }); }, 2000); });

  // Al contestar una llamada o abrir una reunión desde el aviso flotante, se pasa a Mi trabajo
  document.addEventListener('click', function (e) {
    if (B.vista === yo || !e.target.closest) return;
    if (e.target.closest('.sqv-ring [data-ring="si"], .sq-meetalert .join, .sq-meetalert .notes, .sq-meetalert .web')) B.alFrente();
  }, true);
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', function (m) { if (m.data && m.data.type === 'sq-meet') B.alFrente(); });
})();
