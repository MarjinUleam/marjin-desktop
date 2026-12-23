const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
app.disableHardwareAcceleration();
const root = path.resolve(__dirname, '..');
const artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-mapa-clientes-ui-'));
app.setPath('userData', path.join(artifacts, 'perfil'));
const store = { accessToken: 'solo-prueba', usuarioActual: { id: 1, nombre: 'Gerente Prueba', rol: 'gerente' } };
const solicitudes = [], navegaciones = [], errores = [];
let fallar = false, retirarUrgente = false, vacio = false;
const fila = (id, nombre, nivel, dias, fecha, legal = fecha) => ({ cliente_id: id, cliente_nombre: nombre,
  documento: `099${String(id).padStart(7, '0')}001`, vencimiento_id: id, tipo_declaracion: 'iva_mensual',
  periodo_anio: 2026, periodo_mes: 10, fecha_atencion: fecha, fecha_vencimiento: legal,
  dias_restantes: dias, nivel, declaraciones_pendientes: id === 11 ? 2 : 1 });
const clientes = [
  fila(10, 'Comercial Norte', 'vencido', -1, '2026-11-24'),
  fila(11, 'Bazar Detalles', 'urgente', 0, '2026-11-25', '2026-11-28'),
  fila(12, 'Papelería Central', 'proximo', 3, '2026-11-28'),
  fila(13, 'Taller del Sur', 'programado', 15, '2026-12-10'),
  fila(14, '<img src=x onerror="window.__xss=true">', 'programado', 16, '2026-12-11'),
];
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const url = new URL(req.url, 'http://localhost');
  solicitudes.push({ ruta: url.pathname, metodo: req.method, query: Object.fromEntries(url.searchParams) });
  let datos = [];
  if (url.pathname === '/api/v1/vencimientos/mapa-clientes') {
    if (fallar) { res.statusCode = 503; res.end(JSON.stringify({ detail: 'No se pudo consultar la base de datos' })); return; }
    const lista = vacio ? [] : clientes.filter(c => (!retirarUrgente || c.cliente_id !== 11)
      && (!url.searchParams.has('cliente_id') || String(c.cliente_id) === url.searchParams.get('cliente_id')));
    const resumen = Object.fromEntries(['vencido','urgente','proximo','programado'].map(n => [n, lista.filter(c => c.nivel === n).length]));
    datos = { hoy: '2026-11-25', hasta: '2026-12-25', ventana_dias: 30, dias_aviso: 5, resumen, clientes: lista };
  } else if (url.pathname === '/api/v1/resumen-gerente') {
    const monto = { total: '0', honorarios: '0', tareas: '0' };
    datos = { anio: 2026, mes: 11, origen: 'honorarios', fecha_corte: '2026-11-25', clientes_activos: 5,
      previsto: monto, cobrado: monto, pendiente: monto, por_preparar: [], importe_por_preparar: '0',
      por_configurar: [], por_configurar_total: 0, por_conciliar: [], por_conciliar_total: 0,
      deudores: [], pagos: [], pagos_total: 0, pagina: 1, paginas: 1 };
  }
  res.end(JSON.stringify(datos));
});
ipcMain.on('store:getSync', (e, k) => { e.returnValue = store[k]; });
ipcMain.on('app:leerParcialSync', (e, f) => { e.returnValue = fs.readFileSync(path.join(root, 'src/partials', f), 'utf8'); });
ipcMain.handle('store:get', (_, k) => store[k]);
ipcMain.handle('store:set', (_, k, v) => { store[k] = v; });
ipcMain.handle('store:delete', (_, k) => { delete store[k]; });
ipcMain.handle('app:navegar', (_, ruta) => { navegaciones.push(ruta); });
ipcMain.handle('app:obtenerVersion', () => 'prueba-mapa');
ipcMain.handle('app:actualizarFondoVentana', () => {});
ipcMain.handle('actualizacion:obtenerEstado', () => null);
let win;
const js = codigo => win.webContents.executeJavaScript(codigo);
async function hasta(codigo) {
  for (let i = 0; i < 160; i++) {
    if (await js(`Boolean(${codigo})`)) return;
    await new Promise(r => setTimeout(r, 50));
  }
  throw Error('No se cumplió: ' + codigo);
}
async function abrir(query = {}) {
  await win.loadFile(path.join(root, 'src/pages/mapa_clientes.html'), { query });
  await hasta("!document.getElementById('mc-resultados').classList.contains('hidden')");
}
async function captura(nombre) {
  await js('document.fonts.ready');
  await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  fs.writeFileSync(path.join(artifacts, nombre + '.png'), (await win.webContents.capturePage()).toPNG());
}
app.whenReady().then(async () => {
  const limite = setTimeout(() => { console.error('Tiempo excedido en mapa de clientes'); server.close(); app.exit(1); }, 45000);
  try {
    await new Promise(r => server.listen(0, '127.0.0.1', r)); store.apiBaseUrl = `http://127.0.0.1:${server.address().port}`;
    win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: {
      preload: path.join(root, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
    } });
    win.webContents.on('console-message', e => { if (e.level === 'error' && !e.message.includes('net::')) errores.push(e.message); });
    await abrir();
    assert.equal(await js("document.querySelectorAll('[data-mc-cliente]').length"), 5);
    assert.equal(await js("document.querySelector('[data-mc-cliente]').dataset.nivel"), 'vencido');
    assert.equal(await js("document.querySelector('#mc-grid img')"), null);
    assert.equal(await js("window.__xss === true"), false);
    assert.match(await js("document.getElementById('mc-periodo').textContent"), /5 días/);
    await captura('mapa-clientes');
    await js("document.querySelector('#mc-niveles [data-nivel=urgente]').click()");
    assert.equal(await js("document.querySelectorAll('[data-mc-cliente]').length"), 1);
    assert.match(await js("document.getElementById('mc-grid').textContent"), /Vencimiento: 28/);
    await js("document.querySelector('[data-mc-cliente]').click()");
    await new Promise(r => setTimeout(r, 30));
    assert.equal(navegaciones.at(-1), 'calendario.html?cliente_id=11&anio=2026&mes=11');
    await js("document.getElementById('mc-buscar').value='papeleria';document.getElementById('mc-buscar').dispatchEvent(new Event('input'))");
    assert.equal(await js("document.querySelectorAll('[data-mc-cliente]').length"), 0);
    assert.match(await js("document.getElementById('mc-vacio').textContent"), /filtros/);
    await js("document.getElementById('mc-todos').click();document.getElementById('mc-buscar').value='papeleria';document.getElementById('mc-buscar').dispatchEvent(new Event('input'))");
    assert.equal(await js("document.querySelector('[data-mc-cliente]').dataset.mcCliente"), '12');
    await js("document.getElementById('mc-todos').click()");
    retirarUrgente = true;
    await js("document.getElementById('mc-actualizar').click();document.getElementById('mc-actualizar').click()");
    await hasta("document.querySelectorAll('[data-mc-cliente]').length === 4");
    assert.equal(await js("document.querySelector('[data-mc-cliente=\"11\"]')"), null);
    fallar = true;
    await js("document.getElementById('mc-actualizar').click()");
    await hasta("!document.getElementById('mc-error').classList.contains('hidden')");
    assert.equal(await js("document.getElementById('mc-resultados').classList.contains('hidden')"), true);
    fallar = false; retirarUrgente = false;
    await js("document.getElementById('mc-actualizar').click()");
    await hasta("!document.getElementById('mc-resultados').classList.contains('hidden')");
    store.temaOscuro = true; win.setSize(1024, 768); await abrir();
    assert.equal(await js("document.documentElement.classList.contains('dark')"), true);
    await captura('mapa-clientes-oscuro');
    store.temaOscuro = false; win.setSize(1440, 1000);
    vacio = true; await abrir();
    assert.match(await js("document.getElementById('mc-vacio').textContent"), /No hay declaraciones pendientes/);
    vacio = false;
    store.usuarioActual = { id: 2, nombre: 'Trabajadora Prueba', rol: 'trabajador' };
    await abrir({ cliente_id: '11' });
    assert.equal(await js("document.querySelectorAll('[data-mc-cliente]').length"), 1);
    await js("document.getElementById('mc-volver').click()");
    await new Promise(r => setTimeout(r, 30)); assert.equal(navegaciones.at(-1), 'calendario.html?cliente_id=11');
    await win.loadFile(path.join(root, 'src/pages/calendario.html'), { query: { cliente_id: '11' } });
    await hasta("document.querySelectorAll('#cal-grid > div').length >= 28");
    await js("document.getElementById('cal-mapa-clientes').click()");
    await new Promise(r => setTimeout(r, 30)); assert.equal(navegaciones.at(-1), 'mapa_clientes.html?cliente_id=11');
    store.usuarioActual = { id: 1, nombre: 'Gerente Prueba', rol: 'gerente' };
    await win.loadFile(path.join(root, 'src/pages/dashboard_gerente.html'));
    await hasta("document.getElementById('aviso-declaraciones-texto').textContent.includes('3 clientes')");
    await js("document.getElementById('aviso-declaraciones-mapa').click()");
    await new Promise(r => setTimeout(r, 30)); assert.equal(navegaciones.at(-1), 'mapa_clientes.html');
    const antes = solicitudes.length;
    store.usuarioActual = { id: 3, nombre: 'Admin', rol: 'administrador' };
    await win.loadFile(path.join(root, 'src/pages/mapa_clientes.html'));
    await hasta("document.getElementById('mc-error').textContent.includes('Tu rol')");
    assert.equal(solicitudes.slice(antes).filter(r => r.ruta.endsWith('/mapa-clientes')).length, 0);
    assert.ok(solicitudes.every(r => r.metodo === 'GET'));
    assert.deepEqual(errores, []);
    console.log('Mapa de clientes: prioridades, filtros, fechas, cambios de estado, roles, alertas, errores y navegación verificados. Capturas: ' + artifacts);
    clearTimeout(limite); win.destroy(); server.close(); app.exit(0);
  } catch (error) { console.error(error, errores); clearTimeout(limite); server.close(); app.exit(1); }
});
