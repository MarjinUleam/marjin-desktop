const AYUDA_POR_TIPO = {
  local: 'El backend corre en esta misma PC.',
  red: 'La dirección IP del equipo de la oficina donde corre el backend, por ejemplo http://192.168.1.50:8000.',
  nube: 'La URL pública del servidor, por ejemplo https://api.marjin.miempresa.com.',
};

(function inicializar() {
  const inputUrl = document.getElementById('input-url');
  const ayuda = document.getElementById('ayuda-url');
  const urlGuardada = window.electronAPI.storeGetSync('apiBaseUrl') || '';
  const botonVolver = document.getElementById('btn-volver-login');

  function elegirTipo(tipo) {
    document.querySelectorAll('.tipo-servidor').forEach((boton) => {
      const activo = boton.id === `btn-tipo-${tipo}`;
      boton.classList.toggle('bg-primary', activo);
      boton.classList.toggle('text-white', activo);
      boton.classList.toggle('border-outline-variant', !activo);
      boton.setAttribute('aria-pressed', String(activo));
    });
    ayuda.textContent = AYUDA_POR_TIPO[tipo];
    if (tipo === 'local') inputUrl.value = 'http://localhost:8000';
  }

  document.getElementById('btn-tipo-local').addEventListener('click', () => elegirTipo('local'));
  document.getElementById('btn-tipo-red').addEventListener('click', () => elegirTipo('red'));
  document.getElementById('btn-tipo-nube').addEventListener('click', () => elegirTipo('nube'));
  let tipoInicial = 'local';
  if (urlGuardada) {
    try {
      const { hostname } = new URL(urlGuardada);
      tipoInicial = ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
        ? 'local'
        : /^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname) || !hostname.includes('.') || hostname.endsWith('.local')
          ? 'red'
          : 'nube';
    } catch (_) {
      tipoInicial = 'red';
    }
  }
  elegirTipo(tipoInicial);
  if (urlGuardada) {
    inputUrl.value = urlGuardada;
    botonVolver.classList.remove('hidden');
  }
  botonVolver.addEventListener('click', () => window.electronAPI.navegar('login.html'));

  document.getElementById('form-servidor').addEventListener('submit', async (evento) => {
    evento.preventDefault();

    const boton = document.getElementById('btn-continuar');
    const contenedorError = document.getElementById('mensaje-error');
    contenedorError.classList.add('hidden');

    const url = inputUrl.value.trim().replace(/\/+$/, '');
    let direccion;
    try { direccion = new URL(url); } catch (_) {}
    if (!/^https?:\/\//i.test(url) || !direccion || direccion.username || direccion.password || direccion.search || direccion.hash) {
      mostrarError('Ingresa una dirección válida, empezando con http:// o https://');
      return;
    }

    boton.disabled = true;
    botonVolver.disabled = true;
    boton.textContent = 'Probando conexión…';
    try {
      await api.verificarServidor(url);
      if (url !== urlGuardada.replace(/\/+$/, '')) {
        await window.electronAPI.storeDelete('accessToken');
        await window.electronAPI.storeDelete('usuarioActual');
      }
      await window.electronAPI.storeSet('apiBaseUrl', url);
      await window.electronAPI.navegar('login.html');
    } catch (error) {
      mostrarError(error.message);
      boton.disabled = false;
      botonVolver.disabled = false;
      boton.textContent = 'Probar conexión y continuar';
    }
  });
})();
