const { app, BrowserWindow, ipcMain, shell, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const Store = require('electron-store');

// electron-updater expone `autoUpdater` como getter perezoso: leerlo
// construye de inmediato el actualizador de la plataforma, que a su vez
// necesita `app.getVersion()`. Si eso pasa acá arriba (antes de que Electron
// termine de inicializar `app`), truena con "Cannot read properties of
// undefined". Por eso solo se importa el módulo; el getter se lee recién
// dentro de app.whenReady() (ver configurarAutoUpdater más abajo).
const electronUpdaterModulo = require('electron-updater');
const { crearControlActualizaciones } = require('./actualizaciones.cjs');
let controlActualizaciones = null;

// Solo una instancia de Marjin a la vez: si ya está abierta y el usuario
// intenta abrirla de nuevo (doble clic en el acceso directo, por ejemplo),
// esta segunda instancia se cierra sola de inmediato y, en cambio, la
// instancia que ya estaba corriendo pasa a primer plano (ver
// 'second-instance' más abajo) — así nunca quedan dos ventanas ni dos
// procesos compitiendo por el mismo store/sesión.
const tieneElBloqueo = app.requestSingleInstanceLock();
if (!tieneElBloqueo) {
  app.quit();
}

// Store persistente: aquí se guarda el token de sesión, la URL del backend
// configurada y el identificador único de este dispositivo. No se usa
// localStorage del navegador porque no persiste igual entre actualizaciones
// de la app ni permite acceso seguro desde el proceso principal.
//
// electron-store por sí solo NO cifra nada (su opción encryptionKey es solo
// ofuscación contra inspección casual del archivo, según su propia
// documentación) — el token de sesión, lo único realmente sensible aquí, se
// cifra aparte con safeStorage (DPAPI en Windows / Keychain en macOS /
// libsecret en Linux) antes de guardarlo. Ver guardarClaveCifrada/leerClaveCifrada.
const store = new Store();

const CLAVE_CIFRADA = 'accessToken';

function guardarClaveCifrada(clave, valor) {
  if (clave !== CLAVE_CIFRADA) return store.set(clave, valor);
  if (valor == null) return store.delete(clave);
  if (!safeStorage.isEncryptionAvailable()) return store.set(clave, valor);
  store.set(clave, safeStorage.encryptString(String(valor)).toString('base64'));
}

function leerClaveCifrada(clave) {
  const valor = store.get(clave);
  if (clave !== CLAVE_CIFRADA || valor == null || !safeStorage.isEncryptionAvailable()) return valor;
  try {
    return safeStorage.decryptString(Buffer.from(valor, 'base64'));
  } catch {
    // Token guardado antes de activar el cifrado (texto plano) o corrupto:
    // se descarta para forzar un nuevo login en vez de fallar en silencio.
    return undefined;
  }
}

let ventanaPrincipal;

// Mismo color de fondo que usará la página (ver src/css/theme.css) — evita
// un flash del color equivocado mientras carga cada página nueva (esta app
// no es una SPA: cada navegación es una recarga completa). Además de fijarlo
// al crear la ventana, hay que actualizarlo cuando el usuario cambia el modo
// oscuro EN CALIENTE (ver app:actualizarFondoVentana más abajo) — si no, el
// fondo de la ventana queda con el tema viejo y parpadea en cada navegación
// hasta que se reinicia la app.
function colorDeFondo(esOscuro) {
  return esOscuro ? '#10131a' : '#f8f9ff';
}

function crearVentana() {
  const fondo = colorDeFondo(store.get('temaOscuro'));

  ventanaPrincipal = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: fondo,
    // En el instalador ya empaquetado, el .exe trae este ícono incrustado
    // (ver "win.icon" en package.json) y esto es redundante — pero en
    // desarrollo (`npm start`) es lo único que evita el ícono genérico de
    // Electron en la barra de tareas.
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  ventanaPrincipal.setMenuBarVisibility(false);
  // Si nunca se guardó una dirección de servidor (instalación nueva), primero
  // hay que configurarla — sin eso el login fallaría igual al intentar
  // conectarse. store.get devuelve undefined solo cuando la clave jamás se
  // escribió, a diferencia de obtenerApiBaseUrl() del renderer (que sí usa un
  // valor por defecto para no romper pantallas ya logueadas).
  const paginaInicial = store.get('apiBaseUrl') ? 'login.html' : 'configurar_servidor.html';
  ventanaPrincipal.loadFile(path.join(__dirname, 'src', 'pages', paginaInicial));

  // Cada navegación de esta app recarga la página entera (no es una SPA), lo
  // que destruye y vuelve a crear el contexto del renderer — un evento de
  // autoUpdater emitido mientras el usuario estaba en otra pantalla se
  // perdería sin esto. Reenviar el último estado conocido en cada carga es
  // más simple que pedirle a cada página que lo consulte por su cuenta.
  ventanaPrincipal.webContents.on('did-finish-load', () => {
    enviarEstadoActualizacion();
  });

  // Descomentar durante desarrollo para ver la consola del renderer:
  // ventanaPrincipal.webContents.openDevTools();
}

// Sin el bloqueo, este proceso ya pidió salir arriba (app.quit()) — pero eso
// no corta la ejecución de este archivo de inmediato, así que hay que evitar
// igual que llegue a crear una ventana o registrar 'second-instance' (eso le
// correspondería a la instancia que ya estaba corriendo).
if (tieneElBloqueo) {
  // Alguien intentó abrir Marjin de nuevo estando ya abierta: en vez de una
  // ventana nueva, se enfoca la que ya existe (restaurándola si estaba
  // minimizada).
  app.on('second-instance', () => {
    if (ventanaPrincipal && !ventanaPrincipal.isDestroyed()) {
      if (ventanaPrincipal.isMinimized()) ventanaPrincipal.restore();
      ventanaPrincipal.focus();
    }
  });

  app.whenReady().then(() => {
    crearVentana();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) crearVentana();
    });

    controlActualizaciones = crearControlActualizaciones({
      updater: app.isPackaged ? electronUpdaterModulo.autoUpdater : null,
      habilitado: app.isPackaged,
      versionActual: app.getVersion(),
      notificar: enviarEstadoActualizacion,
    });

    // Primer chequeo a los 10s (para no competir con la carga inicial de
    // login) y luego cada 4 horas — esta app suele quedar abierta días enteros.
    if (app.isPackaged) {
      setTimeout(buscarActualizaciones, 10_000);
      setInterval(buscarActualizaciones, 4 * 60 * 60 * 1000);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

// --- IPC: puente seguro entre el renderer (HTML/JS) y el almacenamiento local ---

ipcMain.handle('store:get', (_event, clave) => leerClaveCifrada(clave));
ipcMain.handle('store:set', (_event, clave, valor) => {
  guardarClaveCifrada(clave, valor);
});
ipcMain.handle('store:delete', (_event, clave) => {
  store.delete(clave);
});

// Versión SÍNCRONA de store:get, solo para datos que deben estar listos
// ANTES del primer render (ej. si el sidebar debe pintarse colapsado desde
// el primer frame). ipcRenderer.invoke (asíncrono) llega después de que la
// página ya pintó algo, causando el "salto" visual de expandido -> colapsado.
// sendSync bloquea brevemente al renderer hasta tener la respuesta, lo cual
// es aceptable aquí porque electron-store es una lectura local instantánea.
ipcMain.on('store:getSync', (event, clave) => {
  event.returnValue = leerClaveCifrada(clave);
});

ipcMain.handle('app:navegar', (_event, paginaConQuery) => {
  if (typeof paginaConQuery !== 'string') throw new Error('Página inválida');
  const separador = paginaConQuery.indexOf('?');
  const pagina = separador < 0 ? paginaConQuery : paginaConQuery.slice(0, separador);
  const query = separador < 0 ? '' : paginaConQuery.slice(separador + 1);
  if (!/^[a-zA-Z0-9_-]+\.html$/.test(pagina)) throw new Error('Página inválida');
  const opciones = query ? { search: `?${query}` } : {};
  ventanaPrincipal.loadFile(path.join(__dirname, 'src', 'pages', pagina), opciones);
});

// Lee los parciales locales para pintar el menú antes del primer frame.
// Valida el nombre para impedir rutas fuera de src/partials/.
ipcMain.on('app:leerParcialSync', (event, nombreArchivo) => {
  if (!/^[a-zA-Z0-9_-]+\.html$/.test(nombreArchivo)) {
    event.returnValue = null;
    return;
  }
  const ruta = path.join(__dirname, 'src', 'partials', nombreArchivo);
  event.returnValue = fs.readFileSync(ruta, 'utf-8');
});

// Abre un archivo/URL del backend (documentos, comprobantes, recursos) en el
// navegador del sistema. Se restringe a http(s) para no exponer un puente
// genérico que pudiera abrir esquemas peligrosos (file://, etc.) por IPC.
ipcMain.handle('app:abrirExterno', (_event, url) => {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    throw new Error('URL inválida');
  }
  return shell.openExternal(url);
});

// --- Actualizaciones del escritorio mediante GitHub Releases ---
// El proveedor publico se define en package.json; userData conserva la sesion.
function enviarEstadoActualizacion() {
  if (ventanaPrincipal && !ventanaPrincipal.isDestroyed()) {
    ventanaPrincipal.webContents.send('actualizacion:estado', controlActualizaciones?.obtenerEstado() ?? null);
  }
}

function buscarActualizaciones() {
  return controlActualizaciones?.verificar();
}

ipcMain.handle('actualizacion:obtenerEstado', () => controlActualizaciones?.obtenerEstado() ?? null);
ipcMain.handle('actualizacion:descargar', () => controlActualizaciones?.descargar());
ipcMain.handle('actualizacion:instalarYReiniciar', () => controlActualizaciones?.instalar() ?? false);
ipcMain.handle('actualizacion:verificarAhora', () => controlActualizaciones?.verificar() ?? { error: 'La aplicacion esta iniciando.' });

ipcMain.handle('app:obtenerVersion', () => app.getVersion());

// Ver el comentario de colorDeFondo más arriba: sin esto, cambiar el modo
// oscuro desde Configuración deja el fondo de la ventana desactualizado y
// parpadea con el color viejo en cada navegación siguiente.
ipcMain.handle('app:actualizarFondoVentana', (_event, esOscuro) => {
  if (ventanaPrincipal && !ventanaPrincipal.isDestroyed()) {
    ventanaPrincipal.setBackgroundColor(colorDeFondo(esOscuro));
  }
});
