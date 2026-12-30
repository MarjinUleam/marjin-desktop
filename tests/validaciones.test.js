const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { esNombreValido, esCelularValido, sumarAnios, errorDeMonto } = require('../src/js/validaciones.js');

test('nombres de persona', () => {
  for (const bueno of ["María D'Angelo Agüero", 'José-Luis Ñandú', 'Ma. José Pérez']) assert.ok(esNombreValido(bueno), bueno);
  for (const malo of ['', 'Al', 'Ana 123', '...', '<b>Ana</b>']) assert.ok(!esNombreValido(malo), malo);
});

test('celulares de Ecuador', () => {
  assert.ok(esCelularValido('0991234567'));
  for (const malo of ['', '991234567', '0221234567', '09912345678', '09-9123456']) assert.ok(!esCelularValido(malo), malo);
});

test('sumar años respeta el 29 de febrero', () => {
  assert.equal(sumarAnios('2028-02-29', 1), '2029-02-28');
  assert.equal(sumarAnios('2026-12-29', -18), '2008-12-29');
});

test('montos', () => {
  const campo = (value, validity = {}, min = '0.01') => ({ value, validity, min });
  assert.equal(errorDeMonto(campo('5.50'), 'Monto'), null);
  assert.equal(errorDeMonto(campo(''), 'Monto'), null);
  assert.match(errorDeMonto(campo(''), 'Monto', { obligatorio: true }), /obligatorio/);
  assert.match(errorDeMonto(campo('', { badInput: true }), 'Monto'), /número válido/);
  assert.match(errorDeMonto(campo('-1', { rangeUnderflow: true }), 'Monto'), /mayor que 0/);
  assert.match(errorDeMonto(campo('-1', { rangeUnderflow: true }, '0'), 'Monto'), /negativo/);
  assert.match(errorDeMonto(campo('1.005', { stepMismatch: true }), 'Monto'), /dos decimales/);
  assert.match(errorDeMonto(campo('100000000'), 'Monto'), /demasiado grande/);
});

test('un error de formato nunca se muestra como [object Object]', () => {
  const contexto = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/js/api.js'), 'utf8'), contexto);
  assert.equal(contexto.textoDeError('Título: es obligatorio', 'x'), 'Título: es obligatorio');
  assert.match(contexto.textoDeError([{ msg: 'Field required' }], 'x'), /Revisa los datos/);
  assert.equal(contexto.textoDeError(undefined, 'x'), 'x');
});
