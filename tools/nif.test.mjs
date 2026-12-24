// node --test tools/nif.test.mjs · Números de ejemplo, no son de nadie de Synqalia
import test from 'node:test';
import assert from 'node:assert/strict';
import { limpiaNif, tipoNif } from '../nif.js';

test('acepta CIF, NIF y NIE con su letra', () => {
  for (const [t, tipo] of [['B64717838', 'cif'], ['J99216582', 'cif'], ['12345678Z', 'nif'], ['X2482300W', 'nie'], ['M1234567L', 'nif']]) assert.equal(tipoNif(t), tipo, t);
});
test('da igual cómo se escriba', () => {
  assert.equal(limpiaNif(' es b-64.717.838 '), 'B64717838');
  assert.equal(tipoNif('12.345.678-z'), 'nif');
  assert.equal(tipoNif('x-2482300-w'), 'nie');
});
test('rechaza letras, dígitos o largos que no cuadran', () => {
  for (const t of ['', 'B64717839', '12345678A', 'X2482300A', 'M1234567A', '1234567Z', 'B647178380', 'O1234567L', 'hola']) assert.equal(tipoNif(t), '', t);
});
