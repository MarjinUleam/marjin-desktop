const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { crearControlActualizaciones } = require('../actualizaciones.cjs');

function preparar(habilitado = true) {
  const updater = new EventEmitter();
  let instalaciones = 0;
  updater.quitAndInstall = () => { instalaciones++; };
  const avisos = [];
  const control = crearControlActualizaciones({ updater, habilitado, versionActual: '1.0.17', notificar: e => avisos.push(e) });
  return { updater, control, avisos, instalaciones: () => instalaciones };
}

test('descarga automática, progreso y espera al cierre o clic sin reiniciar durante el trabajo', async () => {
  const { updater, control, instalaciones } = preparar();
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.equal(updater.allowPrerelease, false);
  assert.equal(updater.allowDowngrade, false);
  assert.equal(control.instalar(), false);
  updater.emit('update-available', { version: '1.0.18' });
  updater.emit('download-progress', { percent: 46.7 });
  assert.equal(control.obtenerEstado().porcentaje, 47);
  updater.emit('update-downloaded', { version: '1.0.18' });
  assert.equal(control.obtenerEstado().lista, true);
  assert.equal(instalaciones(), 0);
  const copia = control.obtenerEstado();
  copia.lista = false;
  assert.equal(control.obtenerEstado().lista, true);
  assert.deepEqual(await control.verificar(), { hayActualizacion: true, version: '1.0.18' });
  assert.equal(control.instalar(), true);
  assert.equal(control.instalar(), false);
  assert.equal(instalaciones(), 1);
});

test('comprobaciones simultáneas comparten consulta y devuelven la versión instalada si está al día', async () => {
  const { updater, control } = preparar();
  let consultas = 0;
  updater.checkForUpdates = async () => { consultas++; return { isUpdateAvailable: false }; };
  const resultados = await Promise.all([control.verificar(), control.verificar()]);
  assert.equal(consultas, 1);
  assert.deepEqual(resultados[0], { hayActualizacion: false, version: '1.0.17' });
});

test('fallo de descarga automática queda recuperable, sin rechazo sin manejar ni consultas duplicadas', async () => {
  const { updater, control } = preparar();
  let rechazar;
  updater.checkForUpdates = async () => {
    updater.emit('update-available', { version: '1.0.18' });
    return { isUpdateAvailable: true, updateInfo: { version: '1.0.18' }, downloadPromise: new Promise((_r, no) => { rechazar = no; }) };
  };
  assert.deepEqual(await control.verificar(), { hayActualizacion: true, version: '1.0.18' });
  rechazar(new Error('Sin conexión'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(control.obtenerEstado().error, true);
  let descargas = 0;
  updater.downloadUpdate = async () => { descargas++; updater.emit('update-downloaded', { version: '1.0.18' }); };
  await Promise.all([control.descargar(), control.descargar()]);
  assert.equal(descargas, 1);
  assert.equal(control.obtenerEstado().lista, true);
});

test('sin conexión la consulta devuelve un error controlado y permite reintentar', async () => {
  const { updater, control, avisos } = preparar();
  updater.checkForUpdates = async () => { updater.emit('error', new Error('Offline')); throw new Error('Offline'); };
  assert.match((await control.verificar()).error, /GitHub/);
  assert.equal(avisos.length, 0);
  updater.checkForUpdates = async () => ({ isUpdateAvailable: false });
  assert.equal((await control.verificar()).hayActualizacion, false);
});

test('ejecutar desde código no consulta GitHub ni intenta instalar', async () => {
  const { updater, control } = preparar(false);
  updater.checkForUpdates = () => { throw new Error('No debe consultar'); };
  assert.match((await control.verificar()).error, /instalada/);
  assert.equal(control.instalar(), false);
  await assert.rejects(control.descargar(), /comprueba/);
});

test('fallo del instalador permite reintentar sin volver a descargar', () => {
  const { updater, control } = preparar();
  updater.emit('update-downloaded', { version: '1.0.18' });
  updater.quitAndInstall = () => { updater.emit('error', new Error('No se pudo abrir el instalador')); };
  assert.equal(control.instalar(), false);
  assert.equal(control.obtenerEstado().lista, true);
  updater.quitAndInstall = () => {};
  assert.equal(control.instalar(), true);
});
