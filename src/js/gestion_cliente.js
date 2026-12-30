async function iniciarGestionCliente(cliente, usuario, seccion) {
  const h = escaparHtml;
  const campo = 'w-full px-3 py-2 rounded-DEFAULT border border-outline-variant bg-surface-container-low text-sm';
  const boton = 'px-3 py-2 rounded-DEFAULT bg-primary text-white text-sm font-semibold';
  const tarjeta = 'bg-surface-container-lowest border border-outline-variant rounded-xl overflow-hidden';
  const meses = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const gerente = puede(usuario, 'cobros');
  const diaReferencia = cliente.dia_vencimiento_referencia;
  const tieneReferencia = Number.isInteger(diaReferencia);
  const base = `/api/v1/clientes/${cliente.id}`;
  if (!['servicio', 'antecedentes', 'cobros'].includes(seccion) || (seccion !== 'antecedentes' && !gerente)) {
    throw new Error('No tienes acceso a esta sección.');
  }
  const pantallas = {
    servicio: `<section class="${tarjeta}" id="gc-servicio" aria-labelledby="gc-titulo"><h2 id="gc-titulo" class="p-5 font-semibold text-lg">Planificación y servicio</h2>
    <form id="gc-condiciones" class="p-5 border-t border-outline-variant space-y-4">
      <fieldset class="space-y-4"><legend class="font-semibold text-sm mb-3">Declaraciones</legend><div class="grid md:grid-cols-2 gap-4">
        <label class="text-sm">Régimen<select id="gc-regimen" class="${campo}"><option value="">Sin especificar</option><option value="por_confirmar">Por confirmar</option><option value="general">General</option><option value="rimpe_emprendedor">RIMPE Emprendedor</option><option value="rimpe_negocio_popular">RIMPE Negocio Popular</option></select></label>
        <label class="text-sm">Declaración de IVA<select id="gc-periodicidad" class="${campo}"><option value="">Según régimen</option><option value="mensual">Mensual</option><option value="semestral">Semestral</option><option value="no_aplica">No aplica</option></select></label>
      </div><div class="${tieneReferencia ? 'space-y-3' : 'hidden'}" id="gc-planificacion-ruc">
        <p class="text-xs text-on-surface-variant">Noveno dígito: <span id="gc-noveno" class="font-semibold text-on-surface">${h(cliente.noveno_digito ?? '')}</span> · Día según RUC: <span id="gc-dia-referencia" class="font-semibold text-on-surface">${h(diaReferencia ?? '')}</span></p>
        <div class="grid md:grid-cols-2 gap-4">
          <label class="text-sm">Planificación de la declaración<select id="gc-planificacion" class="${campo}"><option value="segun_ruc">Según RUC${tieneReferencia ? `: día ${diaReferencia}` : ''}</option><option value="personalizado">Día acordado con el cliente</option></select></label>
          <label id="gc-dia-wrap" class="text-sm">Día acordado<input id="gc-dia" type="number" min="1" max="${diaReferencia || 28}" value="${cliente.dia_atencion || diaReferencia || ''}" class="${campo}"></label>
        </div>
      </div></fieldset>
      <fieldset class="border-t border-outline-variant pt-4"><legend class="font-semibold text-sm">Servicio</legend><div class="grid md:grid-cols-2 gap-4 mt-3">
        <label class="text-sm">Inicio del servicio<input id="gc-inicio" type="date" min="2000-01-01" max="${sumarAnios(hoyISO(), 1)}" value="${h(cliente.inicio_servicio || '')}" class="${campo}"></label>
        <label class="text-sm">Honorarios mensuales<input id="gc-tarifa" type="number" min="0" step="0.01" value="${cliente.tarifa_mensual ?? ''}" class="${campo}"></label>
      </div></fieldset>
      <button class="${boton}">Guardar</button><span id="gc-condicion-estado" role="status" class="ml-3 text-sm"></span>
    </form></section>`,
    antecedentes: `<section class="${tarjeta}" id="gc-antecedentes" aria-labelledby="gc-titulo"><h2 id="gc-titulo" class="p-5 font-semibold text-lg">Antecedentes y observaciones</h2><div class="p-5 border-t border-outline-variant space-y-4">
      <p class="text-sm text-on-surface-variant">Inicio del servicio: <span id="gc-inicio-resumen">${h(cliente.inicio_servicio || 'Sin registrar')}</span></p>
      <form id="gc-nota-form" class="space-y-2"><label for="gc-nota" class="text-sm">Nueva anotación</label><textarea id="gc-nota" maxlength="5000" required rows="3" class="${campo}" placeholder="Antecedentes recibidos, períodos atendidos u observaciones…"></textarea><button class="${boton}">Añadir al historial</button><span id="gc-nota-estado" role="status" class="ml-3 text-sm"></span></form>
      <div class="flex items-center justify-between border-t border-outline-variant pt-4"><h3 class="font-semibold text-sm">Historial</h3><button id="gc-recargar-notas" type="button" class="text-primary text-sm font-semibold">Actualizar</button></div><div id="gc-notas" class="space-y-3"></div>
    </div></section>`,
    cobros: `<section class="${tarjeta}" id="gc-cobros" aria-labelledby="gc-titulo"><h2 id="gc-titulo" class="p-5 font-semibold text-lg">Cobros mensuales</h2><div class="p-5 border-t border-outline-variant space-y-4">
      <div class="flex flex-wrap gap-3 items-center"><label class="text-sm">Año <input id="gc-anio" type="number" min="2000" max="2100" value="${new Date().getFullYear()}" class="${campo} w-24"></label><button id="gc-preparar" class="text-primary text-sm font-semibold">Definir importes pendientes</button><span id="gc-total" class="ml-auto text-sm"></span></div>
      <p id="gc-cobro-estado" role="status" class="text-sm"></p><div id="gc-meses" class="overflow-x-auto"></div>
    </div></section>`,
  };
  document.getElementById('cl-seccion').innerHTML = pantallas[seccion];
  const $ = id => document.getElementById(id);
  const enviar = (url, method, data) => apiFetch(url, {method, body: JSON.stringify(data)});
  const ejecutar = async (form, estado, accion) => {
    const botones = [...form.querySelectorAll('button')]; botones.forEach(b => b.disabled = true);
    estado.textContent = '';
    try { await accion(); } catch (e) { estado.textContent = e.message; }
    finally { botones.forEach(b => b.disabled = false); }
  };
  if (seccion === 'servicio') {
    $('gc-planificacion').value = cliente.dia_atencion ? 'personalizado' : 'segun_ruc';
    const ajustarDia = () => {
      const personalizado = tieneReferencia && $('gc-planificacion').value === 'personalizado';
      $('gc-dia-wrap').classList.toggle('hidden', !personalizado);
      $('gc-dia').disabled = !personalizado;
      $('gc-dia').required = personalizado;
    };
    $('gc-planificacion').addEventListener('change', ajustarDia);
    ajustarDia();
    $('gc-regimen').value = cliente.regimen_tributario || '';
    $('gc-periodicidad').value = cliente.periodicidad_iva || '';
    const ajustarPeriodicidad = () => {
      const popular = $('gc-regimen').value === 'rimpe_negocio_popular';
      if (popular) $('gc-periodicidad').value = 'no_aplica';
      $('gc-periodicidad').disabled = popular;
    };
    ajustarPeriodicidad();
    $('gc-regimen').addEventListener('change', ajustarPeriodicidad);
    $('gc-condiciones').addEventListener('submit', e => { e.preventDefault(); ejecutar(e.currentTarget, $('gc-condicion-estado'), async () => {
      cliente = await api.editarCliente(cliente.id, {inicio_servicio: $('gc-inicio').value || null,
        ...(tieneReferencia ? {dia_atencion: $('gc-planificacion').value === 'personalizado' ? Number($('gc-dia').value) : null} : {}), tarifa_mensual: $('gc-tarifa').value || null,
        regimen_tributario: $('gc-regimen').value || null, periodicidad_iva: $('gc-periodicidad').value || null});
      $('cl-regimen').textContent = $('gc-regimen').selectedOptions[0].textContent;
      $('gc-condicion-estado').textContent = 'Guardado';
    }); });
    return;
  }
  async function cargarNotas() {
    $('gc-recargar-notas').disabled = true;
    $('gc-nota-estado').textContent = '';
    try {
      const notas = await apiFetch(`${base}/notas`);
      $('gc-notas').innerHTML = notas.map(n => `<article class="border-t border-outline-variant pt-3"><p class="text-xs text-on-surface-variant">${h(n.autor_nombre)} · ${h(new Date(n.creado_en).toLocaleString('es-EC'))}</p><p class="text-sm whitespace-pre-wrap mt-1">${h(n.contenido)}</p></article>`).join('') || '<p class="text-sm text-on-surface-variant">Sin anotaciones.</p>';
    } catch (e) { $('gc-nota-estado').textContent = e.message; }
    finally { $('gc-recargar-notas').disabled = false; }
  }
  if (seccion === 'antecedentes') {
    $('gc-recargar-notas').addEventListener('click', cargarNotas);
    $('gc-nota-form').addEventListener('submit', e => { e.preventDefault(); ejecutar(e.currentTarget, $('gc-nota-estado'), async () => {
      await enviar(`${base}/notas`, 'POST', {contenido: $('gc-nota').value}); $('gc-nota').value = ''; await cargarNotas();
    }); });
    await cargarNotas();
    return;
  }
  let filas = [], cuentas = [], turno = 0;
  const anio = () => Number($('gc-anio').value);
  const ruta = mes => `${base}/mensualidades/${anio()}${mes ? `/${mes}` : ''}`;
  async function cargarCobros() {
    const actual = ++turno; $('gc-cobro-estado').textContent = 'Cargando…';
    try {
      const datos = await apiFetch(ruta()); if (actual !== turno) return; filas = datos;
      const estados = {anterior:'Anterior al servicio', sin_importe:'Sin importe', pagado:'Pagado', parcial:'Abono', pendiente:'Pendiente'};
      $('gc-meses').innerHTML = `<table class="w-full text-sm text-left"><thead><tr class="border-b border-outline-variant"><th class="p-2">Mes</th><th class="p-2">Importe</th><th class="p-2">Recibido</th><th class="p-2">Saldo</th><th class="p-2">Estado</th><th class="p-2"></th></tr></thead><tbody>${filas.map(f => `<tr class="border-b border-outline-variant"><td class="p-2">${meses[f.mes-1]}</td><td class="p-2">${f.monto == null ? '—' : formatearMonto(f.monto)}</td><td class="p-2">${formatearMonto(f.recibido)}</td><td class="p-2">${f.saldo == null ? '—' : formatearMonto(f.saldo)}</td><td class="p-2">${estados[f.estado]}</td><td class="p-2">${f.estado !== 'anterior' ? `<button class="text-primary font-semibold" data-mes="${f.mes}">Abrir</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
      $('gc-total').textContent = `Recibido ${formatearMonto(filas.reduce((s,f) => s + Number(f.recibido),0))} · Saldo definido ${formatearMonto(filas.reduce((s,f) => s + Number(f.saldo || 0),0))}`;
      $('gc-meses').querySelectorAll('[data-mes]').forEach(b => b.addEventListener('click', () => abrirMes(Number(b.dataset.mes))));
      $('gc-cobro-estado').textContent = '';
    } catch(e) { if (actual === turno) $('gc-cobro-estado').textContent = e.message; }
  }
  $('gc-anio').addEventListener('change', cargarCobros);
  $('gc-preparar').addEventListener('click', () => ejecutar($('gc-cobros'), $('gc-cobro-estado'), async () => {
    if (!cliente.inicio_servicio || cliente.tarifa_mensual == null) throw new Error('Registra el inicio del servicio y los honorarios sugeridos.');
    const inicio = cliente.inicio_servicio.slice(0,7);
    for (const fila of filas.filter(f => f.monto == null && `${anio()}-${String(f.mes).padStart(2,'0')}` >= inicio)) {
      await enviar(ruta(fila.mes), 'PUT', {monto: cliente.tarifa_mensual});
    }
    await cargarCobros();
  }));
  async function abrirMes(mes) {
    try { cuentas = await api.listarCuentas(true); } catch(e) { $('gc-cobro-estado').textContent=e.message; return; }
    const fila = filas.find(f => f.mes === mes), solicitud = crypto.randomUUID(), periodoAnio = anio();
    const urlMes = `${base}/mensualidades/${periodoAnio}/${mes}`;
    const modal = document.createElement('dialog'); modal.className = 'bg-surface-container-lowest text-on-surface rounded-xl p-6 w-full max-w-lg border border-outline-variant';
    modal.innerHTML = `<h3 class="text-lg font-semibold mb-4">${meses[mes-1]} ${periodoAnio}</h3><form class="space-y-3">
      <label class="block text-sm">Importe del mes<input name="importe" required type="number" min="0" step="0.01" value="${fila.monto ?? cliente.tarifa_mensual ?? ''}" class="${campo}"></label>
      <label class="block text-sm">Dinero recibido<input name="monto" type="number" min="0.01" step="0.01" value="${Number(fila.saldo ?? fila.monto ?? cliente.tarifa_mensual ?? 0) || ''}" class="${campo}"></label>
      <label class="block text-sm">Fecha de pago<input name="fecha" type="date" required min="2000-01-01" max="${hoyISO()}" value="${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}-${String(new Date().getDate()).padStart(2,'0')}" class="${campo}"></label>
      <label class="block text-sm">Cuenta receptora<select name="cuenta" class="${campo}" required><option value="">Selecciona una cuenta</option>${cuentas.map(c=>`<option value="${c.id}">${h(c.nombre)} · ${c.tipo==='caja'?'Efectivo':'Transferencia'}</option>`).join('')}</select></label>
      <p class="text-xs text-on-surface-variant">Recibido por ${h(usuario.nombre)}. El ingreso se registra en Caja/Bancos.</p>
      <div class="space-y-2 text-sm">${fila.recibos.map(r=>`<div class="border-t border-outline-variant pt-2">${h(r.fecha)} · ${formatearMonto(r.monto)} · ${h(r.cuenta)} · ${h(r.recibido_por)} ${r.anulado?'(Anulado)':`<button type="button" data-anular="${r.movimiento_id}" class="text-error">Anular</button>`}</div>`).join('')}</div>
      <p class="text-error text-sm" role="status"></p><div class="flex flex-wrap gap-3"><button class="${boton}" type="submit">Registrar cobro</button><button type="button" name="definir" class="text-primary text-sm">Guardar solo importe</button><button type="button" name="cerrar" class="ml-auto text-sm">Cerrar</button></div>
    </form>`;
    document.body.append(modal); modal.showModal();
    const form = modal.querySelector('form'), estado = form.querySelector('[role=status]');
    form.elements.cerrar.onclick = () => modal.close(); modal.addEventListener('close', () => modal.remove());
    form.elements.definir.onclick = () => ejecutar(form, estado, async () => {
      if (!form.elements.importe.reportValidity()) return;
      await enviar(urlMes, 'PUT', {monto: form.elements.importe.value}); modal.close(); await cargarCobros();
    });
    form.onsubmit = e => { e.preventDefault(); ejecutar(form, estado, async () => {
      if (!form.elements.monto.value) throw new Error('Indica el dinero recibido.');
      await enviar(`${urlMes}/recibos`, 'POST', {solicitud_id: solicitud, cuenta_id: Number(form.elements.cuenta.value), monto: form.elements.monto.value, importe_mes: form.elements.importe.value, fecha: form.elements.fecha.value});
      modal.close(); await cargarCobros();
    }); };
    form.querySelectorAll('[data-anular]').forEach(b => b.onclick = () => {
      b.disabled = true;
      const motivo = document.createElement('input'); motivo.placeholder='Motivo de anulación'; motivo.minLength=3; motivo.maxLength=500; motivo.className=campo;
      const confirmar = document.createElement('button'); confirmar.type='button'; confirmar.className='text-error text-sm'; confirmar.textContent='Confirmar anulación';
      b.parentElement.append(motivo, confirmar);
      confirmar.onclick = () => ejecutar(form, estado, async () => { if (motivo.value.trim().length<3) throw new Error('Escribe el motivo.'); await api.anularMovimiento(Number(b.dataset.anular), motivo.value); modal.close(); await cargarCobros(); });
    });
  }
  const enlace = new URLSearchParams(window.location.search);
  const anioEnlace = Number(enlace.get('cobros_anio'));
  if (Number.isInteger(anioEnlace) && anioEnlace >= 2000 && anioEnlace <= 2100) $('gc-anio').value = anioEnlace;
  await cargarCobros();
}
