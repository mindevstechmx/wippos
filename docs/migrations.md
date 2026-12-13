# Migrations (Prisma)

## Objetivo
Migraciones versionadas reales (sin `db push`) para SQLite mono-caja.

## Migraciones actuales
- `202603040001_baseline_existing`
- `202603040002_phase1_ops_models`

## Comandos
- Estado: `npm run migrate:status`
- Aplicar en entorno: `npm run migrate:deploy`
- Crear nueva migración dev: `npm run migrate:dev -- --name <nombre>`

## Arranque Electron
- En modo no empaquetado, Electron ejecuta `prisma migrate deploy` al iniciar (idempotente).

## Notas de compatibilidad
- Se creó baseline para DB preexistente sin historial de migraciones.
- No usar `db push` en producción para cambios de esquema.
