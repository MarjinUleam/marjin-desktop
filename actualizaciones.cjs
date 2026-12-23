// El origen se obtiene de app-update.yml, generado desde package.json al empaquetar.
function crearControlActualizaciones({ updater, habilitado, versionActual, notificar }) {
  let estado = null;
  let comprobacion = null;
  let descarga = null;
  let instalando = false;

  const publicar = (nuevo) => {
    estado = nuevo;
    notificar(estado && { ...estado });
  };
  const falloDescarga = () => {
    if (estado && !estado.lista && estado.descargando) {
      publicar({ ...estado, descargando: false, error: true });
    }
  };

  if (habilitado) {
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.on('update-available', (info) => {
      publicar({ version: info.version, lista: false, descargando: true, porcentaje: 0 });
    });
    updater.on('download-progress', (progreso) => {
      if (estado && !estado.lista) {
        publicar({ ...estado, descargando: true, error: false, porcentaje: Math.min(100, Math.max(0, Math.round(progreso.percent || 0))) });
      }
    });
    updater.on('update-downloaded', (info) => {
      publicar({ version: info.version, lista: true, descargando: false, porcentaje: 100 });
    });
    updater.on('error', () => {
      if (instalando) {
        instalando = false;
        publicar({ ...estado, error: true });
      } else falloDescarga();
    });
    updater.on('update-cancelled', falloDescarga);
  }

  function verificar() {
    if (!habilitado) return Promise.resolve({ error: 'Las actualizaciones están disponibles en la aplicación instalada.' });
    if (estado && (estado.lista || estado.descargando)) {
      return Promise.resolve({ hayActualizacion: true, version: estado.version });
    }
    if (comprobacion) return comprobacion;
    comprobacion = Promise.resolve().then(async () => {
      const resultado = await updater.checkForUpdates();
      // La descarga automática tiene su propia promesa; atenderla evita rechazos sin manejar.
      if (resultado?.downloadPromise) {
        descarga = resultado.downloadPromise;
        descarga.catch(falloDescarga).finally(() => { descarga = null; });
      }
      return { hayActualizacion: Boolean(resultado?.isUpdateAvailable), version: resultado?.isUpdateAvailable ? resultado.updateInfo.version : versionActual };
    }).catch(() => ({ error: 'No se pudo consultar GitHub Releases. Intenta de nuevo más tarde.' }))
      .finally(() => { comprobacion = null; });
    return comprobacion;
  }

  function descargar() {
    if (!habilitado || !estado) return Promise.reject(new Error('Primero comprueba las actualizaciones.'));
    if (estado.lista) return Promise.resolve();
    if (descarga) return descarga;
    if (estado.descargando) return Promise.resolve();
    publicar({ ...estado, descargando: true, error: false, porcentaje: 0 });
    descarga = Promise.resolve().then(() => updater.downloadUpdate())
      .catch((error) => { falloDescarga(); throw error; })
      .finally(() => { descarga = null; });
    return descarga;
  }

  return {
    verificar,
    descargar,
    obtenerEstado: () => estado && { ...estado },
    instalar() {
      if (!habilitado || !estado?.lista || instalando) return false;
      instalando = true;
      // La instalación al cerrar la maneja electron-updater; esta vía requiere un clic.
      try {
        updater.quitAndInstall(false, true);
        return instalando;
      } catch (error) {
        instalando = false;
        publicar({ ...estado, error: true });
        throw error;
      }
    },
  };
}

module.exports = { crearControlActualizaciones };
