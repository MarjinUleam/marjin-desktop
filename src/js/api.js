/**
 * Cliente central de la API. Todas las páginas usan estas funciones en vez
 * de hacer fetch() directo, así que si algo del backend cambia, solo se
 * ajusta aquí.
 */

const API_BASE_URL_DEFAULT = 'http://localhost:8000';
const MENSAJE_ERROR_CONEXION = 'Error de conexión con el servidor.';

async function solicitarApi(url, opciones = {}) {
  let respuesta;
  try {
    respuesta = await fetch(url, opciones);
  } catch (_) {
    throw new Error(MENSAJE_ERROR_CONEXION);
  }
  if (respuesta.status >= 500) {
    const error = new Error('Error del servidor. Intenta nuevamente.');
    error.status = respuesta.status;
    throw error;
  }
  return respuesta;
}

async function leerRespuestaApi(respuesta, tipo = 'json') {
  try {
    return await respuesta[tipo]();
  } catch (error) {
    if (['TypeError', 'AbortError', 'TimeoutError'].includes(error.name)) {
      throw new Error(MENSAJE_ERROR_CONEXION);
    }
    throw error;
  }
}

async function obtenerApiBaseUrl() {
  const url = await window.electronAPI.storeGet('apiBaseUrl');
  return url || API_BASE_URL_DEFAULT;
}

async function obtenerToken() {
  return await window.electronAPI.storeGet('accessToken');
}

// FastAPI describe los errores de formato con una lista de objetos: sin esto se vería "[object Object]".
function textoDeError(detalle, porDefecto) {
  if (typeof detalle === 'string' && detalle) return detalle;
  if (Array.isArray(detalle)) return 'Revisa los datos: hay valores incompletos o no válidos.';
  return porDefecto;
}

/**
 * Función central de peticiones. Agrega automáticamente el token JWT,
 * y si el backend responde 401 (sesión inválida/expirada), redirige al login.
 */
async function apiFetch(ruta, opciones = {}) {
  const baseUrl = await obtenerApiBaseUrl();
  const token = await obtenerToken();

  const headers = {
    ...(opciones.headers || {}),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (!(opciones.body instanceof FormData) && opciones.body) {
    headers['Content-Type'] = 'application/json';
  }

  const respuesta = await solicitarApi(`${baseUrl}${ruta}`, { ...opciones, headers });

  if (respuesta.status === 401) {
    await window.electronAPI.storeDelete('accessToken');
    await window.electronAPI.navegar('login.html');
    throw new Error('Sesión expirada');
  }

  if (!respuesta.ok) {
    let detalle = 'Ocurrió un error inesperado';
    try {
      const cuerpo = await respuesta.json();
      detalle = textoDeError(cuerpo.detail, detalle);
    } catch (_) {}
    const error = new Error(detalle);
    error.status = respuesta.status;
    throw error;
  }

  if (respuesta.status === 204) return null;
  return leerRespuestaApi(respuesta);
}

/**
 * Descarga un archivo (ej. CSV de exportación) autenticado y dispara el
 * diálogo "Guardar como" del sistema operativo. No usa apiFetch porque la
 * respuesta no es JSON — es un archivo, y Electron no puede abrirlo con
 * abrirExterno (necesitaría el JWT, que el navegador del sistema no tiene).
 */
async function descargarArchivo(ruta, nombreSugerido) {
  const baseUrl = await obtenerApiBaseUrl();
  const token = await obtenerToken();

  const respuesta = await solicitarApi(`${baseUrl}${ruta}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (!respuesta.ok) {
    let detalle = 'No se pudo generar el archivo';
    try {
      detalle = textoDeError((await respuesta.json()).detail, detalle);
    } catch (_) {}
    throw new Error(detalle);
  }

  const blob = await leerRespuestaApi(respuesta, 'blob');
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombreSugerido;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  URL.revokeObjectURL(url);
}

const api = {
  listarAvances: (anio, mes) => apiFetch(`/api/v1/avances?anio=${anio}&mes=${mes}`),
  obtenerAvance: (id, anio, mes) => apiFetch(`/api/v1/avances/${id}/${anio}/${mes}`),
  guardarPasoAvance: (id, anio, mes, datos) => apiFetch(`/api/v1/avances/${id}/${anio}/${mes}`, { method: 'PATCH', body: JSON.stringify(datos) }),
  historialAvance: (id, anio, mes) => apiFetch(`/api/v1/avances/${id}/${anio}/${mes}/historial`),
  enviarAvanceRevision: (id, anio, mes, version) => apiFetch(`/api/v1/avances/${id}/${anio}/${mes}/revision-mensual`, { method: 'POST', body: JSON.stringify({ version }) }),
  revisarMesAvance: (id, anio, mes, version) => apiFetch(`/api/v1/avances/${id}/${anio}/${mes}/revisar-mes`, { method: 'POST', body: JSON.stringify({ version }) }),
  enviarDeclaracionRevision: (id, anio, mes) => apiFetch(`/api/v1/avances/${id}/${anio}/${mes}/revision`, { method: 'POST' }),
  obtenerReferenciaAvance: (id) => apiFetch(`/api/v1/avances/referencia/${id}`),

  // --- Configuración inicial del servidor (pantalla previa al login) ---
  // No usa apiFetch/obtenerApiBaseUrl: se está probando una URL candidata
  // antes de guardarla, no la que ya está configurada.
  verificarServidor: async (url) => {
    let respuesta;
    try {
      respuesta = await solicitarApi(`${url}/`, { signal: AbortSignal.timeout(5000) });
    } catch (_) {
      throw new Error('No se pudo conectar con esa dirección.');
    }
    if (!respuesta.ok) throw new Error('El servidor respondió con un error.');
    const datos = await respuesta.json().catch(() => null);
    if (!datos || datos.servicio !== 'Marjin API') {
      throw new Error('Esa dirección no parece ser un servidor de Marjin.');
    }
  },

  // --- Autenticación ---
  login: async (email, password) => {
    const baseUrl = await obtenerApiBaseUrl();
    const form = new URLSearchParams();
    form.append('username', email);
    form.append('password', password);

    const respuesta = await solicitarApi(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });

    if (!respuesta.ok) {
      const cuerpo = await respuesta.json().catch(() => ({}));
      throw new Error(textoDeError(cuerpo.detail, 'Correo o contraseña incorrectos'));
    }
    return leerRespuestaApi(respuesta); // { access_token, token_type }
  },
  yo: () => apiFetch('/api/v1/auth/me'),
  actualizarMiPerfil: (datos) => apiFetch('/api/v1/auth/me', { method: 'PUT', body: JSON.stringify(datos) }),
  subirMiAvatar: async (archivo) => {
    const formData = new FormData();
    formData.append('archivo', archivo);
    return apiFetch('/api/v1/auth/me/avatar', { method: 'POST', body: formData });
  },
  eliminarMiAvatar: () => apiFetch('/api/v1/auth/me/avatar', { method: 'DELETE' }),

  // --- Dispositivos ---
  verificarDispositivo: async (identificador) => {
    const baseUrl = await obtenerApiBaseUrl();
    const respuesta = await solicitarApi(`${baseUrl}/api/v1/dispositivos/verificar/${identificador}`);
    return leerRespuestaApi(respuesta);
  },
  registrarDispositivo: (datos) =>
    apiFetch('/api/v1/dispositivos', { method: 'POST', body: JSON.stringify(datos) }),
  listarDispositivos: () => apiFetch('/api/v1/dispositivos'),
  revocarDispositivo: (id) => apiFetch(`/api/v1/dispositivos/${id}/revocar`, { method: 'PATCH' }),

  // --- Roles ---
  listarRoles: () => apiFetch('/api/v1/roles'),

  // --- Usuarios ---
  listarUsuarios: () => apiFetch('/api/v1/usuarios'),
  crearUsuario: (datos) => apiFetch('/api/v1/usuarios', { method: 'POST', body: JSON.stringify(datos) }),
  editarUsuario: (id, datos) => apiFetch(`/api/v1/usuarios/${id}`, { method: 'PUT', body: JSON.stringify(datos) }),
  eliminarUsuario: (id) => apiFetch(`/api/v1/usuarios/${id}`, { method: 'DELETE' }), // <-- Corregido con apiFetch
  reasignarTodoUsuario: (id, nuevoResponsableId) =>
    apiFetch(`/api/v1/usuarios/${id}/reasignar`, {
      method: 'PATCH',
      body: JSON.stringify({ nuevo_responsable_id: nuevoResponsableId }),
    }),
  eliminarUsuarioForzado: (id, nuevoResponsableId) =>
    apiFetch(`/api/v1/usuarios/${id}/eliminar-forzado`, {
      method: 'POST',
      body: JSON.stringify({ nuevo_responsable_id: nuevoResponsableId }),
    }),
  desactivarUsuario: (id) => apiFetch(`/api/v1/usuarios/${id}/desactivar`, { method: 'PATCH' }),
  activarUsuario: (id) => apiFetch(`/api/v1/usuarios/${id}/activar`, { method: 'PATCH' }),

  // --- Clientes ---
  mapaClientes: (clienteId) => apiFetch(`/api/v1/vencimientos/mapa-clientes${clienteId ? `?cliente_id=${encodeURIComponent(clienteId)}` : ''}`),
  listarClientes: () => apiFetch('/api/v1/clientes'),
  obtenerCliente: (id) => apiFetch(`/api/v1/clientes/${id}`),
  crearCliente: (datos) => apiFetch('/api/v1/clientes', { method: 'POST', body: JSON.stringify(datos) }),
  editarCliente: (id, datos) => apiFetch(`/api/v1/clientes/${id}`, { method: 'PUT', body: JSON.stringify(datos) }),
  compartirTodosClientes: () => apiFetch('/api/v1/clientes/compartir-equipo', { method: 'PATCH' }),
  reasignarCliente: (id, nuevoResponsableId, equipoResponsable = false) =>
    apiFetch(`/api/v1/clientes/${id}/reasignar`, {
      method: 'PATCH',
      body: JSON.stringify({ nuevo_responsable_id: nuevoResponsableId, equipo_responsable: equipoResponsable }),
    }),

  // --- Tareas ---
  listarClientesDeclaraciones: () => apiFetch('/api/v1/tareas/opciones/clientes-declaraciones'),
  listarTareas: (estado, clienteId) => {
    const params = new URLSearchParams();
    if (estado) params.set('estado', estado);
    if (clienteId) params.set('cliente_id', clienteId);
    const consulta = params.toString();
    return apiFetch(`/api/v1/tareas${consulta ? `?${consulta}` : ''}`);
  },
  obtenerTarea: (id) => apiFetch(`/api/v1/tareas/${id}`),
  crearTarea: (datos) => apiFetch('/api/v1/tareas', { method: 'POST', body: JSON.stringify(datos) }),
  completarTarea: (id, observacion = null) =>
    apiFetch(`/api/v1/tareas/${id}/completar`, { method: 'PATCH', body: JSON.stringify({ observacion }) }),
  cambiarEstadoTarea: (id, estado) =>
    apiFetch(`/api/v1/tareas/${id}/estado`, { method: 'PATCH', body: JSON.stringify({ estado }) }),
  marcarRequisitosListos: (id, observacion = null) =>
    apiFetch(`/api/v1/tareas/${id}/requisitos-listos`, { method: 'PATCH', body: JSON.stringify({ observacion }) }),
  declararTarea: (id, medioDeclaracion = null, observacion = null) =>
    apiFetch(`/api/v1/tareas/${id}/declarar`, {
      method: 'PATCH',
      body: JSON.stringify({ medio_declaracion: medioDeclaracion, observacion }),
    }),
  reasignarTarea: (id, nuevoUsuarioId, motivo) =>
    apiFetch(`/api/v1/tareas/${id}/reasignar`, {
      method: 'PATCH',
      body: JSON.stringify({ nuevo_usuario_id: nuevoUsuarioId, motivo }),
    }),
  historialTarea: (id) => apiFetch(`/api/v1/tareas/${id}/historial`),
  listarTrabajadoresParaReasignar: () => apiFetch('/api/v1/tareas/opciones/trabajadores'),
  eliminarTarea: (id) => apiFetch(`/api/v1/tareas/${id}`, { method: 'DELETE' }),
  agregarComentario: (tareaId, comentario) =>
    apiFetch(`/api/v1/tareas/${tareaId}/comentarios`, { method: 'POST', body: JSON.stringify({ comentario }) }),
  listarComentarios: (tareaId) => apiFetch(`/api/v1/tareas/${tareaId}/comentarios`),

  // --- Tareas frecuentes (plantillas con precio sugerido, solo Gerente) ---
  listarCategoriasTarea: (soloActivas = false) =>
    apiFetch(`/api/v1/categorias-tarea${soloActivas ? '?solo_activas=true' : ''}`),
  crearCategoriaTarea: (datos) => apiFetch('/api/v1/categorias-tarea', { method: 'POST', body: JSON.stringify(datos) }),
  editarCategoriaTarea: (id, datos) =>
    apiFetch(`/api/v1/categorias-tarea/${id}`, { method: 'PUT', body: JSON.stringify(datos) }),
  desactivarCategoriaTarea: (id) => apiFetch(`/api/v1/categorias-tarea/${id}/desactivar`, { method: 'PATCH' }),
  activarCategoriaTarea: (id) => apiFetch(`/api/v1/categorias-tarea/${id}/activar`, { method: 'PATCH' }),

  // --- Documentos ---
  listarDocumentos: (tareaId) => apiFetch(`/api/v1/tareas/${tareaId}/documentos`),
  subirDocumento: async (tareaId, archivo) => {
    const formData = new FormData();
    formData.append('archivo', archivo);
    return apiFetch(`/api/v1/tareas/${tareaId}/documentos`, { method: 'POST', body: formData });
  },
  eliminarDocumento: (tareaId, documentoId) =>
    apiFetch(`/api/v1/tareas/${tareaId}/documentos/${documentoId}`, { method: 'DELETE' }),

  // --- Pagos ---
  listarPagos: (estado) => apiFetch(`/api/v1/pagos${estado ? `?estado=${estado}` : ''}`),
  obtenerPagoDeTarea: (tareaId) => apiFetch(`/api/v1/pagos/por-tarea/${tareaId}`),
  crearPagoDeTarea: (tareaId, monto) =>
    apiFetch(`/api/v1/pagos/por-tarea/${tareaId}`, { method: 'POST', body: JSON.stringify({ monto }) }),
  marcarPago: (pagoId, estado) =>
    apiFetch(`/api/v1/pagos/${pagoId}/marcar`, { method: 'PATCH', body: JSON.stringify({ estado }) }),
  subirComprobante: async (pagoId, archivo) => {
    const formData = new FormData();
    formData.append('archivo', archivo);
    return apiFetch(`/api/v1/pagos/${pagoId}/comprobantes`, { method: 'POST', body: formData });
  },
  eliminarComprobante: (pagoId, comprobanteId) =>
    apiFetch(`/api/v1/pagos/${pagoId}/comprobantes/${comprobanteId}`, { method: 'DELETE' }),
  // Quién recibió cuánto por este pago y en qué cuenta quedó el dinero.
  registrarRecibo: (pagoId, datos) =>
    apiFetch(`/api/v1/pagos/${pagoId}/recibos`, { method: 'POST', body: JSON.stringify(datos) }),

  // --- Dinero: cuentas (Caja y bancos) y libro de movimientos ---
  listarCuentas: (soloActivas = false) => apiFetch(`/api/v1/dinero/cuentas${soloActivas ? '?solo_activas=true' : ''}`),
  obtenerCuadre: (fecha) => apiFetch(`/api/v1/dinero/cuadre?fecha=${encodeURIComponent(fecha)}`),
  guardarCuadre: (fecha, cuentaId, datos) =>
    apiFetch(`/api/v1/dinero/cuadre/${fecha}/${cuentaId}`, { method: 'PUT', body: JSON.stringify(datos) }),
  crearCuenta: (datos) => apiFetch('/api/v1/dinero/cuentas', { method: 'POST', body: JSON.stringify(datos) }),
  editarCuenta: (id, datos) => apiFetch(`/api/v1/dinero/cuentas/${id}`, { method: 'PUT', body: JSON.stringify(datos) }),
  listarMovimientos: (filtros = {}) => {
    const params = new URLSearchParams();
    Object.entries(filtros).forEach(([clave, valor]) => {
      if (valor !== '' && valor !== null && valor !== undefined) params.set(clave, valor);
    });
    const consulta = params.toString();
    return apiFetch(`/api/v1/dinero/movimientos${consulta ? `?${consulta}` : ''}`);
  },
  registrarMovimiento: (datos) => apiFetch('/api/v1/dinero/movimientos', { method: 'POST', body: JSON.stringify(datos) }),
  registrarTransferencia: (datos) =>
    apiFetch('/api/v1/dinero/transferencias', { method: 'POST', body: JSON.stringify(datos) }),
  anularMovimiento: (id, motivo) =>
    apiFetch(`/api/v1/dinero/movimientos/${id}/anular`, { method: 'PATCH', body: JSON.stringify({ motivo }) }),

  // --- Notificaciones ---
  listarNotificaciones: (soloNoLeidas = false) =>
    apiFetch(`/api/v1/notificaciones${soloNoLeidas ? '?solo_no_leidas=true' : ''}`),
  marcarNotificacionLeida: (id) => apiFetch(`/api/v1/notificaciones/${id}/leer`, { method: 'PATCH' }),
  eliminarNotificacion: (id) => apiFetch(`/api/v1/notificaciones/${id}`, { method: 'DELETE' }),

  // --- Calendario SRI ---
  listarVencimientos: (filtros = {}) => {
    const params = new URLSearchParams();
    if (filtros.cliente_id) params.append('cliente_id', filtros.cliente_id);
    if (filtros.anio) params.append('anio', filtros.anio);
    if (filtros.tipo_declaracion) params.append('tipo_declaracion', filtros.tipo_declaracion);
    if (filtros.proximos_dias) params.append('proximos_dias', filtros.proximos_dias);
    const query = params.toString();
    return apiFetch(`/api/v1/vencimientos${query ? `?${query}` : ''}`);
  },
  generarVencimientos: (anio, clienteId = null) =>
    apiFetch('/api/v1/vencimientos/generar', {
      method: 'POST',
      body: JSON.stringify({ anio, cliente_id: clienteId }),
    }),
  crearTareaDesdeVencimiento: (vencimientoId, usuarioAsignadoId = null) =>
    apiFetch(`/api/v1/vencimientos/${vencimientoId}/crear-tarea`, {
      method: 'POST',
      body: JSON.stringify({ usuario_asignado_id: usuarioAsignadoId }),
    }),

  // --- Recursos compartidos ---
  listarRecursos: () => apiFetch('/api/v1/recursos-compartidos'),
  subirRecurso: async (nombre, archivo) => {
    const formData = new FormData();
    formData.append('archivo', archivo);
    return apiFetch(`/api/v1/recursos-compartidos?nombre=${encodeURIComponent(nombre)}`, {
      method: 'POST',
      body: formData,
    });
  },
  otorgarPermiso: (recursoId, usuarioId, tipoPermiso) =>
    apiFetch(`/api/v1/recursos-compartidos/${recursoId}/permisos`, {
      method: 'POST',
      body: JSON.stringify({ usuario_id: usuarioId, tipo_permiso: tipoPermiso }),
    }),
  eliminarRecurso: (recursoId) => apiFetch(`/api/v1/recursos-compartidos/${recursoId}`, { method: 'DELETE' }),

  // --- Archivos (vista consolidada, solo Gerente) ---
  listarArchivos: (filtros = {}) => {
    const params = new URLSearchParams();
    if (filtros.tipo) params.append('tipo', filtros.tipo);
    if (filtros.usuario_id) params.append('usuario_id', filtros.usuario_id);
    const query = params.toString();
    return apiFetch(`/api/v1/archivos${query ? `?${query}` : ''}`);
  },

  // --- Auditoría ---
  listarAuditoria: (filtros = {}) => {
    const params = new URLSearchParams();
    if (filtros.accion) params.append('accion', filtros.accion);
    if (filtros.tabla_afectada) params.append('tabla_afectada', filtros.tabla_afectada);
    if (filtros.usuario_id) params.append('usuario_id', filtros.usuario_id);
    const query = params.toString();
    return apiFetch(`/api/v1/auditoria${query ? `?${query}` : ''}`);
  },

  // --- Configuración del sistema (ajustes globales del negocio) ---
  obtenerConfiguracion: () => apiFetch('/api/v1/configuracion'),
  actualizarConfiguracion: (diasAvisoVencimiento) =>
    apiFetch('/api/v1/configuracion', {
      method: 'PUT',
      body: JSON.stringify({ dias_aviso_vencimiento: diasAvisoVencimiento }),
    }),

  // --- Exportar a CSV (respeta la misma visibilidad que las listas normales) ---
  exportarClientesCSV: () => descargarArchivo('/api/v1/exportar/clientes', 'clientes.csv'),
  exportarTareasCSV: () => descargarArchivo('/api/v1/exportar/tareas', 'tareas.csv'),
  exportarPagosCSV: (fechaDesde, fechaHasta) => {
    const params = new URLSearchParams();
    if (fechaDesde) params.set('fecha_desde', fechaDesde);
    if (fechaHasta) params.set('fecha_hasta', fechaHasta);
    const query = params.toString() ? `?${params.toString()}` : '';
    return descargarArchivo(`/api/v1/exportar/pagos${query}`, 'pagos.csv');
  },

};
