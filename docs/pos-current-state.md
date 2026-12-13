# Radiografía actual del POS (fases 1-6)

## Resumen ejecutivo
WipPos opera sobre React + Electron + SQLite (Prisma). Hoy incluye flujo de caja operativo con configuración central, checkout con referencia por método de pago, historial de ventas con detalle, devoluciones auditadas y autenticación por PIN con roles OWNER/CASHIER.

El sistema persiste configuración y operación localmente en SQLite vía IPC. El POS conserva alto enfoque operativo con atajos de teclado y ahora añade borrador de ticket restaurable y notificaciones no bloqueantes.

## Módulos y rutas actuales
- `#/` POS
- `#/dashboard`
- `#/products`
- `#/inventory` (según `inventoryEnabled`)
- `#/sales`
- `#/reports` (OWNER)
- `#/settings` (OWNER)
- `#/users` (OWNER)

Guards reales en `src/App.tsx` (no solo ocultamiento de menú).

## Estado y flujos clave
POS (`src/components/POS.tsx`):
- Ticket local con undo, edición inline, búsqueda escáner, checkout modal.
- Impuesto dinámico por config (`taxRate`).
- En checkout: referencia obligatoria para tarjeta/transferencia.
- Persistencia de draft por usuario en localStorage (`wippos-ticket-draft:<userId>`).
- Toast de éxito de venta.

Historial (`src/components/SalesHistory.tsx`):
- Lista con filtros + detalle.
- Devolución parcial/total con motivo.

Usuarios (`src/components/Users.tsx`):
- Crear cajero, activar/desactivar, reset PIN.

Login (`src/components/LoginScreen.tsx` + `AuthContext`):
- Selección de usuario activo + PIN.
- Etiquetas visibles del rol en formato negocio: `Dueño` / `Cajero` (sin rol técnico en UI).

## Persistencia/IPC actual
Main process (`electron/main.ts`) expone:
- Settings: `get-app-settings`, `update-app-settings`
- Sales: `process-sale`, `get-sales`, `get-sale-detail`, `create-sale-return`
- Users/Auth: `get-active-users`, `list-users`, `create-cashier`, `set-user-active`, `reset-user-pin`, `login-with-pin`

Preload bridge:
- `electron/preload.ts` y `electron/preload.cjs`

## Reglas operativas relevantes
Inventario:
- ON => valida/disminuye/reintegra.
- OFF => no valida/no ajusta.

Devoluciones:
- No permite exceder cantidad vendida acumulada.

PIN:
- Hash con `crypto.scrypt` + sal.
- Usuarios por defecto autoasegurados: `Dueño` (owner, PIN `1234`) y `Cajero Demo` (cashier-demo, PIN `1111`).
- Compatibilidad de roles legacy en DB (`SuperAdmin`/`Admin`/`Cajero`) con normalización interna a `OWNER`/`CASHIER`.

## Archivos principales tocados (fases 5-6)
- `electron/main.ts`
- `electron/preload.ts`
- `electron/preload.cjs`
- `src/context/AuthContext.tsx`
- `src/components/LoginScreen.tsx`
- `src/components/Users.tsx`
- `src/components/POS.tsx`
- `src/App.tsx`
- `prisma/schema.prisma`
- `src/backend/salesRules.ts`

## Problemas al correr local (esta ejecución)
- `./start-web.sh`: falló por puerto ocupado (`5173`).
- `./start-electron.sh`: Vite también reportó puerto ocupado, pero Electron conectó al servidor existente; la validación terminó por timeout.
