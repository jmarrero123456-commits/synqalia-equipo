/* Synqalia · ordenar cualquier tabla pulsando su cabecera
   Regla de diseño: toda tabla se ordena por cualquier columna, de mayor a menor y al revés.
   Un solo componente para toda la app: escucha los clics en <th> de cualquier tabla y reordena sus filas
   leyendo el contenido de cada celda (importes, porcentajes, fechas, «Hace N días», textos, ID de salón…).
   - Las tablas que ya ordenan por su cuenta (th[data-sort]) se respetan.
   - Para excluir una tabla: <table data-nosort>. Para dar el valor de una celda: <td data-v="123">.
   - El orden elegido se recuerda mientras no se cambie de pantalla y se vuelve a aplicar si la tabla se redibuja. */

const MEM = new Map();             // clave de tabla → { col, dir }
let instalado = false;

const limpio = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
function valor(td) {
  if (!td) return { n: null, t: '' };
  if (td.dataset.v != null) { const n = Number(td.dataset.v); return isNaN(n) ? { n: null, t: td.dataset.v.toLowerCase() } : { n, t: '' }; }
  const inp = td.querySelector('input:not([type=checkbox]), select');
  let s = limpio(inp ? (inp.tagName === 'SELECT' ? inp.options[inp.selectedIndex]?.text : inp.value || inp.placeholder) : td.textContent);
  if (!s || /^[—–-]$/.test(s)) return { n: null, t: '' };
  // fechas dd/mm/aaaa o aaaa-mm-dd
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) return { n: Date.UTC(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]), t: '' };
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return { n: Date.UTC(+m[1], +m[2] - 1, +m[3]), t: '' };
  // «Hoy», «Ayer», «Hace 12 días» (más reciente = mayor)
  if (/^hoy\b/i.test(s)) return { n: 0, t: '' };
  if (/^ayer\b/i.test(s)) return { n: -1, t: '' };
  m = s.match(/^hace (\d+) d[ií]as?/i); if (m) return { n: -+m[1], t: '' };
  // números: 1.234,56 € · -12% · +3 · 1,2 M€ · 45 K€
  // flechas de variación: «↑ 3,2 %» suma, «↓ 4,4 %» resta
  let sgn = 1; const fl = s.match(/^([↑↓▲▼])\s*/); if (fl) { if (fl[1] === '↓' || fl[1] === '▼') sgn = -1; s = s.slice(fl[0].length); }
  m = s.match(/^([+\-−]?)\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s*(%|€|m€|k€|m|k|pp|pt)?/i);
  if (m && (s.length < 24 || /[€%]/.test(s.slice(0, 20)))) {
    let n = +(m[2].replace(/\./g, '') + (m[3] ? '.' + m[3] : ''));
    const u = (m[4] || '').toLowerCase(); if (u[0] === 'm') n *= 1e6; else if (u[0] === 'k') n *= 1e3;
    if (m[1] === '-' || m[1] === '−') n = -n;
    n *= sgn;
    return { n, t: '' };
  }
  return { n: null, t: s.toLowerCase() };
}
function cmp(a, b) {
  if (a.n != null && b.n != null) return a.n - b.n;
  if (a.n != null) return 1; if (b.n != null) return -1;      // los números por encima de los textos al ir de mayor a menor
  return a.t.localeCompare(b.t, 'es', { numeric: true });
}
function cabeceras(table) { const tr = table.tHead?.rows[table.tHead.rows.length - 1]; return tr ? [...tr.cells] : []; }
function clave(table) { return location.hash + '|' + cabeceras(table).map((th) => limpio(th.textContent.replace(/[▲▼]/g, ''))).join('|'); }
function indice(th) { let i = 0; for (const c of th.parentElement.cells) { if (c === th) return i; i += c.colSpan || 1; } return -1; }
function celda(tr, col) { let i = 0; for (const c of tr.cells) { if (i === col) return c; i += c.colSpan || 1; if (i > col) return null; } return null; }

function aplicar(table, col, dir) {
  const tb = table.tBodies[0]; if (!tb) return;
  const filas = [...tb.rows];
  if (filas.length < 2 || filas.some((r) => r.cells.length === 1 && (r.cells[0].colSpan || 1) > 1 && filas.length < 3)) return;
  const v = new Map(filas.map((r) => [r, valor(celda(r, col))]));
  const vacio = (x) => x.n == null && !x.t;
  filas.sort((a, b) => { const A = v.get(a), B = v.get(b); if (vacio(A) !== vacio(B)) return vacio(A) ? 1 : -1; const r = cmp(A, B); return dir === 'asc' ? r : -r; });   // las vacías siempre al final
  const frag = document.createDocumentFragment(); filas.forEach((r) => frag.appendChild(r)); tb.appendChild(frag);
  for (const th of cabeceras(table)) { th.removeAttribute('aria-sort'); th.querySelector('.ord-f')?.remove(); }
  const th = cabeceras(table).find((x) => indice(x) === col);
  if (th) { th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending'); th.insertAdjacentHTML('beforeend', `<span class="ord-f">${dir === 'asc' ? ' ▲' : ' ▼'}</span>`); }
}
// fuera: tablas que ya ordenan solas (th[data-sort]) y los tableros, que tienen su propio orden por grupo
const ordenable = (table) => table && !table.hasAttribute('data-nosort') && table.tHead && table.tBodies[0] && !table.querySelector('thead th[data-sort], thead .nsort, thead [data-colh], thead .scols');

export function instalar() {
  if (instalado) return; instalado = true;
  const st = document.createElement('style');
  st.textContent = `table.ord-ok > thead th { cursor:pointer; user-select:none; }
    table.ord-ok > thead th:hover { color:var(--ink, #111); }
    .ord-f { font-size:.9em; }`;
  document.head.appendChild(st);
  document.addEventListener('click', (e) => {
    const th = e.target.closest('thead th'); if (!th || th.dataset.sort != null || e.target.closest('input,select,button,a')) return;
    const table = th.closest('table'); if (!ordenable(table)) return;
    const col = indice(th); const k = clave(table); const prev = MEM.get(k);
    // primer clic: de mayor a menor en números y de la A a la Z en textos; el segundo, al revés
    const numerica = [...table.tBodies[0].rows].slice(0, 20).some((r) => valor(celda(r, col)).n != null);
    const dir = prev?.col === col ? (prev.dir === 'asc' ? 'desc' : 'asc') : numerica ? 'desc' : 'asc';
    MEM.set(k, { col, dir }); aplicar(table, col, dir);
  });
  // si la pantalla redibuja la tabla, se vuelve a aplicar el último orden elegido
  let t = null;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => {
    for (const table of document.querySelectorAll('table')) { if (!ordenable(table)) continue; table.classList.add('ord-ok'); const m = MEM.get(clave(table)); if (m && !cabeceras(table).some((th) => th.hasAttribute('aria-sort'))) aplicar(table, m.col, m.dir); }
  }, 30); }).observe(document.body, { childList: true, subtree: true });
}
