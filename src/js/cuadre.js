// Cuadre diario: se anota lo contado en cada cuenta y se compara con el sistema.
let cuadreDelDia = null;

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;
  // El servidor también lo exige: solo el Gerente ve saldos.
  if (usuario.rol !== 'gerente') {
    await window.electronAPI.navegar('dinero.html');
    return;
  }

  const fecha = document.getElementById('cq-fecha');
  fecha.max = hoyISO();
  fecha.value = hoyISO();
  fecha.addEventListener('change', cargarCuadre);
  document.getElementById('cq-anterior').addEventListener('click', () => moverDia(-1));
  document.getElementById('cq-siguiente').addEventListener('click', () => moverDia(1));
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
  if (!fecha) return;
  ['mensaje-error', 'mensaje-ok'].forEach((id) => document.getElementById(id).classList.add('hidden'));
  document.getElementById('cq-siguiente').disabled = fecha >= hoyISO();
  cuadreDelDia = null;
  document.getElementById('cq-resumen').textContent = 'Cargando...';
  document.getElementById('cq-tabla').innerHTML = '';
  try {
    const respuesta = await api.obtenerCuadre(fecha);
    // Si ya se eligió otro día mientras llegaba, se descarta.
    if (document.getElementById('cq-fecha').value !== fecha) return;
    cuadreDelDia = respuesta;
    pintarCuadre();
  } catch (error) {
    document.getElementById('cq-resumen').textContent = '';
    mostrarError('No se pudo cargar el cuadre: ' + error.message);
  }
}

function textoDiferencia(diferencia) {
  const valor = Math.round(diferencia * 100) / 100;
  if (valor === 0) return '<span class="text-secondary font-semibold">Cuadrado</span>';
  return `<span class="text-error font-semibold">${valor > 0 ? 'Sobra' : 'Falta'} ${formatearMonto(Math.abs(valor))}</span>`;
}

function filaDeCuenta(c) {
  const q = c.cuadre;
  const campo = 'px-2 py-1 bg-surface-container-low border border-outline-variant rounded-DEFAULT text-sm';
  const nota = q
    ? `<span class="block text-[11px] text-on-surface-variant">${escaparHtml(q.registrado_por_nombre || '—')} · ${formatearFechaHora(q.actualizado_en)}</span>` +
      (q.desactualizado ? `<span class="block text-[11px] text-error">Los movimientos cambiaron después de cuadrar (antes: ${formatearMonto(q.saldo_sistema)}). Vuelve a guardar.</span>` : '')
    : '<span class="block text-[11px] text-on-surface-variant">Sin cuadrar</span>';
  return `
    <tr data-cuenta="${c.cuenta_id}">
      <td class="p-3 font-medium">${escaparHtml(c.nombre)}${nota}</td>
      <td class="p-3 text-right">${formatearMonto(c.saldo_anterior)}</td>
      <td class="p-3 text-right text-secondary">${formatearMonto(c.ingresos)}</td>
      <td class="p-3 text-right text-error">${formatearMonto(c.egresos)}</td>
      <td class="p-3 text-right font-semibold">${formatearMonto(c.saldo_sistema)}</td>
      <td class="p-3"><input data-contado type="number" step="0.01" aria-label="Contado en ${escaparHtml(c.nombre)}" value="${q ? escaparHtml(q.saldo_contado) : ''}" class="w-28 text-right ${campo}"></td>
      <td class="p-3 text-right whitespace-nowrap" data-diferencia>—</td>
      <td class="p-3"><input data-observacion type="text" maxlength="500" aria-label="Observación de ${escaparHtml(c.nombre)}" value="${q ? escaparHtml(q.observacion || '') : ''}" class="w-full min-w-40 ${campo}"></td>
      <td class="p-3 text-right"><button data-guardar type="button" class="bg-primary text-white px-3 py-1.5 rounded-DEFAULT text-xs font-semibold">Guardar</button></td>
    </tr>`;
}

function pintarCuadre() {
  const { cuentas } = cuadreDelDia;
  const total = cuentas.reduce((suma, c) => suma + Number(c.saldo_sistema), 0);
  const cuadradas = cuentas.filter((c) => c.cuadre && !c.cuadre.desactualizado).length;
  document.getElementById('cq-resumen').textContent =
    `Total según sistema: ${formatearMonto(total)} · ${cuadradas} de ${cuentas.length} cuenta(s) cuadradas.`;

  const tabla = document.getElementById('cq-tabla');
  tabla.innerHTML = cuentas.length
    ? cuentas.map(filaDeCuenta).join('')
    : '<tr><td colspan="9" class="p-4 text-center text-on-surface-variant">No hay cuentas registradas.</td></tr>';

  tabla.querySelectorAll('tr[data-cuenta]').forEach((fila) => {
    const cuenta = cuentas.find((c) => c.cuenta_id === Number(fila.dataset.cuenta));
    const contado = fila.querySelector('[data-contado]');
    const actualizar = () => {
      fila.querySelector('[data-diferencia]').innerHTML =
        contado.value === '' ? '—' : textoDiferencia(Number(contado.value) - Number(cuenta.saldo_sistema));
    };
    contado.addEventListener('input', actualizar);
    actualizar();
    fila.querySelector('[data-guardar]').addEventListener('click', () => guardarFila(fila));
  });
}

async function guardarFila(fila) {
  const contado = fila.querySelector('[data-contado]').value;
  if (contado === '') {
    mostrarError('Escribe cuánto contaste antes de guardar.');
    return;
  }
  const boton = fila.querySelector('[data-guardar]');
  boton.disabled = true;
  // Se conserva lo escrito en las demás filas, que al repintar se perdería.
  const borradores = [...document.querySelectorAll('#cq-tabla tr[data-cuenta]')]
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
      const otra = document.querySelector(`#cq-tabla tr[data-cuenta="${id}"]`);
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
