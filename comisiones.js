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

export function nlkVacaciones(serv, prod, semanas) {
  const [base, minTot, coef, plus] = semanas === 1 ? [3450, 4050, 0.31, [0, 0, 0, 0, 0, 0]] : [2700, 3300, 0.408483, [0, 40, 45, 50, 55, 60]];
  const K = [...Array(20).keys()].map((i) => base + 25 * i).concat(base + 499.99);
  const P = serv >= base ? base * coef - 1029.9 : 0;
  let Q = 0; K.forEach((k, i) => { if (serv >= k) Q = (k - base) * R[i]; });
  const lv = [0, minTot, minTot + 1000, minTot + 2000, minTot + 3000, minTot + 4000], pc = [0, .12, .13, .14, .15, .16];
  let i = 0; lv.forEach((l, j) => { if (serv >= l) i = j; });
  const S = (serv - minTot) * pc[i];
  const pr = (prod || 0) * (serv >= base ? 0.08 : 0.05);
  return { servicios: r2(P + Q + S + plus[i]), bono: 0, productos: r2(pr), total: r2(P + Q + S + plus[i] + pr) };
}

export const VARIANTES = { mes_completo: 'Mes completo', vac1: '1 semana de vacaciones', vac2: '2 semanas de vacaciones', producto10: 'Producto al 10 %' };
export function calcular(variante, serv, prod, mes) {
  if (variante === 'vac1') return nlkVacaciones(serv, prod, 1);
  if (variante === 'vac2') return nlkVacaciones(serv, prod, 2);
  return nlk(serv, prod, { mes, productoPct: variante === 'producto10' ? 0.10 : null });
}
export const SISTEMAS = { nlk: 'Tabla NLK de Canarias (exponencial sobre servicios sin IGIC)' };
