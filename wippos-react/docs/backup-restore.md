# Backup / Restore (Mono-Caja)

## Crear respaldo
- Ir a `Configuración`.
- Click en `Crear respaldo`.
- Se guarda copia local de SQLite (`.sqlite/.db`).

## Restaurar respaldo
- Ir a `Configuración`.
- Click en `Restaurar respaldo`.
- Seleccionar archivo de respaldo.
- La app reinicia al finalizar restore.

## Ubicación y formato
- Base principal: `prisma/dev.db`.
- Respaldo manual: ruta elegida por usuario.
- Backups automáticos de arranque: `.logs/backup/`.

## Recomendaciones
- Crear respaldo antes de restaurar otro archivo.
- Verificar versión de app/migraciones antes de restaurar en producción.
