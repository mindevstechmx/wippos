# Plan de migración de WipPos a Rust nativo (egui)

Documento vivo. Objetivo: reescribir WipPos como aplicación nativa en Rust con **egui/eframe** para la UI, conservando el comportamiento operativo y los datos de los clientes actuales, sin interrumpir la versión Electron+React que está en producción.

- Versión origen: [`../wippos-react/`](../wippos-react/) (Electron 29 + React 18 + Prisma/SQLite).
- Versión objetivo: esta carpeta (`wippos-rust/`).
- Stack UI: [egui](https://github.com/emilk/egui) + eframe (modo inmediato, GPU, multiplataforma).
- Base de datos: **misma base SQLite** (`dev.db`) para permitir migración directa de datos.

---

## 1. Principios de la migración

1. **Paridad funcional antes que mejoras.** Cada pantalla migrada debe cubrir lo que ya hace la versión React; las mejoras van a un backlog posterior.
2. **Compatibilidad de datos.** Mismo esquema SQLite (tablas/columnas) para que un cliente pueda abrir su base actual con la versión Rust sin exportar/importar.
3. **La versión React sigue siendo la de producción** hasta que la versión Rust pase el criterio de corte (fase 6). Ambas conviven en el repo.
4. **Nada de pérdida de trazabilidad.** Movimientos de inventario, auditoría, turnos y respaldos mantienen su semántica.
5. **Decisiones registradas.** Cada decisión técnica relevante se documenta (ADR corto) en `wippos-rust/docs/adr/`.

---

## 2. Decisiones técnicas propuestas

| Tema | Decisión | Motivo |
|---|---|---|
| Framework UI | `eframe` + `egui` | Nativo, sin webview, rendimiento alto, multiplataforma. |
| Acceso a datos | `rusqlite` (feature `bundled`) + pool simple (`r2d2_sqlite` o conexión por hilo) | Síncrono, maduro, sin runtime async; encaja con una BD local y un solo proceso. |
| Migraciones | `rusqlite_migration` con SQL versionado espejo de `prisma/migrations` | Mantener compatibilidad exacta del esquema. |
| Dinero | `rust_decimal` en código; persistir como `REAL` (compatible) | Evitar errores de coma flotante sin romper la BD actual. |
| IDs | `uuid` v4 como texto | Igual que Prisma hoy. |
| Fechas | `chrono` (UTC en BD, local `es-MX` en UI) | Compatible con columnas `DATETIME` actuales. |
| Errores | `thiserror` en dominio, `anyhow` en límites de aplicación | Mensajes claros para UI y logs. |
| Logs | `tracing` + `tracing-subscriber` a archivo rotativo | Equivalente a los logs actuales para soporte. |
| Configuración | Tabla `Config` existente + archivo JSON en `%APPDATA%\WipPos` para preferencias de UI | Paridad con la app actual. |
| Hilos | UI en hilo principal; operaciones de BD en hilo dedicado con canal de comandos | egui repinta a 60 fps y no debe bloquearse. |
| Impresión | ESC/POS por cola RAW de Windows (`windows` crate) + tickets HTML→PDF solo para reimpresión | Paridad con impresoras térmicas actuales. |
| Exportes | `csv` para CSV, `printpdf` para PDF | Ligero, sin dependencias de sistema. |
| Pruebas UI | `egui_kittest` (harness oficial) + `insta` para snapshots de texto | Permite probar pantallas sin abrir ventana. |
| Empaquetado | `cargo-packager` o script NSIS con `cargo build --release` | Instalador `.exe` equivalente al actual. |
| Idioma | Textos en español `es-MX` directamente en código (sin i18n por ahora) | Igual que hoy; i18n queda en backlog. |

Estructura propuesta del workspace:

```
wippos-rust/
├── Cargo.toml                # workspace
├── crates/
│   ├── wippos-core/          # dominio, DB, servicios (sin UI)
│   ├── wippos-printing/      # ESC/POS, PDF
│   ├── wippos-sync/          # reportes diarios al panel admin
│   └── wippos-app/           # binario principal con eframe/egui
├── migrations/               # SQL compatible con Prisma
├── docs/adr/                 # decisiones de arquitectura
└── assets/                   # iconos, fuentes
```

---

## 3. Fases

### Fase 0 — Preparación (≈1 semana)

- [ ] Inventario de funcionalidades de `wippos-react` (pantallas, IPC, reglas) y matriz de paridad.
- [ ] Congelar el esquema SQLite: exportar DDL real y comparar con `prisma/schema.prisma`.
- [ ] Crear workspace, CI (fmt, clippy `-D warnings`, tests) y ADRs iniciales.
- [ ] Definir criterios de aceptación por módulo con el negocio.

**Salida:** matriz de paridad y workspace vacío compilando.

### Fase 1 — Fundaciones de datos y dominio (≈2–3 semanas)

- [ ] Capa de BD con `rusqlite`: apertura, migraciones, backup (`VACUUM INTO`), transacciones.
- [ ] Modelos de dominio: `Product`, `Category`, `InventoryMovement`, `Sale`, `SaleItem`, `Customer`, `Credit`, `Shift`, `CashMovement`, `AuditEvent`, `Config`.
- [ ] Reglas de venta portadas de `src/backend/salesRules.ts` (impuestos, descuentos, redondeo, crédito).
- [ ] Servicio de auditoría y movimientos de inventario con la misma semántica.
- [ ] Pruebas unitarias de reglas y servicios con una BD temporal.

**Salida:** `wippos-core` cubre toda la lógica de negocio con tests, sin UI.

### Fase 2 — Shell de la aplicación y Catálogo (≈4 semanas)

- [ ] Ventana eframe, navegación lateral (Panel, Caja, Catálogo, Ventas, Clientes, Turnos, Movimientos, Reportes, Configuración, Ayuda).
- [ ] Sistema visual: tema (colores configurables), densidad cajero/táctil, tipografías, iconos.
- [ ] Componentes reutilizables: tablas ordenables, diálogos modales, toasts, confirmaciones, teclado numérico táctil.
- [ ] Catálogo: productos, categorías, CRUD, orden, búsqueda, paginación, stock bajo.
- [ ] **Actualización masiva de inventario**: modos conteo/catálogo, filtro por categoría, export/import CSV con las protecciones actuales (UTF-8/Latin-1, NFC, SKU numérico, inyección de fórmulas).

**Salida:** catálogo operativo con importación masiva validada contra archivos reales.

### Fase 3 — Punto de venta y operación diaria (≈4–6 semanas)

- [ ] POS: búsqueda/escáner, carrito, edición inline, atajos (F10/F2/F8/Ctrl+Z/Delete/Esc/Enter), modo táctil.
- [ ] Cobro: efectivo, tarjeta, crédito, cambio, referencias, autorizaciones por permiso.
- [ ] Devoluciones y cancelaciones con motivo y autorización.
- [ ] Turnos: apertura, cierre, arqueo, diferencia; movimientos de caja.
- [ ] Clientes y crédito: abonos, límites, estados de cuenta.
- [ ] Impresión de tickets ESC/POS y apertura de cajón.
- [ ] Respaldos automáticos/manuales y restauración desde UI.

**Salida:** un turno completo (abrir caja → vender → devolver → cerrar turno) funciona de punta a punta.

### Fase 4 — Reportes y administración (≈2–3 semanas)

- [ ] Reportes de utilidad, ventas, operativos y de turnos.
- [ ] Exportación CSV y PDF con los mismos campos actuales.
- [ ] Bitácora de auditoría con filtros y exportación.
- [ ] Usuarios, roles y permisos configurables.
- [ ] Asistente de instalación inicial y verificación de requisitos.

### Fase 5 — Integraciones y migración de datos (≈2 semanas)

- [ ] Sincronización de reportes diarios con el panel admin (`server/`), misma API y claves.
- [ ] Apertura directa de una base `dev.db` existente y verificación de compatibilidad (script de auditoría de datos).
- [ ] Importación de configuración y preferencias.
- [ ] Logs de diagnóstico y utilidades de soporte.

**Salida:** un cliente piloto puede operar con la versión Rust usando su base actual.

### Fase 6 — Endurecimiento y corte (≈2–3 semanas)

- [ ] QA funcional completo contra la matriz de paridad.
- [ ] Pruebas de rendimiento (1,000+ productos, turnos largos, importaciones de 5,000 filas).
- [ ] Pruebas de impresión en hardware real (58 mm y 80 mm).
- [ ] Empaquetado NSIS firmado, versionado y notas de liberación.
- [ ] Piloto en una sucursal con convivencia y plan de reversa.
- [ ] Criterio de corte: 2 semanas sin incidentes críticos y paridad ≥95%.

**Estimación total indicativa:** 18–25 semanas con 1–2 desarrolladores.

---

## 4. Riesgos principales

| Riesgo | Mitigación |
|---|---|
| egui es modo inmediato: formularios y tablas complejas requieren disciplina de estado | Definir el patrón de estado por pantalla en fase 2 y reutilizarlo; componentes propios probados. |
| Impresión térmica en Windows es sensible al driver | Prueba temprana en fase 3 con las impresoras del cliente; fallback a spooler RAW. |
| Divergencia de esquema con Prisma | Congelar DDL en fase 0 y probar contra copias reales de `dev.db`. |
| Reglas de negocio con matices (redondeo, descuentos, crédito) | Portar `salesRules` con tests que repliquen casos de la versión React. |
| Accesibilidad y escalado HiDPI en egui | Revisar `pixels_per_point`, zoom y tamaños táctiles desde fase 2. |
| Driver Vulkan de Intel (`igvk64.dll`) crashea con el renderer wgpu (confirmado en este equipo, 0xc0000005) | Usar el renderer **glow (OpenGL)** de eframe por defecto; probar en equipos con gráficos Intel y documentar fallback. |
| Doble mantenimiento durante la migración | Congelar features nuevas en React salvo correcciones críticas; todo lo nuevo va a Rust. |

---

## 5. Matriz de paridad (checklist base)

| Módulo | Estado Rust | Criterio de aceptación |
|---|---|---|
| Catálogo + categorías | ☐ | CRUD, búsqueda, orden, stock bajo |
| Actualización masiva CSV | ☐ | Conteo y catálogo, filtro por categoría, validaciones actuales |
| POS / carrito / atajos | ☐ | Venta completa con escáner y teclado |
| Cobro y crédito | ☐ | Efectivo, tarjeta, crédito, cambio |
| Devoluciones y cancelaciones | ☐ | Con autorización y movimientos |
| Turnos y caja | ☐ | Apertura, cierre, arqueo, movimientos |
| Clientes y crédito | ☐ | Abonos y estados de cuenta |
| Reportes CSV/PDF | ☐ | Mismos campos y totales |
| Auditoría | ☐ | Registro y filtros |
| Impresión ESC/POS | ☐ | Ticket correcto en 58/80 mm |
| Respaldos | ☐ | Crear/restaurar sin pérdida |
| Sincronización diaria | ☐ | Envío y reintentos |
| Instalación y requisitos | ☐ | Instalador NSIS funcional |

---

## 6. Criterio de corte

1. Matriz de paridad ≥95% con módulos críticos al 100%.
2. Una sucursal piloto operando 2 semanas sin incidentes críticos.
3. Respaldos y restauración verificados con datos reales.
4. Plan de reversa documentado (volver a la versión Electron con la misma base).
