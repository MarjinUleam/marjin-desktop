// Interfaz real del actualizador con API y perfil locales, sin instalar ni acceder a PostgreSQL.
const { app, BrowserWindow, ipcMain, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');

app.disableHardwareAcceleration();
const raiz = path.resolve(__dirname, '..');
const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-actualizaciones-ui-'));
app.setPath('userData', path.join(temporal, 'perfil'));
const usuario = { id: 1, nombre: 'Gerente Prueba', rol: 'gerente' };
const almacen = { accessToken: 'sesion-ficticia', usuarioActual: usuario };
const peticiones = [], errores = [], navegaciones = [];
let estado = null, lecturasEstado = 0, instalaciones = 0, descargas = 0, ventana;

const servidor = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const ruta = new URL(req.url, 'http://localhost').pathname;
  peticiones.push({ metodo: req.method, ruta });
  if (req.method !== 'GET') {
    res.writeHead(405); res.end(JSON.stringify({ detail: 'La prueba no admite modificaciones.' })); return;
  }
  let respuesta;
  if (ruta === '/api/v1/dinero/cuentas') {
    respuesta = [{ id: 1, nombre: 'Caja de prueba', tipo: 'caja', activa: true, saldo: '0', saldo_inicial: '0' }];
  } else if (ruta === '/api/v1/usuarios') {
    respuesta = [{ ...usuario, activo: true, rol: { codigo: 'gerente' } }];
  } else if (ruta === '/api/v1/mensajes/no-leidos') {
    respuesta = { total: 0 };
  } else if (['/api/v1/dinero/movimientos', '/api/v1/notificaciones', '/api/v1/clientes'].includes(ruta)) {
    respuesta = [];
  } else {
    res.writeHead(404); res.end(JSON.stringify({ detail: 'Ruta no incluida en la prueba.' })); return;
  }
  res.end(JSON.stringify(respuesta));
});

ipcMain.on('store:getSync', (evento, clave) => { evento.returnValue = almacen[clave]; });
ipcMain.on('app:leerParcialSync', (evento, archivo) => {
  assert.equal(archivo, 'sidebar.html');
  evento.returnValue = fs.readFileSync(path.join(raiz, 'src/partials', archivo), 'utf8');
});
ipcMain.handle('store:get', (_evento, clave) => almacen[clave]);
ipcMain.handle('store:set', (_evento, clave, valor) => { almacen[clave] = valor; });
ipcMain.handle('store:delete', (_evento, clave) => { delete almacen[clave]; });
ipcMain.handle('app:navegar', (_evento, pagina) => { navegaciones.push(pagina); });
ipcMain.handle('app:obtenerVersion', () => '1.0.17');
ipcMain.handle('app:actualizarFondoVentana', () => {});
ipcMain.handle('actualizacion:obtenerEstado', () => { lecturasEstado++; return estado; });
ipcMain.handle('actualizacion:instalarYReiniciar', () => { instalaciones++; return true; });
ipcMain.handle('actualizacion:descargar', () => {
  descargas++;
  publicarEstado({ version: '1.0.18', lista: false, descargando: true, porcentaje: 0 });
});

function publicarEstado(nuevo) {
  estado = nuevo;
  ventana.webContents.send('actualizacion:estado', nuevo);
}
const ejecutar = codigo => ventana.webContents.executeJavaScript(codigo);
async function esperar(condicion, descripcion) {
  for (let i = 0; i < 160; i++) {
    if (await condicion()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`No se cumplió: ${descripcion}`);
}
const esperarPantalla = codigo => esperar(() => ejecutar(codigo), codigo);
async function cargarPantalla() {
  const lecturasAnteriores = lecturasEstado;
  await ventana.loadFile(path.join(raiz, 'src/pages/dinero.html'));
  await esperarPantalla("document.getElementById('filtro-cuenta')?.options.length === 2");
  await esperar(() => lecturasEstado > lecturasAnteriores, 'recuperar estado al cargar la página');
}

app.whenReady().then(async () => {
  const limite = setTimeout(() => {
    console.error('La prueba de interfaz de actualizaciones excedió su tiempo.');
    servidor.close(); app.exit(1);
  }, 45_000);
  try {
    await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve));
    almacen.apiBaseUrl = `http://127.0.0.1:${servidor.address().port}`;
    session.defaultSession.webRequest.onBeforeRequest((detalles, responder) => {
      const externa = /^https?:/i.test(detalles.url) && !detalles.url.startsWith(`${almacen.apiBaseUrl}/`);
      responder({ cancel: externa });
    });
    ventana = new BrowserWindow({
      show: false, width: 1440, height: 1000,
      webPreferences: { preload: path.join(raiz, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    ventana.webContents.on('console-message', evento => {
      if (evento.level === 'error' && !evento.message.includes('net::')) errores.push(evento.message);
    });
    await cargarPantalla();
    assert.equal(await ejecutar("document.getElementById('nombre-usuario').textContent"), 'Gerente');
    assert.equal(await ejecutar("document.getElementById('banner-actualizacion')"), null);

    publicarEstado({ version: '1.0.18', lista: false, descargando: true, porcentaje: 42 });
    await esperarPantalla("document.getElementById('banner-actualizacion')?.textContent.includes('42%')");
    assert.equal(await ejecutar("document.getElementById('btn-actualizar-ahora')"), null);
    assert.equal(instalaciones, 0);

    publicarEstado({ version: '1.0.18', lista: true, descargando: false, porcentaje: 100 });
    await esperarPantalla("document.getElementById('btn-actualizar-ahora')?.textContent === 'Reiniciar ahora'");
    assert.equal(instalaciones, 0);
    await cargarPantalla();
    await esperarPantalla("document.getElementById('btn-actualizar-ahora')?.textContent === 'Reiniciar ahora'");
    assert.equal(instalaciones, 0, 'Recargar la página no debe instalar la actualización.');
    await ejecutar("document.getElementById('btn-actualizar-ahora').click()");
    await esperar(() => instalaciones === 1, 'instalar únicamente tras el clic');
    assert.equal(await ejecutar("document.getElementById('btn-actualizar-ahora').disabled"), true);

    publicarEstado({ version: '1.0.18', lista: false, descargando: false, error: true });
    await esperarPantalla("document.getElementById('btn-actualizar-ahora')?.textContent === 'Reintentar'");
    await ejecutar("document.getElementById('btn-actualizar-ahora').click()");
    await esperar(() => descargas === 1, 'reintentar la descarga mediante IPC');
    await esperarPantalla("document.getElementById('banner-actualizacion')?.textContent.includes('0%')");
    assert.equal(instalaciones, 1);

    publicarEstado(null);
    await esperarPantalla("!document.getElementById('banner-actualizacion')");
    await cargarPantalla();
    assert.equal(await ejecutar("document.getElementById('banner-actualizacion')"), null);
    assert.equal(almacen.accessToken, 'sesion-ficticia');
    assert.deepEqual(almacen.usuarioActual, usuario);
    assert.deepEqual(navegaciones, []);
    assert.ok(peticiones.length > 0);
    assert.ok(peticiones.every(peticion => peticion.metodo === 'GET'));
    assert.deepEqual(errores, []);
    console.log('Interfaz de actualizaciones: progreso, recuperación al recargar, reinicio por clic, reintento y limpieza correctos. Sin instalación ni cambios en datos reales.');
    clearTimeout(limite); ventana.destroy(); servidor.close(); app.exit(0);
  } catch (error) {
    console.error(error, errores);
    clearTimeout(limite); servidor.close(); app.exit(1);
  }
});
