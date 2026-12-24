/* Synqalia · permisos por módulo en pantalla y «Ver como» (solo administradores).
   - Pide a la base de datos qué puede usar la persona (mis_modulos) y lo recuerda en el dispositivo
     (localStorage 'sq-mods'); la cabecera de cada página lo aplica antes de pintar con clases
     html.sq-no-<módulo>, que esconden pestañas y botones (sq-bar.css). El servidor lo vuelve a comprobar.
   - A un administrador le añade en la franja de arriba el desplegable «Ver como», que guarda en
     localStorage 'sq-vercomo' los permisos y grupos de la persona elegida y recarga la página:
     Mi trabajo, Equipo y Xima se ven con sus menús, sus grupos de trabajo y su acceso a Xima.
     Los datos personales de esa persona (tareas, notas, mensajes) no se muestran: son privados. */
(function () {
  var URL_SB = 'https://bijxbyoahhbvvegvwrlu.supabase.co', KEY = 'sb_publishable_u7Zerof3GH6oB9XaNb-3lA_TmsJcYY6';
  var MODS = ['correo', 'mensajes', 'reuniones', 'tareas', 'catchups', 'grabaciones', 'notas', 'lista', 'asistente'];
  var html = document.documentElement;
  function lee(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function guarda(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  // Aplica unos permisos a la página (mismo cálculo que el script de la cabecera)
  function aplica(m) {
    MODS.concat(['ia', 'xima']).forEach(function (k) { html.classList.remove('sq-no-' + k); });
    if (!m || m.admin) return;
    var mi = m.mi || [];
    MODS.forEach(function (k) { if (mi.indexOf(k) < 0) html.classList.add('sq-no-' + k); });
    if (mi.indexOf('asistente') < 0) html.classList.add('sq-no-ia');
    if (!m.xima) { html.classList.add('sq-no-xima'); html.classList.remove('sq-xima-on'); } else html.classList.add('sq-xima-on');
  }
  function efectivos() { var vc = lee('sq-vercomo'); return vc ? vc.mods : lee('sq-mods'); }
  function avisa() { try { window.dispatchEvent(new CustomEvent('sq-mods', { detail: efectivos() })); } catch (e) {} }
  window.SQV = { verComo: function () { return lee('sq-vercomo'); }, mods: efectivos, puede: function (k) { var m = efectivos(); if (!m || m.admin) return true; if (k === 'hoy') return true; if (k === 'xima') return !!m.xima; if (k === 'ia') k = 'asistente'; return (m.mi || []).indexOf(k) >= 0; } };

  // Cliente propio, siempre con la cuenta real (sin «Ver como»), para saber si eres administrador
  var propio = null;
  async function cliente() {
    if (propio) return propio;
    var mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    return (propio = mod.createClient(URL_SB, KEY, { auth: { storageKey: 'sb-bijxbyoahhbvvegvwrlu-auth-token', autoRefreshToken: false, persistSession: true, detectSessionInUrl: false } }));
  }

  // Equipo se abre como lo abriría esa persona, no en la pantalla que tenía delante el administrador
  function entra() {
    if (!/\/(mi|xima)\.html$/.test(location.pathname)) history.replaceState(null, '', location.pathname + (/[?&]z=equipo/.test(location.search) ? '?z=equipo' : ''));
    location.reload();
  }

  function pintaSelector(sb, gente, grupos, hasta) {
    var bar = document.querySelector('header.sq-bar'); if (!bar) return;
    var prev = bar.querySelector('.sq-vc'); if (prev) { if (!prev.dataset.prov) return; prev.remove(); }
    var vc = lee('sq-vercomo');
    var box = document.createElement('div'); box.className = 'sq-vc' + (vc ? ' on' : '');
    box.innerHTML = '<button type="button" class="sq-vc-b" aria-haspopup="menu" aria-expanded="false" title="Ver Silaquia como otra persona">'
      + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>'
      + '<span>' + (vc ? 'Viendo como ' + esc(vc.name.split(' ')[0]) : 'Ver como') + '</span>' + (vc ? '<i aria-hidden="true">✕</i>' : '<i aria-hidden="true">▾</i>') + '</button>'
      + '<div class="sq-vc-m" role="menu" hidden><div class="sq-vc-h">Ver Silaquia como…</div>'
      + '<button type="button" role="menuitem" data-e=""' + (!vc ? ' aria-current="true"' : '') + '><b>Yo</b><small>Administrador · todo</small></button>'
      + gente.map(function (p) {
          var g = grupos.filter(function (x) { return x.email.toLowerCase() === p.email.toLowerCase(); }).map(function (x) { return x.nombre; });
          return '<button type="button" role="menuitem" data-e="' + esc(p.email) + '"' + (vc && vc.email === p.email ? ' aria-current="true"' : '') + '><b>' + esc(p.name) + '</b><small>' + esc(g.join(' · ') || 'Sin grupo de trabajo') + (p.activated ? '' : ' · aún no ha entrado') + '</small></button>';
        }).join('')
      + '<p class="sq-vc-n">Ves su Silaquia tal cual (sus tareas, notas, listas, mensajes y grupos) <b>solo en lectura</b>: no se puede cambiar ni enviar nada. Para configurar durante la puesta en marcha' + (hasta ? ', hasta el ' + hasta : '') + '. Cada uso queda registrado.</p></div>';
    var sw = bar.querySelector(':scope > .sq-switch-bar'); if (sw) bar.insertBefore(box, sw); else bar.appendChild(box);
    var b = box.querySelector('.sq-vc-b'), m = box.querySelector('.sq-vc-m');
    var cierra = function () { m.hidden = true; b.setAttribute('aria-expanded', 'false'); };
    b.onclick = function (e) {
      e.stopPropagation();
      if (lee('sq-vercomo') && e.target.closest('i')) { guarda('sq-vercomo', null); location.reload(); return; }
      m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden));
    };
    document.addEventListener('click', function (e) { if (!box.contains(e.target)) cierra(); });
    m.querySelectorAll('[data-e]').forEach(function (it) {
      it.onclick = function () {
        var em = it.dataset.e;
        if (!em) guarda('sq-vercomo', null);
        else {
          var p = gente.find(function (x) { return x.email === em; }); var md = p.modulos || {};
          var vc = { email: p.email, name: p.name, uid: null,
            mods: { admin: false, mi: Array.isArray(md.mi) ? md.mi : ['tareas', 'notas', 'lista', 'mensajes'], xima: !!md.xima },
            spaces: grupos.filter(function (x) { return x.email.toLowerCase() === em.toLowerCase(); }).map(function (x) { return x.space_id; }) };
          Promise.all([sb.rpc('ver_como_info', { p_email: p.email }), sb.rpc('audit_ver_como', { p_email: p.email })]).then(function (r) {
            vc.uid = r[0] && r[0].data && r[0].data.uid || null;
            guarda('sq-vercomo', vc); entra();
          }, function () { guarda('sq-vercomo', vc); entra(); });
          return;
        }
        location.reload();
      };
    });
  }

  // Mientras se ve como otra persona, el botón para volver sale al momento, sin esperar a la base de datos
  // (el desplegable completo lo sustituye en cuanto llega la lista de personas)
  function pintaVuelta(vc) {
    var bar = document.querySelector('header.sq-bar'); if (!bar || bar.querySelector('.sq-vc')) return;
    var box = document.createElement('div'); box.className = 'sq-vc on'; box.dataset.prov = '1';
    box.innerHTML = '<button type="button" class="sq-vc-b" title="Volver a tu vista"><span>Viendo como ' + esc(String(vc.name || '').split(' ')[0]) + '</span><i aria-hidden="true">✕</i></button>';
    box.querySelector('button').onclick = function () { guarda('sq-vercomo', null); location.reload(); };
    var sw = bar.querySelector(':scope > .sq-switch-bar'); if (sw) bar.insertBefore(box, sw); else bar.appendChild(box);
  }

  function sinXima(vc) {
    if (!/\/xima\.html$/.test(location.pathname) || document.getElementById('sq-vc-x')) return;
    var d = document.createElement('div'); d.id = 'sq-vc-x';
    d.style.cssText = 'position:fixed;inset:calc(var(--sq-bar,54px) + env(safe-area-inset-top,0px)) 0 0 0;z-index:55;display:grid;place-items:center;background:#f4f6f9;font:500 16px/1.5 Manrope,system-ui,sans-serif;color:#3b4252;text-align:center;padding:24px';
    d.innerHTML = '<div><div style="font-size:40px">🔒</div><b style="display:block;font-size:20px;color:#161b26;margin:6px 0">' + esc(vc.name.split(' ')[0]) + ' no tiene acceso a Xima</b>Puedes dárselo en Equipo › Equipo y accesos › Qué puede usar cada persona.</div>';
    document.body.appendChild(d);
  }
  // Transparencia: quien usa Synqalia sabe que, durante la puesta en marcha, el administrador puede verla en modo lectura
  function avisoPersona() {
    if (lee('sq-aviso-vercomo-v1')) return;
    var d = document.createElement('div');
    d.setAttribute('role', 'status');
    d.style.cssText = 'position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:80;max-width:min(560px,calc(100vw - 24px));background:#111827;color:#fff;border-radius:12px;padding:12px 14px;display:flex;gap:12px;align-items:center;box-shadow:0 10px 30px rgba(0,0,0,.25);font:500 13.5px/1.4 Manrope,system-ui,sans-serif';
    d.innerHTML = '<span>Mientras ponemos en marcha Silaquia, el administrador puede ver tu espacio <b>en modo lectura</b> para configurarlo. No puede cambiar ni enviar nada en tu nombre.</span><button type="button" style="flex:none;border:0;border-radius:8px;padding:8px 12px;background:#5fe0cf;color:#062b27;font:700 13px Manrope,system-ui,sans-serif;cursor:pointer">Entendido</button>';
    d.querySelector('button').onclick = function () { guarda('sq-aviso-vercomo-v1', 1); d.remove(); };
    document.body.appendChild(d);
  }
  // Si la base de datos no contesta, no se da por buena una lista vacía (sacaría de «Ver como»): se vuelve a intentar
  var intentos = 0;
  function otraVez() { if (++intentos <= 4) setTimeout(arranca, 4000 * intentos); }
  async function arranca() {
    aplica(efectivos()); avisa();
    var vc0 = lee('sq-vercomo'); if (vc0) pintaVuelta(vc0); if (vc0 && !vc0.mods.xima) sinXima(vc0);
    var sb; try { sb = await cliente(); } catch (e) { return; }
    var s = await sb.auth.getSession(); if (!s.data || !s.data.session) return;
    var r = await sb.rpc('mis_modulos'); if (r.error || !r.data) return otraVez();
    var antes = JSON.stringify(lee('sq-mods'));
    guarda('sq-mods', r.data);
    html.classList.toggle('sq-admin', !!r.data.admin);
    if (!r.data.admin) guarda('sq-vercomo', null); // «Ver como» solo para administradores
    aplica(efectivos());
    if (antes !== JSON.stringify(r.data)) avisa();
    if (!r.data.admin) {
      if (/\/xima\.html$/.test(location.pathname) && !r.data.xima) location.replace('mi.html');
      avisoPersona();
      return;
    }
    var g = await Promise.all([sb.rpc('admin_members'), sb.from('space_members').select('space_id,email'), sb.from('spaces').select('id,name'), sb.rpc('ver_como_info', { p_email: '' })]);
    if (g.some(function (x) { return x.error; })) return otraVez();
    var hastaIso = g[3] && g[3].data && g[3].data.hasta, hasta = hastaIso ? new Date(hastaIso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    var gente = (g[0].data || []).filter(function (p) { return p.role !== 'admin'; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var nombres = {}; (g[2].data || []).forEach(function (x) { nombres[x.id] = x.name; });
    var grupos = (g[1].data || []).map(function (x) { return { space_id: x.space_id, email: x.email, nombre: nombres[x.space_id] || x.space_id }; });
    // Si cambiaron los permisos de la persona que estoy mirando, se refrescan
    var vc = lee('sq-vercomo');
    if (vc) {
      var p = gente.find(function (x) { return x.email === vc.email; });
      if (!p) { guarda('sq-vercomo', null); location.reload(); return; }
      var md = p.modulos || {}, nuevo = { admin: false, mi: Array.isArray(md.mi) ? md.mi : ['tareas', 'notas', 'lista', 'mensajes'], xima: !!md.xima };
      var sp = grupos.filter(function (x) { return x.email.toLowerCase() === p.email.toLowerCase(); }).map(function (x) { return x.space_id; });
      if (JSON.stringify(nuevo) !== JSON.stringify(vc.mods) || JSON.stringify(sp) !== JSON.stringify(vc.spaces)) { guarda('sq-vercomo', { email: p.email, name: p.name, uid: vc.uid || null, mods: nuevo, spaces: sp }); aplica(nuevo); avisa(); }
      if (!hastaIso || new Date(hastaIso) < new Date()) { guarda('sq-vercomo', null); location.reload(); return; } // modo caducado
    }
    if (hastaIso && new Date(hastaIso) > new Date()) pintaSelector(sb, gente, grupos, hasta);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arranca); else arranca();
})();
