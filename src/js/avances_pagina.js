(async function iniciarPaginaAvances() {
  try {
    const usuario = await requerirSesion();
    if (!usuario) return;
    if (!['gerente', 'trabajador'].includes(usuario.rol)) {
      mostrarError('Tu cuenta no tiene acceso a Avances.');
      return;
    }
    const referenciaId = new URLSearchParams(window.location.search).get('referencia');
    const referencia = referenciaId ? await api.obtenerReferenciaAvance(referenciaId) : null;
    ControlAvances.iniciar(document.getElementById('control-avances'), usuario, referencia);
  } catch (error) {
    mostrarError('No se pudo abrir Avances: ' + error.message);
  }
})();
