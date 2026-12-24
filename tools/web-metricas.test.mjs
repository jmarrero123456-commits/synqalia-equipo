// node --test tools/web-metricas.test.mjs · cifras inventadas
import test from 'node:test';
import assert from 'node:assert/strict';
import { tandas, ordenar, elegirSitio, fechasBusqueda, ordenarBusquedas } from '../supabase/functions/web-metricas/informe.ts';

const f = (d, ...m) => ({ dimensionValues: [].concat(d).map((value) => ({ value })), metricValues: m.map((v) => ({ value: String(v) })) });
const r = (...rows) => ({ rows });
const PAG = [{ ruta: '/nuevo-look-las-arenas/', local_id: 1, nombre: 'Las Arenas', reserva: 'nuevolooklasarenas.com' }, { ruta: '/nuevo-look-7palmas/', local_id: 2, nombre: '7 Palmas', reserva: 'nuevolookpalmas.com' }];

test('como mucho 5 informes por petición y sin solapar periodos', () => {
  const t = tandas(28);
  assert.ok(t.every((x) => x.requests.length <= 5));
  assert.deepEqual(t[0].requests[0].dateRanges.map((x) => [x.startDate, x.endDate]), [['28daysAgo', 'yesterday'], ['56daysAgo', '29daysAgo']]);
});
test('totales por nombre de periodo, salones y clics de reserva', () => {
  const d = ordenar([
    r(f('antes', 50, 1, 60, 70, 30, 0.5), f('actual', 100, 2, 120, 140, 65, 0.6)), r(f('20261201', 10, 12)),
    r(f('/cita-previa/', 40, 30), f('/nuevo-look-las-arenas/', 20, 15), f('/nuevo-look-las-arenas', 5, 4)), r(f('Direct', 9)), r(f('mobile', 9)), r(f('Telde', 3)), r(f('google / organic', 7)),
    r(f('www.nuevolookpalmas.com', 6), f('nuevolookpalmas.com', 1)),
  ], PAG);
  assert.equal(d.total.personas, 100); assert.equal(d.antes.personas, 50);
  assert.deepEqual(d.dias, [['2026-12-01', 10, 12]]);
  assert.equal(d.cita.personas, 30);
  assert.deepEqual(d.salones.map((s) => [s.vistas, s.personas, s.reservas]), [[25, 15, 0], [0, 0, 7]]);
});
test('sin datos no falla', () => { const d = ordenar([{}, {}, {}, {}, {}, {}, {}, {}], PAG); assert.equal(d.total.personas, 0); assert.equal(d.antes, null); assert.equal(d.mide_clics, false); });
test('Search Console: sitio correcto y fechas', () => {
  const s = (siteUrl, permissionLevel = 'siteOwner') => ({ siteUrl, permissionLevel });
  assert.equal(elegirSitio([s('https://otra.com/'), s('https://www.nl.com/')], 'nl.com'), 'https://www.nl.com/');
  assert.equal(elegirSitio([s('https://nl.com/'), s('sc-domain:nl.com')], 'nl.com'), 'sc-domain:nl.com');
  assert.equal(elegirSitio([s('https://nl.com/', 'siteUnverifiedUser')], 'nl.com'), null);
  assert.deepEqual(fechasBusqueda(7, new Date('2026-12-24T10:00:00Z')), { startDate: '2026-12-15', endDate: '2026-12-21' });
  assert.equal(ordenarBusquedas({}, {}).total.clics, 0);
});
