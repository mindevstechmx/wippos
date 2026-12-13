# POS Features (Mono-Caja)

## Estado general
WipPos opera como POS mono-caja con Electron + SQLite + Prisma, sin dependencia de sync remoto.

## Configuración central
Pantalla `#/settings` (OWNER):
- UI: `cashier` / `touch`
- Operación: inventario ON/OFF, devoluciones, impuesto, historial/turnos para cajero
- Impresión: método, ancho, impresora, auto-impresión
- Seguridad operativa: ventana de anulación, cash out con override OWNER
- Backup/restore local

## Ticket preview/personalization
- Submódulo `Configuración > Ticket`.
- Personalización en vivo:
  - Datos de negocio (`nombre`, `dirección`, `teléfono`, `RFC`, `mensaje final`)
  - Fuente (`system`, `mono`, `sans`, `serif`)
  - Tamaños (`base`, `header`, `total`), interlineado, densidad y alineación
  - Mostrar/ocultar `RFC`, `cajero`, `referencia de pago`, `mensaje final`
  - Carga de logo y tamaño de logo
- Vista previa en vivo usa el mismo renderer que impresión real.
- `Imprimir prueba` usa el mismo pipeline de impresión.

## Turnos y caja
- `Turno` abierto/cerrado con fondo inicial y conteo final.
- Movimientos: `CASH_IN` / `CASH_OUT` con motivo.
- Cierre calcula:
  - esperado = fondo inicial + ventas efectivo + cash in - cash out - devoluciones efectivo
  - diferencia = contado - esperado

## Ventas / checkout
- No permite vender sin turno abierto.
- Cobro con referencia obligatoria en `CARD` y `TRANSFER`.
- Impresión de ticket (manual/automática según config).

## Historial / devoluciones / anulación
- Historial con filtros y detalle.
- Devolución parcial/total con motivo.
- `Void sale` con motivo, sin borrar venta (status `VOID`).
- Ajuste inventario en devolución/anulación cuando inventario está activo.

## Inventario (kardex)
- `InventoryMovement` con tipos: `SALE`, `RETURN`, `VOID`, `RESTOCK`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT`.
- Ajustes manuales desde `Resurtido`.

## Usuarios y permisos
- Login por PIN.
- Permisos finos por cajero:
  - canDiscount
  - canChangePrice
  - canReturn
  - canVoidSale
  - canCashInOut
  - canViewHistory
- Override OWNER por PIN para acciones sensibles.

## Bitácora / auditoría
`AuditEvent` registra:
- login/logout
- apertura/cierre turno
- cash in/out
- venta/devolución/anulación
- cambios de configuración
- cambios de usuario/permisos
- overrides OWNER

## Reportes y export
- Reporte de utilidad + reporte operativo (métodos de pago, devoluciones por motivo, turnos).
- Export CSV: ventas, devoluciones, turnos, bitácora.

## Migraciones
- Prisma Migrate versionado (sin db push).
- Baseline + migración de modelos mono-caja.
- Deploy idempotente en arranque local de Electron.
