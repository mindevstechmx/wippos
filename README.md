# WipPos

Sistema de **punto de venta (POS) de escritorio** para pequeños y medianos comercios, desarrollado por [Mindevs.tech](https://mindevs.tech). Está pensado como una aplicación **local-first**: opera sin conexión a internet, guarda toda la información en el equipo (SQLite) y se empaqueta con Electron para Windows, macOS y Linux.

La interfaz está completamente en español y adaptada al contexto fiscal/comercial de México (moneda, locales y formatos `es-MX`).

---

## Características principales

### Caja / Punto de venta
- Búsqueda de productos con lector de código de barras y atajos de teclado (`F10`, `F2`, `F8`, `Ctrl+Z`, etc.).
- Dos modos de operación: **Cajero** (densidad alta, teclado/escáner) y **Táctil** (botones grandes).
- Venta fraccionada (decimales) por producto, descuentos con permisos, cobro en efectivo, tarjeta o crédito.
- Impresión de tickets en impresoras ESC/POS, apertura de cajón de dinero y ticket de prueba.
- Carrito con edición inline de cantidades y confirmaciones de seguridad.

### Catálogo e inventario
- Productos, categorías con color, precios de compra/venta, stock y umbral de stock bajo.
- Movimientos de inventario auditables (venta, devolución, cancelación, resurtido, ajustes).
- **Actualización masiva de inventario desde Excel/CSV**:
  - *Conteo de stock*: exporta el inventario (todo o por categoría), se llena la columna `stock_nuevo` y se recarga para ajustar cantidades.
  - *Catálogo completo*: exporta todos los campos, permite editar precios/datos y **crear productos nuevos** al recargar el archivo.
- Exportación de inventario a PDF y detección de productos con stock bajo.

### Clientes y crédito
- Registro de clientes, ventas a crédito, límites de crédito y abonos.

### Turnos y caja
- Apertura y cierre de turno, fondo inicial, arqueo, diferencia y movimientos de efectivo (entradas/salidas) con autorizaciones.

### Ventas y reportes
- Historial de ventas, devoluciones y cancelaciones con motivo y autorización.
- Reportes de utilidad, operativos y de turnos; exportación a CSV y PDF.

### Seguridad y operación
- Roles Dueño/Cajero con permisos granulares (descuentos, cambio de precios, devoluciones, cancelaciones, etc.).
- Bitácora de auditoría completa con actor y autorizador.
- Respaldos automáticos y manuales de la base de datos, con restauración.
- Asistente de instalación inicial y verificación de requisitos del sistema.
- Sincronización opcional de reportes diarios con el panel administrativo web incluido (`server/` + `admin-web/`).

---

## Stack tecnológico

| Capa | Tecnología |
|---|---|
| Shell de escritorio | Electron 29 |
| UI | React 18 + TypeScript + Tailwind CSS 4 + Vite 5 |
| Base de datos | SQLite con Prisma ORM 6 (`better-sqlite3`) |
| Importación/exportación | CSV nativo + `exceljs` |
| Impresión | ESC/POS y HTML |
| Pruebas | Vitest + Testing Library |
| Empaquetado | electron-builder (NSIS, DMG, AppImage) |

---

## Arquitectura

```
electron/            Proceso principal (main) y preload (contextBridge)
  main.ts            IPC, Prisma, respaldos, impresión, CSV, auditoría
  preload.ts/.cjs    API segura expuesta al renderer (window.electronAPI)
src/
  components/        Pantallas React (POS, Catálogo, Reportes, Ajustes, Ayuda…)
  backend/           Reglas de negocio y utilidades compartidas
  context/           Estado global (auth, configuración)
  db/                Cliente Prisma del renderer
  shared/            Plantillas y utilidades comunes
  types/             Tipos compartidos
prisma/
  schema.prisma      Modelo de datos
  migrations/        Migraciones versionadas
server/              Servidor del panel admin (sincronización de reportes)
admin-web/           UI estática del panel admin
docs/                Documentación técnica y operativa
build/               Recursos de empaquetado (iconos, DB semilla)
```

La base de datos se crea en el directorio de datos del usuario (`%APPDATA%\WipPos\data` en Windows) y las migraciones se aplican automáticamente al iniciar o al empaquetar.

---

## Requisitos

- Node.js 18 o superior y npm.
- Windows 10/11 para generar el instalador NSIS (también se puede empaquetar para macOS/Linux desde sus respectivos sistemas).

## Puesta en marcha (desarrollo)

```bash
npm install
npm run prisma:generate
npm run migrate:deploy
npm run dev
```

Esto levanta Vite en `http://127.0.0.1:5173` y abre la app en Electron con recarga en caliente.

## Compilación y empaquetado

```bash
npm run build          # build completo + instalador para el sistema actual
npm run package:win    # instalador NSIS para Windows
npm run package:mac    # DMG para macOS
npm run package:linux  # AppImage para Linux
```

Los artefactos se generan en `release/` (por ejemplo `release/WipPos Setup 1.2.0.exe`).

## Pruebas y calidad

```bash
npm run test:run   # suite de pruebas
npm run lint       # ESLint con cero advertencias permitidas
```

## Base de datos y respaldos

```bash
npm run migrate:status   # estado de migraciones
npm run migrate:deploy   # aplicar migraciones
npm run migrate:dev      # crear/aplicar migraciones en desarrollo
```

Los respaldos automáticos y manuales se gestionan desde **Configuración → Respaldos** dentro de la aplicación.

---

## Panel administrativo (opcional)

El servidor `server/admin-server.mjs` expone un panel web para consultar los reportes diarios sincronizados desde las cajas. Se puede ejecutar con:

```bash
npm run admin:server
```

Requiere las variables `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `REPORTS_API_KEY` y `ADMIN_AUTH_SECRET` (ver `.env.example`). También hay configuración de Docker (`Dockerfile.admin-web`, `docker-compose.admin-web.yml`).

---

## Documentación

- [Operación del POS](docs/pos-operations.md)
- [Funcionalidades](docs/pos-features.md)
- [Estado actual](docs/pos-current-state.md)
- [Permisos](docs/permissions.md)
- [Migraciones](docs/migrations.md)
- [Respaldos y restauración](docs/backup-restore.md)

Dentro de la aplicación, el menú **Ayuda** incluye guías paso a paso, entre ellas el proceso de actualización masiva de inventario.

---

## Licencia

Software privado propiedad de Mindevs.tech. Todos los derechos reservados.
