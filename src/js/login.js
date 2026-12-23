const MAX_CORREOS_RECIENTES = 6;

window.electronAPI.obtenerVersion()
  .then((version) => {
    document.getElementById('login-version').textContent = `Marjin · v${version}`;
  })
  .catch(() => {});

(async function inicializar() {
  // Autocompletado con los últimos correos usados en este dispositivo
  // (datalist nativo — el navegador se encarga de mostrar el desplegable).
  const correosRecientes = (await window.electronAPI.storeGet('correosRecientes')) || [];
  document.getElementById('lista-correos-recientes').innerHTML = correosRecientes
    .map((correo) => `<option value="${escaparHtml(correo)}"></option>`)
    .join('');
  if (correosRecientes.length > 0) {
    document.getElementById('input-email').value = correosRecientes[0];
  }

  // Si ya hay una sesión activa, no mostrar el login de nuevo
  const tokenExistente = await window.electronAPI.storeGet('accessToken');
  if (tokenExistente) {
    try {
      const usuario = await api.yo();
      redirigirTrasLogin(usuario);
      return;
    } catch (_) {
      // token inválido/expirado, seguimos mostrando el login normalmente
    }
  }
})();

document.getElementById('btn-configurar-servidor').addEventListener('click', () => {
  window.electronAPI.navegar('configurar_servidor.html');
});

async function recordarCorreo(email) {
  const actuales = (await window.electronAPI.storeGet('correosRecientes')) || [];
  const sinDuplicado = actuales.filter((c) => c.toLowerCase() !== email.toLowerCase());
  const actualizados = [email, ...sinDuplicado].slice(0, MAX_CORREOS_RECIENTES);
  await window.electronAPI.storeSet('correosRecientes', actualizados);
}

function redirigirTrasLogin(usuario) {
  // Contraseña temporal (recién creada o reseteada por un Administrador):
  // antes que cualquier otra pantalla, tiene que ponerse una propia.
  if (usuario.debe_cambiar_password) {
    window.electronAPI.navegar('configuracion.html?forzar=cambio-password');
    return;
  }
  if (usuario.rol === 'gerente') {
    window.electronAPI.navegar('dashboard_gerente.html');
  } else if (usuario.rol === 'administrador') {
    // El Administrador no tiene dashboard propio: su pantalla principal es Usuarios.
    window.electronAPI.navegar('usuarios.html');
  } else {
    window.electronAPI.navegar('avances.html');
  }
}

document.getElementById('form-login').addEventListener('submit', async (evento) => {
  evento.preventDefault();

  const email = document.getElementById('input-email').value.trim();
  const password = document.getElementById('input-password').value;
  const boton = document.getElementById('btn-login');
  const contenedorError = document.getElementById('mensaje-error');
  contenedorError.classList.add('hidden');

  boton.disabled = true;
  document.getElementById('btn-configurar-servidor').disabled = true;
  boton.textContent = 'Ingresando...';

  try {
    // 1. Login: obtiene el token
    const { access_token } = await api.login(email, password);
    await window.electronAPI.storeSet('accessToken', access_token);

    // 2. Verifica si este dispositivo fue revocado por un administrador
    const identificador = await obtenerIdentificadorDispositivo();
    const estadoDispositivo = await api.verificarDispositivo(identificador);
    if (estadoDispositivo.registrado && !estadoDispositivo.activo) {
      await window.electronAPI.storeDelete('accessToken');
      throw new Error('Este dispositivo fue revocado. Contacta a un administrador.');
    }

    // 3. Registra el dispositivo (si es nuevo) ligado a este usuario
    await api.registrarDispositivo({ tipo_dispositivo: 'escritorio', identificador });

    // 4. Obtiene los datos del usuario y los guarda para uso rápido en otras pantallas
    const usuario = await api.yo();
    await window.electronAPI.storeSet('usuarioActual', usuario);

    // 5. Recuerda este correo para autocompletarlo la próxima vez
    await recordarCorreo(email);

    // 6. Redirige según el rol (o a cambiar la contraseña, si toca)
    redirigirTrasLogin(usuario);
  } catch (error) {
    contenedorError.textContent = error.message || 'No se pudo iniciar sesión. Verifica tus datos.';
    contenedorError.classList.remove('hidden');
    boton.disabled = false;
    document.getElementById('btn-configurar-servidor').disabled = false;
    boton.textContent = 'Iniciar sesión';
  }
});
