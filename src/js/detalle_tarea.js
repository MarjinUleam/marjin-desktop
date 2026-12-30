let tareaId = null;
let tareaActual = null;
// Movimientos de dinero de esta tarea (retiros/depósitos): sirven para avisar si se completa sin registrarlos.
let movimientosTarea = [];
let accesoDineroTarea = false;
// Qué hace el botón "Confirmar" del modal de acción abierto (ver abrirModalAccion).
let alConfirmarModal = null;

const ICONO_HISTORIAL = {
  creada: 'add_circle',
  editada: 'edit',
  estado: 'sync_alt',
  requisitos_listos: 'fact_check',
  declarada: 'verified',
  reasignada: 'swap_horiz',
};

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;
  window.usuarioActual = usuario;

  const params = new URLSearchParams(window.location.search);
  tareaId = params.get('id');

  if (!tareaId) {
    mostrarErrorPagina('No se especificó ninguna tarea.');
    return;
  }

  document.getElementById('btn-volver').addEventListener('click', () => {
    window.electronAPI.navegar('tareas.html');
  });

  document.getElementById('ma-cancelar').addEventListener('click', cerrarModalAccion);
  document.getElementById('ma-confirmar').addEventListener('click', confirmarModalAccion);
  document.getElementById('btn-comentar').addEventListener('click', enviarComentario);
  document.getElementById('input-documento').addEventListener('change', subirDocumento);
  document.getElementById('btn-abrir-avances').addEventListener('click', () => {
    if (!tareaActual) return;
    const params = new URLSearchParams({ buscar: tareaActual.cliente_documento || '' });
    if (tareaActual.periodo_anio && tareaActual.periodo_mes) {
      params.set('anio', tareaActual.periodo_anio);
      params.set('mes', tareaActual.periodo_mes);
    }
    window.electronAPI.navegar(`avances.html?${params}`);
  });

  await cargarTodo();
})();

async function cargarTodo() {
  try {
    const [tarea, comentarios, documentos, historial] = await Promise.all([
      api.obtenerTarea(tareaId), api.listarComentarios(tareaId),
      api.listarDocumentos(tareaId), api.historialTarea(tareaId),
    ]);
    accesoDineroTarea = puede(window.usuarioActual, 'confirmar_pagos') || tarea.usuario_asignado_id === window.usuarioActual.id;
    let movimientos = [];
    if (accesoDineroTarea) {
      [movimientos] = await Promise.all([
        api.listarMovimientos({ tarea_id: tareaId }).catch((error) => {
          if (error.status === 403) accesoDineroTarea = false;
          else mostrarErrorPagina('No se pudieron cargar los movimientos: ' + error.message);
          return [];
        }),
        cargarPago(),
      ]);
    } else {
      document.getElementById('contenido-pago').replaceChildren();
      document.getElementById('card-pago').classList.add('hidden');
    }

    movimientosTarea = movimientos;
    pintarTarea(tarea);
    pintarOperacion(tarea, movimientos);
    pintarComentarios(comentarios);
    pintarDocumentos(documentos);
    pintarHistorial(historial);
  } catch (error) {
    mostrarErrorPagina('No se pudo cargar la tarea: ' + error.message);
  }
}

/**
 * Una sola línea con lo que antes era una grilla de tarjetitas (asignado,
 * fechas, requisitos, declarada): menos caja y menos mayúsculas, misma
 * información, separada por "·" como en el resto de la app.
 */
function pintarMeta(tarea, yaVencida) {
  const partes = [];
  partes.push(tarea.tipo === 'declaracion' ? participacionTarea(tarea) : `Asignada a <span class="font-medium text-on-surface">${participacionTarea(tarea)}</span>`);
  partes.push(`${tarea.tipo === 'declaracion' ? 'Creada' : 'Asignada'} el ${formatearFecha(tarea.fecha_asignacion)}`);
  const venceTexto = tarea.fecha_vencimiento ? formatearFecha(tarea.fecha_vencimiento) : 'Sin fecha de vencimiento';
  partes.push(`<span class="${yaVencida ? 'text-error font-semibold' : ''}">Vence ${venceTexto}</span>`);
  if (tarea.requisitos_completos_en) {
    partes.push(
      `Requisitos listos ${formatearFechaHora(tarea.requisitos_completos_en)}${tarea.requisitos_completos_por_nombre ? ` · ${escaparHtml(tarea.requisitos_completos_por_nombre)}` : ''}`
    );
  }
  if (tarea.declarado) {
    const medio = etiquetaMedioDeclaracion(tarea.medio_declaracion);
    partes.push(
      `Declarada ${formatearFechaHora(tarea.declarado_en)}${tarea.declarado_por_nombre ? ` · ${escaparHtml(tarea.declarado_por_nombre)}` : ''}${medio ? ` · ${escaparHtml(medio)}` : ''}`
    );
  }
  document.getElementById('meta-tarea').innerHTML = partes.join(' <span class="opacity-50">·</span> ');
}

function pintarTarea(tarea) {
  document.getElementById('titulo-header').textContent = tarea.titulo;
  document.getElementById('titulo-tarea').textContent = tarea.titulo;
  // El nombre lleva a la ficha del cliente, salvo que la trabajadora no sea su responsable (no la podría abrir)
  // o que la tarea no tenga cliente (un retiro/depósito/otro suelto, sin facturarle a nadie).
  const nombreCliente = escaparHtml(tarea.cliente_nombre || (tarea.cliente_id ? `#${tarea.cliente_id}` : 'Sin cliente'));
  const puedeVerFicha =
    tarea.cliente_id &&
    window.usuarioActual &&
    (window.usuarioActual.rol === 'gerente' || tarea.cliente_equipo_responsable || tarea.cliente_responsable_id === window.usuarioActual.id);
  document.getElementById('subtitulo-tarea').innerHTML =
    `Cliente: ${puedeVerFicha ? `<span id="link-cliente" class="text-primary cursor-pointer hover:underline">${nombreCliente}</span>` : nombreCliente}` +
    (tarea.cliente_documento ? ` · ${escaparHtml(tarea.cliente_documento)}` : '');
  const enlaceCliente = document.getElementById('link-cliente');
  if (enlaceCliente) enlaceCliente.addEventListener('click', () => window.electronAPI.navegar(`cliente_detalle.html?id=${tarea.cliente_id}`));
  const elDescripcion = document.getElementById('descripcion-tarea');
  elDescripcion.textContent = tarea.descripcion || '';
  elDescripcion.classList.toggle('hidden', !tarea.descripcion);

  // Solo se pinta de rojo si de verdad sigue pendiente y ya pasó la fecha —
  // antes se pintaba siempre de rojo sin importar el estado, así que una
  // tarea completada A TIEMPO se veía "vencida" apenas pasaba esa fecha.
  let yaVencida = false;
  if (tarea.fecha_vencimiento && tarea.estado !== 'completada') {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    yaVencida = new Date(tarea.fecha_vencimiento + 'T00:00:00') < hoy;
  }

  tareaActual = tarea;

  pintarMeta(tarea, yaVencida);

  const badge = document.getElementById('badge-estado');
  badge.className = `inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${CLASES_ESTADO[tarea.estado] || ''}`;
  badge.textContent = ETIQUETAS_ESTADO[tarea.estado] || tarea.estado;
  document.getElementById('badges-extra').innerHTML = badgeClasificacion(tarea) + badgeOperacion(tarea) + badgeDeclaracion(tarea);

  // Un retiro o depósito no es un cobro: si no tiene un pago, la tarjeta de "estado de pago" no aplica.
  const sinPago = document.getElementById('contenido-pago').dataset.sinPago === '1';
  document.getElementById('card-pago').classList.toggle('hidden', !accesoDineroTarea || (Boolean(ETIQUETAS_TIPO_OPERACION[tarea.tipo]) && sinPago));

  pintarAcciones(tarea);

  // Trámites chicos (una tarea frecuente marcada así, ej. "Retiro" a $0.50)
  // no necesitan la tarjeta de documentos adjuntos.
  document.getElementById('card-documentos').classList.toggle('hidden', tarea.categoria_requiere_documentos === false);

  pintarChecklist(tarea);
}

function pintarChecklist(tarea) {
  document.getElementById('card-checklist').classList.toggle('hidden', tarea.tipo !== 'declaracion');
  const notas = [
    ['Facturas', tarea.paso_facturas_descargadas], ['Compras', tarea.paso_compras_subidas],
    ['Ventas', tarea.paso_ventas_registradas], ['Retenciones', tarea.paso_retenciones],
  ].filter(([, valor]) => valor);
  document.getElementById('cl-notas-anteriores').classList.toggle('hidden', !notas.length);
  document.getElementById('cl-notas-texto').innerHTML = notas.map(([etiqueta, valor]) =>
    `<p class="whitespace-pre-wrap"><span class="font-semibold">${etiqueta}:</span> ${escaparHtml(valor)}</p>`
  ).join('');
}

function pintarComentarios(comentarios) {
  document.getElementById('contador-comentarios').textContent = `(${comentarios.length})`;
  const contenedor = document.getElementById('lista-comentarios');
  if (comentarios.length === 0) {
    contenedor.innerHTML = '<p class="text-sm text-on-surface-variant">Aún no hay comentarios.</p>';
    return;
  }
  contenedor.innerHTML = comentarios
    .map((c) => {
      const nombre = c.usuario_nombre || `Usuario #${c.usuario_id}`;
      const iniciales = nombre.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
      return `
    <div class="flex gap-3">
      <div class="w-8 h-8 rounded-full bg-primary-container flex items-center justify-center font-bold text-on-primary text-xs shrink-0">${iniciales}</div>
      <div>
        <p class="text-sm"><span class="font-semibold">${escaparHtml(nombre)}</span> <span class="text-xs text-on-surface-variant">${formatearFechaHora(c.fecha)}</span></p>
        <p class="text-sm text-on-surface-variant mt-0.5">${escaparHtml(c.comentario)}</p>
      </div>
    </div>`;
    })
    .join('');
}

function pintarDocumentos(documentos) {
  document.getElementById('contador-documentos').textContent = `(${documentos.length})`;
  const contenedor = document.getElementById('lista-documentos');
  if (documentos.length === 0) {
    contenedor.innerHTML = '<div class="p-4 text-sm text-on-surface-variant">No hay documentos adjuntos todavía.</div>';
    return;
  }
  const usuario = window.usuarioActual;
  contenedor.innerHTML = documentos
    .map((d) => {
      // Solo quien lo subió o el Gerente puede borrarlo (misma regla que el backend).
      const puedeBorrar = usuario && (usuario.rol === 'gerente' || d.usuario_id === usuario.id);
      return `
    <div class="flex items-center justify-between p-4">
      <div class="flex items-center gap-3">
        <span class="material-symbols-outlined text-primary">description</span>
        <div><p class="text-sm font-medium">${escaparHtml(d.nombre_original || 'archivo')}</p><p class="text-xs text-on-surface-variant">Subido por usuario #${d.usuario_id} · ${formatearFechaHora(d.fecha_subida)}</p></div>
      </div>
      <div class="flex items-center gap-3 shrink-0">
        <button type="button" class="text-primary text-xs font-semibold hover:underline disabled:opacity-50" data-ver-documento="${d.id}">Ver</button>
        ${puedeBorrar ? `<button class="text-error text-xs font-semibold hover:underline" data-borrar-documento="${d.id}">Borrar</button>` : ''}
      </div>
    </div>`;
    })
    .join('');

  contenedor.querySelectorAll('[data-borrar-documento]').forEach((boton) => {
    boton.addEventListener('click', () => eliminarDocumento(boton.dataset.borrarDocumento));
  });
  contenedor.querySelectorAll('[data-ver-documento]').forEach((boton) => {
    boton.addEventListener('click', () => abrirDocumento(boton.dataset.verDocumento, boton));
  });
}

async function abrirDocumento(documentoId, boton) {
  if (boton.disabled) return;
  boton.disabled = true;
  try {
    // Renovar la firma al pulsar: la pantalla puede llevar abierta más de
    // diez minutos y el acceso debe comprobarse nuevamente en la API.
    const documentos = await api.listarDocumentos(tareaId);
    const documento = documentos.find((d) => String(d.id) === String(documentoId));
    if (!documento?.archivo_url) throw new Error('El documento ya no está disponible.');
    const baseUrl = await obtenerApiBaseUrl();
    const url = new URL(documento.archivo_url, baseUrl);
    if (url.origin !== new URL(baseUrl).origin || !url.pathname.startsWith('/uploads/documentos/') || !url.searchParams.get('token')) {
      throw new Error('El enlace del documento no es válido.');
    }
    await window.electronAPI.abrirExterno(url.href);
  } catch (error) {
    mostrarErrorPagina('No se pudo abrir el documento: ' + error.message);
  } finally {
    boton.disabled = false;
  }
}

async function eliminarDocumento(documentoId) {
  if (!confirmar('¿Eliminar este documento? Esta acción no se puede deshacer.')) return;
  try {
    await api.eliminarDocumento(tareaId, documentoId);
    const documentos = await api.listarDocumentos(tareaId);
    pintarDocumentos(documentos);
  } catch (error) {
    mostrarErrorPagina('No se pudo eliminar el documento: ' + error.message);
  }
}

async function cargarPago() {
  const contenedor = document.getElementById('contenido-pago');
  try {
    const pago = await api.obtenerPagoDeTarea(tareaId);
    const esPagado = pago.estado === 'pagado';
    const puedeConfirmar = puede(window.usuarioActual, 'confirmar_pagos');
    const comprobantes = pago.comprobantes || [];
    const tieneComprobantes = comprobantes.length > 0;

    const listaComprobantesHtml = tieneComprobantes
      ? comprobantes
          .map(
            (c, i) => `
        <div class="flex items-center justify-between text-sm py-1">
          <span class="text-on-surface-variant">Comprobante ${i + 1} · ${formatearFechaHora(c.fecha_subida)}</span>
          <button class="text-primary font-semibold hover:underline" data-ver-comprobante="${escaparHtml(c.archivo_url)}">Ver</button>
        </div>`
          )
          .join('')
      : '<p class="text-xs text-on-surface-variant">Sin comprobantes adjuntos.</p>';

    // La gerente confirma tanto pagos físicos como pagos con adjunto digital.
    let botonHtml;
    if (esPagado) {
      botonHtml = `<button class="w-full bg-surface-container-low text-on-surface-variant cursor-not-allowed py-2 rounded-DEFAULT text-sm font-semibold" disabled>Ya está pagado</button>`;
    } else if (puedeConfirmar) {
      botonHtml = `<button id="btn-marcar-pago" class="w-full bg-secondary text-white hover:opacity-90 py-2 rounded-DEFAULT text-sm font-semibold">Marcar como pagado</button>`;
    } else {
      botonHtml = '<p class="text-xs text-center text-on-surface-variant">Pendiente de confirmación de la gerente.</p>';
    }

    contenedor.dataset.sinPago = '';
    const recibos = pago.recibos || [];
    const recibidoHtml = `
      <div class="border-t border-outline-variant pt-2 space-y-1">
        <div class="flex items-center justify-between text-sm">
          <span class="text-on-surface-variant">Recibido</span>
          <span class="font-semibold">${formatearMonto(pago.total_recibido)} <span class="font-normal text-on-surface-variant">de ${formatearMonto(pago.monto)}</span></span>
        </div>
        ${
          recibos.length === 0
            ? '<p class="text-xs text-on-surface-variant">Nadie ha registrado dinero recibido todavía.</p>'
            : recibos
                .map(
                  (r) => `
        <div class="flex items-center justify-between text-xs text-on-surface-variant">
          <span>${escaparHtml(r.responsable_nombre || '')} · ${escaparHtml(r.cuenta_nombre || '')} · ${formatearFecha(r.fecha)}</span>
          <span class="font-medium text-on-surface">${formatearMonto(r.monto)}</span>
        </div>`
                )
                .join('')
        }
        ${Number(pago.total_recibido || 0) < Number(pago.monto) ? `<button id="btn-registrar-recibo" type="button" class="w-full mt-1 border border-outline-variant text-on-surface py-2 rounded-DEFAULT text-sm font-medium flex items-center justify-center gap-1 hover:bg-surface-container-low">
          <span class="material-symbols-outlined text-lg">payments</span> Registrar dinero recibido
        </button>` : ''}
      </div>`;

    contenedor.innerHTML = `
      <div class="flex items-center justify-between">
        <span class="text-sm text-on-surface-variant">Monto</span>
        <span class="font-bold text-lg">$${Number(pago.monto).toFixed(2)}</span>
      </div>
      <div class="flex items-center justify-between">
        <span class="text-sm text-on-surface-variant">Estado</span>
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${esPagado ? 'bg-secondary-container text-on-secondary-container' : 'bg-error-container text-on-error-container'}">${pago.estado}</span>
      </div>
      ${recibidoHtml}
      <div class="border-t border-outline-variant pt-2 space-y-1">
        ${listaComprobantesHtml}
      </div>
      ${botonHtml}
      <label class="w-full border border-outline-variant text-on-surface py-2 rounded-DEFAULT text-sm font-medium flex items-center justify-center gap-1 hover:bg-surface-container-low cursor-pointer">
        <span class="material-symbols-outlined text-lg">attach_file</span> Adjuntar comprobante (opcional)
        <input id="input-comprobante" type="file" accept="image/*,.pdf" class="hidden" data-pago-id="${pago.id}"/>
      </label>
    `;

    if (puedeConfirmar && !esPagado) {
      document.getElementById('btn-marcar-pago').addEventListener('click', () => marcarPago(pago.id));
    }
    document.getElementById('input-comprobante').addEventListener('change', subirComprobante);
    document.getElementById('btn-registrar-recibo')?.addEventListener('click', () => registrarRecibo(pago));
    contenedor.querySelectorAll('[data-ver-comprobante]').forEach((boton) => {
      boton.addEventListener('click', () => abrirComprobante(boton.dataset.verComprobante));
    });
  } catch (error) {
    if (error.status === 403) {
      accesoDineroTarea = false;
      contenedor.replaceChildren();
      document.getElementById('card-pago').classList.add('hidden');
      return;
    }
    if (error.status !== 404) {
      contenedor.innerHTML = `<p class="text-sm text-error">${escaparHtml(error.message)}</p>`;
      return;
    }
    // Solo un servicio adicional genera este cobro independiente;
    // las mensualidades del cliente se registran en Honorarios.
    contenedor.dataset.sinPago = '1';
    contenedor.innerHTML = `
      <p class="text-sm text-on-surface-variant">Sin cobro extra registrado.</p>
      <input id="input-monto-pago" type="number" step="0.01" min="0.01" placeholder="Importe del servicio extra"
             class="w-full px-3 py-2 bg-surface-container-low border border-outline-variant rounded-DEFAULT text-sm"/>
      <div id="msg-crear-pago" class="hidden text-xs text-error"></div>
      <button id="btn-registrar-pago" class="w-full bg-primary text-white py-2 rounded-DEFAULT text-sm font-semibold hover:opacity-90">
        Registrar cobro extra
      </button>
    `;
    document.getElementById('btn-registrar-pago').addEventListener('click', registrarPago);
  }
}

async function registrarPago() {
  const input = document.getElementById('input-monto-pago');
  const monto = parseFloat(input.value);
  const msg = document.getElementById('msg-crear-pago');

  const errorMonto = errorDeMonto(input, 'Importe', { obligatorio: true });
  if (errorMonto) {
    msg.textContent = errorMonto;
    msg.classList.remove('hidden');
    return;
  }

  try {
    await api.crearPagoDeTarea(tareaId, monto);
    await cargarPago();
  } catch (error) {
    msg.textContent = 'No se pudo registrar: ' + error.message;
    msg.classList.remove('hidden');
  }
}

// --- Acciones de la tarea ---------------------------------------------------

function boton(id, icono, texto, clases) {
  return `<button id="${id}" type="button" class="${clases} px-3 py-2 rounded-DEFAULT text-sm font-semibold hover:opacity-90 flex items-center gap-1 whitespace-nowrap"><span class="material-symbols-outlined text-lg">${icono}</span>${texto}</button>`;
}

const CLASE_BOTON_PRIMARIO = 'bg-primary text-white';
const CLASE_BOTON_EXITO = 'bg-secondary text-white';
const CLASE_BOTON_SECUNDARIO = 'border border-outline-variant text-on-surface hover:bg-surface-container-low';

/**
 * Qué puede hacer quien mira la tarea según su rol y el punto en que va.
 * El backend valida lo mismo; aquí solo se evita ofrecer botones que fallarían.
 */
function pintarAcciones(tarea) {
  const usuario = window.usuarioActual;
  const contenedor = document.getElementById('acciones-tarea');
  const esGerente = usuario && usuario.rol === 'gerente';
  const abierta = tarea.estado !== 'completada' && tarea.estado !== 'cancelada';
  const esDeclaracion = tarea.tipo === 'declaracion';

  const botones = [];
  const acciones = [];

  if (!abierta) {
    contenedor.innerHTML = `<span class="text-sm text-on-surface-variant flex items-center gap-1"><span class="material-symbols-outlined text-lg">${tarea.estado === 'completada' ? 'check_circle' : 'cancel'}</span>${tarea.estado === 'completada' ? 'Tarea terminada' : 'Tarea cancelada'}</span>`;
    return;
  }

  if (tarea.estado === 'pendiente') {
    botones.push(boton('btn-empezar', 'play_arrow', 'Empezar', CLASE_BOTON_SECUNDARIO));
    acciones.push(['btn-empezar', empezarTarea]);
  }

  if (esDeclaracion) {
    if (tarea.estado !== 'requisitos_listos') {
      const porMes = ['iva_mensual', 'iva_semestral'].includes(tarea.tipo_declaracion_sri);
      botones.push(boton('btn-requisitos', 'fact_check', porMes ? 'Revisar preparación' : 'Requisitos listos', CLASE_BOTON_PRIMARIO));
      acciones.push(['btn-requisitos', porMes ? () => document.getElementById('btn-abrir-avances').click() : abrirModalRequisitos]);
    }
    if (puede(usuario, 'declarar')) {
      botones.push(boton('btn-declarar', 'verified', 'Declarar', CLASE_BOTON_EXITO));
      acciones.push(['btn-declarar', abrirModalDeclarar]);
    } else if (tarea.estado === 'requisitos_listos') {
      botones.push('<span class="text-sm text-on-surface-variant flex items-center gap-1"><span class="material-symbols-outlined text-lg">hourglass_top</span>Esperando a que el Gerente la declare</span>');
    }
  } else {
    botones.push(boton('btn-completar', 'check_circle', 'Marcar como completada', CLASE_BOTON_EXITO));
    acciones.push(['btn-completar', abrirModalCompletar]);
  }

  // Las declaraciones son del equipo; las demás tareas mantienen su asignación.
  const esSuya = usuario && tarea.usuario_asignado_id === usuario.id;
  if (!esDeclaracion && (esGerente || esSuya)) {
    botones.push(boton('btn-reasignar', 'swap_horiz', 'Reasignar', CLASE_BOTON_SECUNDARIO));
    acciones.push(['btn-reasignar', abrirModalReasignar]);
  }

  contenedor.innerHTML = botones.join('');
  acciones.forEach(([id, manejador]) => document.getElementById(id).addEventListener('click', manejador));
}

async function empezarTarea() {
  try {
    await api.cambiarEstadoTarea(tareaId, 'en_proceso');
    mostrarOk('La tarea quedó en proceso.');
    await cargarTodo();
  } catch (error) {
    mostrarErrorPagina('No se pudo cambiar el estado: ' + error.message);
  }
}

function abrirModalRequisitos() {
  abrirModalAccion({
    titulo: 'Requisitos listos',
    ayuda: 'Confirma que ya reuniste todo lo necesario para esta declaración. El Gerente recibirá un aviso para presentarla.',
    etiquetaTexto: 'Observación (opcional)',
    textoConfirmar: 'Dejar listos',
    alConfirmar: async ({ texto }) => {
      await api.marcarRequisitosListos(tareaId, texto || null);
      mostrarOk('Requisitos marcados como listos. El Gerente ya puede declarar.');
    },
  });
}

function abrirModalDeclarar() {
  abrirModalAccion({
    titulo: 'Declarar',
    ayuda: 'Registra que la declaración ya fue presentada. La tarea queda completada.',
    etiquetaSelect: 'Presentada en',
    selectLibre: true,
    valorSelect: etiquetaMedioDeclaracion(tareaActual.cliente_medio_declaracion),
    etiquetaTexto: 'Observación (opcional)',
    textoConfirmar: 'Declarar',
    alConfirmar: async ({ select, texto }) => {
      await api.declararTarea(tareaId, select.trim() || null, texto || null);
      mostrarOk('Declaración registrada. La tarea quedó completada.');
    },
  });
}

function abrirModalCompletar() {
  // En un retiro o depósito, lo que da trazabilidad es el movimiento de dinero: se avisa si falta.
  const sinMovimiento = ETIQUETAS_TIPO_OPERACION[tareaActual.tipo] && !movimientosTarea.some((m) => !m.anulado);
  if (sinMovimiento && !confirmar('Esta tarea todavía no tiene registrado el movimiento de dinero. ¿Completarla de todos modos?')) return;

  abrirModalAccion({
    titulo: 'Marcar como completada',
    etiquetaTexto: 'Observaciones de lo realizado (opcional)',
    textoConfirmar: 'Completar',
    alConfirmar: async ({ texto }) => {
      await api.completarTarea(tareaId, texto || null);
      mostrarOk('Tarea marcada como completada.');
    },
  });
}

// --- Dinero de la tarea -----------------------------------------------------

/** Tarjeta de un retiro o depósito: banco, monto y los movimientos que ya se registraron. */
function pintarOperacion(tarea, movimientos) {
  const tarjeta = document.getElementById('card-operacion');
  const esOperacion = accesoDineroTarea && Boolean(ETIQUETAS_TIPO_OPERACION[tarea.tipo]);
  tarjeta.classList.toggle('hidden', !esOperacion);
  if (!esOperacion) return;

  const nombre = ETIQUETAS_TIPO_OPERACION[tarea.tipo];
  document.getElementById('op-titulo').textContent = `${nombre} ${tarea.tipo === 'retiro' ? 'de' : 'en'} ${tarea.cuenta_nombre || 'un banco'}`;
  document.getElementById('op-resumen').textContent = `Monto de la operación: ${formatearMonto(tarea.monto_operacion)}`;
  // El movimiento del retiro/depósito puede haber quedado registrado solo (tarea
  // frecuente con requiere_confirmar_movimiento=false) o a mano antes; en ambos
  // casos ya existe un movimiento con ese mismo concepto y no hay que dejar que
  // se registre otra vez (duplicaría el dinero). Si se anula, el botón reaparece.
  const yaRegistrado = movimientos.some((m) => m.concepto === tarea.tipo && !m.anulado);
  document.getElementById('btn-registrar-movimiento').onclick = registrarMovimientoDeOperacion;
  document.getElementById('btn-registrar-movimiento').classList.toggle('hidden', tarea.estado === 'cancelada' || yaRegistrado);

  const lista = document.getElementById('op-movimientos');
  if (movimientos.length === 0) {
    lista.innerHTML = '<p class="p-4 text-sm text-on-surface-variant">Todavía no se ha registrado el movimiento de dinero de esta operación.</p>';
    return;
  }
  lista.innerHTML = movimientos
    .map((m) => {
      const esIngreso = m.tipo === 'ingreso';
      return `
    <div class="flex items-center justify-between gap-3 p-4 text-sm ${m.anulado ? 'opacity-60' : ''}">
      <div class="min-w-0">
        <p class="font-medium ${m.anulado ? 'line-through' : ''}">${escaparHtml(ETIQUETAS_CONCEPTO[m.concepto] || m.concepto)} · ${escaparHtml(m.cuenta_nombre || '')}${m.anulado ? ' <span class="text-xs text-error">(anulado)</span>' : ''}</p>
        <p class="text-xs text-on-surface-variant">${escaparHtml(m.responsable_nombre || '')} · ${formatearFecha(m.fecha)}${m.observacion ? ` · ${escaparHtml(m.observacion)}` : ''}</p>
      </div>
      <span class="font-semibold shrink-0 ${esIngreso ? 'text-secondary' : 'text-error'} ${m.anulado ? 'line-through' : ''}">${esIngreso ? '+' : '−'}${formatearMonto(m.monto)}</span>
    </div>`;
    })
    .join('');
}

/**
 * La gestoría hace de ventanilla de sus bancos. En un DEPÓSITO el cliente deja
 * efectivo: entra a la Caja y baja el saldo del banco (banco -> Caja). En un
 * RETIRO se le entrega efectivo: sale de la Caja y sube el saldo del banco
 * (Caja -> banco). Se abre el registro ya armado con el banco y el monto de la
 * tarea, y quien lo maneja puede ajustarlo.
 */
async function registrarMovimientoDeOperacion() {
  let cuentas;
  try {
    cuentas = await api.listarCuentas(true);
  } catch (error) {
    mostrarErrorPagina('No se pudieron cargar las cuentas: ' + error.message);
    return;
  }
  const caja = cuentas.find((c) => c.tipo === 'caja');
  const esRetiro = tareaActual.tipo === 'retiro';
  const registrado = await abrirModalMovimiento({
    modo: esRetiro ? 'retiro' : 'deposito',
    fijarModo: true,
    tareaId: tareaActual.id,
    monto: tareaActual.monto_operacion,
    cuentaId: tareaActual.cuenta_id,
    origenId: esRetiro ? caja && caja.id : tareaActual.cuenta_id,
    destinoId: esRetiro ? tareaActual.cuenta_id : caja && caja.id,
    titulo: esRetiro ? 'Registrar el retiro' : 'Registrar el depósito',
    ayuda: esRetiro
      ? 'Se entregó efectivo al cliente: sale de la Caja y sube el saldo del banco.'
      : 'El cliente dejó efectivo: entra a la Caja y baja el saldo del banco.',
  });
  if (registrado) {
    mostrarOk('Movimiento registrado.');
    await cargarTodo();
  }
}

async function registrarRecibo(pago) {
  const pendiente = Number(pago.monto) - Number(pago.total_recibido || 0);
  if (pendiente <= 0) return;
  const registrado = await abrirModalMovimiento({
    pagoId: pago.id,
    monto: pendiente > 0 ? pendiente : null,
    titulo: 'Dinero recibido por este pago',
    ayuda: 'Anota cuánto se recibió, quién lo recibió y en qué cuenta quedó (la Caja si fue efectivo).',
  });
  if (registrado) {
    mostrarOk('Dinero recibido registrado.');
    await cargarPago();
  }
}

async function abrirModalReasignar() {
  let trabajadores;
  try {
    trabajadores = await api.listarTrabajadoresParaReasignar();
  } catch (error) {
    mostrarErrorPagina('No se pudo cargar la lista de trabajadores: ' + error.message);
    return;
  }
  const candidatas = trabajadores.filter((t) => t.id !== tareaActual.usuario_asignado_id);
  if (candidatas.length === 0) {
    mostrarErrorPagina('No hay otra persona a quien reasignar la tarea.');
    return;
  }

  abrirModalAccion({
    titulo: 'Reasignar tarea',
    ayuda: `Hoy la tiene ${tareaActual.usuario_asignado_nombre || `#${tareaActual.usuario_asignado_id}`}. Queda en el historial con el motivo.`,
    etiquetaSelect: 'Pasar a',
    opciones: candidatas.map((t) => ({ valor: String(t.id), etiqueta: t.nombre })),
    etiquetaTexto: 'Motivo (obligatorio)',
    textoObligatorio: 'Escribe el motivo de la reasignación.',
    textoConfirmar: 'Reasignar',
    alConfirmar: async ({ select, texto }) => {
      await api.reasignarTarea(tareaId, parseInt(select, 10), texto);
      mostrarOk('Tarea reasignada.');
    },
  });
}

// --- Modal genérico de acción ----------------------------------------------

/**
 * Un solo modal para las acciones que piden confirmar con una observación
 * (y a veces una opción): se configura por llamada. `alConfirmar({select,
 * texto})` hace el pedido al servidor; si lanza, el error se muestra en el
 * propio modal y este sigue abierto, y si termina bien se cierra y se recarga
 * la pantalla.
 */
function abrirModalAccion({
  titulo,
  ayuda = '',
  etiquetaSelect = null,
  opciones = [],
  valorSelect = null,
  selectLibre = false,
  etiquetaTexto,
  textoObligatorio = null,
  textoConfirmar,
  alConfirmar,
}) {
  document.getElementById('ma-titulo').textContent = titulo;
  const elAyuda = document.getElementById('ma-ayuda');
  elAyuda.textContent = ayuda;
  elAyuda.classList.toggle('hidden', !ayuda);
  document.getElementById('ma-error').classList.add('hidden');

  const wrapSelect = document.getElementById('ma-wrap-select');
  wrapSelect.classList.toggle('hidden', !etiquetaSelect);
  if (etiquetaSelect) {
    document.getElementById('ma-label-select').textContent = etiquetaSelect;
    const anterior = document.getElementById('ma-select');
    const select = document.createElement(selectLibre ? 'input' : 'select');
    select.id = 'ma-select';
    select.className = anterior.className;
    if (selectLibre) {
      select.type = 'text'; select.maxLength = 150; select.placeholder = 'Opcional';
    } else {
      select.innerHTML = opciones.map((o) => `<option value="${escaparHtml(o.valor)}">${escaparHtml(o.etiqueta)}</option>`).join('');
    }
    anterior.replaceWith(select);
    if (valorSelect != null) select.value = valorSelect;
  }

  document.getElementById('ma-label-texto').textContent = etiquetaTexto;
  document.getElementById('ma-texto').value = '';
  document.getElementById('ma-confirmar').textContent = textoConfirmar;

  alConfirmarModal = async () => {
    const texto = document.getElementById('ma-texto').value.trim();
    if (textoObligatorio && texto.length < 3) {
      throw new Error(textoObligatorio);
    }
    await alConfirmar({ select: document.getElementById('ma-select').value, texto });
  };
  document.getElementById('modal-accion').classList.remove('hidden');
  document.getElementById(etiquetaSelect ? 'ma-select' : 'ma-texto').focus();
}

function cerrarModalAccion() {
  document.getElementById('modal-accion').classList.add('hidden');
  alConfirmarModal = null;
}

async function confirmarModalAccion() {
  if (!alConfirmarModal) return;
  const botonConfirmar = document.getElementById('ma-confirmar');
  botonConfirmar.disabled = true;
  try {
    await alConfirmarModal();
    cerrarModalAccion();
    await cargarTodo();
  } catch (error) {
    const elError = document.getElementById('ma-error');
    elError.textContent = error.message;
    elError.classList.remove('hidden');
  } finally {
    botonConfirmar.disabled = false;
  }
}

function pintarHistorial(historial) {
  document.getElementById('contador-historial').textContent = `(${historial.length})`;
  const lista = document.getElementById('lista-historial');
  if (historial.length === 0) {
    lista.innerHTML = '<li class="text-sm text-on-surface-variant">Sin movimientos registrados.</li>';
    return;
  }
  // Lo más reciente arriba: es lo que interesa al abrir la tarea.
  lista.innerHTML = [...historial]
    .reverse()
    .map(
      (h) => `
    <li class="flex gap-3">
      <div class="w-7 h-7 rounded-full bg-surface-container-high text-on-surface-variant flex items-center justify-center shrink-0">
        <span class="material-symbols-outlined" style="font-size:16px">${ICONO_HISTORIAL[h.accion] || 'history'}</span>
      </div>
      <div class="min-w-0">
        <p class="text-sm text-on-surface">${escaparHtml(h.detalle || h.accion)}</p>
        <p class="text-xs text-on-surface-variant mt-0.5">${escaparHtml(h.usuario_nombre || `Usuario #${h.usuario_id}`)} · ${formatearFechaHora(h.fecha)}</p>
      </div>
    </li>`
    )
    .join('');
}

async function enviarComentario() {
  const input = document.getElementById('input-comentario');
  const texto = input.value.trim();
  if (!texto) return;

  try {
    await api.agregarComentario(tareaId, texto);
    input.value = '';
    const [comentarios] = await Promise.all([api.listarComentarios(tareaId), refrescarParticipacionTarea()]);
    pintarComentarios(comentarios);
  } catch (error) {
    mostrarErrorPagina('No se pudo enviar el comentario: ' + error.message);
  }
}

async function subirDocumento(evento) {
  const archivo = evento.target.files[0];
  if (!archivo) return;
  try {
    await api.subirDocumento(tareaId, archivo);
    mostrarOk('Documento subido correctamente.');
    const [documentos] = await Promise.all([api.listarDocumentos(tareaId), refrescarParticipacionTarea()]);
    pintarDocumentos(documentos);
  } catch (error) {
    mostrarErrorPagina('No se pudo subir el documento: ' + error.message);
  }
  evento.target.value = '';
}

async function refrescarParticipacionTarea() {
  const tarea = await api.obtenerTarea(tareaId);
  accesoDineroTarea = accesoDineroTarea && (puede(window.usuarioActual, 'confirmar_pagos') || tarea.usuario_asignado_id === window.usuarioActual.id);
  if (!accesoDineroTarea) document.getElementById('contenido-pago').replaceChildren();
  pintarTarea(tarea);
}

async function marcarPago(pagoId) {
  try {
    await api.marcarPago(pagoId, 'pagado');
    mostrarOk('Pago registrado correctamente.');
    await cargarPago();
  } catch (error) {
    mostrarErrorPagina('No se pudo marcar el pago: ' + error.message);
  }
}

async function subirComprobante(evento) {
  const archivo = evento.target.files[0];
  const pagoId = evento.target.dataset.pagoId;
  if (!archivo) return;
  try {
    await api.subirComprobante(pagoId, archivo);
    mostrarOk('Comprobante subido correctamente.');
    await cargarPago(); // repinta la tarjeta completa: ya incluye un input limpio
  } catch (error) {
    mostrarErrorPagina('No se pudo subir el comprobante: ' + error.message);
    evento.target.value = '';
  }
}

async function abrirComprobante(rutaRelativa) {
  try {
    const baseUrl = await obtenerApiBaseUrl();
    await window.electronAPI.abrirExterno(`${baseUrl}${rutaRelativa}`);
  } catch (error) {
    mostrarErrorPagina('No se pudo abrir el comprobante: ' + error.message);
  }
}

function mostrarErrorPagina(mensaje) {
  const el = document.getElementById('mensaje-error');
  el.textContent = mensaje;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 5000);
}

function mostrarOk(mensaje) {
  const el = document.getElementById('mensaje-ok');
  el.textContent = mensaje;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}
