const test = require('node:test');
const assert = require('node:assert');
const { esCedulaValida, esRucValido } = require('../src/js/identificacion.js');

test('cédulas válidas e inválidas', () => {
  for (const c of ['1710034065', '0926687856', '3050000003']) assert.ok(esCedulaValida(c), c);
  for (const c of ['1710034064', '2510034063', '0010034065', '1760034060', '171003406', '17100A4065', '']) {
    assert.ok(!esCedulaValida(c), c);
  }
});

test('RUC', () => {
  for (const r of ['1710034065001', '1790012345001', '1760001550001']) assert.ok(esRucValido(r), r);
  for (const r of ['1710034064001', '1710034065000', '1770012345001', '1710034065']) assert.ok(!esRucValido(r), r);
});
