(async function inicializar() {
  let usuario = await requerirSesion();
  if (!usuario) return;

  // --- Pestañas ---
  document.querySelectorAll('.tab-cfg').forEach((boton) => {
    boton.addEventListener('click', () => activarPestana(boton.dataset.tab));
  });

  // Contraseña temporal: se manda directo a Seguridad con un aviso, en vez
  // de la pestaña Perfil de siempre (ver login.js: redirigirTrasLogin).
  const forzarCambioPassword = new URLSearchParams(window.location.search).get('forzar') === 'cambio-password';
  if (forzarCambioPassword) {
    document.getElementById('banner-forzar-password').classList.remove('hidden');
    activarPestana('seguridad');
  } else {
    activarPestana('perfil');
  }

  // --- Modo oscuro ---
  inicializarToggleTema();

  // --- Datos de identidad (columna izquierda) ---
  pintarIdentidad(usuario);

  // Prellenar teléfono actual y URL del servidor guardada
  document.getElementById('cfg-telefono').value = usuario.numero_telefonico || '';
  document.getElementById('cfg-api-url').value = (await window.electronAPI.storeGet('apiBaseUrl')) || 'http://localhost:8000';

  document.getElementById('btn-guardar-password').addEventListener('click', guardarPassword);
  document.getElementById('btn-guardar-telefono').addEventListener('click', guardarTelefono);
  document.getElementById('btn-guardar-servidor').addEventListener('click', guardarServidor);

  // --- Días de aviso de vencimientos SRI: ajuste de negocio, solo Gerente ---
  if (usuario.rol === 'gerente') {
    document.getElementById('tab-btn-negocio').classList.remove('hidden');
    document.getElementById('btn-guardar-dias-aviso').addEventListener('click', guardarDiasAviso);
    api.obtenerConfiguracion()
      .then((config) => {
        document.getElementById('cfg-dias-aviso').value = config.dias_aviso_vencimiento;
      })
      .catch((error) => mostrarMensaje('msg-dias-aviso', 'No se pudo cargar: ' + error.message, 'error'));
  }

  document.getElementById('btn-cambiar-avatar').addEventListener('click', () => {
    document.getElementById('input-avatar').click();
  });
  document.getElementById('input-avatar').addEventListener('change', subirAvatar);
  document.getElementById('btn-quitar-avatar').addEventListener('click', quitarAvatar);

  await cargarDispositivos(usuario);

  // --- Acerca de ---
  if (window.electronAPI.obtenerVersion) {
    window.electronAPI.obtenerVersion().then((version) => {
      document.getElementById('acerca-version').textContent = version;
    });
  }
  document.getElementById('btn-comprobar-actualizacion').addEventListener('click', comprobarActualizacion);

  // --- Helpers que necesitan `usuario` en closure ---
  async function pintarIdentidad(u) {
    document.getElementById('perfil-nombre').textContent = u.nombre;
    document.getElementById('perfil-rol').textContent = etiquetaRol(u.rol, u.genero);
    document.getElementById('perfil-email').textContent = u.email;

    const preview = document.getElementById('avatar-preview');
    const btnQuitar = document.getElementById('btn-quitar-avatar');

    if (u.avatar_url) {
      const baseUrl = await obtenerApiBaseUrl();
      pintarAvatarImg(preview, baseUrl + u.avatar_url, 'Foto de perfil');
      btnQuitar.classList.remove('hidden');
    } else {
      preview.textContent = obtenerIniciales(u.nombre);
      btnQuitar.classList.add('hidden');
    }
  }

  async function guardarUsuarioActualizado(nuevoUsuario) {
    usuario = { ...usuario, ...nuevoUsuario };
    await window.electronAPI.storeSet('usuarioActual', usuario);
    await pintarIdentidad(usuario);

    // Refleja el cambio de inmediato en el sidebar sin esperar a navegar
    const avatarSidebar = document.getElementById('avatar-usuario');
    if (avatarSidebar) {
      if (usuario.avatar_url) {
        const baseUrl = await obtenerApiBaseUrl();
        pintarAvatarImg(avatarSidebar, baseUrl + usuario.avatar_url, '');
      } else {
        avatarSidebar.textContent = obtenerIniciales(usuario.nombre);
      }
    }
  }

  async function subirAvatar(evento) {
    const archivo = evento.target.files[0];
    evento.target.value = '';
    if (!archivo) return;

    if (!archivo.type.startsWith('image/')) {
      mostrarMensaje('msg-avatar', 'Selecciona un archivo de imagen.', 'error');
      return;
    }
    if (archivo.size > 5 * 1024 * 1024) {
      mostrarMensaje('msg-avatar', 'La imagen no puede pesar más de 5 MB.', 'error');
      return;
    }

    try {
      const actualizado = await api.subirMiAvatar(archivo);
      await guardarUsuarioActualizado(actualizado);
      mostrarMensaje('msg-avatar', 'Foto actualizada.', 'ok');
    } catch (error) {
      mostrarMensaje('msg-avatar', 'No se pudo subir la foto: ' + error.message, 'error');
    }
  }

  async function quitarAvatar() {
    if (!confirmar('¿Quitar tu foto de perfil?')) return;
    try {
      const actualizado = await api.eliminarMiAvatar();
      await guardarUsuarioActualizado(actualizado);
      mostrarMensaje('msg-avatar', 'Foto eliminada.', 'ok');
    } catch (error) {
      mostrarMensaje('msg-avatar', 'No se pudo quitar la foto: ' + error.message, 'error');
    }
  }

  async function guardarPassword() {
    const nueva = document.getElementById('cfg-password-nueva').value;
    const confirmar = document.getElementById('cfg-password-confirmar').value;

    if (!nueva || nueva.length < 6) {
      mostrarMensaje('msg-password', 'La contraseña debe tener al menos 6 caracteres.', 'error');
      return;
    }
    if (!nueva.trim()) {
      mostrarMensaje('msg-password', 'La contraseña no puede estar formada solo por espacios.', 'error');
      return;
    }
    if (nueva !== confirmar) {
      mostrarMensaje('msg-password', 'Las contraseñas no coinciden.', 'error');
      return;
    }

    try {
      await api.actualizarMiPerfil({ password: nueva });
      document.getElementById('cfg-password-nueva').value = '';
      document.getElementById('cfg-password-confirmar').value = '';

      if (new URLSearchParams(window.location.search).get('forzar') === 'cambio-password') {
        usuario = { ...usuario, debe_cambiar_password: false };
        await window.electronAPI.storeSet('usuarioActual', usuario);
        redirigirSegunRolCfg(usuario.rol);
        return;
      }
      mostrarMensaje('msg-password', 'Contraseña actualizada correctamente.', 'ok');
    } catch (error) {
      mostrarMensaje('msg-password', 'No se pudo actualizar: ' + error.message, 'error');
    }
  }

  async function guardarTelefono() {
    const telefono = document.getElementById('cfg-telefono').value.trim();
    if (!esCelularValido(telefono)) {
      mostrarMensaje('msg-telefono', 'El teléfono debe ser un celular de 10 números que empiece con 09.', 'error');
      return;
    }
    try {
      const actualizado = await api.actualizarMiPerfil({ numero_telefonico: telefono });
      await guardarUsuarioActualizado(actualizado);
      mostrarMensaje('msg-telefono', 'Teléfono actualizado correctamente.', 'ok');
    } catch (error) {
      mostrarMensaje('msg-telefono', 'No se pudo actualizar: ' + error.message, 'error');
    }
  }
})();

function activarPestana(nombre) {
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `panel-${nombre}`);
  });
  document.querySelectorAll('.tab-cfg').forEach((boton) => {
    const activo = boton.dataset.tab === nombre;
    boton.classList.toggle('bg-surface-container-high', activo);
    boton.classList.toggle('text-primary', activo);
    boton.classList.toggle('font-semibold', activo);
    boton.classList.toggle('text-on-surface-variant', !activo);
  });
}

function mostrarMensaje(idContenedor, texto, tipo) {
  const el = document.getElementById(idContenedor);
  el.textContent = texto;
  el.classList.remove('hidden', 'bg-secondary-container', 'text-secondary', 'bg-error-container', 'text-on-error-container');
  if (tipo === 'ok') {
    el.classList.add('bg-secondary-container', 'text-secondary');
  } else {
    el.classList.add('bg-error-container', 'text-on-error-container');
  }
  setTimeout(() => el.classList.add('hidden'), 4000);
}

async function guardarServidor() {
  const url = document.getElementById('cfg-api-url').value.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) {
    mostrarMensaje('msg-servidor', 'Ingresa una dirección válida, empezando con http:// o https://', 'error');
    return;
  }
  // Una dirección equivocada dejaría la app sin conexión.
  try {
    await api.verificarServidor(url);
  } catch (error) {
    mostrarMensaje('msg-servidor', 'No se guardó: ' + error.message, 'error');
    return;
  }
  await window.electronAPI.storeSet('apiBaseUrl', url);
  mostrarMensaje('msg-servidor', 'Servidor guardado. Los cambios aplican en la próxima petición.', 'ok');
}

async function guardarDiasAviso() {
  const dias = Number(document.getElementById('cfg-dias-aviso').value);
  if (!Number.isInteger(dias) || dias < 1 || dias > 60) {
    mostrarMensaje('msg-dias-aviso', 'Ingresa un número entero entre 1 y 60.', 'error');
    return;
  }
  try {
    await api.actualizarConfiguracion(dias);
    mostrarMensaje('msg-dias-aviso', 'Guardado. Se aplica al panel y a los próximos avisos.', 'ok');
  } catch (error) {
    mostrarMensaje('msg-dias-aviso', 'No se pudo guardar: ' + error.message, 'error');
  }
}

async function comprobarActualizacion() {
  const boton = document.getElementById('btn-comprobar-actualizacion');
  boton.disabled = true;
  const textoOriginal = boton.innerHTML;
  boton.innerHTML = '<span class="material-symbols-outlined text-lg animate-spin">progress_activity</span> Comprobando…';

  try {
    const resultado = await window.electronAPI.verificarActualizacionesAhora();
    if (resultado.error) {
      mostrarMensaje('msg-actualizacion', 'No se pudo comprobar: ' + resultado.error, 'error');
    } else if (resultado.hayActualizacion) {
      mostrarMensaje('msg-actualizacion', `Actualización disponible: v${resultado.version}.`, 'ok');
    } else {
      mostrarMensaje('msg-actualizacion', `Versión al día: v${resultado.version}.`, 'ok');
    }
  } catch (error) {
    mostrarMensaje('msg-actualizacion', 'No se pudo comprobar: ' + error.message, 'error');
  } finally {
    boton.disabled = false;
    boton.innerHTML = textoOriginal;
  }
}

async function cargarDispositivos(usuario) {
  const descripcion = document.getElementById('descripcion-dispositivos');
  const contenedor = document.getElementById('lista-dispositivos');

  const esAdministrador = usuario.rol === 'administrador';
  descripcion.textContent = esAdministrador
    ? 'Dispositivos del equipo.'
    : 'Tus dispositivos.';

  try {
    const dispositivos = await api.listarDispositivos();
    const miIdentificador = await obtenerIdentificadorDispositivo();

    if (dispositivos.length === 0) {
      contenedor.innerHTML = '<div class="p-5 text-sm text-on-surface-variant">No hay dispositivos registrados.</div>';
      return;
    }

    contenedor.innerHTML = dispositivos
      .map((d) => {
        const esEsteDispositivo = d.identificador === miIdentificador;
        return `
      <div class="flex items-center justify-between p-4">
        <div class="flex items-center gap-3">
          <span class="material-symbols-outlined text-primary">${d.tipo_dispositivo === 'movil' ? 'smartphone' : 'computer'}</span>
          <div>
            <p class="text-sm font-medium">
              ${escaparHtml(d.nombre || d.tipo_dispositivo)}
              ${esEsteDispositivo ? '<span class="text-xs text-secondary font-semibold">(este dispositivo)</span>' : ''}
            </p>
            <p class="text-xs text-on-surface-variant">Registrado el ${formatearFecha(d.fecha_registro)}</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${d.activo ? 'bg-secondary-container text-on-secondary-container' : 'bg-error-container text-on-error-container'}">
            ${d.activo ? 'Activo' : 'Revocado'}
          </span>
          ${d.activo && !esEsteDispositivo && esAdministrador ? `<button class="text-error text-xs font-semibold hover:underline" data-revocar="${d.id}">Revocar</button>` : ''}
        </div>
      </div>`;
      })
      .join('');

    contenedor.querySelectorAll('[data-revocar]').forEach((boton) => {
      boton.addEventListener('click', () => revocarDispositivo(boton.dataset.revocar, usuario));
    });
  } catch (error) {
    mostrarMensaje('msg-dispositivos', 'No se pudieron cargar los dispositivos: ' + error.message, 'error');
  }
}

async function revocarDispositivo(id, usuario) {
  if (!confirmar('¿Revocar el acceso de este dispositivo? Dejará de poder iniciar sesión.')) return;
  try {
    await api.revocarDispositivo(id);
    mostrarMensaje('msg-dispositivos', 'Dispositivo revocado.', 'ok');
    await cargarDispositivos(usuario);
  } catch (error) {
    mostrarMensaje('msg-dispositivos', 'No se pudo revocar: ' + error.message, 'error');
  }
}

/**
 * Reemplaza el contenido de `contenedor` por un <img>, asignando .src como
 * propiedad (no armando el tag con innerHTML): así la URL del avatar nunca
 * puede interpretarse como markup, sin depender de que el valor sea
 * "seguro" (hoy lo es porque el backend lo genera él mismo, pero esto lo
 * deja blindado igual si eso cambiara).
 */
function pintarAvatarImg(contenedor, src, alt) {
  contenedor.textContent = '';
  const img = document.createElement('img');
  img.src = src;
  img.className = 'w-full h-full object-cover';
  img.alt = alt;
  contenedor.appendChild(img);
}

function redirigirSegunRolCfg(rol) {
  if (rol === 'gerente') {
    window.electronAPI.navegar('dashboard_gerente.html');
  } else if (rol === 'administrador') {
    window.electronAPI.navegar('usuarios.html');
  } else {
    window.electronAPI.navegar('avances.html');
  }
}

function inicializarToggleTema() {
  const boton = document.getElementById('toggle-tema-oscuro');
  pintarToggleTema(document.documentElement.classList.contains('dark'));

  boton.addEventListener('click', async () => {
    const nuevoEstado = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', nuevoEstado);
    pintarToggleTema(nuevoEstado);
    await window.electronAPI.storeSet('temaOscuro', nuevoEstado);
    // Sin esto, el fondo de la ventana (ver main.js) queda con el tema
    // viejo y la app parpadea con ese color equivocado en cada navegación
    // siguiente, hasta reiniciarla.
    if (window.electronAPI.actualizarFondoVentana) {
      await window.electronAPI.actualizarFondoVentana(nuevoEstado);
    }
  });
}

function pintarToggleTema(activo) {
  const boton = document.getElementById('toggle-tema-oscuro');
  const perilla = boton.querySelector('.toggle-knob');
  boton.setAttribute('aria-checked', String(activo));
  boton.classList.toggle('bg-primary', activo);
  boton.classList.toggle('bg-outline-variant', !activo);
  perilla.classList.toggle('translate-x-6', activo);
  perilla.classList.toggle('translate-x-1', !activo);
}
