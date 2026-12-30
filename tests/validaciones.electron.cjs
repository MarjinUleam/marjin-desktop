const { app, BrowserWindow, ipcMain, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

app.disableHardwareAcceleration();
const raiz = path.resolve(__dirname, '..');
const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-validaciones-ui-'));
app.setPath('userData', path.join(temporal, 'perfil'));
const almacen = { accessToken: 'token-de-prueba', usuarioActual: { id: 1, nombre: 'Gerente', rol: 'gerente' } };
const peticiones = [], errores = [];
const cuentas = [
  { id: 1, nombre: 'Caja', tipo: 'caja', activo: true, activa: true, saldo: '10.00', saldo_inicial: '0.00' },
  { id: 2, nombre: 'Banco', tipo: 'banco', activo: true, activa: true, saldo: '10.00', saldo_inicial: '0.00' },
];
const servidor = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,OPTIONS');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method === 'OPTIONS') { res.end(); return; }
  for await (const _ of req) { /* se descarta */ }
  const ruta = new URL(req.url, 'http://localhost').pathname;
  if (req.method !== 'GET') peticiones.push(`${req.method} ${ruta}`);
  let respuesta = [];
  if (/\/cuentas$/.test(ruta)) respuesta = cuentas;
  else if (/cuadre/.test(ruta)) respuesta = { fecha: '2026-01-01', cuentas: cuentas.map(c => ({ cuenta_id: c.id, nombre: c.nombre, tipo: c.tipo, saldo_anterior: '0', ingresos: '0', egresos: '0', saldo_sistema: '10.00', cuadre: null })) };
  else if (/\/roles$/.test(ruta)) respuesta = [{ id: 3, codigo: 'trabajador', nombre: 'Trabajador' }];
  else if (/\/usuarios\/me$|\/yo$/.test(ruta)) respuesta = almacen.usuarioActual;
  res.end(JSON.stringify(respuesta));
});
ipcMain.on('store:getSync', (e, clave) => { e.returnValue = almacen[clave]; });
ipcMain.on('app:leerParcialSync', (e, archivo) => { e.returnValue = fs.readFileSync(path.join(raiz, 'src/partials', archivo), 'utf8'); });
ipcMain.handle('store:get', (_, clave) => almacen[clave]);
ipcMain.handle('store:set', (_, clave, valor) => { almacen[clave] = valor; });
ipcMain.handle('store:delete', (_, clave) => { delete almacen[clave]; });
ipcMain.handle('actualizacion:obtenerEstado', () => null);
ipcMain.handle('app:obtenerVersion', () => 'qa-validaciones');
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
async function abrir(pagina) {
  await ventana.loadFile(path.join(raiz, 'src/pages', pagina));
  await hasta("document.readyState === 'complete'");
  await new Promise(resolve => setTimeout(resolve, 400));
}
const poner = (id, valor) => js(`{const e=document.getElementById(${JSON.stringify(id)});e.value=${JSON.stringify(valor)};e.dispatchEvent(new Event('change'));}`);
const texto = id => js(`document.getElementById(${JSON.stringify(id)}).innerText`);
/** Ejecuta el guardado y comprueba que avisa sin enviar nada al servidor. */
async function rechaza(accion, id, patron) {
  await js(accion);
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.match(await texto(id), patron);
  assert.deepEqual(peticiones, [], 'no debe enviarse nada');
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
    // Usuarios: nombre, celular y nacimiento.
    await abrir('usuarios.html');
    await js("document.getElementById('modal-error').closest('.hidden')?.classList.remove('hidden')");
    await js("{const s=document.getElementById('nu-rol');s.innerHTML='<option value=\"3\">T</option>';s.value='3';}");
    for (const [id, v] of [['nu-nombre', "María D'Angelo Agüero"], ['nu-cedula', '1710034065'], ['nu-email', 'a@b.co'], ['nu-telefono', '0221234567'], ['nu-fecha-nacimiento', '1995-05-10']]) await poner(id, v);
    await rechaza('crearUsuario()', 'modal-error', /09/);
    await poner('nu-telefono', '0991234567'); await poner('nu-fecha-nacimiento', '2090-01-01');
    await rechaza('crearUsuario()', 'modal-error', /18|nacimiento|edad/i);

    // Tareas: fecha lejana, cobro en cero y filtros cruzados.
    await abrir('tareas.html');
    await js('abrirModalNuevaTarea()');
    await poner('nt-titulo', 'Prueba'); await js("{const s=document.getElementById('nt-usuario');s.innerHTML='<option value=\"2\">Ana</option>';s.value='2';}");
    await poner('nt-vencimiento', '2099-01-01');
    await rechaza('crearTarea()', 'modal-error', /5 años/);
    await poner('nt-vencimiento', ''); await poner('nt-monto', '0');
    await rechaza('crearTarea()', 'modal-error', /mayor que 0/);
    await poner('filtro-vence-desde', '2026-05-10'); await poner('filtro-vence-hasta', '0002-05-01');
    assert.equal(await js("document.getElementById('filtro-vence-desde').value"), '2026-05-10');
    await poner('filtro-vence-hasta', '2026-05-01');
    assert.equal(await js("document.getElementById('filtro-vence-desde').value"), '2026-05-01');

    await abrir('tareas_frecuentes.html');
    await js('abrirModalNueva()'); await poner('tf-nombre', 'X'); await poner('tf-precio', '-1');
    await rechaza('guardarFrecuente()', 'tf-mensaje-error', /negativo/);

    // Dinero: movimiento futuro y caja con saldo negativo.
    await abrir('dinero.html');
    await js("{abrirModalMovimiento({});0}");
    await hasta("document.getElementById('mv-fecha')?.value !== undefined && !document.getElementById('modal-movimiento').classList.contains('hidden')");
    await poner('mv-monto', '5'); await poner('mv-fecha', '2099-01-01');
    await rechaza('guardarMovimiento()', 'mv-error', /futuro/);
    await poner('mv-fecha', '2026-01-05'); await poner('mv-monto', '5.555');
    await rechaza('guardarMovimiento()', 'mv-error', /dos decimales/);
    await js('abrirModalCuentas()'); await poner('cu-nombre', 'Otra caja'); await js("document.getElementById('cu-tipo').value='caja'"); await poner('cu-saldo', '-3');
    await js('guardarCuenta()');
    assert.match(await js('document.body.innerText'), /caja no puede ser negativo/);
    assert.deepEqual(peticiones, []);

    await abrir('cuadre.html');
    await hasta("document.querySelector('[data-cuenta=\"1\"] [data-contado]')");
    await js("document.querySelector('[data-cuenta=\"1\"] [data-contado]').value='-5'");
    await rechaza("guardarFila(document.querySelector('[data-cuenta=\"1\"]'))", 'mensaje-error', /negativo/);
    await poner('cq-fecha', '2099-01-01');
    await hasta("document.getElementById('mensaje-error').innerText.includes('futuro')");
    assert.equal(await js("document.getElementById('cq-fecha').value === hoyISO()"), true);

    await abrir('pagos.html');
    assert.equal(await js("document.getElementById('mes-descarga').value === hoyISO().slice(0, 7)"), true);

    // Configuración: teléfono y dirección del servidor.
    await abrir('configuracion.html');
    await poner('cfg-api-url', 'servidor');
    await rechaza('guardarServidor()', 'msg-servidor', /http/);
    const anterior = almacen.apiBaseUrl;
    await poner('cfg-api-url', anterior);
    await js('guardarServidor()');
    assert.match(await texto('msg-servidor'), /No se guardó/); // responde, pero no es la API de Marjin
    assert.equal(almacen.apiBaseUrl, anterior);

    assert.deepEqual(errores, []);
    console.log('OK: los formularios rechazan datos incorrectos sin llamar al servidor.');
    ventana.destroy(); servidor.close(); clearTimeout(limite); app.exit(0);
  } catch (error) {
    console.error(error); console.error(errores); servidor.close(); clearTimeout(limite); app.exit(1);
  }
});
