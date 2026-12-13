# WipPos — versión Rust (en planeación)

Esta carpeta está reservada para la migración de WipPos a **Rust**. Todavía no contiene código; el objetivo es conservar la versión actual en [`../wippos-react/`](../wippos-react/) mientras se desarrolla la nueva.

📋 Plan completo de migración: [`MIGRATION_PLAN.md`](MIGRATION_PLAN.md)

## Contexto

WipPos es un POS de escritorio local-first que hoy funciona con Electron + React + Prisma/SQLite. La migración busca conservar el comportamiento y los datos operativos de los clientes actuales.

## Puntos a definir antes de iniciar

- Framework de UI y escritorio (por ejemplo Tauri, egui u otro).
- Estrategia de acceso a datos compatible con la base SQLite existente (esquema actual en [`../wippos-react/prisma/schema.prisma`](../wippos-react/prisma/schema.prisma)).
- Alcance de la migración de base de datos, respaldos e impresión (ESC/POS).
- Ruta de convivencia entre ambas versiones y criterios de corte.

## Estado

- [ ] Definición de stack
- [ ] Scaffold del proyecto
- [ ] Modelo de datos y migración de la base SQLite
- [ ] Módulo de ventas / POS
- [ ] Catálogo e inventario (incluida la actualización masiva por CSV)
- [ ] Turnos, caja y reportes
- [ ] Impresión de tickets
- [ ] Empaquetado y actualizaciones
