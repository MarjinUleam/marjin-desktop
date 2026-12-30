let esGerente = false;
let verSaldos = false;
let administraCuentas = false;
let puedeAnular = false;
let cuentasCache = [];
let movimientosCache = [];
let movimientoAAnular = null;
let cuentaEnEdicion = null;

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;
  esGerente = usuario.rol === 'gerente';

  administraCuentas = puede(usuario, 'cuentas');
  verSaldos = administraCuentas || puede(usuario, 'cuadre');
  puedeAnular = puede(usuario, 'confirmar_pagos');

  if (administraCuentas) {
    document.getElementById('btn-cuentas').classList.remove('hidden');
    document.getElementById('btn-cuentas').classList.add('flex');
  }
  if (verSaldos) document.getElementById('seccion-saldos').classList.remove('hidden');
  // El filtro por persona necesita la lista de usuarios, que es del Gerente.
  if (esGerente) document.getElementById('wrap-filtro-responsable').classList.remove('hidden');

  document.getElementById('btn-nuevo-movimiento').addEventListener('click', async () => {
    if (await abrirModalMovimiento({ titulo: 'Nuevo movimiento' })) {
      mostrarOkLocal('Movimiento registrado.');
      await cargarTodo();
    }
  });
  document.getElementById('btn-cuentas').addEventListener('click', abrirModalCuentas);
  document.getElementById('cu-cerrar').addEventListener('click', cerrarModalCuentas);
  document.getElementById('cu-depositar-banco').addEventListener('click', depositarCajaEnBanco);
  document.getElementById('cu-guardar').addEventListener('click', guardarCuenta);
  document.getElementById('cu-cancelar-edicion').addEventListener('click', salirDeEdicionDeCuenta);
  document.getElementById('an-cancelar').addEventListener('click', () => document.getElementById('modal-anular').classList.add('hidden'));
  document.getElementById('an-confirmar').addEventListener('click', confirmarAnulacion);

  enlazarRango(document.getElementById('filtro-desde'), document.getElementById('filtro-hasta'));
  ['filtro-cuenta', 'filtro-tipo', 'filtro-responsable', 'filtro-desde', 'filtro-hasta', 'filtro-anulados'].forEach((id) => {
    document.getElementById(id).addEventListener('change', cargarMovimientos);
  });
  document.getElementById('btn-limpiar-filtros').addEventListener('click', () => {
    ['filtro-cuenta', 'filtro-tipo', 'filtro-responsable', 'filtro-desde', 'filtro-hasta'].forEach((id) => (document.getElementById(id).value = ''));
    document.getElementById('filtro-anulados').checked = true;
    cargarMovimientos();
  });

  aplicarFiltrosDeLaDireccion();
  await cargarTodo();
})();

// dinero.html?cuenta=2&fecha=2026-12-24 (desde el cuadre diario).
function aplicarFiltrosDeLaDireccion() {
  const parametros = new URLSearchParams(window.location.search);
  const fecha = parametros.get('fecha');
  const cuenta = parametros.get('cuenta');
  if (fecha) {
    document.getElementById('filtro-desde').value = fecha;
    document.getElementById('filtro-hasta').value = fecha;
  }
  // La lista de cuentas aún no llegó: cargarCuentas conserva la opción elegida.
  if (cuenta && /^\d+$/.test(cuenta)) {
    const select = document.getElementById('filtro-cuenta');
    select.add(new Option('', cuenta));
    select.value = cuenta;
  }
}

async function cargarTodo() {
  try {
    await cargarCuentas();
    await cargarMovimientos();
  } catch (error) {
    mostrarError('No se pudo cargar el dinero: ' + error.message);
  }
}

async function cargarCuentas() {
  cuentasCache = await api.listarCuentas(false);

  const selectCuenta = document.getElementById('filtro-cuenta');
  const elegida = selectCuenta.value;
  selectCuenta.innerHTML =
    '<option value="">Todas</option>' + cuentasCache.map((c) => `<option value="${c.id}">${escaparHtml(c.nombre)}${c.activa ? '' : ' (desactivada)'}</option>`).join('');
  selectCuenta.value = elegida;

  if (verSaldos) pintarTarjetasDeCuentas();
  if (esGerente) await cargarFiltroResponsable();
}

async function cargarFiltroResponsable() {
  const select = document.getElementById('filtro-responsable');
  if (select.options.length > 1) return;
  try {
    const usuarios = await api.listarUsuarios();
    select.innerHTML =
      '<option value="">Todos</option>' +
      usuarios
        .filter((u) => u.rol && (u.rol.codigo === 'gerente' || u.rol.codigo === 'trabajador'))
        .map((u) => `<option value="${u.id}">${escaparHtml(u.nombre)}</option>`)
        .join('');
  } catch (_) {
    // El filtro por persona es una comodidad: sin él la pantalla sigue sirviendo.
  }
}

function pintarTarjetasDeCuentas() {
  const activas = cuentasCache.filter((c) => c.activa || Number(c.saldo) !== 0);
  const total = cuentasCache.filter((c) => c.activa).reduce((suma, c) => suma + Number(c.saldo || 0), 0);

  const tarjeta = (icono, nombre, saldo, inicial, cuentaId, atenuada) => `
    <button type="button" ${cuentaId ? `data-cuenta="${cuentaId}"` : ''} class="text-left bg-surface-container-lowest border border-outline-variant rounded-xl p-4 ${cuentaId ? 'hover:bg-surface-container-low cursor-pointer' : 'cursor-default'} ${atenuada ? 'opacity-60' : ''}">
      <div class="flex items-center gap-2 text-on-surface-variant mb-2">
        <span class="material-symbols-outlined text-lg">${icono}</span>
        <span class="text-xs font-semibold uppercase truncate">${escaparHtml(nombre)}</span>
      </div>
      <div class="text-xl font-bold ${saldo < 0 ? 'text-error' : ''}">${formatearMonto(saldo)}</div>
      ${inicial === null ? '<div class="text-[11px] text-on-surface-variant mt-1">Todo lo que hay</div>' : `<div class="text-[11px] text-on-surface-variant mt-1">Saldo inicial ${formatearMonto(inicial)}</div>`}
    </button>`;

  document.getElementById('tarjetas-cuentas').innerHTML =
    tarjeta('savings', 'Total', total, null, null, false) +
    activas.map((c) => tarjeta(c.tipo === 'caja' ? 'payments' : 'account_balance', c.nombre, Number(c.saldo || 0), Number(c.saldo_inicial || 0), c.id, !c.activa)).join('');

  document.querySelectorAll('#tarjetas-cuentas [data-cuenta]').forEach((boton) => {
    boton.addEventListener('click', () => {
      document.getElementById('filtro-cuenta').value = boton.dataset.cuenta;
      cargarMovimientos();
    });
  });
}

async function cargarMovimientos() {
  try {
    movimientosCache = await api.listarMovimientos({
      cuenta_id: document.getElementById('filtro-cuenta').value,
      tipo: document.getElementById('filtro-tipo').value,
      responsable_id: document.getElementById('filtro-responsable').value,
      desde: document.getElementById('filtro-desde').value,
      hasta: document.getElementById('filtro-hasta').value,
      incluir_anulados: document.getElementById('filtro-anulados').checked,
    });
    pintarMovimientos();
  } catch (error) {
    mostrarError('No se pudieron cargar los movimientos: ' + error.message);
  }
}

function detalleDeMovimiento(m) {
  const partes = [];
  if (m.cliente_nombre) {
    partes.push(`<span class="font-medium">${escaparHtml(m.cliente_nombre)}</span>${m.cliente_documento ? ` <span class="text-xs text-on-surface-variant">${escaparHtml(m.cliente_documento)}</span>` : ''}`);
  }
  if (m.tarea_titulo) {
    partes.push(`<span class="text-primary cursor-pointer hover:underline" data-ver-tarea="${m.tarea_id}">${escaparHtml(m.tarea_titulo)}</span>`);
  }
  if (m.observacion) partes.push(`<span class="text-on-surface-variant">${escaparHtml(m.observacion)}</span>`);
  return partes.length ? partes.join('<br>') : '<span class="text-on-surface-variant">—</span>';
}

function pintarMovimientos() {
  const tbody = document.getElementById('tabla-movimientos');
  const vigentes = movimientosCache.filter((m) => !m.anulado);
  const suma = (tipo) => vigentes.filter((m) => m.tipo === tipo).reduce((total, m) => total + Number(m.monto), 0);
  document.getElementById('total-ingresos').textContent = formatearMonto(suma('ingreso'));
  document.getElementById('total-egresos').textContent = formatearMonto(suma('egreso'));
  document.getElementById('contador-movimientos').textContent =
    movimientosCache.length >= 500 ? 'Mostrando los 500 movimientos más recientes: afina los filtros para ver otros.' : `${movimientosCache.length} movimiento(s).`;

  if (movimientosCache.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-on-surface-variant">No hay movimientos con estos filtros.</td></tr>';
    return;
  }

  tbody.innerHTML = movimientosCache
    .map((m) => {
      const esIngreso = m.tipo === 'ingreso';
      const monto = formatearMonto(m.monto);
      const esTransferencia = Boolean(m.grupo_transferencia);
      const insigniaAnulado = m.anulado
        ? `<span class="ml-1 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-error-container text-on-error-container" title="${escaparHtml(`${m.anulado_motivo || ''} — ${m.anulado_por_nombre || ''}`)}">Anulado</span>`
        : '';
      const accion =
        puedeAnular && !m.anulado
          ? `<button class="text-error text-xs font-semibold hover:underline" data-anular="${m.id}">Anular</button>`
          : '';
      return `
    <tr class="hover:bg-surface-container-low ${m.anulado ? 'opacity-60' : ''}">
      <td class="p-3 whitespace-nowrap ${m.anulado ? 'line-through' : ''}">${formatearFecha(m.fecha)}</td>
      <td class="p-3">${escaparHtml(m.cuenta_nombre || `#${m.cuenta_id}`)}</td>
      <td class="p-3 whitespace-nowrap">
        ${esTransferencia ? '<span class="material-symbols-outlined align-middle text-base text-on-surface-variant" title="Movimiento entre cuentas">swap_horiz</span> ' : ''}${escaparHtml(ETIQUETAS_CONCEPTO[m.concepto] || m.concepto)}${insigniaAnulado}
      </td>
      <td class="p-3">${detalleDeMovimiento(m)}</td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(m.responsable_nombre || '—')}</td>
      <td class="p-3 text-right font-semibold text-secondary ${m.anulado ? 'line-through' : ''}">${esIngreso ? monto : ''}</td>
      <td class="p-3 text-right font-semibold text-error ${m.anulado ? 'line-through' : ''}">${esIngreso ? '' : monto}</td>
      <td class="p-3 text-right">${accion}</td>
    </tr>`;
    })
    .join('');

  tbody.querySelectorAll('[data-ver-tarea]').forEach((el) => {
    el.addEventListener('click', () => window.electronAPI.navegar(`detalle_tarea.html?id=${el.dataset.verTarea}`));
  });
  tbody.querySelectorAll('[data-anular]').forEach((boton) => {
    boton.addEventListener('click', () => abrirModalAnular(parseInt(boton.dataset.anular, 10)));
  });
}

// --- Anular ---------------------------------------------------------------

function abrirModalAnular(movimientoId) {
  movimientoAAnular = movimientosCache.find((m) => m.id === movimientoId);
  if (!movimientoAAnular) return;
  const m = movimientoAAnular;
  document.getElementById('an-resumen').textContent =
    `${ETIQUETAS_CONCEPTO[m.concepto] || m.concepto} de ${formatearMonto(m.monto)} en ${m.cuenta_nombre} (${formatearFecha(m.fecha)})` +
    (m.grupo_transferencia ? '. Al ser un movimiento entre cuentas, se anulan los dos lados.' : '.');
  document.getElementById('an-motivo').value = '';
  document.getElementById('an-error').classList.add('hidden');
  document.getElementById('modal-anular').classList.remove('hidden');
  document.getElementById('an-motivo').focus();
}

async function confirmarAnulacion() {
  const motivo = document.getElementById('an-motivo').value.trim();
  const elError = document.getElementById('an-error');
  if (motivo.length < 3) {
    elError.textContent = 'Escribe el motivo de la anulación.';
    elError.classList.remove('hidden');
    return;
  }
  try {
    await api.anularMovimiento(movimientoAAnular.id, motivo);
    document.getElementById('modal-anular').classList.add('hidden');
    mostrarOkLocal('Movimiento anulado.');
    await cargarTodo();
  } catch (error) {
    elError.textContent = error.message;
    elError.classList.remove('hidden');
  }
}

// --- Cuentas (Gerente) ----------------------------------------------------

function abrirModalCuentas() {
  salirDeEdicionDeCuenta();
  pintarTablaDeCuentas();
  document.getElementById('modal-cuentas').classList.remove('hidden');
}

function cerrarModalCuentas() {
  document.getElementById('modal-cuentas').classList.add('hidden');
}

async function depositarCajaEnBanco() {
  if (!administraCuentas) return;
  const boton = document.getElementById('cu-depositar-banco');
  if (boton.disabled) return;
  boton.disabled = true;
  cerrarModalCuentas();
  try {
    if (await abrirModalMovimiento({ modo: 'deposito_caja', fijarModo: true, titulo: 'Caja a banco' })) {
      mostrarOkLocal('Depósito registrado.');
      await cargarTodo();
      pintarTablaDeCuentas();
    }
  } finally {
    document.getElementById('modal-cuentas').classList.remove('hidden');
    boton.disabled = false;
  }
}

function errorDeCuenta(mensaje) {
  const el = document.getElementById('cu-error');
  el.textContent = mensaje;
  el.classList.remove('hidden');
}

function pintarTablaDeCuentas() {
  const tbody = document.getElementById('cu-tabla');
  tbody.innerHTML = cuentasCache
    .map(
      (c) => `
    <tr class="${c.activa ? '' : 'opacity-60'}">
      <td class="p-2 font-medium">${escaparHtml(c.nombre)}${c.activa ? '' : ' <span class="text-xs text-on-surface-variant">(desactivada)</span>'}</td>
      <td class="p-2 text-on-surface-variant">${c.tipo === 'caja' ? 'Caja' : 'Banco'}</td>
      <td class="p-2 text-on-surface-variant">${escaparHtml(c.numero || '—')}</td>
      <td class="p-2 text-right">${formatearMonto(c.saldo_inicial)}</td>
      <td class="p-2 text-right whitespace-nowrap">
        <button class="text-primary text-xs font-semibold hover:underline mr-2" data-editar-cuenta="${c.id}">Editar</button>
        <button class="text-xs font-semibold hover:underline ${c.activa ? 'text-error' : 'text-secondary'}" data-alternar-cuenta="${c.id}">${c.activa ? 'Desactivar' : 'Activar'}</button>
      </td>
    </tr>`
    )
    .join('');

  tbody.querySelectorAll('[data-editar-cuenta]').forEach((boton) => {
    boton.addEventListener('click', () => entrarEnEdicionDeCuenta(parseInt(boton.dataset.editarCuenta, 10)));
  });
  tbody.querySelectorAll('[data-alternar-cuenta]').forEach((boton) => {
    boton.addEventListener('click', () => alternarCuenta(parseInt(boton.dataset.alternarCuenta, 10)));
  });
}

function entrarEnEdicionDeCuenta(id) {
  const cuenta = cuentasCache.find((c) => c.id === id);
  if (!cuenta) return;
  cuentaEnEdicion = cuenta;
  document.getElementById('cu-titulo-form').textContent = `Editar "${cuenta.nombre}"`;
  document.getElementById('cu-nombre').value = cuenta.nombre;
  document.getElementById('cu-tipo').value = cuenta.tipo;
  document.getElementById('cu-tipo').disabled = true; // el tipo no cambia: los movimientos ya lo dan por hecho
  document.getElementById('cu-numero').value = cuenta.numero || '';
  document.getElementById('cu-saldo').value = Number(cuenta.saldo_inicial || 0).toFixed(2);
  document.getElementById('cu-guardar').textContent = 'Guardar cambios';
  document.getElementById('cu-cancelar-edicion').classList.remove('hidden');
  document.getElementById('cu-error').classList.add('hidden');
}

function salirDeEdicionDeCuenta() {
  cuentaEnEdicion = null;
  document.getElementById('cu-titulo-form').textContent = 'Agregar una cuenta';
  ['cu-nombre', 'cu-numero', 'cu-saldo'].forEach((id) => (document.getElementById(id).value = ''));
  document.getElementById('cu-tipo').value = 'banco';
  document.getElementById('cu-tipo').disabled = false;
  document.getElementById('cu-guardar').textContent = 'Agregar cuenta';
  document.getElementById('cu-cancelar-edicion').classList.add('hidden');
  document.getElementById('cu-error').classList.add('hidden');
}

async function guardarCuenta() {
  const nombre = document.getElementById('cu-nombre').value.trim();
  if (!nombre) return errorDeCuenta('Escribe el nombre de la cuenta.');
  const saldoTexto = document.getElementById('cu-saldo').value;
  const saldo = saldoTexto === '' ? 0 : parseFloat(saldoTexto);
  const errorSaldo = errorDeMonto(document.getElementById('cu-saldo'), 'Saldo inicial');
  if (errorSaldo) return errorDeCuenta(errorSaldo);
  // Un banco puede estar sobregirado; en la caja solo hay efectivo.
  if (document.getElementById('cu-tipo').value === 'caja' && saldo < 0 && saldo !== Number(cuentaEnEdicion?.saldo_inicial)) {
    return errorDeCuenta('El saldo inicial de la caja no puede ser negativo.');
  }
  const numero = document.getElementById('cu-numero').value.trim() || null;

  try {
    if (cuentaEnEdicion) {
      await api.editarCuenta(cuentaEnEdicion.id, { nombre, numero, saldo_inicial: saldo });
    } else {
      await api.crearCuenta({ nombre, tipo: document.getElementById('cu-tipo').value, numero, saldo_inicial: saldo });
    }
    salirDeEdicionDeCuenta();
    await cargarCuentas();
    pintarTablaDeCuentas();
  } catch (error) {
    errorDeCuenta(error.message);
  }
}

async function alternarCuenta(id) {
  const cuenta = cuentasCache.find((c) => c.id === id);
  if (!cuenta) return;
  try {
    await api.editarCuenta(id, { activa: !cuenta.activa });
    await cargarCuentas();
    pintarTablaDeCuentas();
  } catch (error) {
    errorDeCuenta(error.message);
  }
}

function mostrarOkLocal(mensaje) {
  const el = document.getElementById('mensaje-ok');
  el.textContent = mensaje;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}
