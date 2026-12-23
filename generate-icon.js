/**
 * Genera build/icon.ico a partir del logo del escritorio — distinto del SVG
 * plano que sigue usando la PWA. Fuente de verdad: build/logo-source.svg si
 * existe (se rasteriza en el momento); si no, cae a build/logo-source.png
 * (un PNG cuadrado de alta resolución ya rasterizado a mano). Re-correr este
 * script (`npm run icon`) cada vez que el logo cambie — electron-builder toma
 * el .ico de acá para el instalador/accesos directos, y main.js lo usa para
 * el ícono de la ventana.
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const pngToIco = require('png-to-ico');

const SVG_ORIGEN = path.join(__dirname, 'build', 'logo-source.svg');
const PNG_ORIGEN = path.join(__dirname, 'build', 'logo-source.png');
const CARPETA_SALIDA = path.join(__dirname, 'build');
const TAMANOS = [16, 24, 32, 48, 64, 128, 256];
// Resolución del PNG "maestro" que se guarda en build/logo-source.png cuando
// la fuente es el SVG — sirve de referencia visual y de respaldo si el SVG
// se pierde, sin tener que abrir un editor vectorial para verlo.
const TAMANO_MAESTRO = 1024;

async function generar() {
  fs.mkdirSync(CARPETA_SALIDA, { recursive: true });

  // sharp no permite llamar resize() dos veces sobre el mismo pipeline, así
  // que "origen" se deja SIN resize propio — cada tamaño (incluido el
  // maestro) sale de un .clone().resize(...) independiente.
  const usaSvg = fs.existsSync(SVG_ORIGEN);
  const origen = usaSvg ? sharp(SVG_ORIGEN, { density: 384 }) : sharp(PNG_ORIGEN);

  if (usaSvg) {
    await origen.clone().resize(TAMANO_MAESTRO, TAMANO_MAESTRO).png().toFile(PNG_ORIGEN);
  }

  const buffersPng = await Promise.all(
    TAMANOS.map((tamano) => origen.clone().resize(tamano, tamano).png().toBuffer())
  );

  const bufferIco = await pngToIco.default(buffersPng);
  const rutaIco = path.join(CARPETA_SALIDA, 'icon.ico');
  fs.writeFileSync(rutaIco, bufferIco);
  console.log('Generado:', rutaIco);
}

generar().catch((error) => {
  console.error('No se pudo generar el ícono:', error);
  process.exit(1);
});
