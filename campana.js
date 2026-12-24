/* Synqalia · Peticiones, Firmas, Mensajes y Alarmas de la franja de arriba (Mi trabajo, Equipo, Xima, Acuerdos, Seguridad).
   Cada cosa sale en UN solo sitio; lo reparte el servidor (función mis_avisos, 20261222250000_avisos_tres_iconos.sql):
   - Peticiones (rojo): lo que espera tu decisión, de cualquier módulo. Solo baja cuando se decide. Un icono por departamento
     (casco = Obras, tienda = Franquicias…; «depto», 20261223140000_peticiones_departamento.sql), y solo los que tienen algo.
     Por debajo de 1080 px no caben: queda un icono con el total y, dentro, el filtro por departamento.
   - Firmas (rojo): documentos que esperan tu firma (mis_firmas, 20261224150000_firmas_pendientes.sql). El icono solo sale si hay
     alguno, y se va al firmar. Lleva a firmar.html con tu sesión, sin buscar el enlace del correo.
   - Mensajes (gris): comunicados, respuestas, menciones, notas y decisiones sobre lo que pediste. A cero al abrirlo.
   - Alarmas (gris): vencimientos y tus tareas y notas con fecha, solo lo de hoy y lo vencido, agrupado en una línea.
   Los de seguridad (permisos, entradas) están en Seguridad y descargas; aquí solo un enlace al pie de Alarmas.
   En el móvil es un solo icono con todos los apartados.
   Cada persona ve solo lo suyo (RLS), también con «Ver como»: el cliente lleva la identidad de esa persona (__sqSbOpts).
   Cuando cambian, avisa con el evento «sq-avisos» para que la tarjeta de Inicio se refresque. */
(function () {
  'use strict';
  if (window.__sqCampana) return; window.__sqCampana = true;
  var URL_SB = 'https://bijxbyoahhbvvegvwrlu.supabase.co', KEY = 'sb_publishable_u7Zerof3GH6oB9XaNb-3lA_TmsJcYY6';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var TIPO = { mencion: 'te ha mencionado', tablero: 'ha avisado a todo el tablero', respuesta: 'ha respondido' };
  var sb = null, chan = null, busy = false, otra = false, members = {}, t = null;
  var D = null, cajas = [], nuevos = {}, todas = {};   // D: última lectura; nuevos: mensajes que se marcan como recién llegados; todas: grupos desplegados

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
  // Los que solo traen la pantalla («index.html#local-5», «./#resenas», «#local-5») son siempre de Equipo: sin «?z=equipo»
  // la entrada devolvía al administrador a Mi trabajo y la petición no se podía abrir
  function href(a) {
    // sin acceso a la ficha (el supervisor que no está en Works): se decide aquí mismo, el enlace no lleva a ningún sitio
    if (a.ficha === false) return 'mi.html';
    if (a.enlace) return String(a.enlace).replace(/^(?:\.\/)?(?:index\.html)?#(?=[a-z]+-|resenas$)/, './?z=equipo#');
    if (a.item_id) return './?z=equipo&item=' + a.item_id + '&com=1#board-' + a.board_id;
    return 'mi.html';
  }
  var hoy = function () { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  // La tarjeta de Inicio (avisos-inicio.js) lee lo mismo
  function leer(cli) { return cli.rpc('mis_avisos', { p_hoy: hoy() }); }
  function marcar(cli, ids) { return ids.length ? cli.from('avisos').update({ read_at: new Date().toISOString() }).in('id', ids).is('read_at', null) : Promise.resolve({}); }

  // ---- departamentos de las peticiones, siempre en este orden: nombre, color en la franja, color en las listas, dibujo
  var DEP = {
    obras: ['Obras', '#ffc163', '#b45f06', '<path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5"/><path d="M14 6a6 6 0 0 1 6 6v3"/><path d="M4 15v-3a6 6 0 0 1 6-6"/><rect x="2" y="15" width="20" height="4" rx="1"/>'],
    franquicias: ['Franquicias', '#c9a8ff', '#7c4fc4', '<path d="M3 9 4.5 4h15L21 9"/><path d="M4 9v11h16V9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M10 20v-5h4v5"/>'],
    propios: ['Salones propios', '#8cc8ff', '#1f6fbf', '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9"/><path d="M14.5 14.5 20 20"/><path d="M8.1 8.1 12 12"/>'],
    expansion: ['Expansión', '#8fe3a0', '#2c7d43', '<path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="10" r="2.5"/>'],
    otras: ['Otras', '#e3e6ec', '#59627a', '<circle cx="12" cy="12" r="9"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>']
  };
  var DEPS = Object.keys(DEP);
  // El departamento lo pone el servidor; si aún no viene, se deduce del tipo. Lo que no encaje va a «Otras»: nunca se pierde
  function depto(p) {
    if (DEP[p.depto]) return p.depto;
    var ti = p.tipo;
    if (/^(obra|obra_aprobacion|visto_bueno|presupuesto)$/.test(ti)) return 'obras';
    if (ti === 'acuerdo' || ti === 'ticket') return 'franquicias';
    if (ti === 'salon' && /alta|apertura/.test(p.titulo)) return 'expansion';
    return ti === 'resena' ? 'propios' : 'otras';
  }
  function deptos(l) { return DEPS.map(function (k) { return { k: k, nombre: DEP[k][0], n: l.filter(function (p) { return depto(p) === k; }).length }; }).filter(function (x) { return x.n; }); }
  function dibujo(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + DEP[k][3] + '</svg>'; }
  function redondo(k) { return '<span class="ic sq-dp" style="background:' + DEP[k][2] + '">' + dibujo(k) + '</span>'; }

  /* Altas, aperturas y cierres de salón: se aprueban o rechazan aquí mismo, sin entrar en la ficha (función local_decidir, que
     comprueba en el servidor que es el administrador y deja auditoría), y las obras de Works, con obra_decidir (igual). Lo usan los tres iconos y la tarjeta «Avisos» de Inicio.
     El cuadro guarda en data-modo que se está a medias («no», «si») o recién decidido («hecho»): mientras, la lista no se repinta. */
  function otroAnio(p) { // una fecha de otro año suele ser un despiste al teclearla, y al aprobar se queda guardada
    var f = / · (\d\d\/\d\d\/(\d{4}))(?: · |$)/.exec(p.texto || '');
    return f && !/alta/.test(p.titulo) && f[2] !== hoy().slice(0, 4) ? f[1] : '';
  }
  var B_INI = '<button type="button" data-dec="no">Rechazar</button><button type="button" class="p" data-dec="si">Aprobar</button>';
  // Documentos de lo que se decide: se abren en el visor, con su permiso y marca de agua
  function docs(p) {
    var l = (p.archivos || []).filter(function (r) { return /^sq:/.test(r); });
    return l.length ? '<div class="dc-docs">' + l.map(function (r, i) { return '<a href="ver.html?ref=' + encodeURIComponent(r) + '" target="_blank" rel="noopener">Ver documento' + (l.length > 1 ? ' ' + (i + 1) : '') + '</a>'; }).join('') + '</div>' : '';
  }
  function decidir(p) {
    if (!/^(salon|obra|visto_bueno)$/.test(p.tipo) || window.__sqVc) return '';
    if (p.tipo === 'visto_bueno') return '<div class="sq-dec" data-vb="' + esc(p.id) + '">' + docs(p) + '<div class="dc-bs">' + B_INI + '</div></div>';
    if (p.tipo === 'obra') return '<div class="sq-dec" data-obra="' + Number(p.id) + '"><div class="dc-bs">' + B_INI + '</div></div>';
    var o = otroAnio(p), l = /#local-(\d+)/.exec(p.enlace || '');
    return '<div class="sq-dec" data-pet="' + Number(p.id) + '" data-local="' + (l ? l[1] : '') + '" data-anio="' + o + '">'
      + (o ? '<div class="dc-ojo">Ojo: la fecha es del ' + o + ', no de este año.</div>' : '') + '<div class="dc-bs">' + B_INI + '</div></div>';
  }
  document.addEventListener('click', async function (e) {
    var b = e.target.closest && e.target.closest('.sq-dec [data-dec]'); if (!b) return;
    var d = b.closest('.sq-dec'), z = d.querySelector('.dc-bs'), k = b.dataset.dec;
    if (k === 'cancela') { delete d.dataset.modo; z.innerHTML = B_INI; return; }
    if (k === 'no') {
      d.dataset.modo = 'no';
      z.innerHTML = '<input type="text" maxlength="500" placeholder="Motivo (lo verá quien la pidió)" aria-label="Motivo del rechazo"><button type="button" data-dec="cancela">Cancelar</button><button type="button" class="x" data-dec="no-ya">Rechazar</button>';
      z.querySelector('input').focus(); return;
    }
    if (k === 'si' && d.dataset.anio) {
      d.dataset.modo = 'si';
      z.innerHTML = '<button type="button" data-dec="cancela">Cancelar</button><button type="button" class="p" data-dec="si-ya">Aprobar con fecha ' + esc(d.dataset.anio) + '</button>'; return;
    }
    var si = k !== 'no-ya', i = z.querySelector('input'), bs = [].slice.call(z.querySelectorAll('button')), cli = window.__sb || sb;
    d.dataset.modo = si ? 'si' : 'no'; bs.forEach(function (x) { x.disabled = true; });
    var r, nota = i && i.value.trim() || null;
    try {
      r = await (d.dataset.vb ? cli.rpc('obra_vb_decidir', { p_item: Number(d.dataset.vb.split('-')[0]), p_factura: d.dataset.vb.slice(d.dataset.vb.indexOf('-') + 1), p_si: si, p_nota: nota })
        : d.dataset.obra ? cli.rpc('obra_decidir', { p_item: Number(d.dataset.obra), p_decision: si ? 'aprobada' : 'rechazada', p_nota: nota })
        : cli.rpc('local_decidir', { p_id: Number(d.dataset.pet), p_aprobar: si, p_comentario: nota }));
    } catch (er) { r = { error: er }; }
    if (r.error) {
      bs.forEach(function (x) { x.disabled = false; });
      var m = d.querySelector('.dc-er') || d.appendChild(document.createElement('div')); m.className = 'dc-er'; m.setAttribute('role', 'alert');
      m.textContent = 'No se ha podido guardar: ' + (r.error.message || 'sin conexión'); return;
    }
    d.dataset.modo = 'hecho';
    d.innerHTML = '<div class="dc-ok" role="status">' + (si ? '✓ Aprobada' : 'Rechazada') + '. Se avisa a quien la pidió.</div>';
    // si la ficha de ese salón (o el maestro) está abierta detrás, se vuelve a leer
    if (location.hash === '#local-' + d.dataset.local || /^#maestro-/.test(location.hash)) window.dispatchEvent(new Event('hashchange'));
    setTimeout(function () { delete d.dataset.modo; carga(); avisa(); }, 2500);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.matches && e.target.matches('.sq-dec input')) { e.preventDefault(); e.target.closest('.sq-dec').querySelector('[data-dec="no-ya"]').click(); }
  });
  window.SQAvisos = { tono: tono, href: href, ago: ago, leer: leer, marcar: marcar, decidir: decidir, css: css, depto: depto, deptos: deptos, redondo: redondo, abrir: abrir, encaja: encaja, firmas: firmas, hrefFirma: hrefFirma };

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
  background: #5d6680; color: #fff; font: 700 11px/18px "Manrope", system-ui, sans-serif; text-align: center; border: 2px solid #0b0e13; }\
.sq-bell-n.r { background: #e2445c; }\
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
.sq-dp svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }\
.sq-bell-h .sq-dp { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; color: #fff; margin: -4px 0; } .sq-bell-h .sq-dp + b { margin-right: auto; }\
.sq-dep + .sq-dep, .sq-dep + .sq-sobre, .sq-dep + .sq-fir, .sq-fir + .sq-sobre { margin-left: -6px; } .sq-dep .sq-bell-n.r { background: #d6334c; }\
.sq-chips { display: flex; flex-wrap: wrap; gap: 4px; padding: 9px 8px; border-bottom: 1px solid #eef0f5; }\
.sq-chips button { display: flex; align-items: center; gap: 4px; min-height: 40px; padding: 0 7px; border: 1px solid #d5dae6; border-radius: 10px; background: #fff; color: #1f2430; font: 700 13.5px/1 "Manrope", system-ui, sans-serif; cursor: pointer; }\
.sq-chips svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }\
.sq-chips button[aria-pressed="true"] { background: #1f2430; border-color: #1f2430; color: #fff; }\
button.sq-bell-s { width: 100%; border-width: 1px 0 0; background: #fff; font: 600 13px/1.35 system-ui, sans-serif; color: #0064cc; text-align: left; cursor: pointer; }\
.sq-dec { padding: 0 8px 10px 48px; font: 400 13px/1.35 system-ui, sans-serif; } .av-list .sq-dec { padding: 0 10px 6px 50px; }\
.sq-dec .dc-bs { display: flex; flex-wrap: wrap; gap: 8px; } .sq-dec .dc-ojo { color: #9a5b00; font-weight: 600; margin-bottom: 7px; }\
.sq-dec .dc-docs { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 8px; } .sq-dec .dc-docs a { color: #0064cc; font-weight: 600; }\
.sq-dec .dc-er { color: #c62f3b; margin-top: 6px; } .sq-dec .dc-ok { color: #0f766e; font-weight: 700; padding: 6px 0; }\
.sq-dec button { font: 600 13px/1 system-ui, sans-serif; min-height: 36px; padding: 0 14px; border-radius: 9px; border: 1px solid #cfd5e2; background: #fff; color: #1f2430; cursor: pointer; }\
.sq-dec button.p { background: #0f766e; border-color: #0f766e; color: #fff; } .sq-dec button.x { background: #c62f3b; border-color: #c62f3b; color: #fff; } .sq-dec button:disabled { opacity: .5; cursor: default; }\
.sq-dec input { flex: 1 1 100%; min-width: 0; box-sizing: border-box; height: 38px; padding: 0 10px; border: 1px solid #cfd5e2; border-radius: 9px; font: 400 16px system-ui, sans-serif; background: #fff; color: #1f2430; }\
.sq-bell-s { display: block; padding: 10px 14px; border-top: 1px solid #eef0f5; color: #5d6680; text-decoration: none; font-size: 12.5px; }\
.sq-bell-s:hover { background: #f3f5fa; }\
.sq-bell-v { padding: 18px 14px; opacity: .65; text-align: center; }\
.sq-bell-g { padding: 10px 8px 2px; font-size: 11.5px; font-weight: 700; color: #5d6680; }\
.sq-bell-mas { border: 0; background: transparent; font: inherit; font-size: 12.5px; color: #0073ea; cursor: pointer; text-align: left; padding: 6px 8px 8px 48px; }\
.sq-bell-t { display: flex; border-bottom: 1px solid #eef0f5; position: sticky; top: 0; background: #fff; z-index: 1; }\
.sq-bell-t button { flex: 1; font: 700 13px/1 "Manrope", system-ui, sans-serif; border: 0; border-bottom: 2px solid transparent; background: transparent; color: #5d6680; padding: 14px 4px 12px; cursor: pointer; }\
.sq-bell-t button:first-child:nth-last-child(4), .sq-bell-t button:first-child:nth-last-child(4) ~ button { font-size: 12px; padding-left: 1px; padding-right: 1px; white-space: nowrap; }\
.sq-bell-t button[aria-selected="true"] { color: #1f2430; border-color: #0073ea; }\
.sq-bell-t span { display: inline-block; min-width: 17px; padding: 0 4px; margin-left: 5px; box-sizing: border-box; border-radius: 999px; background: #5d6680; color: #fff; font: 700 11px/17px "Manrope", system-ui, sans-serif; }\
.sq-bell-t span.r { background: #e2445c; }\
.sq-uno { display: none; } .sq-uno .sq-bell-h { position: static; }\
@media (max-width: 699px) { .sq-bell-b { width: 34px; } .sq-bell:not(.sq-uno) { display: none; } .sq-uno { display: block; }\
  .sq-bell-m { position: fixed; right: 10px; top: calc(var(--sq-bar, 52px) + env(safe-area-inset-top, 0px) + 6px); } }\
@media print { .sq-bell.sq-bell { display: none; } }';
    document.head.appendChild(s);
  }

  // ---- los apartados
  var SITIO = {
    pet: { clase: 'sq-pet', nombre: 'Peticiones', vacio: 'No tienes nada pendiente de decidir.', icono: '<circle cx="12" cy="12" r="9"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>' },
    fir: { clase: 'sq-fir', nombre: 'Firmas', vacio: 'No tienes nada que firmar.', color: '#ff9ecb', icono: '<path d="M4 16.5 15.2 5.3a2.1 2.1 0 0 1 3 3L7 19.5l-4 1Z"/><path d="M13 20.5h8"/>' },
    men: { clase: 'sq-sobre', nombre: 'Mensajes', vacio: 'Nadie te ha escrito nada nuevo.', icono: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>' },
    ala: { clase: 'sq-camp', nombre: 'Alarmas', vacio: 'Nada vencido ni para hoy.', icono: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>' }
  };
  var CLAVES = ['pet', 'fir', 'men', 'ala'];
  function firmas(d) { return d.firmas || []; } // el servidor aún sin la migración no las manda
  // Con «Ver como» no se firma por nadie: se abre el acuerdo
  function hrefFirma(f) { return window.__sqVc ? 'acuerdos.html?id=' + f.id : href(f); }
  // Alarmas: cuenta líneas, no tareas («37 tareas vencidas» es una)
  function cuantos(k) { return !D ? 0 : k === 'pet' ? D.peticiones.length : k === 'fir' ? firmas(D).length : k === 'men' ? D.sin_leer.length : D.alarmas.filter(function (a) { return !a.leido; }).length; }
  function cuantasDe(d) { return D ? D.peticiones.filter(function (p) { return depto(p) === d; }).length : 0; }
  var tope = function (n) { return n > 99 ? '99+' : String(n); };

  function fila(o) {
    return '<a class="sq-bell-r' + (o.nuevo ? ' nl' : '') + '"' + (o.id ? ' data-aid="' + o.id + '"' : '') + (o.nota ? ' data-nota="' + esc(o.nota) + '"' : '') + ' href="' + esc(o.href) + '">'
      + (o.dep ? redondo(o.dep) : '<span class="ic" style="background:' + esc(o.tono[1]) + '">' + esc(o.tono[0]) + '</span>')
      + '<span><span class="tt" style="display:block">' + esc(o.titulo) + '</span><span class="tx">' + esc(o.texto) + '</span></span>'
      + '<span class="tm">' + esc(o.cuando) + '</span></a>';
  }
  var AHI = 4;   // peticiones que se ven de cada departamento antes de «Ver las demás»
  // dep: solo las de ese departamento; sin él, todas agrupadas
  function listaPet(dep) {
    var una = function (p) { return fila({ href: href(p), titulo: p.titulo, texto: (p.texto || '') + (p.de ? ' · pide ' + p.de : ''), dep: depto(p), cuando: ago(p.desde) }) + decidir(p); };
    var recientes = function (a, b) { return new Date(b.desde) - new Date(a.desde); };
    if (dep) return D.peticiones.filter(function (p) { return depto(p) === dep; }).sort(recientes).map(una).join('');
    return deptos(D.peticiones).map(function (x) {
      var l = D.peticiones.filter(function (p) { return depto(p) === x.k; }).sort(recientes), ver = todas[x.k] || l.length <= AHI + 1 ? l : l.slice(0, AHI);
      return '<div class="sq-bell-g">' + esc(x.nombre) + ' · ' + l.length + '</div>' + ver.map(una).join('')
        + (ver.length < l.length ? '<button type="button" class="sq-bell-mas" data-mas="' + x.k + '">Ver las ' + (l.length - ver.length) + ' restantes</button>' : '');
    }).join('');
  }
  // Filtro por departamento, cuando hay más de uno (icono único: móvil y pantallas estrechas)
  function chips(dep) {
    var l = deptos(D.peticiones); if (l.length < 2) return '';
    return '<div class="sq-chips" role="group" aria-label="Filtrar por departamento"><button type="button" data-chip="" aria-pressed="' + !dep + '">Todas</button>' + l.map(function (x) {
      return '<button type="button" data-chip="' + x.k + '" aria-pressed="' + (dep === x.k) + '" aria-label="' + x.nombre + ': ' + x.n + '" title="' + x.nombre + '"><span style="display:flex;color:' + DEP[x.k][dep === x.k ? 1 : 2] + '">' + dibujo(x.k) + '</span>' + x.n + '</button>';
    }).join('') + '</div>';
  }
  function listaMen() {
    return D.mensajes.map(function (a) {
      var tit = a.titulo, tx = a.texto || '', c = tono(a);
      if (!tit) {
        var mm = members[(a.actor_email || '').toLowerCase()] || {}, nm = mm.name || a.actor_email || '';
        tit = nm.split(' ')[0] + ' ' + (TIPO[a.tipo] || ''); tx = (a.ficha ? a.ficha + ' · ' : '') + (a.comentario || '');
        c = [String(nm).split(/[\s.@]+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join(''), mm.color || '#8891aa'];
      } else if (a.tipo === 'peticion') c = ['✎', '#a25ddc'];
      return fila({ id: a.id, href: href(a), titulo: tit, texto: tx, tono: c, cuando: ago(a.created_at), nuevo: !a.read_at || nuevos[a.id] });
    }).join('');
  }
  function listaFir() {
    return firmas(D).map(function (f) { return fila({ href: hrefFirma(f), titulo: f.titulo, texto: f.texto || '', tono: ['✎', '#b0356f'], cuando: ago(f.desde) }); }).join('');
  }
  function listaAla() {
    var T = { tareas: ['✓', '#fdab3d'], red: ['✓', '#fdab3d'], nota: ['✎', '#a25ddc'], resenas: ['★', '#fdab3d'] };
    return D.alarmas.map(function (a) {
      return fila({ id: a.tipo === 'aviso' ? a.id : 0, nota: a.nota, href: a.enlace ? href(a) : './?z=equipo', titulo: a.titulo, texto: a.texto || '', tono: T[a.tipo] || ['!', '#12a594'], cuando: a.tipo === 'tareas' ? '' : ago(a.desde), nuevo: !a.leido });
    }).join('');
  }
  function cuerpo(k, c) {
    if (!D) return '<div class="sq-bell-v">Cargando…</div>';
    if (k === 'pet') {
      if (!c.dep && c.fil && !deptos(D.peticiones).some(function (x) { return x.k === c.fil; })) c.fil = ''; // ya no queda nada de ese departamento
      var solo = c.dep ? (c.todas ? '' : c.dep) : c.fil, hay = D.peticiones.length, suyas = solo ? cuantasDe(solo) : hay;
      return (c.dep ? '' : chips(c.fil)) + '<div class="sq-bell-l">' + (listaPet(solo) || '<div class="sq-bell-v">' + SITIO.pet.vacio + '</div>') + '</div>'
        + (c.dep && solo && hay > suyas ? '<button type="button" class="sq-bell-s" data-todas>Ver todas mis peticiones (' + hay + ')</button>' : '');
    }
    var h = (k === 'men' ? listaMen : k === 'fir' ? listaFir : listaAla)();
    return '<div class="sq-bell-l">' + (h || '<div class="sq-bell-v">' + SITIO[k].vacio + '</div>') + '</div>'
      + (k === 'ala' && D.seguridad ? '<a class="sq-bell-s" href="seguridad.html">Seguridad: ' + D.seguridad + (D.seguridad === 1 ? ' novedad' : ' novedades') + ' (permisos y entradas) →</a>' : '');
  }
  function numeros() {
    coloca();
    var unico = D ? deptos(D.peticiones) : [];
    cajas.forEach(function (c) {
      if (c.dep) {
        var nd = cuantasDe(c.dep), e = c.box.querySelector('.sq-bell-n'); e.hidden = !nd; e.textContent = tope(nd); e.classList.add('r');
        c.box.querySelector('.sq-bell-b').setAttribute('aria-label', DEP[c.dep][0] + ': ' + nd + ' por decidir'); return;
      }
      // quien solo tiene de un departamento ve su dibujo en el icono de Peticiones
      if (c.k === 'pet') { var kd = unico.length === 1 ? unico[0].k : ''; if (c.pinta !== kd) { c.pinta = kd; c.box.querySelector('.sq-bell-b svg').innerHTML = kd ? DEP[kd][3] : SITIO.pet.icono; c.box.querySelector('.sq-bell-b').style.color = kd ? DEP[kd][1] : ''; } }
      var ks = c.k ? [c.k] : CLAVES, rojo = ks.reduce(function (s, k) { return s + (k === 'pet' || k === 'fir' ? cuantos(k) : 0); }, 0);
      // En el móvil, si hay algo que decidir o firmar, el número es el de eso: lo demás no lo tapa
      var tot = rojo || ks.reduce(function (s, k) { return s + cuantos(k); }, 0);
      var n = c.box.querySelector('.sq-bell-n'); n.hidden = !tot; n.textContent = tope(tot); n.classList.toggle('r', !!rojo);
      c.box.querySelector('.sq-bell-b').setAttribute('aria-label', ks.map(function (k) { return SITIO[k].nombre + (cuantos(k) ? ' (' + cuantos(k) + ')' : ''); }).join(' · '));
    });
  }
  function pinta(sola) { // sola: por una lectura de fondo, no porque la persona haya pulsado algo
    var de = window.__sqVc ? ' de ' + String(window.__sqVc.name || '').split(' ')[0] : '';
    numeros();
    cajas.forEach(function (c) {
      var m = c.box.querySelector('.sq-bell-m'); if (m.hidden || sola && m.querySelector('.sq-dec[data-modo]')) return;
      if (c.tab === 'fir' && !cuantos('fir')) c.tab = 'pet'; // ya está todo firmado: su pestaña se va
      var k = c.k || c.tab, y = m.scrollTop, leer = k === 'ala' && D && D.alarmas.some(function (a) { return a.tipo === 'aviso' && !a.leido; });
      var boton = leer ? '<button type="button" data-leer>Marcar vencimientos como vistos</button>' : '';
      var cab = c.dep && !c.todas ? redondo(c.dep) + '<b>' + esc(DEP[c.dep][0] + de) + ' · ' + cuantasDe(c.dep) + '</b>' : '<b>' + esc((c.dep ? 'Todas las peticiones' : SITIO[k].nombre) + de) + '</b>';
      m.innerHTML = (c.k ? '<div class="sq-bell-h">' + cab + boton + '</div>'
        : '<div class="sq-bell-t" role="tablist">' + CLAVES.filter(function (x) { return x !== 'fir' || cuantos('fir'); }).map(function (x) {
            return '<button type="button" role="tab" data-tab="' + x + '" aria-selected="' + (x === k) + '">' + SITIO[x].nombre + (cuantos(x) ? '<span' + (x === 'pet' || x === 'fir' ? ' class="r"' : '') + '>' + tope(cuantos(x)) + '</span>' : '') + '</button>';
          }).join('') + '</div>' + (de || boton ? '<div class="sq-bell-h"><b>' + esc(de ? SITIO[k].nombre + de : '') + '</b>' + boton + '</div>' : '')) + cuerpo(k, c);
      m.scrollTop = y;
    });
  }

  async function carga() {
    if (!sb) return; if (busy) { otra = true; return; } busy = true;
    try {
      if (!members.ok) { var r = await sb.from('members').select('email,name,color'); (r.data || []).forEach(function (x) { members[String(x.email).toLowerCase()] = x; }); if (r.data) members.ok = 1; }
      var d = await leer(sb); if (d.error || !d.data) return;
      D = d.data; pinta(true); visto();
    } finally { busy = false; if (otra) { otra = false; pronto(); } }
  }
  function avisa() { try { window.dispatchEvent(new CustomEvent('sq-avisos')); } catch (e) {} }
  function pronto() { clearTimeout(t); t = setTimeout(carga, 500); }
  // Los mensajes a la vista se dan por leídos: el número se pone a cero y siguen resaltados mientras el panel está abierto
  async function visto() {
    if (!D || window.__sqVc || !D.sin_leer.length || !cajas.some(function (c) { return (c.k || c.tab) === 'men' && !c.box.querySelector('.sq-bell-m').hidden; })) return;
    var ids = D.sin_leer; ids.forEach(function (i) { nuevos[i] = 1; });
    var r = await marcar(sb, ids); if (r.error) return;
    D.sin_leer = []; pinta(); avisa();
  }

  // El panel se abre hacia la izquierda de su icono; si no cabe, se corre lo justo para verse entero. Lo usa también mejoras.js
  function encaja(m) {
    m.style.right = ''; if (getComputedStyle(m).position !== 'absolute') return;
    var r = m.getBoundingClientRect(); if (r.left < 10) m.style.right = (r.left - 10) / (r.width / m.offsetWidth) + 'px';
  }
  function pieza(k, dep) {
    var c = { k: k, tab: 'pet', dep: dep || '', fil: '' }, s = dep ? { clase: 'sq-dep', nombre: DEP[dep][0], icono: DEP[dep][3] } : SITIO[k] || { clase: 'sq-uno', nombre: 'Avisos', icono: SITIO.ala.icono };
    var box = c.box = document.createElement('div'); box.className = 'sq-bell ' + s.clase;
    box.innerHTML = '<button type="button" class="sq-bell-b" aria-haspopup="true" aria-expanded="false" aria-label="' + s.nombre + '" title="' + s.nombre + '">'
      + '<svg viewBox="0 0 24 24" aria-hidden="true">' + s.icono + '</svg><span class="sq-bell-n" hidden></span></button><div class="sq-bell-m" role="dialog" aria-label="' + s.nombre + '" hidden></div>';
    var b = box.querySelector('.sq-bell-b'), m = box.querySelector('.sq-bell-m');
    if (dep || s.color) b.style.color = dep ? DEP[dep][1] : s.color;
    var cierra = function () { if (m.hidden) return; m.hidden = true; b.setAttribute('aria-expanded', 'false'); nuevos = {}; if (dep || k === 'fir') coloca(); };
    // fil: departamento con el que se abre (desde Inicio)
    c.abre = function (fil) {
      cajas.forEach(function (o) { if (o !== c) o.cierra(); });
      m.hidden = false; b.setAttribute('aria-expanded', 'true'); c.todas = false; c.fil = fil || '';
      if (!k) c.tab = fil ? 'pet' : CLAVES.filter(cuantos)[0] || 'pet';
      pinta(); encaja(m); m.scrollTop = 0; visto(); carga();
    };
    c.cierra = cierra;
    b.onclick = function () { if (m.hidden) c.abre(); else cierra(); };
    document.addEventListener('click', function (e) { if (!e.composedPath().includes(box)) cierra(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cierra(); });
    m.addEventListener('click', async function (e) {
      var x = e.target.closest('[data-tab]'); if (x) { c.tab = x.dataset.tab; pinta(); m.scrollTop = 0; visto(); return; }
      x = e.target.closest('[data-chip]'); if (x) { c.fil = x.dataset.chip; pinta(); m.scrollTop = 0; var ch = m.querySelector('[data-chip="' + c.fil + '"]'); if (ch) ch.focus(); return; }
      if (e.target.closest('[data-todas]')) { c.todas = true; pinta(); m.scrollTop = 0; return; }
      x = e.target.closest('[data-mas]'); if (x) { todas[x.dataset.mas] = 1; pinta(); return; }
      if (e.target.closest('[data-leer]')) {
        await marcar(sb, D.alarmas.filter(function (a) { return a.tipo === 'aviso' && !a.leido; }).map(function (a) { return a.id; })); carga(); avisa(); return;
      }
      x = e.target.closest('[data-nota]');
      if (x) {
        if (window.__sqNotas) { e.preventDefault(); cierra(); window.__sqNotas.open(x.dataset.nota); }
        else { try { sessionStorage.setItem('sq-abrir-nota', x.dataset.nota); } catch (er) {} }
        return;
      }
      x = e.target.closest('a'); if (!x) return;
      e.preventDefault(); var go = x.getAttribute('href'); cierra();
      if (x.dataset.aid) { try { await marcar(sb, [Number(x.dataset.aid)]); } catch (er) {} avisa(); }
      location.href = go;
    });
    cajas.push(c); return box;
  }
  function monta() {
    var bar = document.querySelector('header.sq-bar'); if (!bar || bar.querySelector('.sq-bell')) return false;
    css();
    var ref = bar.querySelector(':scope > .sq-vc') || bar.querySelector(':scope > .sq-switch-bar') || null;
    CLAVES.concat([null]).forEach(function (k) { bar.insertBefore(pieza(k), ref); });
    coloca();
    if (ANCHA.addEventListener) ANCHA.addEventListener('change', function () { cajas.forEach(function (c) { c.cierra(); }); numeros(); });
    return true;
  }
  /* Con sitio, un icono por departamento con algo pendiente; sin él, el icono único de Peticiones. Los que no tocan se quitan de
     la franja (no solo se ocultan): los márgenes dependen de cuál es el primero. Uno abierto no se quita hasta que se cierra. */
  var ANCHA = window.matchMedia('(min-width: 1080px)');
  function coloca() {
    var sobre = cajas.filter(function (c) { return c.k === 'men'; })[0]; if (!sobre || !sobre.box.parentNode) return;
    var bar = sobre.box.parentNode, pon = function (c, si) { if (!si) { if (c.box.parentNode) c.box.remove(); } else if (!c.box.parentNode) { var sig = orden.slice(orden.indexOf(c) + 1).filter(function (o) { return o.box.parentNode; })[0]; bar.insertBefore(c.box, (sig || sobre).box); } };
    if (ANCHA.matches) DEPS.forEach(function (d) { if (cuantasDe(d) && !cajas.some(function (c) { return c.dep === d; })) pieza('pet', d); });
    var orden = DEPS.map(function (d) { return cajas.filter(function (c) { return c.dep === d; })[0]; }).filter(Boolean).concat(cajas.filter(function (c) { return c.k === 'pet' && !c.dep; }), cajas.filter(function (c) { return c.k === 'fir'; }));
    orden.forEach(function (c) { pon(c, c.k === 'fir' ? cuantos('fir') || !c.box.querySelector('.sq-bell-m').hidden : c.dep ? ANCHA.matches && (cuantasDe(c.dep) || !c.box.querySelector('.sq-bell-m').hidden) : !ANCHA.matches); });
  }
  // Abre las peticiones de un departamento en el icono que se vea (tarjeta «Te toca decidir» de Inicio)
  function abrir(dep) {
    var c = cajas.filter(function (x) { return x.box.offsetParent && (x.dep ? x.dep === dep : !x.k || x.k === 'pet'); })[0];
    if (c) { c.abre(dep); c.box.querySelector('.sq-bell-b').focus({ preventScroll: true }); }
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
