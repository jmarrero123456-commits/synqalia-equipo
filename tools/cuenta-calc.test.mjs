// node --test tools/cuenta-calc.test.mjs · Números de ejemplo, no son de ningún salón
import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../cuenta-calc.js';

const cl = (clave, m = {}) => ({ clave, nombre: clave, n: 4, masa: 50, alq: 12, cogs: 12, opex: 8, pprod: 10, sc: 20, scp: 5, vfte: 5000, hasta: '2026-11-01', ...m });
const R = {
  marca: 'M', referencia: 'M', cfg: { obj_producto: 10, obj_salud: 80, sc_precio: 20 }, ajustes: { ss: 32, convenio: 18000, personal: 50, cogs: 12, opex: 8, compras: 13 },
  servicios: [{ id: 1, clave: 'corte', nombre: 'Corte', apartado: 'Corte', peso: 1, precios: { A: 30.2, B: 50 }, pct: { A: 40, B: 40 } }, { id: 2, clave: 'color', nombre: 'Color', apartado: 'Color', peso: 1, precios: { A: 40, B: 70 }, pct: { A: 30, B: 30 } }, { id: 3, clave: null, nombre: 'Otro', apartado: 'Otros', precios: { A: 9.8 }, pct: {} }],
  clusters: [cl('A'), cl('B')],
  salones: [{ nombre: 'P1', cluster: 'A', ub: 'K', fte: 3, alq: 10, masa: 50, cogs: 12, opex: 8, precios: { corte: 29, color: 41 } }, { nombre: 'P2', cluster: 'B', ub: 'C', fte: 9, alq: 20, masa: 60, cogs: 12, opex: 8, precios: { corte: 55, color: 75 } }],
};
const datos = (x = {}) => ({ ...K.nueva(R), ub: 'K', renta: 1000, comE: 'si', com: 100, ibiE: 'si', ibi: 1200, royalty: 500, ventas: 12100, tk: 400, pprod: 5, psc: 10,
  w: [{ n: 'T', p: 'Titular (estilista)', h: 40, b: 18000 }, { n: 'E', p: 'Estilista', h: 40, b: 18000 }, { n: 'A', p: 'Auxiliar', h: 20, b: 9000 }], sv: { corte: [28, 40], color: [42, 25] }, ...x });

test('el mínimo es el doble del coste anual entre 11 meses', () => {
  const d = datos(); assert.equal(Math.round(K.minimo(d)), Math.round(18000 * 1.32 * 2 / 11));
  assert.equal(Math.round(K.minimo(d, d.w[0])), Math.round(18000 * 2 / 11)); // el titular, sin Seguridad Social de empresa
  assert.equal(Math.round(K.minimo({ ...d, modo: 'teo' }, { p: 'Estilista', h: 20 })), Math.round(9000 * 1.32 * 2 / 11));
});
test('la comisión escalada paga cada porcentaje solo sobre su tramo', () => {
  const d = { c1: 10, c2: 15, c3: 20 };
  for (const [f, e] of [[0.8, 0], [1, 0], [1.25, 25], [1.5, 62.5], [2, 162.5]]) assert.equal(+K.comision(d, f, 1000).toFixed(6), e);
});
test('los tres pagos del local y el reparto por horas', () => {
  const d = datos(); assert.equal(K.alquiler(d), 1200); assert.equal(K.alquiler({ ...d, comE: 'inc', ibiE: 'no' }), 1000);
  const eq = K.equipo(d, 10000, 5, 400); assert.deepEqual(eq.map((x) => x.tk), [200, 200, 0]); assert.equal(eq.reduce((t, x) => t + x.v, 0), 10000);
});
test('sistemas de comisión', () => {
  const c = (x) => K.equipo(datos({ pcomp: 0, ...x }), 10000, 0, 400)[1].c;
  assert.equal(c({ sis: 'cero', pcom: 10 }), 500); assert.equal(c({ sis: 'umbral', pcom: 10, umb: 3000 }), 200);
  assert.equal(c({ sis: 'menos', pcom: 40 }), 500); assert.equal(c({ sis: 'tabla', tr: [[0, 0], [3000, 6], [4500, 10]] }), 500); assert.equal(c({ sis: 'nose' }), 0);
});
test('elige el clúster más parecido y respeta el elegido a mano', () => {
  assert.equal(K.calcula(datos(), R).c.clave, 'A'); assert.equal(K.calcula(datos({ cl: 'B' }), R).c.clave, 'B'); assert.equal(K.calcula(datos(), R).hom[0].nombre, 'P1');
});
test('el precio sugerido es el del clúster y nunca baja el suyo', () => {
  const o = K.calcula(datos(), R); assert.deepEqual(o.np, { corte: 30, color: 42 });
});
test('sin precio no hay clúster; un servicio que no hace no cuenta', () => {
  const o = K.calcula(datos({ sv: { corte: [28, 40] } }), R); assert.deepEqual(o.faltaPrecio, ['Color']); assert.equal(o.c, null); assert.equal(o.ac, undefined);
  const x = K.calcula(datos({ sv: { corte: [28, 40], color: [null, 0] } }), R); assert.equal(x.c.clave, 'A'); assert.deepEqual(x.ks, ['corte']); assert.ok(isFinite(x.ac.r));
});
test('sin sueldos usa la masa salarial teórica', () => {
  const d = datos(); d.w[1].b = null; const o = K.calcula(d, R); assert.equal(o.real.per, 6050); assert.equal(o.usa, false);
});
test('la mejora de ventas cuadra con sus partes y el resultado con sus líneas', () => {
  const o = K.calcula(datos(), R); assert.ok(Math.abs(o.ac.v - 12100 - o.dP - o.dL - o.dC - o.dS - o.dR) < 1e-6);
  for (const x of [o.real, o.red, o.ac]) assert.ok(Math.abs(x.r - (x.v - x.per - x.cogs - x.alq - x.otros - x.roy)) < 1e-6);
  assert.ok(o.colorA > 25 && o.colorA <= 30 && o.saludA > 10 && o.saludA <= 80);
});
test('la mejor situación no empeora: por encima del objetivo se queda igual', () => {
  const o = K.calcula(datos({ pprod: 20, psc: 90, sv: { corte: [40, 40], color: [60, 50] }, cl: 'A' }), R); assert.equal(o.pprodA, 20); assert.equal(o.saludA, 90); assert.equal(o.colorA, 50); assert.equal(Math.round(o.dP), 0);
});
test('semáforo: tasa de esfuerzo de calle y de centro comercial', () => {
  const st = (x) => { const d = datos(x), o = K.calcula(d, R); return K.indicadores(d, R, o).find((i) => i.t.startsWith('Tasa')); };
  assert.equal(st({ renta: 1500 }).ob, 12); assert.equal(st({ renta: 1500 }).st, 'bad'); assert.equal(st({ renta: 1500, ub: 'C' }).ob, 15); assert.equal(st({ renta: 1500, ub: 'C' }).st, 'ok');
});
