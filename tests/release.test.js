const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const yaml = require('js-yaml');
const { prepararRelease, verificarVersion } = require('../scripts/preparar-release.cjs');

function preparar(t) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'marjin-release-test-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const version = '1.2.3';
  const feed = { provider: 'github', owner: 'MarjinUleam', repo: 'marjin-releases' };
  fs.writeFileSync(path.join(raiz, 'package.json'), JSON.stringify({ version, build: { publish: feed } }));
  fs.writeFileSync(path.join(raiz, 'package-lock.json'), JSON.stringify({ version, packages: { '': { version } } }));
  const dist = path.join(raiz, 'dist');
  fs.mkdirSync(path.join(dist, 'win-unpacked', 'resources'), { recursive: true });
  fs.writeFileSync(path.join(dist, 'win-unpacked', 'resources', 'app-update.yml'), yaml.dump(feed));
  const contenido = Buffer.from('instalador de prueba');
  const instalador = path.join(dist, `Marjin Setup ${version}.exe`);
  fs.writeFileSync(instalador, contenido);
  fs.writeFileSync(`${instalador}.blockmap`, zlib.gzipSync(JSON.stringify({ version: '2', files: [{ offset: 0, sizes: [contenido.length] }] })));
  const sha512 = crypto.createHash('sha512').update(contenido).digest('base64');
  const metadata = { version, path: `Marjin-Setup-${version}.exe`, sha512, files: [{ url: `Marjin-Setup-${version}.exe`, size: contenido.length, sha512 }] };
  fs.writeFileSync(path.join(dist, 'latest.yml'), yaml.dump(metadata));
  return { raiz, version, dist, instalador, contenido, destino: path.join(raiz, 'release-assets') };
}

test('prepara solo instalador, blockmap y metadata con los nombres públicos correctos', t => {
  const datos = preparar(t);
  fs.writeFileSync(path.join(datos.dist, 'archivo-local-privado.txt'), 'no publicar');
  fs.writeFileSync(path.join(datos.dist, 'Marjin Setup 0.0.1.exe'), 'versión anterior');
  const nombres = prepararRelease(datos);
  assert.deepEqual(fs.readdirSync(datos.destino).sort(), [...nombres].sort());
  assert.deepEqual(fs.readFileSync(path.join(datos.destino, 'Marjin-Setup-1.2.3.exe')), datos.contenido);
});

test('rechaza un instalador alterado antes de preparar archivos para publicación', t => {
  const datos = preparar(t);
  const alterado = Buffer.from(datos.contenido);
  alterado[0] ^= 1;
  fs.writeFileSync(datos.instalador, alterado);
  assert.throws(() => prepararRelease(datos), /SHA-512/);
  assert.equal(fs.existsSync(datos.destino), false);
});

test('rechaza versiones diferentes y credenciales en el feed distribuido', t => {
  const datos = preparar(t);
  assert.throws(() => verificarVersion('1.2.4', datos.raiz), /coincidir/);
  assert.throws(() => verificarVersion('1.2.3-beta.1', datos.raiz), /estable/);
  fs.writeFileSync(path.join(datos.dist, 'win-unpacked', 'resources', 'app-update.yml'), yaml.dump({
    provider: 'github', owner: 'MarjinUleam', repo: 'marjin-releases', token: 'credencial-ficticia',
  }));
  assert.throws(() => prepararRelease(datos), /credenciales/);
  assert.equal(fs.existsSync(datos.destino), false);
});
