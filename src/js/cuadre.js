// Cuadre diario: se anota lo contado en cada cuenta y se compara con el sistema.
let cuadreDelDia = null;

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;
  // El servidor también lo exige.
  if (!puede(usuario, 'cuadre')) {
    await window.electronAPI.navegar('dinero.html');
    return;
  }

  const fecha = document.getElementById('cq-fecha');
  fecha.max = hoyISO();
  fecha.value = hoyISO();
  fecha.addEventListener('change', cargarCuadre);
  document.getElementById('cq-anterior').addEventListener('click', () => moverDia(-1));
  document.getElementById('cq-siguiente').addEventListener('click', () => moverDia(1));
  document.getElementById('cq-hoy').addEventListener('click', () => {
    fecha.value = hoyISO();
    cargarCuadre();
  });
  await cargarCuadre();
})();

function moverDia(dias) {
  const campo = document.getElementById('cq-fecha');
  const dia = new Date(`${campo.value || hoyISO()}T00:00:00`);
  dia.setDate(dia.getDate() + dias);
  const nuevo = fechaISOLocal(dia);
  if (nuevo > hoyISO()) return;
  campo.value = nuevo;
  cargarCuadre();
}

async function cargarCuadre() {
  const fecha = document.getElementById('cq-fecha').value;
  // Mientras se teclea el año aparecen fechas incompletas (0002-…).
  if (!fecha || fecha < '2000-01-01') return;
  if (fecha > hoyISO()) {
    document.getElementById('cq-fecha').value = hoyISO();
    await cargarCuadre();
    mostrarError('No se puede cuadrar un día futuro.');
    return;
  }
  ['mensaje-error', 'mensaje-ok'].forEach((id) => document.getElementById(id).classList.add('hidden'));
  document.getElementById('cq-siguiente').disabled = fecha >= hoyISO();
  cuadreDelDia = null;
  document.getElementById('cq-titulo').textContent = new Date(`${fecha}T00:00:00`)
    .toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  ['cq-total-sistema', 'cq-total-contado', 'cq-total-diferencia', 'cq-cuadradas']
    .forEach((id) => (document.getElementById(id).textContent = '--'));
  document.getElementById('cq-cuentas').innerHTML = '<p class="text-sm text-on-surface-variant">Cargando...</p>';
  try {
    const respuesta = await api.obtenerCuadre(fecha);
    // Si ya se eligió otro día mientras llegaba, se descarta.
    if (document.getElementById('cq-fecha').value !== fecha) return;
    cuadreDelDia = respuesta;
    pintarCuadre();
  } catch (error) {
    document.getElementById('cq-cuentas').innerHTML = '';
    mostrarError('No se pudo cargar el cuadre: ' + error.message);
  }
}

function textoDiferencia(diferencia) {
  const valor = Math.round(diferencia * 100) / 100;
  if (valor === 0) return '<span class="text-secondary font-semibold">Cuadrado</span>';
  return `<span class="text-error font-semibold">${valor > 0 ? 'Sobra' : 'Falta'} ${formatearMonto(Math.abs(valor))}</span>`;
}

function tarjetaDeCuenta(c) {
  const q = c.cuadre;
  const campo = 'w-full px-3 py-2 bg-surface-container-low border border-outline-variant rounded-DEFAULT text-sm';
  const [etiqueta, color] = !q
    ? ['Sin cuadrar', 'bg-surface-container-low text-on-surface-variant']
    : q.desactualizado
      ? ['Volver a cuadrar', 'bg-error-container text-on-error-container']
      : Number(q.diferencia) === 0
        ? ['Cuadrado', 'bg-secondary-container text-on-secondary-container']
        : ['Con diferencia', 'bg-error-container text-on-error-container'];
  const cifra = (nombre, valor, clase = '') =>
    `<div><div class="text-xs text-on-surface-variant">${nombre}</div><div class="font-semibold ${clase}">${formatearMonto(valor)}</div></div>`;
  return `
    <article data-cuenta="${c.cuenta_id}" class="bg-surface-container-lowest border border-outline-variant rounded-xl p-4 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-on-surface-variant">${c.tipo === 'caja' ? 'payments' : 'account_balance'}</span>
          <h4 class="font-semibold">${escaparHtml(c.nombre)}</h4>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${color}">${etiqueta}</span>
        </div>
        <button data-ver type="button" class="text-xs font-semibold text-primary hover:underline">Ver movimientos del día</button>
      </div>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        ${cifra('Al iniciar', c.saldo_anterior)}
        ${cifra('Ingresos', c.ingresos, 'text-secondary')}
        ${cifra('Egresos', c.egresos, 'text-error')}
        ${cifra('Según sistema', c.saldo_sistema, 'text-xl')}
      </div>
      <div class="flex flex-wrap items-end gap-3 border-t border-outline-variant pt-3">
        <label class="w-36 text-xs font-semibold text-on-surface-variant">Contado
          <input data-contado type="number" step="0.01" ${c.tipo === 'caja' ? 'min="0" ' : ''}placeholder="0.00" value="${q ? escaparHtml(q.saldo_contado) : ''}" class="mt-1 text-right ${campo}"></label>
        <div class="w-32 pb-2 text-sm whitespace-nowrap" data-diferencia>—</div>
        <label class="flex-1 min-w-48 text-xs font-semibold text-on-surface-variant">Observación
          <input data-observacion type="text" maxlength="500" placeholder="Obligatoria si hay diferencia" value="${q ? escaparHtml(q.observacion || '') : ''}" class="mt-1 font-normal ${campo}"></label>
        <button data-guardar type="button" class="bg-primary text-white px-4 py-2 rounded-DEFAULT text-sm font-semibold hover:opacity-90">Guardar</button>
      </div>
      ${q ? `<p class="text-[11px] text-on-surface-variant">Cuadrado por ${escaparHtml(q.registrado_por_nombre || '—')} · ${formatearFechaHora(q.actualizado_en)}</p>` : ''}
      ${q?.desactualizado ? `<p class="text-xs text-error">Los movimientos cambiaron después de cuadrar (antes: ${formatearMonto(q.saldo_sistema)}). Vuelve a guardar.</p>` : ''}
    </article>`;
}

// Contado y diferencia suman solo las cuentas que ya tienen un valor escrito.
function pintarResumen() {
  const { cuentas } = cuadreDelDia;
  let contado = 0;
  let diferencia = 0;
  let anotadas = 0;
  cuentas.forEach((c) => {
    const valor = document.querySelector(`#cq-cuentas [data-cuenta="${c.cuenta_id}"] [data-contado]`).value;
    if (valor === '') return;
    anotadas += 1;
    contado += Number(valor);
    diferencia += Number(valor) - Number(c.saldo_sistema);
  });
  const cuadradas = cuentas.filter((c) => c.cuadre && !c.cuadre.desactualizado).length;
  document.getElementById('cq-total-sistema').textContent = formatearMonto(cuentas.reduce((s, c) => s + Number(c.saldo_sistema), 0));
  document.getElementById('cq-total-contado').textContent = anotadas ? formatearMonto(contado) : '--';
  document.getElementById('cq-total-diferencia').innerHTML = anotadas ? textoDiferencia(diferencia) : '--';
  document.getElementById('cq-cuadradas').textContent = `${cuadradas} de ${cuentas.length}`;
}

function pintarCuadre() {
  const { cuentas, fecha } = cuadreDelDia;
  const lista = document.getElementById('cq-cuentas');
  lista.innerHTML = cuentas.length
    ? cuentas.map(tarjetaDeCuenta).join('')
    : '<p class="text-sm text-on-surface-variant">No hay cuentas registradas.</p>';

  lista.querySelectorAll('[data-cuenta]').forEach((tarjeta) => {
    const cuenta = cuentas.find((c) => c.cuenta_id === Number(tarjeta.dataset.cuenta));
    const contado = tarjeta.querySelector('[data-contado]');
    const actualizar = () => {
      tarjeta.querySelector('[data-diferencia]').innerHTML =
        contado.value === '' ? '—' : textoDiferencia(Number(contado.value) - Number(cuenta.saldo_sistema));
    };
    contado.addEventListener('input', () => {
      actualizar();
      pintarResumen();
    });
    actualizar();
    tarjeta.querySelector('[data-guardar]').addEventListener('click', () => guardarFila(tarjeta));
    tarjeta.querySelector('[data-ver]').addEventListener('click', () =>
      window.electronAPI.navegar(`dinero.html?cuenta=${cuenta.cuenta_id}&fecha=${fecha}`));
  });
  pintarResumen();
}

async function guardarFila(fila) {
  const campoContado = fila.querySelector('[data-contado]');
  const contado = campoContado.value;
  if (contado === '' && !campoContado.validity.badInput) {
    mostrarError('Escribe cuánto contaste antes de guardar.');
    return;
  }
  const errorContado = errorDeMonto(campoContado, 'Contado');
  if (errorContado) {
    mostrarError(errorContado);
    return;
  }
  const boton = fila.querySelector('[data-guardar]');
  boton.disabled = true;
  // Se conserva lo escrito en las demás filas, que al repintar se perdería.
  const borradores = [...document.querySelectorAll('#cq-cuentas [data-cuenta]')]
    .filter((otra) => otra !== fila)
    .map((otra) => [otra.dataset.cuenta, ...['[data-contado]', '[data-observacion]'].map((s) => otra.querySelector(s))])
    .filter(([, a, b]) => a.value !== a.defaultValue || b.value !== b.defaultValue)
    .map(([id, a, b]) => [id, a.value, b.value]);
  try {
    cuadreDelDia = await api.guardarCuadre(cuadreDelDia.fecha, Number(fila.dataset.cuenta), {
      saldo_contado: contado,
      observacion: fila.querySelector('[data-observacion]').value.trim() || null,
    });
    document.getElementById('mensaje-error').classList.add('hidden');
    pintarCuadre();
    borradores.forEach(([id, valor, observacion]) => {
      const otra = document.querySelector(`#cq-cuentas [data-cuenta="${id}"]`);
      otra.querySelector('[data-observacion]').value = observacion;
      const campo = otra.querySelector('[data-contado]');
      campo.value = valor;
      campo.dispatchEvent(new Event('input'));
    });
    const ok = document.getElementById('mensaje-ok');
    ok.textContent = 'Cuadre guardado.';
    ok.classList.remove('hidden');
  } catch (error) {
    boton.disabled = false;
    mostrarError('No se pudo guardar el cuadre: ' + error.message);
  }
}
