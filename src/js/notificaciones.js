const INFO_POR_TIPO = {
  revision_mes: { icono: 'fact_check', titulo: 'Mes pendiente de revisión', bg: 'bg-primary-container', fg: 'text-on-primary-container' },
  mes_revisado: { icono: 'verified', titulo: 'Mes revisado', bg: 'bg-secondary-container', fg: 'text-on-secondary-container' },
  tarea_asignada: { icono: 'assignment_ind', titulo: 'Nueva tarea asignada', bg: 'bg-primary-container', fg: 'text-on-primary-container' },
  tarea_completada: { icono: 'task_alt', titulo: 'Tarea completada', bg: 'bg-secondary-container', fg: 'text-on-secondary-container' },
  tarea_reasignada: { icono: 'swap_horiz', titulo: 'Tarea reasignada', bg: 'bg-primary-container', fg: 'text-on-primary-container' },
  requisitos_listos: { icono: 'fact_check', titulo: 'Lista para declarar', bg: 'bg-secondary-container', fg: 'text-on-secondary-container' },
  tarea_declarada: { icono: 'verified', titulo: 'Declaración presentada', bg: 'bg-secondary-container', fg: 'text-on-secondary-container' },
  pago_realizado: { icono: 'paid', titulo: 'Pago registrado', bg: 'bg-tertiary-container', fg: 'text-on-tertiary-container' },
};
const INFO_POR_DEFECTO = { icono: 'notifications', titulo: 'Notificación', bg: 'bg-surface-container-high', fg: 'text-on-surface-variant' };

// A dónde lleva el botón "Ver" según qué tipo de cosa referencia la
// notificación. Las referencias históricas sin pantalla conservan su texto
// y se muestran sin un enlace de navegación.
const RUTA_POR_REFERENCIA = {
  avance: (id) => `avances.html?referencia=${id}`,
  tarea: (id) => `detalle_tarea.html?id=${id}`,
  pago: () => 'pagos.html',
};
const ETIQUETA_VER = { avance: 'Ver mes', tarea: 'Ver tarea', pago: 'Ver pago' };

let notificacionesCache = [];
let filtroActual = 'todas';

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;

  document.getElementById('btn-marcar-todas').addEventListener('click', marcarTodasLeidas);
  document.querySelectorAll('[data-filtro]').forEach((boton) => {
    boton.addEventListener('click', () => {
      filtroActual = boton.dataset.filtro;
      actualizarTabsActivos();
      renderizarNotificaciones();
    });
  });

  await cargarNotificaciones();
})();

async function cargarNotificaciones() {
  try {
    notificacionesCache = await api.listarNotificaciones();
    renderizarNotificaciones();
  } catch (error) {
    mostrarError('No se pudieron cargar las notificaciones: ' + error.message, 'mensaje-error');
  }
}

function actualizarTabsActivos() {
  document.querySelectorAll('[data-filtro]').forEach((boton) => {
    const activo = boton.dataset.filtro === filtroActual;
    boton.classList.toggle('border-primary', activo);
    boton.classList.toggle('text-primary', activo);
    boton.classList.toggle('font-semibold', activo);
    boton.classList.toggle('border-transparent', !activo);
    boton.classList.toggle('text-on-surface-variant', !activo);
    boton.classList.toggle('font-medium', !activo);
  });
}

function renderizarNotificaciones() {
  const noLeidas = notificacionesCache.filter((n) => !n.leida).length;
  const badge = document.getElementById('badge-no-leidas');
  badge.textContent = noLeidas;
  badge.classList.toggle('hidden', noLeidas === 0);

  const filtradas = notificacionesCache.filter((n) => {
    if (filtroActual === 'no-leidas') return !n.leida;
    if (filtroActual === 'leidas') return n.leida;
    return true;
  });

  pintarNotificaciones(filtradas);
}

function pintarNotificaciones(notificaciones) {
  const contenedor = document.getElementById('lista-notificaciones');
  if (notificaciones.length === 0) {
    contenedor.innerHTML = '<div class="p-6 text-center text-on-surface-variant text-sm">No hay notificaciones para mostrar.</div>';
    return;
  }

  contenedor.innerHTML = notificaciones.map(pintarNotificacion).join('');

  contenedor.querySelectorAll('[data-ver-referencia]').forEach((boton) => {
    boton.addEventListener('click', () => window.electronAPI.navegar(boton.dataset.verReferencia));
  });
  contenedor.querySelectorAll('[data-marcar-leida]').forEach((boton) => {
    boton.addEventListener('click', async () => {
      try {
        await api.marcarNotificacionLeida(boton.dataset.marcarLeida);
        await cargarNotificaciones();
      } catch (error) {
        mostrarError('No se pudo marcar como leída: ' + error.message, 'mensaje-error');
      }
    });
  });
  contenedor.querySelectorAll('[data-borrar-notif]').forEach((boton) => {
    boton.addEventListener('click', async () => {
      if (!confirmar('¿Borrar esta notificación?')) return;
      try {
        await api.eliminarNotificacion(boton.dataset.borrarNotif);
        await cargarNotificaciones();
      } catch (error) {
        mostrarError('No se pudo borrar la notificación: ' + error.message, 'mensaje-error');
      }
    });
  });
}

function pintarNotificacion(n) {
  const info = INFO_POR_TIPO[n.tipo] || INFO_POR_DEFECTO;
  const generarRuta = RUTA_POR_REFERENCIA[n.referencia_tipo];
  const ruta = generarRuta ? generarRuta(n.referencia_id) : null;
  const botonVer =
    ruta
      ? `<button class="bg-primary text-on-primary px-3 py-1.5 rounded font-label-md text-label-md hover:opacity-90 transition-opacity" data-ver-referencia="${ruta}">${ETIQUETA_VER[n.referencia_tipo]}</button>`
      : '';
  const botonMarcarLeida = n.leida
    ? ''
    : `<button class="border border-outline-variant text-primary px-3 py-1.5 rounded font-label-md text-label-md hover:bg-surface-container-high transition-colors" data-marcar-leida="${n.id}">Marcar como leída</button>`;

  return `
    <div class="flex gap-4 p-4 ${n.leida ? '' : 'bg-surface-container-low'} hover:bg-surface-variant transition-colors relative">
      ${n.leida ? '' : '<div class="absolute left-0 top-0 bottom-0 w-1 bg-primary"></div>'}
      <div class="flex-shrink-0 w-10 h-10 rounded-full ${info.bg} ${info.fg} flex items-center justify-center">
        <span class="material-symbols-outlined">${info.icono}</span>
      </div>
      <div class="flex-1 min-w-0">
        <div class="flex justify-between items-start gap-3">
          <h3 class="text-title-lg font-semibold text-on-background">${escaparHtml(info.titulo)}</h3>
          <div class="flex items-center gap-2 shrink-0">
            <span class="text-label-sm text-on-surface-variant whitespace-nowrap">${formatearFechaHora(n.fecha_creacion)}</span>
            <button class="text-on-surface-variant hover:text-error transition-colors" title="Borrar notificación" data-borrar-notif="${n.id}">
              <span class="material-symbols-outlined text-lg">delete</span>
            </button>
          </div>
        </div>
        <p class="text-body-md text-on-surface-variant mt-1">${escaparHtml(n.mensaje)}</p>
        ${botonVer || botonMarcarLeida ? `<div class="mt-3 flex gap-2">${botonVer}${botonMarcarLeida}</div>` : ''}
      </div>
    </div>`;
}

async function marcarTodasLeidas() {
  const pendientes = notificacionesCache.filter((n) => !n.leida);
  if (pendientes.length === 0) return;
  try {
    await Promise.all(pendientes.map((n) => api.marcarNotificacionLeida(n.id)));
    await cargarNotificaciones();
  } catch (error) {
    mostrarError('No se pudieron marcar todas como leídas: ' + error.message, 'mensaje-error');
  }
}
