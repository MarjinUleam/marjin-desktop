(async function iniciarAvisoDeclaraciones() {
  const usuario = await requerirSesion();
  if (!usuario || usuario.rol !== 'gerente') return;
  const texto = document.getElementById('aviso-declaraciones-texto');
  const icono = document.getElementById('aviso-declaraciones-icono');
  document.getElementById('aviso-declaraciones-mapa').addEventListener('click', () => window.electronAPI.navegar('mapa_clientes.html'));
  let cargando = false;
  async function cargar() {
    if (cargando) return;
    cargando = true;
    try {
      const datos = await api.mapaClientes();
      const { vencido, urgente, proximo } = datos.resumen;
      const total = vencido + urgente + proximo;
      texto.textContent = total ? `${total} cliente${total === 1 ? '' : 's'} requiere${total === 1 ? '' : 'n'} atención${vencido ? ` · ${vencido} con declaraciones vencidas` : ''}` : 'Sin declaraciones próximas que requieran alerta.';
      icono.textContent = total ? 'warning' : 'check_circle';
      icono.classList.toggle('text-error', total > 0);
      icono.classList.toggle('text-primary', total === 0);
    } catch (_) { texto.textContent = 'No se pudieron consultar las declaraciones próximas.'; }
    finally { cargando = false; }
  }
  const intervalo = setInterval(() => { if (!document.hidden) cargar(); }, 60000);
  window.addEventListener('beforeunload', () => clearInterval(intervalo));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar(); });
  await cargar();
})();
