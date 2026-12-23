const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const yaml = require('js-yaml');

const REPO_RELEASES = { provider: 'github', owner: 'MarjinUleam', repo: 'marjin-releases' };
const VERSION_ESTABLE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function exigir(condicion, mensaje) {
  if (!condicion) throw new Error(mensaje);
}

function verificarFeed(feed) {
  exigir(feed && Object.entries(REPO_RELEASES).every(([k, v]) => feed[k] === v),
    'El proveedor debe ser el repositorio público MarjinUleam/marjin-releases.');
  exigir(!feed.private && !feed.token && !feed.requestHeaders,
    'La configuración distribuida no puede incluir credenciales ni un proveedor privado.');
}

function verificarVersion(version, raiz = path.join(__dirname, '..')) {
  exigir(VERSION_ESTABLE.test(version), 'La versión debe tener el formato estable X.Y.Z.');
  const paquete = JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8'));
  const bloqueo = JSON.parse(fs.readFileSync(path.join(raiz, 'package-lock.json'), 'utf8'));
  exigir(paquete.version === version && bloqueo.version === version && bloqueo.packages?.['']?.version === version,
    'La versión solicitada debe coincidir con package.json y package-lock.json.');
  verificarFeed(paquete.build?.publish);
  return version;
}

function prepararRelease({ version, raiz = path.join(__dirname, '..'), dist = path.join(raiz, 'dist'), destino = path.join(dist, 'release-assets') }) {
  verificarVersion(version, raiz);
  const metadata = fs.readFileSync(path.join(dist, 'latest.yml'));
  const info = yaml.load(metadata.toString('utf8'));
  const nombre = `Marjin-Setup-${version}.exe`;
  exigir(info?.version === version, 'latest.yml no corresponde a la versión solicitada.');
  exigir(Array.isArray(info.files) && info.files.length === 1 && !info.packages,
    'Se espera un único instalador NSIS para Windows.');
  const archivo = info.files[0];
  exigir(info.path === nombre && archivo.url === nombre,
    'latest.yml debe referirse al nombre público seguro del instalador.');
  const candidatos = [nombre, `Marjin Setup ${version}.exe`].map(n => path.join(dist, n));
  const instalador = candidatos.find(n => fs.existsSync(n));
  exigir(instalador, 'No se encontró el instalador indicado en latest.yml.');
  const contenido = fs.readFileSync(instalador);
  const sha512 = crypto.createHash('sha512').update(contenido).digest('base64');
  exigir(contenido.length > 0 && archivo.size === contenido.length,
    'El tamaño del instalador no coincide con latest.yml.');
  exigir(archivo.sha512 === sha512 && info.sha512 === sha512,
    'El SHA-512 del instalador no coincide con latest.yml.');
  const blockmap = fs.readFileSync(`${instalador}.blockmap`);
  const mapa = JSON.parse(zlib.gunzipSync(blockmap, { maxOutputLength: 8 * 1024 * 1024 }).toString('utf8'));
  exigir(mapa.version === '2' && Array.isArray(mapa.files) && mapa.files.length === 1,
    'El blockmap del instalador no es válido.');
  exigir(mapa.files[0].offset === 0 && Array.isArray(mapa.files[0].sizes)
    && mapa.files[0].sizes.every(n => Number.isSafeInteger(n) && n > 0)
    && mapa.files[0].sizes.reduce((a, b) => a + b, 0) === contenido.length,
  'El blockmap no corresponde al tamaño del instalador.');
  verificarFeed(yaml.load(fs.readFileSync(path.join(dist, 'win-unpacked', 'resources', 'app-update.yml'), 'utf8')));
  exigir(!fs.existsSync(destino), 'La carpeta de publicación ya existe; utiliza una carpeta nueva.');
  fs.mkdirSync(destino, { recursive: true });
  fs.writeFileSync(path.join(destino, nombre), contenido);
  fs.writeFileSync(path.join(destino, `${nombre}.blockmap`), blockmap);
  fs.writeFileSync(path.join(destino, 'latest.yml'), metadata);
  return [nombre, `${nombre}.blockmap`, 'latest.yml'];
}

if (require.main === module) {
  try {
    const [version, opcion] = process.argv.slice(2);
    if (opcion === '--solo-version') {
      verificarVersion(version);
      console.log(`Versión ${version} y proveedor verificados.`);
    } else {
      console.log(JSON.stringify(prepararRelease({ version })));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { verificarVersion, prepararRelease };
