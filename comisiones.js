/* Synqalia · motor de comisiones de estilistas (código propio y portable: sin dependencias).
   Canarias · tabla NLK (Elena Manero / Davinia): % por tramo de servicios sin IGIC + bono desde ~8.800 €,
   producto al 8 % si llega al mínimo de servicios y al 5 % si no. Primer tramo: 4.345 € hasta nov-26,
   4.515 € en dic-26 y 4.565 € desde ene-27 (los demás tramos se desplazan igual).
   Con vacaciones se usa la hoja «Nivel 1 / Nivel 2»: 1 semana (base 3.450, coef. 0,31, mínimo total 4.050)
   o 2 semanas (base 2.700, coef. 0,408483, mínimo total 3.300, más «Objetivo 2» de 40–60 €).
   El fijo de responsable de salón (100 o 50 €, «Comisión servicios» en la nómina) va aparte. */

const T = [[0, 0, 0], [2751.1, 0, 0], [3851.1, 0, 0], [4345, .03, 0], [4565, .033, 0], [4785, .035, 0], [5005, .048, 0], [5225, .051, 0], [5500, .06, 0],
  [5720, .064, 0], [5940, .066, 0], [6160, .071, 0], [6380, .073, 0], [6600, .075, 0], [6820, .077, 0], [7040, .079, 0], [7260, .084, 0], [7480, .086, 0],
  [7700, .088, 0], [7920, .09, 0], [8140, .092, 0], [8360, .098, 0], [8580, .099, 0], [8800, .1, 10], [9020, .1, 20], [9240, .1, 30], [9460, .1, 90],
  [9680, .1, 100], [9900, .1, 120], [10120, .1, 130], [10340, .1, 140], [10560, .1, 150], [10780, .1, 160], [10980, .1, 200]];
const R = [0, 0.02, 0.04, 0.045, 0.05, 0.0516, 0.0533, 0.0541, 0.055, 0.0555, 0.056, 0.0558, 0.05668, 0.0569, 0.05714, 0.0573, 0.0575, 0.05765, 0.05778, 0.0579, 0.06];
const r2 = (n) => Math.round(n * 100) / 100;

export function umbralNLK(mes) { return mes >= '2027-01' ? 4565 : mes >= '2026-12' ? 4515 : 4345; }

export function nlk(serv, prod, { mes = '2026-01', productoPct = null } = {}) {
  const u = umbralNLK(mes), sh = u - 4345;
  let pct = 0, bono = 0;
  for (const [a, c, g] of T) if (serv >= (a >= 4345 ? a + sh : a)) { pct = c; bono = g; }
  const pp = productoPct ?? (serv >= u ? 0.08 : 0.05);
  return { servicios: r2(serv * pct), bono, productos: r2((prod || 0) * pp), total: r2(serv * pct + bono + (prod || 0) * pp), pct };
}

// Hoja de vacaciones NLK (Nivel 1 = 1 semana, Nivel 2 = 2 semanas). Los parámetros viven en la ficha del sistema
// (params.vacaciones.s1 / s2); si no están, se usan los de la hoja de Davinia.
export const VAC_DEF = {
  s1: { base: 3450, coef: 0.31, salario: 1029.9, minimo: 4050, escalon: 25, pcts: [12, 13, 14, 15, 16], objetivo: [0, 0, 0, 0, 0, 0], curva: R },
  s2: { base: 2700, coef: 0.408483, salario: 1029.9, minimo: 3300, escalon: 25, pcts: [12, 13, 14, 15, 16], objetivo: [0, 40, 45, 50, 55, 60], curva: R },
};
export function nlkVacaciones(serv, prod, semanas, cfg = null) {
  const c = { ...VAC_DEF[semanas === 1 ? 's1' : 's2'], ...(cfg || {}) };
  const base = +c.base, minTot = +c.minimo, esc = +c.escalon || 25, curva = c.curva || R;
  const K = curva.slice(0, -1).map((_, i) => base + esc * i).concat(base + esc * (curva.length - 1) - 0.01);
  const P = serv >= base ? base * c.coef - c.salario : 0;
  let Q = 0; K.forEach((k, i) => { if (serv >= k) Q = (k - base) * curva[i]; });
  const lv = [0, minTot, minTot + 1000, minTot + 2000, minTot + 3000, minTot + 4000], pc = [0, ...c.pcts.map((x) => x / 100)];
  let i = 0; lv.forEach((l, j) => { if (serv >= l) i = j; });
  const S = (serv - minTot) * pc[i];
  const plus = +(c.objetivo[i] || 0);
  const pr = (prod || 0) * (serv >= base ? 0.08 : 0.05);
  return { servicios: r2(P + Q + S + plus), bono: 0, productos: r2(pr), total: r2(P + Q + S + plus + pr) };
}

/* LL Mesa y López: hoja propia para cuatro personas (desde ene-26; el resto usa la hoja NLK).
   Base = servicios sin IGIC × 0,88 (coste de aplicación) × 0,96 (coste de producto). El % sale de la tabla
   (tramos × 1,1) mirando la base llevada a 30 días; comisión = base × % − salario base. Producto al 10 %. */
const R2 = (x) => Math.round(x * 100) / 100;
const TAB_MYL = {
  a: [[5400.736, 0.22], [6184.321, 0.25], [20020.121, 0.304], [24008.193, 0.34], [Infinity, 0.381]],
  b: [[5400.736, 0.22], [6184.321, 0.25], [20020.121, 0.27], [24008.193, 0.29], [Infinity, 0.32]],
  est: [[2533.938, 0.25], [3097.006, 0.26], [3660.107, 0.27], [4631.198, 0.28], [6193.99, 0.29], [7883.293, 0.31], [Infinity, 0.33]],
};
const pctTab = (t, x) => t.find(([h]) => x <= h)[1];
export function myl(tipo, serv, prod, { vacaciones = 0, base } = {}) {
  const H = serv * 0.88 * 0.96;
  const productos = R2(prod * 0.10);
  if (tipo === 'diez') { const s = R2(H * 0.10); return { servicios: s, bono: 0, productos, total: R2(s + productos), pct: 0.10 }; }
  const pct = pctTab(TAB_MYL[tipo], H / (30 - vacaciones) * 30);
  let s = H * pct;
  if (tipo === 'est') s += 220 / 30 * (30 - vacaciones) + 1040 / 30 * vacaciones - (base ?? 1080); // plus de presencia y días de vacaciones
  else s -= base ?? (tipo === 'a' ? 1350 : 1250);
  s = Math.max(0, R2(s));
  return { servicios: s, bono: 0, productos, total: R2(s + productos), pct };
}

export const VARIANTES = {
  mes_completo: 'Mes completo', vac1: '1 semana de vacaciones', vac2: '2 semanas de vacaciones', producto10: 'Producto al 10 %',
  myl_est: 'Hoja MyL · tabla esteticistas', myl_a: 'Hoja MyL · tabla A', myl_b: 'Hoja MyL · tabla B', myl_10: 'Hoja MyL · 10 %',
};
export function calcular(variante, serv, prod, mes) {
  if (variante === 'vac1') return nlkVacaciones(serv, prod, 1);
  if (variante === 'vac2') return nlkVacaciones(serv, prod, 2);
  if (variante === 'myl_est') return myl('est', serv, prod);
  if (variante === 'myl_a') return myl('a', serv, prod);
  if (variante === 'myl_b') return myl('b', serv, prod);
  if (variante === 'myl_10') return myl('diez', serv, prod);
  return nlk(serv, prod, { mes, productoPct: variante === 'producto10' ? 0.10 : null });
}
export const SISTEMAS = {
  nlk: 'Tabla NLK de Canarias (exponencial sobre servicios sin IGIC)',
  myl: 'Hoja propia de LL Mesa y López (servicios × 0,88 × 0,96 × % de su tabla − salario base; producto al 10 %)',
};

/* ---------- Sistema genérico (tabla maestra «comision_sistemas») ----------
   Cada sistema guarda sus parámetros en JSON y este motor los aplica. Así un sistema se puede editar
   o duplicar con una pequeña modificación (p. ej. un acuerdo personal) sin tocar código.
   params = {
     factor: 1,              // base = servicios sin impuesto × factor (p. ej. 0,88 × 0,96 en MyL; 0,9 si se descuenta un 10 %)
     factor_tramos: 1,       // los tramos se miran sobre base × factor_tramos (1,21 si la tabla está con IVA)
     modo: 'todo',           // 'todo' = % del tramo sobre toda la base · 'exceso' = % sobre lo que pasa del tramo · 'escalonado' = cada tramo a su %
     tramos: [{desde, pct, bono}],   // pct en % (4,5 = 4,5 %); bono en € fijos
     ajustes: [{desde_mes:'2026-12', suma:170}],  // desde ese mes los tramos con % se desplazan (subida de umbral)
     resta: 0,               // salario base o fijo que se descuenta de la comisión de servicios
     suma: 0,                // plus fijo (presencia…)
     producto: {pct, pct_bajo, minimo},  // % de producto; pct_bajo si los servicios no llegan a «minimo» (o al primer tramo con % si minimo = 'umbral')
     total2: [{desde, importe}],         // bono por facturación total (servicios + productos) × factor_tramos
     vacaciones: {s1, s2},   // hoja de 1 y 2 semanas de vacaciones (ver VAC_DEF)
   } */
const num0 = (v) => (v == null || v === '' || !isFinite(+v) ? 0 : +v);
export function tramosDelMes(p, mes) {
  const tr = (p.tramos || []).map((t) => ({ desde: num0(t.desde), pct: num0(t.pct), bono: num0(t.bono) })).sort((a, b) => a.desde - b.desde);
  const sh = (p.ajustes || []).filter((a) => a.desde_mes && mes >= a.desde_mes).sort((a, b) => b.desde_mes.localeCompare(a.desde_mes))[0];
  if (!sh) return tr;
  const primero = tr.find((t) => t.pct > 0 || t.bono > 0)?.desde ?? 0;
  return tr.map((t) => (t.desde >= primero ? { ...t, desde: t.desde + num0(sh.suma) } : t));
}
export function calcularSistema(p, serv, prod, { mes = '2026-01', variante = null } = {}) {
  p = p || {};
  if (variante === 'vac1' || variante === 'vac2') return nlkVacaciones(serv, prod, variante === 'vac1' ? 1 : 2, p.vacaciones?.[variante === 'vac1' ? 's1' : 's2']);
  const tr = tramosDelMes(p, mes);
  // base_total: el % se calcula sobre servicios + productos (La Villa, Alcalá, Claudio Coello…).
  const base = (num0(serv) + (p.base_total ? num0(prod) : 0)) * (p.factor == null ? 1 : num0(p.factor));
  const x = base * (p.factor_tramos == null ? 1 : num0(p.factor_tramos));
  let s = 0, bono = 0, pct = 0;
  const act = tr.filter((t) => x >= t.desde);
  const t = act[act.length - 1];
  if (t) {
    pct = t.pct / 100; bono = t.bono;
    if (p.modo === 'exceso') s = Math.max(0, x - t.desde) / (x || 1) * base * pct;
    else if (p.modo === 'escalonado') act.forEach((a, i) => { const hasta = i + 1 < act.length ? act[i + 1].desde : x; s += Math.max(0, hasta - a.desde) / (x || 1) * base * a.pct / 100; });
    else s = base * pct;
  }
  if (t || num0(p.suma)) s += num0(p.suma);
  s -= num0(p.resta);
  s = Math.max(0, r2(s));
  const pr = p.producto || {};
  const umbral = pr.minimo === 'umbral' ? (tr.find((z) => z.pct > 0)?.desde ?? 0) : num0(pr.minimo);
  let pp = variante === 'producto10' ? 10 : (pr.pct_bajo != null && pr.pct_bajo !== '' && x < umbral ? num0(pr.pct_bajo) : num0(pr.pct));
  const productos = r2(num0(prod) * pp / 100);
  let t2 = 0;
  for (const z of (p.total2 || [])) if ((num0(serv) + num0(prod)) * (p.factor_tramos == null ? 1 : num0(p.factor_tramos)) >= num0(z.desde)) t2 = num0(z.importe);
  return { servicios: r2(s), bono: r2(bono + t2), productos, total: r2(s + bono + t2 + productos), pct };
}
export const MODOS = { todo: '% del tramo sobre toda la venta', exceso: '% sobre lo que pasa del tramo', escalonado: 'Cada tramo a su %' };
