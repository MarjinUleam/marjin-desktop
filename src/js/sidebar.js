/**
 * Construye el sidebar en cada página. Centraliza en un solo lugar:
 *  - Qué enlaces existen (viene del HTML en src/partials/sidebar.html)
 *  - Quién puede verlos (atributo data-roles del propio HTML)
 *  - Cuál está activo (comparando con el archivo de la página actual)
 *  - Si está colapsado o expandido (una sola clase en <html>, ver sidebar.css)
 *  - Logout, nombre/avatar del usuario, badge de notificaciones
 *
 * Para agregar una pantalla nueva al menú: solo se edita
 * src/partials/sidebar.html. Ninguna otra página necesita tocarse.
 *
 * IMPORTANTE — por qué esto es SÍNCRONO y no una función async:
 * Antes este archivo era un IIFE async que pedía el HTML del partial por IPC
 * (leerParcial, asíncrono) y recién con esa respuesta lo inyectaba. Eso deja
 * el sidebar vacío durante esa ida y vuelta, y "aparece" un instante después
 * en cada cambio de pantalla (esta app no es una SPA: cada navegación es una
 * carga de página completa, así que el sidebar se reconstruye desde cero
 * cada vez). Para que aparezca ya armado desde el primer frame, TODO lo que
 * no depende de una respuesta de red (leer el partial, pintar nombre/avatar,
 * filtrar por rol, marcar el activo, cablear los clicks) se hace aquí mismo,
 * de forma síncrona, usando las variantes *Sync de electronAPI (mismo truco
 * que ya se usaba para la clase 'colapsado'). Lo único que sigue siendo
 * async es el badge de notificaciones no leídas, porque eso sí requiere un
 * fetch real al backend — pero llenar ese badge un instante después no
 * causa parpadeo de layout, solo actualiza un numerito.
 */
(function construirSidebarSync() {
  if (!window.electronAPI) return;

  // Ver el comentario junto al listener de clic más abajo.
  let navegando = false;

  const token = window.electronAPI.storeGetSync('accessToken');
  if (!token) {
    window.electronAPI.navegar('login.html');
    return;
  }

  const usuario = window.electronAPI.storeGetSync('usuarioActual');
  if (!usuario) return;

  const contenedor = document.getElementById('sidebar-placeholder');
  if (!contenedor) return; // páginas sin sidebar (ej. login) no cargan esto

  contenedor.innerHTML = window.electronAPI.leerParcialSync('sidebar.html');

  // --- Datos del usuario ---
  // Solo el primer nombre acá: el espacio de esta tarjeta es angosto y un
  // nombre completo largo quedaba cortado a la mitad de una palabra pese al
  // truncate. El nombre completo sigue viéndose entero en Configuración.
  document.getElementById('nombre-usuario').textContent = usuario.nombre.split(' ')[0];
  document.getElementById('rol-usuario').textContent = etiquetaRol(usuario.rol, usuario.genero);

  const avatarEl = document.getElementById('avatar-usuario');
  if (usuario.avatar_url) {
    const baseUrl = window.electronAPI.storeGetSync('apiBaseUrl') || 'http://localhost:8000';
    // Asignar .src como propiedad (no armar el <img> con innerHTML): así
    // avatar_url nunca puede interpretarse como markup, sin depender de
    // que el valor sea "seguro" (hoy lo es porque el backend lo genera él
    // mismo, pero esto lo deja blindado igual si eso cambiara).
    avatarEl.textContent = '';
    const img = document.createElement('img');
    img.src = baseUrl + usuario.avatar_url;
    img.className = 'w-full h-full object-cover';
    img.alt = '';
    avatarEl.appendChild(img);
  } else {
    avatarEl.textContent = obtenerIniciales(usuario.nombre);
  }

  // --- CONTROL DE SEGURIDAD: oculta (elimina del DOM) lo que el rol actual no puede ver ---
  // Se elimina en vez de solo ocultar con CSS a propósito: así el enlace no
  // queda ni siquiera accesible inspeccionando el HTML renderizado. La
  // autorización real sigue viviendo en el backend; esto es una capa de
  // usabilidad, no la barrera de seguridad principal.
  document.querySelectorAll('[data-roles]').forEach((enlace) => {
    const rolesPermitidos = enlace.dataset.roles.split(',');
    const faltaPermiso = enlace.dataset.permiso && !puede(usuario, enlace.dataset.permiso);
    if (!rolesPermitidos.includes(usuario.rol) || faltaPermiso) {
      enlace.remove();
    }
  });

  // Varias pantallas comparten un mismo enlace del menú.
  const ENLACE_DE_PAGINA = { 'mapa_clientes.html': 'calendario.html', 'pagos.html': 'dinero.html', 'cuadre.html': 'dinero.html' };
  const archivoActual = window.location.pathname.split('/').pop();
  const paginaActual = ENLACE_DE_PAGINA[archivoActual] || archivoActual;

  // Priorizar el trabajo diario, conservando el resto en un desplegable.
  if (['gerente', 'trabajador'].includes(usuario.rol)) {
    const nav = contenedor.querySelector('.sidebar-nav');
    const principales = usuario.rol === 'gerente'
      ? ['dashboard_gerente.html', 'avances.html', 'calendario.html', 'clientes.html']
      : ['avances.html', 'tareas.html', 'clientes.html'];
    const otros = document.createElement('details');
    otros.id = 'sidebar-otros';
    otros.innerHTML = '<summary class="flex items-center gap-3 px-4 py-2 rounded-xl text-on-surface-variant cursor-pointer" title="Más opciones"><span class="material-symbols-outlined text-lg shrink-0">more_horiz</span><span class="sidebar-label">Más opciones</span></summary>';
    [...nav.querySelectorAll('[data-nav]')].forEach((enlace) => {
      if (!principales.includes(enlace.dataset.nav)) {
        otros.appendChild(enlace);
        if (enlace.dataset.nav === paginaActual) otros.open = true;
      }
    });
    principales.forEach((pagina) => {
      const enlace = nav.querySelector(`[data-nav="${pagina}"]`);
      if (enlace) nav.appendChild(enlace);
    });
    // Cada pantalla reconstruye el menú. Conservar la elección de la persona
    // evita cerrar las opciones al entrar a una sección principal.
    const claveOpciones = `sidebarMasOpcionesAbierto:${usuario.id}`;
    const opcionesAbiertas = window.electronAPI.storeGetSync(claveOpciones);
    if (typeof opcionesAbiertas === 'boolean') otros.open = opcionesAbiertas;
    otros.addEventListener('toggle', () => {
      window.electronAPI.storeSet(claveOpciones, otros.open);
    });
    nav.appendChild(otros);
  }

  // --- Marcar como activo el enlace de la página actual ---
  let enlaceActivo = null;
  document.querySelectorAll('[data-nav]').forEach((enlace) => {
    if (enlace.dataset.nav === paginaActual) {
      enlace.classList.add('bg-primary-container', 'text-on-primary-container', 'font-semibold');
      enlace.classList.remove('text-on-surface-variant');
      enlaceActivo = enlace;
    }
    // Como cada navegación recarga la página entera, clickear varios
    // enlaces rápido (antes de que la primera carga termine) hace que
    // Electron aborte esa carga a medias y arranque la siguiente — eso es
    // lo que se veía como el sidebar "parpadeando" al elegir rápido. Con
    // navegando ignorando los clics de más, solo el primero llega a pedir
    // la navegación; el flag se resetea solo, porque toda esta página
    // (incluida esta variable) se destruye en cuanto la navegación ocurre.
    enlace.addEventListener('click', async () => {
      if (navegando) return;
      navegando = true;
      const otros = document.getElementById('sidebar-otros');
      if (otros) {
        // Guardar antes de navegar también cubre clics rápidos tras abrirlo.
        await window.electronAPI.storeSet(`sidebarMasOpcionesAbierto:${usuario.id}`, otros.open);
      }
      window.electronAPI.navegar(enlace.dataset.nav);
    });
  });

  // Como cada navegación recarga la página entera, el <nav> (que ahora tiene
  // scroll propio, ver sidebar.css) vuelve a nacer con scroll 0 cada vez —
  // sin esto, entrar a una pantalla de más abajo en la lista (ej.
  // Configuración) hacía que el menú "saltara" de vuelta arriba en vez de
  // quedarse mostrando dónde estás parado.
  //
  // scrollIntoView({block:'nearest'}) no alcanzaba acá: decide cuánto
  // desplazar mirando toda la cadena de ancestros con scroll (incluida la
  // ventana), y con enlaces cerca del final de una lista larga a veces no
  // movía nada. Calcular el scrollTop a mano —centrar el enlace activo
  // dentro del <nav>— es determinístico y no depende de esa heurística.
  if (enlaceActivo) {
    const nav = enlaceActivo.closest('.sidebar-nav');
    if (nav) {
      const rectNav = nav.getBoundingClientRect();
      const rectEnlace = enlaceActivo.getBoundingClientRect();
      nav.scrollTop += rectEnlace.top - rectNav.top - (nav.clientHeight - rectEnlace.height) / 2;
    }
  }

  // --- Logout ---
  document.getElementById('btn-logout').addEventListener('click', cerrarSesion);

  // --- Colapsar / expandir ---
  // El estado inicial ya está aplicado (clase 'colapsado' en <html>, puesta
  // de forma síncrona antes del primer render). Aquí solo se mantiene
  // sincronizada esa clase cuando el usuario hace clic en el botón.
  document.getElementById('sidebar-toggle').addEventListener('click', async () => {
    const nuevoEstado = !document.documentElement.classList.contains('colapsado');
    document.documentElement.classList.toggle('colapsado', nuevoEstado);
    await window.electronAPI.storeSet('sidebarColapsado', nuevoEstado);
  });

  // El Administrador puede cambiar los permisos con la sesión abierta: se
  // comprueban en cada pantalla y, si cambiaron, se vuelve a pintar.
  if (usuario.rol === 'trabajador') {
    api.yo()
      .then(async (actual) => {
        if (actual?.rol !== usuario.rol || !Array.isArray(actual.permisos)) return;
        if ([...actual.permisos].sort().join() === [...(usuario.permisos || [])].sort().join()) return;
        await window.electronAPI.storeSet('usuarioActual', actual);
        window.location.reload();
      })
      .catch(() => {});
  }

  // --- Badge de notificaciones no leídas (esto sí es async: requiere red) ---
  api.listarNotificaciones(true)
    .then((noLeidas) => {
      const badge = document.getElementById('badge-notif-sidebar');
      if (badge && noLeidas.length > 0) {
        badge.textContent = noLeidas.length > 9 ? '9+' : noLeidas.length;
        badge.classList.remove('hidden');
      }
    })
    .catch(() => {
      // si falla, simplemente no se muestra el badge; no es crítico
    });

  // Recuperar el estado también cubre eventos anteriores a la carga del sidebar.
  if (window.electronAPI.onEstadoActualizacion) {
    window.electronAPI.onEstadoActualizacion(pintarBannerActualizacion);
    if (window.electronAPI.obtenerEstadoActualizacion) {
      window.electronAPI.obtenerEstadoActualizacion().then(pintarBannerActualizacion).catch(() => {});
    }
  }

  window.usuarioActual = usuario;
})();

function pintarBannerActualizacion(estado) {
  let banner = document.getElementById('banner-actualizacion');

  if (!estado) {
    if (banner) banner.remove();
    return;
  }
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'banner-actualizacion';
    banner.className =
      'fixed bottom-6 right-6 z-50 bg-surface-container-lowest border border-outline-variant shadow-lg rounded-xl px-4 py-3 flex items-center gap-3 text-sm';
    document.body.appendChild(banner);
  }

  if (estado.lista) {
    banner.innerHTML = `
      <span class="material-symbols-outlined text-primary">system_update</span>
      <span>Actualización lista. Se instalará al cerrar.</span>
      <button id="btn-actualizar-ahora" type="button" class="bg-primary text-white px-3 py-1.5 rounded-DEFAULT text-xs font-semibold shrink-0">Reiniciar ahora</button>`;
    document.getElementById('btn-actualizar-ahora').addEventListener('click', async (evento) => {
      evento.target.disabled = true;
      try {
        const instalando = await window.electronAPI.instalarActualizacion();
        if (!instalando) {
          evento.target.disabled = false;
          mostrarError('No se pudo iniciar la instalación de la actualización.');
        }
      } catch (_) {
        evento.target.disabled = false;
        mostrarError('No se pudo instalar la actualización.');
      }
    });
    return;
  }

  if (estado.descargando) {
    banner.innerHTML = `<span class="material-symbols-outlined text-primary">downloading</span><span>Actualizando… ${Number(estado.porcentaje) || 0}%</span>`;
    return;
  }

  banner.innerHTML = `
    <span class="material-symbols-outlined text-primary">system_update</span>
    <span>Actualización pendiente (v${escaparHtml(estado.version)}).</span>
    <button id="btn-actualizar-ahora" type="button" class="bg-primary text-white px-3 py-1.5 rounded-DEFAULT text-xs font-semibold shrink-0">Reintentar</button>`;

  document.getElementById('btn-actualizar-ahora').addEventListener('click', async (evento) => {
    evento.target.disabled = true;
    evento.target.textContent = 'Descargando…';
    try {
      await window.electronAPI.descargarActualizacion();
    } catch (error) {
      evento.target.disabled = false;
      evento.target.textContent = 'Actualizar';
      mostrarError('No se pudo descargar la actualización: ' + error.message);
    }
  });
}
