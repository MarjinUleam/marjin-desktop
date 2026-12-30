// Reglas para los formularios. El servidor aplica las mismas
// (app/core/validaciones.py y fechas.py); aquí avisan antes de enviar.

// Letras de cualquier idioma, espacios, apóstrofo, guion y punto (D'Angelo, Agüero, Ma. José).
function esNombreValido(nombre) {
  return nombre.length >= 3 && /^\p{L}+(?:[ .'’-]+\p{L}+)*\.?$/u.test(nombre);
}

function esCelularValido(numero) {
  return /^09\d{8}$/.test(numero);
}

function esEmailValido(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** Suma años a una fecha YYYY-MM-DD; un 29 de febrero pasa al 28. */
function sumarAnios(fechaISO, anios) {
  const resto = fechaISO.slice(4);
  return `${Number(fechaISO.slice(0, 4)) + anios}${resto === '-02-29' ? '-02-28' : resto}`;
}

/** Mensaje de error de un <input type="number"> de dinero, o null si está bien. El mínimo sale de su atributo min. */
function errorDeMonto(input, nombre, { obligatorio = false } = {}) {
  const v = input.validity;
  // Con texto que no es un número, value llega vacío: sin badInput parecería que no se escribió nada.
  if (v.badInput) return `${nombre}: escribe un número válido.`;
  if (input.value === '') return obligatorio ? `${nombre}: es obligatorio.` : null;
  if (v.rangeUnderflow) return Number(input.min) > 0 ? `${nombre}: debe ser mayor que 0.` : `${nombre}: no puede ser negativo.`;
  if (v.stepMismatch) return `${nombre}: usa como máximo dos decimales.`;
  if (Math.abs(Number(input.value)) >= 1e8) return `${nombre}: es una cantidad demasiado grande.`;
  return null;
}

/** Filtros "desde / hasta": si se cruzan, el otro extremo se mueve al mismo día. Llamar antes de añadir otros listeners. */
function enlazarRango(desde, hasta) {
  const ajustar = (cambiado, otro) => cambiado.addEventListener('change', () => {
    // Al teclear el año pasa por valores como 0002: todavía no es la fecha que se quiere.
    if (cambiado.value < '1900') return;
    if (desde.value && hasta.value && desde.value > hasta.value) {
      otro.value = cambiado.value;
      otro.dispatchEvent(new Event('change'));
    }
  });
  ajustar(desde, hasta);
  ajustar(hasta, desde);
}

if (typeof module !== 'undefined') module.exports = { esNombreValido, esCelularValido, esEmailValido, sumarAnios, errorDeMonto, enlazarRango };
