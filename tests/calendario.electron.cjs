const { app, BrowserWindow, ipcMain } = require('electron');
app.disableHardwareAcceleration();
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const root = path.resolve(__dirname, '..');
const artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-calendario-ui-'));
app.setPath('userData', path.join(artifacts, 'perfil'));
const store = { accessToken: 'test', usuarioActual: { id: 2, nombre: 'Ana Prueba', rol: 'trabajador' } };
const anio = new Date().getFullYear();
const requests = [], navegaciones = [], errores = [];
const evento = (id, cliente_id, tipo, periodo_anio, periodo_mes, fecha) => ({ id, cliente_id,
  cliente_nombre: 'Cliente de otra trabajadora', tipo_declaracion: tipo, periodo_anio,
  periodo_mes, fecha_vencimiento: fecha, fecha_atencion: fecha, tarea_id: null });
const eventos = [
  evento(101, 10, 'iva_semestral', anio, 12, `${anio + 1}-01-15`),
  evento(102, 10, 'renta_anual', anio, null, `${anio + 1}-04-15`),
  evento(103, 10, 'iva_semestral', anio + 1, 6, `${anio + 1}-07-15`),
  evento(201, 11, 'iva_mensual', anio - 1, 12, `${anio}-01-10`),
  evento(301, 12, 'renta_anual', anio, null, `${anio + 1}-04-18`),
  ...['completada', 'en_proceso', 'requisitos_listos', 'completada', 'cancelada', null].map((estado, i) => ({
    ...evento(401 + i, 14, 'iva_mensual', anio, 10, `${anio}-11-20`),
    cliente_nombre: ['Comercial Norte', 'Papelería Central', 'Bazar Detalles', 'Servicios Rivera', 'Cliente cancelado', 'Cliente pendiente'][i],
    tarea_id: estado ? 2001 + i : null, tarea_estado: estado,
  })),
];
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const url = new URL(req.url, 'http://localhost');
  let body = ''; for await (const bloque of req) body += bloque;
  const payload = body ? JSON.parse(body) : null;
  requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: req.method, payload });
  let data = [];
  if (url.pathname === '/api/v1/vencimientos') {
    data = eventos.filter((v) => (!url.searchParams.get('cliente_id') || String(v.cliente_id) === url.searchParams.get('cliente_id'))
      && (!url.searchParams.get('anio') || String(v.periodo_anio) === url.searchParams.get('anio')));
  } else if (url.pathname.startsWith('/api/v1/clientes/')) {
    res.statusCode = 403; data = { detail: 'Cliente de otra trabajadora' };
  } else if (url.pathname.endsWith('/crear-tarea')) {
    data = { id: 1000 };
  }
  res.end(JSON.stringify(data));
});
ipcMain.on('store:getSync', (e, k) => { e.returnValue = store[k]; });
ipcMain.on('app:leerParcialSync', (e, f) => { e.returnValue = fs.readFileSync(path.join(root, 'src/partials', f), 'utf8'); });
ipcMain.handle('store:get', (_e, k) => store[k]);
ipcMain.handle('store:set', (_e, k, v) => { store[k] = v; });
ipcMain.handle('store:delete', (_e, k) => { delete store[k]; });
ipcMain.handle('app:navegar', (_e, pagina) => { navegaciones.push(pagina); });
ipcMain.handle('app:obtenerVersion', () => 'test');
ipcMain.handle('app:actualizarFondoVentana', () => {});
ipcMain.handle('actualizacion:obtenerEstado', () => null);
let win;
const js = (s) => win.webContents.executeJavaScript(s);
async function hasta(s) {
  for (let i = 0; i < 160; i++) {
    if (await js(s)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw Error('No se cumplió: ' + s);
}
async function abrir(query) {
  await win.loadFile(path.join(root, 'src/pages/calendario.html'), { query });
  await hasta("document.querySelectorAll('#cal-grid > div').length >= 28");
}
app.whenReady().then(async () => {
  try {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    store.apiBaseUrl = `http://127.0.0.1:${server.address().port}`;
    win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: {
      preload: path.join(root, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
    } });
    win.webContents.on('console-message', (e) => { if (e.level === 'error' && !e.message.includes('net::')) errores.push(e.message); });

    // Desde un cliente semestral salta a la próxima fecha real, aunque caiga en otro año.
    await abrir({ cliente_id: '10' });
    assert.equal(await js("document.getElementById('cal-mes-titulo').textContent"), `Enero ${anio + 1}`);
    assert.equal(await js("document.getElementById('filtro-anio').value"), String(anio + 1));
    assert.ok(await js("Boolean(document.querySelector('[data-avances-calendario=\"101\"]'))"));
    assert.equal(await js("document.getElementById('cal-proximos')"), null);
    assert.equal(await js("document.querySelector('main aside')"), null);
    assert.equal(await js("document.getElementById('cal-sin-fechas').checkVisibility()"), false);
    assert.equal(requests.filter((r) => r.path.startsWith('/api/v1/clientes/')).length, 0);
    assert.ok(requests.filter((r) => r.path === '/api/v1/vencimientos').every((r) => !r.query.anio));
    await js("document.querySelector('[data-avances-calendario=\"101\"]').click()");
    assert.equal(navegaciones.at(-1), `avances.html?cliente_id=10&anio=${anio}&mes=12`);
    await js("document.querySelector('[data-dia]').click()");
    assert.equal(await js("document.getElementById('ct-usuario')"), null);
    await js("document.querySelector('[data-crear-tarea]').click();document.querySelector('[data-crear-tarea]').click()");
    for (let i = 0; i < 160 && navegaciones.at(-1) !== 'detalle_tarea.html?id=1000'; i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(navegaciones.at(-1), 'detalle_tarea.html?id=1000');
    const inicios = requests.filter((r) => r.path.endsWith('/crear-tarea'));
    assert.equal(inicios.length, 1);
    assert.equal(inicios[0].payload.usuario_asignado_id, null);
    assert.equal(requests.filter((r) => r.path === '/api/v1/usuarios').length, 0);
    const consultas = requests.filter((r) => r.path === '/api/v1/vencimientos').length;
    await js("document.getElementById('filtro-tipo').value='renta_anual';document.getElementById('filtro-tipo').dispatchEvent(new Event('change'))");
    assert.equal(await js("document.getElementById('cal-mes-titulo').textContent"), `Abril ${anio + 1}`);
    assert.ok(await js("Boolean(document.querySelector('[data-avances-calendario=\"102\"]'))"));
    assert.equal(requests.filter((r) => r.path === '/api/v1/vencimientos').length, consultas);
    await js("document.getElementById('filtro-tipo').value='';document.getElementById('filtro-tipo').dispatchEvent(new Event('change'))");
    await js('document.fonts.ready');
    await new Promise((r) => setTimeout(r, 200));
    fs.writeFileSync(path.join(artifacts, 'calendario.png'), (await win.webContents.capturePage()).toPNG());

    // Enero conserva la declaración del período de diciembre del año anterior.
    await abrir({ cliente_id: '11' });
    assert.equal(await js("document.getElementById('cal-mes-titulo').textContent"), `Enero ${anio}`);
    assert.ok(await js("Boolean(document.querySelector('[data-avances-calendario=\"201\"]'))"));
    await abrir({ cliente_id: '12' });
    assert.equal(await js("document.getElementById('cal-mes-titulo').textContent"), `Abril ${anio + 1}`);

    // Un cliente sin calendario no inventa fechas ni exige abrir su ficha privada.
    const antes = requests.length;
    await abrir({ cliente_id: '13' });
    assert.equal(await js("document.querySelectorAll('[data-avances-calendario]').length"), 0);
    assert.match(await js("document.getElementById('cal-sin-fechas').textContent"), /no tiene fechas tributarias registradas/);
    assert.equal(await js("document.getElementById('mensaje-error').checkVisibility()"), false);
    assert.equal(requests.slice(antes).filter((r) => r.method !== 'GET').length, 0);

    // El enlace explícito se respeta y las flechas mantienen mes/año coherentes.
    await abrir({ anio: String(anio), mes: '12' });
    assert.equal(await js("document.getElementById('cal-mes-titulo').textContent"), `Diciembre ${anio}`);
    await js("document.getElementById('cal-mes-siguiente').click()");
    assert.equal(await js("document.getElementById('filtro-anio').value"), String(anio + 1));
    assert.equal(await js("document.getElementById('cal-mes-titulo').textContent"), `Enero ${anio + 1}`);
    assert.ok(await js("Boolean(document.querySelector('[data-avances-calendario=\"101\"]'))"));
    await js(`document.getElementById('filtro-anio').value='${anio + 2}';document.getElementById('filtro-anio').dispatchEvent(new Event('change'))`);
    assert.equal(await js("document.getElementById('cal-mes-titulo').textContent"), `Enero ${anio + 2}`);
    await js("document.getElementById('cal-hoy').click()");
    assert.equal(await js("document.getElementById('filtro-anio').value"), String(anio));

    // El estado se ve sin abrir la tarea; el resumen incluye completadas ocultas por el límite de tres.
    await abrir({ cliente_id: '14', anio: String(anio), mes: '11' });
    assert.match(await js("document.querySelector('#cal-grid [data-avances-calendario=\"401\"]').innerText"), /Completada/);
    assert.equal(await js("document.querySelector('#cal-grid [data-avances-calendario=\"401\"]').dataset.estadoTarea"), 'completada');
    assert.match(await js(`document.querySelector('[data-dia="${anio}-11-20"]').innerText`), /2 completadas/);
    assert.doesNotMatch(await js("document.querySelector('#cal-grid [data-avances-calendario=\"403\"]').innerText"), /Completada/);
    assert.match(await js("document.querySelector('#cal-grid [data-avances-calendario=\"403\"]').innerText"), /Por presentar/);
    await js(`document.querySelector('[data-dia="${anio}-11-20"]').click()`);
    assert.equal(await js("document.querySelectorAll('#dia-lista [data-estado-tarea=\"completada\"]').length"), 2);
    assert.match(await js("document.getElementById('dia-lista').innerText"), /Cancelada/);
    assert.match(await js("document.getElementById('dia-lista').innerText"), /Sin iniciar/);
    await js("document.querySelector('#dia-lista [data-estado-tarea=\"completada\"] [data-ver-tarea]').click()");
    assert.equal(navegaciones.at(-1), 'detalle_tarea.html?id=2001');
    await js("document.getElementById('dia-cerrar').click()");
    eventos.find((v) => v.id === 402).tarea_estado = 'completada';
    const antesActualizar = requests.filter((r) => r.path === '/api/v1/vencimientos').length;
    await js("document.getElementById('cal-actualizar').click()");
    await hasta("document.querySelector('#cal-grid [data-avances-calendario=\"402\"]')?.dataset.estadoTarea === 'completada'");
    assert.equal(requests.filter((r) => r.path === '/api/v1/vencimientos').length, antesActualizar + 1);
    assert.equal(await js("document.getElementById('cal-mes-titulo').textContent"), `Noviembre ${anio}`);
    assert.match(await js(`document.querySelector('[data-dia="${anio}-11-20"]').innerText`), /3 completadas/);
    assert.equal(await js("document.getElementById('modal-dia').checkVisibility()"), false);
    await js('document.fonts.ready');
    await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    fs.writeFileSync(path.join(artifacts, 'calendario-estados.png'), (await win.webContents.capturePage()).toPNG());
    await js("document.documentElement.classList.add('dark')");
    await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    fs.writeFileSync(path.join(artifacts, 'calendario-estados-oscuro.png'), (await win.webContents.capturePage()).toPNG());
    store.usuarioActual = { id: 1, nombre: 'Gerente Prueba', rol: 'gerente' };
    await abrir({ cliente_id: '14', anio: String(anio), mes: '11' });
    assert.match(await js("document.querySelector('#cal-grid [data-avances-calendario=\"401\"]').innerText"), /Completada/);
    assert.deepEqual(errores, []);
    console.log(`Calendario: fechas de atención, enero fiscal anterior, semestrales/anuales, equipo, filtros y estado vacío correctos. Captura: ${artifacts}`);
    win.destroy(); server.close(); app.exit(0);
  } catch (e) {
    console.error(e); console.error(errores); server.close(); app.exit(1);
  }
});
