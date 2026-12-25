/* Synqalia · iconos del menú lateral de Equipo
   Cada pestaña del menú lleva un icono a la izquierda. Con el menú recogido (botón « arriba del menú) solo se ven
   los iconos, en una franja estrecha; al pasar el ratón sale el nombre. El nombre de cada pestaña se envuelve en
   <span class="lbl"> para poder ocultarlo al recoger. No toca los atributos data-* (los usa menu-orden.js). */

const P = {
  capas: '<path d="M12 3 2 8l10 5 10-5-10-5Z"/><path d="m2 13 10 5 10-5"/>',
  resumen: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  tienda: '<path d="M3 9 4.5 4h15L21 9"/><path d="M4 9v11h16V9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M10 20v-5h4v5"/>',
  tendencia: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  barras: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
  caja: '<path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>',
  estrella: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9L12 3Z"/>',
  personas: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  euro: '<path d="M18 6.5A7 7 0 1 0 18 17.5"/><path d="M4 10h10"/><path d="M4 14h10"/>',
  check: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18"/><path d="M8 2v4"/><path d="M16 2v4"/><path d="m9 15 2 2 4-4"/>',
  plan: '<path d="M4 5h9"/><path d="M8 12h10"/><path d="M6 19h8"/><circle cx="16" cy="5" r="2"/><circle cx="20" cy="12" r="2"/><circle cx="17" cy="19" r="2"/>',
  carro: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a1 1 0 0 0 1 .8h9.6a1 1 0 0 0 1-.8L21 7H6"/>',
  candado: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  libro: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  subir: '<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  tarjeta: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/><path d="M6 15h4"/>',
  calculadora: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8"/><path d="M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h4"/>',
  martillo: '<path d="m15 12-8.5 8.5a2.1 2.1 0 0 1-3-3L12 9"/><path d="M17.6 15 22 10.6l-6.6-6.6a4 4 0 0 0-5.6 0L9 4.8l6 6"/>',
  llave: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.8-9.8"/><path d="m17 6 3 3"/><path d="m14.5 8.5 2 2"/>',
  megafono: '<path d="M3 11v3a1 1 0 0 0 1 1h3l7 5V5L7 10H4a1 1 0 0 0-1 1Z"/><path d="M18 8a5 5 0 0 1 0 8"/>',
  birrete: '<path d="M22 10 12 5 2 10l10 5 10-5Z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/><path d="M22 10v6"/>',
  firma: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z"/>',
  escudo: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  mas: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  tablero: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/>',
  edificio: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01"/>',
  persona: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  termometro: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0Z"/>',
  pinestrella: '<path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z"/><path d="m12 6.2 1.1 2.3 2.5.4-1.8 1.7.4 2.5-2.2-1.2-2.2 1.2.4-2.5-1.8-1.7 2.5-.4L12 6.2Z"/>',
  mapa: '<path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="10" r="2.5"/>',
  apreton: '<path d="m11 17 2 2a1 1 0 1 0 3-3"/><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.9-3.9a3 3 0 0 0-4.2 0l-.9.9a1 1 0 1 1-3-3l2.8-2.8a5 5 0 0 1 5.4-1.1l.7.3 4.6-1"/><path d="m21 3 1 11h-2"/><path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/><path d="M3 4h8"/>',
  carpeta: '<path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z"/>',
  reloj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  maleta: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><path d="M2 13h20"/>',
  tijeras: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9"/><path d="M14.5 14.5 20 20"/><path d="M8.1 8.1 12 12"/>',
  lista: '<path d="M9 6h12"/><path d="M9 12h12"/><path d="M9 18h12"/><path d="M4 6h.01"/><path d="M4 12h.01"/><path d="M4 18h.01"/>',
};

const POR_VISTA = {
  locales: 'tienda', pyg: 'tendencia', equipo: 'barras', stock: 'caja', resenas: 'pinestrella', trabajadores: 'personas',
  deuda: 'euro', seguimiento: 'check', retro: 'plan', club: 'apreton', compras: 'carro', redpermisos: 'candado', maestro: 'libro',
  pygcarga: 'subir', equipocarga: 'subir', stockcarga: 'subir', nominascarga: 'subir',
  pagos: 'tarjeta', presupuesto: 'calculadora', peticiones: 'martillo',
  planning: 'plan', formaciones: 'birrete', convocatorias: 'megafono', recursos: 'persona', salones: 'tienda', horas: 'reloj', permisos: 'candado',
};
// tableros: por su nombre (los crea cada grupo, así que se adivina por palabras); si no, un icono de tablero
const POR_NOMBRE = [
  [/empresa|sociedad|cliente/i, 'edificio'], [/persona|contacto|candidat|equipo/i, 'personas'], [/obra|reforma/i, 'martillo'],
  [/manten|avería|averia|incidenc/i, 'llave'], [/clima/i, 'termometro'], [/expansi|apertura|local/i, 'mapa'],
  [/adquisi|compra/i, 'apreton'], [/proyecto/i, 'carpeta'], [/tarea|pendiente/i, 'lista'], [/formaci|curso/i, 'birrete'],
  [/proveedor/i, 'maleta'], [/salon|salón|peluquer/i, 'tijeras'], [/acuerdo|contrato|firma/i, 'firma'],
];

function icono(b) {
  const d = b.dataset;
  if (d.go === 'home') return 'capas';
  if (d.go === 'team') return 'escudo';
  if (d.go === 'automatizaciones') return 'plan';
  if (d.go === 'firma-pulima') return 'firma';
  if (d.space != null) return 'resumen';
  if (d.lcv) return POR_VISTA[d.lcv] || 'lista';
  if (d.obv) return POR_VISTA[d.obv] || 'martillo';
  if (d.edv) return POR_VISTA[d.edv] || 'birrete';
  if (d.adqv) return 'apreton';
  if (d.com != null) return 'megafono';
  if (d.href) return /peticiones/.test(d.href) ? 'tienda' : 'firma';
  if (d.newboard != null) return 'mas';
  if (d.board) { const t = b.textContent || ''; for (const [re, k] of POR_NOMBRE) if (re.test(t)) return k; return 'tablero'; }
  return null;
}
const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[k]}</svg>`;

/* Pone el icono y envuelve el nombre de cada pestaña. Se llama cada vez que se pinta el menú. */
export function decorar(nav) {
  if (!nav) return;
  for (const b of nav.querySelectorAll(':scope > button')) {
    if (b.querySelector(':scope > .ic') || b.classList.contains('mo-rst0')) continue;
    const k = icono(b); if (!k) continue;
    // el nombre: el primer <span> que no sea el contador, o el texto suelto del botón
    let lbl = [...b.children].find((x) => x.tagName === 'SPAN' && !x.classList.contains('n'));
    if (!lbl) {
      lbl = document.createElement('span');
      for (const n of [...b.childNodes]) { if (n.nodeType === 3 || (n.nodeType === 1 && !n.classList.contains('n'))) lbl.appendChild(n); }
      b.insertBefore(lbl, b.firstChild);
    }
    lbl.classList.add('lbl');
    const nombre = lbl.textContent.replace(/^\+\s*/, '').trim();
    if (nombre && !b.getAttribute('aria-label')) b.setAttribute('aria-label', nombre);
    const ic = document.createElement('span'); ic.className = 'ic'; ic.innerHTML = svg(k);
    b.insertBefore(ic, b.firstChild);
    if (b.classList.contains('nb')) lbl.textContent = nombre;
  }
}

/* Con el menú recogido, al pasar el ratón por un icono sale al momento una burbuja con el nombre de la pestaña
   (a la derecha del icono, fuera de la franja). Desplegado solo sale si el nombre no cabe entero. No usa el «title» del navegador, que tarda
   en salir. */
let REC = false, BUR = null, ENGANCHADO = false;
function burbuja() {
  if (BUR) return BUR;
  BUR = document.createElement('div'); BUR.className = 'mi-bur'; BUR.setAttribute('role', 'tooltip');
  document.body.appendChild(BUR);
  if (!document.getElementById('mi-bur-css')) {
    const st = document.createElement('style'); st.id = 'mi-bur-css';
    st.textContent = `.mi-bur { position:fixed; z-index:200; pointer-events:none; background:#121821; color:#fff; font-family:inherit; font-size:13px; font-weight:600; line-height:1.2;
      padding:7px 11px; border-radius:8px; white-space:nowrap; box-shadow:0 6px 20px rgba(0,0,0,.3); border:1px solid rgba(95,224,207,.35);
      opacity:0; transform:translate(-4px,-50%); transition:opacity .08s, transform .08s; }
    .mi-bur.on { opacity:1; transform:translate(0,-50%); }
    .mi-bur::before { content:''; position:absolute; left:-6px; top:50%; margin-top:-6px; border:6px solid transparent; border-left:0; border-right-color:#121821; }
    @media (hover:none) { .mi-bur { display:none; } }`;
    document.head.appendChild(st);
  }
  return BUR;
}
const ocultar = () => { if (BUR) BUR.classList.remove('on'); };
function mostrar(b) {
  const nm = b.querySelector(':scope > .lbl')?.textContent.replace(/^\+\s*/, '').trim(); if (!nm) return ocultar();
  const n = b.querySelector(':scope > .n')?.textContent.trim();
  const x = burbuja(); x.textContent = n ? `${nm} · ${n}` : nm;
  const r = b.getBoundingClientRect();
  x.style.left = (r.right + 10) + 'px'; x.style.top = (r.top + r.height / 2) + 'px';
  x.classList.add('on');
}
function enganchar() {
  if (ENGANCHADO) return; ENGANCHADO = true;
  document.addEventListener('mouseover', (e) => {
    const b = innerWidth > 860 && e.target.closest?.('#side .nav > button');
    const l = b && b.querySelector(':scope > .ic') && b.querySelector(':scope > .lbl');
    if (l && (REC || l.scrollWidth > l.clientWidth)) mostrar(b); else ocultar();
  });
  document.addEventListener('scroll', ocultar, true);
  document.addEventListener('mousedown', ocultar, true);
  window.addEventListener('blur', ocultar);
}
export function titulos(nav, recogido) {
  REC = !!recogido; enganchar(); ocultar();
  if (!nav) return;
  // por si quedaba algún «title» de la versión anterior
  for (const b of nav.querySelectorAll(':scope > button[data-mitit]')) { b.removeAttribute('title'); delete b.dataset.mitit; }
}
