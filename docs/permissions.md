# Roles y Permisos

## Roles base
- `OWNER`: acceso total.
- `CASHIER`: operación de caja según permisos finos y configuración.

## Permisos finos por usuario
- `canDiscount`
- `canChangePrice`
- `canReturn`
- `canVoidSale`
- `canCashInOut`
- `canViewHistory`

Se editan en `Usuarios` (OWNER).

## Reglas de autorización
- `Cash out`: puede requerir override OWNER (PIN).
- `Void sale`: si excede ventana o usuario no tiene permiso, requiere PIN OWNER.
- Los overrides se registran en `AuditEvent` (`OWNER_OVERRIDE`).

## Guards
- Se aplican en UI (menú/rutas) y en IPC de Electron.
- No depender solo de ocultar menú.
