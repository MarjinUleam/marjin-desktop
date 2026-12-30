let categoriasCache = [];
const ETIQUETAS_TIPO_FRECUENTE = { otro: 'Tarea general', declaracion: 'Declaración', retiro: 'Retiro', deposito: 'Depósito' };
let categoriaAEditarId = null;

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;
  if (!puede(usuario, 'plantillas_archivos')) {
    await window.electronAPI.navegar('tareas.html');
    return;
  }

  document.getElementById('btn-nueva-frecuente').addEventListener('click', abrirModalNueva);
  document.getElementById('tf-cancelar').addEventListener('click', () => document.getElementById('modal-frecuente').classList.add('hidden'));
  document.getElementById('tf-guardar').addEventListener('click', guardarFrecuente);

  await cargarFrecuentes();
})();

async function cargarFrecuentes() {
  const tbody = document.getElementById('tabla-frecuentes');
  tbody.innerHTML = '<tr><td colspan="6" class="p-4 text-center text-on-surface-variant">Cargando...</td></tr>';
  try {
    categoriasCache = await api.listarCategoriasTarea();
  } catch (error) {
    mostrarError('No se pudieron cargar las tareas frecuentes: ' + error.message, 'mensaje-error');
    return;
  }

  if (categoriasCache.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="p-4 text-center text-on-surface-variant">Todavía no has creado ninguna tarea frecuente.</td></tr>';
    return;
  }

  tbody.innerHTML = categoriasCache
    .map(
      (c) => `
    <tr class="hover:bg-surface-container-low ${c.activo ? '' : 'opacity-60'}">
      <td class="p-3 font-medium">${escaparHtml(c.nombre)}</td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(ETIQUETAS_TIPO_FRECUENTE[c.tipo] || c.tipo)}</td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(c.descripcion_sugerida || '—')}</td>
      <td class="p-3 text-right">${c.precio_sugerido != null ? '$' + Number(c.precio_sugerido).toFixed(2) : '—'}</td>
      <td class="p-3">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${c.activo ? 'bg-secondary-container text-on-secondary-container' : 'bg-error-container text-on-error-container'}">
          ${c.activo ? 'Activa' : 'Inactiva'}
        </span>
      </td>
      <td class="p-3 text-right space-x-3">
        <button class="text-primary text-xs font-semibold hover:underline" data-editar="${c.id}">Editar</button>
        ${c.activo
          ? `<button class="text-error text-xs font-semibold hover:underline" data-desactivar="${c.id}">Desactivar</button>`
          : `<button class="text-secondary text-xs font-semibold hover:underline" data-activar="${c.id}">Activar</button>`}
      </td>
    </tr>`
    )
    .join('');

  tbody.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => abrirModalEditar(b.dataset.editar)));
  tbody.querySelectorAll('[data-desactivar]').forEach((b) => b.addEventListener('click', () => cambiarEstado(b.dataset.desactivar, false)));
  tbody.querySelectorAll('[data-activar]').forEach((b) => b.addEventListener('click', () => cambiarEstado(b.dataset.activar, true)));
}

function abrirModalNueva() {
  categoriaAEditarId = null;
  document.getElementById('frecuente-titulo-modal').textContent = 'Nueva tarea frecuente';
  document.getElementById('tf-nombre').value = '';
  document.getElementById('tf-descripcion').value = '';
  document.getElementById('tf-precio').value = '';
  document.getElementById('tf-tipo').value = 'otro';
  document.getElementById('tf-clasificacion').value = '';
  document.getElementById('tf-requiere-documentos').checked = true;
  document.getElementById('tf-requiere-comprobante').checked = true;
  document.getElementById('tf-requiere-confirmar-movimiento').checked = true;
  document.getElementById('tf-mensaje-error').classList.add('hidden');
  document.getElementById('modal-frecuente').classList.remove('hidden');
}

function abrirModalEditar(id) {
  const c = categoriasCache.find((cat) => String(cat.id) === String(id));
  if (!c) return;
  categoriaAEditarId = id;
  document.getElementById('frecuente-titulo-modal').textContent = 'Editar tarea frecuente';
  document.getElementById('tf-nombre').value = c.nombre;
  document.getElementById('tf-descripcion').value = c.descripcion_sugerida || '';
  document.getElementById('tf-precio').value = c.precio_sugerido ?? '';
  document.getElementById('tf-tipo').value = c.tipo || 'otro';
  document.getElementById('tf-clasificacion').value = c.clasificacion || '';
  document.getElementById('tf-requiere-documentos').checked = c.requiere_documentos !== false;
  document.getElementById('tf-requiere-comprobante').checked = c.requiere_comprobante !== false;
  document.getElementById('tf-requiere-confirmar-movimiento').checked = c.requiere_confirmar_movimiento !== false;
  document.getElementById('tf-mensaje-error').classList.add('hidden');
  document.getElementById('modal-frecuente').classList.remove('hidden');
}

async function guardarFrecuente() {
  const nombre = document.getElementById('tf-nombre').value.trim();
  const descripcion = document.getElementById('tf-descripcion').value.trim();
  const precio = document.getElementById('tf-precio').value;

  if (!nombre) {
    mostrarError('El nombre es obligatorio.', 'tf-mensaje-error');
    return;
  }

  const errorPrecio = errorDeMonto(document.getElementById('tf-precio'), 'Precio sugerido');
  if (errorPrecio) {
    mostrarError(errorPrecio, 'tf-mensaje-error');
    return;
  }

  const datos = {
    nombre,
    descripcion_sugerida: descripcion || null,
    precio_sugerido: precio ? parseFloat(precio) : null,
    tipo: document.getElementById('tf-tipo').value,
    clasificacion: document.getElementById('tf-clasificacion').value || null,
    requiere_documentos: document.getElementById('tf-requiere-documentos').checked,
    requiere_comprobante: document.getElementById('tf-requiere-comprobante').checked,
    requiere_confirmar_movimiento: document.getElementById('tf-requiere-confirmar-movimiento').checked,
  };

  try {
    if (categoriaAEditarId) {
      await api.editarCategoriaTarea(categoriaAEditarId, datos);
      mostrarOkFrec('Tarea frecuente actualizada.');
    } else {
      await api.crearCategoriaTarea(datos);
      mostrarOkFrec('Tarea frecuente creada.');
    }
    document.getElementById('modal-frecuente').classList.add('hidden');
    await cargarFrecuentes();
  } catch (error) {
    mostrarError(error.message, 'tf-mensaje-error');
  }
}

async function cambiarEstado(id, activo) {
  try {
    if (activo) {
      await api.activarCategoriaTarea(id);
    } else {
      await api.desactivarCategoriaTarea(id);
    }
    await cargarFrecuentes();
  } catch (error) {
    mostrarError('No se pudo actualizar: ' + error.message, 'mensaje-error');
  }
}

function mostrarOkFrec(mensaje) {
  const el = document.getElementById('mensaje-ok');
  el.textContent = mensaje;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}
