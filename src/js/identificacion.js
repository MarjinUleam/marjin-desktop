// Validación de cédula y RUC de Ecuador (cédula: módulo 10).
// El servidor aplica las mismas reglas (app/core/identificacion.py); aquí solo
// sirve para avisar antes de enviar el formulario.

function provinciaValida(valor) {
  const provincia = Number(valor.slice(0, 2));
  return (provincia >= 1 && provincia <= 24) || provincia === 30;
}

function esCedulaValida(valor) {
  if (!/^\d{10}$/.test(valor) || !provinciaValida(valor) || Number(valor[2]) > 5) return false;
  let suma = 0;
  for (let i = 0; i < 9; i++) {
    const producto = Number(valor[i]) * (i % 2 === 0 ? 2 : 1);
    suma += producto > 9 ? producto - 9 : producto;
  }
  return (10 - (suma % 10)) % 10 === Number(valor[9]);
}

// En sociedades (9) y entidades públicas (6) solo se revisa la estructura:
// el SRI emite RUC que no cumplen el dígito verificador.
function esRucValido(valor) {
  if (!/^\d{13}$/.test(valor) || !provinciaValida(valor)) return false;
  const tercero = Number(valor[2]);
  if (tercero <= 5) return esCedulaValida(valor.slice(0, 10)) && valor.slice(10) !== '000';
  if (tercero === 6) return valor.slice(9) !== '0000';
  return tercero === 9 && valor.slice(10) !== '000';
}

if (typeof module !== 'undefined') module.exports = { esCedulaValida, esRucValido };
