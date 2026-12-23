const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  storeGet: (clave) => ipcRenderer.invoke('store:get', clave),
  storeGetSync: (clave) => ipcRenderer.sendSync('store:getSync', clave),
  storeSet: (clave, valor) => ipcRenderer.invoke('store:set', clave, valor),
  storeDelete: (clave) => ipcRenderer.invoke('store:delete', clave),
  navegar: (pagina) => ipcRenderer.invoke('app:navegar', pagina),
  leerParcialSync: (nombreArchivo) => ipcRenderer.sendSync('app:leerParcialSync', nombreArchivo),
  abrirExterno: (url) => ipcRenderer.invoke('app:abrirExterno', url),
  onEstadoActualizacion: (callback) => ipcRenderer.on('actualizacion:estado', (_event, estado) => callback(estado)),
  obtenerEstadoActualizacion: () => ipcRenderer.invoke('actualizacion:obtenerEstado'),
  descargarActualizacion: () => ipcRenderer.invoke('actualizacion:descargar'),
  instalarActualizacion: () => ipcRenderer.invoke('actualizacion:instalarYReiniciar'),
  obtenerVersion: () => ipcRenderer.invoke('app:obtenerVersion'),
  actualizarFondoVentana: (esOscuro) => ipcRenderer.invoke('app:actualizarFondoVentana', esOscuro),
  verificarActualizacionesAhora: () => ipcRenderer.invoke('actualizacion:verificarAhora'),
});
