/**
 * Ayudas de presentación de tareas compartidas por la lista/tablero, el
 * detalle y los paneles: etiquetas de estado y clasificación, e insignias.
 * Va después de util.js y antes del js de cada pantalla.
 */

const ETIQUETAS_ESTADO = {
  pendiente: 'Pendiente',
  en_proceso: 'En proceso',
  requisitos_listos: 'Requisitos listos',
  completada: 'Completada',
  cancelada: 'Cancelada',
};

const CLASES_ESTADO = {
  pendiente: 'bg-tertiary-fixed text-on-tertiary-fixed',
  en_proceso: 'bg-primary-fixed text-on-primary-fixed',
  requisitos_listos: 'bg-secondary-fixed text-on-secondary-fixed',
  completada: 'bg-secondary-container text-on-secondary-container',
  cancelada: 'bg-error-container text-on-error-container',
};

const ETIQUETAS_CLASIFICACION = { tributario: 'Tributario', bancario: 'Bancario', otro: 'Otro' };

const CLASES_CLASIFICACION = {
  tributario: 'bg-primary-container text-on-primary-container',
  bancario: 'bg-tertiary-container text-on-tertiary-container',
  otro: 'bg-surface-container-high text-on-surface-variant',
};

const ETIQUETAS_MEDIO_DECLARACION = { sri: 'SRI', omega: 'Omega', otro: 'Otro medio' };

function etiquetaMedioDeclaracion(medio) {
  return Object.hasOwn(ETIQUETAS_MEDIO_DECLARACION, medio) ? ETIQUETAS_MEDIO_DECLARACION[medio] : medio || '';
}

function participacionTarea(tarea) {
  if (tarea.tipo !== 'declaracion') return escaparHtml(tarea.usuario_asignado_nombre || `#${tarea.usuario_asignado_id}`);
  const nombres = (tarea.aportantes || []).map((persona) => persona.nombre).filter(Boolean);
  return `<span data-equipo-declaracion="${tarea.id}" class="font-medium">Equipo</span>${nombres.length ? `<span class="block text-xs text-on-surface-variant mt-0.5">Aportaron: ${nombres.map(escaparHtml).join(' · ')}</span>` : ''}`;
}

// Tareas que son una operación en un banco (llevan banco y monto).
const ETIQUETAS_TIPO_OPERACION = { retiro: 'Retiro', deposito: 'Depósito' };

function badgeEstado(estado) {
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${CLASES_ESTADO[estado] || ''}">${ETIQUETAS_ESTADO[estado] || escaparHtml(estado)}</span>`;
}

function badgeClasificacion(tarea) {
  const clasificacion = tarea.clasificacion || 'otro';
  return `<span class="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${CLASES_CLASIFICACION[clasificacion] || ''}">${ETIQUETAS_CLASIFICACION[clasificacion] || escaparHtml(clasificacion)}</span>`;
}

/**
 * "Declarada · Omega" / "Sin declarar" — solo para tareas de tipo declaración
 * (el resto no se declara, así que no muestra nada).
 */
function badgeDeclaracion(tarea) {
  if (tarea.tipo !== 'declaracion') return '';
  if (tarea.declarado) {
    const medio = etiquetaMedioDeclaracion(tarea.medio_declaracion);
    return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-secondary-container text-on-secondary-container"><span class="material-symbols-outlined" style="font-size:12px">verified</span>Declarada${medio ? ` · ${escaparHtml(medio)}` : ''}</span>`;
  }
  return '<span class="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container-high text-on-surface-variant">Sin declarar</span>';
}

/** "Retiro · Banco Pichincha · $250.00": solo para retiros y depósitos. */
function badgeOperacion(tarea) {
  if (!ETIQUETAS_TIPO_OPERACION[tarea.tipo]) return '';
  const partes = [
    ETIQUETAS_TIPO_OPERACION[tarea.tipo],
    tarea.cuenta_nombre,
    tarea.monto_operacion != null ? `$${Number(tarea.monto_operacion).toFixed(2)}` : null,
  ].filter(Boolean);
  return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-tertiary-container text-on-tertiary-container"><span class="material-symbols-outlined" style="font-size:12px">account_balance</span>${partes.map(escaparHtml).join(' · ')}</span>`;
}
