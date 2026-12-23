/** Trabajo mensual por cliente: conserva períodos y registra cada cambio. */
const ControlAvances = (() => {
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const PASOS = { facturas: 'Facturas descargadas', compras: 'Compras subidas', ventas: 'Ventas registradas', retenciones: 'Retenciones', conciliacion: 'Conciliación', contabilidad: 'Transferencia a contabilidad' };
  const ESTADOS = { pendiente: 'Pendiente', en_proceso: 'En proceso', completado: 'Completado', sin_documentos: 'Revisado: sin documentos', no_aplica: 'No aplica', bloqueado: 'Bloqueado' };
  const GRUPOS = { todos: 'Todos', empresas: 'Empresas', mensual: 'Mensuales', semestral: 'Semestrales', otros: 'Otros clientes' };
  const RESUMEN = { revisado: 'Mes revisado', revision: 'En revisión', pendiente: 'Sin empezar', en_proceso: 'En preparación', listo: 'Listos para revisión', bloqueado: 'Con bloqueos' };
  const campo = 'px-3 py-2 bg-surface-container-low border border-outline-variant rounded-DEFAULT text-sm';
  let raiz, usuario, filas = [], iniciado = false, cargando = false, ocupado = false, peticion = 0;
  let grupo = 'todos', estado = '', texto = '', aportante = '', seleccionado = null;
  let alCerrarFoco = null, historialPeticion = 0, avisoTemporizador = null, baseEditor = null, sincronizando = false;
  const observacionesAbiertas = new Set();
  const hoy = new Date();
  const url = new URLSearchParams(window.location.search);
  let clienteFiltro = url.get('cliente_id');
  estado = url.get('estado') || '';
  texto = (url.get('buscar') || '').trim().toLowerCase();
  let anio = Number(url.get('anio')) || hoy.getFullYear(), mes = Number(url.get('mes')) || hoy.getMonth() + 1;
  if (!Number.isInteger(anio) || anio < 2000 || anio > 2100) anio = hoy.getFullYear();
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) mes = hoy.getMonth() + 1;
  const $ = (id) => document.getElementById(id);
  const h = (valor) => escaparHtml(valor);
  const claseEstado = (v) => v === 'bloqueado' ? 'bg-error-container text-on-error-container' :
    ['completado', 'sin_documentos', 'no_aplica', 'listo'].includes(v) ? 'bg-primary-container text-on-primary-container' :
    v === 'en_proceso' ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-low text-on-surface-variant';
  const opciones = (valores, valor) => Object.entries(valores).map(([v, e]) => `<option value="${h(v)}" ${String(valor) === v ? 'selected' : ''}>${h(e)}</option>`).join('');

  function iniciar(elemento, sesion, referencia = null) {
    if (iniciado) return;
    raiz = elemento; usuario = sesion;
    if (!usuario || !['gerente', 'trabajador'].includes(usuario.rol)) return;
    if (referencia) { anio = referencia.anio; mes = referencia.mes; texto = referencia.ruc.toLowerCase(); }
    iniciado = true;
    raiz.innerHTML = `
      <section class="bg-surface-container-lowest border border-outline-variant rounded-xl p-5 space-y-4">
        <div class="flex flex-wrap justify-between gap-4 items-start">
          <div><div class="flex items-center gap-2"><span class="material-symbols-outlined text-primary">fact_check</span><h3 class="font-semibold text-lg">Control de avances</h3></div>
            <details class="ayuda-contextual mt-1"><summary>Ayuda de avances</summary><div>
              <p>Selecciona el mes trabajado y actualiza cada paso. El detalle conserva observaciones, autora e historial.</p>
              <p>«Sin documentos» significa que se revisó y no hubo documentos. Los bloqueos requieren indicar el motivo.</p>
              <p>La revisión del mes comprueba solo el mes seleccionado. La declaración semestral exige seis meses completos y se envía por separado. La presentación corresponde al gerente.</p>
            </div></details>
          </div>
          <div class="flex items-end gap-2">
            <div><label for="av-mes" class="block text-xs text-on-surface-variant mb-1">Mes de trabajo</label><select id="av-mes" class="${campo}">${MESES.map((m, i) => `<option value="${i + 1}" ${mes === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
            <div><label for="av-anio" class="block text-xs text-on-surface-variant mb-1">Año</label><input id="av-anio" type="number" min="2000" max="2100" value="${anio}" class="w-24 ${campo}"></div>
            <button id="av-recargar" type="button" class="p-2 border border-outline-variant rounded-DEFAULT text-on-surface-variant hover:bg-surface-container-low" aria-label="Recargar avances"><span class="material-symbols-outlined text-lg">refresh</span></button>
          </div>
        </div><div id="av-resumen" class="grid grid-cols-2 lg:grid-cols-4 gap-3"></div>
      </section>
      <div class="flex flex-wrap gap-2 items-center"><div id="av-grupos" class="flex flex-wrap gap-1" role="group" aria-label="Tipo de cliente"></div><span id="av-total" class="ml-auto text-xs text-on-surface-variant"></span></div>
      <div class="flex flex-wrap gap-3 items-center"><input id="av-buscar" type="search" value="${h(texto)}" placeholder="Buscar cliente o RUC…" aria-label="Buscar cliente o RUC" class="flex-1 min-w-[200px] ${campo}"><select id="av-estado" aria-label="Estado de preparación" class="${campo}"><option value="">Todos los estados</option>${opciones(RESUMEN, estado)}</select>${usuario.rol === 'gerente' ? `<select id="av-aportante" aria-label="Persona que aportó" class="${campo}"><option value="">Todos los aportantes</option></select>` : ''}</div>
      <div id="av-mensaje" role="status" aria-live="polite" class="hidden text-sm rounded-DEFAULT px-4 py-3"></div>
      <div id="av-contenido" aria-live="polite"></div>`;
    crearEditor();
    $('av-mes').addEventListener('change', cambiarPeriodo);
    $('av-anio').addEventListener('change', cambiarPeriodo);
    $('av-recargar').addEventListener('click', sincronizar);
    window.addEventListener('focus', sincronizar);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
    const reloj = setInterval(sincronizar, 15000);
    window.addEventListener('pagehide', () => clearInterval(reloj), { once: true });
    $('av-buscar').addEventListener('input', (e) => { clienteFiltro = null; texto = e.target.value.trim().toLowerCase(); pintar(); });
    $('av-estado').addEventListener('change', (e) => { estado = e.target.value; pintar(); });
    $('av-aportante')?.addEventListener('change', (e) => { aportante = e.target.value; pintar(); });
    cargar();
  }

  function cambiarPeriodo() {
    if (ocupado) return;
    const nuevoAnio = Number($('av-anio').value);
    if (!Number.isInteger(nuevoAnio) || nuevoAnio < 2000 || nuevoAnio > 2100) {
      avisar('Selecciona un año entre 2000 y 2100.', true); $('av-anio').value = anio; return;
    }
    anio = nuevoAnio; mes = Number($('av-mes').value); cerrarEditor(); cargar();
  }

  function avisar(mensaje, error = false) {
    clearTimeout(avisoTemporizador);
    const el = $('av-mensaje'); el.textContent = mensaje;
    el.className = `text-sm rounded-DEFAULT px-4 py-3 ${error ? 'bg-error-container text-on-error-container' : 'fixed bottom-8 right-6 z-50 shadow-lg bg-primary-container text-on-primary-container'}`;
    if (!error) avisoTemporizador = setTimeout(() => el.classList.add('hidden'), 4000);
  }

  async function cargar() {
    if (ocupado) return;
    const turno = ++peticion; cargando = true; filas = [];
    $('av-mensaje').classList.add('hidden'); pintar();
    try {
      const datos = await api.listarAvances(anio, mes);
      if (turno !== peticion) return;
      filas = datos;
    } catch (error) {
      if (turno === peticion) avisar('No se pudieron cargar los avances: ' + error.message, true);
    } finally { if (turno === peticion) { cargando = false; pintar(); } }
  }

  function coincideEstado(f, valor) {
    const enRevision = f.revision_estado === 'en_revision';
    if (valor === 'revisado') return f.revision_estado === 'revisado';
    if (valor === 'revision') return enRevision;
    if (valor === 'listo') return f.estado === 'listo' && !enRevision && f.revision_estado !== 'revisado' && !f.declaraciones.some((d) => d.declarado);
    return f.estado === valor;
  }

  function filtrar(datos) {
    return datos.filter((f) => (!clienteFiltro || String(f.cliente_id) === clienteFiltro) && (grupo === 'todos' || f.grupo === grupo) && (!estado || coincideEstado(f, estado)) &&
      (!aportante || (f.aportantes || []).some((persona) => String(persona.id) === aportante)) && (!texto || `${f.cliente_nombre} ${f.ruc}`.toLowerCase().includes(texto)));
  }

  function recordarObservaciones(panel) {
    if (!panel.isConnected) return;
    const clave = panel.dataset.observacionesPanel;
    if (panel.open) observacionesAbiertas.add(clave);
    else observacionesAbiertas.delete(clave);
  }

  function pintar() {
    $('av-contenido').querySelectorAll('[data-observaciones-panel]').forEach(recordarObservaciones);
    const filtroAportante = $('av-aportante');
    if (filtroAportante && !cargando) {
      const personas = new Map(filas.flatMap((f) => (f.aportantes || []).map((persona) => [persona.id, persona.nombre])));
      const html = '<option value="">Todos los aportantes</option>' + [...personas].sort((a, b) => a[1].localeCompare(b[1], 'es')).map(([id, nombre]) => `<option value="${id}">${h(nombre)}</option>`).join('');
      if (filtroAportante.innerHTML !== html) filtroAportante.innerHTML = html;
      if (!personas.has(Number(aportante))) aportante = '';
      filtroAportante.value = aportante;
    }
    $('av-resumen').innerHTML = Object.entries(RESUMEN).filter(([clave]) => clave !== 'revisado' && clave !== (usuario.rol === 'gerente' ? 'pendiente' : 'revision')).map(([clave, etiqueta]) => `<button type="button" data-resumen="${clave}" aria-pressed="${estado === clave}" class="text-left rounded-xl border ${estado === clave ? 'border-primary bg-primary-container' : 'border-outline-variant bg-surface'} p-3 hover:border-primary"><span class="block text-xs text-on-surface-variant">${etiqueta}</span><span class="block text-2xl font-semibold mt-1 ${clave === 'bloqueado' ? 'text-error' : 'text-on-surface'}">${filas.filter((f) => coincideEstado(f, clave)).length}</span></button>`).join('');
    $('av-resumen').querySelectorAll('[data-resumen]').forEach((b) => b.addEventListener('click', () => { estado = estado === b.dataset.resumen ? '' : b.dataset.resumen; $('av-estado').value = estado; pintar(); }));
    $('av-grupos').innerHTML = Object.entries(GRUPOS).map(([clave, etiqueta]) => `<button type="button" data-grupo="${clave}" aria-pressed="${grupo === clave}" class="px-3 py-1.5 rounded-full text-xs font-semibold ${grupo === clave ? 'bg-primary text-white' : 'border border-outline-variant text-on-surface-variant hover:bg-surface-container-low'}">${etiqueta}</button>`).join('');
    $('av-grupos').querySelectorAll('[data-grupo]').forEach((b) => b.addEventListener('click', () => { grupo = b.dataset.grupo; pintar(); }));
    const visibles = filtrar(filas);
    $('av-total').textContent = `${visibles.length} de ${filas.length} clientes · ${MESES[mes - 1]} ${anio}`;
    if (cargando) { $('av-contenido').innerHTML = '<div class="p-10 text-center text-on-surface-variant bg-surface-container-lowest border border-outline-variant rounded-xl">Cargando el trabajo del mes…</div>'; return; }
    if (!visibles.length) { $('av-contenido').innerHTML = '<div class="p-10 text-center bg-surface-container-lowest border border-outline-variant rounded-xl"><span class="material-symbols-outlined text-3xl text-on-surface-variant">folder_open</span><p class="font-medium mt-2">Sin clientes en este período o filtro.</p></div>'; return; }
    $('av-contenido').innerHTML = `<div class="bg-surface-container-lowest border border-outline-variant rounded-xl overflow-hidden"><div class="overflow-x-auto"><table class="av-tabla w-full text-left text-sm border-collapse"><thead class="bg-surface border-b border-outline-variant"><tr><th class="p-3 av-cliente">Cliente</th>${Object.values(PASOS).slice(0, 4).map((e) => `<th class="p-3 text-xs font-semibold text-on-surface-variant">${e}</th>`).join('')}<th class="p-3 text-xs font-semibold text-on-surface-variant">Preparación</th><th class="p-3 text-right text-xs font-semibold text-on-surface-variant">Detalle</th></tr></thead><tbody class="divide-y divide-outline-variant">${visibles.map(filaHtml).join('')}</tbody></table></div></div>`;
    $('av-contenido').querySelectorAll('[data-observaciones-panel]').forEach((panel) => {
      panel.addEventListener('toggle', () => recordarObservaciones(panel));
    });
    $('av-contenido').querySelectorAll('[data-revision]').forEach((b) => b.addEventListener('click', () => { const f = filas.find((fila) => fila.cliente_id === Number(b.dataset.revision)); if (f) mutar(f, () => api.enviarAvanceRevision(f.cliente_id, f.anio, f.mes, f.version), 'Mes enviado a revisión.'); }));
    $('av-contenido').querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => abrirEditor(Number(b.dataset.editar), b.dataset.editarPaso || 'facturas')));
    $('av-contenido').querySelectorAll('[data-paso]').forEach((select) => select.addEventListener('change', () => {
      const fila = filas.find((f) => f.cliente_id === Number(select.dataset.cliente));
      if (select.value === 'bloqueado') { abrirEditor(fila.cliente_id, select.dataset.paso, 'bloqueado'); pintar(); return; }
      guardar(fila, select.dataset.paso, select.value, fila.pasos[select.dataset.paso].observacion);
    }));
  }

  function filaHtml(f) {
    const aportantes = (f.aportantes || []).map((persona) => persona.nombre).join(', ');
    return `<tr data-avance="${f.cliente_id}" class="bg-surface-container-lowest"><td class="p-3 av-cliente"><p class="font-semibold truncate" title="${h(f.cliente_nombre)}">${h(f.cliente_nombre)}</p><p class="text-xs text-on-surface-variant mt-0.5">${h(f.ruc)}</p>${aportantes ? `<p class="av-aportantes-resumen text-xs text-on-surface-variant mt-1 truncate" title="Aportaron: ${h(aportantes)}">Aportaron: ${h(aportantes)}</p>` : ''}</td>
      ${Object.keys(PASOS).slice(0, 4).map((clave) => {
        const p = f.pasos[clave];
        return `<td class="p-3 av-celda align-top"><label class="sr-only" for="av-${f.cliente_id}-${clave}">${h(PASOS[clave])} de ${h(f.cliente_nombre)}</label><select id="av-${f.cliente_id}-${clave}" data-cliente="${f.cliente_id}" data-paso="${clave}" ${!f.editable || ocupado ? 'disabled' : ''} class="w-full px-2 py-1.5 rounded-DEFAULT text-xs font-medium border border-transparent ${claseEstado(p.estado)}">${opciones(ESTADOS, p.estado)}</select></td>`;
      }).join('')}<td class="p-3"><span class="inline-block px-2 py-1 rounded-full text-[11px] font-semibold ${claseEstado(f.estado)}">${RESUMEN[f.estado]}</span><p class="text-xs text-on-surface-variant mt-2">${f.completados}/${f.total_pasos} pasos</p><div class="av-progreso w-full bg-surface-container-high rounded-full mt-1 overflow-hidden"><div class="h-full bg-primary rounded-full" style="width:${Math.round(f.completados / f.total_pasos * 100)}%"></div></div>${puedeEnviarRevision(f) ? `<button type="button" data-revision="${f.cliente_id}" class="text-xs text-primary font-semibold mt-2">Enviar mes a revisión</button>` : ''}${f.declaraciones.some((d) => d.declarado) ? '<p class="text-xs text-primary font-medium mt-2">Declaración presentada</p>' : f.revision_estado === 'revisado' ? '<p class="text-xs text-primary mt-2">Mes revisado</p>' : f.revision_estado === 'en_revision' ? `<p class="text-xs text-primary mt-2">Mes en revisión</p>${usuario.rol === 'gerente' ? `<button type="button" data-editar="${f.cliente_id}" class="text-xs text-primary font-semibold mt-1">Revisar mes</button>` : ''}` : ''}</td><td class="p-3 text-right"><button type="button" data-editar="${f.cliente_id}" class="p-2 rounded-DEFAULT text-primary hover:bg-primary-container" aria-label="Ver avances de ${h(f.cliente_nombre)}"><span class="material-symbols-outlined text-lg">edit_note</span></button></td></tr>${observacionesHtml(f)}`;
  }

  function observacionesHtml(f) {
    const notas = Object.entries(PASOS).filter(([clave]) => f.pasos[clave]?.observacion?.trim());
    if (!notas.length) return '';
    const clavePanel = `${f.anio}-${f.mes}-${f.cliente_id}`;
    return `<tr data-observaciones="${f.cliente_id}" class="bg-surface-container-lowest"><td colspan="7" class="px-3 py-3"><details data-observaciones-panel="${clavePanel}" ${observacionesAbiertas.has(clavePanel) ? 'open' : ''} aria-label="Observaciones de ${h(f.cliente_nombre)}"><summary class="cursor-pointer text-xs font-semibold text-on-surface-variant">Observaciones (${notas.length})</summary><dl class="av-observaciones mt-3">${notas.map(([clave, etiqueta]) => {
      const paso = f.pasos[clave];
      return `<div data-observacion-paso="${clave}" class="av-observacion border-l-2 ${paso.estado === 'bloqueado' ? 'border-error' : 'border-outline-variant'} pl-3"><dt><button type="button" data-editar="${f.cliente_id}" data-editar-paso="${clave}" class="text-xs font-semibold hover:underline ${paso.estado === 'bloqueado' ? 'text-error' : 'text-primary'}">${h(etiqueta)}</button></dt><dd class="av-observacion-texto text-sm text-on-surface mt-1">${h(paso.observacion)}</dd></div>`;
    }).join('')}</dl></details></td></tr>`;
  }

  function crearEditor() {
    const contenedor = document.createElement('div');
    contenedor.id = 'av-modal'; contenedor.className = 'hidden fixed inset-0 z-50 flex justify-end bg-black/40';
    contenedor.innerHTML = `<section role="dialog" aria-modal="true" aria-labelledby="av-editor-titulo" class="av-editor bg-surface-container-lowest h-full shadow-xl flex flex-col">
      <header class="p-5 border-b border-outline-variant flex justify-between items-start gap-3"><div><p id="av-editor-periodo" class="text-xs text-primary font-semibold mb-1"></p><h3 id="av-editor-titulo" class="font-semibold text-lg"></h3><p id="av-editor-ruc" class="text-xs text-on-surface-variant mt-1"></p></div><button id="av-cerrar" type="button" class="p-1 rounded-DEFAULT hover:bg-surface-container-low" aria-label="Cerrar detalle"><span class="material-symbols-outlined">close</span></button></header>
      <div class="flex-1 overflow-y-auto p-5 space-y-5">
        <div id="av-editor-error" role="alert" class="hidden bg-error-container text-on-error-container text-sm px-3 py-2 rounded-DEFAULT"></div>
        <p id="av-solo-lectura" class="hidden text-sm text-on-surface-variant bg-surface-container-low p-3 rounded-DEFAULT">Período declarado. El gerente puede reabrirlo desde la tarea.</p>
        <div id="av-conflicto" class="hidden text-sm border border-outline-variant rounded-DEFAULT p-3"></div>
        <form id="av-form" class="space-y-3">
          <div><label for="av-editor-paso" class="block text-xs font-medium mb-1">Paso de trabajo</label><select id="av-editor-paso" class="w-full ${campo}">${opciones(PASOS)}</select></div>
          <div><label for="av-editor-estado" class="block text-xs font-medium mb-1">Estado</label><select id="av-editor-estado" class="w-full ${campo}">${opciones(ESTADOS)}</select></div>
          <div><label for="av-editor-nota" class="block text-xs font-medium mb-1">Observación</label><textarea id="av-editor-nota" rows="3" maxlength="2000" placeholder="Motivo del bloqueo u observación" class="w-full ${campo}"></textarea></div>
          <p id="av-editor-autora" class="text-xs text-on-surface-variant"></p>
          <div class="flex justify-end"><button id="av-guardar" type="submit" class="bg-primary text-white px-4 py-2 rounded-DEFAULT text-sm font-semibold">Guardar avance</button></div>
        </form>
        <details class="border-t border-outline-variant pt-4"><summary class="cursor-pointer text-sm font-semibold">Todos los pasos</summary><div id="av-pasos-extra" class="space-y-2 mt-3"></div></details>
        <section class="border-t border-outline-variant pt-4"><h4 class="text-sm font-semibold mb-2">Revisión del mes</h4><p id="av-revision-info" class="text-xs text-on-surface-variant"></p><button id="av-revision" type="button" class="disabled:opacity-50 disabled:cursor-not-allowed mt-3 border border-primary text-primary px-3 py-2 rounded-DEFAULT text-sm font-semibold hover:bg-primary-container">Enviar mes a revisión</button><button id="av-marcar-revisado" type="button" class="disabled:opacity-50 disabled:cursor-not-allowed hidden mt-3 bg-primary text-on-primary px-3 py-2 rounded-DEFAULT text-sm font-semibold">Marcar mes como revisado</button></section>
        <details class="border-t border-outline-variant pt-4"><summary class="text-sm font-semibold cursor-pointer">Declaración tributaria</summary><div id="av-declaraciones" class="space-y-2 mt-3"></div><p id="av-declaracion-ayuda" class="text-xs text-on-surface-variant mt-2"></p><button id="av-declaracion-revision" type="button" class="disabled:opacity-50 disabled:cursor-not-allowed mt-3 border border-outline-variant text-primary px-3 py-2 rounded-DEFAULT text-sm font-semibold hover:bg-primary-container">Enviar declaración a revisión</button></details>
        <section class="border-t border-outline-variant pt-4"><h4 class="text-sm font-semibold">Quiénes aportaron este mes</h4><div id="av-aportantes" class="text-sm text-on-surface-variant mt-3"></div></section>
        <details id="av-legacy" class="hidden border-t border-outline-variant pt-4"><summary class="cursor-pointer text-sm font-semibold">Notas del control anterior</summary><p class="text-xs text-on-surface-variant mt-2">Referencia histórica. Estas notas no se asignaron automáticamente a un mes.</p><div id="av-legacy-notas" class="space-y-3 mt-3"></div></details>
        <details class="border-t border-outline-variant pt-4"><summary class="cursor-pointer text-sm font-semibold">Historial del mes</summary><div id="av-historial" class="space-y-3 mt-3"></div></details>
      </div></section>`;
    document.body.appendChild(contenedor);
    $('av-cerrar').addEventListener('click', cerrarEditor);
    contenedor.addEventListener('click', (e) => { if (e.target === contenedor) cerrarEditor(); });
    contenedor.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); cerrarEditor(); }
      if (e.key === 'Tab') {
        const controles = [...contenedor.querySelectorAll('button, input, select, textarea, summary')].filter((el) => !el.disabled && el.checkVisibility());
        const primero = controles[0], ultimo = controles.at(-1);
        if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo?.focus(); }
        else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero?.focus(); }
      }
    });
    $('av-editor-paso').addEventListener('change', llenarPaso);
    $('av-form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (seleccionado) guardar(seleccionado, $('av-editor-paso').value, $('av-editor-estado').value, $('av-editor-nota').value);
    });
    $('av-revision').addEventListener('click', enviarRevision);
    $('av-marcar-revisado').addEventListener('click', aprobarMes);
    $('av-declaracion-revision').addEventListener('click', enviarDeclaracion);
  }

  function abrirEditor(id, paso = 'facturas', nuevoEstado = null) {
    if (ocupado) return;
    seleccionado = filas.find((f) => f.cliente_id === id);
    if (!seleccionado) return;
    alCerrarFoco = document.activeElement;
    $('av-modal').classList.remove('hidden'); $('av-editor-error').classList.add('hidden');
    $('av-editor-paso').value = paso; pintarEditor();
    if (nuevoEstado) $('av-editor-estado').value = nuevoEstado;
    $('av-cerrar').focus(); cargarHistorial();
  }

  function pintarEditor() {
    const f = seleccionado;
    if (!f) return;
    $('av-editor-titulo').textContent = f.cliente_nombre;
    $('av-editor-ruc').textContent = f.ruc;
    $('av-editor-periodo').textContent = `${MESES[f.mes - 1]} ${f.anio} · ${GRUPOS[f.grupo]}`;
    $('av-solo-lectura').classList.toggle('hidden', f.editable);
    $('av-aportantes').textContent = (f.aportantes || []).map((persona) => persona.nombre).join(', ') || 'Sin aportes registrados.';
    $('av-editor-estado').disabled = !f.editable || ocupado;
    $('av-editor-nota').disabled = !f.editable || ocupado;
    $('av-guardar').disabled = !f.editable || ocupado;
    $('av-revision').disabled = !puedeEnviarRevision(f) || ocupado;
    $('av-marcar-revisado').classList.toggle('hidden', usuario.rol !== 'gerente' || f.revision_estado !== 'en_revision');
    $('av-marcar-revisado').disabled = !f.editable || ocupado;
    $('av-revision-info').textContent = f.revision_estado === 'revisado'
      ? `Mes revisado por ${f.revision_revisada_por?.nombre || 'la gerente'} · ${formatearFechaHora(f.revision_revisada_en)}`
      : f.revision_estado === 'en_revision' ? `Enviado por ${f.revision_enviada_por?.nombre || 'el equipo'} · ${formatearFechaHora(f.revision_enviada_en)}` : 'Este mes aún no se ha enviado a revisión.';
    $('av-declaracion-revision').classList.toggle('hidden', !f.puede_vincular && !f.declaraciones.length);
    $('av-declaracion-revision').disabled = ocupado || !puedeEnviarDeclaracion(f);
    $('av-declaracion-revision').textContent = f.grupo === 'semestral' ? 'Enviar semestre a revisión' : 'Enviar declaración a revisión';
    $('av-declaracion-ayuda').textContent = f.grupo === 'semestral' ? 'Para enviar la declaración del semestre deben estar completos los seis meses.' : '';

    llenarPaso();
    $('av-pasos-extra').innerHTML = Object.entries(PASOS).map(([clave, etiqueta]) => `<button type="button" data-extra="${clave}" class="flex w-full justify-between items-center gap-3 text-left px-3 py-2 bg-surface rounded-DEFAULT border border-outline-variant text-xs hover:border-primary"><span>${etiqueta}</span><span class="px-2 py-1 rounded-full ${claseEstado(f.pasos[clave].estado)}">${ESTADOS[f.pasos[clave].estado]}</span></button>`).join('');
    $('av-pasos-extra').querySelectorAll('[data-extra]').forEach((b) => b.addEventListener('click', () => {
      if (ocupado) return; $('av-editor-paso').value = b.dataset.extra; llenarPaso(); $('av-editor-estado').focus();
    }));
    $('av-declaraciones').innerHTML = f.declaraciones.length ? f.declaraciones.map((d) => `<div class="flex items-center justify-between gap-3 text-sm"><span>${h(d.titulo)}<span class="block text-xs text-on-surface-variant">${d.fecha_vencimiento ? `Vence ${formatearFecha(d.fecha_vencimiento)} · ` : ''}${d.declarado ? 'Presentada' : d.estado === 'requisitos_listos' ? 'En revisión' : 'Pendiente de preparación'}</span></span>${d.puede_abrir ? `<button type="button" data-tarea="${d.id}" class="text-primary text-xs font-semibold">Documentos y comentarios</button>` : ''}</div>`).join('') : `<p class="text-sm text-on-surface-variant">${f.puede_vincular ? 'La declaración se vinculará al enviar su preparación a revisión.' : 'Este cliente no tiene una obligación de IVA configurada para vincular.'}</p>`;
    $('av-declaraciones').querySelectorAll('[data-tarea]').forEach((b) => b.addEventListener('click', () => { if (!ocupado) window.electronAPI.navegar(`detalle_tarea.html?id=${b.dataset.tarea}`); }));
    $('av-legacy').classList.toggle('hidden', !f.notas_anteriores.length);
    $('av-legacy-notas').innerHTML = f.notas_anteriores.map((n) => `<div class="text-xs bg-surface-container-low rounded-DEFAULT p-3"><p class="font-semibold">${h(n.titulo)}</p>${Object.entries(n.notas).map(([k, v]) => `<p class="mt-1 whitespace-pre-wrap"><span class="font-medium">${h(k)}:</span> ${h(v)}</p>`).join('')}</div>`).join('');
  }

  function puedeEnviarRevision(f) {
    return f.editable && f.estado === 'listo' && !['en_revision', 'revisado'].includes(f.revision_estado);
  }

  function puedeEnviarDeclaracion(f) {
    return f.editable && f.estado === 'listo' && (f.declaraciones.length ? !f.declaraciones.every((d) => d.estado === 'requisitos_listos') : f.puede_vincular);
  }

  function llenarPaso() {
    if (!seleccionado) return;
    const p = seleccionado.pasos[$('av-editor-paso').value];
    baseEditor = structuredClone(p);
    $('av-conflicto').classList.add('hidden');
    $('av-editor-estado').value = p.estado; $('av-editor-nota').value = p.observacion;
    $('av-editor-autora').textContent = p.usuario_nombre ? `${p.usuario_nombre} · ${formatearFechaHora(p.actualizado_en)}` : 'Sin registrar';
  }

  function cerrarEditor() {
    if (ocupado) return;
    $('av-modal').classList.add('hidden'); seleccionado = null; ++historialPeticion;
    if (alCerrarFoco?.isConnected) alCerrarFoco.focus();
  }

  function bloquear(valor) {
    ocupado = valor;
    ['av-mes', 'av-anio', 'av-recargar', 'av-cerrar', 'av-editor-paso'].forEach((id) => { $(id).disabled = valor; });
    $('av-guardar').textContent = valor ? 'Guardando…' : 'Guardar avance'; pintar();
    if (seleccionado) {
      $('av-editor-estado').disabled = valor || !seleccionado.editable;
      $('av-editor-nota').disabled = valor || !seleccionado.editable;
      $('av-guardar').disabled = valor || !seleccionado.editable;
      $('av-revision').disabled = valor || !puedeEnviarRevision(seleccionado);
      $('av-marcar-revisado').disabled = valor || !seleccionado.editable;
      $('av-declaracion-revision').disabled = valor || !puedeEnviarDeclaracion(seleccionado);
    }
  }

  function reemplazar(f) {
    filas = filas.map((actual) => actual.cliente_id === f.cliente_id ? f : actual);
    if (seleccionado?.cliente_id === f.cliente_id) { seleccionado = f; pintarEditor(); cargarHistorial(); }
    pintar();
  }

  async function mutar(fila, accion, mensaje) {
    if (ocupado) return;
    ++peticion; bloquear(true); $('av-editor-error').classList.add('hidden');
    try { reemplazar(await accion()); avisar(mensaje); }
    catch (error) {
      avisar(error.message, true); $('av-editor-error').textContent = error.message; $('av-editor-error').classList.remove('hidden');
      // Recargar versión sin reintentar ni borrar la observación escrita en el editor.
      try {
        const actual = await api.obtenerAvance(fila.cliente_id, fila.anio, fila.mes);
        filas = filas.map((f) => f.cliente_id === actual.cliente_id ? actual : f);
        if (seleccionado?.cliente_id === actual.cliente_id) {
          seleccionado = actual;
          if (error.status === 409) {
            const remoto = actual.pasos[$('av-editor-paso').value];
            $('av-conflicto').classList.remove('hidden');
            $('av-conflicto').innerHTML = `<p class="font-semibold">Versión del equipo: ${h(ESTADOS[remoto.estado])}</p><p class="whitespace-pre-wrap mt-1">${h(remoto.observacion || 'Sin observación')}</p><button id="av-aceptar-base" type="button" class="text-primary font-semibold text-xs mt-2">Revisé el cambio; conservar mi borrador</button>`;
            $('av-aceptar-base').addEventListener('click', () => {
              baseEditor = structuredClone(seleccionado.pasos[$('av-editor-paso').value]);
              $('av-conflicto').classList.add('hidden');
              $('av-editor-error').classList.add('hidden');
            });
          }
        }
      } catch (_) {}
    } finally { bloquear(false); }
  }

  async function guardar(fila, paso, nuevoEstado, observacion) {
    if (nuevoEstado === 'bloqueado' && !observacion.trim()) {
      $('av-editor-error').textContent = 'Indica qué impide continuar con este paso.';
      $('av-editor-error').classList.remove('hidden'); $('av-editor-nota').focus(); return;
    }
    await mutar(fila, () => api.guardarPasoAvance(fila.cliente_id, fila.anio, fila.mes, {
      paso, estado: nuevoEstado, observacion: observacion.trim(), version: fila.version,
      anterior: seleccionado?.cliente_id === fila.cliente_id && $('av-editor-paso').value === paso ? baseEditor : fila.pasos[paso],
    }), 'Avance guardado.');
  }

  async function cargarHistorial() {
    const f = seleccionado, turno = ++historialPeticion;
    if (!f) return;
    $('av-historial').textContent = 'Cargando historial…';
    try {
      const registros = await api.historialAvance(f.cliente_id, f.anio, f.mes);
      if (turno !== historialPeticion || seleccionado?.cliente_id !== f.cliente_id) return;
      $('av-historial').innerHTML = registros.length ? registros.map((r) => `<article class="border-l-2 border-outline-variant pl-3"><p class="text-xs font-semibold">${h(r.usuario_nombre)} <span class="font-normal text-on-surface-variant">· ${formatearFechaHora(r.fecha)}</span></p><p class="text-xs text-on-surface-variant mt-1">${h(PASOS[r.paso] || (r.accion === 'colaboradores' ? 'Equipo del mes' : 'Revisión del mes'))}${r.nuevo?.estado ? ` · ${h(ESTADOS[r.anterior?.estado] || '')} → ${h(ESTADOS[r.nuevo.estado])}` : ` · ${h(r.detalle)}`}</p>${r.nuevo?.observacion ? `<p class="text-sm whitespace-pre-wrap mt-1">${h(r.nuevo.observacion)}</p>` : ''}${r.anterior?.observacion && r.anterior.observacion !== r.nuevo?.observacion ? `<details class="mt-1 text-xs text-on-surface-variant"><summary class="cursor-pointer">Ver observación anterior</summary><p class="whitespace-pre-wrap mt-1">${h(r.anterior.observacion)}</p></details>` : ''}</article>`).join('') : '<p class="text-sm text-on-surface-variant">Todavía no hay cambios registrados en este mes.</p>';
      if (registros.length === 200) $('av-historial').insertAdjacentHTML('beforeend', '<p class="text-xs text-on-surface-variant">Se muestran los 200 cambios más recientes.</p>');
    } catch (error) { if (turno === historialPeticion) $('av-historial').textContent = 'No se pudo cargar el historial: ' + error.message; }
  }

  async function enviarRevision() {
    const f = seleccionado;
    if (!f) return;
    await mutar(f, () => api.enviarAvanceRevision(f.cliente_id, f.anio, f.mes, f.version), 'Mes enviado a revisión.');
  }

  async function aprobarMes() {
    const f = seleccionado;
    if (!f || usuario.rol !== 'gerente') return;
    await mutar(f, () => api.revisarMesAvance(f.cliente_id, f.anio, f.mes, f.version), 'Mes revisado.');
  }

  async function enviarDeclaracion() {
    const f = seleccionado;
    if (!f) return;
    await mutar(f, () => api.enviarDeclaracionRevision(f.cliente_id, f.anio, f.mes), 'Preparación de la declaración enviada a revisión.');
  }

  async function sincronizar() {
    if (ocupado || cargando || sincronizando || document.hidden || !iniciado) return;
    // No reemplazar el control que la persona está usando en la tabla.
    if ($('av-contenido').contains(document.activeElement)) return;
    sincronizando = true;
    const turno = peticion, periodoAnio = anio, periodoMes = mes;
    try {
      const datos = await api.listarAvances(periodoAnio, periodoMes);
      if (turno !== peticion || ocupado || anio !== periodoAnio || mes !== periodoMes) return;
      if (JSON.stringify(datos) === JSON.stringify(filas)) return;
      filas = datos;
      if (seleccionado) {
        const actual = filas.find((f) => f.cliente_id === seleccionado.cliente_id);
        if (!actual) { cerrarEditor(); avisar('Ya no tienes acceso a este cliente y mes.', true); }
        else {
          const borrador = { estado: $('av-editor-estado').value, nota: $('av-editor-nota').value, base: baseEditor };
          seleccionado = actual; pintarEditor();
          $('av-editor-estado').value = borrador.estado;
          $('av-editor-nota').value = borrador.nota;
          baseEditor = borrador.base;
          cargarHistorial();
        }
      }
      pintar();
    } catch (_) { /* Una desconexión no descarta el trabajo en pantalla. */ }
    finally { sincronizando = false; }
  }

  return { iniciar };
})();
