const ETIQUETAS_REGIMEN = {
  por_confirmar: 'Por confirmar',
  general: 'General',
  rimpe_emprendedor: 'RIMPE Emprendedor',
  rimpe_negocio_popular: 'RIMPE Negocio Popular',
};
const ETIQUETAS_CONTRIBUYENTE = { sociedad: 'Sociedad', persona_natural: 'Persona natural' };
const SECCIONES_FICHA = {
  servicio: { titulo: 'Planificación y servicio', icono: 'event_available', grupo: 'cliente', gerente: true },
  antecedentes: { titulo: 'Antecedentes y observaciones', icono: 'sticky_note_2', grupo: 'cliente' },
  declaraciones: { titulo: 'Declaraciones', icono: 'fact_check', grupo: 'trabajo', actividad: true },
  tareas: { titulo: 'Otras tareas', icono: 'assignment', grupo: 'trabajo', actividad: true },
  cobros: { titulo: 'Cobros mensuales', icono: 'payments', grupo: 'dinero', gerente: true },
  pagos: { titulo: 'Pagos de tareas', icono: 'receipt_long', grupo: 'dinero', actividad: true },
  movimientos: { titulo: 'Movimientos de dinero', icono: 'account_balance_wallet', grupo: 'dinero', actividad: true },
};

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;

  const parametros = new URLSearchParams(window.location.search);
  const clienteId = parametros.get('id');
  const seccion = parametros.get('seccion') || '';
  const volver = document.getElementById('btn-volver');
  volver.title = seccion ? 'Volver a la ficha' : 'Volver a Clientes';
  volver.setAttribute('aria-label', volver.title);
  volver.addEventListener('click', () => window.electronAPI.navegar(seccion && clienteId
    ? `cliente_detalle.html?id=${encodeURIComponent(clienteId)}` : 'clientes.html'));
  if (!clienteId) return mostrarError('No se especificó ningún cliente.');

  try {
    if (seccion && !Object.hasOwn(SECCIONES_FICHA, seccion)) throw new Error('La sección no existe.');
    if (SECCIONES_FICHA[seccion]?.gerente && usuario.rol !== 'gerente') {
      throw new Error('Esta sección está disponible solo para la gerente.');
    }
    const cliente = await api.obtenerCliente(clienteId);
    pintarCliente(cliente);
    pintarNavegacionFicha(cliente.id, usuario, seccion);
    document.title = `${seccion ? SECCIONES_FICHA[seccion].titulo : 'Ficha'} · ${cliente.nombre_cliente} - Marjin`;
    if (seccion) {
      document.getElementById('titulo-header').textContent = SECCIONES_FICHA[seccion].titulo;
      document.getElementById('cl-datos-generales').classList.add('hidden');
      document.getElementById('cl-acciones').classList.add('hidden');
      document.getElementById('cl-resumen').classList.add('hidden');
      document.getElementById('cl-seccion').classList.remove('hidden');
      document.getElementById('contenido').classList.remove('hidden');
      if (SECCIONES_FICHA[seccion].actividad) await iniciarActividadCliente(cliente, seccion);
      else await iniciarGestionCliente(cliente, usuario, seccion);
      return;
    }
    // Un movimiento o un pago solo aparecen si la persona tiene acceso a ellos
    // (el backend filtra por rol), así que la ficha de una trabajadora muestra
    // únicamente lo que ella maneja.
    const [tareas, pagos] = await Promise.all([
      api.listarTareas(null, clienteId),
      api.listarPagos(),
    ]);
    pintarResumen(
      tareas,
      pagos.filter((p) => String(p.cliente_id) === String(clienteId))
    );
    document.getElementById('contenido').classList.remove('hidden');
  } catch (error) {
    mostrarError('No se pudo abrir la ficha: ' + error.message);
  }
})();

function pintarNavegacionFicha(clienteId, usuario, seleccionada) {
  const navegacion = document.getElementById('cl-navegacion');
  const visibles = Object.entries(SECCIONES_FICHA).filter(([, s]) => !s.gerente || usuario.rol === 'gerente');
  const enlace = ([clave, s], compacto = false) => {
      const activa = clave === seleccionada;
      return `<a href="cliente_detalle.html?id=${encodeURIComponent(clienteId)}&seccion=${clave}" data-seccion-ficha="${clave}" ${activa ? 'aria-current="page"' : ''}
        class="flex items-center gap-3 rounded-lg font-semibold text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${compacto ? 'p-3 text-on-surface hover:bg-surface-container-low' : `p-4 border ${activa ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container-lowest border-outline-variant text-on-surface hover:bg-surface-container-low hover:border-primary'}`}">
        <span class="material-symbols-outlined text-xl shrink-0" aria-hidden="true">${s.icono}</span>
        <span class="flex-1 min-w-0">${s.titulo}</span>
        <span class="material-symbols-outlined text-lg shrink-0" aria-hidden="true">chevron_right</span>
      </a>`;
  };
  if (seleccionada) {
    const grupo = SECCIONES_FICHA[seleccionada].grupo;
    const opciones = visibles.filter(([, s]) => s.grupo === grupo);
    navegacion.className = `grid grid-cols-1 gap-3 ${opciones.length === 3 ? 'md:grid-cols-3' : opciones.length === 2 ? 'md:grid-cols-2' : ''}`;
    navegacion.innerHTML = opciones.map(s => enlace(s)).join('');
  } else {
    navegacion.innerHTML = Object.entries({ cliente: 'Cliente', trabajo: 'Trabajo', dinero: 'Cobros y dinero' }).map(([grupo, titulo]) => `
      <section data-grupo-ficha="${grupo}" aria-labelledby="cl-grupo-${grupo}" class="bg-surface-container-lowest border border-outline-variant rounded-xl p-3">
        <h2 id="cl-grupo-${grupo}" class="px-3 pt-2 pb-3 text-xs font-semibold uppercase text-on-surface-variant">${titulo}</h2>
        <div class="space-y-1">${visibles.filter(([, s]) => s.grupo === grupo).map(s => enlace(s, true)).join('')}</div>
      </section>`).join('');
  }
  navegacion.querySelectorAll('a').forEach(enlace => enlace.addEventListener('click', evento => {
    evento.preventDefault();
    window.electronAPI.navegar(enlace.getAttribute('href'));
  }));
  document.querySelectorAll('[data-resumen-seccion]').forEach(boton => boton.addEventListener('click', () => {
    const filtro = boton.dataset.filtro ? `&estado=${boton.dataset.filtro}` : '';
    window.electronAPI.navegar(`cliente_detalle.html?id=${encodeURIComponent(clienteId)}&seccion=${boton.dataset.resumenSeccion}${filtro}`);
  }));
}

async function iniciarActividadCliente(cliente, seccion) {
  const contenedor = document.getElementById('cl-seccion');
  contenedor.append(document.getElementById(`cl-vista-${seccion}`).content.cloneNode(true));
  const filtros = {
    declaraciones: [['', 'Todas'], ['pendientes', 'Sin presentar'], ['presentadas', 'Presentadas'], ['canceladas', 'Canceladas']],
    tareas: [['', 'Todas'], ['activas', 'Abiertas'], ['pendiente', 'Pendientes'], ['en_proceso', 'En proceso'], ['completada', 'Completadas'], ['cancelada', 'Canceladas']],
    pagos: [['', 'Todos'], ['pendiente', 'Pendientes'], ['pagado', 'Pagados']],
    movimientos: [['', 'Todos'], ['ingreso', 'Ingresos'], ['egreso', 'Egresos'], ['anulados', 'Anulados']],
  };
  const barra = document.createElement('div');
  barra.className = 'px-5 pb-5 flex flex-wrap gap-3 items-end';
  barra.innerHTML = `<label class="flex-1 min-w-0 text-sm">Buscar<input id="cl-buscar-actividad" type="search" placeholder="Buscar en este listado" class="mt-1 w-full px-3 py-2 rounded-DEFAULT border border-outline-variant bg-surface-container-low text-sm"></label>
    <label class="text-sm">${seccion === 'movimientos' ? 'Movimiento' : 'Estado'}<select id="cl-estado-actividad" class="block mt-1 px-3 py-2 rounded-DEFAULT border border-outline-variant bg-surface-container-low text-sm">${filtros[seccion].map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
    <button id="cl-actualizar-actividad" type="button" class="px-3 py-2 text-sm font-semibold text-primary rounded-DEFAULT hover:bg-surface-container-low">Actualizar</button>`;
  contenedor.querySelector('h2').after(barra);
  const estado = document.createElement('p');
  estado.id = 'cl-estado-listado';
  estado.className = 'p-4 border-t border-outline-variant text-sm text-on-surface-variant';
  estado.setAttribute('role', 'status');
  contenedor.querySelector('section').append(estado);
  const buscar = document.getElementById('cl-buscar-actividad');
  const selector = document.getElementById('cl-estado-actividad');
  const actualizar = document.getElementById('cl-actualizar-actividad');
  const inicial = new URLSearchParams(window.location.search).get('estado');
  selector.value = filtros[seccion].some(([valor]) => valor === inicial) ? inicial : '';
  let registros = [];
  const normalizar = texto => String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const coincideEstado = r => {
    const valor = selector.value;
    if (!valor) return true;
    if (seccion === 'declaraciones') return valor === 'canceladas' ? r.estado === 'cancelada'
      : valor === 'presentadas' ? r.declarado : !r.declarado && r.estado !== 'cancelada';
    if (seccion === 'tareas') return valor === 'activas' ? estaAbierta(r) : r.estado === valor;
    if (seccion === 'pagos') return r.estado === valor;
    return valor === 'anulados' ? r.anulado : r.tipo === valor && !r.anulado;
  };
  const pintar = () => {
    const texto = normalizar(buscar.value);
    const filtrados = registros.filter(r => coincideEstado(r) && normalizar([
      r.titulo, r.tarea_titulo, r.usuario_asignado_nombre, r.cuenta_nombre, r.responsable_nombre,
      r.observacion, ETIQUETAS_CONCEPTO[r.concepto] || r.concepto,
    ].filter(Boolean).join(' ')).includes(texto));
    const vacio = registros.length && !filtrados.length ? 'No hay coincidencias con los filtros seleccionados.' : undefined;
    ({ declaraciones: pintarDeclaraciones, tareas: pintarOtrasTareas, pagos: pintarPagos, movimientos: pintarMovimientos })[seccion](filtrados, vacio);
    estado.textContent = `Mostrando ${filtrados.length} de ${registros.length}`;
  };
  async function cargar() {
    if (actualizar.disabled) return;
    actualizar.disabled = true;
    estado.textContent = 'Cargando…';
    try {
      const datos = seccion === 'pagos' ? await api.listarPagos()
        : seccion === 'movimientos' ? await api.listarMovimientos({ cliente_id: cliente.id })
        : await api.listarTareas(null, cliente.id);
      registros = datos.filter(r => String(r.cliente_id) === String(cliente.id));
      if (seccion === 'declaraciones') registros = registros.filter(t => t.tipo === 'declaracion');
      if (seccion === 'tareas') registros = registros.filter(t => t.tipo !== 'declaracion');
      pintar();
    } catch (error) {
      estado.textContent = 'No se pudo cargar el listado: ' + error.message;
    } finally {
      actualizar.disabled = false;
    }
  }
  buscar.addEventListener('input', pintar);
  selector.addEventListener('change', pintar);
  actualizar.addEventListener('click', cargar);
  await cargar();
}

const estaAbierta = (t) => t.estado !== 'completada' && t.estado !== 'cancelada';

function irADetalleDeTarea(tabla) {
  tabla.querySelectorAll('[data-tarea]').forEach((fila) => {
    const abrir = () => window.electronAPI.navegar(`detalle_tarea.html?id=${fila.dataset.tarea}`);
    fila.tabIndex = 0;
    fila.setAttribute('role', 'link');
    fila.addEventListener('click', abrir);
    fila.addEventListener('keydown', evento => {
      if (evento.key === 'Enter' || evento.key === ' ') { evento.preventDefault(); abrir(); }
    });
  });
}

function filaVacia(columnas, texto) {
  return `<tr><td colspan="${columnas}" class="p-4 text-center text-on-surface-variant">${texto}</td></tr>`;
}

function pintarCliente(c) {
  document.getElementById('titulo-header').textContent = c.nombre_cliente;
  document.getElementById('cl-nombre').textContent = c.nombre_cliente;
  const esRuc = c.ruc_cedula.length === 13;
  document.getElementById('cl-tipo-doc').textContent = esRuc ? 'RUC' : 'Cédula';
  document.getElementById('cl-documento').textContent = c.ruc_cedula;
  document.getElementById('btn-copiar-documento').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(c.ruc_cedula);
      const aviso = document.getElementById('cl-copiado');
      aviso.classList.remove('hidden');
      setTimeout(() => aviso.classList.add('hidden'), 1500);
    } catch (_) {
      // Sin permiso del portapapeles: el número igual está a la vista para copiarlo a mano.
    }
  });

  document.getElementById('celda-medio').classList.toggle('hidden', !c.medio_declaracion);
  document.getElementById('cl-medio').textContent = etiquetaMedioDeclaracion(c.medio_declaracion);
  // Menos contenido de entrada: lo que no aplica no se pinta con un guion,
  // directamente no se muestra (igual que wrap-requisitos/wrap-declarada en
  // el detalle de tarea).
  document.getElementById('celda-regimen').classList.toggle('hidden', !esRuc);
  document.getElementById('cl-regimen').textContent = ETIQUETAS_REGIMEN[c.regimen_tributario] || '—';
  document.getElementById('celda-contribuyente').classList.toggle('hidden', !esRuc);
  document.getElementById('cl-contribuyente').textContent = ETIQUETAS_CONTRIBUYENTE[c.tipo_contribuyente] || '—';
  document.getElementById('cl-responsable').textContent = c.equipo_responsable ? 'Todo el equipo' : c.responsable_nombre || `Usuario #${c.usuario_responsable_id}`;
  document.getElementById('cl-telefono').textContent = c.telefono || '—';
  document.getElementById('cl-email').textContent = c.email || '—';
  document.getElementById('cl-desde').textContent = formatearFecha(c.fecha_registro);

  // El calendario SRI solo existe para quien tiene RUC.
  document.getElementById('cl-acciones').innerHTML = esRuc
    ? '<button id="btn-calendario" type="button" class="border border-outline-variant text-on-surface px-3 py-2 rounded-DEFAULT text-sm font-semibold flex items-center gap-1 hover:bg-surface-container-low"><span class="material-symbols-outlined text-lg">event_note</span> Calendario SRI</button>'
    : '';
  const botonCalendario = document.getElementById('btn-calendario');
  if (botonCalendario) botonCalendario.addEventListener('click', () => window.electronAPI.navegar(`calendario.html?cliente_id=${c.id}`));
}

function pintarResumen(tareas, pagos) {
  document.getElementById('kpi-abiertas').textContent = tareas.filter(t => t.tipo !== 'declaracion' && estaAbierta(t)).length;
  document.getElementById('kpi-sin-declarar').textContent = tareas.filter((t) => t.tipo === 'declaracion' && !t.declarado && estaAbierta(t)).length;

  const recibido = pagos.reduce((suma, p) => suma + Number(p.total_recibido || 0), 0);
  const porCobrar = pagos
    .filter((p) => p.estado !== 'pagado')
    .reduce((suma, p) => suma + Math.max(Number(p.monto) - Number(p.total_recibido || 0), 0), 0);
  document.getElementById('kpi-recibido').textContent = formatearMonto(recibido);
  document.getElementById('kpi-por-cobrar').textContent = formatearMonto(porCobrar);
}

/** Vence: en rojo si ya pasó y la tarea sigue abierta (la fecha viene sin hora, se compara como texto local). */
function celdaVence(t) {
  if (!t.fecha_vencimiento) return '<span class="text-on-surface-variant">Sin fecha</span>';
  const vencida = estaAbierta(t) && t.fecha_vencimiento < hoyISO();
  return `<span class="${vencida ? 'text-error font-medium' : ''}">${formatearFecha(t.fecha_vencimiento)}${vencida ? ' (vencida)' : ''}</span>`;
}

function pintarDeclaraciones(declaraciones, vacio = 'Este cliente todavía no tiene declaraciones.') {
  document.getElementById('contador-declaraciones').textContent = `(${declaraciones.length})`;
  const tbody = document.getElementById('tabla-declaraciones');
  if (declaraciones.length === 0) {
    tbody.innerHTML = filaVacia(4, vacio);
    return;
  }
  // Las más recientes primero.
  const ordenadas = [...declaraciones].sort((a, b) => (b.fecha_vencimiento || '').localeCompare(a.fecha_vencimiento || ''));
  tbody.innerHTML = ordenadas
    .map(
      (t) => `
    <tr class="hover:bg-surface-container-low cursor-pointer" data-tarea="${t.id}">
      <td class="p-3 font-medium">${escaparHtml(t.titulo)}</td>
      <td class="p-3">${celdaVence(t)}</td>
      <td class="p-3">${badgeEstado(t.estado)}</td>
      <td class="p-3">
        ${badgeDeclaracion(t)}
        ${t.declarado ? `<div class="text-xs text-on-surface-variant mt-1">${escaparHtml(t.declarado_por_nombre || '')} · ${formatearFechaHora(t.declarado_en)}</div>` : ''}
      </td>
    </tr>`
    )
    .join('');
  irADetalleDeTarea(tbody);
}

function pintarOtrasTareas(tareas, vacio = 'No hay otras tareas para este cliente.') {
  document.getElementById('contador-otras').textContent = `(${tareas.length})`;
  const tbody = document.getElementById('tabla-otras');
  if (tareas.length === 0) {
    tbody.innerHTML = filaVacia(4, vacio);
    return;
  }
  const ordenadas = [...tareas].sort((a, b) => (b.fecha_vencimiento || '').localeCompare(a.fecha_vencimiento || ''));
  tbody.innerHTML = ordenadas
    .map(
      (t) => `
    <tr class="hover:bg-surface-container-low cursor-pointer" data-tarea="${t.id}">
      <td class="p-3 font-medium">
        <div class="flex items-center gap-2"><span>${escaparHtml(t.titulo)}</span></div>
        <div class="mt-1 flex flex-wrap items-center gap-1">${badgeClasificacion(t)}${badgeOperacion(t)}</div>
      </td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(t.usuario_asignado_nombre || '—')}</td>
      <td class="p-3">${badgeEstado(t.estado)}</td>
      <td class="p-3">${celdaVence(t)}</td>
    </tr>`
    )
    .join('');
  irADetalleDeTarea(tbody);
}

function pintarPagos(pagos, vacio = 'Este cliente no tiene pagos registrados.') {
  document.getElementById('contador-pagos').textContent = `(${pagos.length})`;
  const tbody = document.getElementById('tabla-pagos');
  if (pagos.length === 0) {
    tbody.innerHTML = filaVacia(4, vacio);
    return;
  }
  tbody.innerHTML = pagos
    .map((p) => {
      const esPagado = p.estado === 'pagado';
      const recibos = (p.recibos || [])
        .map((r) => `<div class="text-xs text-on-surface-variant">${escaparHtml(r.responsable_nombre || '')} · ${formatearMonto(r.monto)}</div>`)
        .join('');
      return `
    <tr class="hover:bg-surface-container-low cursor-pointer" data-tarea="${p.tarea_id}">
      <td class="p-3 font-medium">${escaparHtml(p.tarea_titulo || `Tarea #${p.tarea_id}`)}</td>
      <td class="p-3 font-semibold">${formatearMonto(p.monto)}</td>
      <td class="p-3"><div class="font-semibold">${formatearMonto(p.total_recibido)}</div>${recibos}</td>
      <td class="p-3"><span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${esPagado ? 'bg-secondary-container text-on-secondary-container' : 'bg-error-container text-on-error-container'}">${esPagado ? 'Pagado' : 'Pendiente'}</span></td>
    </tr>`;
    })
    .join('');
  irADetalleDeTarea(tbody);
}

function pintarMovimientos(movimientos, vacio = 'No hay movimientos de dinero de este cliente.') {
  document.getElementById('contador-movimientos').textContent = `(${movimientos.length})`;
  const tbody = document.getElementById('tabla-movimientos');
  if (movimientos.length === 0) {
    tbody.innerHTML = filaVacia(5, vacio);
    return;
  }
  const ordenados = [...movimientos].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || b.id - a.id);
  tbody.innerHTML = ordenados
    .map((m) => {
      const esIngreso = m.tipo === 'ingreso';
      return `
    <tr class="${m.anulado ? 'opacity-60' : ''}">
      <td class="p-3 whitespace-nowrap ${m.anulado ? 'line-through' : ''}">${formatearFecha(m.fecha)}</td>
      <td class="p-3">${escaparHtml(m.cuenta_nombre || '')}</td>
      <td class="p-3">${escaparHtml(ETIQUETAS_CONCEPTO[m.concepto] || m.concepto)}${m.anulado ? ' <span class="text-xs text-error">(anulado)</span>' : ''}</td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(m.responsable_nombre || '')}</td>
      <td class="p-3 text-right font-semibold ${esIngreso ? 'text-secondary' : 'text-error'} ${m.anulado ? 'line-through' : ''}">${esIngreso ? '+' : '−'}${formatearMonto(m.monto)}</td>
    </tr>`;
    })
    .join('');
}
