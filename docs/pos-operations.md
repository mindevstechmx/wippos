# POS Operations (Mono-Caja)

## Flujo diario
1. Iniciar sesión con PIN.
2. Abrir turno en `Turnos/Caja` con efectivo inicial.
3. Operar ventas en `Ventas (POS)`.
4. Registrar entradas/retiros de efectivo en `Turnos/Caja`.
5. Revisar historial de ventas/devoluciones y reimprimir cuando aplique.
6. Cerrar turno con efectivo contado.

## Turnos y caja
- Apertura: `Turnos/Caja` -> `Abrir turno` (monto inicial).
- Cierre: capturar `Efectivo contado al cierre` -> `Cerrar turno`.
- Entradas/retiros: seleccionar tipo (`Entrada`/`Retiro`), monto y motivo.
- El retiro puede pedir PIN de OWNER según configuración/permisos.

## POS y cobro
- Si no hay turno abierto, `Cobrar` se bloquea y muestra guía.
- Checkout requiere referencia para `Tarjeta` y `Transferencia`.
- Se puede imprimir ticket automáticamente (si está habilitado).

## Personalizar ticket
- Ruta: `Configuración` -> sección `Ticket`.
- Se puede editar:
  - Datos de negocio (`nombre`, `dirección`, `teléfono`, `RFC`, `mensaje final`).
  - Estilo (`fuente`, tamaños base/header/total, interlineado, densidad, alineación).
  - Visibilidad (`RFC`, `cajero`, `referencia de pago`, `mensaje final`).
  - Ancho papel (`58mm`/`80mm`) y logo.
- `Vista previa en vivo`: actualiza al instante y usa la misma plantilla que impresión real.
- `Imprimir prueba`: imprime exactamente el formato de la vista previa actual.
- `Restaurar valores por defecto`: resetea solo la configuración del ticket.
- Nota logo por método:
  - `Impresión del sistema`: logo soportado.
  - `ESC/POS directo`: si no hay rasterización disponible, el logo se omite sin bloquear impresión.

## Operación con teclado
- Entrada numérica global (sin click en input) en pantallas de montos:
  - `Turnos/Caja`: efectivo inicial, efectivo contado, monto de entrada/retiro.
  - `Checkout` (efectivo): campo `Recibido`.
- Teclas soportadas para montos: `0-9`, `Numpad0-9`, `.`, `NumpadDecimal`, `Backspace`, `Esc` (limpiar), `Enter` (confirmar/avanzar).
- Regla de seguridad: no se interceptan atajos cuando el usuario está escribiendo en `input/textarea/contenteditable` (incluye buscador POS y campos de texto como motivo/referencia).
- Ticket POS:
  - `ArrowUp` / `ArrowDown`: mueve la línea seleccionada.
  - `+` / `NumpadAdd`: incrementa cantidad de la línea seleccionada.
  - `-` / `NumpadSubtract`: decrementa cantidad de la línea seleccionada (respetando mínimo/reglas de unidad).
  - `Delete`: elimina línea seleccionada.
  - `Ctrl+Z`: deshace última acción del ticket.
- Al ajustar cantidad por teclado, la línea afectada muestra un resaltado corto de borde/ring para feedback visual.

## Historial y post-venta
- En detalle de venta: `Reimprimir`, `Devolver`, `Anular` (según permiso/override).
- `Anular` no borra venta: cambia estado a `ANULADA`.
- Devoluciones y anulaciones ajustan inventario cuando `inventarioEnabled` está activo.

## Inventario
- Pantalla `Resurtido`: movimientos `Resurtido` y `Ajuste salida`.
- Cada movimiento se registra en kardex (`InventoryMovement`) con tipo y motivo.

## Troubleshooting
- Error `No handler registered ...`: recompilar Electron con `npm run build:electron-main` y reiniciar.
- POS no deja cobrar: verificar turno abierto en `Turnos/Caja`.
- Retiro de efectivo rechazado: revisar permisos del usuario o usar PIN OWNER.
- Impresión falla: validar impresora en `Configuración` y correr `Imprimir prueba`.
- Migraciones pendientes: ejecutar `npm run migrate:deploy`.
- `vite` no inicia con `EPERM 0.0.0.0:5173`: el entorno bloquea bind de puerto; probar en host local con permisos de red o cambiar puerto de desarrollo.
- `restart-electron.sh` ahora intenta modo dev y, si falla, hace fallback a modo local (`dist`) automáticamente.
- Si Electron cae con `sandbox_host_linux`/`SIGTRAP` en entornos restringidos, ejecutar en sesión de escritorio local (no sandboxed CI/contenedor).
