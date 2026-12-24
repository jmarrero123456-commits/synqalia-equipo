/* Synqalia · bloqueo por inactividad en móvil, tableta y ordenador (22/12/2026). Lo carga acceso.js.
   Tras los minutos sin uso que marque el administrador (5, como la banca en línea) se tapa la pantalla y el servidor deja de
   atender a esta sesión. Se abre con huella, cara, PIN o llave (huella.js), o con el código de la aplicación del móvil.
   Un minuto antes sale un aviso; cualquier movimiento lo quita. La actividad se comparte entre pestañas. */
import { conocida, crear, firmar, firmarSinRed, hay, texto } from './huella.js?v=20261224blq';

const ls = { lee: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, pon: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sin almacén */ } } };
const num = (k) => Number(ls.lee(k)) || 0;
const CSS = `html.sqb-on body{visibility:hidden!important}
.sqb{position:fixed;inset:0;width:100vw;height:100dvh;max-width:none;max-height:none;box-sizing:border-box;margin:0;border:0;padding:18px;background:#f3f5f8;color:#0b0e13;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:auto}
.sqb[open]{display:grid;place-items:center}.sqb form{width:min(380px,100%);box-sizing:border-box;background:#fff;border:1px solid #dde2ea;border-radius:16px;padding:26px 24px;display:grid;gap:14px}
.sqb h1{font-size:20px;margin:0}.sqb p{margin:0;color:#4b5563}.sqb input{font:600 24px/1 ui-monospace,monospace;letter-spacing:.3em;text-align:center;padding:12px;border:1px solid #b8c0cc;border-radius:10px;width:100%;box-sizing:border-box;background:#fff;color:#0b0e13}
.sqb button{font:600 15px system-ui,sans-serif;padding:12px;min-height:46px;border:0;border-radius:10px;background:#0b6b62;color:#fff;cursor:pointer}.sqb button[disabled]{opacity:.55}.sqb button.l{background:none;color:#0b6b62;padding:4px;min-height:36px}
.sqb .e{color:#b42318}.sqb .e:empty{display:none}
.sqb-av{position:fixed;inset:auto;left:50%;bottom:calc(20px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483000;box-sizing:border-box;width:max-content;max-width:calc(100vw - 32px);display:flex;gap:14px;align-items:center;background:#121821;color:#fff;border:0;margin:0;border-radius:12px;padding:12px 14px 12px 18px;font:15px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;box-shadow:0 10px 34px rgba(0,0,0,.35)}
.sqb-av button{font:600 14px system-ui,sans-serif;min-height:38px;padding:8px 14px;border:0;border-radius:9px;background:#5fe0cf;color:#0b0e13;cursor:pointer}`;
const el = (t, p = {}, ...h) => { const x = Object.assign(document.createElement(t), p); x.append(...h); return x; };

let sb, prov, minutos = 5, cerrada = null, aviso = null, latido = 0, grabando = 0;

// Directo al servidor: «Ver como» no debe cambiar de quién es la sesión que se bloquea
async function rpc(fn) {
  const { data } = await sb.auth.getSession();
  const r = await fetch(`${sb.supabaseUrl}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: sb.supabaseKey, Authorization: 'Bearer ' + data.session?.access_token, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).message || 'No se ha podido comprobar el bloqueo'), { status: r.status });
  return r.status === 204 ? null : r.json();
}
const abierta = () => { ls.pon('sq-activo', Date.now()); ls.pon('sq-abierta', Date.now()); latido = Date.now(); };
const quieto = () => Date.now() - num('sq-activo');
const limite = () => minutos * 6e4;

function quitaAviso() { aviso?.remove(); aviso = null; }
function avisa() {
  if (aviso) return;
  aviso = el('div', { className: 'sqb-av' }, el('span', { textContent: 'Silaquia se bloqueará en 1 minuto por falta de uso.' }), el('button', { type: 'button', textContent: 'Seguir', onclick: () => actividad() }));
  aviso.setAttribute('role', 'status');
  // por encima de un cuadro abierto
  if (aviso.showPopover) { aviso.popover = 'manual'; document.body.append(aviso); aviso.showPopover(); } else document.body.append(aviso);
}

function actividad() {
  if (cerrada) return;
  if (quieto() >= limite()) { cierra(); return; } // vuelve de la suspensión: el primer movimiento no la reabre
  const ya = Date.now();
  if (ya - num('sq-activo') > 1000) ls.pon('sq-activo', ya);
  quitaAviso();
  if (ya - latido > 3e4 && navigator.onLine) { latido = ya; rpc('bloqueo_sigue').then((ok) => { if (ok === false) cierra(); }).catch(() => { /* sin red: se vuelve a intentar */ }); }
}
function revisa() {
  if (cerrada) return;
  if (grabando) return actividad();
  const q = quieto();
  if (q >= limite()) cierra(); else if (q >= limite() - 6e4) avisa(); else quitaAviso();
}

// Pantalla de bloqueo. La promesa se cumple al abrir.
// soloOfrece: la sesión ya está abierta y se enseña únicamente el registro del dispositivo
function cierra(soloOfrece = false) {
  if (cerrada) return cerrada;
  quitaAviso(); if (!soloOfrece) rpc('bloqueo_cerrar').catch(() => {});
  const d = el('dialog', { className: 'sqb' }); d.setAttribute('aria-label', 'Silaquia está bloqueada');
  let listo;
  cerrada = new Promise((ok) => {
    listo = () => { if (!cerrada) return; cerrada = null; document.documentElement.classList.remove('sqb-on'); removeEventListener('storage', otra); d.remove(); abierta(); ok(); };
    // desbloqueada en otra pestaña
    const otra = (e) => { if (e.key === 'sq-abierta') rpc('bloqueo_estado').then((x) => { if (x.abierto) listo(); }).catch(() => {}); };
    addEventListener('storage', otra);
  });
  d.addEventListener('cancel', (e) => e.preventDefault());
  d.addEventListener('close', () => { if (cerrada && d.isConnected) d.showModal(); });
  document.documentElement.append(d); document.documentElement.classList.add('sqb-on');

  const pinta = (titulo, ayuda, nodos, accion) => {
    const er = el('div', { className: 'e' }); er.setAttribute('role', 'alert');
    const f = el('form', {}, el('h1', { textContent: titulo }), el('p', { textContent: ayuda }), ...nodos(er));
    const b = f.querySelector('button[type=submit]');
    f.onsubmit = async (e) => {
      e.preventDefault(); if (b.disabled) return; b.disabled = true; er.textContent = '';
      try { await accion(f); } catch (x) { er.textContent = texto(x); b.disabled = false; f.querySelector('input')?.select(); }
    };
    d.replaceChildren(f); if (!d.open) d.showModal(); (f.querySelector('input') || b).focus();
    return f;
  };
  const enlace = (t, onclick) => el('button', { type: 'button', className: 'l', textContent: t, onclick });
  const boton = (t) => el('button', { type: 'submit', textContent: t });
  const salir = () => enlace('Salir', async () => { try { await prov.salir(); } catch (e) { /* sin red */ } location.replace('./'); });
  const ayuda = `Se bloquea tras ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'} sin uso.`;

  function conHuella() {
    pinta('Silaquia está bloqueada', ayuda, (er) => [er, boton('Desbloquear con huella, cara o PIN'), enlace('Usar el código del móvil', conCodigo), salir()], async () => {
      if (!navigator.onLine) { await firmarSinRed(); return listo(); }
      try { await firmar('app'); } catch (e) { if (e.codigo === 'sin_llave') { conCodigo(); return; } throw e; }
      listo();
    });
  }
  function conCodigo() {
    const f = pinta('Silaquia está bloqueada', ayuda + ' Escribe el código de 6 cifras de tu aplicación del móvil.', (er) => {
      const i = el('input', { name: 'codigo', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, required: true }); i.setAttribute('aria-label', 'Código de 6 cifras');
      return [i, er, boton('Desbloquear'), ...(conocida() && hay() ? [enlace('Usar huella, cara o PIN', conHuella)] : []), salir()];
    }, async (f) => {
      const c = f.codigo.value.replace(/\D/g, '');
      if (c.length !== 6) throw new Error('El código tiene 6 cifras.');
      if (!navigator.onLine) throw new Error('No hay conexión. Conéctate para desbloquear con el código.');
      await codigo(c);
      if (!(await rpc('bloqueo_codigo'))) throw new Error('No se ha podido desbloquear. Espera al código siguiente.');
      if (await conviene()) ofrece(); else listo();
    });
    f.codigo.oninput = () => { if (f.codigo.value.replace(/\D/g, '').length === 6) f.requestSubmit(); };
  }
  function ofrece() {
    pinta('La próxima vez, sin código', 'Registra la huella, la cara o el PIN de este dispositivo. Silaquia no recibe tu huella.', (er) => [er, boton('Registrar este dispositivo'), enlace('Ahora no', () => { ls.pon('sq-llave-no', Date.now()); listo(); })], async () => { await crear(undefined, true); listo(); });
  }
  if (soloOfrece) ofrece(); else if (conocida() && hay()) conHuella(); else conCodigo();
  return cerrada;
}
async function codigo(c) {
  const fs = (await prov.factores()).totp; let err = new Error('Tu cuenta no tiene activada la doble verificación. Recarga la página.');
  for (const f of fs) { try { return await prov.comprobar(f.id, c); } catch (e) { err = /invalid/i.test(e.message) ? new Error('El código no es correcto o ha caducado. Escribe el que sale ahora.') : e; } }
  throw err;
}
// ¿Ofrecer el registro? Solo si el dispositivo tiene lector o PIN, no está registrado y no se ha dicho «ahora no» esta semana
const conviene = async () => hay() && !conocida() && Date.now() - num('sq-llave-no') > 7 * 864e5 && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);

export async function vigilar(cliente, { proveedor, red }) {
  sb = window.__sqCliente = cliente; prov = proveedor;
  document.head.append(el('style', { textContent: CSS }));
  let e = null;
  if (red) { e = await rpc('bloqueo_estado'); if (!e.activo) { ls.pon('sq-bloqueo-min', 0); return; } minutos = e.minutos; ls.pon('sq-bloqueo-min', minutos); } else { minutos = num('sq-bloqueo-min'); if (!minutos) return; }
  if (e ? !e.abierto || (num('sq-activo') && quieto() >= limite()) : quieto() >= limite()) {
    // recién entrada con el código: no se pide otra vez
    if (e && await rpc('bloqueo_codigo')) { abierta(); if (await conviene()) await cierra(true); }
    else { await cierra(); if (e) { location.reload(); await new Promise(() => {}); } } // se recarga: lo pedido antes de abrir fue rechazado
  } else abierta();

  for (const t of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) addEventListener(t, actividad, { passive: true, capture: true });
  setInterval(revisa, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) revisa(); });
  addEventListener('focus', revisa);
  addEventListener('online', () => { if (!cerrada) rpc('bloqueo_estado').then((x) => { if (!x.abierto) cierra(); }).catch(() => {}); });
  // grabar un audio cuenta como uso
  if (window.MediaRecorder) { const ini = MediaRecorder.prototype.start; MediaRecorder.prototype.start = function (...a) { grabando++; this.addEventListener('stop', () => { grabando--; }, { once: true }); return ini.apply(this, a); }; }
  window.__sqActivo = actividad; // para procesos largos que la persona ha puesto en marcha
}
