const { app, BrowserWindow, ipcMain } = require('electron');
app.disableHardwareAcceleration();
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const root = path.resolve(__dirname, '..'), artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-declaraciones-equipo-'));
app.setPath('userData', path.join(artifacts, 'perfil'));
const store = { accessToken: 'test', usuarioActual: { id: 3, nombre: 'Beto Prueba', rol: 'trabajador' } };
const requests = [], errors = [], navigations = [], comentarios = [], documentos = [], externos = [];
const personas = [{ id: 2, nombre: 'Ana Prueba' }, { id: 3, nombre: 'Beto Prueba' }, { id: 4, nombre: 'Carla <equipo>' }];
const base = { tipo: 'declaracion', clasificacion: 'tributario', estado: 'pendiente', cliente_id: 20,
  cliente_nombre: 'Cliente compartido', cliente_documento: '0912345678001', cliente_responsable_id: 2,
  usuario_asignado_id: 2, usuario_asignado_nombre: 'Ana Prueba', fecha_asignacion: '2026-10-01T12:00:00Z',
  declarado: false, categoria_requiere_documentos: true, periodo_anio: 2026, periodo_mes: 10, tipo_declaracion_sri: 'iva_mensual' };
const tareas = [
  { ...base, id: 100, titulo: 'IVA de octubre', aportantes: [personas[0]] },
  { ...base, id: 101, titulo: 'Declaración con aporte de Beto', aportantes: [personas[1]] },
  { ...base, id: 201, tipo: 'otro', titulo: 'Trabajo individual de Ana', aportantes: [] },
];
let forzar403Finanzas = false;
let forzar403Documentos = false, firmaDocumentos = 0, rutaDocumentoInvalida = false;
function aportar(tarea) {
  const persona = personas.find((p) => p.id === store.usuarioActual.id);
  if (persona && !tarea.aportantes.some((p) => p.id === persona.id)) tarea.aportantes.push(persona);
}
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const url = new URL(req.url, 'http://localhost');
  let body = ''; for await (const bloque of req) body += bloque;
  const data = body && req.headers['content-type']?.includes('application/json') ? JSON.parse(body) : null;
  requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: req.method, data, autenticada: req.headers.authorization === 'Bearer test' });
  let result = [];
  const match = url.pathname.match(/^\/api\/v1\/tareas\/(\d+)(?:\/(.*))?$/);
  if (url.pathname === '/api/v1/tareas') {
    if (req.method === 'POST') {
      result = { ...base, ...data, id: 999, aportantes: [], usuario_asignado_id: 2 }; tareas.push(result);
    } else result = tareas.filter((t) => store.usuarioActual.rol === 'gerente' || t.tipo === 'declaracion' || t.usuario_asignado_id === store.usuarioActual.id);
  } else if (match) {
    const tarea = tareas.find((t) => t.id === Number(match[1]));
    if (match[2] === 'estado') { tarea.estado = data.estado; aportar(tarea); result = tarea; }
    else if (match[2] === 'comentarios') {
      if (data) { aportar(tarea); comentarios.push({ id: 1, usuario_id: store.usuarioActual.id, usuario_nombre: store.usuarioActual.nombre, comentario: data.comentario, fecha: '2026-10-01T12:00:00Z' }); }
      result = comentarios;
    } else if (match[2] === 'documentos') {
      if (req.method === 'POST') { aportar(tarea); documentos.push({ id: 1, usuario_id: store.usuarioActual.id, nombre_original: 'declaracion.pdf', fecha_subida: '2026-10-01T12:00:00Z' }); }
      if (forzar403Documentos) { res.statusCode = 403; result = { detail: 'Sin acceso al documento' }; }
      else {
        firmaDocumentos++;
        result = documentos.map((d) => ({ ...d, archivo_url: rutaDocumentoInvalida ? 'https://otro-servidor.test/privado.pdf?token=firma' : `/uploads/documentos/declaracion.pdf?token=firma-${firmaDocumentos}` }));
      }
    } else if (match[2] === 'historial') result = [];
    else result = tarea;
  } else if (url.pathname === '/api/v1/tareas/opciones/clientes-declaraciones') {
    result = [{ id: 10, nombre_cliente: 'Cliente propio', ruc_cedula: '0912345679001' }, { id: 20, nombre_cliente: 'Cliente compartido', ruc_cedula: '0912345678001' }];
  } else if (url.pathname === '/api/v1/clientes') {
    result = [{ id: 10, nombre_cliente: 'Cliente propio', ruc_cedula: '0912345679001', activo: true }];
  } else if (url.pathname === '/api/v1/usuarios') {
    result = personas.map((p) => ({ ...p, activo: true, rol: { codigo: 'trabajador' } }));
  } else if (url.pathname.startsWith('/api/v1/pagos/por-tarea/')) {
    res.statusCode = forzar403Finanzas ? 403 : 404; result = { detail: forzar403Finanzas ? 'Sin acceso financiero' : 'Sin pago' };
  } else if (url.pathname === '/api/v1/dinero/movimientos' && forzar403Finanzas) {
    res.statusCode = 403; result = { detail: 'Sin acceso financiero' };
  }
  res.end(JSON.stringify(result));
});
ipcMain.on('store:getSync', (e, k) => { e.returnValue = store[k]; });
ipcMain.on('app:leerParcialSync', (e, f) => { e.returnValue = fs.readFileSync(path.join(root, 'src/partials', f), 'utf8'); });
ipcMain.handle('store:get', (_e, k) => store[k]); ipcMain.handle('store:set', (_e, k, v) => { store[k] = v; });
ipcMain.handle('store:delete', (_e, k) => { delete store[k]; });
ipcMain.handle('app:navegar', (_e, pagina) => { navigations.push(pagina); });
ipcMain.handle('app:abrirExterno', (_e, url) => { externos.push(url); });
ipcMain.handle('app:obtenerVersion', () => 'test'); ipcMain.handle('app:actualizarFondoVentana', () => {});
ipcMain.handle('actualizacion:obtenerEstado', () => null);
let win;
const js = (s) => win.webContents.executeJavaScript(s);
async function hasta(s) { for (let i = 0; i < 160; i++) { if (await js(s)) return; await new Promise((r) => setTimeout(r, 50)); } throw Error('No se cumplió: ' + s); }
async function detalle(id) {
  await win.loadFile(path.join(root, 'src/pages/detalle_tarea.html'), { query: { id: String(id) } });
  await hasta("document.getElementById('titulo-tarea').textContent !== 'Cargando...' && document.querySelector('#meta-tarea').textContent.includes('Vence')");
}
async function lista() {
  await win.loadFile(path.join(root, 'src/pages/tareas.html'));
  await hasta("Boolean(document.querySelector('[data-ver=\"100\"]'))");
}
app.whenReady().then(async () => {
  try {
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); store.apiBaseUrl = `http://127.0.0.1:${server.address().port}`;
    win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: {
      preload: path.join(root, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
    } });
    win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/net::|403|404/.test(e.message)) errors.push(e.message); });
    await detalle(100);
    assert.match(await js("document.getElementById('meta-tarea').textContent"), /Equipo.*Ana Prueba/);
    assert.doesNotMatch(await js("document.getElementById('meta-tarea').textContent"), /Asignada a/);
    assert.equal(await js("document.getElementById('btn-reasignar')"), null);
    assert.equal(await js("document.getElementById('btn-declarar')"), null);
    assert.equal(await js("document.getElementById('link-cliente')"), null);
    assert.equal(await js("document.getElementById('card-pago').checkVisibility()"), false);
    assert.equal(requests.filter((r) => r.path.startsWith('/api/v1/pagos/') || r.path === '/api/v1/dinero/movimientos').length, 0);
    await js("document.getElementById('input-comentario').value='Continúo la preparación';document.getElementById('btn-comentar').click()");
    await hasta("document.getElementById('meta-tarea').textContent.includes('Beto Prueba')");
    await js("document.getElementById('btn-empezar').click()");
    await hasta("document.getElementById('badge-estado').textContent === 'En proceso'");
    assert.equal(tareas[0].estado, 'en_proceso');

    store.usuarioActual = { id: 4, nombre: 'Carla <equipo>', rol: 'trabajador' };
    await detalle(100);
    await js("const archivo=new File(['pdf'],'declaracion.pdf',{type:'application/pdf'});const dt=new DataTransfer();dt.items.add(archivo);const input=document.getElementById('input-documento');input.files=dt.files;input.dispatchEvent(new Event('change'))");
    await hasta("document.getElementById('meta-tarea').textContent.includes('Carla <equipo>')");
    assert.equal(await js("document.querySelectorAll('#meta-tarea equipo, #meta-tarea script').length"), 0);
    assert.equal(await js("document.getElementById('mensaje-error').checkVisibility()"), false);
    await new Promise((r) => setTimeout(r, 180));
    fs.writeFileSync(path.join(artifacts, 'declaracion-equipo.png'), (await win.webContents.capturePage()).toPNG());

    // Ver vuelve a autorizar y renueva la firma, sin abrir un navegador real.
    assert.ok(await js("Boolean(document.querySelector('[data-ver-documento=\"1\"]'))"));
    const firmaAntesDeAbrir = firmaDocumentos;
    await js("document.querySelector('[data-ver-documento]').click();document.querySelector('[data-ver-documento]').click()");
    for (let i = 0; i < 160 && !externos.length; i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(externos.length, 1);
    assert.ok(firmaDocumentos > firmaAntesDeAbrir);
    const urlDocumento = new URL(externos[0]);
    assert.equal(urlDocumento.origin, store.apiBaseUrl);
    assert.equal(urlDocumento.pathname, '/uploads/documentos/declaracion.pdf');
    assert.equal(urlDocumento.searchParams.get('token'), `firma-${firmaDocumentos}`);
    assert.notEqual(urlDocumento.searchParams.get('token'), store.accessToken);
    assert.equal(requests.filter((r) => r.path === '/api/v1/tareas/100/documentos' && r.method === 'GET').at(-1).autenticada, true);
    rutaDocumentoInvalida = true;
    await js("document.querySelector('[data-ver-documento]').click()");
    await hasta("document.getElementById('mensaje-error').textContent.includes('enlace del documento no es válido')");
    assert.equal(externos.length, 1);
    rutaDocumentoInvalida = false; forzar403Documentos = true;
    await js("document.querySelector('[data-ver-documento]').click()");
    await hasta("document.getElementById('mensaje-error').textContent.includes('Sin acceso al documento')");
    assert.equal(externos.length, 1);
    forzar403Documentos = false;

    // Un 403 financiero inesperado tampoco bloquea la preparación.
    store.usuarioActual = { id: 2, nombre: 'Ana Prueba', rol: 'trabajador' }; forzar403Finanzas = true;
    await detalle(100);
    assert.equal(await js("document.getElementById('card-pago').checkVisibility()"), false);
    assert.equal(await js("document.getElementById('mensaje-error').checkVisibility()"), false);
    assert.ok(await js("Boolean(document.getElementById('btn-requisitos'))"));
    forzar403Finanzas = false;
    await detalle(201);
    assert.ok(await js("Boolean(document.getElementById('btn-reasignar'))"));
    assert.match(await js("document.getElementById('meta-tarea').textContent"), /Asignada a.*Ana Prueba/);

    // El catálogo compartido se usa solo para declaraciones.
    store.usuarioActual = { id: 3, nombre: 'Beto Prueba', rol: 'trabajador' };
    await lista();
    assert.match(await js("document.getElementById('tabla-tareas').textContent"), /Equipo/);
    await js("document.getElementById('btn-nueva-tarea').click()");
    await hasta("!document.getElementById('modal-nueva-tarea').classList.contains('hidden')");
    await js("document.getElementById('nt-tipo').value='declaracion';document.getElementById('nt-tipo').dispatchEvent(new Event('change'));document.getElementById('nt-cliente-buscar').value='compartido';document.getElementById('nt-cliente-buscar').dispatchEvent(new Event('input'))");
    await hasta("Boolean(document.querySelector('#nt-cliente-resultados [data-indice-buscador]'))");
    await js("document.querySelector('#nt-cliente-resultados [data-indice-buscador]').click()");
    assert.equal(await js("document.getElementById('nt-cliente-id').value"), '20');
    await js("document.getElementById('nt-tipo').value='otro';document.getElementById('nt-tipo').dispatchEvent(new Event('change'))");
    assert.equal(await js("document.getElementById('nt-cliente-id').value"), '');
    assert.equal(await js("document.getElementById('nt-cliente-buscar').value"), '');

    store.usuarioActual = { id: 1, nombre: 'Gerente Prueba', rol: 'gerente' };
    await detalle(100);
    assert.ok(await js("Boolean(document.getElementById('btn-declarar'))"));
    assert.equal(await js("document.getElementById('btn-reasignar')"), null);
    await lista();
    await js("document.getElementById('filtro-trabajador').value='2';document.getElementById('filtro-trabajador').dispatchEvent(new Event('change'))");
    assert.ok(await js("Boolean(document.querySelector('[data-ver=\"100\"]'))"));
    assert.equal(await js("document.querySelector('[data-ver=\"101\"]')"), null);
    assert.ok(await js("Boolean(document.querySelector('[data-ver=\"201\"]'))"));
    await js("document.getElementById('btn-limpiar-filtros').click();document.querySelector('[data-vista=tablero]').click()");
    assert.match(await js("document.querySelector('.tarjeta-tarea[data-tarea-id=\"100\"]').textContent"), /Equipo.*Aportaron/s);
    await js("document.getElementById('btn-nueva-tarea').click()");
    await hasta("!document.getElementById('modal-nueva-tarea').classList.contains('hidden')");
    await js("document.getElementById('nt-tipo').value='declaracion';document.getElementById('nt-tipo').dispatchEvent(new Event('change'))");
    assert.equal(await js("document.getElementById('nt-wrap-usuario').checkVisibility()"), false);
    await js("document.getElementById('nt-titulo').value='Declaración nueva del equipo';document.getElementById('nt-cliente-id').value='20';document.getElementById('nt-guardar').click()");
    await hasta("document.getElementById('modal-nueva-tarea').classList.contains('hidden')");
    const alta = requests.find((r) => r.path === '/api/v1/tareas' && r.method === 'POST');
    assert.equal(alta.data.usuario_asignado_id, null);
    assert.equal(alta.data.cliente_id, 20);
    assert.deepEqual(errors, []);
    console.log(`Declaraciones de equipo: aportantes reales, preparación compartida, presentación de gerencia, finanzas privadas y alta sin dueña correctos. Captura: ${artifacts}`);
    win.destroy(); server.close(); app.exit(0);
  } catch (e) { console.error(e); console.error(errors); server.close(); app.exit(1); }
});
