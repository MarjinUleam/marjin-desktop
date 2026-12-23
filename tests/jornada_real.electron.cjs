// Interfaz real + API real. Solo la invoca integracion_roles_postgres.py,
// con base, archivos, contraseñas y perfiles exclusivos para esta simulación.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const context = JSON.parse(process.env.MARJIN_QA_CONTEXT || '{}');
const password = process.env.MARJIN_QA_PASSWORD;
assert.ok(context.base?.startsWith('http://127.0.0.1:') && context.artifacts && password, 'Requiere el backend QA aislado');
const root = path.resolve(__dirname, '..');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(context.artifacts, 'perfil-electron'));
const windows = new Map(), stores = new Map(), actors = new Map();
const checks = [], errors = [], external = [];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function storeFor(event) { return stores.get(event.sender.id); }
function page(win, target) {
  const url = new URL(target, 'http://pagina.local/');
  assert.ok(!url.pathname.includes('..'));
  return win.loadFile(path.join(root, 'src/pages', path.basename(url.pathname)), { query: Object.fromEntries(url.searchParams) });
}
ipcMain.on('store:getSync', (event, key) => { event.returnValue = storeFor(event)?.[key]; });
ipcMain.on('app:leerParcialSync', (event, file) => { event.returnValue = fs.readFileSync(path.join(root, 'src/partials', path.basename(file)), 'utf8'); });
ipcMain.handle('store:get', (event, key) => storeFor(event)?.[key]);
ipcMain.handle('store:set', (event, key, value) => { storeFor(event)[key] = value; });
ipcMain.handle('store:delete', (event, key) => { delete storeFor(event)[key]; });
ipcMain.handle('app:navegar', (event, target) => page(windows.get(event.sender.id), target));
ipcMain.handle('app:abrirExterno', (_event, url) => { external.push(url); });
ipcMain.handle('app:obtenerVersion', () => '1.0.23-qa');
ipcMain.handle('app:actualizarFondoVentana', () => {});
ipcMain.handle('actualizacion:obtenerEstado', () => null);
const js = (win, source) => win.webContents.executeJavaScript(source);
async function until(win, source, label = source) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await js(win, source)) return;
    await delay(50);
  }
  const notices = await js(win, "[...document.querySelectorAll('[role=alert],#mensaje-error,#ma-error')].filter(e=>e.checkVisibility()).map(e=>e.textContent).join('; ')");
  throw Error(`No se cumplió ${label}. ${notices}`);
}
function check(label, condition) {
  checks.push({ caso: label, ok: Boolean(condition) });
  assert.ok(condition, label);
}
async function capture(win, filename) {
  // Mostrar la ventana de prueba evita capturar el último cuadro de una
  // superficie oculta; el usuario de la aplicación instalada no se modifica.
  const wasVisible = win.isVisible();
  if (!wasVisible) win.showInactive();
  await js(win, 'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  // La navegación multipágina puede reemplazar la superficie de Chromium
  // entre el DOM listo y capturePage; esperar otro cuadro resuelve esa carrera.
  for (let attempt = 0; attempt < 3; attempt++) {
    await delay(attempt ? 500 : 180);
    try {
      fs.writeFileSync(path.join(context.artifacts, filename), (await win.webContents.capturePage()).toPNG());
      if (!wasVisible) win.hide();
      return;
    } catch (error) {
      if (!String(error.message).includes('UnknownVizError') || attempt === 2) throw error;
    }
  }
}
async function login(actor) {
  const win = new BrowserWindow({ show: actor === 'gerente', width: 1440, height: 1000,
    webPreferences: { preload: path.join(root, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const id = win.webContents.id;
  stores.set(id, { apiBaseUrl: context.base }); windows.set(id, win); actors.set(id, actor);
  win.webContents.on('render-process-gone', (_event, details) => errors.push(`${actor}: renderer ${details.reason}`));
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error' && !/net::|status of (400|401|403|404|409|422)/.test(event.message)) errors.push(`${actor}: ${event.message}`);
  });
  await page(win, 'login.html');
  await js(win, `document.getElementById('input-email').value=${JSON.stringify(context.emails[actor])};document.getElementById('input-password').value=${JSON.stringify(password)};document.getElementById('form-login').requestSubmit()`);
  await until(win, "!location.pathname.endsWith('/login.html')", `Inicio de sesión de ${actor}`);
  await until(win, "Boolean(document.getElementById('sidebar-placeholder')?.textContent.trim())");
  const current = stores.get(id).usuarioActual;
  check(`${actor}: inicio real con identidad y rol correctos`, current?.email === context.emails[actor] && current?.rol === (actor === 'gerente' ? 'gerente' : 'trabajador'));
  return win;
}
const avancePage = `avances.html?cliente_id=${context.clienteId}&anio=${context.anio}&mes=${context.mes}`;
async function avances(win) {
  await page(win, avancePage);
  await until(win, `Boolean(document.querySelector('[data-avance="${context.clienteId}"]'))`);
}
async function edit(win, step, state, note) {
  await js(win, `document.querySelector('[data-editar="${context.clienteId}"]').click()`);
  await until(win, "!document.getElementById('av-modal').classList.contains('hidden')");
  await js(win, `document.getElementById('av-editor-paso').value=${JSON.stringify(step)};document.getElementById('av-editor-paso').dispatchEvent(new Event('change'));document.getElementById('av-editor-estado').value=${JSON.stringify(state)};document.getElementById('av-editor-nota').value=${JSON.stringify(note)};document.getElementById('av-guardar').click()`);
  await until(win, `!document.getElementById('av-guardar').disabled && document.querySelector('[data-observaciones="${context.clienteId}"]').textContent.includes(${JSON.stringify(note)})`, 'Guardar avance real');
  check('Guardar no muestra conflicto ni error', await js(win, "!document.getElementById('av-editor-error').checkVisibility()"));
  await js(win, "document.getElementById('av-cerrar').click()");
}
async function detalle(win) {
  await page(win, `detalle_tarea.html?id=${context.tareaId}`);
  await until(win, "document.getElementById('titulo-tarea').textContent !== 'Cargando...' && document.getElementById('meta-tarea').textContent.includes('Equipo')");
}

app.whenReady().then(async () => {
  try {
    const uno = await login('uno'), dos = await login('dos'), gerente = await login('gerente');
    check('Las dos sesiones pertenecen a trabajadoras distintas', stores.get(uno.webContents.id).usuarioActual.id !== stores.get(dos.webContents.id).usuarioActual.id);
    await avances(uno); await avances(dos);
    check('Ambas trabajadoras ven el cliente compartido', await js(dos, `document.querySelector('[data-avance="${context.clienteId}"]').textContent.includes('Taller Costa QA')`));
    await edit(uno, 'facturas', 'en_proceso', 'Falta factura de octubre; continúa mi compañera');
    await js(dos, "document.getElementById('av-recargar').click()");
    await until(dos, "document.getElementById('av-contenido').textContent.includes('Falta factura de octubre; continúa mi compañera')");
    check('Otra sesión recibe la observación guardada', true);
    await edit(dos, 'facturas', 'completado', 'Factura recuperada y conciliada por la segunda trabajadora');
    await js(uno, "document.getElementById('av-recargar').click()");
    await until(uno, "document.getElementById('av-contenido').textContent.includes('Factura recuperada y conciliada por la segunda trabajadora')");
    check('Continuación compartida conserva ambas aportantes', await js(uno, `document.querySelector('[data-avance="${context.clienteId}"]').textContent.includes('Trabajadora Uno') && document.querySelector('[data-avance="${context.clienteId}"]').textContent.includes('Trabajadora Dos')`));
    const savedAdvance = await fetch(`${context.base}/api/v1/avances/${context.clienteId}/${context.anio}/${context.mes}`, { headers: { Authorization: `Bearer ${stores.get(uno.webContents.id).accessToken}` } }).then((r) => r.json());
    check('El aporte hecho desde pantalla conserva a su autora real en PostgreSQL', savedAdvance.pasos.facturas.usuario_id === stores.get(dos.webContents.id).usuarioActual.id && savedAdvance.pasos.facturas.observacion === 'Factura recuperada y conciliada por la segunda trabajadora');
    await js(uno, "document.querySelector('[data-observaciones-panel]').open=true");
    check('Observaciones desplegables', await js(uno, "document.querySelector('[data-observaciones-panel]').open"));
    await capture(uno, 'trabajadoras-avances-compartidos.png');

    await detalle(dos);
    check('Trabajadora no tiene presentación ni reasignación de declaración', await js(dos, "!document.getElementById('btn-declarar') && !document.getElementById('btn-reasignar')"));
    check('Preparación compartida no abre finanzas privadas', await js(dos, "!document.getElementById('card-pago').checkVisibility()"));
    await js(dos, "document.getElementById('input-comentario').value='Entrega de turno: documentación completa para la gerente';document.getElementById('btn-comentar').click()");
    await until(dos, "document.getElementById('lista-comentarios').textContent.includes('Entrega de turno: documentación completa para la gerente')");
    check('Comentario real persiste', true);
    await js(dos, "const archivo=new File(['%PDF-1.4\\nRespaldo agregado desde pantalla QA'],'respaldo-pantalla.pdf',{type:'application/pdf'});const dt=new DataTransfer();dt.items.add(archivo);const input=document.getElementById('input-documento');input.files=dt.files;input.dispatchEvent(new Event('change'))");
    await until(dos, "document.getElementById('lista-documentos').textContent.includes('respaldo-pantalla.pdf')");
    await detalle(uno);
    check('Otra sesión ve el documento compartido', await js(uno, "document.getElementById('lista-documentos').textContent.includes('respaldo-pantalla.pdf')"));
    await js(uno, "document.querySelector('#card-documentos summary').click()");
    await until(uno, "document.getElementById('card-documentos').open && document.querySelector('[data-ver-documento]').checkVisibility()");
    check('La trabajadora puede desplegar y acceder a los documentos', true);
    const documentButton = await js(uno, "[...document.querySelectorAll('[data-ver-documento]')].find(b=>b.closest('.flex.items-center.justify-between').textContent.includes('respaldo-pantalla.pdf'))?.dataset.verDocumento");
    check('Documentos tienen una acción para abrirlos', documentButton);
    await js(uno, `document.querySelector('[data-ver-documento="${documentButton}"]').click()`);
    for (let i = 0; i < 100 && !external.length; i++) await delay(30);
    check('Documento se abre por URL local firmada', external.some((url) => url.startsWith(context.base + '/uploads/documentos/') && url.includes('token=')));
    const opened = await fetch(external.at(-1));
    check('La URL abierta descarga exactamente el PDF subido desde pantalla', opened.ok && (await opened.text()).includes('Respaldo agregado desde pantalla QA'));
    await capture(uno, 'trabajadora-documentos.png');

    await page(dos, `calendario.html?cliente_id=${context.clienteId}`);
    await until(dos, "document.querySelectorAll('[data-avances-calendario]').length > 0");
    check('Enlace de cliente muestra un mes con eventos reales', await js(dos, "document.querySelectorAll('[data-avances-calendario]').length > 0"));
    check('Calendario sin panel Próximos cierres', await js(dos, "!document.body.textContent.includes('Próximos cierres')"));
    await capture(dos, 'trabajadora-calendario.png');

    await page(gerente, `cliente_detalle.html?id=${context.clienteId}&seccion=servicio`);
    await until(gerente, "Boolean(document.getElementById('gc-condiciones'))");
    check('Gerente conserva planificación individual', await js(gerente, "document.getElementById('gc-dia').value === '10' && document.getElementById('gc-noveno').textContent === '6'"));
    await capture(gerente, 'gerente-planificacion.png');
    await page(gerente, 'clientes.html');
    await until(gerente, "document.getElementById('tabla-clientes').textContent.includes('Taller Costa QA')");
    check('Clientes sin importar Excel ni sistema de facturación', await js(gerente, "!document.querySelector('[id*=importar]') && !document.getElementById('nc-sistema-facturacion')"));
    await js(gerente, "document.getElementById('btn-nuevo-cliente').click();document.getElementById('nc-nombre').value='Panadería del Puerto QA';document.getElementById('nc-ruc').value='1391234583001';document.getElementById('nc-ruc').dispatchEvent(new Event('input'));document.getElementById('nc-regimen-tributario').value='por_confirmar';document.getElementById('nc-observacion').value='Primera visita; confirmar régimen con la documentación';document.getElementById('nc-guardar').click()");
    await until(gerente, "document.getElementById('tabla-clientes').textContent.includes('Panadería del Puerto QA')");
    check('Alta de cliente real desde pantalla con observación', true);

    await page(dos, 'dinero.html');
    await until(dos, "document.getElementById('contador-movimientos').textContent.length > 0");
    check('Trabajadora no ve saldos ni administra cuentas', await js(dos, "!document.getElementById('seccion-saldos').checkVisibility() && !document.getElementById('btn-cuentas').checkVisibility()"));
    await page(gerente, 'dinero.html');
    await until(gerente, "document.getElementById('tarjetas-cuentas').textContent.includes('Caja QA')");
    check('Gerente ve saldos', await js(gerente, "document.getElementById('seccion-saldos').checkVisibility()"));
    await js(gerente, "document.getElementById('btn-nuevo-movimiento').click()");
    await until(gerente, "!document.getElementById('modal-movimiento').classList.contains('hidden')");
    check('Movimiento sin selector de quién manejó el dinero', await js(gerente, "!document.getElementById('mv-responsable')"));
    await js(gerente, "document.getElementById('mv-cancelar').click();document.getElementById('btn-cuentas').click()");
    await until(gerente, "!document.getElementById('modal-cuentas').classList.contains('hidden')");
    check('Caja a banco está en Cuentas', await js(gerente, "document.getElementById('cu-depositar-banco').checkVisibility()"));
    await capture(gerente, 'gerente-cuentas.png');

    await detalle(gerente);
    check('Gerente puede presentar la declaración', await js(gerente, "Boolean(document.getElementById('btn-declarar'))"));
    await js(gerente, "document.getElementById('btn-declarar').click()");
    await until(gerente, "!document.getElementById('modal-accion').classList.contains('hidden')");
    check('Medio de declaración es texto libre', await js(gerente, "document.getElementById('ma-select').tagName === 'INPUT'"));
    await js(gerente, "document.getElementById('ma-select').value='Portal escrito desde gerencia QA';document.getElementById('ma-texto').value='Revisión final de la simulación';document.getElementById('ma-confirmar').click()");
    await until(gerente, "document.getElementById('badge-estado').textContent === 'Completada'");
    check('Presentación desde pantalla guarda y cierra', await js(gerente, "document.getElementById('badges-extra').textContent.includes('Declarada')"));
    await capture(gerente, 'gerente-declaracion-presentada.png');
    await avances(dos);
    check('La trabajadora ve que gerencia presentó la declaración', await js(dos, "document.getElementById('av-contenido').textContent.includes('Declaración presentada')"));
    await js(dos, `document.querySelector('[data-editar="${context.clienteId}"]').click()`);
    await until(dos, "!document.getElementById('av-modal').classList.contains('hidden')");
    check('Edición bloqueada tras presentación en pantalla', await js(dos, "document.getElementById('av-guardar').disabled && document.getElementById('av-editor-nota').disabled"));
    await capture(dos, 'trabajadora-periodo-presentado.png');
    for (const [win, actor] of [[uno, 'uno'], [dos, 'dos'], [gerente, 'gerente']]) {
      for (const [file, ready] of [
        ['tareas.html', "document.getElementById('tabla-tareas').textContent.includes('IVA')"],
        ['pagos.html', "document.getElementById('contador-pagos').textContent.includes('Mostrando')"],
        ['archivos.html', "document.getElementById('contador-archivos').textContent.includes('Mostrando')"],
        ['notificaciones.html', "Boolean(document.querySelector('#lista-notificaciones')?.textContent.trim()) && !document.querySelector('#lista-notificaciones').textContent.includes('Cargando')"],
        ['configuracion.html', "document.getElementById('perfil-nombre').textContent !== 'Cargando...'"],
      ]) {
        await page(win, file);
        await until(win, ready);
        await delay(120);
        check(`${actor}: pantalla ${file} carga sin error visible`, await js(win, "![...document.querySelectorAll('#mensaje-error')].some(e=>e.checkVisibility())"));
      }
    }
    await js(uno, "document.getElementById('btn-logout').click()");
    await until(uno, "location.pathname.endsWith('/login.html')");
    check('Cerrar sesión elimina credenciales del perfil QA', !stores.get(uno.webContents.id).accessToken && !stores.get(uno.webContents.id).usuarioActual);
    check('Sin errores JavaScript en el recorrido real', errors.length === 0);
    console.log(`Interfaz real: ${checks.length} verificaciones correctas. Capturas: ${context.artifacts}`);
    fs.writeFileSync(path.join(context.artifacts, 'interfaz-informe.json'), JSON.stringify({ casos: checks, errores: errors }, null, 2));
    for (const win of windows.values()) win.destroy();
    app.exit(0);
  } catch (error) {
    console.error(error.stack);
    console.error(JSON.stringify(errors));
    fs.writeFileSync(path.join(context.artifacts, 'interfaz-informe.json'), JSON.stringify({ casos: checks, errores: errors, fallo: error.message }, null, 2));
    for (const [id, win] of windows) {
      if (!win.isDestroyed()) await capture(win, `fallo-${actors.get(id)}.png`).catch(() => {});
    }
    app.exit(1);
  }
});
