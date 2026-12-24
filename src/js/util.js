/**
 * Genera (una sola vez) y reutiliza un identificador único para este
 * dispositivo. Esto es lo que el backend usa para poder revocar el acceso
 * de un equipo específico sin afectar a los demás.
 */
async function obtenerIdentificadorDispositivo() {
  let id = await window.electronAPI.storeGet('deviceId');
  if (!id) {
    id = 'desktop-' + crypto.randomUUID();
    await window.electronAPI.storeSet('deviceId', id);
  }
  return id;
}

async function cerrarSesion() {
  await window.electronAPI.storeDelete('accessToken');
  await window.electronAPI.storeDelete('usuarioActual');
  await window.electronAPI.navegar('login.html');
}

async function requerirSesion() {
  const token = await window.electronAPI.storeGet('accessToken');
  if (!token) {
    await window.electronAPI.navegar('login.html');
    return null;
  }
  return await window.electronAPI.storeGet('usuarioActual');
}

/**
 * Reemplazo de confirm() nativo: hace exactamente lo mismo, pero además le
 * devuelve el foco a la ventana después. Electron a veces no restaura el
 * foco de teclado tras cerrar un diálogo nativo (confirm/alert) — sin este
 * window.focus(), los campos de texto de la pantalla quedan "sordos" (no
 * se puede escribir en nada) hasta que el usuario hace clic en algo.
 */
function confirmar(mensaje) {
  const resultado = confirm(mensaje);
  window.focus();
  return resultado;
}

function mostrarError(mensaje, contenedorId = 'mensaje-error') {
  const el = document.getElementById(contenedorId);
  if (el) {
    el.textContent = mensaje;
    el.classList.remove('hidden');
  } else {
    alert(mensaje);
  }
}

/** YYYY-MM-DD de una fecha en HORA LOCAL (toISOString daría la de UTC, que de noche ya es "mañana"). */
function fechaISOLocal(fecha = new Date()) {
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
}

function hoyISO() {
  return fechaISOLocal();
}

// La gerente puede todo; una trabajadora, lo que el Administrador le otorgó.
// El servidor aplica la misma regla: esto solo decide qué botones mostrar.
function puede(usuario, permiso) {
  if (usuario?.rol === 'gerente') return true;
  return usuario?.rol === 'trabajador' && (usuario.permisos || []).includes(permiso);
}

function formatearMonto(valor) {
  const numero = Number(valor || 0);
  return `${numero < 0 ? '-' : ''}$${Math.abs(numero).toFixed(2)}`;
}

function formatearFecha(fechaISO) {
  if (!fechaISO) return '—';
  // Una fecha sin hora ("2026-09-16", como fecha_vencimiento) se lee como
  // medianoche UTC, que en Ecuador (UTC-5) cae en el día ANTERIOR: hay que
  // leerla como fecha local o todos los vencimientos se ven un día antes.
  const soloFecha = /^\d{4}-\d{2}-\d{2}$/.test(fechaISO);
  const fecha = new Date(soloFecha ? `${fechaISO}T00:00:00` : fechaISO);
  return fecha.toLocaleDateString('es-EC', { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * Devuelve el nombre del rol con la forma gramatical correcta según el
 * género de la persona (ej. Gerente/Gerenta, Trabajador/Trabajadora,
 * Administrador/Administradora). Si no hay género especificado, usa la
 * forma masculina como neutra por defecto (comportamiento previo, sin
 * regresión para cuentas que no lo tengan configurado).
 */
function etiquetaRol(rol, genero) {
  const formas = {
    gerente: { masculino: 'Gerente', femenino: 'Gerenta' },
    administrador: { masculino: 'Administrador', femenino: 'Administradora' },
    trabajador: { masculino: 'Trabajador', femenino: 'Trabajadora' },
  };
  const opciones = formas[rol];
  if (!opciones) return rol;
  return opciones[genero] || opciones.masculino;
}

function formatearFechaHora(fechaISO) {
  if (!fechaISO) return '—';
  const fecha = new Date(fechaISO);
  return fecha.toLocaleString('es-EC', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * Escapa texto y atributos HTML entre comillas. La serialización de un nodo
 * de texto no escapa comillas, por eso se convierten explícitamente las cinco
 * entidades necesarias. Antes cada pantalla
 * definía su propia copia local de esta misma función con un nombre
 * distinto (escaparHtmlU, escaparHtmlCal, escaparHtmlMsg...) — se
 * consolidan aquí porque util.js ya se carga en todas las páginas antes
 * que su script propio.
 */
function escaparHtml(texto) {
  const entidades = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(texto ?? '').replace(/[&<>"']/g, (caracter) => entidades[caracter]);
}

/**
 * Iniciales (hasta 2 letras) a partir de un nombre completo, para el
 * avatar de respaldo cuando el usuario no tiene foto de perfil.
 */
function obtenerIniciales(nombreCompleto) {
  return (nombreCompleto || '')
    .split(' ')
    .map((parte) => parte[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/**
 * Convierte un <input> de texto en un buscador con resultados en vivo: en
 * vez de un <select> con cientos de opciones (incómodo de usar a mano
 * cuando el catálogo crece, ej. clientes), se escribe y aparecen las
 * coincidencias debajo para elegir con un clic.
 *
 * - inputEl: el <input> de texto.
 * - resultadosEl: el contenedor donde se pintan las coincidencias
 *   (normalmente un <div> posicionado absoluto justo debajo del input).
 * - obtenerDatos(): función que devuelve el arreglo completo a filtrar en
 *   cada búsqueda (así siempre usa los datos más recientes, no una copia
 *   vieja capturada al momento de configurar el buscador).
 * - filtrar(item, query): true si `item` coincide con el texto escrito
 *   (query ya viene en minúsculas y sin espacios en los extremos).
 * - renderItem(item): HTML (ya escapado por quien lo arma) para una fila
 *   de resultado.
 * - alSeleccionar(item): se llama al hacer clic en una coincidencia.
 */
function configurarBuscador({ inputEl, resultadosEl, obtenerDatos, filtrar, renderItem, alSeleccionar }) {
  function ocultar() {
    resultadosEl.classList.add('hidden');
    resultadosEl.innerHTML = '';
  }

  inputEl.addEventListener('input', () => {
    const query = inputEl.value.trim().toLowerCase();
    if (!query) {
      ocultar();
      return;
    }
    const coincidencias = obtenerDatos()
      .filter((item) => filtrar(item, query))
      .slice(0, 8);

    if (coincidencias.length === 0) {
      resultadosEl.innerHTML = '<div class="px-3 py-2 text-xs text-on-surface-variant">Sin resultados</div>';
      resultadosEl.classList.remove('hidden');
      return;
    }

    resultadosEl.innerHTML = coincidencias
      .map((_, indice) => `<div data-indice-buscador="${indice}" class="px-3 py-2 text-sm hover:bg-surface-container-low cursor-pointer">${renderItem(coincidencias[indice])}</div>`)
      .join('');
    resultadosEl.querySelectorAll('[data-indice-buscador]').forEach((fila) => {
      fila.addEventListener('click', () => {
        alSeleccionar(coincidencias[Number(fila.dataset.indiceBuscador)]);
        ocultar();
      });
    });
    resultadosEl.classList.remove('hidden');
  });

  document.addEventListener('click', (evento) => {
    if (!inputEl.contains(evento.target) && !resultadosEl.contains(evento.target)) ocultar();
  });

  return { ocultar };
}
