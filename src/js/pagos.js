let pagosCache = [];
let filtroActual = '';
let puedeConfirmar = false;

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;
  puedeConfirmar = puede(usuario, 'confirmar_pagos');

  document.querySelectorAll('.filtro-pago').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filtro-pago').forEach((b) => {
        b.classList.remove('bg-primary', 'text-white');
        b.classList.add('border', 'border-outline-variant', 'text-on-surface-variant');
      });
      btn.classList.add('bg-primary', 'text-white');
      btn.classList.remove('border', 'border-outline-variant', 'text-on-surface-variant');
      filtroActual = btn.dataset.estado;
      renderizarTabla();
    });
  });

  const inputDesde = document.getElementById('filtro-fecha-desde');
  const inputHasta = document.getElementById('filtro-fecha-hasta');
  enlazarRango(inputDesde, inputHasta);
  inputDesde.addEventListener('change', renderizarTabla);
  inputHasta.addEventListener('change', renderizarTabla);

  document.getElementById('btn-limpiar-fecha').addEventListener('click', () => {
    inputDesde.value = '';
    inputHasta.value = '';
    renderizarTabla();
  });

  // El selector de mes arranca en el mes actual, listo para "Descargar mes"
  // sin que el usuario tenga que elegirlo la primera vez.
  document.getElementById('mes-descarga').value = hoyISO().slice(0, 7);

  document.getElementById('btn-exportar-pagos').addEventListener('click', async () => {
    try {
      await api.exportarPagosCSV(inputDesde.value, inputHasta.value);
    } catch (error) {
      mostrarError('No se pudo exportar: ' + error.message, 'mensaje-error');
    }
  });

  document.getElementById('btn-descargar-mes').addEventListener('click', async () => {
    const mes = document.getElementById('mes-descarga').value;
    if (!mes) {
      mostrarError('Elige un mes para descargar.', 'mensaje-error');
      return;
    }
    const [anio, numeroMes] = mes.split('-').map(Number);
    const fechaDesde = `${mes}-01`;
    const ultimoDia = new Date(anio, numeroMes, 0).getDate();
    const fechaHasta = `${mes}-${String(ultimoDia).padStart(2, '0')}`;
    try {
      await api.exportarPagosCSV(fechaDesde, fechaHasta);
    } catch (error) {
      mostrarError('No se pudo descargar el mes: ' + error.message, 'mensaje-error');
    }
  });

  await cargarPagos();
})();

async function cargarPagos() {
  try {
    pagosCache = await api.listarPagos();
    calcularKpis();
    renderizarTabla();
  } catch (error) {
    mostrarError('No se pudieron cargar los pagos: ' + error.message, 'mensaje-error');
  }
}

function calcularKpis() {
  const pendientes = pagosCache.filter((p) => p.estado === 'pendiente');
  const pagados = pagosCache.filter((p) => p.estado === 'pagado');

  const sumar = (lista) => lista.reduce((total, p) => total + Number(p.monto), 0);

  document.getElementById('kpi-pendiente').textContent = `$${sumar(pendientes).toFixed(2)}`;
  document.getElementById('kpi-pagado').textContent = `$${sumar(pagados).toFixed(2)}`;
  document.getElementById('kpi-total').textContent = pagosCache.length;
}

// Compara por fecha de calendario LOCAL (igual que formatearFecha, que
// también usa la zona horaria del equipo), no por el instante UTC exacto —
// así un pago hecho a las 23:50 no "se corre" al día siguiente al filtrar.
function fechaEnRango(fechaISO, desde, hasta) {
  if (!fechaISO) return false;
  const fecha = new Date(fechaISO);
  const clave = `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
  if (desde && clave < desde) return false;
  if (hasta && clave > hasta) return false;
  return true;
}

function renderizarTabla() {
  const tbody = document.getElementById('tabla-pagos');
  const fechaDesde = document.getElementById('filtro-fecha-desde').value;
  const fechaHasta = document.getElementById('filtro-fecha-hasta').value;

  let filtrados = filtroActual ? pagosCache.filter((p) => p.estado === filtroActual) : pagosCache;
  if (fechaDesde || fechaHasta) {
    filtrados = filtrados.filter((p) => fechaEnRango(p.fecha_pago, fechaDesde, fechaHasta));
  }

  document.getElementById('contador-pagos').textContent = `Mostrando ${filtrados.length} de ${pagosCache.length} pago(s).`;

  if (filtrados.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="p-4 text-center text-on-surface-variant">No hay pagos en esta categoría.</td></tr>';
    return;
  }

  tbody.innerHTML = filtrados
    .map((p) => {
      const esPagado = p.estado === 'pagado';
      return `
    <tr class="hover:bg-surface-container-low">
      <td class="p-3 font-medium">
        <span class="text-primary cursor-pointer hover:underline" data-ver-tarea="${p.tarea_id}">${escaparHtml(p.tarea_titulo || `Tarea #${p.tarea_id}`)}</span>
      </td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(p.cliente_nombre || '—')}${p.cliente_documento ? `<div class="text-xs">${escaparHtml(p.cliente_documento)}</div>` : ''}</td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(p.usuario_asignado_nombre || '—')}</td>
      <td class="p-3 font-semibold">$${Number(p.monto).toFixed(2)}</td>
      <td class="p-3">${recibidoDelPago(p)}</td>
      <td class="p-3">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${esPagado ? 'bg-secondary-container text-on-secondary-container' : 'bg-error-container text-on-error-container'}">
          ${p.estado}
        </span>
      </td>
      <td class="p-3 text-on-surface-variant">${formatearFecha(p.fecha_pago)}</td>
      <td class="p-3 text-right whitespace-nowrap">
        ${Number(p.total_recibido || 0) < Number(p.monto)
          ? `<button class="text-primary text-xs font-semibold hover:underline mr-2" data-recibo="${p.id}">Registrar recibo</button>`
          : ''}
        ${esPagado || !puedeConfirmar
          ? ''
          : `<button class="text-secondary text-xs font-semibold hover:underline" data-marcar="${p.id}">Marcar pagado</button>`}
      </td>
    </tr>`;
    })
    .join('');

  tbody.querySelectorAll('[data-ver-tarea]').forEach((el) => {
    el.addEventListener('click', () => {
      window.electronAPI.navegar(`detalle_tarea.html?id=${el.dataset.verTarea}`);
    });
  });

  tbody.querySelectorAll('[data-marcar]').forEach((boton) => {
    boton.addEventListener('click', () => marcarComoPagado(boton.dataset.marcar));
  });
  tbody.querySelectorAll('[data-recibo]').forEach((boton) => {
    boton.addEventListener('click', () => registrarRecibo(parseInt(boton.dataset.recibo, 10)));
  });
}

/** Cuánto se ha recibido de un pago y quién lo recibió (cada recibo es un ingreso del libro de dinero). */
function recibidoDelPago(p) {
  const recibos = p.recibos || [];
  if (recibos.length === 0) return '<span class="text-on-surface-variant">—</span>';
  return `
    <div class="font-semibold">${formatearMonto(p.total_recibido)}</div>
    ${recibos
      .map((r) => `<div class="text-xs text-on-surface-variant">${escaparHtml(r.responsable_nombre || '')} · ${formatearMonto(r.monto)}</div>`)
      .join('')}`;
}

async function registrarRecibo(pagoId) {
  const pago = pagosCache.find((p) => p.id === pagoId);
  if (!pago) return;
  const pendiente = Number(pago.monto) - Number(pago.total_recibido || 0);
  if (pendiente <= 0) return;
  const registrado = await abrirModalMovimiento({
    pagoId,
    monto: pendiente > 0 ? pendiente : null,
    titulo: 'Dinero recibido por este pago',
    ayuda: `${pago.tarea_titulo || 'Pago'} — ${pago.cliente_nombre || ''}`,
  });
  if (registrado) await cargarPagos();
}

async function marcarComoPagado(pagoId) {
  try {
    await api.marcarPago(pagoId, 'pagado');
    await cargarPagos();
  } catch (error) {
    mostrarError('No se pudo marcar el pago: ' + error.message, 'mensaje-error');
  }
}

