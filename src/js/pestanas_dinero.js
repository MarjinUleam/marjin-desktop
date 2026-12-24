// Pestañas de la sección Dinero. Son pantallas separadas que comparten esta
// barra. Se pinta de forma síncrona, como el menú, para que no parpadee.
(function construirPestanasDinero() {
  const contenedor = document.getElementById('pestanas-dinero');
  if (!contenedor || !window.electronAPI) return;

  const rol = window.electronAPI.storeGetSync('usuarioActual')?.rol;
  const actual = window.location.pathname.split('/').pop();
  const pestanas = [
    { pagina: 'dinero.html', icono: 'swap_vert', texto: 'Movimientos' },
    { pagina: 'pagos.html', icono: 'payments', texto: 'Servicios extra' },
    // Muestra saldos: solo Gerente.
    { pagina: 'cuadre.html', icono: 'calculate', texto: 'Cuadre diario', soloGerente: true },
  ].filter((p) => !p.soloGerente || rol === 'gerente');

  contenedor.innerHTML = pestanas
    .map((p) => {
      const activa = p.pagina === actual;
      const estilo = activa
        ? 'border-primary text-primary'
        : 'border-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low';
      return `<button type="button" data-pestana="${p.pagina}" ${activa ? 'aria-current="page"' : ''} class="flex items-center gap-2 px-4 py-3 border-b-2 text-sm font-semibold whitespace-nowrap ${estilo}">
        <span class="material-symbols-outlined text-lg">${p.icono}</span>${p.texto}</button>`;
    })
    .join('');

  contenedor.querySelectorAll('[data-pestana]').forEach((boton) => {
    boton.addEventListener('click', () => {
      if (boton.dataset.pestana !== actual) window.electronAPI.navegar(boton.dataset.pestana);
    });
  });
})();
