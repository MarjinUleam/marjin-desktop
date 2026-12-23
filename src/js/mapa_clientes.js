(async function iniciarMapaClientes() {
  const usuario = await requerirSesion();
  if (!usuario) return;
  const $ = id => document.getElementById(id), h = escaparHtml;
  const clienteId = new URLSearchParams(window.location.search).get('cliente_id');
  const agenda = `calendario.html${clienteId ? `?cliente_id=${encodeURIComponent(clienteId)}` : ''}`;
  $('mc-volver').addEventListener('click', () => window.electronAPI.navegar(agenda));
  if (!['gerente', 'trabajador'].includes(usuario.rol)) {
    $('mc-cargando').classList.add('hidden'); $('mc-error').classList.remove('hidden');
    $('mc-error').textContent = 'Tu rol no tiene acceso a las declaraciones.';
    return;
  }
  const niveles = { vencido: 'Vencidas', urgente: 'Urgentes', proximo: 'Próximas', programado: 'Programadas' };
  const etiquetas = { vencido: 'Declaración vencida', urgente: 'Atención urgente', proximo: 'Próxima declaración', programado: 'Programada' };
  const tipos = { iva_mensual: 'IVA mensual', iva_semestral: 'IVA semestral', renta_anual: 'Renta anual' };
  let datos, filtro = '', cargando = false;
  const normalizar = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const plazo = d => d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : d < 0 ? `Hace ${-d} día${d === -1 ? '' : 's'}` : `En ${d} días`;
  function pintar() {
    const buscar = normalizar($('mc-buscar').value);
    const filas = datos.clientes.filter(c => (!filtro || c.nivel === filtro) && normalizar(`${c.cliente_nombre} ${c.documento}`).includes(buscar));
    $('mc-periodo').textContent = `Hasta ${formatearFecha(datos.hasta)} · Aviso con ${datos.dias_aviso} días de anticipación`;
    $('mc-niveles').innerHTML = Object.entries(niveles).map(([nivel, etiqueta]) => `<button type="button" data-nivel="${nivel}" aria-pressed="${filtro === nivel}" class="mc-color mc-tarjeta mc-filtro border border-outline-variant p-4 rounded-xl text-left"><span class="block text-sm mc-etiqueta font-semibold">${etiqueta}</span><span class="block text-2xl font-bold mt-1">${datos.resumen[nivel]}</span></button>`).join('');
    $('mc-niveles').querySelectorAll('button').forEach(b => b.addEventListener('click', () => { filtro = filtro === b.dataset.nivel ? '' : b.dataset.nivel; pintar(); }));
    $('mc-resumen').textContent = `${filas.length} de ${datos.clientes.length} clientes · Primero los más urgentes`;
    $('mc-grid').innerHTML = filas.map(c => `<button type="button" data-mc-cliente="${c.cliente_id}" data-nivel="${c.nivel}" class="mc-color mc-tarjeta flex flex-col items-stretch border border-outline-variant rounded-xl p-5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
      <span class="flex justify-between gap-3 items-start"><span class="mc-etiqueta text-xs font-semibold uppercase">${etiquetas[c.nivel]}</span><span class="mc-etiqueta text-sm font-semibold">${plazo(c.dias_restantes)}</span></span>
      <span class="block font-semibold text-lg mt-3 break-words">${h(c.cliente_nombre)}</span><span class="block text-xs text-on-surface-variant mt-1">${h(c.documento)}</span>
      <span class="block text-sm mt-4">${h(tipos[c.tipo_declaracion] || c.tipo_declaracion)} · ${c.periodo_mes ? `${String(c.periodo_mes).padStart(2, '0')}/` : ''}${c.periodo_anio}</span>
      <span class="block text-sm font-semibold mt-2">Atención: ${formatearFecha(c.fecha_atencion)}</span>
      ${c.fecha_vencimiento !== c.fecha_atencion ? `<span class="block text-xs text-on-surface-variant mt-1">Vencimiento: ${formatearFecha(c.fecha_vencimiento)}</span>` : ''}
      <span class="block mt-auto pt-4"><span class="flex items-center justify-between gap-2 pt-3 border-t border-outline-variant text-xs"><span>${c.declaraciones_pendientes} declaración${c.declaraciones_pendientes === 1 ? '' : 'es'} pendiente${c.declaraciones_pendientes === 1 ? '' : 's'}</span><span class="font-semibold text-primary">Abrir agenda →</span></span></span>
    </button>`).join('');
    $('mc-grid').querySelectorAll('[data-mc-cliente]').forEach(b => b.addEventListener('click', () => {
      const c = filas.find(c => String(c.cliente_id) === b.dataset.mcCliente);
      const [anio, mes] = c.fecha_atencion.split('-');
      window.electronAPI.navegar(`calendario.html?cliente_id=${c.cliente_id}&anio=${anio}&mes=${Number(mes)}`);
    }));
    $('mc-vacio').classList.toggle('hidden', filas.length !== 0);
    $('mc-vacio').textContent = datos.clientes.length ? 'No hay clientes con estos filtros.' : 'No hay declaraciones pendientes próximas.';
  }
  async function cargar() {
    if (cargando) return;
    cargando = true; $('mc-actualizar').disabled = true; $('mc-error').classList.add('hidden');
    $('mc-cargando').classList.remove('hidden');
    try { datos = await api.mapaClientes(clienteId); pintar(); $('mc-resultados').classList.remove('hidden'); }
    catch (error) { $('mc-resultados').classList.add('hidden'); $('mc-error').textContent = 'No se pudo cargar el mapa: ' + error.message; $('mc-error').classList.remove('hidden'); }
    finally { cargando = false; $('mc-actualizar').disabled = false; $('mc-cargando').classList.add('hidden'); }
  }
  $('mc-buscar').addEventListener('input', pintar);
  $('mc-todos').addEventListener('click', () => { filtro = ''; $('mc-buscar').value = ''; pintar(); });
  $('mc-actualizar').addEventListener('click', cargar);
  const intervalo = setInterval(() => { if (!document.hidden) cargar(); }, 60000);
  window.addEventListener('beforeunload', () => clearInterval(intervalo));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar(); });
  await cargar();
})();
