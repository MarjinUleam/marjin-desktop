// Integración de la pantalla real con servidor de prueba y perfil aislado.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { isDeepStrictEqual } = require('node:util');
const root = path.resolve(__dirname, '..');
const artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-avances-ui-'));
app.setPath('userData', path.join(artifacts, 'perfil'));
const store = { accessToken: 'test', usuarioActual: { id: 1, nombre: 'Gerente Prueba', email: 'gerente@empresa.com', rol: 'gerente' } };
const requests = [], errors = [];
const navigations = [];
let onNavigate = null;
let dashboardMode = false;
const records = new Map();
function record(month) {
  if (!records.has(month)) records.set(month, {
    cliente_id: 10, cliente_nombre: 'Comercial Los Olivos', ruc: '1790000000001',
    sistema_facturacion: 'Omega / AMU', grupo: 'empresas', anio: 2026, mes: month, version: 0,
    responsable: { id: 2, nombre: 'Ana Torres' }, colaboradores: [], aportantes: [],
    pasos: Object.fromEntries(['facturas', 'compras', 'ventas', 'retenciones', 'conciliacion', 'contabilidad'].map((p, i) => [p, { estado: i < 4 ? 'pendiente' : 'no_aplica', observacion: '' }])),
    estado: 'pendiente', completados: 0, total_pasos: 4, editable: true,
    declaraciones: [], notas_anteriores: [], puede_vincular: true, revision_estado: 'sin_enviar',
  });
  return records.get(month);
}
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,PATCH,PUT,POST,OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const url = new URL(req.url, 'http://localhost');
  let body = ''; for await (const chunk of req) body += chunk;
  const data = body ? JSON.parse(body) : null;
  requests.push({ method: req.method, path: url.pathname, data });
  let response = [];
  if (url.pathname === '/api/v1/configuracion') response = { dias_aviso_vencimiento: 7 };
  else if (dashboardMode && url.pathname === '/api/v1/tareas') {
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    const date = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
    response = ['requisitos_listos', 'pendiente', 'cancelada'].map((estado, i) => ({ id: 30 + i, titulo: ['IVA Comercial Los Olivos', 'Conciliación mensual', 'Tarea cancelada'][i], estado, fecha_vencimiento: date, usuario_asignado_nombre: 'Ana Torres' }));
  } else if (dashboardMode && url.pathname === '/api/v1/resumen-gerente') {
    const cero = { honorarios: '0', tareas: '0', total: '0' };
    response = { anio: Number(url.searchParams.get('anio')), mes: Number(url.searchParams.get('mes')),
      fecha_corte: `${url.searchParams.get('anio')}-${url.searchParams.get('mes').padStart(2, '0')}-01`,
      origen: 'honorarios', clientes_activos: 2, previsto: cero, cobrado: cero, pendiente: cero,
      por_preparar: [], por_configurar: [], por_configurar_total: 0, por_conciliar: [], por_conciliar_total: 0,
      deudores: [], pagos: [], pagos_total: 0, pagina: 1, paginas: 1 };
  } else if (dashboardMode && url.pathname === '/api/v1/clientes') response = [{ id: 10 }, { id: 11 }];
  else if (url.pathname === '/api/v1/avances') response = [record(Number(url.searchParams.get('mes')))];
  else if (url.pathname.includes('/avances/10/')) {
    const f = record(Number(url.pathname.split('/')[6]));
    if (url.pathname.endsWith('/historial')) response = f.version ? [{ usuario_nombre: 'Ana Torres', fecha: new Date().toISOString(), paso: 'facturas', anterior: { estado: 'pendiente' }, nuevo: f.pasos.facturas }] : [];
    else if (req.method === 'PATCH') {
      if ((data.anterior && !isDeepStrictEqual(data.anterior, f.pasos[data.paso])) || (!data.anterior && data.version !== f.version)) {
        res.statusCode = 409;
        res.end(JSON.stringify({ detail: 'Otra persona actualizó este paso. Revisa el cambio del equipo.' }));
        return;
      }
      const actor = store.usuarioActual;
      f.pasos[data.paso] = { estado: data.estado, observacion: data.observacion, usuario_nombre: actor.nombre, actualizado_en: new Date().toISOString() };
      if (!f.aportantes.some((persona) => persona.id === actor.id)) f.aportantes.push({ id: actor.id, nombre: actor.nombre });
      f.version++;
      f.revision_estado = 'sin_enviar'; f.revision_enviada_en = null; f.revision_revisada_en = null;
      f.completados = Object.values(f.pasos).slice(0, 4).filter((p) => ['completado', 'no_aplica', 'sin_documentos'].includes(p.estado)).length;
      f.estado = Object.values(f.pasos).some((p) => p.estado === 'bloqueado') ? 'bloqueado' : f.completados === 4 ? 'listo' : 'en_proceso';
      response = f;
    } else if (req.method === 'PUT') {
      assert.equal(data.version, f.version);
      f.colaboradores = data.usuario_ids.map((id) => ({ id, nombre: 'Beatriz Ruiz' }));
      f.version++;
      response = f;
    } else if (url.pathname.endsWith('/revision-mensual')) {
      assert.equal(data.version, f.version);
      f.revision_estado = 'en_revision'; f.revision_enviada_en = new Date().toISOString();
      f.revision_enviada_por = { id: 2, nombre: 'Ana Torres' }; f.version++;
      response = f;
    } else if (url.pathname.endsWith('/revisar-mes')) {
      assert.equal(data.version, f.version);
      f.revision_estado = 'revisado'; f.revision_revisada_en = new Date().toISOString();
      f.revision_revisada_por = { id: 1, nombre: 'Gerente Prueba' }; f.version++;
      response = f;
    } else if (url.pathname.endsWith('/revision')) {
      if (f.grupo === 'semestral') {
        res.statusCode = 400;
        res.end(JSON.stringify({ detail: 'Para enviar la declaración semestral, completa estos meses: 07/2026, 11/2026, 12/2026' }));
        return;
      }
      f.declaraciones = [{ id: 90, titulo: 'IVA del período', estado: 'requisitos_listos', declarado: false, puede_abrir: true, fecha_vencimiento: '2026-10-22' }];
      response = f;
    } else response = f;
  } else if (url.pathname.endsWith('/opciones/trabajadores')) response = [{ id: 2, nombre: 'Ana Torres' }, { id: 3, nombre: 'Beatriz Ruiz' }];
  res.end(JSON.stringify(response));
});
ipcMain.on('store:getSync', (e, key) => { e.returnValue = store[key]; });
ipcMain.on('app:leerParcialSync', (e, file) => { e.returnValue = fs.readFileSync(path.join(root, 'src/partials', file), 'utf8'); });
ipcMain.handle('actualizacion:obtenerEstado', () => null);
ipcMain.handle('app:obtenerVersion', () => 'test');
ipcMain.handle('store:get', (_e, key) => store[key]);
ipcMain.handle('store:set', (_e, key, value) => { store[key] = value; });
ipcMain.handle('store:delete', (_e, key) => { delete store[key]; });
ipcMain.handle('app:navegar', (_event, page) => { navigations.push(page); onNavigate?.(page); });
ipcMain.handle('app:actualizarFondoVentana', () => {});
let win;
const js = (source) => win.webContents.executeJavaScript(source);
async function until(source) {
  for (let i = 0; i < 160; i++) {
    if (await js(source)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('No se cumplió: ' + source);
}
async function navegarDesde(source, destino) {
  const llegada = new Promise((resolve) => { onNavigate = resolve; });
  await js(source);
  assert.equal(await Promise.race([llegada, new Promise((_resolve, reject) => setTimeout(() => reject(new Error('No navegó a ' + destino)), 8000))]), destino);
  onNavigate = null;
}
app.whenReady().then(async () => {
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    store.apiBaseUrl = `http://127.0.0.1:${server.address().port}`;
    win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { preload: path.join(root, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    win.webContents.on('console-message', (event) => { if (event.level === 'error') errors.push(event.message); });
    await win.loadFile(path.join(root, 'src/pages/tareas.html'));
    await until("document.querySelector('#tabla-tareas').textContent.includes('No hay tareas')");
    assert.equal(await js("document.getElementById('sidebar-otros').open"), true);
    await js("document.querySelector('#sidebar-otros > summary').click()");
    await until("window.electronAPI.storeGetSync('sidebarMasOpcionesAbierto:1') === false");
    await js("document.querySelector('#sidebar-otros > summary').click()");
    await until("window.electronAPI.storeGetSync('sidebarMasOpcionesAbierto:1') === true");
    assert.equal(await js("document.querySelector('[data-vista=avances]')"), null);
    await js("document.querySelector('[data-vista=tablero]').click()");
    assert.equal(await js("document.querySelectorAll('.columna-tablero .tarjetas-columna p').length"), 4);
    await navegarDesde("document.querySelector('[data-vista=lista]').click(); document.querySelector('[data-nav=\"avances.html\"]').click()", 'avances.html');
    await until("document.getElementById('vista-lista').checkVisibility()");

    const legacyNavigation = new Promise((resolve) => { onNavigate = resolve; });
    await win.loadFile(path.join(root, 'src/pages/tareas.html'), { query: { vista: 'avances', anio: '2026', mes: '8', buscar: '1790000000001' } });
    assert.equal(await Promise.race([legacyNavigation, new Promise((_resolve, reject) => setTimeout(() => reject(new Error('No redirigió el enlace anterior')), 8000))]), 'avances.html?anio=2026&mes=8&buscar=1790000000001');
    onNavigate = null;
    const taskRequests = requests.filter((r) => ['/api/v1/tareas', '/api/v1/usuarios'].includes(r.path)).length;
    await win.loadFile(path.join(root, 'src/pages/avances.html'), { query: { anio: '2026', mes: '8' } });
    await until("document.querySelectorAll('#av-contenido tbody tr[data-avance]').length === 1");
    assert.equal(requests.filter((r) => ['/api/v1/tareas', '/api/v1/usuarios'].includes(r.path)).length, taskRequests);
    // Abrir Más opciones y entrar a una pantalla principal conserva los enlaces.
    assert.equal(await js("document.getElementById('sidebar-otros').open"), true);
    assert.equal(await js("document.querySelector('[data-nav=\"tareas.html\"]').checkVisibility()"), true);
    await js("document.querySelector('#sidebar-otros > summary').click()");
    await until("window.electronAPI.storeGetSync('sidebarMasOpcionesAbierto:1') === false");
    await win.loadFile(path.join(root, 'src/pages/avances.html'), { query: { anio: '2026', mes: '8' } });
    await until("document.querySelectorAll('#av-contenido tbody tr[data-avance]').length === 1");
    assert.equal(await js("document.getElementById('sidebar-otros').open"), false);
    assert.equal(await js("document.querySelector('[data-nav=\"tareas.html\"]').checkVisibility()"), false);

    assert.equal(await js("document.querySelector('[data-nav=\"avances.html\"]').classList.contains('bg-primary-container')"), true);
    assert.equal(await js("document.querySelector('.ayuda-contextual').open"), false);
    const closedHelpHeight = await js("document.querySelector('.ayuda-contextual').getBoundingClientRect().height");
    await js("document.querySelector('.ayuda-contextual > summary').click()");
    assert.equal(await js("document.querySelector('.ayuda-contextual').open"), true);
    assert.ok(await js("document.querySelector('.ayuda-contextual').getBoundingClientRect().height") > closedHelpHeight);
    await js("document.querySelector('.ayuda-contextual > summary').click()");
    await js("const facturas = document.getElementById('av-10-facturas'); facturas.value = 'completado'; facturas.dispatchEvent(new Event('change'));");
    await until("document.getElementById('av-mensaje').textContent.includes('Avance guardado')");
    assert.equal(record(8).version, 1);
    await js("const compras = document.getElementById('av-10-compras'); compras.value = 'bloqueado'; compras.dispatchEvent(new Event('change'));");
    await until("!document.getElementById('av-modal').classList.contains('hidden')");
    await js("document.getElementById('av-form').dispatchEvent(new Event('submit', { cancelable: true }))");
    assert.match(await js("document.getElementById('av-editor-error').textContent"), /Indica/);
    assert.equal(record(8).version, 1);
    await js("document.getElementById('av-editor-nota').value = 'Falta XML del proveedor'; document.getElementById('av-form').dispatchEvent(new Event('submit', { cancelable: true }))");
    await until("!document.getElementById('av-guardar').disabled && document.getElementById('av-editor-autora').textContent.includes('Gerente Prueba')");
    assert.equal(record(8).pasos.compras.observacion, 'Falta XML del proveedor');
    assert.equal(await js("document.getElementById('av-guardar-equipo')"), null);
    assert.equal(await js("document.getElementById('av-copiar-equipo')"), null);
    assert.equal(await js("document.getElementById('av-aportantes').textContent"), 'Gerente Prueba');
    assert.match(await js("document.querySelector('.av-aportantes-resumen').textContent"), /Gerente Prueba/);
    await js('document.fonts.ready');
    await win.webContents.capturePage();
    await js("document.getElementById('av-modal').firstElementChild.style.animation = 'none'");
    await new Promise((resolve) => setTimeout(resolve, 500));
    fs.writeFileSync(path.join(artifacts, 'detalle-claro.png'), (await win.webContents.capturePage()).toPNG());
    const lightBackground = await js("getComputedStyle(document.getElementById('av-modal').firstElementChild).backgroundColor");
    await js("document.documentElement.classList.add('dark')");
    assert.notEqual(await js("getComputedStyle(document.getElementById('av-modal').firstElementChild).backgroundColor"), lightBackground);
    await new Promise((resolve) => setTimeout(resolve, 500));
    fs.writeFileSync(path.join(artifacts, 'detalle-oscuro.png'), (await win.webContents.capturePage()).toPNG());
    await js("document.documentElement.classList.remove('dark')");
    await new Promise((resolve) => setTimeout(resolve, 500));
    fs.writeFileSync(path.join(artifacts, 'detalle-claro.png'), (await win.webContents.capturePage()).toPNG());
    await js("document.getElementById('av-cerrar').click(); document.getElementById('av-mes').value = '9'; document.getElementById('av-mes').dispatchEvent(new Event('change'))");
    await until("document.getElementById('av-total').textContent.includes('Septiembre') && document.getElementById('av-10-facturas')?.value === 'pendiente'");
    assert.equal(record(9).version, 0);
    assert.equal(record(8).version, 2);
    assert.equal(requests.filter((r) => r.method === 'PATCH').length, 2);
    await js("document.documentElement.classList.remove('dark')");
    await win.webContents.capturePage();
    await new Promise((resolve) => setTimeout(resolve, 350));
    fs.writeFileSync(path.join(artifacts, 'avances.png'), (await win.webContents.capturePage()).toPNG());
    // Actualización del equipo con borrador abierto y conflicto del mismo paso.
    await js("document.querySelector('[data-editar]').click(); Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.getElementById('av-editor-nota').value = 'Mi borrador se conserva'");
    record(9).pasos.facturas = { estado: 'completado', observacion: 'Cambio del equipo' };
    record(9).version++;
    await js("window.dispatchEvent(new Event('focus'))");
    await until("document.getElementById('av-10-facturas').value === 'completado'");
    assert.equal(await js("document.getElementById('av-editor-nota').value"), 'Mi borrador se conserva');
    await js("document.getElementById('av-form').dispatchEvent(new Event('submit', { cancelable: true }))");
    await until("!document.getElementById('av-conflicto').classList.contains('hidden')");
    assert.equal(record(9).pasos.facturas.observacion, 'Cambio del equipo');
    assert.equal(await js("document.getElementById('av-editor-nota').value"), 'Mi borrador se conserva');
    await js("document.getElementById('av-aceptar-base').click(); document.getElementById('av-form').dispatchEvent(new Event('submit', { cancelable: true }))");
    await until("document.getElementById('av-guardar').disabled === false && document.getElementById('av-editor-autora').textContent.includes('Gerente Prueba')");
    assert.equal(record(9).pasos.facturas.observacion, 'Mi borrador se conserva');
    // Un cambio remoto en otro paso no impide guardar la observación.
    await js("document.getElementById('av-editor-paso').value = 'compras'; document.getElementById('av-editor-paso').dispatchEvent(new Event('change')); document.getElementById('av-editor-nota').value = 'Compras revisadas'");
    record(9).pasos.ventas = { estado: 'completado', observacion: 'Ventas del equipo' };
    record(9).version++;
    await js("document.getElementById('av-form').dispatchEvent(new Event('submit', { cancelable: true }))");
    await until("!document.getElementById('av-guardar').disabled && document.getElementById('av-editor-autora').textContent.includes('Gerente Prueba')");
    assert.equal(record(9).pasos.ventas.observacion, 'Ventas del equipo');
    assert.equal(record(9).pasos.compras.observacion, 'Compras revisadas');
    await js("document.getElementById('av-cerrar').click()");
    Object.values(record(9).pasos).forEach((p) => { p.estado = 'completado'; });
    record(9).estado = 'listo'; record(9).completados = record(9).total_pasos;
    await js("window.dispatchEvent(new Event('focus'))");
    await until("Boolean(document.querySelector('[data-revision]'))");
    await js("document.querySelector('[data-revision]').click()");
    await until("document.querySelector('#av-contenido').textContent.includes('Mes en revisión')");
    assert.equal(record(9).declaraciones.length, 0);
    await js("document.querySelector('[data-editar]').click(); document.getElementById('av-declaracion-revision').closest('details').open = true; document.getElementById('av-declaracion-revision').click()");
    await until("!document.getElementById('av-guardar').disabled && document.getElementById('av-declaraciones').textContent.includes('IVA del período')");
    assert.equal(record(9).declaraciones[0].id, 90);
    await js("document.getElementById('av-cerrar').click()");
    await js("document.querySelector('[data-resumen=revision]').click()");
    assert.equal(await js("document.querySelectorAll('#av-contenido tbody tr[data-avance]').length"), 1);
    assert.equal(await js("document.querySelectorAll('#av-resumen button').length"), 4);
    await js("document.querySelector('[data-resumen=revision]').click()");
    // Un cliente semestral envía y revisa octubre aunque falten otros meses.
    record(10).grupo = 'semestral'; record(10).estado = 'listo'; record(10).completados = 4;
    Object.keys(record(10).pasos).slice(0, 4).forEach((paso) => { record(10).pasos[paso].estado = 'completado'; });
    await win.loadFile(path.join(root, 'src/pages/avances.html'), { query: { anio: '2026', mes: '10' } });
    await until("Boolean(document.querySelector('[data-revision]'))");
    await js("document.querySelector('[data-revision]').click()");
    await until("document.querySelector('#av-contenido').textContent.includes('Mes en revisión')");
    assert.equal(record(10).revision_estado, 'en_revision');
    assert.equal(record(10).declaraciones.length, 0);
    await js("document.querySelector('[data-editar]').click()");
    assert.equal(await js("document.getElementById('av-declaracion-revision').textContent"), 'Enviar semestre a revisión');
    await js("document.getElementById('av-marcar-revisado').click()");
    await until("document.getElementById('av-revision-info').textContent.includes('Mes revisado por')");
    assert.equal(record(10).revision_estado, 'revisado');
    await js("document.getElementById('av-declaracion-revision').closest('details').open = true; document.getElementById('av-declaracion-revision').click()");
    await until("document.getElementById('av-editor-error').textContent.includes('07/2026') && !document.getElementById('av-guardar').disabled");
    assert.equal(record(10).revision_estado, 'revisado');
    assert.equal(record(10).declaraciones.length, 0);
    await js("document.getElementById('av-editor-nota').value = 'Corrección posterior a revisión'; document.getElementById('av-form').dispatchEvent(new Event('submit', { cancelable: true }))");
    await until("document.getElementById('av-revision-info').textContent.includes('aún no se ha enviado') && !document.getElementById('av-guardar').disabled");
    assert.equal(record(10).revision_estado, 'sin_enviar');
    await js("document.getElementById('av-cerrar').click()");

    // Meses exclusivos de esta prueba: no alteran las versiones de los casos anteriores.
    record(12).pasos.ventas.observacion = '  \n\t  ';
    win.setContentSize(1280, 1000);
    await win.loadFile(path.join(root, 'src/pages/avances.html'), { query: { anio: '2026', mes: '12' } });
    await until("document.querySelectorAll('#av-contenido tbody tr[data-avance]').length === 1");
    assert.equal(await js("document.querySelectorAll('[data-observaciones]').length"), 0);
    const anchoSinNotas = await js("document.querySelector('.av-tabla').getBoundingClientRect().width");
    const textoLargo = 'COMPROBANTE'.repeat(24);
    const intentoXss = '<img src=x onerror="window.__observacionXss=true"><script>window.__observacionXss=true</script>';
    const observaciones = {
      facturas: 'PDF y XML revisados.\nDocumentos completos para el mes.',
      compras: 'Compras cargadas; pendiente comprobar una factura.',
      retenciones: 'Falta el comprobante de retención del proveedor.',
      conciliacion: 'Conciliación pendiente de confirmar con el banco.',
      contabilidad: `Referencia extensa: ${textoLargo}\n${intentoXss}`,
    };
    Object.entries(observaciones).forEach(([paso, observacion]) => {
      record(11).pasos[paso] = { estado: paso === 'retenciones' ? 'bloqueado' : paso === 'facturas' ? 'completado' : 'en_proceso', observacion };
    });
    record(11).pasos.ventas.observacion = ' \n\t ';
    record(11).estado = 'bloqueado'; record(11).completados = 1; record(11).total_pasos = 6;
    await win.loadFile(path.join(root, 'src/pages/avances.html'), { query: { anio: '2026', mes: '11' } });
    await until("document.querySelectorAll('[data-observaciones=\"10\"] [data-observacion-paso]').length === 5");
    assert.equal(await js("document.getElementById('av-modal').classList.contains('hidden')"), true);
    assert.equal(await js("document.querySelector('[data-observacion-paso=ventas]')"), null);
    assert.equal(await js("document.querySelector('[data-observaciones-panel=\"2026-11-10\"]').open"), false);
    assert.match(await js("document.querySelector('[data-observaciones-panel] > summary').textContent"), /5/);
    assert.equal(await js("document.querySelector('.av-observacion-texto').checkVisibility()"), false);
    await js('document.fonts.ready');
    await win.webContents.capturePage();
    await new Promise((resolve) => setTimeout(resolve, 500));
    fs.writeFileSync(path.join(artifacts, 'observaciones-cerradas.png'), (await win.webContents.capturePage()).toPNG());
    await js("document.querySelector('[data-observaciones-panel] > summary').click()");
    await until("document.querySelector('[data-observaciones-panel]').open && document.querySelector('.av-observacion-texto').checkVisibility()");
    await new Promise((resolve) => setTimeout(resolve, 50));
    for (const [paso, observacion] of Object.entries(observaciones)) {
      const selector = `[data-observaciones="10"] [data-observacion-paso="${paso}"] .av-observacion-texto`;
      assert.equal(await js(`document.querySelector(${JSON.stringify(selector)}).textContent`), observacion);
      assert.equal(await js(`document.querySelector(${JSON.stringify(selector)}).checkVisibility()`), true);
    }
    assert.equal(await js("getComputedStyle(document.querySelector('[data-observacion-paso=facturas] .av-observacion-texto')).whiteSpace"), 'pre-wrap');
    assert.equal(await js("getComputedStyle(document.querySelector('.av-observaciones')).display"), 'flex');
    assert.equal(await js("getComputedStyle(document.querySelector('.av-observaciones')).overflowX"), 'auto');
    assert.ok(await js("document.querySelector('.av-observaciones').scrollWidth > document.querySelector('.av-observaciones').clientWidth"), 'Cinco notas deben desplazarse horizontalmente.');
    assert.ok(await js("[...document.querySelectorAll('.av-observacion')].every(n => Math.abs(n.getBoundingClientRect().top - document.querySelector('.av-observacion').getBoundingClientRect().top) < 1)"), 'Las tarjetas deben compartir una sola fila.');
    assert.ok(await js("document.querySelector('.av-tabla').getBoundingClientRect().width") <= anchoSinNotas + 1, 'Las notas largas no deben ensanchar la tabla.');
    assert.equal(await js("document.querySelectorAll('[data-observaciones] img, [data-observaciones] script').length"), 0);
    assert.equal(await js('window.__observacionXss === undefined'), true);

    // Filtrar y volver a mostrar el cliente conserva el panel abierto.
    await js("document.getElementById('av-buscar').value='cliente inexistente';document.getElementById('av-buscar').dispatchEvent(new Event('input'))");
    assert.equal(await js("document.querySelector('[data-observaciones-panel]')"), null);
    await js("document.getElementById('av-buscar').value='';document.getElementById('av-buscar').dispatchEvent(new Event('input'))");
    assert.equal(await js("document.querySelector('[data-observaciones-panel]').open"), true);

    await js("document.querySelector('[data-observaciones=\"10\"] [data-editar-paso=conciliacion]').click()");
    await until("!document.getElementById('av-modal').classList.contains('hidden')");
    assert.equal(await js("document.getElementById('av-editor-paso').value"), 'conciliacion');
    assert.equal(await js("document.getElementById('av-editor-nota').value"), observaciones.conciliacion);
    assert.equal(await js("document.getElementById('av-editor-ruc').textContent"), '1790000000001');
    await js("document.getElementById('av-editor-nota').value = 'Mi borrador de conciliación'; Object.defineProperty(document, 'hidden', { value: false, configurable: true }); void 0");
    record(11).pasos.facturas.observacion = 'El equipo confirmó los documentos recibidos.';
    record(11).version++;
    await js("window.dispatchEvent(new Event('focus'))");
    await until("document.querySelector('[data-observacion-paso=facturas] .av-observacion-texto').textContent === 'El equipo confirmó los documentos recibidos.'");
    assert.equal(await js("document.getElementById('av-editor-nota').value"), 'Mi borrador de conciliación');
    assert.equal(await js("document.getElementById('av-editor-paso').value"), 'conciliacion');
    assert.equal(await js("document.querySelector('[data-observaciones-panel]').open"), true);
    await js("document.getElementById('av-form').dispatchEvent(new Event('submit', { cancelable: true }))");
    await until("!document.getElementById('av-guardar').disabled && document.querySelector('[data-observacion-paso=conciliacion] .av-observacion-texto').textContent === 'Mi borrador de conciliación'");
    assert.equal(await js("document.querySelector('[data-observaciones-panel]').open"), true);
    await js("document.getElementById('av-cerrar').click()");
    record(11).pasos.contabilidad.observacion = 'Documentación lista para transferir a contabilidad.';
    record(11).version++;
    await js("window.dispatchEvent(new Event('focus'))");
    await until("document.querySelector('[data-observacion-paso=contabilidad] .av-observacion-texto').textContent === 'Documentación lista para transferir a contabilidad.'");
    assert.equal(await js("document.getElementById('av-modal').classList.contains('hidden')"), true);
    await js('document.fonts.ready');
    await win.webContents.capturePage();
    await new Promise((resolve) => setTimeout(resolve, 500));
    fs.writeFileSync(path.join(artifacts, 'observaciones-abiertas.png'), (await win.webContents.capturePage()).toPNG());
    record(12).pasos.facturas.observacion = 'Documentos recibidos para diciembre.';
    await js("document.getElementById('av-mes').value = '12'; document.getElementById('av-mes').dispatchEvent(new Event('change'))");
    await until("document.getElementById('av-total').textContent.includes('Diciembre') && document.querySelectorAll('#av-contenido tbody tr[data-avance]').length === 1");
    assert.equal(await js("document.querySelector('[data-observaciones-panel=\"2026-12-10\"]').open"), false);
    assert.ok(await js("document.querySelector('[data-observaciones]').textContent.includes('Documentos recibidos para diciembre.')"));
    assert.doesNotMatch(await js("document.getElementById('av-contenido').textContent"), /El equipo confirmó|Falta el comprobante/);
    await js("document.querySelector('[data-observaciones-panel] > summary').click()");
    await until("document.querySelector('[data-observaciones-panel]').open");
    await new Promise((resolve) => setTimeout(resolve, 50));
    await js("document.getElementById('av-mes').value = '11'; document.getElementById('av-mes').dispatchEvent(new Event('change'))");
    await until("Boolean(document.querySelector('[data-observaciones-panel=\"2026-11-10\"]'))");
    assert.equal(await js("document.querySelector('[data-observaciones-panel]').open"), true);
    await js("document.querySelector('[data-observaciones-panel] > summary').click()");
    await until("!document.querySelector('[data-observaciones-panel]').open");
    await new Promise((resolve) => setTimeout(resolve, 50));
    await js("document.getElementById('av-mes').value = '12'; document.getElementById('av-mes').dispatchEvent(new Event('change'))");
    await until("Boolean(document.querySelector('[data-observaciones-panel=\"2026-12-10\"]'))");
    assert.equal(await js("document.querySelector('[data-observaciones-panel]').open"), true);
    await js("document.getElementById('av-mes').value = '11'; document.getElementById('av-mes').dispatchEvent(new Event('change'))");
    await until("Boolean(document.querySelector('[data-observaciones-panel=\"2026-11-10\"]'))");
    assert.equal(await js("document.querySelector('[data-observaciones-panel]').open"), false);
    win.setContentSize(1440, 1000);

    dashboardMode = true;
    await win.loadFile(path.join(root, 'src/pages/dashboard_gerente.html'));
    await until("document.getElementById('kpi-clientes').textContent === '2'");
    assert.equal(await js("document.getElementById('rs-trabajo').open"), false);
    await js("document.getElementById('rs-trabajo').open=true");
    await until("document.getElementById('kpi-por-declarar').textContent === '1'");
    assert.equal(await js("document.getElementById('kpi-tareas-pendientes').textContent"), '2');
    assert.equal(await js("document.getElementById('kpi-vencimientos').textContent"), '2');
    assert.equal(await js("document.getElementById('kpi-clientes').textContent"), '2');
    assert.equal(await js("document.querySelectorAll('#tabla-tareas-urgentes [data-nav]').length"), 2);
    await js('document.fonts.ready');
    await win.webContents.capturePage();
    await new Promise((resolve) => setTimeout(resolve, 350));
    fs.writeFileSync(path.join(artifacts, 'resumen-gerente.png'), (await win.webContents.capturePage()).toPNG());

    await win.loadFile(path.join(root, 'src/pages/configuracion.html'));
    await until("document.getElementById('acerca-version').textContent === 'test'");
    assert.equal(await js("document.getElementById('perfil-email').textContent"), 'gerente@empresa.com');
    assert.equal(await js("document.querySelector('[data-tab=notificaciones]')"), null);
    assert.equal(await js("document.getElementById('toggle-notif-email')"), null);
    await js("document.querySelector('[data-tab=seguridad]').click()");
    assert.equal(await js("document.getElementById('cfg-password-nueva').checkVisibility()"), true);
    await navegarDesde("redirigirSegunRolCfg('trabajador')", 'avances.html');

    store.usuarioActual = { id: 3, nombre: 'Beatriz Ruiz', rol: 'trabajador' };
    await win.loadFile(path.join(root, 'src/pages/avances.html'), { query: { anio: '2026', mes: '8', buscar: '1790000000001' } });
    await until("document.querySelectorAll('#av-contenido tbody tr[data-avance]').length === 1");
    assert.ok(await js("document.querySelector('[data-observaciones=\"10\"]').textContent.includes('Falta XML del proveedor')"));
    assert.equal(await js("document.querySelector('[data-observaciones-panel]').open"), false);
    await js("document.querySelector('[data-observaciones-panel] > summary').click()");
    await until("document.querySelector('.av-observacion-texto').checkVisibility()");
    assert.equal(await js("document.getElementById('av-aportante')"), null);
    assert.ok(await js("Boolean(document.querySelector('[data-nav=\"avances.html\"]'))"));
    assert.equal(await js("document.getElementById('av-buscar').value"), '1790000000001');
    assert.equal(await js("document.getElementById('sidebar-otros').open"), false);
    assert.equal(await js("document.querySelector('[data-nav=\"tareas.html\"]').checkVisibility()"), true);
    for (const pagina of ['mensajeria.html', 'rendimiento.html', 'navegador.html', 'sitios_permitidos.html', 'dashboard_trabajador.html']) {
      assert.equal(await js(`document.querySelector('[data-nav="${pagina}"]')`), null);
    }
    await js("document.querySelector('[data-editar]').click()");
    await until("!document.getElementById('av-modal').classList.contains('hidden')");
    assert.equal(await js("document.getElementById('av-guardar-equipo')"), null);
    assert.equal(await js("document.getElementById('av-marcar-revisado').checkVisibility()"), false);
    await js("document.getElementById('av-editor-nota').value='Beatriz continúa el proceso';document.getElementById('av-form').dispatchEvent(new Event('submit', {cancelable:true}))");
    await until("!document.getElementById('av-guardar').disabled && document.getElementById('av-editor-autora').textContent.includes('Beatriz Ruiz')");
    assert.equal(record(8).pasos.compras.observacion, 'Falta XML del proveedor');
    assert.deepEqual(record(8).aportantes.map((persona) => persona.id), [1, 3]);
    assert.match(await js("document.getElementById('av-aportantes').textContent"), /Gerente Prueba, Beatriz Ruiz/);
    assert.equal(requests.filter((r) => r.path.endsWith('/colaboradores') && r.method === 'PUT').length, 0);
    await js("document.getElementById('av-cerrar').click()");
    store.usuarioActual = { id: 1, nombre: 'Gerente Prueba', rol: 'gerente' };
    await win.loadFile(path.join(root, 'src/pages/avances.html'), { query: { anio:'2026', mes:'8' } });
    await until("document.querySelectorAll('#av-aportante option').length === 3");
    await js("document.getElementById('av-aportante').value='3';document.getElementById('av-aportante').dispatchEvent(new Event('change'))");
    assert.equal(await js("document.querySelectorAll('tr[data-avance]').length"),1);
    const avanceRequests = requests.filter((r) => r.path === '/api/v1/avances').length;
    store.usuarioActual = { id: 3, nombre: 'Administrador', rol: 'administrador' };
    await win.loadFile(path.join(root, 'src/pages/avances.html'));
    await until("!document.getElementById('mensaje-error').classList.contains('hidden')");
    assert.equal(await js("document.querySelector('[data-nav=\"avances.html\"]')"), null);
    assert.equal(requests.filter((r) => r.path === '/api/v1/avances').length, avanceRequests);
    assert.deepEqual(errors.filter((e) => !e.includes('net::')), []);
    console.log(`Pantallas reales: Avances independiente, observaciones horizontales, navegación y menú vigente, roles, equipo, sincronización con borradores, conflictos y revisión mensual correctos. Capturas: ${artifacts}`);
    win.destroy(); server.close(); app.exit(0);
  } catch (error) {
    console.error(error); console.error(errors); server.close(); app.exit(1);
  }
});
