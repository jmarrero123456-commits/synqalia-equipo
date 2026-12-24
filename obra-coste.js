/* Synqalia · coste de obra (compartido por Works y Xima).
   Una sola fuente de verdad: los presupuestos de proveedor, certificaciones y facturas se apuntan en la ficha de la obra
   (items.data.facturas) y el presupuesto de inversión vive en Xima (xima_docs, data.inv al guardar).
   La obra se enlaza a su proyecto de Xima con items.data.xima_id.
   Aquí solo hay cálculo puro (sin acceso a datos), para que valga igual en cualquier servidor. */

const DAY = 86400000;
export const num = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
export const lineas = (it) => (Array.isArray(it?.data?.facturas) ? it.data.facturas : []);
export const esCobro = (f) => f.tipo === 'factura' || f.tipo === 'certificacion' || !f.tipo;
export const TIPO_LABEL = { presupuesto: 'Presupuesto', factura: 'Factura', certificacion: 'Certificación', plan: 'Pago previsto (plan)' };
const hoyISO = () => new Date().toISOString().slice(0, 10);
export const vencida = (f) => esCobro(f) && !f.pagada_at && f.fecha_pago && f.fecha_pago < hoyISO();
export const diasRetraso = (f, ref) => (f.fecha_pago ? Math.floor(((ref ? new Date(ref) : new Date()).getTime() - new Date(f.fecha_pago).getTime()) / DAY) : null);

/* Categorías de obra: las partidas de Xima y las de la hoja de seguimiento que usaba Obras. */
export const CATEGORIAS = ['Obra civil', 'Instalaciones', 'Electricidad', 'Fontanería', 'Clima', 'Carpintería', 'Pavimento', 'Mobiliario', 'Imagen y rotulación', 'Pantalla', 'Equipamiento técnico', 'Tecnología y seguridad', 'Proyecto, licencias y tasas', 'Ingeniería', 'Otros'];
const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
/* Plan de pagos de un presupuesto aceptado (hasta 4 pagos con importe y fecha prevista, como la hoja «Pago 1…4»).
   Lo ya facturado por ese proveedor en la obra va cubriendo los pagos en orden; lo que queda es pago previsto sin factura. */
export function planPendiente(items) {
  const out = [];
  for (const it of items) {
    const ls = lineas(it);
    for (const p of ls.filter((f) => f.tipo === 'presupuesto' && f.validada_at && (f.plan || []).length)) {
      let cubierto = sum(ls.filter((f) => esCobro(f) && (f.presupuesto_id ? f.presupuesto_id === p.id : norm(f.proveedor) === norm(p.proveedor))), (f) => num(f.importe));
      p.plan.forEach((h, i) => { const imp = num(h.importe) || 0; const resto = Math.max(0, imp - cubierto); cubierto = Math.max(0, cubierto - imp); if (resto > 0) out.push({ it, f: { ...p, tipo: 'plan', importe: resto, fecha_pago: h.fecha || '', hito: i + 1 }, p }); });
    }
  }
  return out;
}
/* Coste por categoría frente a las partidas de Xima: presupuesto, aceptado, facturado, pagado y desvío. */
export function porCategoria(items, partidas) {
  const m = new Map(); const row = (c) => { const k = norm(c) || 'sincategoria'; if (!m.has(k)) m.set(k, { categoria: c || 'Sin categoría', presupuesto: null, aceptado: 0, facturado: 0, pagado: 0, proveedores: new Set(), plan: [] }); return m.get(k); };
  for (const [l, v] of partidas || []) { if (/^contingencia/i.test(l)) continue; const r = row(l); r.presupuesto = (r.presupuesto || 0) + (num(v) || 0); }
  for (const it of items) for (const f of lineas(it)) {
    const r = row(f.categoria); if (f.proveedor) r.proveedores.add(f.proveedor);
    if (f.tipo === 'presupuesto') { if (f.validada_at) { r.aceptado += num(f.importe) || 0; r.plan.push(...(f.plan || [])); } }
    else { r.facturado += num(f.importe) || 0; if (f.pagada_at) r.pagado += num(f.importe) || 0; }
  }
  return [...m.values()].map((r) => ({ ...r, proveedores: [...r.proveedores], desvio: r.presupuesto != null ? Math.max(r.aceptado, r.facturado) - r.presupuesto : null }));
}

/* Estado de una línea en el circuito: visto bueno de Obras → contabilidad (financiero) → pagada. */
export function estado(f) {
  if (f.tipo === 'presupuesto') return f.validada_at ? ['Aceptado', 'ok'] : ['Pendiente de aceptar', 'sv'];
  if (f.pagada_at) return ['Pagada', 'ok'];
  if (vencida(f)) return ['Vencida sin pagar', 'bad'];
  if ((f.enviada || []).length) return ['En contabilidad', 'env'];
  if (f.validada_at) return ['Con visto bueno', 'val'];
  return ['Sin visto bueno', 'sv'];
}

/* Resumen de coste de una o varias obras frente al presupuesto de inversión de Xima. */
export function resumen(items, presupuesto) {
  const ls = items.flatMap((it) => lineas(it));
  const pres = ls.filter((f) => f.tipo === 'presupuesto');
  const cob = ls.filter(esCobro);
  const aceptado = sum(pres.filter((f) => f.validada_at), (f) => num(f.importe));
  const aprobado = sum(items, (it) => num(it.data?.importe_aprobado));
  const comprometido = aceptado || aprobado;
  const facturado = sum(cob, (f) => num(f.importe));
  const pagado = sum(cob.filter((f) => f.pagada_at), (f) => num(f.importe));
  const pendiente = facturado - pagado;
  const vencido = sum(cob.filter(vencida), (f) => num(f.importe));
  const sinVB = sum(cob.filter((f) => !f.validada_at), (f) => num(f.importe));
  const sinFecha = cob.filter((f) => !f.pagada_at && !f.fecha_pago).length;
  const previsto = Math.max(comprometido, facturado);
  const base = num(presupuesto);
  const desvio = base ? previsto - base : null;
  const reclamaciones = sum(cob, (f) => (f.reclamaciones || []).length);
  return { presupuesto: base, comprometido, facturado, pagado, pendiente, vencido, sinVB, sinFecha, previsto, desvio, desvioPct: base ? (desvio / base) * 100 : null, reclamaciones, lineas: ls.length };
}

/* Pagos previstos por mes según la fecha de pago acordada (solo lo no pagado). */
export function prevision(items) {
  const m = new Map();
  const todas = [...items.flatMap((it) => lineas(it).filter((x) => esCobro(x) && !x.pagada_at).map((f) => ({ it, f }))), ...planPendiente(items)];
  for (const { it, f } of todas) {
    const k = f.fecha_pago ? (f.fecha_pago < hoyISO() ? 'vencido' : f.fecha_pago.slice(0, 7)) : 'sin_fecha';
    const r = m.get(k) || { mes: k, importe: 0, n: 0, lineas: [] };
    r.importe += num(f.importe) || 0; r.n++; r.lineas.push({ it, f }); m.set(k, r);
  }
  const orden = (k) => (k === 'vencido' ? '0' : k === 'sin_fecha' ? '9' : '1' + k);
  return [...m.values()].sort((a, z) => orden(a.mes).localeCompare(orden(z.mes)));
}
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const mesLabel = (k) => (k === 'vencido' ? 'Vencido (fecha acordada pasada)' : k === 'sin_fecha' ? 'Sin fecha de pago acordada' : MESES[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4));

/* Informe de reclamaciones de pago: una fila por cada vez que un proveedor reclamó. CSV con «;» para Excel en español. */
export function reclamacionesCSV(items, nombreDe = (e) => e || '') {
  const q = (s) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const n = (v) => (num(v) == null ? '' : String(num(v)).replace('.', ','));
  const rows = [['Fecha reclamación', 'Obra', 'Proveedor', 'Tipo', 'Concepto / nº', 'Importe', 'Fecha de pago acordada', 'Días de retraso al reclamar', 'Quién reclama', 'Qué dice', 'Apuntado por', 'Veces reclamada', 'Estado', 'Fecha de pago']];
  for (const it of items) for (const f of lineas(it)) (f.reclamaciones || []).forEach((r) => rows.push([
    String(r.at || '').slice(0, 10), it.name, f.proveedor, TIPO_LABEL[f.tipo || 'factura'], f.concepto, n(f.importe), f.fecha_pago || '',
    f.fecha_pago ? Math.max(0, diasRetraso(f, r.at)) : '', r.quien, r.nota, nombreDe(r.por), (f.reclamaciones || []).length, estado(f)[0], f.pagada_at ? String(f.pagada_at).slice(0, 10) : '',
  ]));
  rows.splice(1, rows.length - 1, ...rows.slice(1).sort((a, z) => String(a[0]).localeCompare(String(z[0]))));
  return '﻿' + rows.map((r) => r.map(q).join(';')).join('\r\n');
}
// Con permiso del administrador (archivos.js); el servidor lo registra.
export async function descargar(nombre, texto, tipo = 'text/csv;charset=utf-8') {
  const A = await import('./archivos.js?v=20261224sil'); if (!(await A.puedeExportar('obras-' + nombre.split('-').slice(0, 2).join('-').toLowerCase().replace(/[^a-z-]/g, ''), nombre))) return;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([texto], { type: tipo })); a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* Texto del aviso a financiero con la previsión de coste y de pagos de una obra o un proyecto. */
export function avisoFinanciero(titulo, items, presupuesto, eur) {
  const r = resumen(items, presupuesto); const pv = prevision(items);
  const plan = planPendiente(items);
  return `Hola,\n\nOs paso la previsión de coste y de pagos de ${titulo}.\n\n` +
    (r.presupuesto != null ? `Presupuesto de inversión (Xima): ${eur(r.presupuesto)}\n` : '') +
    `Coste previsto (comprometido o facturado): ${eur(r.previsto)}${r.desvio != null ? `\nDesvío sobre el presupuesto: ${r.desvio > 0 ? '+' : ''}${eur(r.desvio)} (${r.desvioPct.toFixed(1).replace('.', ',')} %)` : ''}\n` +
    `Facturado y certificado: ${eur(r.facturado)}\nPagado: ${eur(r.pagado)}\nPendiente de pago: ${eur(r.pendiente)}${r.vencido ? `\nVencido sin pagar: ${eur(r.vencido)}` : ''}\n\n` +
    (pv.length ? 'Pagos previstos (facturas y certificaciones por fecha acordada' + (plan.length ? '; «plan» = pago del plan de un presupuesto aceptado, aún sin factura' : '') + '):\n' + pv.map((m) => `- ${mesLabel(m.mes)}: ${eur(m.importe)} (${m.lineas.map(({ f }) => (f.proveedor || 'proveedor') + ' ' + eur(num(f.importe)) + (f.tipo === 'plan' ? ' plan' : '')).join(', ')})`).join('\n') + '\n\n' : 'No hay pagos pendientes.\n\n') +
    'Un saludo';
}

/* Tabla de seguimiento por categoría (la antigua hoja «Seguimiento de proyecto», con lo real al lado). */
export function tablaSeguimiento(rows, { eur, esc, fecha = (d) => d, cls = 'ob-t' }) {
  if (!rows.length) return '';
  const t = (k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
  const tp = rows.some((r) => r.presupuesto != null) ? t('presupuesto') : null;
  const dv = (v) => (v == null ? '' : `<span style="${v > 0 ? 'color:#d83a52;font-weight:700' : ''}">${v > 0 ? '+' : ''}${eur(v)}</span>`);
  return `<table class="${cls}"><thead><tr><th>Categoría</th><th>Proveedor</th><th class="n">Presupuesto Xima</th><th class="n">Aceptado</th><th>Plan de pagos</th><th class="n">Facturado</th><th class="n">Pagado</th><th class="n">Desvío</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td><b>${esc(r.categoria)}</b></td><td>${esc(r.proveedores.join(', '))}</td><td class="n">${r.presupuesto == null ? '' : eur(r.presupuesto)}</td><td class="n">${r.aceptado ? eur(r.aceptado) : ''}</td><td style="font-size:12px">${r.plan.map((h) => `${eur(num(h.importe))}${h.fecha ? ' · ' + esc(fecha(h.fecha)) : ''}`).join('<br>')}</td><td class="n">${r.facturado ? eur(r.facturado) : ''}</td><td class="n">${r.pagado ? eur(r.pagado) : ''}</td><td class="n">${dv(r.desvio)}</td></tr>`).join('')}
    <tr class="tot"><td colspan="2"><b>Total</b></td><td class="n"><b>${tp == null ? '' : eur(tp)}</b></td><td class="n"><b>${eur(t('aceptado'))}</b></td><td></td><td class="n"><b>${eur(t('facturado'))}</b></td><td class="n"><b>${eur(t('pagado'))}</b></td><td></td></tr></tbody></table>`;
}

/* Control de obra por subcontratas (Xima, 16/12/2026). Lo que pidió Jaime: lo certificado, lo pendiente de certificar
   y las desviaciones frente al presupuesto. No se sigue si financiero paga (eso ya es de financiero).
   subs: obra_subcontratas; facs: obra_facturas (facturas y certificaciones). Cálculo puro. */
export function controlSubs(subs, facs) {
  // Desvío: solo lo que tiene visto bueno por encima del presupuesto (por fila y en total). Lo apuntado sin visto bueno es previsión (Jaime, 18/12/2026).
  const n = (v) => num(v) || 0;
  const vb = (f) => f.estado !== 'recibida';
  const el = (subs || []).filter((s) => s.elegida);
  const filas = el.map((s) => {
    const fs = (facs || []).filter((f) => f.subcontrata_id === s.id);
    const cert = sum(fs, (f) => n(f.importe)); const certVB = sum(fs.filter(vb), (f) => n(f.importe));
    return { s, capitulo: s.capitulo, proveedor: s.proveedor, estado: s.estado, presupuesto: n(s.importe), certificado: cert, certVB, sinVB: cert - certVB,
      pendiente: Math.max(0, n(s.importe) - certVB), desvio: Math.max(0, certVB - n(s.importe)), prevision: Math.max(0, cert - n(s.importe)),
      avance: n(s.importe) ? Math.min(999, (certVB / n(s.importe)) * 100) : null, facturas: fs };
  });
  const ids = new Set(el.map((s) => s.id));
  const sinPres = (facs || []).filter((f) => !f.subcontrata_id || !ids.has(f.subcontrata_id));
  const t = (k) => sum(filas, (r) => r[k]);
  const sp = sum(sinPres, (f) => n(f.importe)); const spVB = sum(sinPres.filter(vb), (f) => n(f.importe));
  const presupuesto = t('presupuesto');
  const aprobado = sum(filas.filter((r) => r.estado === 'aprobada'), (r) => r.presupuesto);
  const certificado = t('certificado') + sp; const certVB = t('certVB') + spVB;
  // en total, como la regla del servidor: se puede validar hasta el presupuesto de la obra, sea del proveedor que sea
  const desvio = Math.max(0, certVB - presupuesto); const prevision = Math.max(0, certificado - presupuesto);
  return { filas, sinPres, presupuesto, aprobado, porAprobar: presupuesto - aprobado, certificado, certVB, sinVB: certificado - certVB,
    pendiente: t('pendiente'), desvio, desvioPct: presupuesto ? (desvio / presupuesto) * 100 : null, previsto: presupuesto + desvio,
    prevision, previsionPct: presupuesto ? (prevision / presupuesto) * 100 : null, costePrevisto: presupuesto + prevision,
    avance: presupuesto ? (certVB / presupuesto) * 100 : null };
}
