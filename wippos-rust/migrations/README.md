# Migraciones SQL

DDL compatible con el esquema Prisma de `wippos-react/prisma/migrations`.

- Los archivos se aplican en orden numérico (`0001_...`, `0002_...`).
- El seguimiento usa `PRAGMA user_version`: cada archivo aplicado sube la
  versión en uno dentro de la misma transacción.
- `0001_initial.sql` reproduce el estado final del esquema Prisma (17 tablas,
  defaults, FKs e índices). Las bases ya migradas por Prisma se adoptan sin
  recrear tablas (ver `run_migrations` en `wippos-core`).
- Las fechas se guardan como `INTEGER` con milisegundos desde la época Unix
  (UTC), igual que los valores que escribe el cliente Prisma.
- Cualquier cambio de esquema requiere un ADR aprobado por el arquitecto.
