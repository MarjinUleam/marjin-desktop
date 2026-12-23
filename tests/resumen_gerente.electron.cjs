const { app, BrowserWindow, ipcMain, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
app.disableHardwareAcceleration();
const root = path.resolve(__dirname, '..'), artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-resumen-ui-'));
app.setPath('userData', path.join(artifacts, 'perfil'));
const store = { accessToken: 'test', usuarioActual: { id: 1, nombre: 'Gerente Prueba', rol: 'gerente' } };
const requests = [], navigations = [], errors = [];
const now = new Date(), year = now.getFullYear(), month = now.getMonth() + 1;
let prepared = false, fail = false, delay = false;
const client = { cliente_id: 10, cliente_nombre: 'Comercial Norte', documento: '0912345678001' };
const money = (honorarios, tareas) => ({ honorarios: String(honorarios), tareas: String(tareas), total: String(honorarios + tareas) });
function summary(url) {
  const anio = Number(url.searchParams.get('anio')), mes = Number(url.searchParams.get('mes'));
  const buscar = url.searchParams.get('buscar'), pagina = Number(url.searchParams.get('pagina'));
  const empty = buscar === 'nadie';
  const origen = url.searchParams.get('origen'), mensual = origen === 'honorarios';
  const result = { anio, mes, origen, fecha_corte: `${anio}-${String(mes).padStart(2, '0')}-20`, clientes_activos: 3,
    previsto: money(mes === month ? 100 : 40, 50), cobrado: money(50, 58), pendiente: money(prepared ? 110 : 70, 30),
    por_preparar: prepared ? [] : [{ cliente_id: 11, monto: '40.00' }], importe_por_preparar: '40.00',
    por_configurar_total: 1, por_conciliar_total: 1,
    por_configurar: empty ? [] : [{ cliente_id: 12, cliente_nombre: '<img src=x onerror="window.__xss=true">', documento: '0911111111', falta_inicio: true, falta_honorarios: true }],
    por_conciliar: empty ? [] : [{ ...client, pago_id: 8, tarea_id: 80, titulo: 'Servicio pagado en físico', importe: '10.00' }],
    deudores: empty ? [] : [{ ...client, honorarios: '70', tareas: '30', total: '100', detalle: [
      { tipo: 'honorarios', anio: year - 1, mes: 12, titulo: `Honorarios 12/${year - 1}`, saldo: '70' },
      { tipo: 'tareas', tarea_id: 40, titulo: 'Servicio de prueba', saldo: '30' }] }, ...(prepared ? [{ cliente_id: 11, cliente_nombre: 'Papelería Central', documento: '0999999999', honorarios: '40', tareas: '0', total: '40', detalle: [{ tipo: 'honorarios', anio, mes, titulo: `Honorarios ${mes}/${anio}`, saldo: '40' }] }] : [])],
    pagos: empty ? [] : [{ ...client, movimiento_id: pagina === 2 ? 52 : 51, fecha: `${anio}-${String(mes).padStart(2, '0')}-${pagina === 2 ? '11' : '10'}`, tipo: 'honorarios', anio: year - 1, mes: 12, titulo: `Honorarios 12/${year - 1}`, monto: '30.00', cuenta: 'Caja' }],
    pagos_total: empty ? 0 : 51, pagina: empty ? 1 : pagina, paginas: empty ? 1 : 2 };
  const grupo = mensual ? 'honorarios' : 'tareas';
  for (const clave of ['previsto','cobrado','pendiente']) result[clave] = { honorarios: mensual ? result[clave].honorarios : '0', tareas: mensual ? '0' : result[clave].tareas, total: result[clave][grupo] };
  result.deudores = result.deudores.filter(d => Number(d[grupo]) > 0).map(d => ({ ...d, total: d[grupo], detalle: d.detalle.filter(p => p.tipo === grupo) }));
  if (mensual) { result.por_conciliar = []; result.por_conciliar_total = 0; }
  else {
    result.por_preparar = []; result.por_configurar = []; result.por_configurar_total = 0;
    result.paginas = 1; result.pagina = 1; result.pagos_total = empty ? 0 : 1;
    result.pagos = empty ? [] : [{ ...client, movimiento_id: 99, fecha: `${anio}-${String(mes).padStart(2,'0')}-10`, tipo: 'tareas', tarea_id: 80, titulo: 'Servicio extra', monto: '58.00', cuenta: 'Caja' }];
  }
  return result;
}
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS'); res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const url = new URL(req.url, 'http://localhost'); let body = ''; for await (const c of req) body += c;
  const data = body ? JSON.parse(body) : null;
  requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), data });
  let result = [];
  if (url.pathname === '/api/v1/resumen-gerente') {
    if (fail) { res.statusCode = 503; res.end(JSON.stringify({ detail: 'No se pudo consultar la base de datos' })); return; }
    result = summary(url);
    if (delay && url.searchParams.get('mes') === '1') await new Promise(r => setTimeout(r, 200));
  } else if (url.pathname === '/api/v1/configuracion') {
    result = { dias_aviso_vencimiento: 7 };
  } else if (url.pathname.endsWith('/preparar-mensualidades')) {
    assert.deepEqual(data.clientes, [{ cliente_id: 11, monto: '40.00' }]); prepared = true; result = { creados: 1 };
    await new Promise(r => setTimeout(r, 50));
  }
  res.end(JSON.stringify(result));
});
ipcMain.on('store:getSync', (e, k) => { e.returnValue = store[k]; });
ipcMain.on('app:leerParcialSync', (e, f) => { e.returnValue = fs.readFileSync(path.join(root, 'src/partials', f), 'utf8'); });
ipcMain.handle('store:get', (_e, k) => store[k]); ipcMain.handle('store:set', (_e, k, v) => { store[k] = v; });
ipcMain.handle('store:delete', (_e, k) => { delete store[k]; }); ipcMain.handle('app:navegar', (_e, p) => navigations.push(p));
ipcMain.handle('app:obtenerVersion', () => 'test'); ipcMain.handle('app:actualizarFondoVentana', () => {});
ipcMain.handle('actualizacion:obtenerEstado', () => null);
let win;
const js = s => win.webContents.executeJavaScript(s);
async function until(s) { for (let i = 0; i < 160; i++) { if (await js(s)) return; await new Promise(r => setTimeout(r, 50)); } throw Error(s); }
app.whenReady().then(async () => {
  const timeout = setTimeout(() => { console.error('Tiempo excedido'); app.exit(1); }, 45000);
  try {
    await new Promise(r => server.listen(0, '127.0.0.1', r)); store.apiBaseUrl = `http://127.0.0.1:${server.address().port}`;
    session.defaultSession.webRequest.onBeforeRequest((details, cb) => cb({ cancel: /^https?:/.test(details.url) && !details.url.startsWith(store.apiBaseUrl + '/') && !['fonts.googleapis.com', 'fonts.gstatic.com'].includes(new URL(details.url).hostname) }));
    win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { preload: path.join(root, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    win.webContents.on('console-message', e => { if (e.level === 'error' && !e.message.includes('net::') && !e.message.startsWith('Failed to load resource:')) errors.push(e.message); });
    await win.loadFile(path.join(root, 'src/pages/dashboard_gerente.html'));
    await until("document.getElementById('kpi-clientes').textContent === '3'");
    assert.match(await js("document.getElementById('rs-previsto').textContent"), /100/);
    assert.match(await js("document.getElementById('rs-cobrado').textContent"), /50/);
    assert.equal(requests.filter(r => r.method === 'POST').length, 0);
    assert.equal(await js("document.getElementById('rs-trabajo').open"), false);
    assert.equal(requests.filter(r => r.path === '/api/v1/tareas').length, 0);
    await js("document.querySelector('#rs-contenido details').open=true;document.querySelector('[data-rs-nav]').click()");
    assert.equal(navigations.at(-1), `cliente_detalle.html?id=10&seccion=cobros&cobros_anio=${year - 1}`);
    await js("document.getElementById('rs-tab-pagos').click()");
    assert.match(await js("document.getElementById('rs-contenido').innerText"), /Fecha de recepción/i);
    assert.match(await js("document.getElementById('rs-contenido').innerText"), new RegExp(`12/${year - 1}`));
    await js("document.getElementById('rs-siguiente').click()");
    await until("document.getElementById('rs-pagina').textContent.includes('2 de 2')");
    assert.match(await js("document.getElementById('rs-cobrado').textContent"), /50/);
    await js("document.getElementById('rs-tab-revisar').click()");
    assert.doesNotMatch(await js("document.getElementById('rs-contenido').innerText"), /Confirmados sin ingreso registrado/);
    await js("document.querySelector('[data-rs-origen=extras]').click()");
    await until("document.getElementById('rs-cobrado').textContent === '$58.00'");
    assert.equal(await js("document.getElementById('rs-titulo').textContent"), 'Servicios extra');
    assert.equal(await js("document.getElementById('rs-preparar').checkVisibility()"), false);
    await js("document.getElementById('rs-cobro-extra').click()");
    for (let i=0;i<40 && navigations.at(-1)!=='pagos.html';i++) await new Promise(r=>setTimeout(r,10));
    assert.equal(navigations.at(-1), 'pagos.html');
    await js("document.getElementById('rs-tab-revisar').click()");
    assert.match(await js("document.getElementById('rs-contenido').innerText"), /Confirmados sin ingreso registrado/);
    await js("document.querySelector('[data-rs-origen=honorarios]').click()");
    await until("document.getElementById('rs-cobrado').textContent === '$50.00'");
    await js("document.getElementById('rs-tab-revisar').click()");
    assert.equal(await js("document.querySelector('#rs-contenido img')"), null);
    assert.equal(await js('window.__xss'), undefined);
    await js("document.getElementById('rs-buscar').value='nadie';document.getElementById('rs-buscar').dispatchEvent(new Event('input'))");
    await until("document.getElementById('rs-contenido').innerText.includes('No hay registros')");
    assert.match(await js("document.getElementById('rs-cobrado').textContent"), /50/);
    await js("document.getElementById('rs-buscar').value='';document.getElementById('rs-buscar').dispatchEvent(new Event('input'))");
    await until("document.getElementById('rs-contenido').innerText.includes('Honorarios por configurar')");
    await js("document.getElementById('rs-tab-pendientes').click();document.getElementById('rs-preparar').click()");
    assert.equal(await js("document.getElementById('rs-confirmar-preparacion').open"), true);
    assert.match(await js("document.getElementById('rs-preparacion-detalle').textContent"), /40/);
    await js("document.getElementById('rs-cancelar-preparacion').click()");
    assert.equal(requests.filter(r => r.method === 'POST').length, 0);
    await js("document.getElementById('rs-preparar').click();document.getElementById('rs-confirmar').click();document.getElementById('rs-confirmar').click()");
    await until("!document.getElementById('rs-confirmar-preparacion').open && document.getElementById('rs-preparar').classList.contains('hidden')");
    assert.equal(requests.filter(r => r.method === 'POST').length, 1);
    await js('document.fonts.ready;new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    fs.writeFileSync(path.join(artifacts, 'resumen.png'), (await win.webContents.capturePage()).toPNG());
    await js("document.documentElement.classList.add('dark')");
    await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    fs.writeFileSync(path.join(artifacts, 'resumen-oscuro.png'), (await win.webContents.capturePage()).toPNG());
    await js("document.getElementById('rs-trabajo').open=true");
    await until("document.getElementById('kpi-tareas-pendientes').textContent === '0'");
    assert.equal(requests.filter(r => r.path === '/api/v1/tareas').length, 1);
    await js("document.getElementById('rs-trabajo').open=false");
    delay = true;
    await js(`document.getElementById('rs-mes').value='${year}-01';document.getElementById('rs-mes').dispatchEvent(new Event('change'))`);
    await new Promise(r => setTimeout(r, 30));
    await js(`document.getElementById('rs-mes').value='${year}-02';document.getElementById('rs-mes').dispatchEvent(new Event('change'))`);
    await new Promise(r => setTimeout(r, 300));
    assert.equal(await js("document.getElementById('rs-mes').value"), `${year}-02`);
    assert.match(await js("document.getElementById('rs-corte').textContent"), /02|feb/);
    fail = true;
    await js("document.getElementById('rs-actualizar').click()");
    await until("document.getElementById('mensaje-error').checkVisibility()");
    assert.equal(await js("document.getElementById('rs-cobrado').textContent"), '—');
    assert.equal(await js("document.getElementById('rs-contenido').children.length"), 0);
    const consultasAntes = requests.filter(r => r.path === '/api/v1/resumen-gerente').length;
    store.usuarioActual = { id: 2, nombre: 'Trabajadora Prueba', rol: 'trabajador' };
    await win.loadFile(path.join(root, 'src/pages/dashboard_gerente.html'));
    await js('new Promise(r=>setTimeout(r,100))');
    assert.equal(requests.filter(r => r.path === '/api/v1/resumen-gerente').length, consultasAntes);
    assert.deepEqual(errors, []);
    console.log('Resumen gerente: separación de importes, pendientes, fechas reales, búsqueda, paginación, preparación explícita, roles y errores. Capturas: ' + artifacts);
    clearTimeout(timeout); win.destroy(); server.close(); app.exit(0);
  } catch (e) { console.error(e, errors, requests, win ? await js("document.getElementById('mensaje-error')?.textContent") : 'sin ventana'); clearTimeout(timeout); server.close(); app.exit(1); }
});
