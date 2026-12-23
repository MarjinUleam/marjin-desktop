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

El instalador queda en `dist/` y no se publica en ningún sitio. El flujo `.github/workflows/frontend-release.yml` publica versiones en `NAVAS2002/marjin-releases` y requiere el secreto `MARJIN_RELEASES_TOKEN`.

Mantén la misma versión entre el escritorio y el servidor: una versión nueva puede requerir migraciones del backend.

## Licencia

Todos los derechos reservados. Ver [LICENSE](LICENSE).
