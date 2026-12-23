# MARJIN — Aplicación de escritorio

Cliente de escritorio de MARJIN, hecho con Electron, HTML, JavaScript y Tailwind CSS. Se conecta a la API del repositorio `marjin-backend`.

## Desarrollo

Requiere Node.js 24.

```bash
npm ci
npm start          # compila Tailwind y abre Electron
npm test           # pruebas Node
npm run test:ui    # pruebas de interfaz
```

En el primer arranque, la pantalla **Configurar servidor** pide la URL de la API, por ejemplo `http://192.168.1.10:8000`. No uses `localhost` si el servidor está en otra máquina.

## Instalador de Windows

```bash
npm run build -- --win --x64
```

El instalador queda en `dist/` y no se publica en ningún sitio.

## Publicación y actualización automática

Cada push a `main` ejecuta `.github/workflows/frontend-release.yml`: calcula la versión (`X.Y` de `package.json` y, como último número, el contador de ejecuciones), pasa las pruebas, compila el instalador de Windows y lo publica en [MarjinUleam/marjin-releases](https://github.com/MarjinUleam/marjin-releases). Las aplicaciones instaladas consultan ese repositorio al abrirse y cada 4 horas, descargan la versión nueva y la instalan al cerrar (o al pulsar reiniciar). Los cambios solo de `.md` y `LICENSE` no publican.

Requisitos: el repositorio `marjin-releases` debe ser **público** y el secreto de Actions `MARJIN_RELEASES_TOKEN` debe tener permiso de escritura de contenido sobre él. Para pasar a otra serie de versiones (por ejemplo 1.2.N), cambia `X.Y` en `package.json` y `package-lock.json`.

Mantén la misma versión entre el escritorio y el servidor: una versión nueva puede requerir migraciones del backend.

## Licencia

Todos los derechos reservados. Ver [LICENSE](LICENSE).
