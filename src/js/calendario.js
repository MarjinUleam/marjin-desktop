let vencimientosCache = [];
let esGerente = false;
let puedeCrearDeclaracion = false;
let creandoDeclaracion = false;
let soloProximos = false;
let filtroClienteId = null;
let cargaCalendario = 0;
let ajustarMesInicial = true;

// Vencimientos visibles agrupados por fecha ISO ("YYYY-MM-DD") — se llena en
// cada pintarGrillaMes() y lo usa el modal de detalle de día (abrirModalDia)
// para no tener que volver a filtrar vencimientosCache al hacer clic.
let eventosPorDiaCache = {};

// Mes que se está mostrando en la grilla (siempre normalizado al día 1).
let mesVisible = new Date();
mesVisible.setDate(1);
mesVisible.setHours(0, 0, 0, 0);

const ETIQUETAS_TIPO = {
  iva_mensual: 'IVA / Retenciones mensual',
  iva_semestral: 'IVA semestral',
  renta_anual: 'Impuesto a la Renta anual',
};

// Estilo visual (color + ícono) de cada tipo de declaración, reutilizado por
// las píldoras de la grilla y su leyenda.
const ESTILO_TIPO = {
  iva_mensual: { pill: 'bg-primary-fixed text-on-primary-fixed border-primary-fixed-dim', icono: 'receipt_long', etiquetaCorta: 'IVA mensual' },
  iva_semestral: { pill: 'bg-secondary-fixed text-on-secondary-fixed border-secondary-fixed-dim', icono: 'request_quote', etiquetaCorta: 'IVA semestral' },
  renta_anual: { pill: 'bg-tertiary-fixed text-on-tertiary-fixed border-tertiary-fixed-dim', icono: 'account_balance', etiquetaCorta: 'Renta anual' },
};
const ESTILO_TIPO_DEFECTO = { pill: 'bg-surface-container-high text-on-surface-variant border-outline-variant', icono: 'event', etiquetaCorta: 'Otro' };
const ESTILO_COMPLETADA = 'bg-secondary-container text-on-secondary-container border-secondary';
const ESTADOS_TAREA = {
  pendiente: { etiqueta: 'Pendiente', icono: 'schedule' },
  en_proceso: { etiqueta: 'En proceso', icono: 'pending' },
  requisitos_listos: { etiqueta: 'Por presentar', icono: 'fact_check' },
  completada: { etiqueta: 'Completada', icono: 'check_circle' },
  cancelada: { etiqueta: 'Cancelada', icono: 'cancel' },
};

function estadoDelEvento(v) {
  return ESTADOS_TAREA[v.tarea_estado] || (v.tarea_id
    ? { etiqueta: 'Tarea iniciada', icono: 'assignment' }
    : { etiqueta: 'Sin iniciar', icono: 'radio_button_unchecked' });
}

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;
  esGerente = usuario.rol === 'gerente';
  puedeCrearDeclaracion = ['gerente', 'trabajador'].includes(usuario.rol);
  document.addEventListener('click', (e) => {
    const boton = e.target.closest('[data-avances-calendario]');
    if (!boton) return;
    e.stopPropagation();
    const v = vencimientosCache.find(v => v.id === Number(boton.dataset.avancesCalendario));
    if (v) window.electronAPI.navegar(`avances.html?cliente_id=${v.cliente_id}&anio=${v.periodo_anio}&mes=${v.periodo_mes || 12}`);
  }, true);

  const params = new URLSearchParams(window.location.search);
  filtroClienteId = params.get('cliente_id');
  document.getElementById('cal-mapa-clientes').addEventListener('click', () => {
    window.electronAPI.navegar(`mapa_clientes.html${filtroClienteId ? `?cliente_id=${encodeURIComponent(filtroClienteId)}` : ''}`);
  });
  const anioEnlace = Number(params.get('anio'));
  const mesEnlace = Number(params.get('mes'));
  if (Number.isInteger(anioEnlace) && anioEnlace >= 2000 && anioEnlace <= 2100 && Number.isInteger(mesEnlace) && mesEnlace >= 1 && mesEnlace <= 12) {
    mesVisible = new Date(anioEnlace, mesEnlace - 1, 1);
    ajustarMesInicial = false;
  }

  const anioActual = new Date().getFullYear();
  const opcionesAnio = [anioActual - 1, anioActual, anioActual + 1, anioActual + 2]
    .map((a) => `<option value="${a}">${a}</option>`)
    .join('');
  document.getElementById('filtro-anio').innerHTML = opcionesAnio;
  seleccionarAnioVisible();

  if (esGerente) {
    document.getElementById('acciones-gerente').classList.remove('hidden');
    document.getElementById('btn-generar').addEventListener('click', generarAnio);

  }

  document.getElementById('dia-cerrar').addEventListener('click', () => {
    document.getElementById('modal-dia').classList.add('hidden');
  });

  document.getElementById('input-buscar').addEventListener('input', () => {
    if (filtroClienteId) elegirMesConEventos(vencimientosFiltrados());
    renderizarCalendario();
  });
  document.getElementById('filtro-tipo').addEventListener('change', () => {
    if (filtroClienteId) elegirMesConEventos(vencimientosFiltrados());
    renderizarCalendario();
  });
  document.getElementById('filtro-anio').addEventListener('change', () => {
    const anio = Number(document.getElementById('filtro-anio').value);
    const hoy = new Date();
    mesVisible = new Date(anio, anio === hoy.getFullYear() ? hoy.getMonth() : 0, 1);
    if (filtroClienteId) elegirMesConEventos(vencimientosFiltrados().filter((v) => fechaDeAtencion(v).startsWith(`${anio}-`)));
    renderizarCalendario();
  });

  document.getElementById('cal-mes-anterior').addEventListener('click', () => cambiarMes(-1));
  document.getElementById('cal-mes-siguiente').addEventListener('click', () => cambiarMes(1));
  document.getElementById('cal-hoy').addEventListener('click', irAHoy);
  document.getElementById('cal-actualizar').addEventListener('click', cargarVencimientos);

  document.getElementById('filtro-proximos').addEventListener('click', () => {
    soloProximos = !soloProximos;
    const boton = document.getElementById('filtro-proximos');
    boton.classList.toggle('bg-primary', soloProximos);
    boton.classList.toggle('text-white', soloProximos);
    boton.classList.toggle('border', !soloProximos);
    boton.classList.toggle('border-outline-variant', !soloProximos);
    boton.classList.toggle('text-on-surface-variant', !soloProximos);
    document.getElementById('filtro-anio').disabled = soloProximos;
    boton.setAttribute('aria-pressed', String(soloProximos));
    if (soloProximos) elegirMesConEventos(vencimientosFiltrados());
    renderizarCalendario();
  });

  pintarLeyenda();

  await cargarVencimientos();
})();

async function cargarVencimientos() {
  const turno = ++cargaCalendario;
  document.getElementById('mensaje-error').classList.add('hidden');
  try {
    const filtros = {};
    if (filtroClienteId) filtros.cliente_id = filtroClienteId;
    // El año del endpoint es el PERÍODO FISCAL, no el año de atención.
    // Cargar las fechas autorizadas sin ese filtro conserva enero del período
    // anterior, declaraciones anuales y semestrales que pasan a otro año.
    const datos = await api.listarVencimientos(filtros);
    if (turno !== cargaCalendario) return;
    vencimientosCache = datos;
    for (const v of datos) agregarOpcionAnio(Number(fechaDeAtencion(v).slice(0, 4)));
    if (filtroClienteId && ajustarMesInicial) elegirMesConEventos(vencimientosFiltrados());
    ajustarMesInicial = false;
    if (filtroClienteId) document.getElementById('cal-titulo').textContent = datos[0]?.cliente_nombre ? `Agenda de ${datos[0].cliente_nombre}` : 'Agenda del cliente';
    renderizarCalendario();
  } catch (error) {
    if (turno === cargaCalendario) mostrarError('No se pudieron cargar los vencimientos: ' + error.message, 'mensaje-error');
  }
}

function cambiarMes(delta) {
  mesVisible = new Date(mesVisible.getFullYear(), mesVisible.getMonth() + delta, 1);
  renderizarCalendario();
}

function irAHoy() {
  mesVisible = new Date();
  mesVisible.setDate(1);
  mesVisible.setHours(0, 0, 0, 0);
  renderizarCalendario();
}

function agregarOpcionAnio(anio) {
  const select = document.getElementById('filtro-anio');
  if (!Number.isInteger(anio) || [...select.options].some((o) => o.value === String(anio))) return;
  const opcion = document.createElement('option'); opcion.value = String(anio); opcion.textContent = String(anio);
  select.add(opcion, [...select.options].find((o) => Number(o.value) > anio) || null);
}

function seleccionarAnioVisible() {
  agregarOpcionAnio(mesVisible.getFullYear());
  document.getElementById('filtro-anio').value = String(mesVisible.getFullYear());
}

const fechaDeAtencion = (v) => v.fecha_atencion || v.fecha_vencimiento;

function vencimientosFiltrados() {
  const texto = document.getElementById('input-buscar').value.trim().toLowerCase();
  const tipo = document.getElementById('filtro-tipo').value;
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const limite = new Date(hoy); limite.setDate(limite.getDate() + 15);
  const desdeIso = formatearClaveIso(hoy), hastaIso = formatearClaveIso(limite);
  return vencimientosCache.filter((v) => (!tipo || v.tipo_declaracion === tipo)
    && (v.cliente_nombre || '').toLowerCase().includes(texto)
    && (!soloProximos || (fechaDeAtencion(v) >= desdeIso && fechaDeAtencion(v) <= hastaIso)));
}

function elegirMesConEventos(fechas) {
  if (!fechas.length) return;
  const prefijoMes = `${mesVisible.getFullYear()}-${String(mesVisible.getMonth() + 1).padStart(2, '0')}-`;
  if (fechas.some((v) => fechaDeAtencion(v).startsWith(prefijoMes))) return;
  const ordenadas = fechas.map(fechaDeAtencion).sort();
  const hoyIso = formatearClaveIso(new Date());
  const cercana = ordenadas.find((fecha) => fecha >= hoyIso) || ordenadas.at(-1);
  mesVisible = new Date(`${cercana.slice(0, 7)}-01T00:00:00`);
}

function renderizarCalendario() {
  seleccionarAnioVisible();
  const filtrados = vencimientosFiltrados();
  const prefijo = `${mesVisible.getFullYear()}-${String(mesVisible.getMonth() + 1).padStart(2, '0')}-`;
  const delMes = filtrados.filter((v) => fechaDeAtencion(v).startsWith(prefijo));
  document.getElementById('contador-vencimientos').textContent = `${delMes.length} ${delMes.length === 1 ? 'atención' : 'atenciones'} · ${NOMBRES_MES[mesVisible.getMonth() + 1]} ${mesVisible.getFullYear()}`;
  const aviso = document.getElementById('cal-sin-fechas');
  aviso.classList.toggle('hidden', delMes.length > 0);
  aviso.textContent = filtroClienteId && !vencimientosCache.length
    ? 'Este cliente no tiene fechas tributarias registradas.'
    : soloProximos ? 'No hay fechas de atención en este mes dentro de los próximos 15 días.'
    : 'No hay fechas de atención en este mes con los filtros seleccionados.';

  pintarGrillaMes(filtrados);
}

function pintarLeyenda() {
  document.getElementById('cal-leyenda').innerHTML = Object.values(ESTILO_TIPO)
    .map((estilo) => `<span class="${estilo.pill} border px-2 py-1 rounded text-[11px] font-semibold">${estilo.etiquetaCorta}</span>`)
    .join('') + `<span class="${ESTILO_COMPLETADA} border px-2 py-1 rounded text-[11px] font-semibold inline-flex items-center gap-1"><span class="material-symbols-outlined text-sm" aria-hidden="true">check_circle</span>Completada</span>`;
}

function formatearClaveIso(fecha) {
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function pintarGrillaMes(filtrados) {
  const anio = mesVisible.getFullYear();
  const mes = mesVisible.getMonth(); // 0-indexado
  document.getElementById('cal-mes-titulo').textContent = `${NOMBRES_MES[mes + 1]} ${anio}`;

  const diaSemanaInicio = (new Date(anio, mes, 1).getDay() + 6) % 7; // 0 = lunes
  const diasEnMes = new Date(anio, mes + 1, 0).getDate();
  const totalCeldas = Math.ceil((diaSemanaInicio + diasEnMes) / 7) * 7;

  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);

  const porDia = {};
  filtrados.forEach((v) => {
    (porDia[v.fecha_atencion || v.fecha_vencimiento] ||= []).push(v);
  });
  eventosPorDiaCache = porDia;

  const celdas = [];
  for (let i = 0; i < totalCeldas; i++) {
    const fechaCelda = new Date(anio, mes, 1 - diaSemanaInicio + i);
    const enMesActual = fechaCelda.getMonth() === mes;
    const esHoy = fechaCelda.getTime() === hoy.getTime();
    const esFinDeSemana = i % 7 >= 5;
    const eventosDia = porDia[formatearClaveIso(fechaCelda)] || [];

    celdas.push(pintarCeldaDia(fechaCelda, enMesActual, esHoy, esFinDeSemana, eventosDia));
  }

  const grid = document.getElementById('cal-grid');
  grid.innerHTML = celdas.join('');

  // Los clics dentro de una píldora tienen su propia acción (ver/crear
  // tarea) y no deben además "burbujear" hasta el clic del día completo.
  grid.querySelectorAll('[data-ver-tarea]').forEach((el) => {
    el.addEventListener('click', (evento) => {
      evento.stopPropagation();
      window.electronAPI.navegar(`detalle_tarea.html?id=${el.dataset.verTarea}`);
    });
  });
  grid.querySelectorAll('[data-crear-tarea]').forEach((el) => {
    el.addEventListener('click', (evento) => {
      evento.stopPropagation();
      iniciarDeclaracion(el.dataset.crearTarea);
    });
  });
  grid.querySelectorAll('[data-dia]').forEach((el) => {
    el.addEventListener('click', () => abrirModalDia(el.dataset.dia));
  });
}

function pintarCeldaDia(fecha, enMesActual, esHoy, esFinDeSemana, eventos) {
  const clasesFondo = esFinDeSemana ? 'bg-surface-bright' : 'bg-surface-container-lowest';
  const clasesAnillo = esHoy ? 'ring-inset ring-2 ring-primary' : '';
  const clasesNumero = esHoy ? 'text-primary font-bold' : enMesActual ? 'text-on-surface' : 'text-on-surface-variant opacity-50';

  const pills = eventos.slice(0, 3).map(pintarPillEvento).join('');
  const masTexto =
    eventos.length > 3 ? `<span class="text-[10px] text-on-surface-variant px-1">+${eventos.length - 3} más</span>` : '';
  const completadas = eventos.filter((v) => v.tarea_estado === 'completada').length;

  // Solo un día CON vencimientos se puede "abrir" — un día vacío no tiene
  // nada que mostrar en el detalle, así que ni se le pone el cursor de clic.
  const clasesClic = eventos.length > 0 ? 'cursor-pointer hover:ring-1 hover:ring-primary' : '';
  const atributoDia = eventos.length > 0 ? `data-dia="${formatearClaveIso(fecha)}"` : '';

  return `
    <div class="${clasesFondo} ${clasesAnillo} ${clasesClic} p-1.5 min-h-[92px] flex flex-col gap-1 rounded-sm" ${atributoDia}>
      <div class="flex items-center justify-between gap-1">
        <span class="text-[10px] text-secondary" ${completadas ? '' : 'aria-hidden="true"'}>${completadas ? `${completadas} completada${completadas === 1 ? '' : 's'}` : ''}</span>
        <span class="text-xs ${clasesNumero}">${fecha.getDate()}</span>
      </div>
      ${pills}${masTexto}
    </div>`;
}

function pintarPillEvento(v) {
  const estilo = ESTILO_TIPO[v.tipo_declaracion] || ESTILO_TIPO_DEFECTO;
  const estado = estadoDelEvento(v);
  const clases = v.tarea_estado === 'completada' ? ESTILO_COMPLETADA : estilo.pill;
  const atributo = `data-avances-calendario="${v.id}"`;
  const nombre = escaparHtml(v.cliente_nombre || `Cliente #${v.cliente_id}`);
  return `<div class="${clases} border rounded px-1.5 py-0.5 text-[11px] cursor-pointer hover:shadow-sm" ${atributo} data-estado-tarea="${escaparHtml(v.tarea_estado || '')}" title="${nombre} · ${estilo.etiquetaCorta} · ${estado.etiqueta}">
    <div class="truncate font-semibold">${nombre}</div>
    <div class="flex items-center gap-1"><span class="material-symbols-outlined text-sm" aria-hidden="true">${estado.icono}</span><span>${estado.etiqueta}</span></div>
  </div>`;
}

function abrirModalDia(fechaIso) {
  const eventos = eventosPorDiaCache[fechaIso] || [];
  const fecha = new Date(fechaIso + 'T00:00:00');
  const tituloFecha = fecha.toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  document.getElementById('dia-titulo').textContent = tituloFecha.charAt(0).toUpperCase() + tituloFecha.slice(1);

  const contenedor = document.getElementById('dia-lista');
  if (eventos.length === 0) {
    contenedor.innerHTML = '<p class="text-sm text-on-surface-variant text-center py-6">No hay vencimientos este día.</p>';
  } else {
    contenedor.innerHTML = eventos.map(pintarItemDia).join('');

    contenedor.querySelectorAll('[data-ver-tarea]').forEach((el) => {
      el.addEventListener('click', () => window.electronAPI.navegar(`detalle_tarea.html?id=${el.dataset.verTarea}`));
    });
    contenedor.querySelectorAll('[data-crear-tarea]').forEach((el) => {
      el.addEventListener('click', () => {
        // Cierra este modal antes de abrir el de crear tarea: los dos usan
        // el mismo overlay a pantalla completa, uno encima del otro se ve roto.
        document.getElementById('modal-dia').classList.add('hidden');
        iniciarDeclaracion(el.dataset.crearTarea);
      });
    });
  }

  document.getElementById('modal-dia').classList.remove('hidden');
}

function pintarItemDia(v) {
  const estilo = ESTILO_TIPO[v.tipo_declaracion] || ESTILO_TIPO_DEFECTO;
  const estado = estadoDelEvento(v);
  const accion = v.tarea_id
    ? `<button class="text-secondary text-xs font-semibold hover:underline shrink-0" data-ver-tarea="${v.tarea_id}">Ver tarea</button>`
    : puedeCrearDeclaracion
      ? `<button class="text-primary text-xs font-semibold hover:underline shrink-0" data-crear-tarea="${v.id}">Iniciar declaración</button>`
      : '';

  return `
    <div class="flex items-center gap-3 p-3 rounded-lg border border-outline-variant bg-surface" data-estado-tarea="${escaparHtml(v.tarea_estado || '')}">
      <div class="w-9 h-9 rounded-full ${estilo.pill} border flex items-center justify-center shrink-0">
        <span class="material-symbols-outlined text-base">${estilo.icono}</span>
      </div>
      <div class="flex-1 min-w-0">
        <p class="text-sm font-medium truncate">${escaparHtml(v.cliente_nombre || `Cliente #${v.cliente_id}`)}</p>
        <p class="text-xs text-on-surface-variant">${estilo.etiquetaCorta} · Vence ${escaparHtml(v.fecha_vencimiento)}</p>
        <p class="text-xs inline-flex items-center gap-1 ${v.tarea_estado === 'completada' ? 'text-secondary font-semibold' : 'text-on-surface-variant'}"><span class="material-symbols-outlined text-sm" aria-hidden="true">${estado.icono}</span>${estado.etiqueta}</p>
      </div>
      <button class="text-primary text-xs font-semibold" data-avances-calendario="${v.id}">Ver avances</button>${accion}
    </div>`;
}

async function iniciarDeclaracion(vencimientoId) {
  if (creandoDeclaracion || !puedeCrearDeclaracion) return;
  creandoDeclaracion = true;
  const botones = [...document.querySelectorAll('[data-crear-tarea]')];
  botones.forEach((boton) => { boton.disabled = true; });
  try {
    const tarea = await api.crearTareaDesdeVencimiento(vencimientoId, null);
    document.getElementById('modal-dia').classList.add('hidden');
    window.electronAPI.navegar(`detalle_tarea.html?id=${tarea.id}`);
  } catch (error) {
    mostrarError('No se pudo iniciar la declaración: ' + error.message, 'mensaje-error');
  } finally {
    creandoDeclaracion = false;
    botones.forEach((boton) => { boton.disabled = false; });
  }
}

async function generarAnio() {
  // Reutiliza el selector de año de los filtros (ya no hay uno aparte junto
  // a este botón) — si está en "Todos los años" (valor vacío) o el filtro de
  // "Solo próximos 15 días" está activo, se usa el año que se está mostrando
  // en la grilla del calendario.
  const valorFiltro = document.getElementById('filtro-anio').value;
  const anio = valorFiltro && !soloProximos ? Number(valorFiltro) : mesVisible.getFullYear();
  const boton = document.getElementById('btn-generar');
  boton.disabled = true;
  boton.textContent = 'Generando...';

  try {
    const resultado = await api.generarVencimientos(anio, filtroClienteId ? Number(filtroClienteId) : null);
    mostrarOkCal(`Se generaron ${resultado.generados} fecha(s) nueva(s) para ${anio}.`);
    await cargarVencimientos();
  } catch (error) {
    mostrarError('No se pudo generar el calendario: ' + error.message, 'mensaje-error');
  } finally {
    boton.disabled = false;
    boton.innerHTML = '<span class="material-symbols-outlined text-lg">event_repeat</span> Generar/actualizar año';
  }
}

const NOMBRES_MES = {
  1: 'Enero', 2: 'Febrero', 3: 'Marzo', 4: 'Abril', 5: 'Mayo', 6: 'Junio',
  7: 'Julio', 8: 'Agosto', 9: 'Septiembre', 10: 'Octubre', 11: 'Noviembre', 12: 'Diciembre',
};

function mostrarOkCal(mensaje) {
  const el = document.getElementById('mensaje-ok');
  el.textContent = mensaje;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}
