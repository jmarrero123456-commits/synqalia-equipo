/* Excel de variables para la asesoría (formato A3 «importación de conceptos»), sociedad por sociedad (22/12/2026).
   Una hoja por archivo, idéntica a la que RRHH manda hoy: A1 = clave A3 (prefijo + fecha DDMMAAAA + sufijo del centro),
   cabecera EMPRESA / SELECCIÓN / FECHA, fila 8 «NNN - literal» y una fila por trabajador (código A3 y nombre).
   Synqalia rellena la comisión de servicios, la de producto y el Total 2; los demás conceptos (festivos, primas,
   gratificaciones…) se copian del archivo de RRHH del mes mientras Synqalia no los calcule.
   Con el .zip va «Comparación», trabajador a trabajador y concepto a concepto, frente al archivo de RRHH. */

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const SERV = ['060', '035', '102'];          // comisión de servicios según el juego de conceptos de la sociedad
const PROD = ['066', '313', '103'];          // comisión de producto
const r2 = (x) => Math.round((+x || 0) * 100) / 100;

async function xlsxLib() {
  if (window.XLSX) return window.XLSX;
  await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar el módulo de Excel')); document.head.appendChild(s); });
  return window.XLSX;
}

// Día 30 del mes de la nómina (último día si el mes es más corto), como en los archivos de RRHH.
function fechaNomina(mes) {
  const y = +mes.slice(0, 4), m = +mes.slice(5, 7);
  const d = Math.min(30, new Date(y, m, 0).getDate());
  return { dd: String(d).padStart(2, '0') + String(m).padStart(2, '0') + y, lit: `${d} de ${MESES[m - 1]} de ${y}`, corto: String(m) + y };
}

// Dónde va la comisión de Synqalia en cada juego de conceptos.
export function destinos(conceptos) {
  const cods = conceptos.map((c) => c.codigo);
  const serv = SERV.find((c) => cods.includes(c));
  // JLD y THP Claudio Coello / La Gavia (juego con 042): desde jun-26 todo va en 035.
  const prod = cods.includes('042') ? serv : PROD.find((c) => cods.includes(c));
  return { serv, prod, t2: cods.includes('245') ? '245' : null };
}

/* filas: las de la prenómina ({ t, vr, r, sis, empresa }); plantillas de la sociedad; VAR del mes.
   Devuelve { archivos: [{ p, filas: [{codigo, nombre, imp:{}, syn:{}, rr:{}}] }], sinCodigo: [...] } */
export function prepararSociedad(cif, filas, plantillas, VAR, mes) {
  const pls = plantillas.filter((p) => p.empresa_cif === cif);
  const porArchivo = new Map(pls.map((p) => [p.nombre_archivo, { p, filas: [] }]));
  const varMes = VAR.filter((v) => v.mes === mes && v.empresa_cif === cif);
  // Salón habitual de cada archivo (para colocar a quien no sale en el archivo de RRHH).
  const localArchivo = new Map();
  for (const f of filas) for (const v of f.vr || []) if (v.empresa_cif === cif && f.t.local_id) {
    const k = f.t.local_id; const m = localArchivo.get(k) || new Map(); m.set(v.nombre_archivo, (m.get(v.nombre_archivo) || 0) + 1); localArchivo.set(k, m);
  }
  const sinCodigo = [];
  for (const f of filas) {
    if ((f.empresa || '') !== cif) continue;
    const vr = (f.vr || []).filter((v) => v.empresa_cif === cif);
    const codigo = vr[0]?.codigo_a3 ?? f.t.codigos_a3?.[cif];
    const hayCalc = f.r && (f.r.total || 0) > 0;
    if (!vr.length && !hayCalc) continue;
    if (codigo == null) { sinCodigo.push(f); continue; }
    let arch = vr[0]?.nombre_archivo;
    if (!arch) arch = pls.length === 1 ? pls[0].nombre_archivo : [...(localArchivo.get(f.t.local_id) || new Map())].sort((a, b) => b[1] - a[1])[0]?.[0];
    const A = porArchivo.get(arch);
    if (!A) { sinCodigo.push(f); continue; }
    const dst = destinos(A.p.conceptos);
    const syn = {};
    if (f.r) {
      const t2 = dst.t2 && f.sis?.params?.total2?.length ? total2(f.sis.params, f.c) : 0;
      const sv = r2(f.r.servicios + f.r.bono - t2);
      const add = (k, v) => { if (k && v) syn[k] = r2((syn[k] || 0) + v); };
      add(dst.serv, sv); add(dst.prod, f.r.productos); add(dst.t2 || dst.serv, t2);
    }
    const rr = {}; vr.forEach((v) => { rr[v.concepto] = r2((rr[v.concepto] || 0) + +v.importe); });
    const calc = new Set([dst.serv, dst.prod, dst.t2].filter(Boolean));
    const imp = {};
    for (const k of A.p.conceptos.map((c) => c.codigo)) {
      const v = calc.has(k) ? (syn[k] || 0) : (rr[k] || 0);
      if (v) imp[k] = v;
    }
    A.filas.push({ codigo, nombre: vr[0]?.nombre_a3 || f.t.nombre, imp, syn, rr, calc, t: f.t, pendiente: !f.r });
  }
  for (const A of porArchivo.values()) A.filas.sort((a, b) => a.codigo - b.codigo);
  return { archivos: [...porArchivo.values()].filter((A) => A.filas.length), sinCodigo, fecha: fechaNomina(mes) };
}

function total2(p, c) {
  let t2 = 0; const ft = p.factor_tramos == null ? 1 : +p.factor_tramos || 0;
  for (const z of p.total2 || []) if ((+c.servicios + +c.productos) * ft >= +z.desde) t2 = +z.importe;
  return t2;
}

function hojaA3(X, A, fecha) {
  const p = A.p, conc = p.conceptos;
  const aoa = [];
  aoa[0] = [p.a1_prefijo + fecha.dd + p.a1_sufijo];
  aoa[1] = [null, null, 'EMPRESA:', p.empresa_codigo, p.empresa_nombre];
  aoa[2] = [null, null, 'SELECCIÓN:', null, p.seleccion || 'Todos los trabajadores'];
  aoa[3] = [];
  aoa[4] = [null, null, 'FECHA:', fecha.lit];
  aoa[5] = [];
  aoa[6] = [null, 'Trabajadores'];
  aoa[7] = [null, 'Código', 'Nombre', ...conc.map((c) => c.literal)];
  A.filas.forEach((f) => aoa.push([null, f.codigo, f.nombre, ...conc.map((c) => f.imp[c.codigo] ?? null)]));
  const ws = X.utils.aoa_to_sheet(aoa);
  for (let r = 8; r < aoa.length; r++) for (let c = 3; c < 3 + conc.length; c++) {
    const ref = X.utils.encode_cell({ r, c });
    if (ws[ref]) ws[ref].z = '#,##0.00';
  }
  ws['!merges'] = [{ s: { r: 6, c: 1 }, e: { r: 6, c: 2 } }];
  const an = p.anchos || {};
  ws['!cols'] = [{ wch: an.A ?? 2.14 }, { wch: an.B ?? 8.43 }, { wch: an.C ?? 43.57 }, ...conc.map(() => ({ wch: an.D ?? 18.57 }))];
  // Sin proteger: RRHH tiene que poder tocar importes antes de mandarlo (la protección la pone A3 en su plantilla).
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, 'Conceptos');
  wb.Workbook = { Names: [
    ['CodEmpresa', '$D$2'], ['NomEmpresa', '$E$2'], ['CodSeleccion', '$D$3'], ['NomSeleccion', '$E$3'], ['LitSeleccion', '$C$3'],
    ['LitFecha', '$D$5'], ['CodTrabajador1', '$B$9'], ['NomTrabajador1', '$C$9'], ['Concepto1', '$D$8']].map(([Name, ref]) => ({ Name, Ref: 'Conceptos!' + ref })) };
  return wb;
}

function hojaComparacion(X, S, socNombre) {
  const filas = [['Archivo', 'Código A3', 'Trabajador', 'Concepto', 'Synqalia', 'RRHH', 'Diferencia', 'Nota']];
  for (const A of S.archivos) for (const f of A.filas) {
    const cods = [...new Set([...Object.keys(f.syn), ...Object.keys(f.rr)])].filter((k) => f.calc.has(k)).sort();
    for (const k of cods) {
      const s = f.syn[k] || 0, r = f.rr[k] || 0;
      filas.push([A.p.nombre_archivo, f.codigo, f.nombre, (A.p.conceptos.find((c) => c.codigo === k) || {}).literal || k, f.pendiente ? null : s, r, f.pendiente ? null : r2(s - r),
        f.pendiente ? 'Sin cálculo en Synqalia (sistema pendiente o sin ventas)' : Math.abs(s - r) <= 1 ? 'Coincide' : 'Diferencia']);
    }
  }
  for (const f of S.sinCodigo) filas.push(['—', null, f.t.nombre, 'Comisión total', r2(f.r?.total || 0), null, null, 'Sin código A3 en esta sociedad: falta en el archivo de RRHH (¿alta o cambio de sociedad?)']);
  const ws = X.utils.aoa_to_sheet(filas);
  ws['!cols'] = [{ wch: 26 }, { wch: 10 }, { wch: 38 }, { wch: 22 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 60 }];
  ws['!autofilter'] = { ref: `A1:H${filas.length}` };
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Comparación'); wb.Props = { Title: 'Comparación ' + socNombre };
  return { wb, n: filas.length - 1 };
}

// .zip sin comprimir con los nombres en UTF-8 (bit 11), para que Windows enseñe bien la ñ y los acentos.
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u) { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function zipUtf8(archivos) {
  const enc = new TextEncoder(), partes = [], central = []; let off = 0;
  const d = new Date(), hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dia = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const { nombre, datos } of archivos) {
    const n = enc.encode(nombre), crc = crc32(datos);
    const h = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, hora, 2], [12, dia, 2], [14, crc, 4], [18, datos.length, 4], [22, datos.length, 4], [26, n.length, 2], [28, 0, 2]].forEach(([o, v, l]) => l === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
    const c = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, hora, 2], [14, dia, 2], [16, crc, 4], [20, datos.length, 4], [24, datos.length, 4], [28, n.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]].forEach(([o, v, l]) => l === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true));
    partes.push(new Uint8Array(h.buffer), n, datos); central.push(new Uint8Array(c.buffer), n);
    off += 30 + n.length + datos.length;
  }
  const tam = central.reduce((s, x) => s + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, archivos.length, 2], [10, archivos.length, 2], [12, tam, 4], [16, off, 4], [20, 0, 2]].forEach(([o, v, l]) => l === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true));
  return new Blob([...partes, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

// Descarga un .zip con un Excel A3 por archivo de la sociedad y la comparación.
export async function descargarSociedad(cif, socNombre, filas, plantillas, VAR, mes) {
  const X = await xlsxLib();
  const S = prepararSociedad(cif, filas, plantillas, VAR, mes);
  if (!S.archivos.length && !S.sinCodigo.length) throw new Error('Esta sociedad no tiene formato de la asesoría ni trabajadores con comisión este mes.');
  const docs = S.archivos.map((A) => ({ nombre: `${S.fecha.corto} ${A.p.nombre_archivo}.xlsx`, datos: new Uint8Array(X.write(hojaA3(X, A, S.fecha), { type: 'array', bookType: 'xlsx' })) }));
  const C = hojaComparacion(X, S, socNombre);
  docs.push({ nombre: `Comparación ${socNombre} ${S.fecha.corto}.xlsx`, datos: new Uint8Array(X.write(C.wb, { type: 'array', bookType: 'xlsx' })) });
  const blob = zipUtf8(docs);
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `Variables ${socNombre.replace(/[\\/:*?"<>|]/g, '')} ${S.fecha.corto}.zip`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return { archivos: S.archivos.length, trabajadores: S.archivos.reduce((s, A) => s + A.filas.length, 0), sinCodigo: S.sinCodigo.length };
}
