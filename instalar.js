/* Synqalia · botón «Instalar Synqalia» (23/12/2026)
   El navegador avisa (beforeinstallprompt) cuando la app se puede instalar en ese equipo: Chrome y Edge en ordenador, Chrome y
   Samsung Internet en Android. Solo entonces se enseñan los botones con la clase «sq-inst» (html.sq-instalable); si ya está
   instalada, o el navegador no lo permite, no sale nada.
   En Mi trabajo se ofrece además una vez con un aviso; con «Ahora no» no vuelve a salir en ese equipo y queda el botón del menú.
   Se carga en la cabecera, antes que el resto, para no perder el aviso del navegador. */
(function () {
  'use strict';
  var html = document.documentElement, pide = null, KEY = 'sq-inst-no';
  var css = document.createElement('style');
  css.textContent = 'html:not(.sq-instalable) .sq-inst,html:not(.sq-instalable) .sq-inst-av{display:none!important}'
    + '.sq-inst-side{display:flex;align-items:center;gap:8px;margin:6px 10px 8px;padding:8px 10px;border-radius:9px;border:1px solid rgba(255,255,255,.18);background:rgba(95,224,207,.12);color:#fff;font-family:inherit;font-size:12px;font-weight:700;line-height:1.2;cursor:pointer;text-align:left}'
    + '.sq-side>.sq-inst-side{display:none}@media (min-width: 700px){.sq-side>.sq-inst-side{display:flex}}' // en el móvil va en «Más»
    + '.sq-inst-side:hover{background:rgba(95,224,207,.22)}.sq-inst-side svg{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}'
    + 'body.sq-mini .sq-inst-side,.shell.collapsed .sq-inst-side{justify-content:center;margin:6px 8px}body.sq-mini .sq-inst-side span,.shell.collapsed .sq-inst-side span{display:none}'
    + '.sq-inst-av{position:fixed;right:18px;bottom:calc(18px + env(safe-area-inset-bottom));z-index:900;box-sizing:border-box;width:min(340px,calc(100vw - 36px));padding:16px;border-radius:14px;background:#121821;color:#fff;box-shadow:0 12px 40px rgba(0,0,0,.35);font-size:14px;line-height:1.45}'
    + '.sq-inst-av b{display:block;font-size:15px;margin-bottom:4px}.sq-inst-av p{margin:0 0 12px;color:rgba(255,255,255,.75)}.sq-inst-av div{display:flex;gap:8px}'
    + '.sq-inst-av button{font:inherit;font-weight:700;min-height:40px;padding:8px 14px;border:0;border-radius:9px;cursor:pointer;background:transparent;color:#fff}.sq-inst-av .sq-inst{background:#5fe0cf;color:#0b0e13}'
    + '@media (max-width:860px){.sq-inst-av{bottom:calc(84px + env(safe-area-inset-bottom))}}@media print{.sq-inst-av{display:none}}';
  document.head.appendChild(css);

  function dijoNo() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function quitaAviso(recuerda) {
    if (recuerda) { try { localStorage.setItem(KEY, '1'); } catch (e) { /* sin almacén */ } }
    var a = document.querySelector('.sq-inst-av'); if (a) a.remove();
  }
  function aviso() {
    if (!/\/mi\.html$/.test(location.pathname) || dijoNo() || document.querySelector('.sq-inst-av')) return;
    var a = document.createElement('aside');
    a.className = 'sq-inst-av'; a.setAttribute('aria-label', 'Instalar Synqalia');
    a.innerHTML = '<b>Instala Synqalia en este equipo</b><p>Tendrás su icono en el escritorio y se abrirá en su propia ventana.</p><div><button type="button" class="sq-inst">Instalar</button><button type="button" class="sq-inst-no">Ahora no</button></div>';
    document.body.appendChild(a);
  }
  addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); // la oferta la hace Synqalia; el icono de instalar de la barra de direcciones sigue saliendo
    pide = e; html.classList.add('sq-instalable');
    if (document.body) aviso(); else addEventListener('DOMContentLoaded', aviso);
  });
  addEventListener('appinstalled', function () { pide = null; html.classList.remove('sq-instalable'); quitaAviso(false); });
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target : null; if (!t) return;
    if (t.closest('.sq-inst-no')) { quitaAviso(true); return; }
    if (!t.closest('.sq-inst') || !pide) return;
    var p = pide; pide = null; // cada aviso del navegador sirve una sola vez; si se cancela, el navegador manda otro
    html.classList.remove('sq-instalable'); quitaAviso(true);
    p.prompt();
  });
})();
