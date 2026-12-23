const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const raiz = path.join(__dirname, '..');

function cargarMain() {
  const handlers = new Map();
  const canalesSincronos = new Map();
  const externos = [];
  const electron = {
    app: { requestSingleInstanceLock: () => false, quit: () => {} },
    ipcMain: { handle: (nombre, handler) => handlers.set(nombre, handler), on: (nombre, handler) => canalesSincronos.set(nombre, handler) },
    shell: { openExternal: (url) => externos.push(url) },
  };
  const contexto = vm.createContext({
    require: (nombre) => {
      if (nombre === 'electron') return electron;
      if (nombre === 'electron-store') return class {};
      if (nombre === 'electron-updater') return {};
      if (nombre.startsWith('./')) return require(path.join(raiz, nombre));
      return require(nombre);
    },
    __dirname: raiz, URL,
  });
  vm.runInContext(fs.readFileSync(path.join(raiz, 'main.js'), 'utf8'), contexto);
  vm.runInContext(`ventanaPrincipal = {
    loadFile: (ruta, opciones) => { globalThis.ultimaCarga = { ruta, opciones }; },
  };`, contexto);
  return { contexto, handlers, canalesSincronos, externos };
}

test('escapa nombres con comillas para atributos HTML y conserva texto normal', () => {
  const contexto = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(raiz, 'src/js/util.js'), 'utf8'), contexto);
  assert.equal(contexto.escaparHtml(`Cliente " onfocus="alert('x') <&>`),
    'Cliente &quot; onfocus=&quot;alert(&#39;x&#39;) &lt;&amp;&gt;');
  assert.equal(contexto.escaparHtml(null), '');
  assert.equal(contexto.escaparHtml(0), '0');
  assert.equal(contexto.escaparHtml('Cliente normal'), 'Cliente normal');
});

test('navegacion interna rechaza traversal y conserva la consulta completa', () => {
  const { handlers, contexto } = cargarMain();
  const navegar = handlers.get('app:navegar');
  for (const pagina of ['../preload.js', '..\\login.html', '/login.html', 'https://otro.test', null]) {
    assert.throws(() => navegar(null, pagina), /inválida/);
  }
  navegar(null, 'detalle_tarea.html?id=1&texto=a?b');
  assert.equal(contexto.ultimaCarga.opciones.search, '?id=1&texto=a?b');
  assert.equal(path.basename(contexto.ultimaCarga.ruta), 'detalle_tarea.html');
});

test('lectura de parciales rechaza rutas fuera de la carpeta permitida', () => {
  const { canalesSincronos } = cargarMain();
  for (const nombre of ['../main.js', '..\\preload.js', '/sidebar.html', null]) {
    const evento = {};
    canalesSincronos.get('app:leerParcialSync')(evento, nombre);
    assert.equal(evento.returnValue, null);
  }
  const evento = {};
  canalesSincronos.get('app:leerParcialSync')(evento, 'sidebar.html');
  assert.match(evento.returnValue, /sidebar-nav/);
});

test('abrir archivos externos mantiene la restricción HTTP y HTTPS', () => {
  const { handlers, externos } = cargarMain();
  const abrir = handlers.get('app:abrirExterno');
  for (const url of ['file:///privado.txt', 'ftp://otro.test', 'javascript:alert(1)', null]) {
    assert.throws(() => abrir(null, url), /inválida/);
  }
  const documento = 'http://127.0.0.1:8000/uploads/documentos/ejemplo.pdf?token=firma';
  abrir(null, documento);
  assert.deepEqual(externos, [documento]);
});

test('IPC y API no exponen módulos retirados y conservan sesión y actualización', () => {
  const { handlers, canalesSincronos } = cargarMain();
  assert.equal([...handlers.keys(), ...canalesSincronos.keys()].some((nombre) => /^(navegador|quiosco):/.test(nombre)), false);
  let puente;
  vm.runInNewContext(fs.readFileSync(path.join(raiz, 'preload.js'), 'utf8'), {
    require: () => ({ contextBridge: { exposeInMainWorld: (_nombre, api) => { puente = api; } }, ipcRenderer: {} }),
  });
  assert.equal(Object.keys(puente).some((nombre) => /navegador|SalioDePantalla/i.test(nombre)), false);
  for (const nombre of ['navegar', 'storeGet', 'storeGetSync', 'abrirExterno', 'verificarActualizacionesAhora', 'instalarActualizacion']) {
    assert.equal(typeof puente[nombre], 'function');
  }
  const metodos = vm.runInNewContext(fs.readFileSync(path.join(raiz, 'src/js/api.js'), 'utf8') + '\nObject.keys(api)');
  assert.equal(metodos.some((nombre) => /ContactosChat|Conversaci|Mensaje|SitioPermitido|Rendimiento|SalidaPantalla/.test(nombre)), false);
});

test('referencias internas del producto apuntan a páginas que existen', () => {
  const carpetas = ['src/pages', 'src/partials', 'src/js'];
  const html = new Set(carpetas.slice(0, 2).flatMap((carpeta) => fs.readdirSync(path.join(raiz, carpeta)).filter((nombre) => nombre.endsWith('.html'))));
  for (const carpeta of carpetas) {
    for (const nombre of fs.readdirSync(path.join(raiz, carpeta))) {
      if (!/\.(?:html|js)$/.test(nombre)) continue;
      const contenido = fs.readFileSync(path.join(raiz, carpeta, nombre), 'utf8');
      for (const referencia of contenido.matchAll(/\b[a-z][a-z0-9_-]*\.html\b/g)) {
        assert.ok(html.has(referencia[0]), `${carpeta}/${nombre}: referencia a ${referencia[0]}`);
      }
    }
  }
});
