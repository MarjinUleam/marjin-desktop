let clientesCache = [];
let usuariosCache = [];
let esGerente = false;
let puedeReasignar = false;
let puedeCobrar = false;
let clienteAReasignar = null;
let clienteAEditar = null;

(async function inicializar() {
  const usuario = await requerirSesion();
  if (!usuario) return;
  esGerente = usuario.rol === 'gerente';
  puedeReasignar = puede(usuario, 'reasignar_clientes');
  puedeCobrar = puede(usuario, 'cobros');
  document.getElementById('nc-responsabilidad-wrap').classList.toggle('hidden', !puedeReasignar);
  document.getElementById('btn-compartir-clientes').classList.toggle('hidden', !puedeReasignar);
  document.getElementById('btn-compartir-clientes').addEventListener('click', compartirTodosClientes);

  // Usuarios (para el modal de reasignar) y clientes son peticiones
  // independientes: se piden en paralelo más abajo junto con cargarClientes(),
  // en vez de esperar una antes de pedir la otra.
  // Una trabajadora no puede consultar la lista completa de usuarios: para
  // reasignar usa la de compañeras, que solo trae id y nombre.
  let promesaUsuarios = Promise.resolve([]);
  if (esGerente) promesaUsuarios = api.listarUsuarios().catch(() => []);
  else if (puedeReasignar) {
    promesaUsuarios = api.listarTrabajadoresParaReasignar()
      .then((lista) => lista.map((u) => ({ ...u, activo: true, rol: { codigo: 'trabajador' } })))
      .catch(() => []);
  }

  document.getElementById('input-buscar').addEventListener('input', renderizarTabla);
  const filtroGrupo = document.createElement('select');
  filtroGrupo.id = 'filtro-grupo-clientes';
  filtroGrupo.className = 'px-3 py-2 bg-surface-container-low border border-outline-variant rounded-DEFAULT text-sm';
  filtroGrupo.setAttribute('aria-label', 'Grupo de contribuyentes');
  filtroGrupo.innerHTML = '<option value="">Todos los clientes</option><option value="pendientes">Régimen por confirmar</option><option value="mensual">Mensuales</option><option value="semestral">Semestrales</option><option value="empresas">Empresas</option><option value="populares">Negocios populares</option>';
  document.getElementById('input-buscar').parentElement.after(filtroGrupo);
  filtroGrupo.addEventListener('change', renderizarTabla);

  document.getElementById('btn-nuevo-cliente').addEventListener('click', () => {
    document.getElementById('nc-nombre').value = '';
    document.getElementById('nc-ruc').value = '';
    document.getElementById('nc-telefono').value = '';
    document.getElementById('nc-email').value = '';
    document.getElementById('nc-observacion').value = '';
    document.getElementById('nc-responsabilidad').value = 'individual';
    document.getElementById('nc-regimen-tributario').value = 'por_confirmar';
    document.getElementById('nc-medio-declaracion').value = '';
    ['nc-tarifa', 'nc-periodicidad', 'nc-dia'].forEach((id) => (document.getElementById(id).value = ''));
    document.getElementById('nc-inicio').value = hoyISO();
    document.getElementById('nc-servicio-wrap').classList.toggle('hidden', !puedeCobrar);
    seleccionarTipoId('nc', 'ruc');
    document.getElementById('modal-nuevo-cliente').classList.remove('hidden');
  });
  document.getElementById('nc-cancelar').addEventListener('click', () => {
    document.getElementById('modal-nuevo-cliente').classList.add('hidden');
    document.getElementById('nc-mensaje-error').classList.add('hidden');
  });
  document.getElementById('nc-guardar').addEventListener('click', crearCliente);
  document.getElementById('nc-ruc').addEventListener('input', soloNumerosCliente);
  document.getElementById('nc-ruc').addEventListener('input', ajustarServicioAlta);
  document.getElementById('nc-regimen-tributario').addEventListener('change', ajustarServicioAlta);
  document.getElementById('nc-tipo-cedula').addEventListener('click', () => seleccionarTipoId('nc', 'cedula'));
  document.getElementById('nc-tipo-ruc').addEventListener('click', () => seleccionarTipoId('nc', 'ruc'));

  document.getElementById('ec-cancelar').addEventListener('click', () => {
    document.getElementById('modal-editar-cliente').classList.add('hidden');
    document.getElementById('ec-mensaje-error').classList.add('hidden');
  });
  document.getElementById('ec-guardar').addEventListener('click', guardarEdicionCliente);
  document.getElementById('ec-ruc').addEventListener('input', soloNumerosCliente);
  document.getElementById('ec-tipo-cedula').addEventListener('click', () => seleccionarTipoId('ec', 'cedula'));
  document.getElementById('ec-tipo-ruc').addEventListener('click', () => seleccionarTipoId('ec', 'ruc'));

  document.getElementById('ra-cancelar').addEventListener('click', () => {
    document.getElementById('modal-reasignar').classList.add('hidden');
    document.getElementById('ra-mensaje-error').classList.add('hidden');
  });
  document.getElementById('ra-guardar').addEventListener('click', confirmarReasignacion);

  document.getElementById('btn-exportar-clientes').addEventListener('click', async () => {
    try {
      await api.exportarClientesCSV();
    } catch (error) {
      mostrarError('No se pudo exportar: ' + error.message);
    }
  });

  const [usuarios] = await Promise.all([promesaUsuarios, cargarClientes()]);
  usuariosCache = usuarios;
})();

function soloNumerosCliente(evento) {
  evento.target.value = evento.target.value.replace(/\D/g, '');
}

// El usuario elige explícitamente si va a escribir cédula o RUC (en vez de
// que el sistema lo adivine por la longitud de lo que ya escribió): ajusta
// el límite de dígitos del campo y el placeholder, y muestra el selector de
// tipo de contribuyente/régimen tributario solo para RUC — esos datos
// deciden el calendario SRI, que no aplica a clientes con solo cédula.
function seleccionarTipoId(prefijo, tipo) {
  const inputId = document.getElementById(`${prefijo}-ruc`);
  const wrapTipoContribuyente = document.getElementById(`${prefijo}-tipo-contribuyente-wrap`);
  const btnCedula = document.getElementById(`${prefijo}-tipo-cedula`);
  const btnRuc = document.getElementById(`${prefijo}-tipo-ruc`);
  const esRuc = tipo === 'ruc';

  btnCedula.classList.toggle('bg-primary', !esRuc);
  btnCedula.classList.toggle('text-white', !esRuc);
  btnCedula.classList.toggle('text-on-surface-variant', esRuc);
  btnRuc.classList.toggle('bg-primary', esRuc);
  btnRuc.classList.toggle('text-white', esRuc);
  btnRuc.classList.toggle('text-on-surface-variant', !esRuc);

  inputId.maxLength = esRuc ? 13 : 10;
  inputId.placeholder = esRuc ? 'RUC (13 dígitos)' : 'Cédula (10 dígitos)';
  inputId.dataset.tipo = tipo;
  if (inputId.value.length > inputId.maxLength) {
    inputId.value = inputId.value.slice(0, inputId.maxLength);
  }

  wrapTipoContribuyente.classList.toggle('hidden', !esRuc);
  if (prefijo === 'nc') ajustarServicioAlta();
}

// Día de vencimiento según el noveno dígito del RUC (el mismo calendario que
// usa el servidor, ver sri_service.py).
const DIA_POR_NOVENO_DIGITO = [28, 10, 12, 14, 16, 18, 20, 22, 24, 26];

// Las opciones de declaración solo aplican a quien tiene RUC.
function ajustarServicioAlta() {
  const inputRuc = document.getElementById('nc-ruc');
  const esRuc = inputRuc.dataset.tipo === 'ruc';
  document.getElementById('nc-declaracion-wrap').classList.toggle('hidden', !esRuc);

  const periodicidad = document.getElementById('nc-periodicidad');
  const popular = document.getElementById('nc-regimen-tributario').value === 'rimpe_negocio_popular';
  // Al salir de Negocio Popular se quita el "No aplica" que se había forzado.
  if (popular) periodicidad.value = 'no_aplica';
  else if (periodicidad.disabled) periodicidad.value = '';
  periodicidad.disabled = popular;

  const limite = esRuc && inputRuc.value.length === 13 ? DIA_POR_NOVENO_DIGITO[Number(inputRuc.value[8])] : null;
  document.getElementById('nc-dia').max = limite || 28;
  document.getElementById('nc-dia-ayuda').textContent = limite
    ? `Según el RUC vence el día ${limite}. Puedes acordar un día anterior.`
    : 'Escribe el RUC completo para ver el día que le corresponde.';
}

// Condiciones que escribió el Gerente; null si alguna no es válida.
function leerServicioAlta(tipo) {
  if (!puedeCobrar) return {};
  const tarifa = document.getElementById('nc-tarifa');
  const dia = document.getElementById('nc-dia');
  const esRuc = tipo === 'ruc';
  const inicio = document.getElementById('nc-inicio');
  Object.assign(inicio, { min: '2000-01-01', max: sumarAnios(hoyISO(), 1) });
  if (!inicio.checkValidity()) {
    mostrarError('Revisa el inicio del servicio: debe estar entre el año 2000 y un año después de hoy.', 'nc-mensaje-error');
    return null;
  }
  if (!tarifa.checkValidity()) {
    mostrarError('Los honorarios deben ser un valor positivo con máximo dos decimales.', 'nc-mensaje-error');
    return null;
  }
  if (esRuc && !dia.checkValidity()) {
    mostrarError(`El día acordado debe estar entre 1 y ${dia.max}.`, 'nc-mensaje-error');
    return null;
  }
  return {
    tarifa_mensual: tarifa.value || null,
    inicio_servicio: inicio.value || null,
    periodicidad_iva: esRuc ? document.getElementById('nc-periodicidad').value || null : null,
    dia_atencion: esRuc && dia.value ? Number(dia.value) : null,
  };
}

async function cargarClientes() {
  try {
    clientesCache = await api.listarClientes();
    renderizarTabla();
  } catch (error) {
    mostrarError('No se pudieron cargar los clientes: ' + error.message, 'mensaje-error');
  }
}

function renderizarTabla() {
  const texto = document.getElementById('input-buscar').value.toLowerCase();
  const grupo = document.getElementById('filtro-grupo-clientes')?.value || '';
  const coincideGrupo = c => {
    if (!grupo) return true;
    if (grupo === 'pendientes') return c.regimen_tributario === 'por_confirmar';
    if (grupo === 'empresas') return c.tipo_contribuyente === 'sociedad';
    if (grupo === 'populares') return c.regimen_tributario === 'rimpe_negocio_popular';
    const frecuencia = c.regimen_tributario === 'rimpe_negocio_popular' ? 'no_aplica' : c.periodicidad_iva || (c.regimen_tributario === 'rimpe_emprendedor' ? 'semestral' : 'mensual');
    return c.regimen_tributario !== 'por_confirmar' && c.ruc_cedula.length === 13 && frecuencia === grupo;
  };
  const filtrados = clientesCache.filter(
    (c) => coincideGrupo(c) && (c.nombre_cliente.toLowerCase().includes(texto) || c.ruc_cedula.includes(texto))
  );

  const tbody = document.getElementById('tabla-clientes');
  if (filtrados.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="p-4 text-center text-on-surface-variant">No se encontraron clientes.</td></tr>';
    return;
  }

  tbody.innerHTML = filtrados
    .map((c) => {
      const tieneRuc = c.ruc_cedula.length === 13;
      const badge = tieneRuc
        ? '<span class="ml-2 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-primary-container text-on-primary-container">RUC</span>'
        : '<span class="ml-2 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container-high text-on-surface-variant">Cédula</span>';

      const acciones = [
        `<button class="text-primary text-xs font-semibold hover:underline" data-ficha="${c.id}">Ficha</button>`,
        `<button class="text-primary text-xs font-semibold hover:underline" data-editar="${c.id}">Editar</button>`,
      ];
      if (tieneRuc) {
        acciones.push(`<button class="text-secondary text-xs font-semibold hover:underline" data-ver-calendario="${c.id}">Calendario</button>`);
      }
      if (puedeReasignar) {
        acciones.push(`<button class="text-primary text-xs font-semibold hover:underline" data-reasignar="${c.id}">Reasignar</button>`);
      }

      return `
    <tr class="hover:bg-surface-container-low">
      <td class="p-3 font-medium"><span class="cursor-pointer hover:text-primary hover:underline" data-ficha="${c.id}">${escaparHtml(c.nombre_cliente)}</span></td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(c.ruc_cedula)}${badge}</td>
      <td class="p-3 text-on-surface-variant">${escaparHtml(c.equipo_responsable ? 'Todo el equipo' : c.responsable_nombre || `Usuario #${c.usuario_responsable_id}`)}</td>
      <td class="p-3 text-right space-x-3">${acciones.join('')}</td>
    </tr>`;
    })
    .join('');

  tbody.querySelectorAll('[data-ficha]').forEach((el) => {
    el.addEventListener('click', () => window.electronAPI.navegar(`cliente_detalle.html?id=${el.dataset.ficha}`));
  });
  tbody.querySelectorAll('[data-editar]').forEach((boton) => {
    boton.addEventListener('click', () => abrirModalEditar(boton.dataset.editar));
  });
  tbody.querySelectorAll('[data-ver-calendario]').forEach((boton) => {
    boton.addEventListener('click', () => {
      window.electronAPI.navegar(`calendario.html?cliente_id=${boton.dataset.verCalendario}`);
    });
  });
  tbody.querySelectorAll('[data-reasignar]').forEach((boton) => {
    boton.addEventListener('click', () => {
      clienteAReasignar = boton.dataset.reasignar;
      abrirModalReasignar();
    });
  });
}

function abrirModalReasignar() {
  const select = document.getElementById('ra-usuario-id');
  const opciones = usuariosCache.filter((u) => u.activo && ['gerente', 'trabajador'].includes(u.rol?.codigo));
  select.innerHTML = '<option value="equipo">Todo el equipo</option>' +
    opciones.map((u) => `<option value="${u.id}">${escaparHtml(u.nombre)}</option>`).join('');
  const cliente = clientesCache.find(c => String(c.id) === String(clienteAReasignar));
  select.value = cliente?.equipo_responsable ? 'equipo' : String(cliente?.usuario_responsable_id || '');
  document.getElementById('ra-mensaje-error').classList.add('hidden');
  document.getElementById('modal-reasignar').classList.remove('hidden');
}

// `anterior` es el cliente guardado: lo que no cambia no se vuelve a revisar, igual que en el servidor.
function validarDatosCliente({ nombre, ruc, telefono, email, tipo, anterior }, idError) {
  if (!nombre || !ruc) {
    mostrarError('El nombre y el RUC/Cédula son obligatorios.', idError);
    return false;
  }

  if (nombre !== anterior?.nombre_cliente && (nombre.length < 2 || !/\p{L}/u.test(nombre))) {
    mostrarError('Escribe el nombre del cliente: debe contener letras.', idError);
    return false;
  }

  const esValido = tipo === 'ruc' ? esRucValido : esCedulaValida;
  if (ruc !== anterior?.ruc_cedula && !esValido(ruc)) {
    mostrarError(tipo === 'ruc' ? 'El RUC ingresado no es válido.' : 'La cédula ingresada no es válida.', idError);
    return false;
  }

  if (telefono && telefono !== anterior?.telefono) {
    const telRegex = /^\d{7,15}$/;
    if (!telRegex.test(telefono)) {
      mostrarError('El teléfono debe contener solo números (entre 7 y 15 dígitos).', idError);
      return false;
    }
  }

  if (email && email !== anterior?.email) {
    if (!esEmailValido(email)) {
      mostrarError('Por favor, ingresa un correo electrónico válido.', idError);
      return false;
    }
  }

  return true;
}

async function crearCliente() {
  const nombre = document.getElementById('nc-nombre').value.trim();
  const inputRuc = document.getElementById('nc-ruc');
  const ruc = inputRuc.value.trim();
  const tipo = inputRuc.dataset.tipo;
  const tipoContribuyente = document.getElementById('nc-tipo-contribuyente').value;
  const regimenTributario = document.getElementById('nc-regimen-tributario').value;
  const medioDeclaracion = document.getElementById('nc-medio-declaracion').value.trim();
  const telefono = document.getElementById('nc-telefono').value.trim();
  const email = document.getElementById('nc-email').value.trim();

  if (!validarDatosCliente({ nombre, ruc, telefono, email, tipo }, 'nc-mensaje-error')) return;
  const servicio = leerServicioAlta(tipo);
  if (!servicio) return;

  try {
    await api.crearCliente({
      ...servicio,
      nombre_cliente: nombre,
      ruc_cedula: ruc,
      tipo_contribuyente: tipo === 'ruc' && tipoContribuyente ? tipoContribuyente : null,
      regimen_tributario: tipo === 'ruc' ? regimenTributario : null,
      medio_declaracion: medioDeclaracion || null,
      telefono: telefono || null,
      email: email || null,
      observacion: document.getElementById('nc-observacion').value.trim() || null,
      equipo_responsable: puedeReasignar && document.getElementById('nc-responsabilidad').value === 'equipo',
    });

    document.getElementById('modal-nuevo-cliente').classList.add('hidden');
    document.getElementById('nc-mensaje-error').classList.add('hidden');

    // Limpiamos los inputs
    ['nc-nombre', 'nc-ruc', 'nc-telefono', 'nc-email', 'nc-observacion'].forEach((id) => (document.getElementById(id).value = ''));
    document.getElementById('nc-tipo-contribuyente').value = '';
    document.getElementById('nc-regimen-tributario').value = 'por_confirmar';
    document.getElementById('nc-medio-declaracion').value = '';
    document.getElementById('nc-tipo-contribuyente-wrap').classList.add('hidden');

    mostrarOkLocal('Cliente creado correctamente.');
    await cargarClientes();
  } catch (error) {
    mostrarError('No se pudo crear el cliente: ' + error.message, 'nc-mensaje-error');
  }
}

function abrirModalEditar(id) {
  const c = clientesCache.find((cliente) => cliente.id == id);
  if (!c) return;

  clienteAEditar = id;
  document.getElementById('ec-nombre').value = c.nombre_cliente || '';
  document.getElementById('ec-ruc').value = c.ruc_cedula || '';
  document.getElementById('ec-tipo-contribuyente').value = c.tipo_contribuyente || '';
  document.getElementById('ec-regimen-tributario').value = c.regimen_tributario || 'general';
  document.getElementById('ec-medio-declaracion').value = c.medio_declaracion || '';
  document.getElementById('ec-telefono').value = c.telefono || '';
  document.getElementById('ec-email').value = c.email || '';
  seleccionarTipoId('ec', c.ruc_cedula && c.ruc_cedula.length === 13 ? 'ruc' : 'cedula');

  document.getElementById('ec-mensaje-error').classList.add('hidden');
  document.getElementById('modal-editar-cliente').classList.remove('hidden');
}

async function guardarEdicionCliente() {
  const nombre = document.getElementById('ec-nombre').value.trim();
  const inputRuc = document.getElementById('ec-ruc');
  const ruc = inputRuc.value.trim();
  const tipo = inputRuc.dataset.tipo;
  const tipoContribuyente = document.getElementById('ec-tipo-contribuyente').value;
  const regimenTributario = document.getElementById('ec-regimen-tributario').value;
  const medioDeclaracion = document.getElementById('ec-medio-declaracion').value.trim();
  const telefono = document.getElementById('ec-telefono').value.trim();
  const email = document.getElementById('ec-email').value.trim();

  const anterior = clientesCache.find((c) => c.id == clienteAEditar);
  if (!validarDatosCliente({ nombre, ruc, telefono, email, tipo, anterior }, 'ec-mensaje-error')) return;

  try {
    await api.editarCliente(clienteAEditar, {
      nombre_cliente: nombre,
      ruc_cedula: ruc,
      tipo_contribuyente: tipo === 'ruc' && tipoContribuyente ? tipoContribuyente : null,
      regimen_tributario: tipo === 'ruc' ? regimenTributario : null,
      medio_declaracion: medioDeclaracion || null,
      telefono: telefono || null,
      email: email || null,
    });

    document.getElementById('modal-editar-cliente').classList.add('hidden');
    mostrarOkLocal('Cliente actualizado correctamente.');
    await cargarClientes();
  } catch (error) {
    mostrarError('No se pudo actualizar: ' + error.message, 'ec-mensaje-error');
  }
}

async function confirmarReasignacion() {
  const valor = document.getElementById('ra-usuario-id').value;
  const equipo = valor === 'equipo';
  const nuevoId = equipo ? null : parseInt(valor, 10);
  if (!equipo && !nuevoId) {
    mostrarError('Selecciona a quién reasignar.', 'ra-mensaje-error');
    return;
  }
  const boton = document.getElementById('ra-guardar');
  if (boton.disabled) return;
  boton.disabled = true;
  try {
    await api.reasignarCliente(clienteAReasignar, nuevoId, equipo);
    document.getElementById('modal-reasignar').classList.add('hidden');
    mostrarOkLocal('Cliente reasignado correctamente.');
    await cargarClientes();
  } catch (error) {
    mostrarError('No se pudo reasignar: ' + error.message, 'ra-mensaje-error');
  } finally {
    boton.disabled = false;
  }
}

async function compartirTodosClientes() {
  if (!puedeReasignar) return;
  const boton = document.getElementById('btn-compartir-clientes');
  if (boton.disabled) return;
  const pendientes = clientesCache.filter(c => !c.equipo_responsable).length;
  if (!pendientes) {
    mostrarOkLocal('Todos los clientes ya están compartidos.');
    return;
  }
  if (!confirmar('¿Compartir todos los clientes activos con el equipo? Cualquier trabajadora podrá abrir y actualizar sus fichas.')) return;
  boton.disabled = true;
  try {
    const resultado = await api.compartirTodosClientes();
    mostrarOkLocal(`${resultado.actualizados} clientes compartidos con el equipo.`);
    await cargarClientes();
  } catch (error) {
    mostrarError('No se pudieron compartir los clientes: ' + error.message, 'mensaje-error');
  } finally {
    boton.disabled = false;
  }
}

function mostrarOkLocal(mensaje) {
  const el = document.getElementById('mensaje-ok');
  el.textContent = mensaje;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}

