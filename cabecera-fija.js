/* Synqalia · cabecera fija de Equipo (Jaime 23/12/2026)
   Menú en árbol, igual en todos los módulos: el menú de la izquierda, la barra negra y la fila de pestañas no se mueven
   al bajar ni al cambiar de pestaña; solo cambia lo de debajo. La segunda fila (.sub2) son las opciones de la pestaña.
   Una pantalla nueva solo tiene que poner sus pestañas justo después de headHtml, con una de las clases de FILAS. */

const FILAS = ['.rl-tabs', '.pg-tabs', '.sk-tabs', '.eq-tabs', '.cm-tabs', '.lc-nav', '.gr-barra', '.ob-tb', '.au-tabs'];
const F = `:is(${FILAS.join(',')})`;

const CSS = `
#main { --band-h:0px; --fila-h:0px; --sub2-h:0px; scroll-padding-top:calc(var(--band-h) + var(--fila-h) + var(--sub2-h) + 8px); }
#main .band { position:sticky; top:0; z-index:25; }
.band h2 .mod { opacity:.72; } .band h2 .mod[data-vuelve] { cursor:pointer; } .band h2 .mod[data-vuelve]:hover { opacity:1; text-decoration:underline; }
#main .page > ${F}, #main .page > .sub2 { position:sticky; z-index:24; display:flex; align-items:center; gap:0 4px; flex-wrap:wrap; box-sizing:border-box;
  margin:-12px -20px 0; padding:0 20px; width:auto; max-width:none; border:0; border-bottom:1px solid var(--line); border-radius:0; background:var(--panel); }
#main .page > ${F} { top:var(--band-h); }
#main .page > .sub2 { top:calc(var(--band-h) + var(--fila-h)); z-index:23; padding-top:6px; padding-bottom:6px; background:var(--accent-soft); }
#main .page > ${F} > [role="tablist"] { display:flex; gap:0 4px; flex-wrap:wrap; margin:0; padding:0; width:auto; max-width:100%; border:0; border-radius:0; background:none; }
#main .page > ${F}:is([role="tablist"], .cm-tabs) > button, #main .page > ${F} > [role="tablist"] > button { border:0; border-bottom:3px solid transparent; border-radius:0; background:none; box-shadow:none; margin:0;
  padding:10px 12px 8px; min-height:0; font:inherit; font-size:14px; font-weight:600; color:var(--muted); white-space:nowrap; cursor:pointer; }
#main .page > ${F} button[aria-selected]:hover { color:var(--ink); }
#main .page > ${F} button[aria-selected="true"] { color:var(--ink); font-weight:800; border-bottom-color:var(--accent); }
#main .page > .sub2 button { border:0; border-radius:8px; background:none; padding:6px 12px; font:inherit; font-size:13.5px; font-weight:600; color:var(--muted); white-space:nowrap; cursor:pointer; }
#main .page > .sub2 button:hover { color:var(--ink); }
#main .page > .sub2 button[aria-selected="true"] { background:var(--accent); color:var(--panel); }
#main .page > ${F} button:focus-visible, #main .page > .sub2 button:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
#main .page > .sub2[hidden], #main [data-sec][hidden] { display:none !important; }
#main .page.sq-esp > :not(.band, ${FILAS.join(',')}, .sub2) { opacity:.45; pointer-events:none; }
@media (max-width:860px) {
  #main .page > ${F}, #main .page > .sub2 { margin:-10px -12px 0; padding-left:12px; padding-right:12px; }
  #main .page > ${F}:not(.gr-barra), #main .page > .sub2 { flex-wrap:nowrap; overflow-x:auto; scrollbar-width:none; }
  #main .page > ${F}::-webkit-scrollbar, #main .page > .sub2::-webkit-scrollbar { display:none; }
  #main .page > ${F} > [role="tablist"] { flex-wrap:nowrap; flex:none; max-width:none; }
  #main .page > ${F} button[aria-selected], #main .page > .sub2 button { flex:none; min-height:42px; }
  #main .page > .sub2 { padding-top:3px; padding-bottom:3px; }
  .band h2 .mod { display:block; font-size:13px; line-height:1.3; } .band h2 .gui { display:none; }
  #main .band .head h2 { font-size:19px; }
  #main .page:not(.pg-board) > .band .head { flex-wrap:wrap; }
  #main .page:not(.pg-board) > .band .head .grow { flex:1 1 150px; min-width:150px; }
  #main .band .head h2 .ttl { display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  #main .band .head p, #main .band .head p:has(.lc-head) { white-space:nowrap; overflow-x:auto; text-overflow:clip; scrollbar-width:none; }
  #main .band .lc-head { flex-wrap:nowrap; }
}
@media print { #main .band, #main .page > ${F}, #main .page > .sub2 { position:static; } }`;

/* Nombre del módulo: el de la pestaña marcada en el menú de la izquierda, siempre el mismo texto. */
export const modulo = () => document.querySelector('#side .nav button[aria-current="true"] .lbl')?.textContent.trim() || '';

/* «Mis salones - Nombre del salón». Sin detalle (o si repite el módulo), solo el módulo. */
export function titulo(t, esc, vuelve) {
  const m = modulo(), d = String(t || '').trim();
  if (!m || !d || d.toLowerCase() === m.toLowerCase()) return `<span class="ttl">${esc(d || m)}</span>`;
  return `<span class="mod" ${vuelve ? 'data-vuelve' : ''}>${esc(m)}</span><span class="gui"> - </span><span class="ttl">${esc(d)}</span>`;
}

/* «Cargando…» sin quitar la barra ni las pestañas: si la pantalla ya está pintada, solo se atenúa lo de debajo. */
export function espera(el, html) {
  const p = el.querySelector(':scope > .page');
  if (p && p.querySelector(`:scope > ${F}`)) p.classList.add('sq-esp'); else el.innerHTML = html;
}

/* Alto real de cada fila (cambia al ensanchar o si las pestañas ocupan dos líneas) y pestaña marcada a la vista en el móvil. */
let ro = null, main = null;
function mide() {
  if (!main?.isConnected) return;
  const alto = (q) => { const x = main.querySelector(q); return x && !x.hidden ? x.getBoundingClientRect().height : 0; };
  // un píxel menos para que no quede una rendija entre filas con alturas de medio píxel
  const pon = (k, v) => main.style.setProperty(k, Math.max(0, Math.floor(v)) + 'px');
  pon('--band-h', alto('.band')); pon('--fila-h', alto(`.page > ${F}`)); pon('--sub2-h', alto('.page > .sub2'));
}
function filas() {
  ro.disconnect();
  main.querySelectorAll(`.band, .page > ${F}, .page > .sub2`).forEach((x) => {
    ro.observe(x);
    const s = x.querySelector('[aria-selected="true"]');
    if (s && x.scrollWidth > x.clientWidth) { const a = s.getBoundingClientRect(), b = x.getBoundingClientRect(); if (a.left < b.left || a.right > b.right) x.scrollLeft += a.left - b.left - 24; }
  });
  mide();
}
/* Se llama cada vez que se crea #main */
let mo = null;
export function fija(el) {
  if (!document.getElementById('cab-fija')) { const s = document.createElement('style'); s.id = 'cab-fija'; s.textContent = CSS; document.head.appendChild(s); }
  mo?.disconnect(); ro?.disconnect(); main = el;
  ro = new ResizeObserver(mide);
  mo = new MutationObserver(filas); mo.observe(el, { childList: true });
  if (el.dataset.fija) return; el.dataset.fija = '1';
  // la pestaña pulsada se marca al momento, sin esperar a los datos
  el.addEventListener('click', (e) => {
    const b = e.target.closest(`.page > ${F} button[aria-selected]`); if (!b) return;
    b.parentElement.querySelectorAll('button[aria-selected]').forEach((x) => x.setAttribute('aria-selected', x === b));
  }, true);
}
export const remide = () => { if (main?.isConnected) filas(); };
