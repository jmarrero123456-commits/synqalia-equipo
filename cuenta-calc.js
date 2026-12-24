/* Synqalia · Cuenta de explotación del salón franquiciado: los cálculos, sin pantalla.
   Entra lo que dice el franquiciado (d) y las referencias de la red (R, de ce_ficha) y sale la cuenta de hoy, la de un
   salón propio parecido y la aconsejada. Reglas de Jaime (23/12/2026): el precio sugerido es siempre el del clúster;
   cada estilista factura al menos el doble de lo que cuesta al año, entre 11 meses. Pruebas: tools/cuenta-calc.test.mjs */

export const IVA = 1.21;
export const SISTEMAS = { nose: 'No lo sabe todavía', no: 'Sin comisión de servicios', cero: '% desde el primer euro', umbral: '% de lo que pasa de un umbral', tabla: 'Tabla por tramos', menos: '% de lo que vende, menos su sueldo' };
export const PUESTOS = ['Titular (estilista)', 'Titular', 'Estilista', 'Auxiliar', 'Recepción'];
export const vende = (w) => /stilista/.test(w.p);
export const titular = (w) => /^Titular/.test(w.p);
export const red = (x) => Math.round(x * 2) / 2;
const sum = (a, f) => a.reduce((t, x) => t + (+f(x) || 0), 0);
const n = (x) => +x || 0;

/* Conversación nueva: lo que ya sabe Synqalia, más los valores que fija la empresa */
export function nueva(R, previo = {}, anterior = null) {
  const a = R.ajustes || {}; const base = { ub: '', renta: null, comE: '', com: null, ibiE: '', ibi: null, royalty: null, ventas: null, tk: null, pprod: null, psc: null, compras: null,
    pcogs: a.cogs ?? 12, popex: a.opex ?? 8, modo: 'real', pper: a.personal ?? 50, jor: 40, w: [{ n: 'Titular', p: 'Titular (estilista)', h: 40, b: null }], sis: 'nose', pcom: 10, pcomp: 10, umb: 3000, tr: [[0, 0], [3000, 6], [4500, 10]],
    sv: {}, tarifa: {}, cl: '', off: [], fmt: 'a4', pierde: a.pierde ?? 5, camino: a.camino ?? 50, conv: a.convenio ?? 0, pss: a.ss ?? 0, c1: a.c1 ?? 10, c2: a.c2 ?? 15, c3: a.c3 ?? 20 };
  const d = { ...base, ...(anterior ? structuredClone(anterior) : {}) };
  for (const [k, v] of Object.entries(previo)) if (k !== 'servicios') d[k] = v;
  for (const [k, [p, u]] of Object.entries(previo.servicios || {})) d.sv[k] = [p, Math.min(100, u ?? 0)];
  return d;
}

export const claves = (R) => R.servicios.filter((s) => s.clave);
/* Servicios de los que falta el precio o el % de tickets (con 0 % no lo hace y no hace falta precio) */
export const sinPrecio = (d, R) => claves(R).filter((s) => { const [p, u] = d.sv[s.clave] || []; return u == null || (u > 0 && !p); }).map((s) => s.nombre);
export const sinAlquiler = (d) => [['comunidad', 'comE'], ['IBI', 'ibiE']].filter(([, k]) => !d[k]).map(([t]) => t);
export const sinCuenta = (d) => [['ventas', 'ventas'], ['tickets', 'tk'], ['renta', 'renta'], ['% de venta en producto', 'pprod']].filter(([, k]) => d[k] == null || d[k] === '' || (['ventas', 'tk'].includes(k) && !+d[k])).map(([t]) => t).concat(d.w.length ? [] : ['equipo'], d.ub ? [] : ['calle o centro comercial']);

/* Un clúster con los precios de cada servicio y su mezcla */
export function clusters(R) {
  return R.clusters.map((c) => ({ ...c, precios: Object.fromEntries(R.servicios.map((s) => [s.id, s.precios?.[c.clave] ?? null])), sv: Object.fromEntries(claves(R).map((s) => [s.clave, [s.precios?.[c.clave] ?? null, s.pct?.[c.clave] ?? 0]])) }));
}
/* Diferencia media de precio; cada servicio cuenta según lo que pesa en la venta de la marca */
export function distancia(d, precios, R) {
  let t = 0, w = 0;
  for (const s of claves(R)) { const [p, u] = d.sv[s.clave] || []; const q = precios[s.clave]; if (u > 0 && p > 0 && q > 0) { const m = s.peso || 1; t += m * Math.abs(Math.log(p / q)); w += m; } }
  return w ? t / w : null;
}
export const alquiler = (d) => n(d.renta) + (d.comE === 'si' ? n(d.com) : 0) + (d.ibiE === 'si' ? n(d.ibi) / 12 : 0);

/* Tickets y ventas se reparten por horas entre quienes atienden; comisión según su sistema; coste de empresa */
export function equipo(d, v, pprod, tk) {
  const hs = sum(d.w.filter(vende), (x) => x.h) || 1;
  return d.w.map((x) => {
    const q = vende(x) ? n(x.h) / hs : 0, sv = v * (1 - pprod / 100) * q, pr = v * pprod / 100 * q, b = n(x.b) / 12, jornada = n(x.h) / d.jor || 1;
    const servicios = { cero: sv * d.pcom / 100, umbral: Math.max(0, sv - n(d.umb) * jornada) * d.pcom / 100, menos: Math.max(0, sv * d.pcom / 100 - b),
      tabla: sv * ([...d.tr].filter((t) => sv / jornada >= t[0]).sort((a, z) => z[0] - a[0])[0]?.[1] || 0) / 100 }[d.sis] || 0;
    const c = !q || titular(x) ? 0 : servicios + (d.sis === 'nose' ? 0 : pr * d.pcomp / 100);
    return { x, q, tk: tk * q, v: sv + pr, c, coste: titular(x) ? b : (b + c) * (1 + d.pss / 100) };
  });
}

/* Mínimo al mes: el doble del coste anual entre 11. Con persona, según sus horas y, si se sabe, su sueldo. */
export function minimo(d, x) {
  const base = d.modo === 'real' && x && x.b ? x.b : n(d.conv) * (x ? n(x.h) / d.jor : 1);
  return base * (x && titular(x) ? 1 : 1 + d.pss / 100) * 2 / 11;
}
/* Incentivo por tramos a partir del mínimo; f = veces el mínimo */
export const comision = (d, f, m) => m * ((Math.max(1, Math.min(f, 1.25)) - 1) * d.c1 + Math.max(0, Math.min(f, 1.5) - 1.25) * d.c2 + Math.max(0, f - 1.5) * d.c3) / 100;

export function calcula(d, R) {
  const o = { faltaPrecio: sinPrecio(d, R), faltaCuenta: sinCuenta(d), faltaAlquiler: sinAlquiler(d) };
  const cs = clusters(R).map((c) => ({ ...c, d: distancia(d, Object.fromEntries(Object.entries(c.sv).map(([k, v]) => [k, v[0]])), R) })).sort((a, z) => (a.d ?? 9) - (z.d ?? 9));
  o.ks = claves(R).map((s) => s.clave).filter((k) => d.sv[k]?.[0] > 0 && d.sv[k]?.[1] > 0);
  o.cs = cs; o.rec = !o.faltaPrecio.length && o.ks.length && cs[0]?.d != null ? cs[0] : null;
  o.c = cs.find((x) => x.clave === d.cl) || o.rec;
  o.fte = sum(d.w, (x) => x.h) / (d.jor || 40);
  const V = n(d.ventas), TK = n(d.tk), PP = n(d.pprod);
  o.alq = alquiler(d); o.esf = V ? o.alq / V * 100 : null;
  o.eq = equipo(d, V, PP, TK); o.sinSueldo = d.w.filter((x) => !x.b).length;
  o.detallada = sum(o.eq, (x) => x.coste); o.teorica = V * d.pper / 100;
  o.usa = d.modo === 'real' && !o.sinSueldo; o.personal = o.usa ? o.detallada : o.teorica;
  o.vendedores = d.w.filter(vende).length; o.fteVende = sum(d.w.filter(vende), (x) => x.h) / (d.jor || 40);
  if (!o.c) return o;
  const c = o.c, cfg = R.cfg || {};
  o.hom = R.salones.map((x) => {
    const p = distancia(d, x.precios || {}, R);
    const q = (p ?? .5) * .65 + (o.fte && x.fte ? .12 * Math.abs(Math.log(o.fte / x.fte)) : 0) + (d.ub && x.ub && x.ub !== d.ub ? .1 : 0) + (o.esf != null ? Math.abs(o.esf - x.alq) / 200 : 0);
    return { ...x, d: q, par: Math.round(100 * Math.exp(-q)), res: 100 - x.masa - x.alq - x.cogs - x.opex };
  }).sort((a, z) => a.d - z.d);
  o.objP = cfg.obj_producto ?? c.pprod; o.objS = cfg.obj_salud ?? null;
  if (o.faltaPrecio.length || o.faltaCuenta.length) return o;

  o.real = { v: V, per: o.personal, cogs: V * d.pcogs / 100, alq: o.alq, otros: V * d.popex / 100, roy: n(d.royalty) };
  const rv = c.vfte * o.fte;
  o.red = { v: rv, per: rv * c.masa / 100, cogs: rv * c.cogs / 100, alq: o.alq, otros: rv * c.opex / 100, roy: n(d.royalty) };
  // Precio nuevo: el del clúster, redondeado a 50 céntimos; donde ya cobra más, se mantiene el suyo
  o.np = Object.fromEntries(o.ks.map((k) => [k, Math.max(d.sv[k][0], c.sv[k][0] ? red(c.sv[k][0]) : 0)]));
  const f = d.camino / 100, pierde = d.pierde / 100; const sube = (a, b) => Math.max(a, a + (b - a) * f);
  o.tkA = TK * (1 - pierde);
  const color = d.sv.color?.[1] ?? null; o.color = color; o.colorA = color == null || !c.sv.color ? color : sube(color, c.sv.color[1]);
  o.pprodA = sube(PP, o.objP);
  o.salud = d.psc == null || o.objS == null ? null : n(d.psc); o.saludA = o.salud == null ? null : sube(o.salud, o.objS);
  // Subir precios vale lo que suben por los clientes que se quedan
  o.dP = TK * (1 - pierde) * sum(o.ks, (k) => d.sv[k][1] * (o.np[k] - d.sv[k][0])) / 100 / IVA;
  o.dL = -V * pierde;
  o.dC = color == null ? 0 : o.tkA * (o.colorA - color) / 100 * (o.np.color || c.sv.color?.[0] || 0) / IVA;
  o.dS = o.salud == null ? 0 : o.tkA * (o.saludA - o.salud) / 100 * n(cfg.sc_precio) / IVA;
  const antes = V + o.dL, serv = antes * (1 - PP / 100) + o.dP + o.dC + o.dS;
  const av = serv / (1 - o.pprodA / 100); o.dR = av - V - o.dP - o.dL - o.dC - o.dS;
  o.ac = { v: av, per: o.usa ? sum(equipo(d, av, o.pprodA, o.tkA), (x) => x.coste) : o.real.per + Math.max(0, av - V) * .1, cogs: av * d.pcogs / 100, alq: o.alq, otros: av * d.popex / 100, roy: n(d.royalty) };
  for (const x of [o.real, o.red, o.ac]) x.r = x.v - x.per - x.cogs - x.alq - x.otros - x.roy;
  o.equilibrio = (o.real.per + o.real.alq + o.real.otros + o.real.roy) / (1 - d.pcogs / 100);
  o.tm = V * IVA / TK; o.tmA = av * IVA / o.tkA;
  return o;
}

/* Indicadores del salón frente a su clúster y al objetivo: [nombre, valor, media, objetivo, esMaximo, formato, nota] */
export function indicadores(d, R, o) {
  const a = R.ajustes || {}, V = d.ventas, cfg = R.cfg || {}; const L = [];
  L.push(['Masa salarial', o.real.per / V * 100, o.c.masa, a.personal ?? 50, 1, 'p', 'de las ventas']);
  L.push(['Tasa de esfuerzo (renta, comunidad e IBI)', o.esf, o.c.alq, d.ub === 'C' ? a.esfuerzo_cc ?? 15 : a.esfuerzo_calle ?? 12, 1, 'p', d.ub === 'C' ? 'centro comercial' : 'calle']);
  if (d.compras != null) L.push(['Compras de producto', d.compras / V * 100, o.c.cogs, a.compras ?? 13, 1, 'p', 'de las ventas']);
  L.push(['Venta de producto', n(d.pprod), o.c.pprod, o.objP, 0, 'p', cfg.obj_producto == null ? 'la media de su clúster' : 'de las ventas']);
  if (o.salud != null) {
    L.push(['Tickets con salud capilar', o.salud, o.c.sc, o.objS, 0, 'p', 'de los tickets', 'sc']);
    if (cfg.sc_precio) L.push(['Peso de la salud capilar en servicios', d.tk * o.salud / 100 * cfg.sc_precio / (V * (1 - n(d.pprod) / 100) * IVA) * 100, o.c.scp, null, 0, 'p', '']);
  }
  if (o.color != null && o.c.sv.color) L.push(['Tickets con color', o.color, o.c.sv.color[1], o.c.sv.color[1], 0, 'p', 'como el clúster']);
  if (o.fteVende) L.push(['Venta por estilista a jornada completa, mes trabajado', V * 12 / 11 / o.fteVende, null, sum(d.w.filter(vende), (x) => minimo(d, x)) / o.fteVende, 0, 'e', 'el doble de lo que cuesta']);
  return L.map(([t, v, m, ob, mx, f, nota, tipo]) => ({ t, v, m, ob, mx, f, nota, tipo, st: ob == null ? null : (mx ? v <= ob : v >= ob) ? 'ok' : (mx ? v <= ob * 1.1 : v >= ob * .85) ? 'warn' : 'bad' }));
}
