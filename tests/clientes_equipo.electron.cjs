const { app, BrowserWindow, ipcMain, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

app.disableHardwareAcceleration();
const raiz = path.resolve(__dirname, '..');
const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-clientes-equipo-ui-'));
app.setPath('userData', path.join(temporal, 'perfil'));
const almacen = { accessToken: 'token-de-prueba', usuarioActual: { id: 1, nombre: 'Gerente', rol: 'gerente' } };
const clientes = [
  { id: 10, nombre_cliente: 'Cliente de Ana', ruc_cedula: '0999999999001', usuario_responsable_id: 2, responsable_nombre: 'Ana', equipo_responsable: false },
  { id: 11, nombre_cliente: 'Cliente de Beto', ruc_cedula: '0999999998', usuario_responsable_id: 3, responsable_nombre: 'Beto', equipo_responsable: false },
];
const peticiones = [], errores = [];
const servidor = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method === 'OPTIONS') { res.end(); return; }
  try {
    const ruta = new URL(req.url, 'http://localhost').pathname;
    let cuerpo = ''; for await (const parte of req) cuerpo += parte;
    const datos = cuerpo ? JSON.parse(cuerpo) : null;
    peticiones.push({ metodo: req.method, ruta, datos });
    let respuesta = [];
    if (ruta === '/api/v1/clientes/compartir-equipo' && req.method === 'PATCH') {
      const pendientes = clientes.filter(c => !c.equipo_responsable);
      pendientes.forEach(c => { c.equipo_responsable = true; c.responsable_nombre = 'Todo el equipo'; });
      respuesta = { actualizados: pendientes.length };
    } else if (/\/clientes\/\d+\/reasignar$/.test(ruta)) {
      const c = clientes.find(c => c.id === Number(ruta.split('/')[4]));
      c.equipo_responsable = datos.equipo_responsable;
      if (!datos.equipo_responsable) c.usuario_responsable_id = datos.nuevo_responsable_id;
      c.responsable_nombre = c.equipo_responsable ? 'Todo el equipo' : 'Ana';
      respuesta = c;
    } else if (ruta === '/api/v1/clientes' && req.method === 'POST') {
      respuesta = { ...datos, id: 12, usuario_responsable_id: 1, responsable_nombre: 'Todo el equipo' };
      clientes.push(respuesta);
    } else if (ruta === '/api/v1/clientes') respuesta = clientes;
    else if (ruta === '/api/v1/usuarios') respuesta = [
      { id: 1, nombre: 'Gerente', activo: true, rol: { codigo: 'gerente' } },
      { id: 2, nombre: 'Ana', activo: true, rol: { codigo: 'trabajador' } },
    ];
    res.end(JSON.stringify(respuesta));
  } catch (error) {
    errores.push(error.message); res.statusCode = 500; res.end(JSON.stringify({ detail: error.message }));
  }
});
ipcMain.on('store:getSync', (e, clave) => { e.returnValue = almacen[clave]; });
ipcMain.on('app:leerParcialSync', (e, archivo) => { e.returnValue = fs.readFileSync(path.join(raiz, 'src/partials', archivo), 'utf8'); });
ipcMain.handle('store:get', (_, clave) => almacen[clave]);
ipcMain.handle('store:set', (_, clave, valor) => { almacen[clave] = valor; });
ipcMain.handle('store:delete', (_, clave) => { delete almacen[clave]; });
ipcMain.handle('actualizacion:obtenerEstado', () => null);
ipcMain.handle('app:obtenerVersion', () => 'qa-clientes-equipo');
ipcMain.handle('app:actualizarFondoVentana', () => {});
ipcMain.handle('app:navegar', () => {});

let ventana;
const js = codigo => ventana.webContents.executeJavaScript(codigo);
async function hasta(codigo) {
  for (let i = 0; i < 150; i++) {
    if (await js(codigo)) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('No se cumplió: ' + codigo);
}
async function abrir() {
  await ventana.loadFile(path.join(raiz, 'src/pages/clientes.html'));
  await hasta("document.querySelectorAll('[data-reasignar]').length > 0 || document.querySelectorAll('[data-editar]').length > 0");
  await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
}
app.whenReady().then(async () => {
  const limite = setTimeout(() => { servidor.close(); app.exit(1); }, 45000);
  try {
    await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve));
    almacen.apiBaseUrl = `http://127.0.0.1:${servidor.address().port}`;
    session.defaultSession.webRequest.onBeforeRequest((detalles, responder) => {
      responder({ cancel: /^https?:/i.test(detalles.url) && !detalles.url.startsWith(`${almacen.apiBaseUrl}/`) });
    });
    ventana = new BrowserWindow({ show: false, width: 1280, height: 1000,
      webPreferences: { preload: path.join(raiz, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    ventana.webContents.on('console-message', e => {
      if (e.level === 'error' && !e.message.includes('net::') && !e.message.startsWith('Failed to load resource:')) errores.push(e.message);
    });
    await abrir();
    const capturas = path.join(temporal, 'capturas');
    fs.mkdirSync(capturas);
    fs.writeFileSync(path.join(capturas, 'clientes-gerente.png'), (await ventana.webContents.capturePage()).toPNG());
    assert.equal(await js("document.getElementById('btn-compartir-clientes').classList.contains('hidden')"), false);
    await hasta('usuariosCache.length === 2');
    await js("document.querySelector('[data-reasignar=\"10\"]').click()");
    assert.equal(await js("document.getElementById('ra-usuario-id').value"), '2');
    await js("document.getElementById('ra-usuario-id').value='equipo';document.getElementById('ra-guardar').click()");
    await hasta("document.getElementById('tabla-clientes').innerText.includes('Todo el equipo')");
    assert.deepEqual(peticiones.find(p => p.ruta.endsWith('/10/reasignar')).datos,
      { nuevo_responsable_id: null, equipo_responsable: true });
    // La selección individual sigue disponible y elimina la responsabilidad de equipo.
    await js("document.querySelector('[data-reasignar=\"10\"]').click()");
    assert.equal(await js("document.getElementById('ra-usuario-id').value"), 'equipo');
    await js("document.getElementById('ra-usuario-id').value='2';document.getElementById('ra-guardar').click()");
    await hasta("!document.getElementById('tabla-clientes').innerText.includes('Todo el equipo')");
    // Cancelar no modifica clientes; confirmar envía una sola petición por lote.
    await js("window.confirm=()=>false;document.getElementById('btn-compartir-clientes').click()");
    assert.equal(peticiones.filter(p => p.ruta.endsWith('/compartir-equipo')).length, 0);
    await js("window.confirm=()=>true;document.getElementById('btn-compartir-clientes').click();document.getElementById('btn-compartir-clientes').click()");
    await hasta("clientesCache.every(c => c.equipo_responsable) && !document.getElementById('btn-compartir-clientes').disabled");
    assert.equal(peticiones.filter(p => p.ruta.endsWith('/compartir-equipo')).length, 1);
    await js("document.getElementById('btn-nuevo-cliente').click();document.getElementById('nc-nombre').value='Nuevo compartido';document.getElementById('nc-ruc').value='0991234567001';document.getElementById('nc-responsabilidad').value='equipo';document.getElementById('nc-guardar').click()");
    await hasta('clientesCache.length === 3');
    assert.equal(peticiones.find(p => p.ruta === '/api/v1/clientes' && p.metodo === 'POST').datos.equipo_responsable, true);
    ventana.setSize(1024, 768);
    await js("document.getElementById('btn-nuevo-cliente').click()");
    await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    assert.equal(await js("document.querySelector('#modal-nuevo-cliente > div').getBoundingClientRect().bottom <= innerHeight"), true);
    fs.writeFileSync(path.join(capturas, 'nuevo-cliente.png'), (await ventana.webContents.capturePage()).toPNG());
    almacen.usuarioActual = { id: 3, nombre: 'Beto', rol: 'trabajador' };
    await abrir();
    assert.equal(await js("document.getElementById('btn-compartir-clientes').classList.contains('hidden')"), true);
    assert.equal(await js("document.getElementById('nc-responsabilidad-wrap').classList.contains('hidden')"), true);
    assert.equal(await js("document.querySelectorAll('[data-reasignar]').length"), 0);
    assert.match(await js("document.getElementById('tabla-clientes').innerText"), /Todo el equipo/);
    assert.deepEqual(errores, []);
    console.log(`OK: compartir por cliente, revertir, cancelar y confirmar lote, alta compartida y vista de trabajadora. Capturas: ${capturas}`);
    ventana.destroy(); servidor.close(); clearTimeout(limite); app.exit(0);
  } catch (error) {
    console.error(error); console.error(errores); servidor.close(); clearTimeout(limite); app.exit(1);
  }
});
