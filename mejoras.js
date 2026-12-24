/* Synqalia · Buzón de mejoras (Mi trabajo, Equipo y Xima): campana propia en la franja, junto a la general, y ventana «Mejoras».
   - Cualquier persona propone una mejora o deja un comentario y ve las suyas: pendientes y respondidas.
   - El icono lleva dos números. A la derecha, siempre, las que esperan algo de quien mira. A la izquierda, las que siguen en circulación; para el administrador, las que esperan a quien las pidió.
   - Una mejora hecha no se cierra hasta que quien la pidió dice «De acuerdo». Si dice que sigue fallando, vuelve a desarrollo; ya cerrada, hay que proponer otra.
   - Si está encendido (datos.claude), el administrador tiene en cada mejora un segundo chat, privado, con Claude, que lo lee cuando el administrador le avisa en el proyecto.
   - El administrador las responde desde aquí. Los demás lo ven siempre como «Desarrollador»: el servidor nunca envía su nombre.
   - «Aprobar» no obliga a escribir: el encargo se rellena con lo que pidió la persona (defecto) y se le puede añadir una indicación, hablada o escrita, con «Aprobar con indicaciones».
     Cada encargo aprobado se guarda aparte y es lo único que se desarrolla.
   Todo pasa por funciones de la base de datos (mejoras_lista, mejora_detalle, mejora_crear…), que comprueban empresa, persona y permiso.
   Prefijo propio «sqmj»: «sqm» es de Mensajes (mensajes.css) y en Mi trabajo se mezclaban los estilos.
   Los textos de las personas se pintan siempre escapados. */
(function () {
  'use strict';
  if (window.__sqMejoras) return; window.__sqMejoras = true;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var TIPO = { mejora: 'Mejora', nuevo: 'Algo nuevo', fallo: 'Algo que falla', comentario: 'Comentario' };
  var ESTADO = {
    pendiente: ['Pendiente', '#8a5a00', '#fff1d6'], aclarar: ['Falta aclarar', '#8a3b00', '#ffe6d5'], aprobada: ['Aprobada', '#0b6b3a', '#dcf5e6'],
    aplazada: ['Aplazada', '#4b5468', '#e9ecf3'], rechazada: ['Rechazada', '#a3202f', '#fde4e7'], unida: ['Unida a otra', '#4b5468', '#e9ecf3'],
    desarrollo: ['En desarrollo', '#1c4fb8', '#e2ebff'], revisar: ['Lista para probar', '#6a2bb0', '#f0e6fd'], publicada: ['Hecha', '#0b6b3a', '#c9efd8'], contestada: ['Contestada', '#0b6b3a', '#dcf5e6'],
  };
  var MARCHA = ['aprobada', 'desarrollo', 'revisar'], ESPERA = ['pendiente', 'aclarar'];
  var sb = null, box = null, dlg = null, datos = { dev: false, lista: [] }, ocupada = false, borrador = null, enc = {}, conv = null;
  var st = { tab: '', q: '', tipo: '', modulo: '', de: '', col: 'cambio', dir: -1, id: null };

  var fecha = function (d) { return new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
  var hora = function (d) { return new Date(d).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
  // La unida sigue a la principal
  var real = function (x) { return x.estado === 'unida' ? x.estado_principal : x.estado; };
  // Hecha y sin el «De acuerdo» de quien la pidió
  var faltaOk = function (x) { return !x.conforme && (real(x) === 'revisar' || real(x) === 'publicada'); };
  // En circulación: ni rechazada, ni contestada, ni cerrada con el «De acuerdo»
  var abierta = function (x) { return !(datos.dev && x.estado === 'unida') && !x.conforme && ['rechazada', 'contestada'].indexOf(real(x)) < 0; };
  var nomEstado = function (x) {
    var e = x.estado, n = (ESTADO[e] || [e])[0];
    if (e === 'unida') return n + (x.conforme ? ' · cerrada' : !datos.dev && faltaOk(x) ? ' · compruébala' : ESTADO[x.estado_principal] ? ' · ' + ESTADO[x.estado_principal][0].toLowerCase() : '');
    if (e === 'publicada' && x.conforme) return 'Cerrada, de acuerdo';
    if (!datos.dev && faltaOk(x)) return 'Hecha: compruébala';
    return e === 'publicada' ? 'Hecha, falta su OK' : n; };
  var chip = function (x) { var c = ESTADO[x.estado] || ['', '#4b5468', '#e9ecf3']; return '<span class="sqmj-c" style="color:' + c[1] + ';background:' + c[2] + '">' + esc(nomEstado(x)) + '</span>'; };
  // Lo que espera a quien mira. Desarrollador: sin decidir, lista para probar, aprobada sin empezar o con algo nuevo que leer. Quien pide: una respuesta sin leer, una pregunta sin contestar o algo hecho que comprobar
  var meToca = function (x) { return x.nuevo || (datos.dev ? ['pendiente', 'revisar', 'aprobada'].indexOf(x.estado) >= 0 : x.estado === 'aclarar' || faltaOk(x)); };
  // El desarrollador espera a la persona: no ha contestado o le falta decir «De acuerdo» a algo hecho
  var espero = function (x) { return x.estado === 'aclarar' || !x.conforme && real(x) === 'publicada'; };
  // Sus mejoras, por quién tiene que mover ficha. Cada una sale en un solo grupo; las unidas van con la principal
  var GRUPOS = [
    ['toca', 'Te toca a ti', meToca],
    ['espera', 'Esperas a otra persona', espero],
    ['marcha', 'En desarrollo', function (x) { return x.estado === 'desarrollo'; }],
    ['aplazadas', 'Aplazadas', function (x) { return x.estado === 'aplazada'; }]];
  var grupo = function (x) { return GRUPOS.find(function (g) { return g[2](x); }); };
  var quehacer = function (x) {
    return x.estado === 'pendiente' ? 'Decide si se hace' : x.estado === 'revisar' ? 'Pruébala' : x.nuevo ? 'Lee lo nuevo' : x.estado === 'aprobada' ? 'Avisa a Claude en el proyecto'
      : x.estado === 'aclarar' ? 'Falta que conteste' : espero(x) ? 'Falta que la pruebe' : ''; };
  // Enlace al trabajo (PR o hilo del proyecto); solo lo recibe el administrador
  var trabajo = function (x, t) { return /^https:\/\/(github\.com|claude\.ai)\//.test(x.enlace || '') ? '<a class="sqmj-en" href="' + esc(x.enlace) + '" target="_blank" rel="noopener">' + t + '</a>' : ''; };
  var soloVer = function () { return !!window.__sqVc; };

  function css() {
    if (document.getElementById('sqmj-css')) return;
    var s = document.createElement('style'); s.id = 'sqmj-css';
    s.textContent = `
.sq-mej{position:relative;flex:none;margin-left:auto}.sq-mej ~ .sq-bell,.sq-mej ~ .sq-vc,.sq-mej ~ .sq-switch-bar{margin-left:0}
.sq-mej-b{position:relative;height:34px;padding:0 11px;display:flex;align-items:center;gap:7px;border-radius:9px;cursor:pointer;border:1px solid rgba(95,224,207,.45);background:rgba(95,224,207,.12);color:#5fe0cf;font:700 12.5px/1 "Manrope",system-ui,sans-serif}
.sq-mej-b:hover{background:rgba(95,224,207,.22)}.sq-mej-b svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.sq-mej-n{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:999px;background:#5fe0cf;color:#062b27;font:800 11px/15px "Manrope",system-ui,sans-serif;text-align:center;border:2px solid #0b0e13}
.sq-mej-b.dev .sq-mej-n:not(.iz){background:#ffb84d;color:#3b2500}.sq-mej-n.iz{right:auto;left:-6px;background:#fff;color:#1c2330}
.sq-mej-m{position:absolute;right:0;top:42px;width:min(380px,calc(100vw - 20px));max-height:min(72vh,540px);overflow:auto;z-index:80;background:#fff;color:#1f2430;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.28);border:1px solid #dfe3ee;font:400 13px/1.35 system-ui,sans-serif}
.sq-mej-m[hidden],.sq-mej-n[hidden]{display:none}
.sq-mej-h{position:sticky;top:0;background:#fff;display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid #eef0f5}.sq-mej-h b{font:800 15px/1 "Manrope",system-ui,sans-serif}
.sq-mej-r{display:grid;grid-template-columns:1fr auto;gap:4px 10px;width:100%;box-sizing:border-box;padding:10px 14px;border:0;border-bottom:1px solid #f1f3f7;background:none;text-align:left;font:inherit;color:inherit;cursor:pointer}
.sq-mej-r:hover{background:#f3f5fa}.sq-mej-r.nl{background:#e9faf7}.sq-mej-r .sqmj-c{align-self:start}.sq-mej-r b{font-weight:700;overflow-wrap:anywhere}.sq-mej-r small{grid-column:1/-1;color:#5d6680;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px}
.sq-mej-g{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#5d6680;padding:10px 14px 4px}.sq-mej-v{padding:18px 14px;color:#5d6680;text-align:center}
.sq-mej-f{position:sticky;bottom:0;background:#fff;padding:10px 14px;border-top:1px solid #eef0f5}.sq-mej-f button{width:100%}
.sqmj-c{display:inline-block;padding:3px 9px;border-radius:999px;font:700 11.5px/1.35 system-ui,sans-serif;white-space:nowrap}
.sqmj-bt{font:600 14px/1.2 "Manrope",system-ui,sans-serif;border:1px solid #cdd4de;background:#fff;color:#1c2330;border-radius:9px;padding:9px 14px;min-height:40px;cursor:pointer}.sqmj-bt:hover{background:#f3f5fa}
.sqmj-bt.p{background:#0b6b62;border-color:#0b6b62;color:#fff}.sqmj-bt.p:hover{background:#095a52}.sqmj-bt.r{color:#a3202f}.sqmj-bt:disabled{opacity:.5;cursor:default}
dialog.sqmj{border:0;border-radius:16px;padding:0;width:min(1040px,calc(100vw - 24px));height:min(820px,calc(100dvh - 24px));max-width:none;max-height:none;color:#1c2330;background:#fff;font:400 14.5px/1.5 system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.35);color-scheme:light;overflow:hidden}
dialog.sqmj[open]{display:grid;grid-template-rows:auto minmax(0,1fr)}dialog.sqmj::backdrop{background:rgba(11,14,19,.55)}
.sqmj *{box-sizing:border-box}.sqmj :focus-visible,.sq-mej :focus-visible{outline:2px solid #0b8f82;outline-offset:2px}
.sqmj-h{display:flex;align-items:center;gap:10px;padding:14px 20px;border-bottom:1px solid #e6e9f1}.sqmj-h h2{margin:0;font:800 19px/1.2 "Manrope",system-ui,sans-serif;flex:1}
.sqmj-x{width:40px;min-width:40px;padding:0}.sqmj-b{overflow:auto;padding:18px 20px 28px}
.sqmj-t{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.sqmj-t button{font:600 13.5px/1 "Manrope",system-ui,sans-serif;border:1px solid #dfe3ee;background:#fff;color:#3b4358;border-radius:999px;padding:9px 13px;cursor:pointer}.sqmj-t button[aria-pressed=true]{background:#1c2330;border-color:#1c2330;color:#fff}
.sqmj-fi{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}.sqmj-fi input{flex:1 1 180px}.sqmj input,.sqmj select,.sqmj textarea{font:inherit;color:#1c2330;background:#fff;border:1px solid #cdd4de;border-radius:9px;padding:9px 11px;min-width:0;max-width:100%}.sqmj textarea{width:100%;resize:vertical}
.sqmj table{width:100%;border-collapse:collapse}.sqmj th{text-align:left;padding:0;border-bottom:1px solid #dfe3ee}.sqmj th button{font:700 12px/1.2 system-ui,sans-serif;color:#5d6680;border:0;background:none;padding:9px 8px;cursor:pointer;white-space:nowrap}
.sqmj td{padding:11px 8px;border-bottom:1px solid #eef0f5;vertical-align:top}.sqmj tbody tr{cursor:pointer}.sqmj tbody tr:hover{background:#f7f8fc}.sqmj tr.nl{background:#e9faf7}
.sqmj .ti{font:700 14.5px/1.35 system-ui,sans-serif;border:0;background:none;padding:0;color:inherit;text-align:left;cursor:pointer;overflow-wrap:anywhere}
.sqmj-vacio{padding:44px 16px;text-align:center;color:#5d6680}
.sqmj-d{display:grid;gap:22px;grid-template-columns:minmax(0,1fr)}.sqmj-d.dos{grid-template-columns:minmax(0,1.1fr) minmax(0,1fr)}
.sqmj h3{margin:0 0 4px;font:800 18px/1.3 "Manrope",system-ui,sans-serif;overflow-wrap:anywhere}.sqmj h4{margin:18px 0 4px;font:700 13px/1.3 system-ui,sans-serif;color:#5d6680}.sqmj .tx{white-space:pre-wrap;overflow-wrap:anywhere;margin:0}.sqmj .me{color:#5d6680;font-size:13px;margin:6px 0 0}
.sqmj-ms{display:flex;flex-direction:column;gap:10px;margin:14px 0}.sqmj-ms .bu{max-width:88%;align-self:flex-start;border-radius:4px 14px 14px 14px;padding:9px 13px;background:#f3f5fa;overflow-wrap:anywhere}.sqmj-ms .bu.mi{align-self:flex-end;border-radius:14px 4px 14px 14px;background:#e3f8f5}.sqmj-ms .bu>b{display:block;font-size:12px;color:#3b4358}.sqmj-ms .bu h4{margin:8px 0 2px}.sqmj-ms i{display:block;font:700 12px/1.6 system-ui,sans-serif;color:#0b4f48}
.sqmj-ac{border:1px solid #dfe3ee;border-radius:14px;padding:16px;align-self:start}.sqmj-ac h4:first-child{margin-top:0}.sqmj-bs{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.sqmj-fo{display:grid;gap:16px;max-width:680px}.sqmj-fo label,.sqmj-ac label{display:grid;gap:5px;font-weight:650;font-size:14px}.sqmj-ac form{display:grid;gap:12px}.sqmj label small{font-weight:400;color:#5d6680}.sqmj label input,.sqmj label textarea,.sqmj label select{font-weight:400}
.sqmj fieldset{border:0;padding:0;margin:0;display:flex;gap:8px;flex-wrap:wrap}.sqmj legend{font-weight:650;font-size:14px;margin-bottom:6px;padding:0}.sqmj-op{position:relative;display:block!important}.sqmj-op input{position:absolute;opacity:0;inset:0;width:100%;height:100%;cursor:pointer}.sqmj-op span{display:block;border:1px solid #cdd4de;border-radius:9px;padding:9px 13px}.sqmj-op input:checked+span{border-color:#0b6b62;background:#e3f8f5;color:#0b4f48}.sqmj-op input:focus-visible+span{outline:2px solid #0b8f82;outline-offset:2px}
.sqmj-ad{display:grid;gap:8px;font-size:14px}.sqmj-ad>b{font-weight:650}.sqmj-ad>small{color:#5d6680}.sqmj-fs{display:flex;gap:8px;flex-wrap:wrap}.sqmj-fs:empty{display:none}
.sqmj-fs>div{display:flex;align-items:center;gap:8px;max-width:100%;border:1px solid #dfe3ee;border-radius:10px;padding:6px}.sqmj-fs img{width:72px;height:52px;object-fit:cover;border-radius:6px}.sqmj-fs span{min-width:0;overflow-wrap:anywhere;font-size:13px}.sqmj-fs button{padding:0;width:40px;flex:none}
.sqmj-en{color:#0b6b62;font-weight:600}.sqmj-pa{list-style:none;display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 8px;padding:0;font-size:13px}.sqmj-pa li{padding:4px 10px;border-radius:999px;background:#eef0f5;color:#5d6680}.sqmj-pa .si{background:#dcf5e6;color:#0b6b3a}.sqmj-pa .si::before{content:"✓ "}.sqmj-pa .ya{background:#1c4fb8;color:#fff;font-weight:700}.sqmj-re{display:grid;gap:8px;margin-top:16px}.sqmj-re[hidden]{display:none}.sqmj-re label{display:grid;gap:5px;font-weight:650}.sqmj-em{color:#a3202f;font-weight:600;font-size:13px}.sqmj-ac summary{cursor:pointer;font-weight:600;font-size:14px;padding:8px 0}.sqmj-ac details label{margin-top:10px}
.sqmj-ab{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:space-between;background:#fff1d6;color:#5f3e00;border-radius:10px;padding:10px 14px;margin:0 0 14px}
.sqmj-er{color:#a3202f;font-weight:600;margin:0}.sqmj-er:empty{display:none}.sqmj-ok{background:#dcf5e6;color:#0b4f2c;border-radius:10px;padding:10px 14px;margin:0 0 14px}
@media (max-width:820px){.sqmj-d.dos{grid-template-columns:minmax(0,1fr)}}
@media (max-width:899px){.sq-mej-b span:not(.sq-mej-n){display:none}.sq-mej-b{width:36px;padding:0;justify-content:center}}
@media (max-width:699px){.sq-mej-b{width:34px}.sq-mej-m{position:fixed;right:10px;top:calc(var(--sq-bar,52px) + env(safe-area-inset-top,0px) + 6px)}
dialog.sqmj{width:100vw;height:100dvh;border-radius:0}.sqmj-h{padding:10px 12px}.sqmj-b{padding:14px 12px 28px}.sqmj input,.sqmj select,.sqmj textarea{font-size:16px}
.sqmj table,.sqmj tbody{display:block}.sqmj thead{display:block;overflow-x:auto}.sqmj thead tr{display:flex}.sqmj td.cr{display:none}.sqmj tbody tr{display:flex;flex-wrap:wrap;gap:4px 10px;padding:11px 6px;border-bottom:1px solid #eef0f5}.sqmj td{border:0;padding:0;color:#5d6680;font-size:13px}.sqmj td:first-child{flex:0 0 100%;color:#1c2330}}
@media (max-width:420px){.sq-mej-b,.sq-mej ~ .sq-bell .sq-bell-b{width:30px}.sq-mej ~ .sq-bell,.sq-mej ~ .sq-vc{margin-left:-3px}.sq-mej ~ .sq-vc:not(.on) .sq-vc-b{padding:0 6px}.sq-mej ~ .sq-switch-bar{margin-left:-3px}}
@media print{.sq-mej,dialog.sqmj{display:none}}`;
    document.head.appendChild(s);
  }

  /* ---------- campana ---------- */
  function fila(x) {
    var sub = datos.dev ? [quehacer(x), x.de, espero(x) ? 'desde el ' + fecha(x.cambio).slice(0, 5) : ''].filter(Boolean).join(' · ') : faltaOk(x) ? 'Compruébala y di si está bien' : x.respuesta ? 'Desarrollador: ' + x.respuesta : 'Sin respuesta todavía';
    return '<button type="button" class="sq-mej-r' + (x.nuevo ? ' nl' : '') + '" data-ver="' + x.id + '"><b>' + esc(x.titulo) + '</b>' + chip(x) + '<small>' + esc(sub) + '</small></button>';
  }
  function pintaCampana() {
    if (!box) return;
    var L = datos.lista, pon = function (q, n) { var b = box.querySelector(q); b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n); return n; };
    var ab = pon('.sq-mej-n.iz', L.filter(datos.dev ? function (x) { return !meToca(x) && espero(x); } : abierta).length), n = pon('.sq-mej-n:not(.iz)', L.filter(meToca).length), bt = box.querySelector('.sq-mej-b');
    var t = 'Mejoras' + (n ? ', te ' + (n > 1 ? 'tocan ' : 'toca ') + n : '') + (ab ? ', ' + ab + (datos.dev ? ' esperando a otra persona' : ' en circulación') : ''); bt.setAttribute('aria-label', t); bt.title = t;
    var g = function (t, a) { return a.length ? '<div class="sq-mej-g">' + t + ' · ' + a.length + '</div>' + a.slice(0, 6).map(fila).join('') : ''; };
    bt.classList.toggle('dev', !!datos.dev);
    var h = datos.dev ? GRUPOS.map(function (G) { return g(G[1], L.filter(function (x) { return grupo(x) === G; })); }).join('') : g('Te toca a ti', L.filter(meToca)) + g('En circulación', L.filter(function (x) { return abierta(x) && !meToca(x); }))
      + g('Cerradas', L.filter(function (x) { return !abierta(x) && !meToca(x); }));
    box.querySelector('.sq-mej-m').innerHTML = '<div class="sq-mej-h"><b>Mejoras</b><button type="button" class="sqmj-bt" data-nueva>Proponer mejora</button></div>'
      + (h || '<div class="sq-mej-v">' + (datos.dev ? 'No hay nada por atender.' : 'Cuéntanos qué mejorarías de Silaquia.') + '</div>')
      + '<div class="sq-mej-f"><button type="button" class="sqmj-bt" data-todas>Ver todas</button></div>';
  }
  async function carga() {
    if (!sb || ocupada) return; ocupada = true;
    try { var r = await sb.rpc('mejoras_lista'); if (!r.error && r.data) { datos = r.data; pintaCampana(); } } finally { ocupada = false; }
  }

  /* ---------- ventana ---------- */
  function abre() {
    if (!dlg) {
      dlg = document.createElement('dialog'); dlg.className = 'sqmj'; dlg.setAttribute('aria-label', 'Mejoras'); document.body.appendChild(dlg);
      dlg.addEventListener('close', function () { calla(); st.id = null; carga(); });
    }
    if (!dlg.open) dlg.showModal();
  }
  function marco(titulo, cuerpo, atras) {
    calla();
    dlg.innerHTML = '<div class="sqmj-h">' + (atras ? '<button type="button" class="sqmj-bt" data-atras>← Volver</button>' : '') + '<h2>' + esc(titulo) + '</h2>'
      + (atras ? '' : '<button type="button" class="sqmj-bt p" data-nueva>Proponer mejora</button>')
      + '<button type="button" class="sqmj-bt sqmj-x" data-cerrar aria-label="Cerrar">✕</button></div><div class="sqmj-b">' + cuerpo + '</div>';
    dlg.querySelector('[data-cerrar]').onclick = function () { dlg.close(); };
    var a = dlg.querySelector('[data-atras]'); if (a) a.onclick = function () { lista(); };
    var n = dlg.querySelector('[data-nueva]'); if (n) n.onclick = function () { nueva(); };
  }
  var TABS = function () { return datos.dev
    ? GRUPOS.map(function (G) { return [G[0], G[1], function (x) { return grupo(x) === G; }]; }).filter(function (t) { return t[0] !== 'aplazadas' || datos.lista.some(t[2]); })
      .concat([['cerradas', 'Cerradas', function (x) { return !abierta(x); }], ['todas', 'Todas', function () { return true; }]])
    : [['toca', 'Te toca a ti', meToca], ['abiertas', 'En circulación', abierta], ['cerradas', 'Cerradas', function (x) { return !abierta(x); }], ['todas', 'Todas', function () { return true; }]]; };

  async function lista(aviso) {
    st.id = null; await carga();
    var T = TABS(); if (!T.some(function (t) { return t[0] === st.tab; })) st.tab = (T.find(function (t) { return datos.lista.some(t[2]); }) || T[0])[0];
    var unicos = function (k) { return Array.from(new Set(datos.lista.map(function (x) { return x[k]; }).filter(Boolean))).sort(function (a, b) { return a.localeCompare(b, 'es'); }); };
    var sel = function (k, t, ops) { return '<select data-f="' + k + '" aria-label="' + t + '"><option value="">' + t + '</option>' + ops.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (st[k] === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; };
    var par = function (v) { return [v, v]; };
    marco('Mejoras', (aviso ? '<p class="sqmj-ok" role="status">' + esc(aviso) + '</p>' : '')
      + (datos.dev && !soloVer() ? '<div class="sqmj-ab"><span>' + (datos.abierto ? 'Abierto: todos los usuarios ven la campana de Mejoras.' : 'En pruebas: de momento solo tú ves el buzón.') + '</span><button type="button" class="sqmj-bt" data-abrir>' + (datos.abierto ? 'Ocultar a los usuarios' : 'Abrir a todos los usuarios') + '</button><p class="sqmj-er" role="alert"></p></div>' : '')
      + '<div class="sqmj-t">' + T.map(function (t) { return '<button type="button" data-tab="' + t[0] + '" aria-pressed="' + (t[0] === st.tab) + '">' + t[1] + ' · ' + datos.lista.filter(t[2]).length + '</button>'; }).join('') + '</div>'
      + (datos.lista.length ? '<div class="sqmj-fi"><input type="search" data-f="q" placeholder="Buscar" aria-label="Buscar" value="' + esc(st.q) + '">' + sel('tipo', 'Todos los tipos', Object.entries(TIPO))
        + (datos.dev ? sel('modulo', 'Todos los módulos', unicos('modulo').map(par)) + sel('de', 'Todas las personas', unicos('de').map(par)) : '') + '</div>' : '')
      + '<div data-tabla></div>');
    var ab = dlg.querySelector('[data-abrir]');
    if (ab) ab.onclick = async function () {
      if (!ab.dataset.seguro) { ab.dataset.seguro = '1'; ab.textContent = datos.abierto ? 'Confirmar: ocultar' : 'Confirmar: abrir a todos'; return; }
      ab.disabled = true; var a = !datos.abierto, r = await sb.rpc('mejoras_abrir', { p_abierto: a });
      if (r.error) { ab.disabled = false; ab.parentElement.querySelector('.sqmj-er').textContent = r.error.message; return; }
      lista(a ? 'Buzón abierto. Los usuarios verán la campana la próxima vez que carguen Silaquia.' : 'Buzón oculto para los usuarios.');
    };
    dlg.querySelectorAll('[data-tab]').forEach(function (b) { b.onclick = function () { st.tab = b.dataset.tab; dlg.querySelectorAll('[data-tab]').forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); }); tabla(); }; });
    dlg.querySelectorAll('[data-f]').forEach(function (i) { i.oninput = function () { st[i.dataset.f] = i.value; tabla(); }; });
    tabla();
  }
  function tabla() {
    var c = dlg.querySelector('[data-tabla]'), t = TABS().find(function (x) { return x[0] === st.tab; }), q = st.q.trim().toLowerCase();
    var L = datos.lista.filter(t[2]).filter(function (x) { return (!q || (x.titulo + ' ' + (x.de || '')).toLowerCase().indexOf(q) >= 0) && (!st.tipo || x.tipo === st.tipo) && (!datos.dev || ((!st.modulo || x.modulo === st.modulo) && (!st.de || x.de === st.de))); });
    var cols = [['titulo', 'Título']].concat(datos.dev ? [['de', 'Persona'], ['grupo', 'Grupo']] : [], [['tipo', 'Tipo'], ['modulo', 'Módulo'], ['estado', 'Estado'], ['creada', 'Enviada'], ['cambio', 'Último cambio']]);
    var val = function (x) { var v = x[st.col]; return st.col === 'tipo' ? TIPO[v] || '' : st.col === 'estado' ? nomEstado(x) : v || ''; };
    L.sort(function (a, b) { return st.dir * String(val(a)).localeCompare(String(val(b)), 'es', { numeric: true }); });
    if (!L.length) { c.innerHTML = '<p class="sqmj-vacio">' + (datos.lista.length ? 'No hay nada en esta lista.' : datos.dev ? 'Todavía no ha llegado ninguna propuesta.' : 'Todavía no has propuesto nada. Cuéntanos qué te ahorraría tiempo.') + '</p>'; return; }
    c.innerHTML = '<table data-nosort><thead><tr>' + cols.map(function (k) { var on = st.col === k[0];
        return '<th data-sort="' + k[0] + '" aria-sort="' + (on ? (st.dir > 0 ? 'ascending' : 'descending') : 'none') + '"><button type="button">' + k[1] + (on ? (st.dir > 0 ? ' ▲' : ' ▼') : '') + '</button></th>'; }).join('') + '</tr></thead><tbody>'
      + L.map(function (x) { return '<tr data-id="' + x.id + '"' + (x.nuevo ? ' class="nl"' : '') + '>' + cols.map(function (k) {
          var v = k[0] === 'titulo' ? '<button type="button" class="ti">' + esc(x.titulo) + '</button>' + (x.unidas ? ' <small>+' + x.unidas + ' igual' + (x.unidas > 1 ? 'es' : '') + '</small>' : '')
            : k[0] === 'estado' ? chip(x) + ' ' + trabajo(x, 'Ver trabajo') : k[0] === 'tipo' ? esc(TIPO[x.tipo]) : k[0] === 'creada' || k[0] === 'cambio' ? fecha(x[k[0]]) : esc(x[k[0]] || '');
          return '<td' + (k[0] === 'creada' ? ' class="cr"' : '') + '>' + v + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
    c.querySelectorAll('th').forEach(function (h) { h.onclick = function () { var k = h.dataset.sort; if (st.col === k) st.dir = -st.dir; else { st.col = k; st.dir = k === 'creada' || k === 'cambio' ? -1 : 1; } tabla(); }; });
    c.querySelectorAll('tbody tr').forEach(function (r) { r.onclick = function (e) { if (e.target.closest('a')) return; detalle(+r.dataset.id); }; });
  }

  async function detalle(id, aviso) {
    abre(); st.id = id;
    if (!aviso) marco('Mejoras', '<p class="sqmj-vacio">Abriendo…</p>', true);
    var r = await sb.rpc('mejora_detalle', { p_id: id }); if (st.id !== id) return;
    if (r.error || !r.data) { marco('Mejoras', '<p class="sqmj-vacio">No se ha podido abrir. ' + esc(r.error ? r.error.message : '') + '</p>', true); return; }
    var m = r.data, dev = datos.dev, com = m.tipo === 'comentario', cerrada = ['rechazada', 'publicada', 'contestada', 'unida'].indexOf(m.estado) >= 0, prueba = !dev && faltaOk(m) && !soloVer(), claude = dev && datos.claude && m.claude && !soloVer(), recuerda = dev && espero(m) && !soloVer();
    var QUE = { aclarar: 'Pregunta', reabrir: 'Sigue fallando', conforme: 'De acuerdo', publicar: 'Hecha', rechazar: 'Rechazada', aplazar: 'Aplazada', aprobar: 'Aprobada', recordar: 'Recordatorio' };
    var bl = function (t, v) { return v ? '<h4>' + t + '</h4><p class="tx">' + esc(v) + '</p>' : ''; };
    var burbuja = function (mia, quien, f, h) { return '<div class="bu' + (mia ? ' mi' : '') + '"><b>' + esc(quien) + ' · ' + hora(f) + '</b>' + h + '</div>'; };
    var izq = '<div><h3>' + esc(m.titulo) + '</h3>' + chip(m)
      + '<p class="me">' + esc([TIPO[m.tipo], dev ? m.de : '', dev ? m.grupo : '', m.modulo, fecha(m.creada)].filter(Boolean).join(' · ')) + '</p>'
      + (dev && m.pantalla ? '<p class="me">Pantalla: ' + esc(m.pantalla) + '</p>' : '')
      + (m.unidas && m.unidas.length ? '<h4>También lo han pedido</h4><p class="tx">' + m.unidas.map(function (u) { return esc(u.de + ': ' + u.titulo); }).join('\n') + '</p>' : '')
      + (claude ? '<div class="sqmj-t" style="margin:14px 0 0"><button type="button" data-conv="persona">Con ' + esc(m.de) + '</button><button type="button" data-conv="claude">Con Claude</button></div><div data-c="persona">' : '')
      + '<div class="sqmj-ms">' + burbuja(!dev, dev ? m.de : 'Tú', m.creada, bl(com ? 'Comentario' : 'Qué pasa hoy', m.problema) + bl(dev ? 'Qué le gustaría que hiciera' : 'Qué te gustaría que hiciera', m.deseo) + bl('Con qué frecuencia y cuánto tiempo quita', m.impacto)
        + (m.archivos.length ? '<h4>Archivos</h4><div class="sqmj-bs" style="margin-top:4px">' + m.archivos.map(function (a, i) { return '<button type="button" class="sqmj-bt" data-arch="' + i + '">' + esc(a.nombre) + '</button>'; }).join('') + '</div>' : ''))
      + m.mensajes.map(function (x) { return burbuja(x.dev === dev, x.dev ? 'Desarrollador' : dev ? m.de : 'Tú', x.fecha, (QUE[x.accion] ? '<i>' + QUE[x.accion] + '</i>' : '') + '<p class="tx">' + esc(x.texto) + '</p>'); }).join('') + '</div>'
      + (prueba ? '<div class="sqmj-ok sqmj-re"><b>Ya está hecha. Compruébala y dinos cómo ha quedado.</b><span>Cierra y abre Silaquia para ver el cambio. Con «De acuerdo» se cierra; para otra cosa, propón una mejora nueva.</span>'
        + '<form data-ok><p class="sqmj-er" role="alert"></p><div class="sqmj-bs" style="margin:0"><button class="sqmj-bt p">De acuerdo, funciona</button><button type="button" class="sqmj-bt" data-falla aria-expanded="false">No, sigue fallando</button></div></form>'
        + '<form data-re class="sqmj-re" style="margin:0" hidden><label>Qué falla o qué hace ahora<textarea name="t" rows="3" maxlength="4000" required></textarea></label>' + hablar('t') + '<p class="sqmj-er" role="alert"></p><div><button class="sqmj-bt p">Enviar al Desarrollador</button></div></form></div>' : '')
      + (recuerda ? '<form data-rec class="sqmj-re"><label>Recordárselo a ' + esc(m.de) + '<small>Le saldrá en su icono de Mejoras. Lo leerá firmado por «Desarrollador»</small><textarea name="t" rows="3" maxlength="4000" required>'
        + esc(m.estado === 'aclarar' ? 'Me falta tu respuesta para poder seguir con esta mejora. ¿Puedes contestarme aquí?' : 'Ya está hecho lo que pediste. ¿Puedes probarlo? Si va bien, pulsa «De acuerdo, funciona»; si no, cuéntame qué falla.')
        + '</textarea></label>' + hablar('t') + '<p class="sqmj-er" role="alert"></p><div><button class="sqmj-bt p">Enviar recordatorio</button></div></form>' : '')
      + (!cerrada && !prueba && !recuerda && !soloVer() ? '<form data-msg class="sqmj-re"><label>' + (dev ? 'Escribir a ' + esc(m.de) + '<small>Lo leerá firmado por «Desarrollador»</small>' : m.estado === 'aclarar' ? 'Tu respuesta al Desarrollador' : 'Añadir algo') + '<textarea name="t" rows="3" maxlength="4000" required></textarea></label>' + hablar('t') + '<p class="sqmj-er" role="alert"></p><div><button class="sqmj-bt p">Enviar</button></div></form>' : '')
      + (claude ? '</div><div data-c="claude"><p class="me">Solo lo ves tú. Avisa a Claude en el proyecto cuando le escribas: lo leerá y te contestará aquí.</p><div class="sqmj-ms">' + m.claude.map(function (x) { return burbuja(!x.claude, x.claude ? 'Claude' : 'Tú', x.fecha, '<p class="tx">' + esc(x.texto) + '</p>' + (x.espera ? '<small class="me">Sin leer todavía</small>' : '')); }).join('') + '</div>'
        + '<form data-cl class="sqmj-re"><label>Escribir a Claude<textarea name="t" rows="3" maxlength="4000" required></textarea></label>' + hablar('t') + '<p class="sqmj-er" role="alert"></p><div><button class="sqmj-bt p">Enviar a Claude</button></div></form></div>' : '') + '</div>';
    marco('Mejora nº ' + m.id, (aviso ? '<p class="sqmj-ok" role="status">' + esc(aviso) + '</p>' : '') + '<div class="sqmj-d' + (dev ? ' dos' : '') + '">' + izq + (dev ? '<div class="sqmj-ac" data-ac></div>' : '') + '</div>', true);
    dlg.querySelectorAll('[data-arch]').forEach(function (b) { b.onclick = async function () { var a = m.archivos[+b.dataset.arch], A = await import('./archivos.js?v=20261224sil'); window.open(A.verUrl(a.ref, a.nombre), '_blank', 'noopener'); }; });
    var ok = dlg.querySelector('[data-ok]'), re = dlg.querySelector('[data-re]');
    if (ok) {
      ok.onsubmit = function (e) { e.preventDefault(); calla(); manda(ok, 'mejora_conforme', { p_id: id }, function () { detalle(id, 'Cerrada. Gracias por comprobarlo.'); }); };
      ok.querySelector('[data-falla]').onclick = function () { calla(); re.hidden = !re.hidden; this.setAttribute('aria-expanded', String(!re.hidden)); if (!re.hidden) re.t.focus(); };
      micros(re); re.onsubmit = function (e) { e.preventDefault(); calla(); manda(re, 'mejora_reabrir', { p_id: id, p_texto: re.t.value }, function () { detalle(id, 'Enviado. Seguimos con ello en esta misma mejora.'); }); };
    }
    var rec = dlg.querySelector('[data-rec]');
    if (rec) { micros(rec); rec.onsubmit = function (e) { e.preventDefault(); calla(); manda(rec, 'mejora_recordar', { p_id: id, p_texto: rec.t.value }, function () { detalle(id, 'Recordatorio enviado a ' + m.de + '.'); }); }; }
    var f = dlg.querySelector('[data-msg]');
    if (f) micros(f);
    if (f) f.onsubmit = function (e) { e.preventDefault(); calla(); manda(f, dev ? 'mejora_decidir' : 'mejora_escribir', Object.assign({ p_id: id, p_texto: f.t.value }, dev ? { p_accion: 'mensaje' } : {}), function () { detalle(id, 'Mensaje enviado.'); }); };
    var cl = dlg.querySelector('[data-cl]');
    if (cl) {
      // Se abre por la persona mientras se decide; después, por Claude
      var cual = conv && conv.id === id ? conv.c : ESPERA.indexOf(m.estado) >= 0 || espero(m) ? 'persona' : 'claude';
      var ver = function (c) { conv = { id: id, c: c }; dlg.querySelectorAll('[data-c]').forEach(function (d) { d.hidden = d.dataset.c !== c; }); dlg.querySelectorAll('[data-conv]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.conv === c)); }); };
      dlg.querySelectorAll('[data-conv]').forEach(function (b) { b.onclick = function () { calla(); ver(b.dataset.conv); }; }); ver(cual);
      micros(cl); cl.onsubmit = function (e) { e.preventDefault(); calla(); manda(cl, 'mejora_claude_escribir', { p_id: id, p_texto: cl.t.value }, function () { detalle(id, 'Enviado a Claude.'); }); };
    }
    if (dev) acciones(m);
    if (!soloVer()) sb.rpc('mejora_vista', { p_id: id }).then(carga);
  }
  async function manda(f, fn, args, luego) {
    var b = f.querySelector('button.p') || f.querySelector('button'), er = f.querySelector('.sqmj-er'); if (b.disabled) return; b.disabled = true; er.textContent = '';
    var r; try { r = await sb.rpc(fn, args); } catch (e) { r = { error: e }; }
    if (r.error) { er.textContent = r.error.message || 'No se ha podido guardar'; b.disabled = false; return; }
    await carga(); luego(r.data);
  }

  /* ---------- lo que decide el desarrollador ---------- */
  // Último «no ha quedado bien», si todavía no se ha vuelto a entregar ni se ha aprobado otro encargo
  function reabierta(m) {
    var x = m.mensajes.filter(function (y) { return y.accion === 'reabrir'; }).pop();
    return m.estado === 'desarrollo' && x && !(m.encargo && new Date(m.encargo.fecha) > new Date(x.fecha)) ? x : null;
  }
  function textoEncargo(m) { var x = reabierta(m); var e = m.encargo;
    return 'Mejora aprobada nº ' + m.id + ' (versión ' + e.version + ')\n\nQué hay que hacer:\n' + e.que + '\n\nDónde:\n' + e.donde + '\n\nQuién lo verá:\n' + e.quien + '\n\nCómo se comprueba:\n' + e.comprobar + (x ? '\n\nReabierta porque no quedó bien:\n' + x.texto : ''); }
  // Encargo de partida: el último aprobado o, si no hay, lo que pidió la persona con sus aclaraciones
  function defecto(m) {
    if (m.encargo) return { que: m.encargo.que, donde: m.encargo.donde, quien: m.encargo.quien, comprobar: m.encargo.comprobar };
    var que = [m.titulo, 'Qué pasa hoy: ' + m.problema, m.deseo ? 'Qué se pide: ' + m.deseo : '', m.impacto ? 'Con qué frecuencia: ' + m.impacto : '',
      m.mensajes.length ? 'Aclaraciones:\n' + m.mensajes.map(function (x) { return (x.dev ? 'Desarrollador: ' : 'Quien lo pide: ') + x.texto; }).join('\n') : '',
      m.archivos.length ? 'Archivos en la propuesta: ' + m.archivos.map(function (a) { return a.nombre; }).join(', ') : ''].filter(Boolean).join('\n\n');
    var fin = '… (sigue en la propuesta nº ' + m.id + ')';
    return { que: que.length > 6000 ? que.slice(0, 6000 - fin.length) + fin : que, donde: [m.modulo, m.pantalla].filter(Boolean).join(' · ') || 'Donde lo pide la persona',
      quien: 'Quienes ya usan esa pantalla, con los permisos de siempre', comprobar: 'Quien lo ha pedido puede hacer lo que pide en esa pantalla' };
  }
  // Dónde está una mejora aprobada y qué toca ahora
  function comoVa(m) {
    var P = ['aprobada', 'desarrollo', 'revisar', 'publicada'], n = P.indexOf(m.estado); if (n < 0) return '';
    var T = { aprobada: 'Falta pasarla a desarrollo: copia el encargo y pégalo en el chat del proyecto.', desarrollo: 'Ya está pasada al proyecto. Cuando se pueda probar, volverá a «Te toca a ti» en esta campana.',
      revisar: 'Pruébala. Si está bien, márcala como hecha; si no, pide cambios. Quien la pidió también puede comprobarla: si dice «De acuerdo», se cierra sola.', publicada: m.conforme ? 'Cerrada: quien la pidió ha dicho que está bien.' : 'Falta que quien la pidió diga «De acuerdo». Hasta entonces sigue en circulación.' }[m.estado], x = reabierta(m);
    if (datos.claude && m.estado === 'aprobada') T = 'Avisa a Claude en el proyecto para que la recoja. Te contestará aquí.';
    if (x) T = datos.claude ? 'Reabierta: no quedó bien. Avisa a Claude en el proyecto para que la retome.' : 'Reabierta: no quedó bien. Copia el encargo, que ya incluye el motivo, y pégalo en el chat del proyecto.';
    return '<h4>Cómo va</h4><ol class="sqmj-pa">' + P.map(function (k, i) { return '<li' + (i < n || n === 3 ? ' class="si"' : i === n ? ' class="ya" aria-current="step"' : '') + '>' + esc(ESTADO[k][0]) + '</li>'; }).join('') + '</ol><p class="tx">' + T + '</p>'
      + (trabajo(m, 'x') ? '<p class="tx">' + trabajo(m, 'Ver el trabajo') + '</p>' : '');
  }
  async function hecha(m, b) {
    if (!b.dataset.seguro) { b.dataset.seguro = '1'; b.textContent = 'Confirmar: ya está hecha'; return; }
    if (b.disabled) return; b.disabled = true;
    var r; try { r = await sb.rpc('mejora_decidir', { p_id: m.id, p_accion: 'publicar', p_texto: 'Ya está hecho. Cierra y abre Silaquia para verlo.' }); } catch (e) { r = { error: e }; }
    if (r.error) { b.closest('[data-ac]').querySelector('.sqmj-er').textContent = r.error.message || 'No se ha podido guardar'; b.disabled = false; return; }
    await carga(); if (st.id === m.id) detalle(m.id, FORM.publicar[3]);
  }
  function acciones(m) {
    var c = dlg.querySelector('[data-ac]'), e = m.estado, com = m.tipo === 'comentario', B = [];
    var bt = function (a, t, k) { B.push('<button type="button" class="sqmj-bt ' + (k || '') + '" data-a="' + a + '">' + t + '</button>'); };
    if (soloVer()) { c.innerHTML = '<h4>Solo lectura</h4><p class="tx">Vuelve a tu vista para responder.</p>'; return; }
    if (com && ESPERA.indexOf(e) >= 0) bt('contestar', 'Contestar y cerrar', 'p');
    if (!com && ESPERA.concat('aplazada').indexOf(e) >= 0) { bt('directo', 'Aprobar', 'p'); bt('aprobar', 'Aprobar con indicaciones'); }
    if (e === 'aprobada' || e === 'desarrollo') { bt('copiar', 'Copiar encargo', !datos.claude && (e === 'aprobada' || reabierta(m)) ? 'p' : ''); bt('hecha', 'Marcar como hecha'); bt('publicar', 'Hecha, con mensaje'); bt('aprobar', 'Cambiar el encargo'); }
    if (e === 'revisar') { bt('hecha', 'Marcar como hecha', 'p'); bt('publicar', 'Hecha, con mensaje'); bt('aprobar', 'Pedir cambios'); }
    if (e === 'pendiente' || e === 'aplazada') { bt('aclarar', 'Pedir aclaración'); bt('unir', 'Unir a otra igual'); }
    if (['pendiente', 'aclarar', 'aprobada'].indexOf(e) >= 0 && !com) bt('aplazar', 'Aplazar');
    if (e === 'rechazada' && !com) { bt('directo', 'Aprobar después de todo'); bt('aprobar', 'Aprobar con indicaciones'); }
    if (['pendiente', 'aclarar', 'aplazada', 'aprobada', 'desarrollo', 'revisar'].indexOf(e) >= 0) { bt('rechazar', MARCHA.indexOf(e) >= 0 ? 'Descartar' : 'Rechazar', 'r'); }
    if (e === 'publicada') bt('reabrir', 'Reabrir');
    var enc0 = m.encargo ? '<h4>Encargo aprobado · versión ' + m.encargo.version + '</h4><p class="tx">' + esc(textoEncargo(m).split('\n\n').slice(1).join('\n\n')) + '</p>' : '';
    c.innerHTML = comoVa(m) + '<h4>Tu decisión</h4><p class="tx">' + (B.length ? 'La persona verá que responde «Desarrollador».' : 'Esta propuesta está cerrada.') + '</p><p class="sqmj-er" role="alert"></p><div class="sqmj-bs">' + B.join('') + '</div>' + enc0;
    c.querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { b.dataset.a === 'copiar' ? copiar(m) : b.dataset.a === 'directo' ? directo(m, b) : b.dataset.a === 'hecha' ? hecha(m, b) : formulario(m, b.dataset.a); }; });
  }
  var aprobada = function () { return datos.claude ? 'Aprobada. Avisa a Claude en el proyecto para que la recoja.' : 'Encargo aprobado. Ya puedes copiarlo.'; };
  async function directo(m, b) {
    var c = b.closest('[data-ac]'), T = c.querySelectorAll('button'); if (b.disabled) return; T.forEach(function (x) { x.disabled = true; });
    var r; try { r = await sb.rpc('mejora_decidir', { p_id: m.id, p_accion: 'aprobar', p_encargo: defecto(m) }); } catch (e) { r = { error: e }; }
    if (r.error) { c.querySelector('.sqmj-er').textContent = r.error.message || 'No se ha podido aprobar'; T.forEach(function (x) { x.disabled = false; }); return; }
    delete enc[m.id]; await carga(); if (st.id === m.id) detalle(m.id, aprobada());
  }
  async function copiar(m) {
    var er = dlg.querySelector('[data-ac] .sqmj-er');
    try { await navigator.clipboard.writeText(textoEncargo(m)); } catch (e) { er.textContent = 'El navegador no deja copiar. Selecciona el texto del encargo y cópialo a mano.'; return; }
    if (m.estado === 'aprobada') { var r = await sb.rpc('mejora_decidir', { p_id: m.id, p_accion: 'entregar' }); if (r.error) { er.textContent = r.error.message; return; } }
    detalle(m.id, 'Encargo copiado. Pégalo en el chat del proyecto para que se desarrolle.');
  }
  var FORM = {
    aclarar: ['Pedir aclaración', 'Qué necesitas saber', 'Enviar pregunta', 'Pregunta enviada.'], aplazar: ['Aplazar', 'Por qué se aplaza', 'Aplazar', 'Propuesta aplazada.'],
    rechazar: ['Rechazar', 'Por qué no se hará', 'Rechazar', 'Propuesta rechazada.'], contestar: ['Contestar y cerrar', 'Tu respuesta', 'Contestar', 'Comentario contestado.'],
    publicar: ['Hecha, con mensaje', 'Qué ha cambiado y dónde está', 'Avisar de que está hecha', 'Hecha. Quien la pidió ya tiene el aviso.'],
    reabrir: ['Reabrir', 'Qué no ha quedado bien', 'Reabrir', 'Reabierta. Vuelve a estar en desarrollo.'],
  };
  /* Dictado del navegador, el mismo de Notas: escribe en el campo mientras se habla. No se guarda ningún audio. */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition, dic = null;
  var calla = function () { if (dic) dic.para(); };
  var hablar = function (n) { return SR ? '<div><button type="button" class="sqmj-bt" data-mic="' + n + '">🎙 Hablar</button> <span class="sqmj-em" role="alert"></span></div>' : ''; };
  var micros = function (f) { f.querySelectorAll('[data-mic]').forEach(function (b) { b.onclick = function () { dicta(f, b); }; }); };
  function dicta(f, b) {
    if (dic) { var mismo = dic.b === b; calla(); if (mismo) return; }
    var er = b.parentElement.querySelector('.sqmj-em'), yo, t = f[b.dataset.mic]; er.textContent = '';
    if (window.__sqRecording) { er.textContent = 'Hay otra grabación en marcha: párala primero.'; return; }
    var base = t.value.trim(), sigue = true, oido = '', r;
    var pinta = function () { t.value = [base, oido].filter(Boolean).join(' ').slice(0, t.maxLength); t.scrollTop = t.scrollHeight; t.dispatchEvent(new Event('input', { bubbles: true })); };
    var fin = function () { if (dic !== yo) return; sigue = false; dic = null; window.__sqRecording = false; t.readOnly = false; b.textContent = '🎙 Hablar'; };
    var empieza = function () {
      r = new SR(); r.lang = 'es-ES'; r.interimResults = true; r.continuous = !/Android/i.test(navigator.userAgent); // en Android, seguido, repite frases: se reanuda solo
      var antes = oido;
      r.onresult = function (ev) {
        if (!f.isConnected) return; var a = '';
        for (var i = 0; i < ev.results.length; i++) { var x = ev.results[i][0].transcript.trim(); a = a && x.indexOf(a) === 0 ? x : (a + ' ' + x).trim(); }
        oido = (antes + ' ' + a).trim(); pinta();
      };
      r.onerror = function (e) { if (/not-allowed|audio-capture|network/.test(e.error)) { sigue = false; er.textContent = e.error === 'network' ? 'Sin conexión no se puede dictar.' : 'Permite el micrófono para poder hablar.'; } };
      r.onend = function () { if (!sigue) { fin(); return; } try { empieza(); } catch (e) { fin(); } };
      r.start();
    };
    dic = yo = { b: b, para: function () { sigue = false; try { r.stop(); } catch (e) { /* ya parado */ } fin(); } };
    window.__sqRecording = true; t.readOnly = true; b.textContent = '■ Parar';
    try { empieza(); } catch (e) { fin(); er.textContent = 'No se ha podido abrir el micrófono.'; }
  }
  function formulario(m, a) {
    calla(); var c = dlg.querySelector('[data-ac]'), F = FORM[a], h, args;
    var pie = function (t) { return '<p class="sqmj-er" role="alert"></p><div class="sqmj-bs" style="margin-top:0"><button class="sqmj-bt p">' + t + '</button><button type="button" class="sqmj-bt" data-no>Cancelar</button></div>'; };
    if (a === 'aprobar') {
      var base = defecto(m), v = enc[m.id] || base, FIN = '… (sigue en la propuesta nº ' + m.id + ')', ta = function (k, t, s, n) { return '<label>' + t + '<small>' + s + '</small><textarea name="' + k + '" rows="' + n + '" maxlength="' + ({ que: 6000, comprobar: 2000 }[k] || 1000) + '">' + esc(v[k] || '') + '</textarea></label>'; };
      h = '<h4>Encargo</h4><p class="tx">Dilo con tus palabras. Lo que pidió la persona y la pantalla ya van incluidos.</p><label>Tu indicación<small>Opcional. Manda sobre lo demás</small><textarea name="ind" rows="5" maxlength="2000">' + esc(v.ind || '') + '</textarea></label>' + hablar('ind')
        + '<details><summary>Ver o cambiar el resto del encargo</summary>' + ta('que', 'Qué hay que hacer', 'Relleno con lo que se ha pedido', 5) + ta('donde', 'Dónde', 'Módulo y pantalla', 2) + ta('quien', 'Quién lo verá', 'Todos, un grupo o solo tú', 2) + ta('comprobar', 'Cómo se comprueba', 'Qué tiene que pasar para darlo por bueno', 3) + '</details>' + pie('Aprobar este encargo');
      args = function (f) {
        var o = {}; ['que', 'donde', 'quien', 'comprobar'].forEach(function (k) { o[k] = f[k].value.trim() || base[k]; });
        if (f.ind.value.trim()) o.que = 'Indicación al aprobar (manda sobre lo demás): ' + f.ind.value.trim() + '\n\n' + o.que;
        if (o.que.length > 6000) o.que = o.que.slice(0, 6000 - FIN.length) + FIN;
        return { p_encargo: o };
      };
    } else if (a === 'unir') {
      var ot = datos.lista.filter(function (x) { return x.id !== m.id && x.estado !== 'unida'; });
      h = '<h4>Unir a otra igual</h4>' + (ot.length ? '<label>Propuesta principal<small>Quien envió esta seguirá el estado de la principal</small><select name="u" required><option value="">Elige una</option>' + ot.map(function (x) { return '<option value="' + x.id + '">' + esc('Nº ' + x.id + ' · ' + x.titulo) + '</option>'; }).join('') + '</select></label>' + pie('Unir') : '<p class="tx">No hay otra propuesta a la que unirla.</p>' + pie('Unir').replace('sqmj-bt p"', 'sqmj-bt p" disabled'));
      args = function (f) { return { p_unir: +f.u.value }; };
    } else {
      h = '<h4>' + F[0] + '</h4><label>' + F[1] + '<small>Lo leerá la persona, firmado por «Desarrollador»</small><textarea name="t" rows="4" required maxlength="4000"></textarea></label>' + hablar('t') + pie(F[2]);
      args = function (f) { return { p_texto: f.t.value }; };
    }
    c.innerHTML = '<form>' + h + '</form>'; var f = c.querySelector('form'); (f.querySelector('[data-mic]') || f.querySelector('textarea,select') || f.querySelector('[data-no]')).focus();
    if (a === 'aprobar') f.oninput = function () { enc[m.id] = { ind: f.ind.value, que: f.que.value, donde: f.donde.value, quien: f.quien.value, comprobar: f.comprobar.value }; };
    micros(f);
    f.querySelector('[data-no]').onclick = function () { calla(); acciones(m); };
    f.onsubmit = function (ev) { ev.preventDefault(); calla(); manda(f, a === 'reabrir' ? 'mejora_reabrir' : 'mejora_decidir', Object.assign({ p_id: m.id }, a === 'reabrir' ? {} : { p_accion: a }, args(f)), function () { delete enc[m.id]; detalle(m.id, a === 'aprobar' ? aprobada() : a === 'unir' ? 'Propuesta unida.' : F[3]); }); };
  }

  /* ---------- proponer ---------- */
  var MODULO = /mi\.html/.test(location.pathname) ? 'Mi trabajo' : /xima/.test(location.pathname) ? 'Xima' : 'Equipo';
  function nueva() {
    abre(); st.id = null; var v = borrador || (borrador = { tipo: 'mejora', archivos: [] });
    marco('Proponer mejora', '<form class="sqmj-fo"><fieldset><legend>Qué es</legend>' + Object.keys(TIPO).map(function (k) { return '<label class="sqmj-op"><input type="radio" name="tipo" value="' + k + '"' + (v.tipo === k ? ' checked' : '') + '><span>' + TIPO[k] + '</span></label>'; }).join('') + '</fieldset>'
      + '<div class="sqmj-ad"><label>Título<input name="titulo" required minlength="3" maxlength="140" value="' + esc(v.titulo || '') + '"></label>' + hablar('titulo') + '</div>'
      + '<div class="sqmj-ad"><label><span data-lp></span><textarea name="problema" rows="4" required minlength="3" maxlength="4000">' + esc(v.problema || '') + '</textarea></label>' + hablar('problema') + '</div>'
      + '<div class="sqmj-ad" data-solo><label>Qué te gustaría que hiciera<textarea name="deseo" rows="4" minlength="3" maxlength="4000">' + esc(v.deseo || '') + '</textarea></label>' + hablar('deseo') + '</div>'
      + '<label data-solo>Con qué frecuencia te pasa y cuánto tiempo te quita<small>Opcional</small><input name="impacto" maxlength="500" value="' + esc(v.impacto || '') + '"></label>'
      + '<div class="sqmj-ad" role="group" aria-label="Capturas o PDF"><b>Capturas o PDF</b><small>Opcional. Copia una imagen y pégala aquí con Ctrl+V, o elige archivos. Hasta 5, de 10 MB cada uno</small><div class="sqmj-fs" data-fs></div>'
      + '<div><button type="button" class="sqmj-bt" data-elegir>Elegir archivos</button><input type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"></div><p class="sqmj-er" role="alert" data-era></p></div>'
      + '<p class="me" style="margin:0">También se envía desde qué pantalla lo escribes: ' + esc(MODULO) + '.</p><p class="sqmj-er" role="alert"></p><div><button class="sqmj-bt p"' + (soloVer() ? ' disabled' : '') + '>Enviar</button></div></form>', true);
    var f = dlg.querySelector('form'), er = f.querySelector('.sqmj-er:not([data-era])'), fi = f.querySelector('[type=file]');
    var ajusta = function () { var c = f.tipo.value === 'comentario'; f.querySelectorAll('[data-solo]').forEach(function (l) { l.style.display = c ? 'none' : ''; }); f.deseo.required = !c; f.querySelector('[data-lp]').textContent = c ? 'Tu comentario' : 'Qué te pasa hoy'; };
    ajusta();
    f.oninput = function () { ['tipo', 'titulo', 'problema', 'deseo', 'impacto'].forEach(function (k) { v[k] = f[k].value; }); ajusta(); };
    adjuntos(f, fi, v); if (!soloVer()) micros(f);
    f.onsubmit = async function (e) {
      e.preventDefault(); var b = f.querySelector('button.p'), F = v.archivos.slice(); if (b.disabled) return; calla(); er.textContent = '';
      b.disabled = true; b.textContent = 'Enviando…';
      try {
        var refs = [];
        if (F.length) { var S = (await import('./storage.js?v=20261224sil')).mejorasStorage(sb); for (var x of F) refs.push({ ref: await S.upload(x), nombre: x.name }); }
        var r = await sb.rpc('mejora_crear', { p: { tipo: f.tipo.value, titulo: f.titulo.value, problema: f.problema.value, deseo: f.deseo.value, impacto: f.impacto.value, modulo: MODULO, pantalla: (location.pathname.split('/').pop() || 'index.html') + location.hash.slice(0, 200), archivos: refs } });
        if (r.error) throw r.error;
        borrador = null; st.tab = datos.dev ? 'toca' : 'abiertas'; lista('Enviada. Te avisaremos en esta campana cuando responda el Desarrollador.');
      } catch (x2) { er.textContent = x2.message || 'No se ha podido enviar'; b.disabled = false; b.textContent = 'Enviar'; }
    };
  }

  /* Adjuntos de la propuesta: elegidos o pegados con Ctrl+V. Se guardan en el borrador (v.archivos) y se suben al enviar. */
  var pegaEn = null;
  function adjuntos(f, fi, v) {
    var c = f.querySelector('[data-fs]'), er = f.querySelector('[data-era]'), enviando = function () { return f.querySelector('button.p').textContent !== 'Enviar'; };
    var pinta = function () {
      c.textContent = '';
      v.archivos.forEach(function (x, i) {
        var d = document.createElement('div'), n = document.createElement('span'), q = document.createElement('button');
        if (/^image\//.test(x.type)) { var m = document.createElement('img'); m.alt = ''; m.onload = m.onerror = function () { URL.revokeObjectURL(m.src); }; m.src = URL.createObjectURL(x); d.appendChild(m); }
        n.textContent = x.name; q.type = 'button'; q.className = 'sqmj-bt'; q.textContent = '✕'; q.setAttribute('aria-label', 'Quitar ' + x.name);
        q.onclick = function () { if (enviando()) return; v.archivos.splice(i, 1); er.textContent = ''; pinta(); f.querySelector('[data-elegir]').focus(); };
        d.append(n, q); c.appendChild(d);
      });
    };
    var suma = function (L) {
      if (enviando()) return; er.textContent = '';
      L.forEach(function (x) {
        if (!/^(image\/(png|jpeg|webp|gif)|application\/pdf)$/.test(x.type)) er.textContent = 'Solo se pueden adjuntar imágenes o PDF.';
        else if (x.size > 10485760) er.textContent = 'Hay un archivo de más de 10 MB.';
        else if (v.archivos.length >= 5) er.textContent = 'Como máximo, 5 archivos.';
        else v.archivos.push(x);
      });
      pinta();
    };
    f.querySelector('[data-elegir]').onclick = function () { fi.click(); };
    fi.onchange = function () { var L = Array.from(fi.files); fi.value = ''; suma(L); };
    // Se escucha en toda la página porque al pegar puede no haber ningún campo activo; va antes que los otros «pegar» (correo, mensajes)
    if (pegaEn) document.removeEventListener('paste', pegaEn, true);
    pegaEn = function (e) {
      if (!f.isConnected) { document.removeEventListener('paste', pegaEn, true); pegaEn = null; return; }
      var cd = e.clipboardData, L = Array.from((cd && cd.files) || []); if (!dlg.open || !L.length) return;
      // Excel y Word copian texto e imagen a la vez: dentro de un campo se pega el texto
      if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'radio' && cd.getData('text/plain')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      suma(L.map(function (x) {
        if (!/^image\.\w+$/i.test(x.name)) return x;
        v.pegadas = (v.pegadas || 0) + 1; return new File([x], 'Imagen pegada ' + v.pegadas + '.' + x.name.split('.').pop(), { type: x.type });
      }));
      c.scrollIntoView({ block: 'nearest' });
    };
    document.addEventListener('paste', pegaEn, true);
    pinta();
  }

  /* ---------- arranque ---------- */
  function monta() {
    var bar = document.querySelector('header.sq-bar'); if (!bar || bar.querySelector('.sq-mej')) return false;
    css(); box = document.createElement('div'); box.className = 'sq-mej';
    box.innerHTML = '<button type="button" class="sq-mej-b" aria-haspopup="true" aria-expanded="false" title="Mejoras"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="M12 7v5M9.5 9.5h5"/></svg><span>Mejoras</span><span class="sq-mej-n iz" hidden></span><span class="sq-mej-n" hidden></span></button><div class="sq-mej-m" role="dialog" aria-label="Mejoras" hidden></div>';
    var ref = bar.querySelector(':scope > .sq-bell') || bar.querySelector(':scope > .sq-vc') || bar.querySelector(':scope > .sq-switch-bar');
    if (ref) bar.insertBefore(box, ref); else bar.appendChild(box);
    var b = box.querySelector('.sq-mej-b'), m = box.querySelector('.sq-mej-m');
    var cierra = function () { m.hidden = true; b.setAttribute('aria-expanded', 'false'); };
    b.onclick = function () { m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden)); if (!m.hidden) { if (window.SQAvisos) window.SQAvisos.encaja(m); carga(); } };
    document.addEventListener('click', function (e) { if (!e.composedPath().includes(box)) cierra(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cierra(); });
    m.addEventListener('click', function (e) {
      var v = e.target.closest('[data-ver]');
      if (v) { cierra(); detalle(+v.dataset.ver); } else if (e.target.closest('[data-nueva]')) { cierra(); nueva(); } else if (e.target.closest('[data-todas]')) { cierra(); abre(); lista(); }
    });
    pintaCampana(); return true;
  }
  async function arranca(n) {
    // En Mi trabajo y Xima el cliente de la página llega un poco después
    if (!window.__sb && /(mi|xima)\.html/.test(location.pathname) && n < 8) { setTimeout(function () { arranca(n + 1); }, 700); return; }
    try { sb = await (await import('./archivos.js?v=20261224sil')).cliente(); } catch (e) { return; }
    var s = await sb.auth.getSession(); if (!s.data || !s.data.session) { if (n < 20) setTimeout(function () { arranca(n + 1); }, 3000); return; }
    // Si la base de datos aún no tiene el buzón, la campana no aparece
    var r = await sb.rpc('mejoras_lista'); if (r.error || !r.data) return;
    datos = r.data; if (!monta()) return;
    setInterval(function () { if (!document.hidden) carga(); }, 120000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) carga(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { arranca(0); }); else arranca(0);
})();
