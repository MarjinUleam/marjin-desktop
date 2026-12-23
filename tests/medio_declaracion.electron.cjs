// Detalle real de una declaración, con servidor y perfil de prueba aislados.
const { app, BrowserWindow, ipcMain, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

app.disableHardwareAcceleration();
const raiz = path.resolve(__dirname, '..');
const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-medio-libre-ui-'));
app.setPath('userData', path.join(temporal, 'perfil'));
const almacen = {
  accessToken: 'token-solo-prueba-ui',
  usuarioActual: { id: 1, nombre: 'Gerente Prueba', rol: 'gerente' },
};
const peticiones = [], errores = [], erroresServidor = [];
const medioCliente = 'Portal de declaraciones del sistema contable del cliente';
let pago = { id: 20, monto: '20.00', total_recibido: '20.00', estado: 'pendiente', comprobantes: [], recibos: [] };
let tarea = {
  id: 40, titulo: 'IVA del mes', descripcion: '', tipo: 'declaracion',
  clasificacion: 'tributario', estado: 'requisitos_listos', cliente_id: 10,
  cliente_nombre: 'Comercial de prueba', cliente_documento: '1790000000001',
  cliente_responsable_id: 2, usuario_asignado_id: 2, usuario_asignado_nombre: 'Ana Torres',
  fecha_asignacion: '2026-10-01T10:00:00Z', fecha_vencimiento: '2026-12-28',
  cliente_medio_declaracion: medioCliente, medio_declaracion: null,
  declarado: false, documentos: [],
};
const servidor = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,PATCH,OPTIONS');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method === 'OPTIONS') { res.end(); return; }
  try {
    const ruta = new URL(req.url, 'http://localhost').pathname;
    let cuerpo = ''; for await (const parte of req) cuerpo += parte;
    const datos = cuerpo ? JSON.parse(cuerpo) : null;
    peticiones.push({ metodo: req.method, ruta, datos });
    let respuesta = [];
    if (ruta === '/api/v1/tareas/40') respuesta = tarea;
    else if (ruta === '/api/v1/pagos/por-tarea/40') {
      respuesta = pago;
    } else if (ruta === '/api/v1/pagos/20/marcar' && req.method === 'PATCH') {
      assert.equal(almacen.usuarioActual.rol, 'gerente');
      assert.deepEqual(datos, { estado: 'pagado' });
      pago.estado = 'pagado'; respuesta = pago;
    } else if (ruta === '/api/v1/tareas/opciones/trabajadores') {
      respuesta = [{ id: 2, nombre: 'Ana Torres' }, { id: 3, nombre: 'Beatriz Ruiz' }];
    } else if (ruta === '/api/v1/tareas/40/reasignar' && req.method === 'PATCH') {
      assert.equal(datos.nuevo_usuario_id, 3);
      tarea.usuario_asignado_id = 3; tarea.usuario_asignado_nombre = 'Beatriz Ruiz';
      respuesta = tarea;
    } else if (ruta === '/api/v1/tareas/40/declarar' && req.method === 'PATCH') {
      tarea.medio_declaracion = datos.medio_declaracion || tarea.cliente_medio_declaracion || 'sri';
      tarea.declarado = true; tarea.estado = 'completada';
      tarea.declarado_en = '2026-10-26T12:00:00Z'; tarea.declarado_por_nombre = 'Gerente Prueba';
      respuesta = tarea;
    }
    res.end(JSON.stringify(respuesta));
  } catch (error) {
    erroresServidor.push(error.message);
    res.statusCode = 500; res.end(JSON.stringify({ detail: error.message }));
  }
});

ipcMain.on('store:getSync', (evento, clave) => { evento.returnValue = almacen[clave]; });
ipcMain.on('app:leerParcialSync', (evento, archivo) => {
  assert.equal(archivo, 'sidebar.html');
  evento.returnValue = fs.readFileSync(path.join(raiz, 'src/partials', archivo), 'utf8');
});
ipcMain.handle('store:get', (_evento, clave) => almacen[clave]);
ipcMain.handle('store:set', (_evento, clave, valor) => { almacen[clave] = valor; });
ipcMain.handle('store:delete', (_evento, clave) => { delete almacen[clave]; });
ipcMain.handle('actualizacion:obtenerEstado', () => null);
ipcMain.handle('app:obtenerVersion', () => 'prueba-medio-libre');
ipcMain.handle('app:actualizarFondoVentana', () => {});
ipcMain.handle('app:navegar', () => {});

let ventana;
const js = codigo => ventana.webContents.executeJavaScript(codigo);
async function hasta(codigo) {
  for (let i = 0; i < 160; i++) {
    if (await js(codigo)) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('No se cumplió: ' + codigo);
}
async function abrirDetalle() {
  await ventana.loadFile(path.join(raiz, 'src/pages/detalle_tarea.html'), { query: { id: '40' } });
  await hasta("document.getElementById('titulo-tarea').textContent === 'IVA del mes'");
}
async function declarar(valor) {
  await js("document.getElementById('btn-declarar').click()");
  await hasta("!document.getElementById('modal-accion').classList.contains('hidden')");
  assert.equal(await js("document.getElementById('ma-select').tagName"), 'INPUT');
  assert.equal(await js("document.getElementById('ma-select').maxLength"), 150);
  assert.equal(await js("document.getElementById('ma-select').value"), tarea.cliente_medio_declaracion);
  await js(`document.getElementById('ma-select').value=${JSON.stringify(valor)};document.getElementById('ma-confirmar').click()`);
  await hasta("document.getElementById('modal-accion').classList.contains('hidden') && document.getElementById('badge-estado').textContent === 'Completada'");
}
const declaraciones = () => peticiones.filter(p => p.ruta.endsWith('/declarar'));

app.whenReady().then(async () => {
  const limite = setTimeout(() => { console.error('Tiempo excedido en la prueba de medio libre.'); servidor.close(); app.exit(1); }, 45_000);
  try {
    await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve));
    almacen.apiBaseUrl = `http://127.0.0.1:${servidor.address().port}`;
    session.defaultSession.webRequest.onBeforeRequest((detalles, responder) => {
      responder({ cancel: /^https?:/i.test(detalles.url) && !detalles.url.startsWith(`${almacen.apiBaseUrl}/`) });
    });
    ventana = new BrowserWindow({ show: false, width: 1280, height: 900,
      webPreferences: { preload: path.join(raiz, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    ventana.webContents.on('console-message', evento => {
      if (evento.level === 'error' && !evento.message.includes('net::') && !evento.message.startsWith('Failed to load resource:')) errores.push(evento.message);
    });
    await abrirDetalle();

    // Un pago físico se confirma sin subir un archivo y conserva el acceso exclusivo de la gerente.
    await hasta("Boolean(document.getElementById('btn-marcar-pago'))");
    assert.equal(await js("document.getElementById('btn-marcar-pago').disabled"), false);
    assert.match(await js("document.getElementById('contenido-pago').innerText"), /Adjuntar comprobante \(opcional\)/);
    await js("document.getElementById('btn-marcar-pago').click()");
    await hasta("document.getElementById('contenido-pago').innerText.includes('Ya está pagado')");
    assert.equal(peticiones.filter(p => p.ruta.endsWith('/marcar') && p.metodo === 'PATCH').length, 1);
    assert.equal(peticiones.filter(p => p.ruta.endsWith('/comprobantes')).length, 0);
    assert.equal(peticiones.filter(p => p.ruta.endsWith('/recibos')).length, 0);
    pago.estado = 'pendiente';
    almacen.usuarioActual = { id: 2, nombre: 'Ana Torres', rol: 'trabajador' };
    await abrirDetalle();
    await hasta("document.getElementById('contenido-pago').innerText.includes('Pendiente de confirmación de la gerente')");
    assert.equal(await js("document.getElementById('btn-marcar-pago')"), null);
    assert.doesNotMatch(await js("document.getElementById('contenido-pago').innerText"), /Adjunta el comprobante/);
    almacen.usuarioActual = { id: 1, nombre: 'Gerente Prueba', rol: 'gerente' };
    await abrirDetalle();

    // Convertir el selector en entrada de texto no debe alterar otros modales.
    await js("document.getElementById('btn-declarar').click()");
    assert.equal(await js("document.getElementById('ma-select').tagName"), 'INPUT');
    assert.equal(await js("document.getElementById('ma-select').value"), medioCliente);
    await js("document.getElementById('ma-cancelar').click()");
    tarea.tipo = 'otro';
    await abrirDetalle();
    await js("document.getElementById('btn-reasignar').click()");
    await hasta("!document.getElementById('modal-accion').classList.contains('hidden') && document.getElementById('ma-titulo').textContent === 'Reasignar tarea'");
    assert.equal(await js("document.getElementById('ma-select').tagName"), 'SELECT');
    assert.equal(await js("document.querySelectorAll('#ma-select option').length"), 1);
    await js("document.getElementById('ma-select').value='3';document.getElementById('ma-texto').value='Apoyo para terminar el mes';document.getElementById('ma-confirmar').click()");
    await hasta("document.getElementById('modal-accion').classList.contains('hidden') && document.getElementById('meta-tarea').textContent.includes('Beatriz Ruiz')");
    assert.deepEqual(peticiones.find(p => p.ruta.endsWith('/reasignar')).datos,
      { nuevo_usuario_id: 3, motivo: 'Apoyo para terminar el mes' });

    tarea.tipo = 'declaracion';
    await abrirDetalle();
    assert.equal(await js("document.getElementById('btn-reasignar')"), null);

    const medioNuevo = 'Sistema contable interno del cliente';
    await declarar(`  ${medioNuevo}  `);
    assert.deepEqual(declaraciones()[0].datos, { medio_declaracion: medioNuevo, observacion: null });
    for (const id of ['meta-tarea', 'badges-extra']) {
      assert.ok((await js(`document.getElementById('${id}').textContent`)).includes(medioNuevo));
    }

    // El texto recibido del servidor se presenta literalmente en ambos lugares.
    const intentoXss = '<img src=x onerror="window.__medioXss=true"><svg onload="window.__medioXss=true"></svg>';
    tarea.declarado = false; tarea.estado = 'requisitos_listos'; tarea.cliente_medio_declaracion = intentoXss;
    await abrirDetalle();
    await declarar(intentoXss);
    assert.equal(declaraciones()[1].datos.medio_declaracion, intentoXss);
    for (const id of ['meta-tarea', 'badges-extra']) {
      assert.ok((await js(`document.getElementById('${id}').textContent`)).includes(intentoXss));
      assert.equal(await js(`document.querySelectorAll('#${id} img, #${id} svg, #${id} script').length`), 0);
    }
    assert.equal(await js('window.__medioXss === undefined'), true);

    // Los nombres de propiedades de Object también son textos libres válidos.
    tarea.medio_declaracion = 'toString';
    await ventana.reload();
    await hasta("document.getElementById('badges-extra').textContent.includes('toString')");
    assert.ok((await js("document.getElementById('meta-tarea').textContent")).includes('toString'));
    assert.doesNotMatch(await js("document.getElementById('meta-tarea').textContent"), /native code|function toString/);

    tarea.declarado = false; tarea.estado = 'requisitos_listos'; tarea.cliente_medio_declaracion = medioCliente;
    await abrirDetalle();
    await declarar('   ');
    assert.equal(declaraciones()[2].datos.medio_declaracion, null);
    assert.deepEqual(erroresServidor, []); assert.deepEqual(errores, []);
    console.log('Detalle real: medio libre prellenado, guardado con trim y vacío opcional; reasignación conserva selector; etiquetas HTML y propiedades de Object se muestran como texto sin ejecutarse.');
    clearTimeout(limite); ventana.destroy(); servidor.close(); app.exit(0);
  } catch (error) {
    console.error(error, errores, erroresServidor);
    clearTimeout(limite); servidor.close(); app.exit(1);
  }
});
