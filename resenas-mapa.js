/* Synqalia · Locations › Mapa (Jaime 22/12/2026): todos los salones abiertos en un mapa, de la calle al mundo entero.
   · Los salones cercanos se juntan en un grupo con su número; al acercarse, el grupo se abre solo.
   · Mismos filtros que la lista (tipo, marca, lo lleva, franquiciado, país o provincia, ficha de Google y buscar).
   · Posición de cada salón: tabla local_posicion. Manda la puesta a mano; si no, la de su ficha de Google (se vuelve a leer
     antes de 30 días, el máximo que Google deja guardarla); si no, el centro de su ciudad (aproximada).
   · Quién ve qué (Jaime 22/12/2026): el área manager ve en el mapa todos los salones de España, pero solo abre los suyos. De los
     demás, el servidor (rpc mapa_salones) solo entrega nombre, marca, tipo, ciudad y posición.
   · Normas de Google Maps Platform: en el mapa, o junto a él, de Google solo puede salir la posición. Ni nota ni reseñas ni dirección.
   Portable: MapLibre (copia local en vendor/) y teselas abiertas OpenMapTiles. Para usar un servidor propio basta cambiar TESELAS. */
const TESELAS = { datos: 'https://tiles.openfreemap.org/planet', letras: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const nf = (n) => Number(n || 0).toLocaleString('es-ES', { useGrouping: 'always' });
const FICHA = { con: 'Administrada', sinp: 'Conectada sin permiso', lec: 'Solo lectura', eleg: 'Por elegir', sin: 'Sin ficha en Google', nob: 'Sin buscar aún' };
const AJENO = 'De otro área manager'; // salones que un área manager ve en el mapa pero cuya ficha no puede abrir
const VAL = { tipo: (r) => (r.tipo === 'propio' ? 'Propio' : 'Franquicia'), marca: (r) => r.marca || 'Sin marca', am: (r) => (r.ajeno ? AJENO : r.am || 'Sin asignar'), est: (r) => (r.ajeno ? AJENO : FICHA[r.est]) };
const PALETA = ['#3f5bd9', '#17a596', '#c9569b', '#e08a3c', '#8463d6', '#3b9bd1', '#c75450', '#6f9a3a', '#b58a2b', '#57708f', '#a0633f', '#2f7f7a', '#d18ab5'];
const VISTAS = [['España', [[-18.3, 27.4], [4.6, 43.9]]], ['Península', [[-9.6, 35.9], [4.5, 43.9]]], ['Canarias', [[-18.2, 27.5], [-13.3, 29.4]]], ['Latinoamérica', [[-88, -42], [-48, 24]]], ['Mundo', [[-105, -48], [50, 60]]]];

/* ---------- posición y zona (también las usa la lista) ---------- */
let provincias = null;
const cargaProvincias = () => (provincias ||= fetch(new URL('vendor/provincias-es.json?v=1', import.meta.url)).then((r) => { if (!r.ok) throw new Error('provincias'); return r.json(); }).catch(() => { provincias = null; return {}; }));
const dentro = (x, y, anillo) => { let d = false; for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) { const [xi, yi] = anillo[i], [xj, yj] = anillo[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) d = !d; } return d; };
function provinciaDe(lng, lat, P) {
  let mejor = '', dist = 0.09; // hasta ~30 km: puntos en la costa que el contorno simplificado deja fuera
  for (const [n, polis] of Object.entries(P)) for (const a of polis) {
    if (dentro(lng, lat, a)) return n;
    for (const [x, y] of a) { const d = (x - lng) ** 2 + (y - lat) ** 2; if (d < dist) { dist = d; mejor = n; } }
  }
  return mejor;
}
// el resto de salones de España, para el área manager: solo lo que se pinta en el mapa (sin ID, responsable, franquiciado ni datos de Google)
export async function ajenos(sb, propias) {
  const { data, error } = await sb.rpc('mapa_salones'); if (error) throw error;
  const ya = new Set(propias.map((r) => r.id)), P = await cargaProvincias();
  return (data || []).filter((l) => !ya.has(+l.id)).map((l) => {
    const pos = l.lat == null ? null : { lat: +l.lat, lng: +l.lng, origen: l.origen };
    return { id: +l.id, dni: '', nombre: l.nombre || '', marca: l.marca || '', am: '', fr: '', est: '', ciudad: l.ciudad || '', provincia: l.provincia || '', pais: l.pais || '', tipo: l.propio ? 'propio' : 'franq',
      pos, zona: l.pais && l.pais !== 'España' ? l.pais : (pos && provinciaDe(pos.lng, pos.lat, P)) || l.provincia || '', ajeno: true };
  });
}
// añade a cada fila su posición (pos) y su zona (país si está fuera de España; si no, la provincia)
export async function situar(filas, sb, empresa, todas) {
  const [pos, P] = await Promise.all([
    todas(() => sb.from('local_posicion').select('local_id,lat,lng,origen').eq('company_id', empresa)).catch(() => []), cargaProvincias()]);
  const orden = { manual: 0, google: 1, ciudad: 2 }, m = new Map();
  for (const p of pos) { const y = m.get(p.local_id); if (!y || orden[p.origen] < orden[y.origen]) m.set(p.local_id, p); }
  for (const r of filas) {
    const p = m.get(r.id); r.pos = p ? { lat: +p.lat, lng: +p.lng, origen: p.origen } : null;
    r.zona = r.pais && r.pais !== 'España' ? r.pais : (r.pos && provinciaDe(r.pos.lng, r.pos.lat, P)) || r.provincia || '';
  }
  return filas;
}
export const pasa = (r, P, sin) => (sin === 'sTipo' || !P.sTipo || r.tipo === P.sTipo) && (sin === 'sMarca' || !P.sMarca || r.marca === P.sMarca)
  && (sin === 'sAm' || !P.sAm || r.am === P.sAm) && (sin === 'sFr' || !P.sFr || r.fr === P.sFr) && (sin === 'sZo' || !P.sZo || r.zona === P.sZo)
  && (sin === 'sMio' || !P.sMio || !r.ajeno) && (sin === 'sEst' || !P.sEst || !r.ajeno && (P.sEst === 'falta' ? !['con', 'lec'].includes(r.est) : r.est === P.sEst))
  && (!(P.sQ || '').trim() || [r.dni, r.nombre, r.ciudad, r.zona, r.marca, r.am, r.fr].join(' ').toLowerCase().includes(P.sQ.trim().toLowerCase()));

// desplegables comunes a la lista y al mapa
export function filtrosHtml(all, P, extra = '') {
  const sel = (k, t, ops, cls = '') => `<label>${t}<select class="input ${P[k] ? 'on' : ''}" ${cls} data-grd="${k}">${ops}</select></label>`;
  const op = (v, t, act) => `<option value="${esc(v)}" ${v === (act || '') ? 'selected' : ''}>${esc(t)}</option>`;
  const lista = (k, campo, todos, filtro = () => true) => { const c = new Map(); all.forEach((r) => { if (r[campo] && filtro(r) && pasa(r, P, k)) c.set(r[campo], (c.get(r[campo]) || 0) + 1); });
    if (P[k] && filtro({ [campo]: P[k], pais: all.find((r) => r[campo] === P[k])?.pais }) && !c.has(P[k])) c.set(P[k], 0);
    return (todos ? op('', todos, P[k]) : '') + [...c].sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([v, n]) => op(v, `${v} (${nf(n)})`, P[k])).join(''); };
  const fuera = (r) => !!r.pais && r.pais !== 'España';
  const ex = lista('sZo', 'zona', '', fuera);
  return sel('sTipo', 'Tipo', op('', 'Todos', P.sTipo) + op('propio', 'Propios', P.sTipo) + op('franq', 'Franquicias', P.sTipo))
    + sel('sMarca', 'Marca', lista('sMarca', 'marca', 'Todas'))
    + (new Set(all.map((r) => r.am).filter(Boolean)).size > 1 || P.sAm ? sel('sAm', 'Lo lleva', lista('sAm', 'am', 'Todos')) : '')
    + (all.some((r) => r.fr) ? sel('sFr', 'Franquiciado', lista('sFr', 'fr', 'Todos')) : '')
    + sel('sZo', 'País o provincia', op('', 'Todas', P.sZo) + (ex ? `<optgroup label="Fuera de España">${ex}</optgroup>` : '') + `<optgroup label="España">${lista('sZo', 'zona', '', (r) => !fuera(r))}</optgroup>`)
    + (all.some((r) => r.ajeno) ? sel('sMio', 'Salones', op('', 'Toda España', P.sMio) + op('1', 'Solo los míos', P.sMio)) : '')
    + sel('sEst', 'Ficha de Google', [['', 'Todas'], ['con', 'Administradas'], ['lec', 'Solo lectura'], ['falta', 'Les falta la ficha'], ['sinp', 'Conectadas sin permiso'], ['eleg', 'Por elegir'], ['sin', 'Sin ficha en Google']].map(([k, t]) => op(k, t, P.sEst)).join(''))
    + extra
    + `<label>Buscar<input class="input" data-grd="sQ" value="${esc(P.sQ || '')}" placeholder="ID de salón, nombre, ciudad…"></label>`
    + (['sTipo', 'sMarca', 'sAm', 'sFr', 'sZo', ...(all.some((r) => r.ajeno) ? ['sMio'] : []), 'sEst', 'sNota', 'sQ'].some((k) => P[k] && !(k === 'sNota' && P.sVista !== 'lista')) ? '<button class="btn sm ghost" data-gr-limpia>Quitar filtros</button>' : '');
}
export const LIMPIA = ['sTipo', 'sMarca', 'sAm', 'sFr', 'sZo', 'sMio', 'sEst', 'sNota', 'sQ'];

/* ---------- estilo del mapa: tonos cálidos y agua azul, con versión de noche ---------- */
function estilo(noche) {
  const c = noche
    ? { tierra: '#18233a', urbano: '#1c2942', verde: '#1b3340', agua: '#0c1527', rio: '#122039', via: '#2a3a59', via2: '#34486d', borde: '#101a2d', edif: '#203050', front: '#5d73a3', prov: '#33466c', txt: '#c4cfe6', txt2: '#8595b6', halo: '#141e33' }
    : { tierra: '#f8f4ec', urbano: '#f2ece1', verde: '#dbe8d3', agua: '#b9d7e8', rio: '#b9d7e8', via: '#ffffff', via2: '#fbe3b8', borde: '#e3d8c6', edif: '#ebe3d5', front: '#9c8fb0', prov: '#cfc3d3', txt: '#34415c', txt2: '#76809a', halo: '#fffdf8' };
  const src = { source: 'm' }, z = (...p) => ['interpolate', ['exponential', 1.4], ['zoom'], ...p];
  const nombre = ['coalesce', ['get', 'name:es'], ['get', 'name']];
  const via = (id, clases, color, ancho, min, caja) => ({ id, type: 'line', ...src, 'source-layer': 'transportation', minzoom: min, filter: ['match', ['get', 'class'], clases, true, false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': z(...ancho.map((v, i) => (i % 2 && caja ? v + 1.6 : v))) } });
  const lugar = (id, clases, min, max, tam, peso, color, extra = {}) => ({ id, type: 'symbol', ...src, 'source-layer': 'place', minzoom: min, maxzoom: max, filter: ['match', ['get', 'class'], clases, true, false],
    layout: { 'text-field': nombre, 'text-font': [peso], 'text-size': z(...tam), 'text-max-width': 8, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99], ...extra }, paint: { 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } });
  return { version: 8, glyphs: TESELAS.letras, sources: { m: { type: 'vector', url: TESELAS.datos, attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © OpenMapTiles · Datos © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' } }, layers: [
    { id: 'tierra', type: 'background', paint: { 'background-color': c.tierra } },
    { id: 'urbano', type: 'fill', ...src, 'source-layer': 'landuse', filter: ['match', ['get', 'class'], ['residential', 'commercial', 'retail', 'industrial'], true, false], paint: { 'fill-color': c.urbano } },
    { id: 'verde', type: 'fill', ...src, 'source-layer': 'landcover', filter: ['match', ['get', 'class'], ['wood', 'grass'], true, false], paint: { 'fill-color': c.verde, 'fill-opacity': z(4, .35, 12, .75) } },
    { id: 'parque', type: 'fill', ...src, 'source-layer': 'park', paint: { 'fill-color': c.verde, 'fill-opacity': .5 } },
    { id: 'agua', type: 'fill', ...src, 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': c.agua } },
    { id: 'rio', type: 'line', ...src, 'source-layer': 'waterway', minzoom: 8, paint: { 'line-color': c.rio, 'line-width': z(8, .5, 16, 4) } },
    { id: 'edificios', type: 'fill', ...src, 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.edif, 'fill-opacity': z(14, 0, 15, 1) } },
    via('calles-b', ['minor', 'service', 'tertiary'], c.borde, [12, .3, 15, 4, 18, 16], 12.5, true), via('vias-b', ['primary', 'secondary', 'trunk', 'motorway'], c.borde, [8, .4, 13, 3.4, 18, 24], 8, true),
    via('calles', ['minor', 'service', 'tertiary'], c.via, [12, .3, 15, 4, 18, 16], 12.5), via('vias', ['primary', 'secondary'], c.via, [8, .4, 13, 3.4, 18, 24], 9),
    via('autovias', ['motorway', 'trunk'], c.via2, [5, .4, 8, 1, 13, 4, 18, 26], 5),
    { id: 'provincias', type: 'line', ...src, 'source-layer': 'boundary', minzoom: 3, filter: ['all', ['>=', ['get', 'admin_level'], 3], ['<=', ['get', 'admin_level'], 6], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': c.prov, 'line-width': .8, 'line-dasharray': [3, 2] } },
    { id: 'paises', type: 'line', ...src, 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': c.front, 'line-width': z(2, .6, 8, 1.8) } },
    { id: 'n-calles', type: 'symbol', ...src, 'source-layer': 'transportation_name', minzoom: 14, layout: { 'symbol-placement': 'line', 'text-field': nombre, 'text-font': ['Noto Sans Regular'], 'text-size': 11.5 }, paint: { 'text-color': c.txt2, 'text-halo-color': c.halo, 'text-halo-width': 1.3 } },
    lugar('n-barrio', ['suburb', 'neighbourhood', 'quarter'], 11.5, 16, [11, 10.5, 15, 13], 'Noto Sans Regular', c.txt2),
    lugar('n-pueblo', ['town', 'village'], 8.5, 15, [8, 10.5, 14, 15], 'Noto Sans Regular', c.txt),
    lugar('n-ciudad', ['city'], 4.2, 14, [4, 11, 12, 19], 'Noto Sans Bold', c.txt),
    lugar('n-pais', ['country'], 1, 5.5, [1, 10, 5, 15], 'Noto Sans Bold', c.txt2, { 'text-letter-spacing': .06 }),
  ] };
}

function css() {
  if (document.getElementById('gm-css')) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = new URL('vendor/maplibre/maplibre-gl.css?v=6.23.1', import.meta.url).href; document.head.appendChild(l);
  const s = document.createElement('style'); s.id = 'gm-css';
  s.textContent = `
  .gm { display:grid; grid-template-columns:minmax(0,1fr) 300px; grid-template-rows:minmax(0,1fr); gap:12px; height:max(480px, calc(100vh - 235px)); }
  .gm-l { position:relative; border-radius:16px; overflow:hidden; border:1px solid var(--line); box-shadow:var(--shadow); background:#b9d7e8; isolation:isolate; }
  .gm-m { position:absolute !important; inset:0; } .gm-c { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; }
  .gm-ir { position:absolute; left:12px; top:12px; right:64px; display:flex; flex-wrap:wrap; gap:6px; }
  .gm-ir button, .gm-z button { border:0; cursor:pointer; font:inherit; font-size:13px; font-weight:700; color:var(--ink); background:color-mix(in srgb, var(--panel) 92%, transparent); border-radius:999px; padding:8px 14px; box-shadow:0 2px 10px rgba(20,35,70,.16); }
  .gm-ir button:hover, .gm-z button:hover { color:var(--accent); } .gm-z { position:absolute; right:12px; top:12px; display:grid; gap:6px; } .gm-z button { width:42px; height:42px; padding:0; font-size:20px; }
  .gm-tip { position:absolute; pointer-events:none; background:#1b2745; color:#fff; border-radius:10px; padding:6px 11px; font-size:12.5px; font-weight:600; max-width:250px; transform:translate(-50%, calc(-100% - 10px)); box-shadow:0 6px 18px rgba(20,35,70,.3); }
  .gm-f { position:absolute; left:12px; bottom:12px; width:min(330px, calc(100% - 24px)); background:var(--panel); border-radius:16px; padding:14px 16px; box-shadow:0 14px 40px rgba(20,35,70,.28); border-top:4px solid var(--gmc, var(--accent)); }
  .gm-f h3 { margin:0 28px 2px 0; font-size:16px; } .gm-f dl { display:grid; grid-template-columns:auto 1fr; gap:3px 14px; margin:10px 0 12px; font-size:13.5px; } .gm-f dt { color:var(--muted); } .gm-f dd { margin:0; font-weight:600; }
  .gm-f .x { position:absolute; right:8px; top:8px; width:34px; height:34px; border:0; background:none; font-size:20px; cursor:pointer; color:var(--muted); }
  .gm-aviso { position:absolute; left:50%; top:64px; transform:translateX(-50%); background:#1b2745; color:#fff; border-radius:12px; padding:9px 14px; font-size:13.5px; display:flex; gap:12px; align-items:center; width:max-content; max-width:92%; } .gm-aviso button { border:0; border-radius:8px; padding:6px 12px; font:inherit; font-weight:700; cursor:pointer; background:#fff; color:#1b2745; }
  .gm-p { background:var(--panel); border:1px solid var(--line); border-radius:16px; box-shadow:var(--shadow); display:flex; flex-direction:column; overflow:hidden; min-height:0; }
  .gm-r { padding:12px 14px; border-bottom:1px solid var(--line); } .gm-r > b { font-size:28px; font-weight:800; line-height:1; } .gm-r label { display:flex; gap:8px; align-items:center; font-size:12.5px; color:var(--muted); margin:10px 0 6px; white-space:nowrap; } .gm-r select { flex:1; min-width:0; }
  .gm-k { display:grid; grid-template-columns:12px 1fr auto; gap:8px; align-items:center; width:100%; border:0; background:none; font:inherit; font-size:13px; color:inherit; text-align:left; padding:4px; border-radius:7px; cursor:pointer; } .gm-k:hover { background:var(--soft); } .gm-k i { width:12px; height:12px; border-radius:50%; }
  .gm-s { overflow:auto; flex:1; min-height:0; } .gm-s button { display:block; width:100%; text-align:left; border:0; border-bottom:1px solid var(--line); background:none; font:inherit; color:inherit; padding:8px 14px; cursor:pointer; } .gm-s button:hover, .gm-s button.on { background:var(--accent-soft); } .gm-s b { display:block; font-size:13px; } .gm-s span { font-size:12px; color:var(--muted); } .gm-s h4 { margin:0; padding:10px 14px 4px; font-size:12px; color:var(--muted); }
  .gm [hidden] { display:none; } .gm .maplibregl-ctrl-attrib { font-size:11px; background:color-mix(in srgb, var(--panel) 85%, transparent); color:var(--muted); } .gm .maplibregl-ctrl-attrib a { color:var(--muted); }
  @media (max-width:1050px) { .gm { grid-template-columns:minmax(0,1fr); grid-template-rows:auto; height:auto; } .gm-l { height:62vh; min-height:400px; } .gm-p { max-height:440px; } }`;
  document.head.appendChild(s);
}

let lib = null, M = null; // el mapa se crea una vez y se vuelve a colocar al entrar: no se recarga al ir y venir
const cargaLib = () => (lib ||= import('./vendor/maplibre/maplibre-gl.mjs?v=6.23.1').then((m) => { m.setWorkerUrl(new URL('vendor/maplibre/maplibre-gl-worker.mjs?v=6.23.1', import.meta.url).href); return m; }).catch((e) => { lib = null; throw e; }));

/* ---------- pantalla ----------
   el: página ya pintada, con un hueco [data-gr-mapa] y otro de filtros [data-gr-filtros] · abrir(id): ficha en Locations · ficha(id): ficha del salón */
export async function montar(el, all, P, { sb, toast, abrir, ficha }) {
  css();
  const hueco = el.querySelector('[data-gr-mapa]'), zf = el.querySelector('[data-gr-filtros]');
  if (!hueco) return;
  P.mCol ||= 'tipo';
  hueco.innerHTML = `<div class="gm"><div class="gm-l"><div class="gm-ir">${VISTAS.map(([n], i) => `<button data-i="${i}">${n}</button>`).join('')}</div>
      <div class="gm-z"><button data-z="1" aria-label="Acercar">+</button><button data-z="-1" aria-label="Alejar">−</button></div><div class="gm-tip" hidden></div><div class="gm-aviso" hidden></div><div class="gm-f" hidden></div></div>
    <aside class="gm-p"><div class="gm-r"><b></b> <span class="muted"></span><label>Colores por <select class="input">${[['tipo', 'Tipo'], ['marca', 'Marca'], ['am', 'Lo lleva'], ['est', 'Ficha de Google']].map(([k, t]) => `<option value="${k}" ${P.mCol === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label><div class="gm-ley"></div></div><div class="gm-s"></div></aside></div>`;
  const q = (s) => hueco.querySelector(s), caja = q('.gm-l'), tip = q('.gm-tip'), fic = q('.gm-f'), avi = q('.gm-aviso');
  let gl; try { gl = await cargaLib(); } catch { caja.insertAdjacentHTML('beforeend', '<div class="gm-aviso">No se ha podido cargar el mapa. Recarga la página.</div>'); return; }
  if (!hueco.isConnected) return;
  const osc = matchMedia('(prefers-color-scheme: dark)');
  const nuevo = !M;
  if (nuevo) {
    const d = document.createElement('div'); d.className = 'gm-m'; caja.prepend(d);
    try { M = new gl.Map({ container: d, style: estilo(osc.matches), bounds: VISTAS[0][1], fitBoundsOptions: { padding: 40 }, renderWorldCopies: false, minZoom: .6, maxZoom: 18, dragRotate: false, pitchWithRotate: false, attributionControl: false }); }
    catch { M = null; caja.insertAdjacentHTML('beforeend', '<div class="gm-aviso">Este navegador no puede mostrar el mapa.</div>'); return; }
    M.touchZoomRotate.disableRotation(); M.keyboard.disableRotation?.();
    M.addControl(new gl.AttributionControl({ compact: true }), 'bottom-right');
    M.once('load', () => M.getContainer().querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show')); // el crédito queda plegado en la «i»
    osc.addEventListener('change', () => M.setStyle(estilo(osc.matches)));
  } else { M.__quita?.(); caja.prepend(M.getContainer()); M.resize(); }
  const cv = document.createElement('canvas'); cv.className = 'gm-c'; M.getContainer().after(cv);
  const cx = cv.getContext('2d'); let W = 0, H = 0, dpr = 1, grupos = [], sel = null, situa = null, col = {}, t = 0, raf = 0;
  const ley = () => { const f = VAL[P.mCol], c = new Map(); all.forEach((r) => c.set(f(r), (c.get(f(r)) || 0) + 1));
    const o = P.mCol === 'tipo' ? ['Propio', 'Franquicia'] : [...c].sort((a, b) => b[1] - a[1]).map((x) => x[0]); col = Object.fromEntries(o.map((v, i) => [v, PALETA[i % PALETA.length]])); return o; };
  const vis = () => all.filter((r) => pasa(r, P));
  const pinta = () => { raf ||= requestAnimationFrame(dibuja); };
  function mide() { const r = caja.getBoundingClientRect(); if (!r.width) return; W = r.width; H = r.height; dpr = Math.min(2, devicePixelRatio || 1); cv.width = W * dpr; cv.height = H * dpr; M.resize(); pinta(); }
  function chincheta(x, y, c, grande, aprox) {
    const r = grande ? 12 : 9; cx.save(); cx.shadowColor = 'rgba(20,35,70,.35)'; cx.shadowBlur = 7; cx.shadowOffsetY = 2 * dpr;
    cx.beginPath(); cx.arc(x, y - r * 1.75, r, Math.PI * .83, Math.PI * .17); cx.quadraticCurveTo(x + r * .35, y - r * .55, x, y); cx.quadraticCurveTo(x - r * .35, y - r * .55, x + r * Math.cos(Math.PI * .83), y - r * 1.75 + r * Math.sin(Math.PI * .83)); cx.closePath();
    cx.fillStyle = c; cx.fill(); cx.restore(); cx.lineWidth = 1.6; cx.strokeStyle = '#fff'; cx.stroke();
    cx.beginPath(); cx.arc(x, y - r * 1.75, r * .4, 0, 7); if (aprox) { cx.lineWidth = 1.8; cx.stroke(); } else { cx.fillStyle = '#fff'; cx.fill(); }
  }
  function dibuja() {
    raf = 0; if (!cv.isConnected || !W) return;
    const F = vis(), dentroV = [], g = [], zoom = M.getZoom();
    for (const r of F) if (r.pos) { const p = M.project([r.pos.lng, r.pos.lat]); if (p.x > -30 && p.y > -10 && p.x < W + 30 && p.y < H + 40) dentroV.push({ r, x: p.x, y: p.y }); }
    const junta = zoom > 16.5 ? 14 : 42; // al acercarse, los grupos se abren
    for (const p of dentroV) { let b = null, bd = junta * junta; for (const k of g) { const d = (k.x - p.x) ** 2 + (k.y - p.y) ** 2; if (d < bd) { bd = d; b = k; } } if (b) { b.m.push(p.r); b.x += (p.x - b.x) / b.m.length; b.y += (p.y - b.y) / b.m.length; } else g.push({ x: p.x, y: p.y, m: [p.r] }); }
    grupos = g.sort((a, b) => a.m.length - b.m.length || a.y - b.y);
    const f = VAL[P.mCol]; cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, W, H); cx.textAlign = 'center';
    for (const k of grupos) {
      const n = k.m.length;
      if (n === 1) { const r = k.m[0]; k.r = 11; k.cy = k.y - 16; chincheta(k.x, k.y, col[f(r)], sel === r.id, r.pos.origen === 'ciudad');
        if (zoom > 12.5) { cx.font = '700 12px Manrope, system-ui, sans-serif'; cx.lineWidth = 4; cx.lineJoin = 'round'; cx.strokeStyle = osc.matches ? '#141e33' : '#fffdf8'; cx.strokeText(r.nombre, k.x, k.y + 14); cx.fillStyle = osc.matches ? '#e7ebf3' : '#1b2745'; cx.fillText(r.nombre, k.x, k.y + 14); } continue; }
      const R = k.r = 16 + Math.min(17, Math.sqrt(n) * 1.8); k.cy = k.y;
      cx.save(); cx.shadowColor = 'rgba(20,35,70,.35)'; cx.shadowBlur = 12; cx.shadowOffsetY = 3 * dpr; cx.beginPath(); cx.arc(k.x, k.y, R + 2.5, 0, 7); cx.fillStyle = '#fff'; cx.fill(); cx.restore();
      const c = new Map(); k.m.forEach((r) => c.set(f(r), (c.get(f(r)) || 0) + 1)); let a = -Math.PI / 2;
      for (const v of Object.keys(col)) if (c.has(v)) { const b = a + c.get(v) / n * Math.PI * 2; cx.beginPath(); cx.arc(k.x, k.y, R - 2.5, a, b); cx.lineWidth = 5; cx.strokeStyle = col[v]; cx.stroke(); a = b; }
      const gr = cx.createLinearGradient(k.x, k.y - R, k.x, k.y + R); gr.addColorStop(0, '#2b3c69'); gr.addColorStop(1, '#1a2546'); cx.beginPath(); cx.arc(k.x, k.y, R - 6.5, 0, 7); cx.fillStyle = gr; cx.fill();
      cx.fillStyle = '#fff'; cx.font = `800 ${n > 99 ? 14 : 13}px Manrope, system-ui, sans-serif`; cx.fillText(n, k.x, k.y + 4.7);
    }
    clearTimeout(t); t = setTimeout(() => panel(F, dentroV.map((p) => p.r)), 90);
  }
  function panel(F, D) {
    if (!cv.isConnected) return;
    const sinPos = F.filter((r) => !r.pos), f = VAL[P.mCol], c = new Map(); D.forEach((r) => c.set(f(r), (c.get(f(r)) || 0) + 1));
    q('.gm-r > b').textContent = nf(D.length); q('.gm-r > span').textContent = D.length === F.length ? 'salones en el mapa' : `en pantalla, de ${nf(F.length)}`;
    q('.gm-ley').innerHTML = Object.keys(col).filter((v) => c.has(v)).map((v) => `<button class="gm-k" data-v="${esc(v)}" title="Ver solo ${esc(v)}"><i style="background:${col[v]}"></i><span>${esc(v)}</span><b>${nf(c.get(v))}</b></button>`).join('');
    q('.gm-ley').querySelectorAll('button').forEach((b) => b.onclick = () => { const r = all.find((x) => f(x) === b.dataset.v), k = { tipo: 'sTipo', marca: 'sMarca', am: 'sAm', est: 'sEst' }[P.mCol], v = r?.[P.mCol]; if (b.dataset.v === AJENO || !v) return; P[k] = P[k] === v ? '' : v; cambia(false); });
    const li = (r) => `<button data-s="${r.id}" class="${sel === r.id ? 'on' : ''}"><b>${esc(r.nombre)}</b><span>${esc([r.marca, r.ciudad].filter(Boolean).join(' · '))}</span></button>`;
    q('.gm-s').innerHTML = (D.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map(li).join('') + (sinPos.length ? `<h4>Sin situar todavía (${nf(sinPos.length)})</h4>${sinPos.map(li).join('')}` : '')) || '<h4>Ningún salón en esta zona con estos filtros.</h4>';
    q('.gm-s').querySelectorAll('button').forEach((b) => b.onclick = () => elige(+b.dataset.s, true));
  }
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const vuela = (b, max = 15, ya) => M.fitBounds(b, { padding: { top: 70, bottom: 40, left: 40, right: 40 }, maxZoom: max, duration: ya || quieto ? 0 : 900 });
  const limites = (F) => { const x = F.map((r) => r.pos.lng), y = F.map((r) => r.pos.lat); return [[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]]; };
  function encuadra(ya) { const F = vis().filter((r) => r.pos); if (!F.length) return; if (F.length === all.filter((r) => r.pos).length && F.some((r) => r.zona && r.pais === 'España') && F.length > 60) return vuela(VISTAS[0][1], 15, ya); vuela(limites(F), 13, ya); }
  function elige(id, ir) {
    const r = all.find((x) => x.id === id); if (!r) return; sel = id;
    if (ir && r.pos) M.flyTo({ center: [r.pos.lng, r.pos.lat], zoom: Math.max(M.getZoom(), r.pos.origen === 'ciudad' ? 12.6 : 15), duration: quieto ? 0 : 1100 });
    fic.style.setProperty('--gmc', col[VAL[P.mCol](r)]);
    fic.innerHTML = `<button class="x" aria-label="Cerrar">×</button><h3>${esc(r.nombre)}</h3><div class="muted" style="font-size:12.5px">${esc([r.dni, r.ciudad].filter(Boolean).join(' · '))}</div>
      <dl><dt>Tipo</dt><dd>${VAL.tipo(r)}</dd><dt>Marca</dt><dd>${esc(r.marca)}</dd>${r.ajeno ? '' : `<dt>Lo lleva</dt><dd>${esc(r.am || 'Sin asignar')}</dd>`}${r.fr ? `<dt>Franquiciado</dt><dd>${esc(r.fr)}</dd>` : ''}${!r.pos ? '<dt>Ubicación</dt><dd>Sin situar</dd>' : r.pos.origen === 'ciudad' ? '<dt>Ubicación</dt><dd>Aproximada, por ciudad</dd>' : ''}</dl>
      ${r.ajeno ? '<div class="muted" style="font-size:12.5px">Lo lleva otro área manager. Su ficha solo la abre quien lo tiene asignado.</div>' : `<div class="gr-row" style="gap:6px">${r.fuera ? '' : '<button class="btn sm primary" data-a="abrir">Abrir en Locations</button>'}<button class="btn sm" data-a="ficha">Ficha del salón</button><button class="btn sm ghost" data-a="situar">${r.pos ? 'Corregir ubicación' : 'Situar en el mapa'}</button></div>`}`;
    fic.hidden = false; fic.querySelector('.x').onclick = cierra;
    if (r.ajeno) return pinta();
    fic.querySelector('[data-a=abrir]')?.addEventListener('click', () => abrir(id)); fic.querySelector('[data-a=ficha]').onclick = () => ficha(id);
    fic.querySelector('[data-a=situar]').onclick = () => { situa = r; fic.hidden = true; avi.innerHTML = `<span>Acércate y pulsa el sitio exacto de <b>${esc(r.nombre)}</b></span><button>Cancelar</button>`; avi.hidden = false; avi.querySelector('button').onclick = () => { situa = null; avi.hidden = true; }; M.getCanvas().style.cursor = 'crosshair'; };
    pinta();
  }
  const cierra = () => { sel = null; fic.hidden = true; pinta(); };
  const da = (p) => grupos.slice().reverse().find((k) => (k.x - p.x) ** 2 + (k.cy - p.y) ** 2 < (k.r + 5) ** 2);
  const alMover = (e) => { if (situa) return; const k = da(e.point); M.getCanvas().style.cursor = k ? 'pointer' : ''; tip.hidden = !k; if (k) { tip.style.left = Math.max(115, Math.min(W - 115, k.x)) + 'px'; tip.style.top = Math.max(60, k.cy - k.r) + 'px'; tip.textContent = k.m.length > 1 ? `${nf(k.m.length)} salones. Pulsa para abrir el grupo.` : `${k.m[0].nombre} · ${k.m[0].marca}`; } };
  const alPulsar = async (e) => {
    if (situa) {
      const r = situa, { lng, lat } = e.lngLat.wrap(); situa = null; avi.hidden = true; M.getCanvas().style.cursor = '';
      const { error } = await sb.rpc('local_situar', { p_local: r.id, p_lat: lat, p_lng: lng });
      if (error) return toast(error.message);
      r.pos = { lat, lng, origen: 'manual' }; toast('Ubicación guardada: ' + r.nombre); return elige(r.id);
    }
    const k = da(e.point); if (!k) return cierra(); tip.hidden = true;
    if (k.m.length === 1) return elige(k.m[0].id);
    const b = limites(k.m); if (Math.max(b[1][0] - b[0][0], b[1][1] - b[0][1]) < 1e-5) { M.easeTo({ center: b[0], zoom: 17 }); q('.gm-s').scrollTop = 0; } else vuela(b, Math.max(M.getZoom() + 2, 14));
  };
  const alSalir = () => { tip.hidden = true; }, alGirar = () => { tip.hidden = true; pinta(); };
  M.on('move', alGirar); M.on('mousemove', alMover); M.on('mouseout', alSalir); M.on('click', alPulsar);
  const ro = new ResizeObserver(mide); ro.observe(caja);
  M.__quita = () => { M.off('move', alGirar); M.off('mousemove', alMover); M.off('mouseout', alSalir); M.off('click', alPulsar); ro.disconnect(); cv.remove(); M.getCanvas().style.cursor = ''; };
  // filtros: cambian el mapa sin volver a cargar la página
  let espera = 0;
  function filtros() {
    if (!zf) return; zf.innerHTML = filtrosHtml(all, P);
    zf.querySelectorAll('select[data-grd]').forEach((s) => s.onchange = () => { P[s.dataset.grd] = s.value; cambia(true); });
    const b = zf.querySelector('input[data-grd]'); if (b) b.oninput = () => { P.sQ = b.value; cierra(); clearTimeout(espera); espera = setTimeout(() => encuadra(), 450); };
    zf.querySelector('[data-gr-limpia]')?.addEventListener('click', () => { LIMPIA.forEach((k) => { P[k] = ''; }); cambia(true); });
  }
  function cambia(mover) { filtros(); cierra(); if (mover) encuadra(); }
  q('.gm-r select').onchange = (e) => { P.mCol = e.target.value; ley(); pinta(); };
  hueco.querySelectorAll('.gm-ir button').forEach((b) => b.onclick = () => vuela(VISTAS[b.dataset.i][1]));
  hueco.querySelectorAll('.gm-z button').forEach((b) => b.onclick = () => M.zoomTo(M.getZoom() + +b.dataset.z, { duration: 250 }));
  filtros(); ley(); mide(); if (nuevo) encuadra(true);
}
