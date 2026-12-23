const coloresPorAccion = {
  crear: 'bg-secondary-container text-on-secondary-container',
  editar: 'bg-tertiary-fixed-dim text-white',
  eliminar: 'bg-error-container text-on-error-container',
  reasignar: 'bg-tertiary-fixed-dim text-white',
  anular: 'bg-error-container text-on-error-container',
  exportar: 'bg-primary-container text-on-primary',
};

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;

  // Protección extra en el frontend: si alguien que no es Administrador
  // llega a esta URL directamente, lo mandamos a su pantalla principal. El
  // backend igual lo bloquearía (requerir_administrador), pero así evitamos
  // mostrarle siquiera la pantalla vacía.
  if (usuario.rol !== 'administrador') {
    await window.electronAPI.navegar(usuario.rol === 'gerente' ? 'dashboard_gerente.html' : 'avances.html');
    return;
  }

  document.getElementById('filtro-accion').addEventListener('change', cargarAuditoria);
  document.getElementById('filtro-tabla').addEventListener('change', cargarAuditoria);

  await cargarAuditoria();
})();

async function cargarAuditoria() {
  const accion = document.getElementById('filtro-accion').value;
  const tabla_afectada = document.getElementById('filtro-tabla').value;

  try {
    const registros = await api.listarAuditoria({ accion, tabla_afectada });
    pintarTabla(registros);
    document.getElementById('contador-registros').textContent = `Mostrando ${registros.length} registro(s).`;
  } catch (error) {
    mostrarError('No se pudo cargar la auditoría: ' + error.message, 'mensaje-error');
  }
}

function pintarTabla(registros) {
  const tbody = document.getElementById('tabla-auditoria');
  if (registros.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="p-4 text-center text-on-surface-variant">No hay registros con estos filtros.</td></tr>';
    return;
  }

  tbody.innerHTML = registros
    .map(
      (r) => `
    <tr class="hover:bg-surface-container-low">
      <td class="p-3 font-medium">${escaparHtml(r.usuario_nombre || `Usuario #${r.usuario_id}`)}</td>
      <td class="p-3"><span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${coloresPorAccion[r.accion] || 'bg-surface-container-low text-on-surface-variant'}">${r.accion}</span></td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(r.tabla_afectada)}</td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(r.detalle || '—')}</td>
      <td class="p-3 text-on-surface-variant">${formatearFechaHora(r.fecha)}</td>
    </tr>`
    )
    .join('');
}

