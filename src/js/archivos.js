let archivosCache = [];
let usuariosCache = [];
let esGerente = false;
let esGerenteReal = false;
let usuarioActualId = null;

const TIPO_INFO = {
  documento_tarea: { etiqueta: 'Documento de tarea', icono: 'description' },
  comprobante_pago: { etiqueta: 'Comprobante de pago', icono: 'receipt_long' },
  recurso_compartido: { etiqueta: 'Recurso compartido', icono: 'folder_shared' },
};

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;
  // Aquí "gerente" es quien administra archivos y recursos.
  esGerente = puede(usuario, 'plantillas_archivos');
  esGerenteReal = usuario.rol === 'gerente';
  usuarioActualId = usuario.id;

  document.getElementById('archivos-descripcion').textContent = esGerente
    ? 'Documentos, comprobantes y recursos compartidos.'
    : 'Recursos compartidos contigo.';

  document.getElementById('input-buscar').addEventListener('input', renderizarTabla);

  if (esGerente) {
    document.getElementById('filtro-tipo').addEventListener('change', renderizarTabla);
    document.getElementById('filtro-usuario').addEventListener('change', renderizarTabla);

    document.getElementById('btn-subir-recurso').addEventListener('click', abrirModalSubirRecurso);
    document.getElementById('sr-cancelar').addEventListener('click', cerrarModalSubirRecurso);
    document.getElementById('sr-guardar').addEventListener('click', subirRecurso);
    document.getElementById('sr-archivo').addEventListener('change', () => {
      const archivo = document.getElementById('sr-archivo').files[0];
      document.getElementById('sr-archivo-nombre').textContent = archivo ? archivo.name : 'Haz clic para elegir un archivo';
    });

    document.getElementById('cr-cancelar').addEventListener('click', () => {
      document.getElementById('modal-compartir-recurso').classList.add('hidden');
      document.getElementById('modal-error-compartir').classList.add('hidden');
    });
    document.getElementById('cr-guardar').addEventListener('click', compartirRecurso);
  } else {
    // El trabajador solo ve recursos compartidos con él: no tiene sentido
    // filtrar por tipo/trabajador, ni subir o compartir recursos.
    document.getElementById('btn-subir-recurso').classList.add('hidden');
    document.getElementById('filtro-tipo').classList.add('hidden');
    document.getElementById('filtro-usuario').classList.add('hidden');
  }

  // Usuarios (para los filtros/modal de compartir) y archivos son
  // peticiones independientes: se piden en paralelo en vez de esperar una
  // antes de pedir la otra.
  let promesaUsuarios = Promise.resolve([]);
  if (esGerenteReal) promesaUsuarios = api.listarUsuarios().catch(() => []);
  else if (esGerente) {
    promesaUsuarios = api.listarTrabajadoresParaReasignar()
      .then((lista) => lista.map((u) => ({ ...u, activo: true })))
      .catch(() => []);
  }
  const [usuarios] = await Promise.all([promesaUsuarios, cargarArchivos()]);

  if (esGerente) {
    usuariosCache = usuarios;
    const opciones = usuariosCache
      .filter((u) => u.activo)
      .map((u) => `<option value="${u.id}">${escaparHtml(u.nombre)}</option>`)
      .join('');
    document.getElementById('filtro-usuario').insertAdjacentHTML('beforeend', opciones);
    document.getElementById('cr-usuario').innerHTML = opciones;
  }
})();

async function cargarArchivos() {
  try {
    archivosCache = esGerente ? await api.listarArchivos() : await cargarRecursosComoArchivos();
    renderizarTabla();
  } catch (error) {
    mostrarError('No se pudieron cargar los archivos: ' + error.message, 'mensaje-error');
  }
}

async function cargarRecursosComoArchivos() {
  const recursos = await api.listarRecursos();
  return recursos.map((r) => ({
    id: `recurso-${r.id}`,
    tipo: 'recurso_compartido',
    nombre: r.nombre,
    archivo_url: r.archivo_url,
    subido_por_id: r.subido_por_id,
    subido_por_nombre: 'Gerencia',
    fecha: r.fecha,
    tarea_id: null,
    tarea_titulo: null,
    cliente_nombre: null,
    pago_id: null,
    recurso_id: r.id,
  }));
}

function renderizarTabla() {
  const texto = document.getElementById('input-buscar').value.toLowerCase();
  const tipo = document.getElementById('filtro-tipo').value;
  const usuarioId = document.getElementById('filtro-usuario').value;

  const filtrados = archivosCache.filter((a) => {
    if (tipo && a.tipo !== tipo) return false;
    if (usuarioId && String(a.subido_por_id) !== usuarioId) return false;
    if (!texto) return true;
    const campos = [a.nombre, a.tarea_titulo, a.cliente_nombre, a.subido_por_nombre].filter(Boolean).join(' ').toLowerCase();
    return campos.includes(texto);
  });

  document.getElementById('contador-archivos').textContent = `Mostrando ${filtrados.length} de ${archivosCache.length} archivo(s).`;

  const tbody = document.getElementById('tabla-archivos');
  if (filtrados.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="p-4 text-center text-on-surface-variant">No se encontraron archivos.</td></tr>';
    return;
  }

  tbody.innerHTML = filtrados.map(pintarFila).join('');

  tbody.querySelectorAll('[data-ver-tarea]').forEach((el) => {
    el.addEventListener('click', () => window.electronAPI.navegar(`detalle_tarea.html?id=${el.dataset.verTarea}`));
  });
  tbody.querySelectorAll('[data-ver-archivo]').forEach((boton) => {
    boton.addEventListener('click', () => abrirArchivo(boton.dataset.verArchivo));
  });
  tbody.querySelectorAll('[data-compartir]').forEach((boton) => {
    boton.addEventListener('click', () => abrirModalCompartir(boton.dataset.compartir, boton.dataset.nombreRecurso));
  });
  tbody.querySelectorAll('[data-borrar]').forEach((boton) => {
    boton.addEventListener('click', () => eliminarArchivo(boton.dataset.borrar));
  });
}

function puedeBorrar(a) {
  if (a.tipo === 'documento_tarea') return esGerenteReal || a.subido_por_id === usuarioActualId;
  // Comprobantes de pago y recursos compartidos: solo el Gerente los borra
  // (ver eliminar_comprobante/eliminar_recurso en el backend).
  return esGerente;
}

function pintarFila(a) {
  const info = TIPO_INFO[a.tipo] || { etiqueta: a.tipo, icono: 'draft' };

  const contexto = a.tarea_titulo
    ? `<span class="text-primary cursor-pointer hover:underline" data-ver-tarea="${a.tarea_id}">${escaparHtml(a.tarea_titulo)}</span>
       <p class="text-xs text-on-surface-variant">${escaparHtml(a.cliente_nombre || '')}</p>`
    : '<span class="text-on-surface-variant">General</span>';

  const acciones = [`<button class="text-primary text-xs font-semibold hover:underline" data-ver-archivo="${escaparHtml(a.archivo_url)}">Ver</button>`];
  if (esGerente && a.tipo === 'recurso_compartido') {
    acciones.push(`<button class="text-secondary text-xs font-semibold hover:underline" data-compartir="${a.recurso_id}" data-nombre-recurso="${escaparHtml(a.nombre)}">Compartir</button>`);
  }
  if (puedeBorrar(a)) {
    acciones.push(`<button class="text-error text-xs font-semibold hover:underline" data-borrar="${a.id}">Borrar</button>`);
  }

  return `
    <tr class="hover:bg-surface-container-low">
      <td class="p-3">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-primary text-lg">${info.icono}</span>
          <span class="font-medium">${escaparHtml(a.nombre)}</span>
        </div>
      </td>
      <td class="p-3">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-surface-container-high text-on-surface-variant">${info.etiqueta}</span>
      </td>
      <td class="p-3">${contexto}</td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(a.subido_por_nombre || `Usuario #${a.subido_por_id}`)}</td>
      <td class="p-3 text-on-surface-variant">${formatearFechaHora(a.fecha)}</td>
      <td class="p-3 text-right space-x-3">${acciones.join('')}</td>
    </tr>`;
}

async function abrirArchivo(rutaRelativa) {
  try {
    const baseUrl = await obtenerApiBaseUrl();
    await window.electronAPI.abrirExterno(`${baseUrl}${rutaRelativa}`);
  } catch (error) {
    mostrarError('No se pudo abrir el archivo: ' + error.message, 'mensaje-error');
  }
}

function abrirModalSubirRecurso() {
  document.getElementById('sr-nombre').value = '';
  document.getElementById('sr-archivo').value = '';
  document.getElementById('sr-archivo-nombre').textContent = 'Haz clic para elegir un archivo';
  document.getElementById('modal-error-recurso').classList.add('hidden');
  document.getElementById('modal-subir-recurso').classList.remove('hidden');
}

function cerrarModalSubirRecurso() {
  document.getElementById('modal-subir-recurso').classList.add('hidden');
}

async function subirRecurso() {
  const nombre = document.getElementById('sr-nombre').value.trim();
  const archivo = document.getElementById('sr-archivo').files[0];

  if (!nombre) {
    mostrarError('Ponle un nombre al recurso.', 'modal-error-recurso');
    return;
  }
  if (!archivo) {
    mostrarError('Elige un archivo para subir.', 'modal-error-recurso');
    return;
  }

  if (archivo.size === 0) {
    mostrarError('El archivo está vacío.', 'modal-error-recurso');
    return;
  }

  try {
    await api.subirRecurso(nombre, archivo);
    cerrarModalSubirRecurso();
    mostrarOkArch('Recurso subido correctamente.');
    await cargarArchivos();
  } catch (error) {
    mostrarError('No se pudo subir el recurso: ' + error.message, 'modal-error-recurso');
  }
}

function abrirModalCompartir(recursoId, nombreRecurso) {
  document.getElementById('cr-nombre-recurso').textContent = `"${nombreRecurso}"`;
  document.getElementById('cr-usuario').dataset.recursoId = recursoId;
  document.getElementById('modal-error-compartir').classList.add('hidden');
  document.getElementById('modal-compartir-recurso').classList.remove('hidden');
}

async function compartirRecurso() {
  const recursoId = document.getElementById('cr-usuario').dataset.recursoId;
  const usuarioId = Number(document.getElementById('cr-usuario').value);
  const tipoPermiso = document.getElementById('cr-permiso').value;

  if (!usuarioId) {
    mostrarError('Selecciona un trabajador.', 'modal-error-compartir');
    return;
  }

  try {
    await api.otorgarPermiso(recursoId, usuarioId, tipoPermiso);
    document.getElementById('modal-compartir-recurso').classList.add('hidden');
    mostrarOkArch('Recurso compartido correctamente.');
  } catch (error) {
    mostrarError('No se pudo compartir: ' + error.message, 'modal-error-compartir');
  }
}

async function eliminarArchivo(archivoId) {
  const item = archivosCache.find((a) => a.id === archivoId);
  if (!item) return;
  if (!confirmar(`¿Eliminar "${item.nombre}"? Esta acción no se puede deshacer.`)) return;

  // El id numérico real viene después del guion en "documento-12"/"comprobante-5"/"recurso-3".
  const idNumerico = Number(item.id.split('-')[1]);

  try {
    if (item.tipo === 'documento_tarea') {
      await api.eliminarDocumento(item.tarea_id, idNumerico);
    } else if (item.tipo === 'comprobante_pago') {
      await api.eliminarComprobante(item.pago_id, idNumerico);
    } else {
      await api.eliminarRecurso(item.recurso_id);
    }
    mostrarOkArch('Archivo eliminado correctamente.');
    await cargarArchivos();
  } catch (error) {
    mostrarError('No se pudo eliminar el archivo: ' + error.message, 'mensaje-error');
  }
}

function mostrarOkArch(mensaje) {
  const el = document.getElementById('mensaje-ok');
  el.textContent = mensaje;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}

