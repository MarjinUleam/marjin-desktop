let tareasCache = [];
let trabajadoresCache = [];
let clientesCacheNuevaTarea = [];
let clientesDeclaracionesCache = [];
let categoriasFrecuentesCache = [];
let filtroActual = '';
let vistaActual = 'lista';
let esGerente = false;
let puedeEliminar = false;
let filtroTrabajadorId = null;
let filtroVenceDesde = '';
let filtroTexto = '';
let filtroVenceHasta = '';
let filtroClasificacion = '';
// Tarea frecuente elegida en el modal (se guarda en la tarea para saber de cuál nació).
let categoriaElegidaId = null;

const DIAS_ALERTA_TAREA = 5;

const ETIQUETAS_TIPO_SRI = {
  iva_mensual: 'IVA/Retenciones',
  renta_anual: 'Renta anual',
};

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;
  const params = new URLSearchParams(window.location.search);
  // Conservar enlaces del control anterior, incluyendo cliente y período.
  if (params.get('vista') === 'avances') {
    params.delete('vista');
    await window.electronAPI.navegar('avances.html' + (params.size ? `?${params}` : ''));
    return;
  }
  esGerente = usuario.rol === 'gerente';
  puedeEliminar = puede(usuario, 'eliminar_tareas');
  document.getElementById('col-asignado').classList.remove('hidden');
  const estadoUrl = params.get('estado');
  if (['pendiente', 'en_proceso', 'requisitos_listos', 'completada', 'cancelada'].includes(estadoUrl)) filtroActual = estadoUrl;

  // Las declaraciones se preparan en equipo. Las demás tareas conservan
  // su asignación individual; el backend valida cada acceso.
  document.getElementById('btn-nueva-tarea').classList.remove('hidden');
  document.getElementById('btn-nueva-tarea').addEventListener('click', abrirModalNuevaTarea);
  document.getElementById('nt-cancelar').addEventListener('click', () => {
    document.getElementById('modal-nueva-tarea').classList.add('hidden');
  });
  document.getElementById('nt-guardar').addEventListener('click', crearTarea);
  document.getElementById('nt-tipo').addEventListener('change', actualizarCamposDeTipo);
  document.getElementById('nt-frecuente-buscar').addEventListener('input', () => (categoriaElegidaId = null));

  // Buscador de cliente: reemplaza un <select> que se volvía inmanejable
  // con muchos clientes. Se limpia el id seleccionado en cada tecla para
  // obligar a elegir un resultado de la lista (no aceptar cualquier texto
  // suelto como si fuera un cliente válido).
  const inputCliente = document.getElementById('nt-cliente-buscar');
  inputCliente.addEventListener('input', () => (document.getElementById('nt-cliente-id').value = ''));
  configurarBuscador({
    inputEl: inputCliente,
    resultadosEl: document.getElementById('nt-cliente-resultados'),
    obtenerDatos: () => clientesParaTipoTarea(),
    filtrar: (c, q) => c.nombre_cliente.toLowerCase().includes(q) || c.ruc_cedula.includes(q),
    renderItem: (c) =>
      `<p class="font-medium">${escaparHtml(c.nombre_cliente)}</p><p class="text-xs text-on-surface-variant">${escaparHtml(c.ruc_cedula)}</p>`,
    alSeleccionar: (c) => {
      document.getElementById('nt-cliente-id').value = c.id;
      inputCliente.value = c.nombre_cliente;
    },
  });

  // Buscador de tarea frecuente: es solo una sugerencia que autocompleta
  // título/descripción/monto, no un campo obligatorio ni una FK que deba
  // "confirmarse" — si el usuario sigue escribiendo después de elegir una,
  // simplemente queda como texto libre en el título.
  configurarBuscador({
    inputEl: document.getElementById('nt-frecuente-buscar'),
    resultadosEl: document.getElementById('nt-frecuente-resultados'),
    obtenerDatos: () => categoriasFrecuentesCache,
    filtrar: (t, q) => t.nombre.toLowerCase().includes(q),
    renderItem: (t) =>
      `<p class="font-medium">${escaparHtml(t.nombre)}</p>${t.precio_sugerido != null ? `<p class="text-xs text-on-surface-variant">$${Number(t.precio_sugerido).toFixed(2)}</p>` : ''}`,
    alSeleccionar: (t) => {
      categoriaElegidaId = t.id;
      document.getElementById('nt-frecuente-buscar').value = t.nombre;
      document.getElementById('nt-titulo').value = t.nombre;
      if (t.descripcion_sugerida) document.getElementById('nt-descripcion').value = t.descripcion_sugerida;
      if (Number(t.precio_sugerido) > 0) document.getElementById('nt-monto').value = t.precio_sugerido;
      // La plantilla trae la estructura: un retiro pide banco y monto, una declaración sigue su flujo.
      document.getElementById('nt-tipo').value = t.tipo || 'otro';
      actualizarCamposDeTipo();
      if (t.clasificacion) document.getElementById('nt-clasificacion').value = t.clasificacion;
    },
  });

  document.querySelectorAll('.filtro-estado').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filtro-estado').forEach((b) => {
        b.classList.remove('bg-primary', 'text-white');
        b.classList.add('border', 'border-outline-variant', 'text-on-surface-variant');
      });
      btn.classList.add('bg-primary', 'text-white');
      btn.classList.remove('border', 'border-outline-variant', 'text-on-surface-variant');
      filtroActual = btn.dataset.estado;
      renderizarVistaActual();
    });
  });

  document.querySelectorAll('.vista-toggle').forEach((btn) => {
    btn.addEventListener('click', () => cambiarVista(btn.dataset.vista));
  });
  if (filtroActual) document.querySelector(`.filtro-estado[data-estado="${filtroActual}"]`)?.click();
  configurarDropZones();

  document.getElementById('btn-exportar-tareas').addEventListener('click', async () => {
    try {
      await api.exportarTareasCSV();
    } catch (error) {
      mostrarError('No se pudo exportar: ' + error.message);
    }
  });

  document.getElementById('filtro-texto').addEventListener('input', (evento) => {
    filtroTexto = evento.target.value.trim().toLowerCase();
    renderizarVistaActual();
  });
  document.getElementById('filtro-clasificacion').addEventListener('change', (evento) => {
    filtroClasificacion = evento.target.value;
    actualizarBadgeFiltros();
    renderizarVistaActual();
  });
  enlazarRango(document.getElementById('filtro-vence-desde'), document.getElementById('filtro-vence-hasta'));
  document.getElementById('filtro-vence-desde').addEventListener('change', (evento) => {
    filtroVenceDesde = evento.target.value;
    actualizarBadgeFiltros();
    renderizarVistaActual();
  });
  document.getElementById('filtro-vence-hasta').addEventListener('change', (evento) => {
    filtroVenceHasta = evento.target.value;
    actualizarBadgeFiltros();
    renderizarVistaActual();
  });
  document.getElementById('btn-limpiar-filtros').addEventListener('click', () => {
    filtroTrabajadorId = null;
    filtroVenceDesde = '';
    filtroVenceHasta = '';
    filtroClasificacion = '';
    filtroTexto = '';
    document.getElementById('filtro-texto').value = '';
    document.getElementById('filtro-clasificacion').value = '';
    document.getElementById('filtro-vence-desde').value = '';
    document.getElementById('filtro-vence-hasta').value = '';
    if (esGerente) document.getElementById('filtro-trabajador').value = '';
    actualizarBadgeFiltros();
    renderizarVistaActual();
  });

  // Los filtros de "Asignado a/Clasificación/Vence" se usan poco comparado
  // con Buscar, así que quedan en un panel colapsado (menos información a
  // la vista de entrada) con un contador para saber si hay alguno activo.
  document.getElementById('btn-toggle-filtros').addEventListener('click', () => mostrarPanelFiltros(document.getElementById('panel-filtros').classList.contains('hidden')));

  // Drill-down desde Rendimiento del equipo: ?trabajador_id=X
  const trabajadorIdUrl = params.get('trabajador_id');

  // La gerente filtra por aportantes en declaraciones y por asignación en
  // las demás tareas. Las trabajadoras ven la participación en cada fila.
  if (esGerente) {
    document.getElementById('col-asignado').classList.remove('hidden');
    document.getElementById('wrap-filtro-trabajador').classList.remove('hidden');
    try {
      const usuarios = await api.listarUsuarios();
      trabajadoresCache = usuarios.filter((u) => u.activo && u.rol && u.rol.codigo === 'trabajador');
      const selectFiltro = document.getElementById('filtro-trabajador');
      selectFiltro.innerHTML =
        '<option value="">Todos</option>' +
        trabajadoresCache.map((u) => `<option value="${u.id}">${escaparHtml(u.nombre)}</option>`).join('');
      if (trabajadorIdUrl) {
        filtroTrabajadorId = trabajadorIdUrl;
        selectFiltro.value = trabajadorIdUrl;
        mostrarPanelFiltros(true); // viene con un filtro activo: que se note, no quedarse escondido
      }
      selectFiltro.addEventListener('change', (evento) => {
        filtroTrabajadorId = evento.target.value || null;
        actualizarBadgeFiltros();
        renderizarVistaActual();
      });
    } catch (_) {
      // si falla, el filtro simplemente queda sin opciones; el resto de la pantalla sigue funcionando
    }
  }

  actualizarBadgeFiltros();

  cambiarVista('lista');

  await cargarTareas();
})();

function mostrarPanelFiltros(abierto) {
  document.getElementById('panel-filtros').classList.toggle('hidden', !abierto);
  document.querySelector('#btn-toggle-filtros .icono-colapsar-btn').classList.toggle('rotado', abierto);
}

function actualizarBadgeFiltros() {
  const activos = [filtroTrabajadorId, filtroClasificacion, filtroVenceDesde, filtroVenceHasta].filter(Boolean).length;
  const badge = document.getElementById('badge-filtros-activos');
  badge.textContent = String(activos);
  badge.classList.toggle('hidden', activos === 0);
}

function renderizarVistaActual() {
  if (vistaActual === 'lista') renderizarTabla();
  else renderizarTablero();
}

function cambiarVista(vista) {
  vistaActual = vista;
  document.getElementById('vista-lista').classList.toggle('hidden', vista !== 'lista');
  document.getElementById('vista-tablero').classList.toggle('hidden', vista !== 'tablero');
  // Los filtros por estado no aplican en el tablero: las columnas ya son el filtro.
  document.getElementById('fila-filtro-estado').classList.toggle('hidden', vista !== 'lista');

  document.querySelectorAll('.vista-toggle').forEach((btn) => {
    const activo = btn.dataset.vista === vista;
    btn.classList.toggle('bg-surface-container-lowest', activo);
    btn.classList.toggle('shadow-sm', activo);
    btn.classList.toggle('text-primary', activo);
    btn.classList.toggle('text-on-surface-variant', !activo);
  });

  renderizarVistaActual();
}

async function cargarTareas() {
  try {
    tareasCache = await api.listarTareas();
    renderizarVistaActual();
  } catch (error) {
    const el = document.getElementById('mensaje-error');
    el.textContent = 'No se pudieron cargar las tareas: ' + error.message;
    el.classList.remove('hidden');
  }
}

function badgeUrgencia(fechaVencimiento, estado) {
  if (!fechaVencimiento) return '<span class="text-xs text-on-surface-variant">Sin fecha</span>';

  const texto = formatearFecha(fechaVencimiento);

  // Una vez resuelta (completada/cancelada) la fecha deja de ser una cuenta
  // regresiva: seguir calculando "vencida" contra hoy es lo que hacía que
  // una tarea completada A TIEMPO se viera en rojo como vencida apenas
  // pasaba su fecha límite, aunque ya no hubiera nada pendiente.
  if (estado === 'completada' || estado === 'cancelada') {
    return `<span class="text-xs text-on-surface-variant">${texto}</span>`;
  }

  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const fecha = new Date(fechaVencimiento + 'T00:00:00');
  const dias = Math.round((fecha - hoy) / 86400000);

  if (dias < 0) return `<span class="text-xs font-semibold text-error">${texto} (vencida)</span>`;
  if (dias <= DIAS_ALERTA_TAREA) return `<span class="text-xs font-semibold text-tertiary">${texto}</span>`;
  return `<span class="text-xs text-on-surface-variant">${texto}</span>`;
}

function badgeTipoTarea(tarea) {
  const etiqueta = ETIQUETAS_TIPO_SRI[tarea.tipo_declaracion_sri];
  if (!etiqueta) return '';
  return `<span class="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-primary-container text-on-primary-container">${etiqueta}</span>`;
}

function aplicarFiltrosAdicionales(tareas) {
  let resultado = tareas;
  if (filtroTrabajadorId) {
    resultado = resultado.filter((t) => t.tipo === 'declaracion'
      ? (t.aportantes || []).some((persona) => String(persona.id) === String(filtroTrabajadorId))
      : String(t.usuario_asignado_id) === String(filtroTrabajadorId));
  }
  if (filtroClasificacion) {
    resultado = resultado.filter((t) => t.clasificacion === filtroClasificacion);
  }
  // Se identifica al cliente por su cédula/RUC, así que también se busca por ese número.
  if (filtroTexto) {
    resultado = resultado.filter((t) =>
      [t.titulo, t.cliente_nombre, t.cliente_documento].some((valor) => (valor || '').toLowerCase().includes(filtroTexto))
    );
  }
  if (filtroVenceDesde) {
    resultado = resultado.filter((t) => t.fecha_vencimiento && t.fecha_vencimiento >= filtroVenceDesde);
  }
  if (filtroVenceHasta) {
    resultado = resultado.filter((t) => t.fecha_vencimiento && t.fecha_vencimiento <= filtroVenceHasta);
  }
  return resultado;
}

function renderizarTabla() {
  const tbody = document.getElementById('tabla-tareas');
  const colspan = 6;
  let filtradas = filtroActual ? tareasCache.filter((t) => t.estado === filtroActual) : tareasCache;
  filtradas = aplicarFiltrosAdicionales(filtradas);

  if (filtradas.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${colspan}" class="p-4 text-center text-on-surface-variant">No hay tareas en esta categoría.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtradas
    .map(
      (t) => `
    <tr class="hover:bg-surface-container-low">
      <td class="p-3 font-medium">
        <div class="flex items-center gap-2"><span>${escaparHtml(t.titulo)}</span></div>
        <div class="mt-1 flex flex-wrap items-center gap-1">${badgeClasificacion(t)}${badgeOperacion(t)}${badgeTipoTarea(t)}${badgeDeclaracion(t)}</div>
      </td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(t.cliente_nombre || (t.cliente_id ? `#${t.cliente_id}` : 'Sin cliente'))}${t.cliente_documento ? `<div class="text-xs">${escaparHtml(t.cliente_documento)}</div>` : ''}</td>
      <td class="p-3 text-on-surface-variant">${participacionTarea(t)}</td>
      <td class="p-3">${badgeEstado(t.estado)}</td>
      <td class="p-3">${badgeUrgencia(t.fecha_vencimiento, t.estado)}</td>
      <td class="p-3 text-right">
        <div class="inline-flex items-center gap-1">
          <button class="p-1.5 rounded-DEFAULT text-on-surface-variant hover:bg-surface-container-low hover:text-primary" data-ver="${t.id}" title="Ver detalle">
            <span class="material-symbols-outlined text-lg">visibility</span>
          </button>
          ${puedeEliminar ? `<button class="p-1.5 rounded-DEFAULT text-on-surface-variant hover:bg-error-container hover:text-error" data-eliminar="${t.id}" title="Eliminar tarea">
            <span class="material-symbols-outlined text-lg">delete</span>
          </button>` : ''}
        </div>
      </td>
    </tr>`
    )
    .join('');

  tbody.querySelectorAll('[data-ver]').forEach((boton) => {
    boton.addEventListener('click', () => {
      window.electronAPI.navegar(`detalle_tarea.html?id=${boton.dataset.ver}`);
    });
  });
  tbody.querySelectorAll('[data-eliminar]').forEach((boton) => {
    boton.addEventListener('click', () => eliminarTarea(boton.dataset.eliminar));
  });
}

async function eliminarTarea(id) {
  const tarea = tareasCache.find((t) => String(t.id) === String(id));
  const nombre = tarea ? tarea.titulo : 'esta tarea';
  if (!confirmar(`¿Eliminar "${nombre}"? Esta acción no se puede deshacer.`)) return;

  try {
    await api.eliminarTarea(id);
    await cargarTareas();
  } catch (error) {
    mostrarError('No se pudo eliminar la tarea: ' + error.message, 'mensaje-error');
  }
}

const COLUMNAS_TABLERO = ['pendiente', 'en_proceso', 'requisitos_listos', 'completada'];

function renderizarTablero() {
  COLUMNAS_TABLERO.forEach((estado) => {
    const columna = document.querySelector(`.columna-tablero[data-estado="${estado}"]`);
    const contenedor = columna.querySelector('.tarjetas-columna');
    const tareasColumna = aplicarFiltrosAdicionales(tareasCache.filter((t) => t.estado === estado));

    columna.querySelector('.contador-columna').textContent = tareasColumna.length;

    if (tareasColumna.length === 0) {
      contenedor.innerHTML = '<p class="text-xs text-on-surface-variant p-2">Sin tareas aquí.</p>';
      return;
    }

    contenedor.innerHTML = tareasColumna
      .map(
        (t) => `
      <div class="tarjeta-tarea bg-surface-container-lowest border border-outline-variant rounded-DEFAULT p-3 cursor-grab shadow-sm hover:shadow-md transition-shadow"
           draggable="true" data-tarea-id="${t.id}">
        <p class="text-sm font-medium">${escaparHtml(t.titulo)}</p>
        <p class="text-xs text-on-surface-variant mt-0.5">${escaparHtml(t.cliente_nombre || (t.cliente_id ? `Cliente #${t.cliente_id}` : 'Sin cliente'))}${t.cliente_documento ? ` · ${escaparHtml(t.cliente_documento)}` : ''}</p>
        <div class="flex flex-wrap items-center gap-1 mt-2">${badgeClasificacion(t)}${badgeOperacion(t)}${badgeTipoTarea(t)}${badgeDeclaracion(t)}</div>
        ${t.tipo === 'declaracion' ? `<div class="text-xs text-on-surface-variant mt-2">${participacionTarea(t)}</div>` : ''}
        <div class="flex items-center justify-end mt-2">
          ${badgeUrgencia(t.fecha_vencimiento, t.estado)}
        </div>
        <div class="flex items-center justify-end gap-1 mt-2 pt-2 border-t border-outline-variant">
          <button class="p-1 rounded-DEFAULT text-on-surface-variant hover:bg-surface-container-low hover:text-primary" data-ver-tarjeta="${t.id}" title="Ver detalle">
            <span class="material-symbols-outlined text-base">visibility</span>
          </button>
          ${puedeEliminar ? `<button class="p-1 rounded-DEFAULT text-on-surface-variant hover:bg-error-container hover:text-error" data-eliminar-tarjeta="${t.id}" title="Eliminar tarea">
            <span class="material-symbols-outlined text-base">delete</span>
          </button>` : ''}
        </div>
      </div>`
      )
      .join('');

    contenedor.querySelectorAll('.tarjeta-tarea').forEach((tarjeta) => {
      tarjeta.addEventListener('dragstart', (evento) => {
        evento.dataTransfer.setData('text/plain', tarjeta.dataset.tareaId);
        evento.dataTransfer.effectAllowed = 'move';
      });
      tarjeta.addEventListener('click', () => {
        window.electronAPI.navegar(`detalle_tarea.html?id=${tarjeta.dataset.tareaId}`);
      });
    });
    contenedor.querySelectorAll('[data-ver-tarjeta]').forEach((boton) => {
      // Mismo destino que hacer clic en la tarjeta: este botón solo existe
      // para que la acción sea visible, no oculta detrás de "hay que saber
      // que se puede hacer clic en toda la tarjeta".
      boton.addEventListener('click', (evento) => {
        evento.stopPropagation();
        window.electronAPI.navegar(`detalle_tarea.html?id=${boton.dataset.verTarjeta}`);
      });
    });
    contenedor.querySelectorAll('[data-eliminar-tarjeta]').forEach((boton) => {
      boton.addEventListener('click', (evento) => {
        evento.stopPropagation();
        eliminarTarea(boton.dataset.eliminarTarjeta);
      });
    });
  });
}

function configurarDropZones() {
  document.querySelectorAll('.columna-tablero').forEach((columna) => {
    columna.addEventListener('dragover', (evento) => {
      evento.preventDefault();
      columna.classList.add('ring-2', 'ring-primary');
    });
    columna.addEventListener('dragleave', () => {
      columna.classList.remove('ring-2', 'ring-primary');
    });
    columna.addEventListener('drop', async (evento) => {
      evento.preventDefault();
      columna.classList.remove('ring-2', 'ring-primary');

      const tareaId = evento.dataTransfer.getData('text/plain');
      const nuevoEstado = columna.dataset.estado;
      const tarea = tareasCache.find((t) => String(t.id) === tareaId);
      if (!tarea || tarea.estado === nuevoEstado) return;

      try {
        Object.assign(tarea, await api.cambiarEstadoTarea(tareaId, nuevoEstado));
        renderizarTablero();
      } catch (error) {
        mostrarError('No se pudo mover la tarea: ' + error.message, 'mensaje-error');
      }
    });
  });
}

async function abrirModalNuevaTarea() {
  const modal = document.getElementById('modal-nueva-tarea');
  const errorEl = document.getElementById('modal-error');
  errorEl.classList.add('hidden');

  // Limpiar el formulario cada vez que se abre
  ['nt-titulo', 'nt-descripcion', 'nt-vencimiento', 'nt-monto', 'nt-cliente-buscar', 'nt-cliente-id', 'nt-frecuente-buscar'].forEach(
    (id) => (document.getElementById(id).value = '')
  );
  document.getElementById('nt-vencimiento').min = hoyISO();
  document.getElementById('nt-vencimiento').max = sumarAnios(hoyISO(), 5);
  document.getElementById('nt-cliente-resultados').classList.add('hidden');
  document.getElementById('nt-frecuente-resultados').classList.add('hidden');

  document.getElementById('nt-tipo').value = 'otro';
  document.getElementById('nt-clasificacion').value = 'otro';
  document.getElementById('nt-banco').value = '';
  document.getElementById('nt-monto-operacion').value = '';
  categoriaElegidaId = null;
  actualizarCamposDeTipo();

  // La asignación individual solo la elige la gerente; las declaraciones
  // se preparan en equipo.
  document.getElementById('nt-wrap-usuario').classList.toggle('hidden', !esGerente);

  const selectUsuario = document.getElementById('nt-usuario');

  try {
    const [clientes, usuarios, categorias, cuentas, clientesDeclaraciones] = await Promise.all([
      api.listarClientes(),
      esGerente ? api.listarUsuarios() : Promise.resolve([]),
      api.listarCategoriasTarea(true),
      api.listarCuentas(true),
      api.listarClientesDeclaraciones(),
    ]);

    clientesCacheNuevaTarea = clientes;
    clientesDeclaracionesCache = clientesDeclaraciones;
    categoriasFrecuentesCache = categorias;

    // Los retiros y depósitos son en un banco (la Caja no cuenta como tal).
    document.getElementById('nt-banco').innerHTML =
      '<option value="">Elige el banco...</option>' +
      cuentas.filter((c) => c.tipo === 'banco').map((c) => `<option value="${c.id}">${escaparHtml(c.nombre)}</option>`).join('');

    // Las tareas son trabajo operativo: solo se le pueden asignar a un
    // Trabajador, nunca al Gerente ni al Administrador (el backend también
    // lo valida, esto solo evita que aparezcan como opción en el selector).
    const usuariosActivos = usuarios.filter((u) => u.activo && u.rol && u.rol.codigo === 'trabajador');
    selectUsuario.innerHTML =
      '<option value="">Selecciona un trabajador...</option>' +
      usuariosActivos.map((u) => `<option value="${u.id}">${escaparHtml(u.nombre)}</option>`).join('');

    modal.classList.remove('hidden');
  } catch (error) {
    mostrarError('No se pudieron cargar clientes/usuarios: ' + error.message, 'mensaje-error');
  }
}

/**
 * Según el tipo de tarea, el formulario pide cosas distintas: un retiro o un
 * depósito exigen el banco y el monto de la operación (y no llevan el "monto"
 * de cobro al cliente); una declaración es tributaria; un retiro/depósito, bancario.
 */
function clientesParaTipoTarea() {
  return document.getElementById('nt-tipo').value === 'declaracion' ? clientesDeclaracionesCache : clientesCacheNuevaTarea;
}

function actualizarCamposDeTipo() {
  const tipo = document.getElementById('nt-tipo').value;
  const esBancaria = tipo === 'retiro' || tipo === 'deposito';
  document.getElementById('nt-wrap-usuario').classList.toggle('hidden', !esGerente || tipo === 'declaracion');
  document.getElementById('nt-wrap-banco').classList.toggle('hidden', !esBancaria);
  if (tipo === 'declaracion') document.getElementById('nt-clasificacion').value = 'tributario';
  if (esBancaria) document.getElementById('nt-clasificacion').value = 'bancario';

  // En un retiro/depósito el "Monto de la operación" (arriba) es la plata
  // del cliente; este otro monto es el cobro aparte por el servicio
  // (ej. $0.50 por hacer el retiro), que va a la Caja cuando se registre
  // como recibido.
  document.getElementById('nt-label-monto').textContent = 'Cobro extra (opcional)';

  // Un retiro, un depósito u otra tarea pueden quedar sin cliente (alguien
  // que llega a hacer una operación suelta); una declaración siempre es de
  // un cliente real.
  document.getElementById('nt-label-cliente').textContent = tipo === 'declaracion' ? 'Cliente' : 'Cliente (opcional)';
  const clienteId = document.getElementById('nt-cliente-id').value;
  if (clienteId && !clientesParaTipoTarea().some((cliente) => String(cliente.id) === clienteId)) {
    document.getElementById('nt-cliente-id').value = '';
    document.getElementById('nt-cliente-buscar').value = '';
  }
  document.getElementById('nt-cliente-resultados').classList.add('hidden');
}

async function crearTarea() {
  const errorEl = document.getElementById('modal-error');
  errorEl.classList.add('hidden');

  const titulo = document.getElementById('nt-titulo').value.trim();
  const clienteId = document.getElementById('nt-cliente-id').value;
  const usuarioId = document.getElementById('nt-usuario').value;
  const descripcion = document.getElementById('nt-descripcion').value.trim();
  const vencimiento = document.getElementById('nt-vencimiento').value;
  const monto = document.getElementById('nt-monto').value;

  const tipo = document.getElementById('nt-tipo').value;
  // Un retiro, un depósito u otra tarea pueden quedar sin cliente; una
  // declaración siempre necesita uno (el backend también lo exige).
  const clienteObligatorio = tipo === 'declaracion';

  const necesitaAsignada = esGerente && !clienteObligatorio;
  // El atributo min no impide teclear una fecha pasada.
  if (vencimiento && vencimiento < hoyISO()) {
    errorEl.textContent = 'La fecha de vencimiento no puede ser anterior a hoy.';
    errorEl.classList.remove('hidden');
    return;
  }
  // badInput: fecha a medio escribir o inexistente; sin esto la tarea se crearía sin vencimiento.
  if (document.getElementById('nt-vencimiento').validity.badInput || vencimiento > sumarAnios(hoyISO(), 5)) {
    errorEl.textContent = 'Revisa la fecha de vencimiento: está incompleta o supera los 5 años.';
    errorEl.classList.remove('hidden');
    return;
  }
  if (!titulo || (clienteObligatorio && !clienteId) || (necesitaAsignada && !usuarioId)) {
    errorEl.textContent = necesitaAsignada
      ? `Título${clienteObligatorio ? ', cliente' : ''} y trabajador asignado son obligatorios.`
      : `Título${clienteObligatorio ? ' y cliente' : ''} son obligatorios.`;
    errorEl.classList.remove('hidden');
    return;
  }

  const esBancaria = tipo === 'retiro' || tipo === 'deposito';
  const bancoId = document.getElementById('nt-banco').value;
  const montoOperacion = parseFloat(document.getElementById('nt-monto-operacion').value);
  if (esBancaria && (!bancoId || !(montoOperacion > 0))) {
    errorEl.textContent = `Un ${tipo === 'retiro' ? 'retiro' : 'depósito'} necesita el banco y el monto de la operación.`;
    errorEl.classList.remove('hidden');
    return;
  }

  const errorMonto = (esBancaria && errorDeMonto(document.getElementById('nt-monto-operacion'), 'Monto de la operación'))
    || errorDeMonto(document.getElementById('nt-monto'), 'Cobro extra');
  if (errorMonto) {
    errorEl.textContent = errorMonto;
    errorEl.classList.remove('hidden');
    return;
  }

  const datos = {
    titulo,
    cliente_id: clienteId ? parseInt(clienteId, 10) : null,
    // La declaración no pide dueña: la referencia interna la decide el backend.
    usuario_asignado_id: esGerente && tipo !== 'declaracion' ? parseInt(usuarioId, 10) : null,
    descripcion: descripcion || null,
    fecha_vencimiento: vencimiento || null,
    // En un retiro/depósito esto es el cobro aparte por el servicio, no el
    // monto de la operación (ese es monto_operacion, más abajo).
    monto: monto ? parseFloat(monto) : null,
    tipo,
    clasificacion: document.getElementById('nt-clasificacion').value,
    categoria_id: categoriaElegidaId,
    cuenta_id: esBancaria ? parseInt(bancoId, 10) : null,
    monto_operacion: esBancaria ? montoOperacion : null,
  };

  const boton = document.getElementById('nt-guardar');
  boton.disabled = true;
  boton.textContent = 'Creando...';

  try {
    await api.crearTarea(datos);
    document.getElementById('modal-nueva-tarea').classList.add('hidden');
    await cargarTareas();
  } catch (error) {
    errorEl.textContent = 'No se pudo crear la tarea: ' + error.message;
    errorEl.classList.remove('hidden');
  } finally {
    boton.disabled = false;
    boton.textContent = 'Crear tarea';
  }
}

