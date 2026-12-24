/* Synqalia · Equipo · datos ya leídos al cambiar de grupo, pestaña o ficha (21/12/2026)
   Cada pantalla lee sus datos al abrirse. Este módulo se pone entre la app y la base de datos y, solo en las LECTURAS:
   1. Al cambiar de pantalla devuelve al momento la última respuesta que tenga en memoria y la vuelve a pedir por detrás.
      Si ha cambiado algo, la pantalla se repinta sola (o avisa, si ya se está trabajando en ella).
   2. Recuerda en este dispositivo qué consultas hace cada pantalla que usa la persona (solo las direcciones, nunca los
      datos) y al arrancar las lee poco a poco, para que estén listas antes de entrar.
   3. Dos lecturas iguales a la vez se piden una sola vez.
   Al escribir algo (guardar, borrar, llamar a una función que cambia datos) lo afectado deja de valer y se lee de nuevo.
   Los datos solo están en memoria: al cerrar Synqalia o salir de la cuenta desaparecen. */

const VALE = 45 * 60000;          // antigüedad máxima de lo que se enseña mientras se vuelve a leer
const RECIENTE = 5000;            // recién leído: no se vuelve a pedir
const VENTANA = 4000;             // tras cambiar de pantalla, tiempo en que se sirven datos de memoria
const MAX = 60e6;                 // tope de memoria (caracteres)
const RUTAS = 'sq-rutas-v1', MAX_RUTAS = 220, DIAS = 14;
// Las guarda ya el Dashboard por su cuenta (equipo.js); los contadores de Comunicaciones se piden siempre de verdad
const FUERA = /\/rest\/v1\/(equipo_prof_mes\?|equipo_desglose_mes\?|rpc\/equipo_anio|rpc\/com_contadores)/;
const CON_HORA = /\d{4}-\d\d-\d\dT\d\d(:|%3A)/i;   // consultas con la hora exacta: no se repiten nunca igual
// Funciones de la base de datos que solo leen (STABLE). Cualquier otra se trata como escritura.
const LEEN = new Set(('admin_members adq_resumen com_contadores com_detalle com_lista com_personas com_peticiones_lista com_registro '
  + 'auto_panel edu_rol edu_salones equipo_anio equipo_dias_cargados equipo_penetracion equipo_periodo equipo_ranking equipo_tickets '
  + 'ce_ficha ce_datos_salon contrato_nivel google_es_gestor google_locales google_puntos google_reto_progreso local_secciones locales_ultima_interaccion '
  + 'mis_burbujas mis_avisos mis_pendientes obra_aprobadores prov_reclamaciones_abiertas pyg_locales pyg_red red_maestro retro_locales '
  + 'stock_movs_resumen ver_como_info franq_resumen compras_trimestre club100_panel club100_de_local deuda_situacion deuda_lineas vis_panel vis_textos').split(' '));
// Escrituras que solo cambian marcas de leído o registros: qué lecturas dejan de valer
const LEVES = { com_leer: /rpc\/com_/, com_entendido: /rpc\/com_/, chat_mark_read: /rpc\/com_/, marcar_leido: /rpc\/mis_burbujas/, com_apuntar_exportacion: /^$/, exportar_registrar: /^$/, audit_ver_como: /^$/, nomina_abrir: /^$/, equipo_margen_py: /^$/ };

const memoria = new Map();        // clave → { t, estado, cab, texto, req }
const enCurso = new Map();        // clave → { p, t }
let ocupa = 0, sucio = 0;         // sucio: momento de la última escritura que afecta a todo
const sucias = [];                // [{ re, t }] escrituras que afectan a parte
let base = null, nav = null, repinta = null, vista = () => '', usuario = '', dentro = 0;

const clave = (r) => r.metodo + ' ' + r.url + ' ' + (r.cuerpo || '') + ' ' + (r.cab.accept || '') + ' ' + (r.cab.prefer || '') + ' ' + (r.cab.range || '');
function lee(input, init) {
  const url = String(input && input.url || input), metodo = String(init?.method || input?.method || 'GET').toUpperCase();
  const i = url.indexOf('/rest/v1/'); if (i < 0 || typeof input !== 'string' && !(input instanceof URL)) return { url, metodo, ruta: '' };
  const ruta = url.slice(i + 9), rpc = /^rpc\/([a-z0-9_]+)/.exec(ruta)?.[1];
  const h = new Headers(init?.headers || {}), cab = {};
  for (const k of ['accept', 'prefer', 'range', 'content-type', 'accept-profile', 'content-profile']) if (h.get(k)) cab[k] = h.get(k);
  const cuerpo = typeof init?.body === 'string' ? init.body : null;
  const lectura = rpc ? LEEN.has(rpc) && (metodo !== 'POST' || cuerpo != null || !init?.body) : metodo === 'GET';
  return { url, metodo, ruta, rpc, cab, cuerpo, lectura, tabla: rpc ? null : /^[a-z0-9_]+/.exec(ruta)?.[0] };
}
const limpia = (r, t) => t > sucio && !sucias.some((s) => s.t >= t && s.re.test(r.ruta));
const guardable = (r) => r.lectura && !FUERA.test(r.url) && !CON_HORA.test(r.url) && !CON_HORA.test(r.cuerpo || '');

function guarda(k, r, estado, cab, texto) {
  const v = memoria.get(k); if (v) { ocupa -= v.texto.length; memoria.delete(k); }
  if (texto.length > MAX / 6) return;
  memoria.set(k, { t: Date.now(), estado, cab, texto, req: r }); ocupa += texto.length;
  for (const [k2, v2] of memoria) { if (ocupa <= MAX) break; ocupa -= v2.texto.length; memoria.delete(k2); }
}
const respuesta = (x) => new Response(x.estado === 204 ? null : x.texto, { status: x.estado, headers: x.cab });

// Pide de verdad (una sola vez aunque la pidan varios a la vez) y guarda la respuesta
function pide(k, r, input, init) {
  const c = enCurso.get(k); if (c && limpia(r, c.t)) return c.p;
  const t = Date.now();
  const p = (async () => {
    const res = await base(input, { ...init, signal: undefined });
    const texto = await res.text(), cab = {};
    for (const h of ['content-type', 'content-range']) if (res.headers.get(h)) cab[h] = res.headers.get(h);
    const x = { estado: res.status, cab, texto };
    if (res.ok && guardable(r) && limpia(r, t)) guarda(k, r, x.estado, cab, texto);
    return x;
  })().finally(() => { if (enCurso.get(k)?.p === p) enCurso.delete(k); });
  enCurso.set(k, { p, t }); return p;
}

/* ---------- turnos: pocas lecturas a la vez ---------- */
// La base de datos contesta en 0,1 s si se le piden pocas cosas a la vez, y en 10-40 s si se le piden 20 de golpe.
// Nunca hay más de 4 lecturas en marcha (2 si Equipo está escondido) y las pesadas van de una en una.
const PESADA = /rpc\/equipo_|\/equipo_venta_dia\?|rpc\/stock_/;
const espera = []; let enMarcha = 0, pesadas = 0;
function reparte() {
  for (let i = 0; i < espera.length && enMarcha < (document.hidden ? 2 : 4);) {
    const t = espera[i]; if (t.pesada && pesadas) { i++; continue; }
    espera.splice(i, 1); enMarcha++; if (t.pesada) pesadas++;
    t.ya();
  }
}
async function conTurno(url, f) {
  const pesada = PESADA.test(url);
  await new Promise((ya) => { espera.push({ pesada, ya }); reparte(); });
  try { return await f(); } finally { enMarcha--; if (pesada) pesadas--; reparte(); }
}
document.addEventListener('visibilitychange', reparte);

export function envuelve(fetchBase) {
  base = (input, init) => { const r = lee(input, init); return r.lectura ? conTurno(r.url, () => fetchBase(input, init)) : fetchBase(input, init); };
  return async (input, init) => {
    const r = lee(input, init);
    if (!r.lectura) {
      if (r.ruta || /\/functions\/v1\//.test(r.url)) {
        if (r.metodo === 'GET' || r.metodo === 'HEAD') return base(input, init);
        const marca = () => {
          if (r.rpc && LEVES[r.rpc]) sucias.push({ re: LEVES[r.rpc], t: Date.now() });
          else if (r.tabla) sucias.push({ re: new RegExp('^rpc/|(^|[^a-z0-9_])' + r.tabla + '([^a-z0-9_]|$)'), t: Date.now() });
          else sucio = Date.now();
          if (sucias.length > 200) { sucio = Math.max(sucio, sucias[0].t); sucias.shift(); }
        };
        marca(); if (nav) nav.hasta = 0; // lo que se lea justo después de guardar viene siempre de la base de datos
        try { return await base(input, init); } finally { marca(); }
      }
      return base(input, init);
    }
    const k = clave(r), n = nav && Date.now() < nav.hasta ? nav : null;
    dentro++;
    try {
      if (n && guardable(r)) {
        apunta(k, r, n.vista);
        const v = memoria.get(k);
        if (v && Date.now() - v.t < VALE && limpia(r, v.t)) {
          memoria.delete(k); memoria.set(k, v); // la más usada, al final
          if (Date.now() - v.t > RECIENTE) revisa(n, k, r, v.texto, input, init);
          return respuesta(v);
        }
      }
      return respuesta(await pide(k, r, input, init));
    } finally { dentro--; }
  };
}

/* ---------- vuelve a leer por detrás y repinta si ha cambiado ---------- */
function revisa(n, k, r, antes, input, init) {
  n.pend++;
  pide(k, r, input, init).then((x) => { if (x.estado < 300 && x.texto !== antes) n.cambia = true; }, () => {}).finally(() => { n.pend--; clearTimeout(n.fin); n.fin = setTimeout(() => acaba(n), 60); });
}
function acaba(n) {
  if (n.pend || !n.cambia || nav !== n || vista() !== n.vista) return;
  n.cambia = false;
  if (!n.tocado && !document.querySelector('#modal-root > *') && !document.activeElement?.closest?.('#main input, #main textarea, #main select, #main [contenteditable="true"]')) { hazlo(); return; }
  document.querySelector('.sq-nuevos')?.remove();
  const b = document.createElement('button'); b.type = 'button'; b.className = 'sq-nuevos'; b.textContent = 'Hay datos nuevos · Actualizar';
  b.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:70;border:0;border-radius:999px;padding:10px 16px;background:#121821;color:#fff;font:600 13px/1 Manrope,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25);cursor:pointer';
  b.onclick = () => { b.remove(); hazlo(); }; document.body.appendChild(b);
}
function hazlo() { navega(); try { repinta(); } catch (e) { console.error(e); } }

/* index.html lo llama justo antes de pintar otra pantalla */
export function navega() {
  document.querySelector('.sq-nuevos')?.remove();
  nav = { vista: vista(), hasta: Date.now() + VENTANA, pend: 0, cambia: false, tocado: false };
}
document.addEventListener('pointerdown', (e) => { if (nav && e.target.closest?.('#main')) nav.tocado = true; }, true);

/* ---------- qué consultas hace cada pantalla ---------- */
let rutas = null, guardaT;
function lista() {
  if (rutas) return rutas;
  try { const x = JSON.parse(localStorage.getItem(RUTAS + ':' + usuario) || 'null'); rutas = new Map(x ? x.r.filter((r) => Date.now() - r.t < DIAS * 864e5).map((r) => [r.k, r]) : []); } catch { rutas = new Map(); }
  return rutas;
}
function apunta(k, r, v) {
  if (!usuario || r.url.length + (r.cuerpo || '').length > 3000) return;
  const l = lista(); l.delete(k);
  l.set(k, { k, v, t: Date.now(), url: r.url, metodo: r.metodo, cab: r.cab, cuerpo: r.cuerpo });
  while (l.size > MAX_RUTAS) l.delete(l.keys().next().value);
  clearTimeout(guardaT); guardaT = setTimeout(() => { try { localStorage.setItem(RUTAS + ':' + usuario, JSON.stringify({ r: [...l.values()] })); } catch { /* sin espacio */ } }, 1500);
}

/* ---------- lectura anticipada, poco a poco y cediendo el paso a lo que se está usando ---------- */
// De una en una, descansando entre medias lo que ha tardado cada una. Si la base de datos va lenta, se deja para más tarde:
// adelantar lecturas nunca puede frenar a quien está trabajando.
const LENTA = 1500;
let leyendo = false, credencial = null;
async function calienta(edad) {
  if (leyendo || !navigator.onLine || navigator.connection?.saveData) return;
  leyendo = true;
  try {
    const cola = [...lista().values()].reverse(); // primero lo último que se ha usado
    const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
    let lentas = 0;
    for (let r; (r = cola.shift());) {
      while (dentro > 0) await espera(200);
      const rr = lee(r.url, { method: r.metodo, headers: r.cab, body: r.cuerpo ?? undefined });
      if (!guardable(rr)) continue;
      const v = memoria.get(r.k); if (v && Date.now() - v.t < edad && limpia(rr, v.t)) continue;
      const cab = await credencial(); if (!cab) return;
      const t = Date.now();
      const x = await pide(r.k, rr, r.url, { method: r.metodo, headers: { ...r.cab, ...cab }, body: r.cuerpo ?? undefined }).catch(() => null);
      const ms = Date.now() - t; if (!x || x.estado >= 500 || ms > LENTA) { if (++lentas >= 2) return; }
      await espera(Math.max(100, ms));
    }
  } finally { leyendo = false; }
}

/* Quién usa la app (y a quién está viendo con «Ver como»): la lista de consultas es de cada persona */
export function identifica(u) { if (u === usuario) return; vacia(); usuario = u; }
/* opts: { vista(): pantalla actual, repinta(), cabeceras(): Promise<{apikey, Authorization}> } */
export function arranca(opts) {
  vista = opts.vista; repinta = opts.repinta; credencial = opts.cabeceras;
  if (arranca.ya) return; arranca.ya = true;
  try { if (localStorage.getItem('sq-zonas') !== '1') return; } catch { return; } // la lectura anticipada va con el cambio de módulo (zonas.js), apagado
  setTimeout(() => calienta(VALE), 8000);
  setInterval(() => { if (document.visibilityState === 'visible') calienta(20 * 60000); }, 5 * 60000);
}
function vacia() { clearTimeout(guardaT); memoria.clear(); enCurso.clear(); ocupa = 0; usuario = ''; rutas = null; nav = null; }
/* Al salir de la cuenta no queda nada: ni datos en memoria ni la lista de consultas */
export function olvida() { const u = usuario; vacia(); try { localStorage.removeItem(RUTAS + ':' + u); } catch { /* sin almacenamiento */ } }
