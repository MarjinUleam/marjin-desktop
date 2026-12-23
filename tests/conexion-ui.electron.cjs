// Login y configuración de servidor reales, con HTTP simulado y perfil aislado sin PostgreSQL.
const { app, BrowserWindow, ipcMain, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

app.disableHardwareAcceleration();
const raiz = path.resolve(__dirname, '..');
const versionAplicacion = require(path.join(raiz, 'package.json')).version;
const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-conexion-ui-'));
app.setPath('userData', path.join(temporal, 'perfil'));
const almacen = { correosRecientes: [] };
const escrituras = [], eliminaciones = [], navegaciones = [], peticiones = [], errores = [];
const eventos = [], autorizacionesSalud = [];
let lecturas = 0, ventana, salud = 'incorrecta', responderSalud, fallaVersion = false;
const servidor = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') { res.end(); return; }
  peticiones.push({ metodo: req.method, ruta: new URL(req.url, 'http://localhost').pathname });
  req.resume();
  if (req.method === 'GET' && req.url === '/nuevo-servidor/') {
    autorizacionesSalud.push(req.headers.authorization);
    const contestar = () => {
      eventos.push({ tipo: 'salud', resultado: salud });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ servicio: salud === 'correcta' ? 'Marjin API' : 'Otro servicio' }));
    };
    if (salud === 'pendiente') responderSalud = contestar;
    else contestar();
    return;
  }
  // Un fallo de infraestructura también puede devolver texto en lugar de JSON.
  res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Internal Server Error');
});

ipcMain.on('store:getSync', (evento, clave) => { evento.returnValue = almacen[clave]; });
ipcMain.handle('app:obtenerVersion', () => {
  if (fallaVersion) throw new Error('Fallo de versión simulado');
  return versionAplicacion;
});
ipcMain.handle('store:get', (_evento, clave) => { lecturas++; return almacen[clave]; });
ipcMain.handle('store:set', (_evento, clave, valor) => {
  eventos.push({ tipo: 'guardar', clave }); escrituras.push(clave); almacen[clave] = valor;
});
ipcMain.handle('store:delete', (_evento, clave) => {
  eventos.push({ tipo: 'eliminar', clave }); eliminaciones.push(clave); delete almacen[clave];
});
ipcMain.handle('app:navegar', (_evento, pagina) => {
  eventos.push({ tipo: 'navegar', pagina }); navegaciones.push(pagina);
});
const leerParcial = archivo => {
  assert.equal(archivo, 'sidebar.html');
  return fs.readFileSync(path.join(raiz, 'src/partials', archivo), 'utf8');
};
ipcMain.on('app:leerParcialSync', (evento, archivo) => { evento.returnValue = leerParcial(archivo); });

const ejecutar = codigo => ventana.webContents.executeJavaScript(codigo);
async function esperar(condicion, descripcion) {
  for (let i = 0; i < 160; i++) {
    if (await condicion()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`No se cumplió: ${descripcion}`);
}
const esperarPantalla = codigo => esperar(() => ejecutar(codigo), codigo);
const escuchar = puerto => new Promise((resolve, reject) => {
  servidor.once('error', reject);
  servidor.listen(puerto, '127.0.0.1', () => { servidor.removeListener('error', reject); resolve(); });
});
const cerrarServidor = () => new Promise((resolve, reject) => {
  if (!servidor.listening) { resolve(); return; }
  servidor.close(error => error ? reject(error) : resolve());
  servidor.closeIdleConnections();
  servidor.closeAllConnections();
});

async function navegarDesde(codigo, pagina) {
  const cantidad = navegaciones.length;
  await ejecutar(codigo);
  await esperar(() => navegaciones.length > cantidad, `navegar a ${pagina}`);
  assert.deepEqual(navegaciones.slice(cantidad), [pagina]);
}

async function guardarCaptura(nombre) {
  await ejecutar('document.fonts.ready');
  await ventana.webContents.capturePage();
  await new Promise(resolve => setTimeout(resolve, 350));
  fs.writeFileSync(path.join(temporal, nombre), (await ventana.webContents.capturePage()).toPNG());
}

function comprobarSinCambios(anterior, desde) {
  assert.deepEqual(almacen, anterior, 'La dirección y la sesión se conservan hasta verificar el servidor y guardar.');
  assert.deepEqual(eventos.slice(desde).filter(e => ['guardar', 'eliminar'].includes(e.tipo)), []);
}

async function comprobarFallo(esperado) {
  await ejecutar("document.getElementById('btn-login').click()");
  await esperarPantalla("!document.getElementById('btn-login').disabled && !document.getElementById('mensaje-error').classList.contains('hidden')");
  const mensaje = await ejecutar("document.getElementById('mensaje-error').textContent");
  assert.equal(mensaje, esperado);
  assert.equal(await ejecutar("document.getElementById('mensaje-error').checkVisibility()"), true);
  assert.doesNotMatch(await ejecutar('document.body.innerText'), /Failed to fetch|Correo o contraseña incorrectos/i);
  assert.equal(await ejecutar("document.getElementById('input-email').value"), 'prueba@example.test');
  assert.equal(await ejecutar("document.getElementById('input-password').value"), 'clave-ficticia-ui');
  assert.deepEqual(escrituras, [], 'Un error de conexión o servidor no debe crear una sesión.');
  assert.deepEqual(eliminaciones, []);
  assert.deepEqual(navegaciones, []);
  assert.equal(almacen.accessToken, undefined);
}

app.whenReady().then(async () => {
  const limite = setTimeout(() => {
    console.error('La prueba de conexión y configuración de servidor excedió su tiempo.');
    servidor.close(); app.exit(1);
  }, 45_000);
  try {
    // Reservar un puerto efímero y cerrarlo permite probar una conexión rechazada real.
    await escuchar(0);
    const puerto = servidor.address().port;
    await cerrarServidor();
    almacen.apiBaseUrl = `http://127.0.0.1:${puerto}`;
    session.defaultSession.webRequest.onBeforeRequest((detalles, responder) => {
      const externa = /^https?:/i.test(detalles.url) && new URL(detalles.url).origin !== `http://127.0.0.1:${puerto}`;
      responder({ cancel: externa });
    });
    ventana = new BrowserWindow({
      show: false, width: 1000, height: 850,
      webPreferences: { preload: path.join(raiz, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    ventana.webContents.on('console-message', evento => {
      if (evento.level === 'error' && !evento.message.includes('net::') && !evento.message.startsWith('Failed to load resource:')) {
        errores.push(evento.message);
      }
    });
    await ventana.loadFile(path.join(raiz, 'src/pages/login.html'));
    await esperar(() => lecturas >= 2, 'inicializar el formulario sin una sesión activa');
    await esperarPantalla(`document.getElementById('login-version').textContent === ${JSON.stringify(`Marjin · v${versionAplicacion}`)}`);
    assert.equal(await ejecutar("document.getElementById('login-version').checkVisibility()"), true);

    // Un fallo del pie de versión no impide iniciar el formulario ni usar el login.
    fallaVersion = true;
    const lecturasAntesFalloVersion = lecturas;
    await ventana.loadFile(path.join(raiz, 'src/pages/login.html'));
    await esperar(() => lecturas >= lecturasAntesFalloVersion + 2, 'inicializar el login aunque falle la versión');
    assert.equal(await ejecutar("document.getElementById('login-version').textContent"), '');
    await ejecutar("document.getElementById('input-email').value='prueba@example.test'; document.getElementById('input-password').value='clave-ficticia-ui'");
    await comprobarFallo('Error de conexión con el servidor.');
    assert.deepEqual(peticiones, [], 'El primer intento debe dirigirse a un puerto cerrado.');

    // El mismo destino ahora responde, pero falla internamente: no es un error de credenciales.
    await escuchar(puerto);
    await comprobarFallo('Error del servidor. Intenta nuevamente.');
    assert.deepEqual(peticiones, [{ metodo: 'POST', ruta: '/api/v1/auth/login' }]);

    // Desde el login se puede revisar la conexión existente sin borrar la sesión.
    fallaVersion = false;
    const lecturasAntes = lecturas;
    await ventana.loadFile(path.join(raiz, 'src/pages/login.html'));
    await esperar(() => lecturas >= lecturasAntes + 2, 'inicializar el login para configurar el servidor');
    await esperarPantalla(`document.getElementById('login-version').textContent === ${JSON.stringify(`Marjin · v${versionAplicacion}`)}`);
    assert.equal(await ejecutar("document.getElementById('btn-configurar-servidor').checkVisibility()"), true);
    await guardarCaptura('login-configurar-servidor.png');
    await ejecutar("document.documentElement.classList.add('dark')");
    await guardarCaptura('login-logo-oscuro.png');
    await ejecutar("document.documentElement.classList.remove('dark')");
    await navegarDesde("document.getElementById('btn-configurar-servidor').click()", 'configurar_servidor.html');
    almacen.accessToken = 'token-ficticio-del-servidor-anterior';
    almacen.usuarioActual = { id: 7, nombre: 'Usuaria de prueba', rol: 'gerente' };
    const anterior = structuredClone(almacen);
    await ventana.loadFile(path.join(raiz, 'src/pages/configurar_servidor.html'));
    assert.equal(await ejecutar("document.getElementById('input-url').value"), anterior.apiBaseUrl);
    assert.equal(await ejecutar("document.getElementById('btn-tipo-local').getAttribute('aria-pressed')"), 'true');
    assert.equal(await ejecutar("document.querySelectorAll('.tipo-servidor[aria-pressed=true]').length"), 1);
    assert.equal(await ejecutar("document.getElementById('btn-volver-login').checkVisibility()"), true);
    await guardarCaptura('servidor-precargado.png');
    const antesVolver = eventos.length, peticionesAntesVolver = peticiones.length;
    await navegarDesde("document.getElementById('input-url').value='http://192.0.2.44:8000'; document.getElementById('btn-volver-login').click()", 'login.html');
    comprobarSinCambios(anterior, antesVolver);
    assert.equal(peticiones.length, peticionesAntesVolver, 'Volver sin guardar no debe probar ni cambiar la dirección.');

    // La elección inicial refleja también una dirección de red o una URL pública guardadas.
    for (const [url, tipo] of [['http://192.0.2.44:8000', 'red'], ['https://api.marjin.example.test', 'nube']]) {
      almacen.apiBaseUrl = url;
      await ventana.loadFile(path.join(raiz, 'src/pages/configurar_servidor.html'));
      assert.equal(await ejecutar("document.getElementById('input-url').value"), url);
      assert.equal(await ejecutar(`document.getElementById('btn-tipo-${tipo}').getAttribute('aria-pressed')`), 'true');
      assert.equal(await ejecutar("document.querySelectorAll('.tipo-servidor[aria-pressed=true]').length"), 1);
    }
    almacen.apiBaseUrl = anterior.apiBaseUrl;
    await ventana.loadFile(path.join(raiz, 'src/pages/configurar_servidor.html'));

    // Ni una URL inválida ni otro servicio HTTP pueden reemplazar el destino ni la sesión.
    const antesErrores = eventos.length, peticionesAntesError = peticiones.length, navegacionesAntesErrores = navegaciones.length;
    await ejecutar("document.getElementById('input-url').value='ftp://127.0.0.1'; document.getElementById('btn-continuar').click()");
    await esperarPantalla("!document.getElementById('mensaje-error').classList.contains('hidden')");
    assert.match(await ejecutar("document.getElementById('mensaje-error').textContent"), /dirección válida/);
    assert.equal(peticiones.length, peticionesAntesError, 'Una URL inválida no debe provocar una petición.');
    comprobarSinCambios(anterior, antesErrores);
    const nuevaUrl = `${anterior.apiBaseUrl}/nuevo-servidor`;
    await ejecutar(`document.getElementById('input-url').value=${JSON.stringify(nuevaUrl)}; document.getElementById('btn-continuar').click()`);
    await esperarPantalla("!document.getElementById('btn-continuar').disabled && !document.getElementById('mensaje-error').classList.contains('hidden')");
    assert.match(await ejecutar("document.getElementById('mensaje-error').textContent"), /no parece ser un servidor de Marjin/);
    comprobarSinCambios(anterior, antesErrores);
    assert.equal(navegaciones.length, navegacionesAntesErrores, 'Los errores de configuración no deben navegar.');

    // Se mantiene todo intacto mientras la comprobación sigue pendiente; después se limpia la sesión antigua.
    salud = 'pendiente';
    const antesExito = eventos.length, navegacionesAntes = navegaciones.length;
    await ejecutar("document.getElementById('btn-continuar').click()");
    await esperar(() => typeof responderSalud === 'function', 'recibir la comprobación pendiente');
    comprobarSinCambios(anterior, antesExito);
    assert.equal(await ejecutar("document.getElementById('btn-continuar').disabled && document.getElementById('btn-volver-login').disabled"), true);
    await ejecutar("document.getElementById('btn-volver-login').click()");
    assert.equal(navegaciones.length, navegacionesAntes);
    salud = 'correcta'; responderSalud();
    await esperar(() => navegaciones.length > navegacionesAntes, 'guardar el servidor comprobado y volver al login');
    assert.deepEqual(eventos.slice(antesExito), [
      { tipo: 'salud', resultado: 'correcta' },
      { tipo: 'eliminar', clave: 'accessToken' },
      { tipo: 'eliminar', clave: 'usuarioActual' },
      { tipo: 'guardar', clave: 'apiBaseUrl' },
      { tipo: 'navegar', pagina: 'login.html' },
    ]);
    assert.equal(almacen.apiBaseUrl, nuevaUrl);
    assert.equal(almacen.accessToken, undefined);
    assert.equal(almacen.usuarioActual, undefined);
    assert.deepEqual(almacen.correosRecientes, anterior.correosRecientes);
    assert.deepEqual(autorizacionesSalud, [undefined, undefined], 'La prueba del destino nuevo no debe enviar el token del servidor anterior.');

    // En un equipo sin servidor configurado se propone localhost y no aparece Volver.
    delete almacen.apiBaseUrl;
    const primeraInstalacion = structuredClone(almacen), antesInstalacion = eventos.length;
    await ventana.loadFile(path.join(raiz, 'src/pages/configurar_servidor.html'));
    assert.equal(await ejecutar("document.getElementById('input-url').value"), 'http://localhost:8000');
    assert.equal(await ejecutar("document.getElementById('btn-tipo-local').getAttribute('aria-pressed')"), 'true');
    assert.equal(await ejecutar("document.getElementById('btn-volver-login').checkVisibility()"), false);
    comprobarSinCambios(primeraInstalacion, antesInstalacion);
    assert.deepEqual(errores, []);
    console.log('Conexión UI: errores en español, acceso desde login, URL y tipo precargados, volver sin guardar, validación previa y cambio de servidor con limpieza ordenada de sesión; primera instalación sin Volver.');
    console.log(`Capturas: ${temporal}`);
    clearTimeout(limite); ventana.destroy(); await cerrarServidor(); app.exit(0);
  } catch (error) {
    console.error(error, errores);
    clearTimeout(limite); await cerrarServidor(); app.exit(1);
  }
});
