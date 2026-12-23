const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function cargar(fetch) {
  const almacen = { apiBaseUrl: 'http://servidor.test:8000', accessToken: 'sesion-existente' };
  const navegaciones = [];
  const contexto = vm.createContext({
    fetch, FormData, URLSearchParams, AbortSignal, URL,
    window: { electronAPI: {
      storeGet: async clave => almacen[clave],
      storeDelete: async clave => { delete almacen[clave]; },
      navegar: async pagina => { navegaciones.push(pagina); },
    } },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/js/api.js'), 'utf8'), contexto);
  return { api: vm.runInContext('api', contexto), contexto, almacen, navegaciones };
}

test('una caída de red muestra un mensaje claro en consultas, login, dispositivos y descargas sin cerrar sesión', async () => {
  const { api, contexto, almacen, navegaciones } = cargar(async () => { throw new TypeError('Failed to fetch'); });
  for (const accion of [
    () => api.listarClientes(),
    () => api.login('persona@empresa.test', 'clave'),
    () => api.verificarDispositivo('equipo'),
    () => vm.runInContext("descargarArchivo('/exportacion', 'archivo.csv')", contexto),
  ]) {
    await assert.rejects(accion(), { message: 'Error de conexión con el servidor.' });
  }
  assert.equal(almacen.accessToken, 'sesion-existente');
  assert.deepEqual(navegaciones, []);
});

test('un error 500 sin JSON al iniciar sesión no se presenta como credenciales incorrectas', async () => {
  const { api } = cargar(async () => new Response('Internal Server Error', { status: 500 }));
  await assert.rejects(api.login('persona@empresa.test', 'clave'), error => {
    assert.equal(error.message, 'Error del servidor. Intenta nuevamente.');
    assert.equal(error.status, 500);
    return true;
  });
});

test('errores 502 y 503 no exponen detalles internos del servidor', async () => {
  for (const status of [502, 503]) {
    const { api } = cargar(async () => new Response(JSON.stringify({ detail: 'OperationalError: database host privado' }), { status }));
    await assert.rejects(api.listarClientes(), error => error.status === status && error.message === 'Error del servidor. Intenta nuevamente.');
  }
});

test('las validaciones de negocio y el rechazo de credenciales conservan sus mensajes', async () => {
  const { api } = cargar(async url => new Response(JSON.stringify({ detail: url.endsWith('/login') ? 'Correo o contraseña incorrectos' : 'El cliente ya existe' }), { status: url.endsWith('/login') ? 401 : 409 }));
  await assert.rejects(api.login('persona@empresa.test', 'clave'), /Correo o contraseña incorrectos/);
  await assert.rejects(api.listarClientes(), error => error.status === 409 && error.message === 'El cliente ya existe');
});

test('una sesión expirada sigue cerrándose solo cuando el servidor responde 401', async () => {
  const { api, almacen, navegaciones } = cargar(async () => new Response('{}', { status: 401 }));
  await assert.rejects(api.yo(), /Sesión expirada/);
  assert.equal(almacen.accessToken, undefined);
  assert.deepEqual(navegaciones, ['login.html']);
});

test('una desconexión durante la lectura de JSON o del archivo tampoco muestra Failed to fetch', async () => {
  const leer = async () => { throw new TypeError('Failed to fetch'); };
  const { api, contexto } = cargar(async () => ({ status: 200, ok: true, json: leer, blob: leer }));
  await assert.rejects(api.listarClientes(), { message: 'Error de conexión con el servidor.' });
  await assert.rejects(vm.runInContext("descargarArchivo('/exportacion', 'archivo.csv')", contexto), { message: 'Error de conexión con el servidor.' });
});

test('la operación puede reintentarse al recuperar la conexión y conserva la autenticación', async () => {
  let llamadas = 0;
  const { api, navegaciones } = cargar(async (_url, opciones) => {
    assert.equal(opciones.headers.Authorization, 'Bearer sesion-existente');
    if (++llamadas === 1) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify([{ id: 10, nombre_cliente: 'Cliente' }]));
  });
  await assert.rejects(api.listarClientes(), /Error de conexión/);
  assert.deepEqual(await api.listarClientes(), [{ id: 10, nombre_cliente: 'Cliente' }]);
  assert.deepEqual(navegaciones, []);
});

test('la respuesta vacía 204 sigue siendo válida', async () => {
  const { api } = cargar(async () => new Response(null, { status: 204 }));
  assert.equal(await api.listarClientes(), null);
});
