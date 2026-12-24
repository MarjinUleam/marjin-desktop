let rolTrabajadorId = null;
let listaUsuarios = [];
let usuarioAEditarId = null;
let usuarioAEliminarId = null;
let listaRoles = [];

// Claves de app/core/permisos.py en el servidor.
const PERMISOS = [
  ['cuadre', 'Cuadre diario y saldos'],
  ['cobros', 'Honorarios y cobros mensuales'],
  ['confirmar_pagos', 'Confirmar pagos y anular movimientos'],
  ['cuentas', 'Administrar caja y bancos'],
  ['declarar', 'Presentar declaraciones'],
  ['reasignar_clientes', 'Reasignar y compartir clientes'],
  ['eliminar_tareas', 'Eliminar tareas'],
  ['plantillas_archivos', 'Tareas frecuentes y archivos'],
];

function esRolTrabajador(rolId) {
  return listaRoles.find((r) => String(r.id) === String(rolId))?.codigo === 'trabajador';
}

// Las casillas solo aparecen para el rol Trabajador: los demás no las usan.
function mostrarPermisos(prefijo) {
  const rolId = document.getElementById(`${prefijo}-rol`).value;
  document.getElementById(`${prefijo}-permisos-wrap`).classList.toggle('hidden', !esRolTrabajador(rolId));
}

function marcarPermisos(prefijo, otorgados) {
  document.getElementById(`${prefijo}-permisos`).innerHTML = PERMISOS.map(([clave, texto]) =>
    `<label class="flex items-start gap-2 text-sm cursor-pointer"><input type="checkbox" value="${clave}" class="rounded mt-0.5" ${otorgados.includes(clave) ? 'checked' : ''}>${texto}</label>`).join('');
  mostrarPermisos(prefijo);
}

function leerPermisos(prefijo, rolId) {
  if (!esRolTrabajador(rolId)) return [];
  return [...document.querySelectorAll(`#${prefijo}-permisos input:checked`)].map((c) => c.value);
}

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;

  // --- Filtros en tiempo real para inputs (Crear y Editar) ---
  const soloNumeros = (e) => { e.target.value = e.target.value.replace(/\D/g, ''); };
  const soloLetras = (e) => { e.target.value = e.target.value.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/g, ''); };

  document.getElementById('nu-cedula').addEventListener('input', soloNumeros);
  document.getElementById('nu-telefono').addEventListener('input', soloNumeros);
  document.getElementById('nu-nombre').addEventListener('input', soloLetras);

  document.getElementById('eu-cedula').addEventListener('input', soloNumeros);
  document.getElementById('eu-telefono').addEventListener('input', soloNumeros);
  document.getElementById('eu-nombre').addEventListener('input', soloLetras);
  // -----------------------------------------------------------

  // Event Listeners Modal Nuevo
  document.getElementById('btn-nuevo-usuario').addEventListener('click', () => {
    Object.assign(document.getElementById('nu-fecha-nacimiento'), limitesNacimiento());
    marcarPermisos('nu', []);
    document.getElementById('modal-nuevo-usuario').classList.remove('hidden');
  });
  
  document.getElementById('nu-cancelar').addEventListener('click', () => {
    document.getElementById('modal-nuevo-usuario').classList.add('hidden');
    document.getElementById('modal-error').classList.add('hidden');
  });
  
  document.getElementById('nu-guardar').addEventListener('click', crearUsuario);
  ['nu', 'eu'].forEach((prefijo) => document.getElementById(`${prefijo}-rol`).addEventListener('change', () => mostrarPermisos(prefijo)));

  document.getElementById('pt-cerrar').addEventListener('click', () => {
    document.getElementById('modal-password-temporal').classList.add('hidden');
    document.getElementById('pt-password').value = '';
  });
  document.getElementById('pt-copiar').addEventListener('click', async () => {
    const campo = document.getElementById('pt-password');
    await navigator.clipboard.writeText(campo.value);
    const boton = document.getElementById('pt-copiar');
    const textoOriginal = boton.textContent;
    boton.textContent = 'Copiado';
    setTimeout(() => { boton.textContent = textoOriginal; }, 1500);
  });

  // Event Listeners Modal Editar
  document.getElementById('eu-cancelar').addEventListener('click', () => {
    document.getElementById('modal-editar-usuario').classList.add('hidden');
    document.getElementById('modal-error-editar').classList.add('hidden');
  });
  
  document.getElementById('eu-guardar').addEventListener('click', guardarEdicionUsuario);

  // Event Listeners Modal Reasignar y Eliminar
  document.getElementById('ru-cancelar').addEventListener('click', () => {
    document.getElementById('modal-reasignar-usuario').classList.add('hidden');
    document.getElementById('modal-error-reasignar').classList.add('hidden');
    document.getElementById('ru-forzar').classList.add('hidden');
  });

  document.getElementById('ru-confirmar').addEventListener('click', confirmarReasignarYEliminar);
  document.getElementById('ru-forzar').addEventListener('click', forzarEliminacionUsuario);

  // Roles y usuarios son dos peticiones independientes: se piden en
  // paralelo (antes se esperaba una y recién después se pedía la otra,
  // pagando dos round-trips seguidos en vez de uno).
  const [roles] = await Promise.all([
    api.listarRoles().catch(() => {
      console.error('No se pudieron cargar los roles desde la API');
      return [];
    }),
    cargarUsuarios(),
  ]);

  listaRoles = roles;
  if (listaRoles.length) {
    // Crear las etiquetas <option> con el ID y nombre exacto de la base de datos
    const opcionesHtml = listaRoles.map(r =>
      `<option value="${r.id}">${r.nombre.charAt(0).toUpperCase() + r.nombre.slice(1)}</option>`
    ).join('');

    // Inyectar en los formularios de Crear y Editar
    document.getElementById('nu-rol').innerHTML = opcionesHtml;
    document.getElementById('eu-rol').innerHTML = opcionesHtml;

    // Buscar el rol de trabajador
    const rolTrabajador = listaRoles.find((r) => r.codigo === 'trabajador');
    rolTrabajadorId = rolTrabajador ? rolTrabajador.id : null;
  }
})();

async function cargarUsuarios() {
  try {
    listaUsuarios = await api.listarUsuarios();
    const tbody = document.getElementById('tabla-usuarios');
    
    tbody.innerHTML = listaUsuarios
      .map((u) => {
        // Leemos el rol directamente de la lista actualizada. etiquetaRol()
        // necesita el código fijo ("gerente"/"administrador"/"trabajador"),
        // no el nombre editable — por eso codigo, no nombre.
        const rolReal = listaRoles.find(r => r.id === u.rol_id);
        const codigoRol = rolReal ? rolReal.codigo : (u.rol?.codigo || 'desconocido');
        const etiquetaRolFila = etiquetaRol(codigoRol, u.genero);

        return `
      <tr class="hover:bg-surface-container-low ${u.activo ? '' : 'opacity-60'}">
        <td class="p-3 text-on-surface-variant">#${u.id}</td>
        <td class="p-3">
          <p class="font-medium">${escaparHtml(u.nombre)}</p>
          <p class="text-xs text-on-surface-variant">${escaparHtml(u.email)}</p>
        </td>
        <td class="p-3">
          <span class="text-sm text-on-surface-variant">${escaparHtml(etiquetaRolFila)}</span>
        </td>
        <td class="p-3">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${u.activo ? 'bg-secondary-container text-on-secondary-container' : 'bg-error-container text-on-error-container'}">
            ${u.activo ? 'Activo' : 'Inactivo'}
          </span>
        </td>
        <td class="p-3 text-right space-x-3">
          <button class="text-primary text-xs font-semibold hover:underline" data-editar="${u.id}">Editar</button>
          
          ${u.activo 
            ? `<button class="text-error text-xs font-semibold hover:underline" data-desactivar="${u.id}">Desactivar</button>` 
            : `<button class="text-secondary text-xs font-semibold hover:underline" data-activar="${u.id}">Activar</button>`
          }

          <button class="text-error text-xs font-semibold hover:underline" data-eliminar="${u.id}">Eliminar</button>
        </td>
      </tr>`;
      })
      .join('');

    tbody.querySelectorAll('[data-editar]').forEach((boton) => {
      boton.addEventListener('click', () => abrirModalEditar(boton.dataset.editar));
    });

    tbody.querySelectorAll('[data-desactivar]').forEach((boton) => {
      boton.addEventListener('click', () => desactivarUsuario(boton.dataset.desactivar));
    });

    tbody.querySelectorAll('[data-activar]').forEach((boton) => {
      boton.addEventListener('click', () => activarUsuario(boton.dataset.activar));
    });

    tbody.querySelectorAll('[data-eliminar]').forEach((boton) => {
      boton.addEventListener('click', () => eliminarUsuario(boton.dataset.eliminar));
    });
    
  } catch (error) {
    mostrarError('No se pudieron cargar los usuarios: ' + error.message, 'mensaje-error');
  }
}

// Mismas reglas que el servidor: entre 18 y 100 años cumplidos.
function limitesNacimiento() {
  const [anio, resto] = [Number(hoyISO().slice(0, 4)), hoyISO().slice(4)];
  const dia = resto === '-02-29' ? '-02-28' : resto;
  return { min: `${anio - 100}${dia}`, max: `${anio - 18}${dia}` };
}

async function crearUsuario() {
  const nombre = document.getElementById('nu-nombre').value.trim();
  const cedula = document.getElementById('nu-cedula').value.trim();
  const email = document.getElementById('nu-email').value.trim();
  const rolId = Number(document.getElementById('nu-rol').value);
  const numero_telefonico = document.getElementById('nu-telefono').value.trim();
  const fecha_nacimiento = document.getElementById('nu-fecha-nacimiento').value;
  const genero = document.getElementById('nu-genero').value || null;

  if (!nombre || !cedula || !email || !numero_telefonico || !fecha_nacimiento || !rolId) {
    mostrarError('Todos los campos son obligatorios.', 'modal-error'); return;
  }

  if (!/^[A-Za-zÁÉÍÓÚáéíóúÑñ\s]+$/.test(nombre)) {
    mostrarError('El nombre solo puede contener letras.', 'modal-error'); return;
  }
  if (!esCedulaValida(cedula)) {
    mostrarError('La cédula ingresada no es válida.', 'modal-error'); return;
  }
  if (!/^\d{10}$/.test(numero_telefonico)) {
    mostrarError('El número telefónico debe tener exactamente 10 números.', 'modal-error'); return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    mostrarError('Ingresa un correo electrónico válido.', 'modal-error'); return;
  }

  const limites = limitesNacimiento();
  if (fecha_nacimiento < limites.min || fecha_nacimiento > limites.max) {
    mostrarError('Revisa la fecha de nacimiento: la edad debe estar entre 18 y 100 años.', 'modal-error'); return;
  }

  try {
    const datos = { nombre, cedula, email, numero_telefonico, fecha_nacimiento, rol_id: rolId, genero, permisos: leerPermisos('nu', rolId) };

    const creado = await api.crearUsuario(datos);

    document.getElementById('modal-nuevo-usuario').classList.add('hidden');
    document.getElementById('modal-error').classList.add('hidden');

    ['nu-nombre', 'nu-cedula', 'nu-email', 'nu-telefono', 'nu-fecha-nacimiento'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('nu-genero').value = '';

    document.getElementById('pt-password').value = creado.password_temporal;
    document.getElementById('modal-password-temporal').classList.remove('hidden');
    await cargarUsuarios();

  } catch (error) {
    mostrarError('No se pudo crear el usuario: ' + error.message, 'modal-error');
  }
}

function abrirModalEditar(id) {
  const u = listaUsuarios.find(user => user.id == id);
  if (!u) return;

  usuarioAEditarId = id;
  
  document.getElementById('eu-nombre').value = u.nombre || '';
  document.getElementById('eu-cedula').value = u.cedula || '';
  document.getElementById('eu-email').value = u.email || '';
  document.getElementById('eu-telefono').value = u.numero_telefonico || '';
  
  // Asignar el rol asegurando que se lea como cadena de texto
  document.getElementById('eu-rol').value = String(u.rol_id || u.rol?.id || '');
  document.getElementById('eu-genero').value = u.genero || '';

  document.getElementById('eu-password').value = '';
  marcarPermisos('eu', u.permisos || []);
  const nacimiento = document.getElementById('eu-fecha-nacimiento');
  Object.assign(nacimiento, limitesNacimiento());
  nacimiento.value = u.fecha_nacimiento || '';
  
  document.getElementById('modal-editar-usuario').classList.remove('hidden');
}

async function guardarEdicionUsuario() {
  const nombre = document.getElementById('eu-nombre').value.trim();
  const cedula = document.getElementById('eu-cedula').value.trim();
  const email = document.getElementById('eu-email').value.trim();
  const numero_telefonico = document.getElementById('eu-telefono').value.trim();
  const rolId = Number(document.getElementById('eu-rol').value);
  const genero = document.getElementById('eu-genero').value || null;
  const password = document.getElementById('eu-password').value;

  if (!nombre || !cedula || !email || !numero_telefonico || !rolId) {
    mostrarError('Todos los campos básicos son obligatorios.', 'modal-error-editar'); return;
  }
  if (!/^[A-Za-zÁÉÍÓÚáéíóúÑñ\s]+$/.test(nombre)) {
    mostrarError('El nombre solo puede contener letras.', 'modal-error-editar'); return;
  }
  // La cédula solo se revisa si cambia, igual que en el servidor.
  const anterior = listaUsuarios.find((u) => u.id == usuarioAEditarId);
  if (cedula !== anterior?.cedula && !esCedulaValida(cedula)) {
    mostrarError('La cédula ingresada no es válida.', 'modal-error-editar'); return;
  }
  if (!/^\d{10}$/.test(numero_telefonico)) {
    mostrarError('El número telefónico debe tener exactamente 10 números.', 'modal-error-editar'); return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    mostrarError('Ingresa un correo electrónico válido.', 'modal-error-editar'); return;
  }
  const fecha_nacimiento = document.getElementById('eu-fecha-nacimiento').value;
  const limites = limitesNacimiento();
  if (fecha_nacimiento && fecha_nacimiento !== anterior?.fecha_nacimiento
      && (fecha_nacimiento < limites.min || fecha_nacimiento > limites.max)) {
    mostrarError('Revisa la fecha de nacimiento: la edad debe estar entre 18 y 100 años.', 'modal-error-editar'); return;
  }
  if (password && password.length < 6) {
    mostrarError('Si cambias la contraseña, debe tener al menos 6 caracteres.', 'modal-error-editar'); return;
  }

  try {
    const datos = { nombre, cedula, email, numero_telefonico, rol_id: rolId, genero, permisos: leerPermisos('eu', rolId) };
    if (password) datos.password = password;
    if (fecha_nacimiento) datos.fecha_nacimiento = fecha_nacimiento;

    await api.editarUsuario(usuarioAEditarId, datos);

    document.getElementById('modal-editar-usuario').classList.add('hidden');
    document.getElementById('modal-error-editar').classList.add('hidden');
    
    mostrarOkU('Usuario actualizado correctamente.');
    await cargarUsuarios();

  } catch (error) {
    mostrarError('No se pudo actualizar: ' + error.message, 'modal-error-editar');
  }
}

async function desactivarUsuario(id) {
  if (!confirmar('¿Seguro que quieres desactivar a este usuario? Recuerda reasignar sus clientes primero.')) return;
  try {
    await api.desactivarUsuario(id);
    mostrarOkU('Usuario desactivado.');
    await cargarUsuarios();
  } catch (error) {
    mostrarError('No se pudo desactivar: ' + error.message, 'mensaje-error');
  }
}

async function activarUsuario(id) {
  if (!confirmar('¿Seguro que quieres activar nuevamente a este usuario?')) return;
  try {
    await api.activarUsuario(id);
    mostrarOkU('Usuario activado correctamente.');
    await cargarUsuarios();
  } catch (error) {
    mostrarError('No se pudo activar: ' + error.message, 'mensaje-error');
  }
}

async function eliminarUsuario(id) {
  if (!confirmar('¿Estás completamente seguro de que deseas eliminar este usuario? Esta acción es permanente y no se puede deshacer.')) return;

  try {
    await api.eliminarUsuario(id);
    mostrarOkU('Usuario eliminado permanentemente.');
    await cargarUsuarios();
  } catch (error) {
    if (/clientes|tareas/i.test(error.message)) {
      abrirModalReasignarUsuario(id);
    } else {
      mostrarError('No se pudo eliminar el usuario: ' + error.message, 'mensaje-error');
    }
  }
}

function abrirModalReasignarUsuario(id) {
  usuarioAEliminarId = id;

  const opciones = listaUsuarios.filter((u) => u.id != id && u.activo);
  const select = document.getElementById('ru-nuevo-responsable');
  const errorDiv = document.getElementById('modal-error-reasignar');
  const boton = document.getElementById('ru-confirmar');
  errorDiv.classList.add('hidden');
  boton.disabled = opciones.length === 0;
  document.getElementById('ru-forzar').classList.add('hidden');

  if (opciones.length === 0) {
    select.innerHTML = '';
    mostrarError('No hay otro usuario activo disponible para reasignar sus clientes y tareas. Desactiva la cuenta en su lugar.', 'modal-error-reasignar');
  } else {
    select.innerHTML = opciones.map((u) => `<option value="${u.id}">${escaparHtml(u.nombre)}</option>`).join('');
  }

  document.getElementById('modal-reasignar-usuario').classList.remove('hidden');
}

async function confirmarReasignarYEliminar() {
  const nuevoId = Number(document.getElementById('ru-nuevo-responsable').value);
  if (!nuevoId) {
    mostrarError('Selecciona a quién reasignar.', 'modal-error-reasignar');
    return;
  }

  try {
    await api.reasignarTodoUsuario(usuarioAEliminarId, nuevoId);
  } catch (error) {
    mostrarError('No se pudo reasignar: ' + error.message, 'modal-error-reasignar');
    return;
  }

  try {
    await api.eliminarUsuario(usuarioAEliminarId);

    document.getElementById('modal-reasignar-usuario').classList.add('hidden');
    document.getElementById('modal-error-reasignar').classList.add('hidden');

    mostrarOkU('Clientes y tareas reasignados. Usuario eliminado permanentemente.');
    await cargarUsuarios();
  } catch (error) {
    mostrarError('No se pudo eliminar (ya se reasignaron sus clientes/tareas): ' + error.message, 'modal-error-reasignar');
    document.getElementById('ru-forzar').classList.remove('hidden');
  }
}

async function forzarEliminacionUsuario() {
  const nuevoId = Number(document.getElementById('ru-nuevo-responsable').value);
  if (!nuevoId) {
    mostrarError('Selecciona a quién reasignar.', 'modal-error-reasignar');
    return;
  }

  if (!confirmar(
    'Esto reasignará todo el historial de negocio de este usuario (clientes, tareas, comentarios, documentos) ' +
    'y BORRARÁ PERMANENTEMENTE su auditoría, notificaciones, dispositivos y permisos. Esta acción no se puede deshacer. ¿Continuar?'
  )) return;

  try {
    await api.eliminarUsuarioForzado(usuarioAEliminarId, nuevoId);

    document.getElementById('modal-reasignar-usuario').classList.add('hidden');
    document.getElementById('modal-error-reasignar').classList.add('hidden');
    document.getElementById('ru-forzar').classList.add('hidden');

    mostrarOkU('Usuario eliminado permanentemente (borrado forzado).');
    await cargarUsuarios();
  } catch (error) {
    mostrarError('No se pudo forzar la eliminación: ' + error.message, 'modal-error-reasignar');
  }
}

function mostrarOkU(mensaje) {
  const el = document.getElementById('mensaje-ok');
  el.textContent = mensaje;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}
