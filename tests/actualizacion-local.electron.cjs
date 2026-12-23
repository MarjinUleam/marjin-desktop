// Prueba opcional del instalador real: descarga por HTTP local, sin ejecutarlo.
const { app } = require('electron');
app.disableHardwareAcceleration();
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const yaml = require('js-yaml');
const { NsisUpdater } = require('electron-updater');
const { ElectronHttpExecutor } = require('electron-updater/out/electronHttpExecutor');
const { crearControlActualizaciones } = require('../actualizaciones.cjs');

const raiz = path.join(__dirname, '..');
const dist = path.join(raiz, 'dist');
const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-descarga-local-'));
app.setPath('userData', path.join(temporal, 'perfil'));
const metadata = yaml.load(fs.readFileSync(path.join(dist, 'latest.yml'), 'utf8'));
const instalador = path.join(dist, `Marjin Setup ${metadata.version}.exe`);
const solicitudes = [];
const server = http.createServer((req, res) => {
  const nombre = new URL(req.url, 'http://localhost').pathname;
  solicitudes.push(nombre);
  const archivo = nombre === '/latest.yml' ? path.join(dist, 'latest.yml')
    : nombre === `/${metadata.path}` ? instalador : null;
  if (!archivo) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Length': fs.statSync(archivo).size });
  fs.createReadStream(archivo).pipe(res);
});

app.whenReady().then(async () => {
  let temporizador;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let instalacionAlCerrar = null;
    const adapter = {
      version: '1.0.16', name: 'Marjin prueba local', isPackaged: true,
      appUpdateConfigPath: path.join(dist, 'win-unpacked/resources/app-update.yml'),
      userDataPath: path.join(temporal, 'perfil'), baseCachePath: path.join(temporal, 'cache'),
      whenReady: () => app.whenReady(),
      onQuit: callback => { instalacionAlCerrar = callback; },
      quit: () => { throw new Error('La prueba no puede cerrar para instalar'); },
      relaunch: () => { throw new Error('La prueba no puede reiniciar'); },
    };
    const updater = new NsisUpdater(null, adapter);
    updater.logger = { info() {}, warn() {}, error() {} };
    updater.httpExecutor = new ElectronHttpExecutor();
    updater.disableDifferentialDownload = true;
    updater.disableWebInstaller = true;
    updater.setFeedURL({ provider: 'generic', url: `http://127.0.0.1:${server.address().port}` });
    updater.quitAndInstall = () => { throw new Error('No debe instalar sin un clic'); };
    const control = crearControlActualizaciones({ updater, habilitado: true, versionActual: adapter.version, notificar() {} });
    const listo = new Promise((resolve, reject) => {
      updater.once('update-downloaded', resolve);
      updater.once('error', reject);
      temporizador = setTimeout(() => reject(new Error('La descarga local excedió el tiempo de prueba')), 45_000);
    });
    const consulta = await control.verificar();
    assert.deepEqual(consulta, { hayActualizacion: true, version: metadata.version });
    await listo;
    // El handler de cierre lo agrega la biblioteca al completar la descarga.
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(control.obtenerEstado().lista, true);
    assert.equal(typeof instalacionAlCerrar, 'function');
    assert.equal(crypto.createHash('sha512').update(fs.readFileSync(updater.installerPath)).digest('base64'), metadata.sha512);
    assert.ok(solicitudes.includes('/latest.yml'));
    assert.ok(solicitudes.includes(`/${metadata.path}`));
    console.log(`Actualizador real: detectó ${metadata.version}, descargó el instalador y verificó SHA-512 por HTTP local. Instalación no ejecutada.`);
    clearTimeout(temporizador);
    server.close();
    app.exit(0);
  } catch (error) {
    clearTimeout(temporizador);
    console.error(error);
    server.close();
    app.exit(1);
  }
});
