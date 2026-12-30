/**
 * Piezas de dinero compartidas: etiquetas, formato de montos y el modal para
 * registrar un movimiento (ingreso, egreso o transferencia entre cuentas) que
 * usan la pantalla Dinero, el detalle de tarea (retiros/depósitos y recibos de
 * pagos) y Pagos. Va después de util.js/api.js y antes del js de cada pantalla.
 */

const ETIQUETAS_CONCEPTO = {
  cobro: 'Cobro a cliente',
  deposito: 'Depósito',
  retiro: 'Retiro',
  transferencia: 'Transferencia',
  deposito_caja: 'Caja a banco',
  gasto: 'Gasto',
  otro: 'Otro',
};

// Qué conceptos tiene sentido para un movimiento suelto (igual que el backend).
// Depósitos y retiros no van aquí: siempre mueven dinero entre la Caja y un banco.
const CONCEPTOS_POR_TIPO_MOVIMIENTO = {
  ingreso: ['cobro', 'otro'],
  egreso: ['gasto', 'otro'],
};

const ETIQUETAS_MODO_MOVIMIENTO = { ingreso: 'Ingreso', egreso: 'Egreso', deposito: 'Depósito', retiro: 'Retiro' };

const CLASE_CAMPO_MOVIMIENTO =
  'w-full px-3 py-2 bg-surface-container-low border border-outline-variant rounded-DEFAULT text-sm';

const PLANTILLA_MODAL_MOVIMIENTO = `
<div id="modal-movimiento" class="hidden fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
  <div class="bg-surface-container-lowest rounded-xl p-6 w-full max-w-lg space-y-3 max-h-[90vh] overflow-y-auto">
    <h3 id="mv-titulo" class="font-semibold text-lg">Nuevo movimiento</h3>
    <p id="mv-ayuda" class="hidden text-sm text-on-surface-variant"></p>
    <div id="mv-error" class="hidden bg-error-container text-on-error-container text-sm rounded-DEFAULT px-3 py-2"></div>

    <div id="mv-modos" class="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-surface-container-low rounded-DEFAULT border border-outline-variant">
      ${Object.entries(ETIQUETAS_MODO_MOVIMIENTO)
        .map(([modo, etiqueta]) => `<button type="button" data-modo="${modo}" class="flex-1 px-3 py-1.5 rounded-DEFAULT text-xs font-semibold">${etiqueta}</button>`)
        .join('')}
    </div>

    <div id="mv-wrap-cuenta">
      <label class="block text-xs font-medium text-on-surface-variant mb-1" for="mv-cuenta">Cuenta</label>
      <select id="mv-cuenta" class="${CLASE_CAMPO_MOVIMIENTO}"></select>
    </div>
    <div id="mv-wrap-banco" class="hidden">
      <label class="block text-xs font-medium text-on-surface-variant mb-1" for="mv-banco">Banco</label>
      <select id="mv-banco" class="${CLASE_CAMPO_MOVIMIENTO}"></select>
    </div>
    <div id="mv-wrap-transferencia" class="hidden grid grid-cols-2 gap-3">
      <div>
        <label class="block text-xs font-medium text-on-surface-variant mb-1" for="mv-origen">Sale de</label>
        <select id="mv-origen" class="${CLASE_CAMPO_MOVIMIENTO}"></select>
      </div>
      <div>
        <label class="block text-xs font-medium text-on-surface-variant mb-1" for="mv-destino">Entra a</label>
        <select id="mv-destino" class="${CLASE_CAMPO_MOVIMIENTO}"></select>
      </div>
      <p id="mv-hint-transferencia" class="col-span-2 text-xs text-on-surface-variant"></p>
    </div>
    <div id="mv-wrap-concepto">
      <label class="block text-xs font-medium text-on-surface-variant mb-1" for="mv-concepto">Concepto</label>
      <select id="mv-concepto" class="${CLASE_CAMPO_MOVIMIENTO}"></select>
    </div>

    <div class="grid grid-cols-2 gap-3">
      <div>
        <label class="block text-xs font-medium text-on-surface-variant mb-1" for="mv-monto">Monto</label>
        <input id="mv-monto" type="number" step="0.01" min="0.01" placeholder="0.00" class="${CLASE_CAMPO_MOVIMIENTO}"/>
      </div>
      <div>
        <label class="block text-xs font-medium text-on-surface-variant mb-1" for="mv-fecha">Fecha</label>
        <input id="mv-fecha" type="date" class="${CLASE_CAMPO_MOVIMIENTO}"/>
      </div>
    </div>

    <div id="mv-wrap-cliente">
      <label class="block text-xs font-medium text-on-surface-variant mb-1" for="mv-cliente">Cliente (opcional)</label>
      <input id="mv-cliente" type="text" list="mv-clientes-lista" autocomplete="off" placeholder="Escribe el nombre o RUC/cédula..." class="${CLASE_CAMPO_MOVIMIENTO}"/>
      <datalist id="mv-clientes-lista"></datalist>
    </div>
    <div>
      <label class="block text-xs font-medium text-on-surface-variant mb-1" for="mv-observacion">Observación (opcional)</label>
      <textarea id="mv-observacion" rows="2" maxlength="500" class="${CLASE_CAMPO_MOVIMIENTO}"></textarea>
    </div>

    <div class="flex justify-end gap-2 pt-2">
      <button id="mv-cancelar" type="button" class="px-4 py-2 rounded-DEFAULT text-sm font-medium border border-outline-variant text-on-surface hover:bg-surface-container-low">Cancelar</button>
      <button id="mv-guardar" type="button" class="bg-primary text-white px-4 py-2 rounded-DEFAULT text-sm font-semibold hover:opacity-90">Registrar</button>
    </div>
  </div>
</div>`;

// Estado del modal abierto (solo hay uno a la vez).
let estadoMovimiento = null;

function asegurarModalMovimiento() {
  if (document.getElementById('modal-movimiento')) return;
  document.body.insertAdjacentHTML('beforeend', PLANTILLA_MODAL_MOVIMIENTO);
  document.getElementById('mv-cancelar').addEventListener('click', () => cerrarModalMovimiento(false));
  document.getElementById('mv-guardar').addEventListener('click', guardarMovimiento);
  document.querySelectorAll('#mv-modos [data-modo]').forEach((boton) => {
    boton.addEventListener('click', () => elegirModoMovimiento(boton.dataset.modo));
  });
  ['mv-origen', 'mv-destino'].forEach((id) => {
    document.getElementById(id).addEventListener('change', pintarPistaDeTransferencia);
  });
  document.getElementById('mv-banco').addEventListener('change', () => {
    if (estadoMovimiento) estadoMovimiento.bancoId = Number(document.getElementById('mv-banco').value);
  });
}

function opcionesDeCuentas(cuentas, seleccionadaId) {
  return cuentas
    .map((c) => `<option value="${c.id}" ${c.id === seleccionadaId ? 'selected' : ''}>${escaparHtml(c.nombre)}</option>`)
    .join('');
}

function elegirModoMovimiento(modo) {
  const e = estadoMovimiento;
  if (!e || e.guardando) return;
  e.modo = modo;
  document.getElementById('mv-error').classList.add('hidden');
  document.querySelectorAll('#mv-modos [data-modo]').forEach((boton) => {
    const activo = boton.dataset.modo === modo;
    boton.classList.toggle('bg-primary', activo);
    boton.classList.toggle('text-white', activo);
    boton.classList.toggle('text-on-surface-variant', !activo);
  });

  const esTransferencia = ['transferencia', 'deposito', 'retiro', 'deposito_caja'].includes(modo);
  const esOperacionBancaria = ['deposito', 'retiro', 'deposito_caja'].includes(modo);
  document.getElementById('mv-wrap-cliente').classList.toggle('hidden', modo === 'deposito_caja' || e.opciones.tareaId != null || e.opciones.pagoId != null);
  const origenSelect = document.getElementById('mv-origen');
  const destinoSelect = document.getElementById('mv-destino');
  const origenPrevio = Number(origenSelect.value), destinoPrevio = Number(destinoSelect.value);
  const origenes = e.cuentas, destinos = e.cuentas;
  const bancos = e.cuentas.filter(c => c.tipo === 'banco');
  const caja = e.cuentas.find(c => c.tipo === 'caja');
  if (esOperacionBancaria) {
    const bancoId = bancos.find(c => c.id === e.bancoId)?.id ?? bancos.find(c => c.id === e.opciones.cuentaId)?.id ?? bancos.find(c => c.id === origenPrevio || c.id === destinoPrevio)?.id ?? bancos[0]?.id;
    document.getElementById('mv-banco').innerHTML = opcionesDeCuentas(bancos, bancoId);
    e.bancoId = bancoId;
  } else if (esTransferencia) {
    const origenId = origenes.find(c => c.id === origenPrevio)?.id ?? origenes.find(c => c.id === destinoPrevio)?.id ?? origenes[0]?.id;
    const destinoId = destinos.find(c => c.id === destinoPrevio && c.id !== origenId)?.id ?? destinos.find(c => c.id === origenPrevio && c.id !== origenId)?.id ?? destinos.find(c => c.id !== origenId)?.id;
    origenSelect.innerHTML = opcionesDeCuentas(origenes, origenId);
    destinoSelect.innerHTML = opcionesDeCuentas(destinos, destinoId);
  }
  const incompleto = esOperacionBancaria ? !caja || !bancos.length : esTransferencia && e.cuentas.length < 2;
  document.getElementById('mv-guardar').disabled = incompleto;
  if (incompleto) errorDeMovimiento(modo === 'transferencia' ? 'Necesitas dos cuentas activas.' : 'Necesitas una Caja y un banco activos. La gerente puede crearlos desde Cuentas.');
  document.getElementById('mv-wrap-cuenta').classList.toggle('hidden', esTransferencia);
  document.getElementById('mv-wrap-banco').classList.toggle('hidden', !esOperacionBancaria);
  document.getElementById('mv-wrap-transferencia').classList.toggle('hidden', modo !== 'transferencia');
  // El concepto de un movimiento entre cuentas lo decide el sistema (banco -> Caja es un depósito...).
  document.getElementById('mv-wrap-concepto').classList.toggle('hidden', esTransferencia || e.opciones.pagoId != null);

  if (!esTransferencia) {
    const conceptos = CONCEPTOS_POR_TIPO_MOVIMIENTO[modo];
    const elegido = conceptos.includes(e.opciones.concepto) ? e.opciones.concepto : conceptos[0];
    document.getElementById('mv-concepto').innerHTML = conceptos
      .map((c) => `<option value="${c}" ${c === elegido ? 'selected' : ''}>${ETIQUETAS_CONCEPTO[c]}</option>`)
      .join('');
  } else if (!esOperacionBancaria) {
    pintarPistaDeTransferencia();
  }
}

function pintarPistaDeTransferencia() {
  const e = estadoMovimiento;
  const origen = e.cuentas.find((c) => c.id === parseInt(document.getElementById('mv-origen').value, 10));
  const destino = e.cuentas.find((c) => c.id === parseInt(document.getElementById('mv-destino').value, 10));
  let texto = '';
  if (origen && destino && origen.id !== destino.id) {
    // La gestoría hace de ventanilla de sus bancos: si un cliente deposita, el efectivo
    // queda en la Caja y el saldo del banco baja; si retira, al revés.
    let queEs = 'una transferencia entre cuentas';
    if (origen.tipo === 'banco' && destino.tipo === 'caja') {
      queEs = `un depósito: el cliente deja efectivo (sube la Caja) y baja el saldo de ${origen.nombre}`;
    } else if (origen.tipo === 'caja' && destino.tipo === 'banco') {
      queEs = `un retiro: se entrega efectivo (baja la Caja) y sube el saldo de ${destino.nombre}`;
    }
    texto = `Se registrará como ${queEs}.`;
  }
  document.getElementById('mv-hint-transferencia').textContent = texto;
}

/**
 * Abre el modal para registrar dinero. Devuelve una promesa que se resuelve en
 * true si se registró algo y en false si se canceló, para que la pantalla que
 * lo llamó sepa si tiene que recargar.
 *
 * opciones: { modo: 'ingreso'|'egreso'|'transferencia', fijarModo, concepto,
 *   cuentaId, origenId, destinoId, monto, clienteId, tareaId, pagoId, titulo, ayuda }
 * Con `pagoId` se registra como recibo de ese pago (ingreso, cobro a cliente).
 */
async function abrirModalMovimiento(opciones = {}) {
  asegurarModalMovimiento();
  const sinVinculo = opciones.tareaId == null && opciones.pagoId == null;

  let cuentas;
  let clientes = [];
  try {
    [cuentas, clientes] = await Promise.all([
      api.listarCuentas(true),
      sinVinculo ? api.listarClientes() : Promise.resolve([]),
    ]);
  } catch (error) {
    mostrarError('No se pudo abrir el registro de dinero: ' + error.message);
    return false;
  }
  if (cuentas.length === 0) {
    mostrarError('Todavía no hay cuentas. El Gerente debe crear la Caja o un banco en la pantalla Dinero.');
    return false;
  }

  const caja = cuentas.find((c) => c.tipo === 'caja');
  const modo = opciones.pagoId != null ? 'ingreso' : opciones.modo || 'ingreso';
  estadoMovimiento = { opciones, cuentas, clientes, modo };

  document.getElementById('mv-titulo').textContent = opciones.titulo || 'Nuevo movimiento';
  const ayuda = document.getElementById('mv-ayuda');
  ayuda.textContent = opciones.ayuda || '';
  ayuda.classList.toggle('hidden', !opciones.ayuda);
  document.getElementById('mv-error').classList.add('hidden');

  document.getElementById('mv-cuenta').innerHTML = opcionesDeCuentas(cuentas, opciones.cuentaId ?? (caja && caja.id));
  document.getElementById('mv-origen').innerHTML = opcionesDeCuentas(cuentas, opciones.origenId ?? (caja && caja.id));
  const primeraDistinta = cuentas.find((c) => c.id !== parseInt(document.getElementById('mv-origen').value, 10));
  document.getElementById('mv-destino').innerHTML = opcionesDeCuentas(cuentas, opciones.destinoId ?? (primeraDistinta && primeraDistinta.id));

  document.getElementById('mv-monto').value = opciones.monto != null ? Number(opciones.monto).toFixed(2) : '';
  const fecha = document.getElementById('mv-fecha');
  fecha.value = hoyISO();
  fecha.max = hoyISO();
  document.getElementById('mv-observacion').value = '';

  // El cliente se elige a mano solo si el movimiento no cuelga ya de una tarea o un pago.
  document.getElementById('mv-wrap-cliente').classList.toggle('hidden', !sinVinculo);
  document.getElementById('mv-cliente').value = '';
  document.getElementById('mv-clientes-lista').innerHTML = clientes
    .map((c) => `<option value="${escaparHtml(`${c.nombre_cliente} (${c.ruc_cedula})`)}"></option>`)
    .join('');
  if (opciones.clienteId != null) {
    const cliente = clientes.find((c) => c.id === opciones.clienteId);
    if (cliente) document.getElementById('mv-cliente').value = `${cliente.nombre_cliente} (${cliente.ruc_cedula})`;
  }

  document.getElementById('mv-modos').classList.toggle('hidden', Boolean(opciones.fijarModo) || opciones.pagoId != null);
  elegirModoMovimiento(modo);

  document.getElementById('modal-movimiento').classList.remove('hidden');
  document.getElementById('mv-monto').focus();
  return new Promise((resolver) => {
    estadoMovimiento.resolver = resolver;
  });
}

function cerrarModalMovimiento(registrado) {
  document.getElementById('modal-movimiento').classList.add('hidden');
  if (estadoMovimiento && estadoMovimiento.resolver) estadoMovimiento.resolver(registrado);
  estadoMovimiento = null;
}

function errorDeMovimiento(mensaje) {
  const el = document.getElementById('mv-error');
  el.textContent = mensaje;
  el.classList.remove('hidden');
}

async function guardarMovimiento() {
  const e = estadoMovimiento;
  if (!e || e.guardando) return;
  document.getElementById('mv-error').classList.add('hidden');

  const monto = parseFloat(document.getElementById('mv-monto').value);
  if (!(monto > 0)) return errorDeMovimiento('Ingresa un monto mayor a 0.');
  const errorMonto = errorDeMonto(document.getElementById('mv-monto'), 'Monto');
  if (errorMonto) return errorDeMovimiento(errorMonto);
  // Los límites del calendario no impiden teclear otra fecha.
  const fecha = document.getElementById('mv-fecha');
  if (fecha.validity.badInput || (fecha.value && (fecha.value > hoyISO() || fecha.value < '2000-01-01'))) {
    return errorDeMovimiento('Revisa la fecha: no puede estar en el futuro.');
  }

  const base = {
    monto,
    fecha: fecha.value || null,
    responsable_id: null,
    observacion: document.getElementById('mv-observacion').value.trim() || null,
  };

  // Cliente: solo aplica si se eligió a mano; si cuelga de una tarea/pago lo completa el servidor.
  let clienteId = e.opciones.clienteId ?? null;
  if (!document.getElementById('mv-wrap-cliente').classList.contains('hidden')) {
    const texto = document.getElementById('mv-cliente').value.trim();
    clienteId = null;
    if (texto) {
      const cliente = e.clientes.find((c) => `${c.nombre_cliente} (${c.ruc_cedula})` === texto);
      if (!cliente) return errorDeMovimiento('Elige el cliente de la lista (o deja el campo vacío).');
      clienteId = cliente.id;
    }
  }
  const vinculos = { cliente_id: clienteId, tarea_id: e.opciones.tareaId ?? null };

  const botonGuardar = document.getElementById('mv-guardar');
  e.guardando = true;
  botonGuardar.disabled = true;
  try {
    if (e.opciones.pagoId != null) {
      await api.registrarRecibo(e.opciones.pagoId, { cuenta_id: parseInt(document.getElementById('mv-cuenta').value, 10), ...base });
    } else if (['transferencia', 'deposito', 'retiro', 'deposito_caja'].includes(e.modo)) {
      let origen = parseInt(document.getElementById('mv-origen').value, 10);
      let destino = parseInt(document.getElementById('mv-destino').value, 10);
      if (['deposito', 'retiro', 'deposito_caja'].includes(e.modo)) {
        const banco = e.cuentas.find(c => c.tipo === 'banco' && c.id === Number(document.getElementById('mv-banco').value));
        const caja = e.cuentas.find(c => c.tipo === 'caja');
        if (!banco || !caja) return errorDeMovimiento('Selecciona un banco y verifica que exista una Caja activa.');
        origen = e.modo === 'deposito' ? banco.id : caja.id;
        destino = e.modo === 'deposito' ? caja.id : banco.id;
      }
      if (!Number.isInteger(origen) || !Number.isInteger(destino) || origen === destino) return errorDeMovimiento('Elige dos cuentas distintas.');
      await api.registrarTransferencia({ cuenta_origen_id: origen, cuenta_destino_id: destino, ...base, ...vinculos,
        ...(e.modo === 'deposito_caja' ? { operacion: 'deposito_caja', cliente_id: null, tarea_id: null } : {}),
      });
    } else {
      await api.registrarMovimiento({
        cuenta_id: parseInt(document.getElementById('mv-cuenta').value, 10),
        tipo: e.modo,
        concepto: document.getElementById('mv-concepto').value,
        ...base,
        ...vinculos,
      });
    }
    cerrarModalMovimiento(true);
  } catch (error) {
    errorDeMovimiento(error.message);
  } finally {
    e.guardando = false;
    botonGuardar.disabled = false;
  }
}
