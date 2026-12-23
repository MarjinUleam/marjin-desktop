// Modal real de dinero: el responsable se resuelve por sesión, con API y perfil aislados.
const { app, BrowserWindow, ipcMain, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

app.disableHardwareAcceleration();
const raiz = path.resolve(__dirname, '..');
const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-movimiento-sesion-'));
app.setPath('userData', path.join(temporal, 'perfil'));
const almacen = { accessToken: 'sesion-ficticia-movimiento' };
const peticiones = [], escrituras = [], eliminaciones = [], navegaciones = [], errores = [];
const cuentas = [
  { id: 1, nombre: 'Caja de prueba', tipo: 'caja', activa: true, saldo: '100', saldo_inicial: '100' },
  { id: 3, nombre: 'Banco de prueba', tipo: 'banco', activa: true, saldo: '100', saldo_inicial: '100' },
];
const usuarios = [
  { id: 1, nombre: 'Gerente Prueba', activo: true, rol: { codigo: 'gerente' } },
  { id: 2, nombre: 'Trabajadora Prueba', activo: true, rol: { codigo: 'trabajador' } },
];
let ventana;
const servidor = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const ruta = new URL(req.url, 'http://localhost').pathname;
  let contenido = ''; for await (const fragmento of req) contenido += fragmento;
  const datos = contenido ? JSON.parse(contenido) : null;
  peticiones.push({ metodo: req.method, ruta, datos, usuarioSesion: almacen.usuarioActual.id, autorizacion: req.headers.authorization });
  let respuesta;
  if (req.method === 'POST' && ['/api/v1/dinero/movimientos', '/api/v1/dinero/transferencias', '/api/v1/pagos/42/recibos'].includes(ruta)) {
    respuesta = ruta.endsWith('/transferencias') ? [{ id: 101 }, { id: 102 }] : { id: 101 };
  } else if (req.method === 'GET' && ruta === '/api/v1/dinero/cuentas') {
    respuesta = cuentas;
  } else if (req.method === 'GET' && ruta === '/api/v1/usuarios') {
    respuesta = usuarios;
  } else if (req.method === 'GET' && ['/api/v1/dinero/movimientos', '/api/v1/clientes', '/api/v1/notificaciones'].includes(ruta)) {
    respuesta = [];
  } else if (req.method === 'GET' && ruta === '/api/v1/mensajes/no-leidos') {
    respuesta = { total: 0 };
  } else {
    res.writeHead(404); res.end(JSON.stringify({ detail: 'Ruta no incluida en la prueba.' })); return;
  }
  res.end(JSON.stringify(respuesta));
});

ipcMain.on('store:getSync', (evento, clave) => { evento.returnValue = almacen[clave]; });
ipcMain.handle('store:get', (_evento, clave) => almacen[clave]);
ipcMain.handle('store:set', (_evento, clave, valor) => { escrituras.push(clave); almacen[clave] = valor; });
ipcMain.handle('store:delete', (_evento, clave) => { eliminaciones.push(clave); delete almacen[clave]; });
const leerParcial = archivo => {
  assert.equal(archivo, 'sidebar.html');
  return fs.readFileSync(path.join(raiz, 'src/partials', archivo), 'utf8');
};
ipcMain.on('app:leerParcialSync', (evento, archivo) => { evento.returnValue = leerParcial(archivo); });
ipcMain.handle('app:navegar', (_evento, pagina) => { navegaciones.push(pagina); });
ipcMain.handle('app:obtenerVersion', () => 'prueba');
ipcMain.handle('app:actualizarFondoVentana', () => {});
ipcMain.handle('actualizacion:obtenerEstado', () => null);

const ejecutar = codigo => ventana.webContents.executeJavaScript(codigo);
async function esperar(condicion, descripcion) {
  for (let i = 0; i < 160; i++) {
    if (await condicion()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`No se cumplió: ${descripcion}`);
}
const esperarPantalla = codigo => esperar(() => ejecutar(codigo), codigo);
const contarUsuarios = () => peticiones.filter(p => p.metodo === 'GET' && p.ruta === '/api/v1/usuarios').length;
const enviados = () => peticiones.filter(p => p.metodo === 'POST');

async function probarOperacion(opciones, ruta, tipo) {
  const consultasUsuarios = contarUsuarios();
  const cantidadAnterior = enviados().length;
  await ejecutar(`void abrirModalMovimiento(${JSON.stringify({ monto: 12.5, cuentaId: 1, ...opciones })})`);
  await esperarPantalla("document.getElementById('modal-movimiento')?.checkVisibility()");
  assert.equal(await ejecutar("document.getElementById('mv-responsable')"), null);
  assert.equal(await ejecutar("document.getElementById('mv-wrap-responsable')"), null);
  assert.doesNotMatch(await ejecutar("document.getElementById('modal-movimiento').innerText"), /Quién manejó el dinero/i);
  assert.equal(contarUsuarios(), consultasUsuarios, 'Abrir el modal no debe consultar personas.');
  await ejecutar("document.getElementById('mv-guardar').click()");
  await esperarPantalla("document.getElementById('modal-movimiento').classList.contains('hidden')");
  const nuevos = enviados().slice(cantidadAnterior);
  assert.equal(nuevos.length, 1);
  const peticion = nuevos[0];
  assert.equal(peticion.ruta, ruta);
  assert.ok(peticion.datos.responsable_id == null, 'El servidor debe resolver el responsable desde la sesión.');
  assert.equal(peticion.datos.monto, 12.5);
  assert.equal(peticion.usuarioSesion, almacen.usuarioActual.id);
  assert.equal(peticion.autorizacion, `Bearer ${almacen.accessToken}`);
  if (tipo) assert.equal(peticion.datos.tipo, tipo);
  if (opciones.modo === 'transferencia') {
    assert.equal(peticion.datos.cuenta_origen_id, 1);
    assert.equal(peticion.datos.cuenta_destino_id, 3);
  } else {
    assert.equal(peticion.datos.cuenta_id, 1);
  }
}

app.whenReady().then(async () => {
  const limite = setTimeout(() => {
    console.error('La prueba de atribución de movimientos excedió su tiempo.');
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
    for (const rol of ['gerente', 'trabajador']) {
      const usuario = { id: rol === 'gerente' ? 1 : 2, nombre: rol === 'gerente' ? 'Gerente Prueba' : 'Trabajadora Prueba', rol };
      almacen.usuarioActual = usuario;
      const lecturasMovimientos = peticiones.filter(p => p.metodo === 'GET' && p.ruta === '/api/v1/dinero/movimientos').length;
      await ventana.loadFile(path.join(raiz, 'src/pages/dinero.html'));
      await esperarPantalla("document.getElementById('filtro-cuenta')?.options.length === 3");
      await esperar(() => peticiones.filter(p => p.metodo === 'GET' && p.ruta === '/api/v1/dinero/movimientos').length > lecturasMovimientos, 'terminar la carga inicial de movimientos');
      await probarOperacion({ modo: 'ingreso' }, '/api/v1/dinero/movimientos', 'ingreso');
      await probarOperacion({ modo: 'egreso' }, '/api/v1/dinero/movimientos', 'egreso');
      await probarOperacion({ modo: 'transferencia', fijarModo: true, origenId: 1, destinoId: 3 }, '/api/v1/dinero/transferencias');
      await probarOperacion({ pagoId: 42 }, '/api/v1/pagos/42/recibos');
      assert.deepEqual(almacen.usuarioActual, usuario);
      assert.equal(almacen.accessToken, 'sesion-ficticia-movimiento');
    }
    assert.equal(enviados().length, 8);
    assert.ok(!escrituras.includes('accessToken') && !escrituras.includes('usuarioActual'));
    assert.deepEqual(eliminaciones, []);
    assert.deepEqual(navegaciones, []);
    assert.deepEqual(errores, []);
    console.log('Movimientos reales: ingreso, egreso, transferencia y recibo para gerente y trabajadora sin selector ni consultas extra de usuarios; responsable por sesión y sesión intacta.');
    clearTimeout(limite); ventana.destroy(); servidor.close(); app.exit(0);
  } catch (error) {
    console.error(error, errores);
    clearTimeout(limite); servidor.close(); app.exit(1);
  }
});
