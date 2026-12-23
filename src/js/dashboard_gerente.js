async function cargarTrabajoEquipo() {
  const panel = document.getElementById('rs-trabajo');
  if (!panel || !panel.open) return;
  try {
    document.getElementById('rs-error-trabajo').classList.add('hidden');
    const [tareas, configuracion] = await Promise.all([
      api.listarTareas(),
      api.obtenerConfiguracion().catch(() => ({ dias_aviso_vencimiento: 7 })),
    ]);

    // --- KPIs ---
    // Una tarea con los requisitos listos sigue pendiente: falta declararla.
    const pendientes = tareas.filter((t) => ['pendiente', 'en_proceso', 'requisitos_listos'].includes(t.estado));
    document.getElementById('kpi-tareas-pendientes').textContent = pendientes.length;
    const porDeclarar = tareas.filter((t) => t.estado === 'requisitos_listos').length;
    document.getElementById('kpi-por-declarar').textContent = porDeclarar;

    const diasAviso = configuracion.dias_aviso_vencimiento;

    // Los vencimientos vienen sin hora ("2026-09-16"): se comparan como texto
    // contra hoy y el límite en hora local. Con Date se leerían como medianoche
    // UTC y una tarea que vence HOY quedaría fuera de "próximos vencimientos".
    const hoy = hoyISO();
    const limiteAviso = new Date();
    limiteAviso.setDate(limiteAviso.getDate() + diasAviso);
    const limiteISO = fechaISOLocal(limiteAviso);
    const proximosVencimientos = tareas.filter(
      (t) => t.fecha_vencimiento && t.fecha_vencimiento >= hoy && t.fecha_vencimiento <= limiteISO && !['completada', 'cancelada'].includes(t.estado)
    );
    document.getElementById('kpi-vencimientos').textContent = proximosVencimientos.length;


    // --- Tabla de tareas urgentes: las 5 más próximas a vencer, sin completar ---
    const urgentes = tareas
      .filter((t) => !['completada', 'cancelada'].includes(t.estado) && t.fecha_vencimiento)
      .sort((a, b) => new Date(a.fecha_vencimiento) - new Date(b.fecha_vencimiento))
      .slice(0, 5);

    const tbody = document.getElementById('tabla-tareas-urgentes');
    if (urgentes.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" class="p-4 text-center text-on-surface-variant">Sin tareas con vencimiento.</td></tr>';
    } else {
      tbody.innerHTML = urgentes
        .map(
          (t) => `
        <tr class="hover:bg-surface-container-low cursor-pointer" data-nav="detalle_tarea.html?id=${t.id}">
          <td class="p-3 font-medium"><div class="flex items-center gap-2"><span>${escaparHtml(t.titulo)}</span></div></td>
          <td class="p-3 text-on-surface-variant">${escaparHtml(t.usuario_asignado_nombre || `Usuario #${t.usuario_asignado_id}`)}</td>
          <td class="p-3">${badgeEstado(t.estado)}</td>
          <td class="p-3 ${t.fecha_vencimiento < hoy ? 'text-error font-semibold' : 'text-on-surface-variant'}">${formatearFecha(t.fecha_vencimiento)}</td>
        </tr>`
        )
        .join('');

      // Re-adjuntar navegación a las filas recién insertadas
      tbody.querySelectorAll('[data-nav]').forEach((fila) => {
        fila.addEventListener('click', () => {
          const [pagina, query] = fila.dataset.nav.split('?');
          window.electronAPI.navegar(pagina + (query ? '?' + query : ''));
        });
      });
    }
  } catch (error) {
    const el = document.getElementById('rs-error-trabajo');
    el.textContent = 'No se pudieron cargar los datos: ' + error.message;
    el.classList.remove('hidden');
  }
}
document.getElementById('rs-trabajo')?.addEventListener('toggle', cargarTrabajoEquipo);
