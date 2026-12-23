(async function iniciarResumen() {
  const usuario = await requerirSesion();
  if (!usuario || usuario.rol !== 'gerente') return;
  const $ = id => document.getElementById(id), h = escaparHtml;
  let datos, turno = 0, pagina = 1, tab = 'pendientes', origen = 'honorarios', temporizador, guardando = false, confirmacion;
  $('rs-mes').value = hoyISO().slice(0, 7);
  const ficha = (id, seccion, anio) => `cliente_detalle.html?id=${id}&seccion=${seccion}${anio ? `&cobros_anio=${anio}` : ''}`;
  const accion = (url, texto) => `<button type="button" data-rs-nav="${h(url)}" class="text-primary text-xs font-semibold hover:underline">${texto}</button>`;
  const vacio = texto => `<p class="p-6 text-sm text-on-surface-variant">${texto}</p>`;
  const tabla = (columnas, filas) => `<table class="w-full text-sm text-left"><thead><tr class="border-b border-outline-variant">${columnas.map(t => `<th class="p-4 text-xs font-semibold text-on-surface-variant uppercase">${t}</th>`).join('')}</tr></thead><tbody>${filas}</tbody></table>`;
  const celda = html => `<td class="p-4 align-top">${html}</td>`;
  const cliente = c => `<span class="font-medium">${h(c.cliente_nombre)}</span>${c.documento ? `<p class="text-xs text-on-surface-variant mt-1">${h(c.documento)}</p>` : ''}`;
  function pintar() {
    if (!datos) return;
    $('kpi-clientes').textContent = datos.clientes_activos;
    $('rs-titulo').textContent = origen === 'honorarios' ? 'Honorarios' : 'Servicios extra';
    $('rs-cobro-extra').classList.toggle('hidden', origen !== 'extras');
    for (const clave of ['previsto', 'cobrado', 'pendiente']) {
      $('rs-' + clave).textContent = formatearMonto(datos[clave].total);
      $('rs-' + clave + '-detalle').textContent = origen === 'honorarios' ? 'Honorarios' : 'Servicios extra';
    }
    $('rs-corte').textContent = 'Al ' + formatearFecha(datos.fecha_corte);
    $('rs-preparar').classList.toggle('hidden', !datos.por_preparar.length);
    $('rs-preparar').textContent = `${datos.por_preparar.length} mensualidad${datos.por_preparar.length === 1 ? '' : 'es'} por definir`;
    $('rs-tab-pendientes').textContent = `Pendientes (${datos.deudores.length})`;
    $('rs-tab-revisar').textContent = `Por revisar (${datos.por_configurar_total + datos.por_conciliar_total})`;
    document.querySelectorAll('[data-rs-tab]').forEach(b => {
      const activa = b.dataset.rsTab === tab;
      b.setAttribute('aria-selected', String(activa));
      b.classList.toggle('bg-primary', activa); b.classList.toggle('text-white', activa); b.classList.toggle('text-on-surface-variant', !activa);
    });
    $('rs-contenido').setAttribute('aria-labelledby', 'rs-tab-' + tab);
    $('rs-paginacion').classList.toggle('hidden', tab !== 'pagos' || datos.paginas <= 1);
    $('rs-pagina').textContent = `Página ${datos.pagina} de ${datos.paginas} · ${datos.pagos_total} pagos`;
    $('rs-anterior').disabled = datos.pagina <= 1; $('rs-siguiente').disabled = datos.pagina >= datos.paginas;
    if (tab === 'pendientes') {
      $('rs-contenido').innerHTML = datos.deudores.length ? tabla(['Cliente / detalle', 'Total pendiente'], datos.deudores.map(d =>
        `<tr class="border-b border-outline-variant">${celda(`<details><summary class="cursor-pointer">${cliente(d)}</summary><div class="space-y-3 mt-3">${d.detalle.map(p => `<div class="text-xs"><p>${h(p.titulo)} · <strong>${formatearMonto(p.saldo)}</strong></p>${p.tipo === 'honorarios' ? accion(ficha(d.cliente_id, 'cobros', p.anio), 'Ver mensualidad') : accion(`detalle_tarea.html?id=${p.tarea_id}`, 'Ver tarea')}</div>`).join('')}</div></details>`)}${celda(`<strong>${formatearMonto(d.total)}</strong>`)}</tr>`).join('')) : vacio('No hay saldos pendientes registrados con los filtros seleccionados.');
    } else if (tab === 'pagos') {
      $('rs-contenido').innerHTML = datos.pagos.length ? tabla(['Fecha de recepción', 'Cliente', 'Aplicado a', 'Recibido', 'Cuenta'], datos.pagos.map(p =>
        `<tr class="border-b border-outline-variant">${celda(h(formatearFecha(p.fecha)))}${celda(cliente(p))}${celda(`<p>${h(p.titulo || 'Cobro de tarea')}</p>${p.tipo === 'honorarios' ? accion(ficha(p.cliente_id, 'cobros', p.anio), 'Ver cobros') : accion(`detalle_tarea.html?id=${p.tarea_id}`, 'Ver tarea')}`)}${celda(`<strong>${formatearMonto(p.monto)}</strong>`)}${celda(h(p.cuenta))}</tr>`).join('')) : vacio('No hay pagos recibidos en este mes con los filtros seleccionados.');
    } else {
      const configuracion = datos.por_configurar.length ? '<h3 class="px-4 pt-4 font-semibold text-sm">Honorarios por configurar</h3>' + tabla(['Cliente', 'Falta registrar', ''], datos.por_configurar.map(c =>
        `<tr class="border-b border-outline-variant">${celda(cliente(c))}${celda([c.falta_inicio ? 'Inicio del servicio' : '', c.falta_honorarios ? 'Honorarios mensuales' : ''].filter(Boolean).join(' · '))}${celda(accion(ficha(c.cliente_id, 'servicio'), 'Configurar'))}</tr>`).join('')) : '';
      const conciliacion = datos.por_conciliar.length ? '<h3 class="px-4 pt-4 font-semibold text-sm">Confirmados sin ingreso registrado</h3>' + tabla(['Cliente / tarea', 'Importe por registrar', ''], datos.por_conciliar.map(p =>
        `<tr class="border-b border-outline-variant">${celda(`${cliente(p)}<p class="text-xs mt-1">${h(p.titulo)}</p>`)}${celda(formatearMonto(p.importe))}${celda(accion(`detalle_tarea.html?id=${p.tarea_id}`, 'Revisar cobro'))}</tr>`).join('')) : '';
      $('rs-contenido').innerHTML = configuracion + conciliacion || vacio('No hay registros por revisar con los filtros seleccionados.');
    }
  }
  async function cargar() {
    const actual = ++turno;
    $('mensaje-error').classList.add('hidden'); $('rs-cargando').classList.remove('hidden'); $('rs-preparar').disabled = true;
    $('rs-contenido').setAttribute('aria-busy', 'true');
    const [anio, mes] = $('rs-mes').value.split('-').map(Number);
    try {
      if (!anio || !mes) throw new Error('Selecciona un mes válido.');
      const query = new URLSearchParams({ anio, mes, pagina, origen, buscar: $('rs-buscar').value.trim() });
      const respuesta = await apiFetch('/api/v1/resumen-gerente?' + query);
      if (actual !== turno) return;
      if (respuesta.origen !== origen) throw new Error('Actualiza el backend para consultar los cobros por separado.');
      datos = respuesta; pagina = respuesta.pagina; pintar();
    } catch (error) {
      if (actual !== turno) return;
      datos = null;
      for (const clave of ['previsto', 'cobrado', 'pendiente']) { $('rs-' + clave).textContent = '—'; $('rs-' + clave + '-detalle').textContent = ''; }
      $('kpi-clientes').textContent = '—'; $('rs-corte').textContent = ''; $('rs-preparar').classList.add('hidden');
      $('rs-paginacion').classList.add('hidden'); $('rs-contenido').replaceChildren();
      $('mensaje-error').textContent = error.status === 404 ? 'Actualiza el backend para consultar el resumen de cobros.' : 'No se pudo cargar el resumen: ' + error.message;
      $('mensaje-error').classList.remove('hidden');
    } finally {
      if (actual === turno) { $('rs-cargando').classList.add('hidden'); $('rs-preparar').disabled = false; $('rs-contenido').setAttribute('aria-busy', 'false'); }
    }
  }
  document.querySelectorAll('[data-rs-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.rsTab; pintar(); }));
  document.querySelectorAll('[data-rs-origen]').forEach(b => b.addEventListener('click', () => {
    origen = b.dataset.rsOrigen; pagina = 1; datos = null; tab = 'pendientes'; confirmacion = null;
    document.querySelectorAll('[data-rs-origen]').forEach(opcion => {
      const elegida = opcion.dataset.rsOrigen === origen;
      opcion.setAttribute('aria-pressed', String(elegida)); opcion.classList.toggle('bg-primary', elegida); opcion.classList.toggle('text-white', elegida);
      opcion.classList.toggle('text-on-surface-variant', !elegida);
    });
    cargar();
  }));
  $('rs-contenido').addEventListener('click', e => { const b = e.target.closest('[data-rs-nav]'); if (b) window.electronAPI.navegar(b.dataset.rsNav); });
  $('rs-mes').addEventListener('change', () => { pagina = 1; datos = null; cargar(); });
  $('rs-actualizar').addEventListener('click', cargar);
  $('rs-buscar').addEventListener('input', () => { clearTimeout(temporizador); pagina = 1; temporizador = setTimeout(cargar, 250); });
  $('rs-anterior').addEventListener('click', () => { if (datos && pagina > 1) { pagina--; cargar(); } });
  $('rs-siguiente').addEventListener('click', () => { if (datos && pagina < datos.paginas) { pagina++; cargar(); } });
  $('rs-preparar').addEventListener('click', () => {
    if (!datos || !datos.por_preparar.length) return;
    confirmacion = { anio: datos.anio, mes: datos.mes, clientes: datos.por_preparar.map(c => ({ cliente_id: c.cliente_id, monto: c.monto })) };
    $('rs-preparacion-detalle').textContent = `${datos.por_preparar.length} mensualidad${datos.por_preparar.length === 1 ? '' : 'es'} de ${String(datos.mes).padStart(2, '0')}/${datos.anio} por ${formatearMonto(datos.importe_por_preparar)}.`;
    $('rs-error-preparar').textContent = ''; $('rs-confirmar-preparacion').showModal();
  });
  $('rs-cancelar-preparacion').addEventListener('click', () => $('rs-confirmar-preparacion').close());
  $('rs-confirmar-preparacion').addEventListener('cancel', e => { if (guardando) e.preventDefault(); });
  $('rs-confirmar').addEventListener('click', async () => {
    if (guardando || !confirmacion) return;
    guardando = true; $('rs-confirmar').disabled = true; $('rs-cancelar-preparacion').disabled = true;
    try {
      await apiFetch('/api/v1/resumen-gerente/preparar-mensualidades', { method: 'POST', body: JSON.stringify(confirmacion) });
      $('rs-confirmar-preparacion').close(); await cargar();
    } catch (error) { $('rs-error-preparar').textContent = error.message; }
    finally { guardando = false; $('rs-confirmar').disabled = false; $('rs-cancelar-preparacion').disabled = false; }
  });
  await cargar();
})();
