/* Synqalia · estrella de reseñas negativas en la franja de arriba (Jaime, 23/12/2026).
   Cuenta las reseñas de 1 a 3★ por gestionar de MIS salones (rpc google_negativas).
   Jaime 24/12: la estrella es SOLO para los área managers (propios y franquicias), cada uno con sus salones; al admin y a marketing
   no les sale (ellos las ven en Locations › «Negativas por gestionar»).
   Solo se ve si hay alguna. Al pulsarla abre Locations › «Negativas por gestionar». Se coloca junto a los iconos de la campana. */
(function () {
  var sb = null, n = 0, box = null, destino = 'marketing';
  function css() {
    if (document.getElementById('sq-estrella-css')) return;
    var s = document.createElement('style'); s.id = 'sq-estrella-css';
    s.textContent = '.sq-estrella{position:relative;flex:none}.sq-estrella .sq-bell-b{color:#ffd166}.sq-estrella .sq-bell-b svg{fill:currentColor;stroke:none}'
      + '.sq-estrella .sq-bell-n{background:#e2445c}@media (max-width:699px){.sq-bell.sq-estrella:not([hidden]){display:block}}@media print{.sq-estrella{display:none!important}}';
    document.head.appendChild(s);
  }
  function monta() {
    var bar = document.querySelector('header.sq-bar'); if (!bar) return false;
    var ref = bar.querySelector(':scope > .sq-bell'); if (!ref) return false; // espera a que la campana ponga sus iconos
    if (box && box.isConnected) return true;
    css();
    box = document.createElement('div'); box.className = 'sq-bell sq-estrella'; box.hidden = true;
    box.innerHTML = '<button type="button" class="sq-bell-b" aria-label="Reseñas negativas por gestionar" title="Reseñas negativas por gestionar">'
      + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z"/></svg><span class="sq-bell-n"></span></button>';
    bar.insertBefore(box, ref);
    box.querySelector('button').onclick = function () {
      try { sessionStorage.setItem('sq-loc-v', 'negativas'); } catch (e) {}
      var h = '#resenas-' + destino;
      if (location.hash === h) location.reload(); else location.hash = h;
    };
    return true;
  }
  function pinta() {
    if (!box) return;
    box.hidden = !n;
    box.querySelector('.sq-bell-n').textContent = n > 99 ? '99+' : String(n);
    box.querySelector('button').setAttribute('aria-label', 'Reseñas negativas por gestionar (' + n + ')');
  }
  async function carga() {
    if (!sb || window.__sqVc) { n = 0; pinta(); return; }
    try {
      var r = await sb.rpc('google_negativas'); if (r.error || !r.data) return;
      n = r.data.gestor ? 0 : +r.data.n || 0; // admin y marketing: sin estrella
      var it = r.data.items || [];
      destino = it.length && it.every(function (x) { return !x.propio; }) ? 'franquicias' : 'propios';
      pinta();
    } catch (e) {}
  }
  async function cliente() { // el mismo cliente que la campana (misma sesión guardada)
    if (window.__sb) return window.__sb;
    var mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    return mod.createClient('https://bijxbyoahhbvvegvwrlu.supabase.co', 'sb_publishable_u7Zerof3GH6oB9XaNb-3lA_TmsJcYY6',
      { ...(window.__sqSbOpts || {}), auth: { storageKey: 'sb-bijxbyoahhbvvegvwrlu-auth-token', autoRefreshToken: false, persistSession: true, detectSessionInUrl: false } });
  }
  async function arranca(i) {
    i = i || 0;
    if (!monta()) { if (i < 40) setTimeout(function () { arranca(i + 1); }, 1500); return; }
    try { sb = sb || await cliente(); var s = await sb.auth.getSession(); if (!s.data || !s.data.session) { if (i < 40) setTimeout(function () { arranca(i + 1); }, 3000); return; } } catch (e) { return; }
    carga();
    setInterval(carga, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) carga(); });
    window.addEventListener('sq-estrella', carga);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { arranca(); }); else arranca();
})();
