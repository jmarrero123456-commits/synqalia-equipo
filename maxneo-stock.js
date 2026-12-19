// Lectura del Excel de stock de Maxneo (informe 190 «Informe Jaime · Stock y movimientos día anterior").
// Módulo puro (sin dependencias): recibe cada hoja como filas (array de arrays, como XLSX.utils.sheet_to_json(header:1))
// y devuelve { items, movs, fecha } listos para stock_cargar(). Lo usan la pantalla (subida a mano) y el lector del correo.
// IMPORTANTE: la copia de la raíz (/maxneo-stock.js) la sirve la web; si cambias este archivo, cópialo allí (cp).

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Cabeceras de Maxneo (sin acentos ni mayúsculas) → campo.
const COLS_STOCK = {
  'almacen': 'almacen', 'producto': 'producto', 'cantidad actual': 'cantidad', 'precio medio ponderado': 'pmp',
  'valor en stock': 'valor', 'precio de coste': 'coste', 'stock minimo (override almacen)': 'minimo', 'stock minimo': 'minimo',
  'stock maximo (override almacen)': 'maximo', 'stock maximo': 'maximo', 'fecha del ultimo movimiento': 'ult_mov',
  'fecha de la ultima venta o consumo': 'ult_venta',
};
const COLS_MOV = {
  'id': 'mx_id', 'almacen': 'almacen', 'producto': 'producto', 'tipo de movimiento': 'tipo', 'documento origen': 'documento',
  'usuario': 'usuario', 'cantidad movida': 'cantidad', 'stock antes del movimiento': 'stock_antes',
  'stock despues del movimiento': 'stock_despues', 'coste unitario': 'coste_unit', 'coste total del movimiento': 'coste_total',
  'fecha de creacion': 'fecha', 'fecha': 'fecha',
};

export function almacenLimpio(s) {
  return String(s ?? '').replace(/^\s*almac[eé]n\s*[·:\-]\s*/i, '').trim();
}

export function numero(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = String(v).replace(/[€\s\u00a0]/g, '');
  if (/,\d{1,4}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');   // 1.234,56
  else s = s.replace(/,/g, '');                                           // 1,234.56
  const n = parseFloat(s);
  return isFinite(n) ? n : null;
}

// Fecha y hora → ISO (acepta Date, número de serie de Excel, «18/12/2026 20:15», «2026-12-18 20:15:00»).
export function fechaHora(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return isNaN(v) ? null : v.toISOString();
  if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 86400000)); return isNaN(d) ? null : d.toISOString().replace('Z', ''); }
  const s = String(v).trim();
  let m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${(m[4] || '0').padStart(2, '0')}:${m[5] || '00'}:${m[6] || '00'}`;
  m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4] || '00'}:${m[5] || '00'}:${m[6] || '00'}`;
  return null;
}
const soloFecha = (v) => { const x = fechaHora(v); return x ? x.slice(0, 10) : null; };

// Busca en las primeras filas la de cabeceras que tiene las columnas pedidas; devuelve {fila, mapa índice→campo}.
function cabecera(filas, cols, obligatorias) {
  for (let i = 0; i < Math.min(filas.length, 15); i++) {
    const r = filas[i] || [];
    const mapa = {}, campos = new Set();
    r.forEach((c, j) => { const k = cols[norm(c)]; if (k && !campos.has(k)) { mapa[j] = k; campos.add(k); } });
    if (obligatorias.every((o) => campos.has(o))) return { fila: i, mapa };
  }
  return null;
}

function leerFilas(filas, h, conv) {
  const out = [];
  for (let i = h.fila + 1; i < filas.length; i++) {
    const r = filas[i]; if (!r || !r.some((x) => x != null && x !== '')) continue;
    const o = {};
    for (const [j, k] of Object.entries(h.mapa)) o[k] = r[j];
    const x = conv(o); if (x) out.push(x);
  }
  return out;
}

// hojas: [{ nombre, filas }]. Devuelve { items, movs, fecha (AAAA-MM-DD del dato), avisos }.
export function leerStockMaxneo(hojas) {
  const items = [], movs = [], avisos = [];
  for (const h of hojas) {
    const filas = h.filas || [];
    const hm = cabecera(filas, COLS_MOV, ['tipo', 'almacen', 'cantidad']);
    if (hm) {
      leerFilas(filas, hm, (o) => {
        const almacen = almacenLimpio(o.almacen), fecha = fechaHora(o.fecha);
        if (!almacen || !fecha) return null;
        return {
          mx_id: String(o.mx_id ?? `${almacen}|${o.producto}|${fecha}|${o.cantidad}`), fecha, almacen, producto: o.producto ?? null,
          tipo: String(o.tipo ?? '').trim(), documento: o.documento ?? null, usuario: o.usuario ?? null,
          cantidad: numero(o.cantidad), stock_antes: numero(o.stock_antes), stock_despues: numero(o.stock_despues),
          coste_unit: numero(o.coste_unit), coste_total: numero(o.coste_total),
        };
      }).forEach((x) => movs.push(x));
      continue;
    }
    const hs = cabecera(filas, COLS_STOCK, ['almacen', 'producto', 'cantidad']);
    if (hs) {
      leerFilas(filas, hs, (o) => {
        const almacen = almacenLimpio(o.almacen), producto = String(o.producto ?? '').trim();
        if (!almacen || !producto) return null;
        return {
          almacen, producto, cantidad: numero(o.cantidad) ?? 0, pmp: numero(o.pmp), valor: numero(o.valor), coste: numero(o.coste),
          minimo: numero(o.minimo), maximo: numero(o.maximo), ult_mov: soloFecha(o.ult_mov), ult_venta: soloFecha(o.ult_venta),
        };
      }).forEach((x) => items.push(x));
      continue;
    }
    avisos.push(`Hoja «${h.nombre}» sin columnas de stock ni de movimientos`);
  }
  // El mismo producto en el mismo almacén puede salir dos veces (variantes): se suman.
  const k = new Map();
  for (const it of items) {
    const key = it.almacen + '\u0001' + it.producto, a = k.get(key);
    if (!a) k.set(key, { ...it });
    else { a.cantidad += it.cantidad; a.valor = (a.valor ?? 0) + (it.valor ?? 0); if (it.ult_mov > (a.ult_mov || '')) a.ult_mov = it.ult_mov; if (it.ult_venta > (a.ult_venta || '')) a.ult_venta = it.ult_venta; }
  }
  const dias = movs.map((m) => m.fecha.slice(0, 10)).sort();
  return { items: [...k.values()], movs, fecha: dias.length ? dias[dias.length - 1] : null, avisos };
}
