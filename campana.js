/* Synqalia · Sobre y campana de la franja de arriba (Mi trabajo, Equipo, Xima, Acuerdos, Seguridad).
   - Sobre: lo que te envía una persona (peticiones, decisiones, respuestas, menciones) y lo que te toca decidir.
   - Campana: avisos automáticos (vencimientos, recordatorios). Los de seguridad (permisos, entradas) no cuentan aquí:
     están en Seguridad y descargas, y la campana del administrador solo enseña al pie un enlace.
   Regla: si actor_email es el correo de alguien, va al sobre; si lo creó el sistema, a la campana.
   Cada persona ve solo los suyos (RLS), también con «Ver como»: el cliente lleva la identidad de esa persona (__sqSbOpts).
   Los avisos los crea el servidor; aquí solo se leen y se marcan leídos.
   Cuando cambian, avisa con el evento «sq-avisos» para que la tarjeta de Inicio se refresque. */
(function () {
  'use strict';
  if (window.__sqCampana) return; window.__sqCampana = true;
  var URL_SB = 'https://bijxbyoahhbvvegvwrlu.supabase.co', KEY = 'sb_publishable_u7Zerof3GH6oB9XaNb-3lA_TmsJcYY6';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var TIPO = { mencion: 'te ha mencionado', tablero: 'ha avisado a todo el tablero', respuesta: 'ha respondido' };
  var sb = null, sobre = null, camp = null, chan = null, busy = false, members = null, t = null;

  // Icono y color de cada aviso
  function tono(a) {
    var ti = (a.titulo || '').toLowerCase();
    if (a.tipo === 'peticion') return ['?', '#a25ddc'];
    if (a.tipo === 'comunicado') return ['!', '#12a594'];
    if (a.tipo === 'decision') {
      if (/rechaz/.test(ti)) return ['✕', '#df2f4a'];
      if (/devuelt|otra oferta|pospuest/.test(ti)) return ['↺', '#fdab3d'];
      return ['✓', '#00c875'];
    }
    return ['@', '#0073ea'];
  }
  var ago = function (d) { var s = (Date.now() - new Date(d)) / 1000; if (s < 60) return 'ahora'; if (s < 3600) return Math.floor(s / 60) + ' min'; if (s < 86400) return Math.floor(s / 3600) + ' h'; if (s < 604800) return Math.floor(s / 86400) + ' d'; return new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }); };
  // Los enlaces del servidor son relativos a la raíz de la app («./?z=equipo…», «mi.html#ia»)
  function href(a) {
    if (a.enlace) return a.enlace;
    if (a.item_id) return './?z=equipo&item=' + a.item_id + '&com=1#board-' + a.board_id;
    return 'mi.html';
  }
  // Filtros de PostgREST. NO_SEG deja fuera los avisos de seguridad del administrador
  var NO_SEG = 'tipo.neq.comunicado,enlace.is.null,enlace.neq.seguridad.html';
  var dePersona = function (q) { return q.like('actor_email', '%@%').or(NO_SEG); };
  var delSistema = function (q) { return q.or('actor_email.is.null,actor_email.not.like.*@*').or(NO_SEG); };
  var deSeguridad = function (q) { return q.eq('tipo', 'comunicado').eq('enlace', 'seguridad.html'); };
  // Lo que está por decidir ya sale arriba: su aviso «Te piden…» no se repite
  var limpio = function (u) { return String(u || '').replace(/^\.?\//, ''); };
  function sinRepetir(list, pend) { var e = pend.map(function (p) { return limpio(p.enlace); }); return list.filter(function (a) { return !(a.tipo === 'peticion' && a.enlace && e.indexOf(limpio(a.enlace)) >= 0); }); }
  window.SQAvisos = { tono: tono, href: href, ago: ago, NO_SEG: NO_SEG, sinRepetir: sinRepetir };

  function css() {
    if (document.getElementById('sq-bell-css')) return;
    var s = document.createElement('style'); s.id = 'sq-bell-css';
    s.textContent = '\
.sq-bell { position: relative; flex: none; margin-left: auto; }\
.sq-bell + .sq-bell, .sq-bell ~ .sq-vc, .sq-bell ~ .sq-switch-bar { margin-left: 0; }\
.sq-bell-b { position: relative; width: 36px; height: 34px; display: grid; place-items: center; border-radius: 9px; cursor: pointer;\
  border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.05); color: rgba(255,255,255,.82); padding: 0; }\
.sq-bell-b:hover { color: #fff; background: rgba(255,255,255,.1); }\
.sq-bell-b svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }\
.sq-bell-n { position: absolute; top: -5px; right: -5px; min-width: 18px; height: 18px; padding: 0 5px; box-sizing: border-box; border-radius: 999px;\
  background: #e2445c; color: #fff; font: 700 11px/18px "Manrope", system-ui, sans-serif; text-align: center; border: 2px solid #0b0e13; }\
.sq-bell-m { position: absolute; right: 0; top: 42px; width: min(380px, calc(100vw - 20px)); max-height: min(70vh, 520px); overflow: auto; z-index: 80;\
  background: #fff; color: #1f2430; border-radius: 14px; box-shadow: 0 12px 40px rgba(0,0,0,.28); border: 1px solid #dfe3ee; font: 400 13px/1.35 system-ui, sans-serif; }\
.sq-bell-h { position: sticky; top: 0; background: #fff; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 14px 8px; border-bottom: 1px solid #eef0f5; }\
.sq-bell-h b { font: 800 15px/1 "Manrope", system-ui, sans-serif; }\
.sq-bell-h button { font: inherit; font-size: 12.5px; border: 0; background: transparent; color: #0073ea; cursor: pointer; padding: 2px 4px; }\
.sq-bell-l { display: grid; padding: 6px; gap: 2px; }\
.sq-bell-r { display: grid; grid-template-columns: 30px 1fr auto; gap: 10px; align-items: start; padding: 9px 8px; border-radius: 10px; color: inherit; text-decoration: none; }\
.sq-bell-r:hover { background: #f3f5fa; }\
.sq-bell-r.nl { background: rgba(0,115,234,.07); }\
.sq-bell-r .ic { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 14px; }\
.sq-bell-r .tt { font-weight: 700; } .sq-bell-r .tx { opacity: .75; margin-top: 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }\
.sq-bell-r .tm { font-size: 11.5px; opacity: .55; white-space: nowrap; }\
.sq-bell-s { display: block; padding: 10px 14px; border-top: 1px solid #eef0f5; color: #5d6680; text-decoration: none; font-size: 12.5px; }\
.sq-bell-s:hover { background: #f3f5fa; }\
.sq-bell-v { padding: 18px 14px; opacity: .65; text-align: center; }\
@media (max-width: 699px) { .sq-bell-b { width: 34px; } .sq-bell-m { position: fixed; right: 10px; top: calc(var(--sq-bar, 52px) + env(safe-area-inset-top, 0px) + 6px); } }\
.sq-bell-p{border-bottom:1px solid rgba(0,0,0,.08);background:rgba(226,68,92,.05)}.sq-bell-ph{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#c0392b;padding:8px 12px 2px}@media print { .sq-bell { display: none; } }';
    document.head.appendChild(s);
  }

  function pinta(box, list, sinLeer, pend, seg) {
    if (!box) return;
    var nom = box === sobre ? 'Mensajes' : 'Avisos', de = window.__sqVc ? ' de ' + String(window.__sqVc.name || '').split(' ')[0] : '';
    var n = box.querySelector('.sq-bell-n');
    var tot = sinLeer + pend.length;
    n.hidden = !tot; n.textContent = tot > 99 ? '99+' : String(tot);
    box.querySelector('.sq-bell-b').setAttribute('aria-label', nom + (sinLeer ? ' (' + sinLeer + ' sin leer)' : '') + (pend.length ? ' · ' + pend.length + ' por decidir' : ''));
    var m = box.querySelector('.sq-bell-m');
    m.innerHTML = '<div class="sq-bell-h"><b>' + esc(nom + de) + '</b>' + (sinLeer ? '<button type="button" data-leer>Marcar todo leído</button>' : '') + '</div>'
      + (pend.length ? '<div class="sq-bell-p"><div class="sq-bell-ph">Te toca decidir · ' + pend.length + '</div>' + pend.map(function (p) {
          return '<a class="sq-bell-r nl" href="' + esc(p.enlace) + '"><span class="ic" style="background:#e2445c">!</span>'
            + '<span><span class="tt" style="display:block">' + esc(p.titulo) + '</span><span class="tx">' + esc(p.texto) + (p.de ? ' · pide ' + esc(p.de) : '') + '</span></span>'
            + '<span class="tm">' + ago(p.desde) + '</span></a>';
        }).join('') + '</div>' : '')
      + '<div class="sq-bell-l">' + (list.length ? list.map(function (a) {
        var c = tono(a), tit, tx;
        if (a.titulo) { tit = a.titulo; tx = a.texto || ''; }
        else {
          var mm = members[(a.actor_email || '').toLowerCase()] || {}; var nm = mm.name || a.actor_email || '';
          tit = nm.split(' ')[0] + ' ' + (TIPO[a.tipo] || ''); tx = (a.item && a.item.name ? a.item.name + ' · ' : '') + (a.comment && a.comment.body || '');
          c = [String(nm).split(/[\s.@]+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join(''), mm.color || '#8891aa'];
        }
        return '<a class="sq-bell-r' + (a.read_at ? '' : ' nl') + '" data-aid="' + a.id + '" href="' + esc(href(a)) + '">'
          + '<span class="ic" style="background:' + esc(c[1]) + '">' + esc(c[0]) + '</span>'
          + '<span><span class="tt" style="display:block">' + esc(tit) + '</span><span class="tx">' + esc(tx) + '</span></span>'
          + '<span class="tm">' + ago(a.created_at) + '</span></a>';
      }).join('') : '<div class="sq-bell-v">' + (pend.length ? 'Nada más por ahora.' : box === sobre ? 'Nadie te ha escrito nada nuevo.' : 'No hay vencimientos ni recordatorios.') + '</div>') + '</div>'
      + (seg ? '<a class="sq-bell-s" href="seguridad.html">Seguridad: ' + seg + (seg === 1 ? ' novedad' : ' novedades') + ' (permisos y entradas) →</a>' : '');
  }

  async function carga() {
    if (!sb || busy) return; busy = true;
    try {
      if (!members) { var r = await sb.from('members').select('email,name,color'); members = {}; (r.data || []).forEach(function (x) { members[String(x.email).toLowerCase()] = x; }); }
      var CAMPOS = 'id,tipo,titulo,texto,enlace,item_id,board_id,actor_email,created_at,read_at,comment:comments(body),item:items(name)';
      var lee = function (f) { return f(sb.from('avisos').select(CAMPOS)).order('created_at', { ascending: false }).limit(25); };
      var cuenta = function (f) { return f(sb.from('avisos').select('id', { count: 'exact', head: true }).is('read_at', null)); };
      var r = await Promise.all([lee(dePersona), lee(delSistema), sb.rpc('mis_pendientes')]);
      var c = await Promise.all([cuenta(dePersona), cuenta(delSistema), cuenta(deSeguridad)]);
      if (r[0].error || r[1].error) return;
      var pend = !r[2].error && Array.isArray(r[2].data) ? r[2].data : [];
      var todos = r[0].data || [], ver = sinRepetir(todos, pend), nl = function (l) { return l.filter(function (a) { return !a.read_at; }).length; };
      pinta(sobre, ver, Math.max(0, (c[0].count || 0) - (nl(todos) - nl(ver))), pend, 0);
      pinta(camp, r[1].data || [], c[1].count || 0, [], c[2].count || 0);
    } finally { busy = false; }
  }
  function avisa() { try { window.dispatchEvent(new CustomEvent('sq-avisos')); } catch (e) {} }
  function pronto() { clearTimeout(t); t = setTimeout(carga, 500); }

  function pieza(clase, nombre, icono, filtro) {
    var box = document.createElement('div'); box.className = 'sq-bell ' + clase;
    box.innerHTML = '<button type="button" class="sq-bell-b" aria-haspopup="true" aria-expanded="false" aria-label="' + nombre + '" title="' + nombre + '">'
      + '<svg viewBox="0 0 24 24" aria-hidden="true">' + icono + '</svg><span class="sq-bell-n" hidden></span></button><div class="sq-bell-m" role="dialog" aria-label="' + nombre + '" hidden></div>';
    var b = box.querySelector('.sq-bell-b'), m = box.querySelector('.sq-bell-m');
    var cierra = function () { m.hidden = true; b.setAttribute('aria-expanded', 'false'); };
    b.onclick = function () { m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden)); if (!m.hidden) carga(); };
    document.addEventListener('click', function (e) { if (!e.composedPath().includes(box)) cierra(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cierra(); });
    m.addEventListener('click', async function (e) {
      if (e.target.closest('[data-leer]')) {
        e.preventDefault(); await filtro(sb.from('avisos').update({ read_at: new Date().toISOString() }).is('read_at', null)); carga(); avisa(); return;
      }
      var a = e.target.closest('[data-aid]');
      if (a) { e.preventDefault(); var go = a.getAttribute('href'); cierra();
        try { await sb.from('avisos').update({ read_at: new Date().toISOString() }).eq('id', Number(a.dataset.aid)).is('read_at', null); } catch (er) {}
        avisa(); location.href = go; }
    });
    return box;
  }
  function monta() {
    var bar = document.querySelector('header.sq-bar'); if (!bar || bar.querySelector('.sq-bell')) return false;
    css();
    sobre = pieza('sq-sobre', 'Mensajes', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>', dePersona);
    camp = pieza('sq-camp', 'Avisos', '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>', delSistema);
    var ref = bar.querySelector(':scope > .sq-vc') || bar.querySelector(':scope > .sq-switch-bar') || null;
    bar.insertBefore(sobre, ref); bar.insertBefore(camp, ref);
    return true;
  }

  async function cliente() {
    if (window.__sb) return window.__sb;
    var mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    return mod.createClient(URL_SB, KEY, { ...(window.__sqSbOpts || {}), auth: { storageKey: 'sb-bijxbyoahhbvvegvwrlu-auth-token', autoRefreshToken: false, persistSession: true, detectSessionInUrl: false } });
  }
  async function arranca(intento) {
    intento = intento || 0;
    // En Mi trabajo el cliente de la página (window.__sb) llega un poco después; se espera un momento
    if (!window.__sb && /mi\.html/.test(location.pathname) && intento < 8) { setTimeout(function () { arranca(intento + 1); }, 700); return; }
    try { sb = await cliente(); } catch (e) { return; }
    var s = await sb.auth.getSession(); if (!s.data || !s.data.session) { if (intento < 20) setTimeout(function () { arranca(intento + 1); }, 3000); return; }
    if (!monta()) return;
    carga();
    try { chan = sb.channel('avisos-campana').on('postgres_changes', { event: '*', schema: 'public', table: 'avisos' }, function () { pronto(); avisa(); }).subscribe(); } catch (e) {}
    setInterval(carga, 2 * 60 * 1000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) carga(); });
    window.addEventListener('sq-avisos-leidos', pronto);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { arranca(); }); else arranca();
})();
