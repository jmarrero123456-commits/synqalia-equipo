/* Synqalia · ordenar el menú lateral de Equipo arrastrando
   Cada persona puede coger una pestaña del menú (Resumen, tableros, Locales, Cargas…) y soltarla en otro sitio
   dentro del mismo epígrafe (el bloque de arriba, «Agenda», «Cargas», «Administración»…). No se mueve entre epígrafes.
   - Ratón: pulsar y arrastrar (a partir de 6 px). Táctil: mantener pulsado medio segundo y arrastrar.
   - El orden es de cada persona y de cada grupo de trabajo. Se guarda en personal_docs (col «menu_orden», id = grupo)
     y una copia en el dispositivo para pintarlo al instante. Las pestañas nuevas salen en su sitio de siempre.
   - «Orden original» en la cabecera del epígrafe (o al final del bloque de arriba) deshace el orden propio. */

const COL = 'menu_orden';
let C = null;
let ORD = {};            // grupo → { epígrafe → [claves] }
let cargado = false;
let arrastrando = null;  // estado del arrastre en curso
let tragarHasta = 0;     // el clic que llega al soltar no debe abrir la pestaña

const LS = (uid) => 'sq-menu-orden-' + uid;
const ATTR = ['data-space', 'data-board', 'data-lcv', 'data-obv', 'data-adqv', 'data-com', 'data-go', 'data-href'];
function clave(b) {
  for (const a of ATTR) if (b.hasAttribute(a)) return a.slice(5) + ':' + (a === 'data-space' || a === 'data-com' ? '' : b.getAttribute(a));
  return null;
}
const uid = () => C?.S?.user?.id;

function leerLocal() { try { ORD = JSON.parse(localStorage.getItem(LS(uid())) || '{}') || {}; } catch { ORD = {}; } }
function guardarLocal() { try { localStorage.setItem(LS(uid()), JSON.stringify(ORD)); } catch {} }
async function cargar() {
  if (cargado || !uid()) return; cargado = true;
  leerLocal();
  const { data, error } = await C.sb.from('personal_docs').select('id,data').eq('owner', uid()).eq('col', COL);
  if (error || !data) return;
  const nuevo = {}; for (const r of data) nuevo[r.id] = r.data?.secciones || {};
  if (JSON.stringify(nuevo) !== JSON.stringify(ORD)) { ORD = nuevo; guardarLocal(); C.renderSide?.(); }
}
async function guardar(gid) {
  guardarLocal();
  if (window.__sqVc) return; // «Ver como» es solo lectura
  const secciones = ORD[gid] || {};
  const q = Object.keys(secciones).length
    ? C.sb.from('personal_docs').upsert({ owner: uid(), col: COL, id: gid, data: { secciones } }, { onConflict: 'owner,col,id' })
    : C.sb.from('personal_docs').delete().eq('owner', uid()).eq('col', COL).eq('id', gid);
  const { error } = await q; if (error) C.err?.(error);
}

/* Trocea el menú en epígrafes: desde el selector de grupo hasta el primer .sec, y de cada .sec al siguiente. */
function epigrafes(nav) {
  const out = []; let cur = null; let empezado = false;
  for (const n of [...nav.children]) {
    if (!empezado) { if (n.classList.contains('gsel')) { empezado = true; cur = { id: '_', cab: null, items: [] }; out.push(cur); } continue; }
    if (n.classList.contains('sec')) { cur = { id: n.textContent.trim(), cab: n, items: [] }; out.push(cur); continue; }
    if (n.tagName === 'BUTTON' && !n.classList.contains('nb') && clave(n)) cur.items.push(n);
  }
  return out.filter((e) => e.items.length > 1);
}

function ordenar(ep, lista) {
  if (!lista?.length) return;
  const pos = new Map(lista.map((k, i) => [k, i]));
  const orig = ep.items.slice();
  // las que no están en la lista guardada (nuevas) conservan su sitio relativo detrás de la anterior conocida
  const ordenadas = orig.filter((b) => pos.has(clave(b))).sort((a, z) => pos.get(clave(a)) - pos.get(clave(z)));
  const res = []; let i = 0;
  for (const b of orig) res.push(pos.has(clave(b)) ? ordenadas[i++] : b);
  const ancla = orig[0].previousSibling; const padre = orig[0].parentNode;
  let ref = ancla ? ancla.nextSibling : padre.firstChild;
  for (const b of res) { padre.insertBefore(b, ref); ref = b.nextSibling; }
  ep.items = res;
}

function css() {
  if (document.getElementById('menu-orden-css')) return;
  const s = document.createElement('style'); s.id = 'menu-orden-css';
  s.textContent = `
  .nav button.mo-arr { position:relative; z-index:5; background:rgba(95,224,207,.18) !important; box-shadow:0 6px 18px rgba(0,0,0,.35); cursor:grabbing; transition:none; }
  .nav.mo-on button { transition:transform .12s ease; }
  .nav.mo-on, .nav.mo-on * { user-select:none; -webkit-user-select:none; }
  .nav .mo-rst { background:none; border:0; padding:0 2px; margin:0; font:inherit; font-size:10px; letter-spacing:0; text-transform:none; color:inherit; opacity:0; cursor:pointer; }
  .nav .sec:hover .mo-rst, .nav .mo-rst:focus { opacity:.8; }
  .nav button.mo-rst0 { font-size:11px; color:rgba(255,255,255,.4); justify-content:flex-start; padding:2px 8px; }
  .nav button.mo-rst0:hover { color:var(--accent); background:transparent; }
  @media (hover:none) { .nav .mo-rst { opacity:.6; } }`;
  document.head.appendChild(s);
}

export function aplicar(nav, gid, ctx) {
  C = ctx || C; if (!nav || !gid || !uid()) return;
  css();
  if (!cargado) { leerLocal(); cargar(); }
  const eps = epigrafes(nav);
  const mio = ORD[gid] || {};
  for (const ep of eps) {
    ordenar(ep, mio[ep.id]);
    if (mio[ep.id]) {
      // volver al orden original de ese epígrafe
      const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Orden original'; btn.title = 'Deshacer tu orden en este bloque';
      btn.onclick = (e) => { e.stopPropagation(); delete (ORD[gid] ||= {})[ep.id]; if (!Object.keys(ORD[gid]).length) delete ORD[gid]; guardar(gid); C.renderSide?.(); };
      if (ep.cab) { btn.className = 'mo-rst'; ep.cab.appendChild(btn); }
      else { btn.className = 'mo-rst mo-rst0'; ep.items[ep.items.length - 1].after(btn); }
    }
    for (const b of ep.items) {
      if (!b.title) b.title = 'Arrastra para cambiar el orden';
      b.addEventListener('pointerdown', (e) => empezar(e, b, ep, nav, gid));
      b.addEventListener('click', (e) => { if (Date.now() < tragarHasta) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
      b.addEventListener('contextmenu', (e) => { if (arrastrando) e.preventDefault(); });
    }
  }
}

function empezar(e, b, ep, nav, gid) {
  if (e.button !== 0 || arrastrando) return;
  const tactil = e.pointerType !== 'mouse';
  const st = { b, ep, nav, gid, x0: e.clientX, y0: e.clientY, id: e.pointerId, activo: false, timer: null };
  const activar = () => {
    st.activo = true; arrastrando = st;
    nav.classList.add('mo-on'); b.classList.add('mo-arr');
    try { b.setPointerCapture(st.id); } catch {}
    if (tactil && navigator.vibrate) try { navigator.vibrate(15); } catch {}
  };
  if (tactil) st.timer = setTimeout(activar, 450);
  const mover = (ev) => {
    if (ev.pointerId !== st.id) return;
    const dx = ev.clientX - st.x0, dy = ev.clientY - st.y0;
    if (!st.activo) {
      if (tactil) { if (Math.hypot(dx, dy) > 8) fin(false); return; } // se está desplazando, no arrastrando
      if (Math.hypot(dx, dy) < 6) return;
      activar();
    }
    ev.preventDefault();
    recolocar(st, ev.clientY);
  };
  const bloquearScroll = (ev) => { if (st.activo) ev.preventDefault(); };
  const soltar = (ev) => { if (ev.pointerId === st.id) fin(true); };
  const fin = (ok) => {
    clearTimeout(st.timer);
    removeEventListener('pointermove', mover); removeEventListener('pointerup', soltar); removeEventListener('pointercancel', soltar);
    removeEventListener('touchmove', bloquearScroll);
    if (!st.activo) return;
    b.style.transform = ''; b.classList.remove('mo-arr'); nav.classList.remove('mo-on');
    try { b.releasePointerCapture(st.id); } catch {}
    arrastrando = null;
    tragarHasta = Date.now() + 400;
    if (!ok) return;
    const nueva = st.ep.items.map(clave);
    (ORD[gid] ||= {})[st.ep.id] = nueva;
    guardar(gid);
    C.renderSide?.();
  };
  addEventListener('pointermove', mover, { passive: false });
  addEventListener('pointerup', soltar); addEventListener('pointercancel', soltar);
  addEventListener('touchmove', bloquearScroll, { passive: false });
}

/* Mueve la pestaña en el DOM al hueco más cercano al dedo/ratón, solo dentro de su epígrafe. */
function recolocar(st, y) {
  const { b, ep } = st;
  const otros = ep.items.filter((x) => x !== b);
  let antes = null;
  for (const x of otros) { const r = x.getBoundingClientRect(); if (y < r.top + r.height / 2) { antes = x; break; } }
  const padre = b.parentNode;
  if (antes) { if (b.nextSibling !== antes) padre.insertBefore(b, antes); }
  else { const ult = otros[otros.length - 1]; if (ult && ult.nextSibling !== b) ult.after(b); }
  ep.items = [...padre.children].filter((n) => ep.items.includes(n));
}
