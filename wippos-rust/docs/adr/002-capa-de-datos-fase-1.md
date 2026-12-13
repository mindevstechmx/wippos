# ADR-002: Capa de datos de la fase 1 (migraciones, fechas y dinero)

- **Estado:** aceptado
- **Fecha:** 2026-12-13
- **Ámbito:** `wippos-core`, `wippos-rust/migrations`

## Contexto

La fase 1 necesita que `wippos-core` pueda crear una base nueva con el esquema
que hoy genera Prisma y, al mismo tiempo, abrir sin pérdida el `dev.db` que ya
usan los clientes. El ADR-001 fijó `rusqlite` 0.44, `rust_decimal` y `uuid` v4.

## Decisiones

1. **Una migración base (`0001_initial.sql`) con el DDL final de Prisma.**
   Reproduce el estado final de las 6 migraciones de `wippos-react/prisma/migrations`
   (tablas, columnas, defaults, FKs con `ON DELETE`/`ON UPDATE` e índices).
   No se replica la "danza" de `ALTER TABLE`/`RENAME` de Prisma porque el
   resultado final es el mismo y el esquema textual es imposible de igualar
   (Prisma ya reescribió el DDL de `Config` con `ALTER TABLE ADD COLUMN`).

2. **Seguimiento de versiones con `PRAGMA user_version`.**
   Es el mecanismo de `rusqlite_migration` y no agrega tablas al esquema.
   `run_migrations` es idempotente y aplica cada archivo en su transacción.

3. **Adopción de bases Prisma existentes.**
   Si `user_version = 0` y la base ya tiene las 17 tablas del esquema actual
   (y las columnas agregadas en migraciones posteriores), se marca como migrada
   sin recrear nada. Si el esquema está incompleto o es de una versión anterior,
   se devuelve un error que pide actualizar la base con la versión React.

4. **Fechas como `INTEGER` con milisegundos desde la época Unix (UTC).**
   Verificado contra `build/package-db/dev.db`: no existe ninguna fecha en
   texto ISO ni `YYYY-MM-DD HH:MM:SS`; Prisma guarda los `DateTime` como
   enteros de milisegundos. Las columnas se declaran `DATETIME` para conservar
   el DDL, y el código Rust siempre envía el valor (nunca `CURRENT_TIMESTAMP`).

5. **Dinero y cantidades con `rust_decimal`, persistidos como `REAL`.**
   La lectura usa `Decimal::from_f64` (dígitos garantizados del `f64`); la
   escritura usa `Decimal::to_f64`. No se comparan `f64` en el dominio.

6. **`rusqlite_migration` no se usa todavía.** La última versión publicada
   (2.9.0) depende de `rusqlite ^0.43`; agregarla junto a `rusqlite` 0.44
   duplicaría `libsqlite3-sys` (que declara `links = "sqlite3"`) y rompería el
   build. Mientras el ADR-001 fije 0.44, el runner propio (`PRAGMA user_version`,
   ~40 líneas) cubre la misma función.

## Consecuencias

- Un cliente puede abrir su `dev.db` actual sin exportar/importar.
- Volver de Rust a Prisma requiere revisar la tabla `_prisma_migrations`
  (Rust no la crea). Queda como pregunta abierta para el plan de reversa.
- Cuando `rusqlite_migration` publique una versión compatible con `rusqlite`
  0.44, el runner interno puede reemplazarse sin tocar el SQL.

## Resoluciones (2026-12-13)

1. **Runner propio aceptado.** Se mantiene `rusqlite` 0.44 y el runner interno;
   no se baja la versión ni se espera upstream.
2. **Plan de reversa:** restaurar un respaldo SQLite creado por la app (mecanismo
   ya existente en la versión React) o abrir la misma base con Prisma si el
   esquema se mantiene sin cambios. No se genera `_prisma_migrations`.
3. **`PRAGMA user_version` es seguro:** Prisma usa su propia tabla
   `_prisma_migrations` y no consulta `user_version`.
4. **Actualización de productos:** para la UI se agregará `UpdateProduct` con
   campos opcionales; la versión de fila completa se conserva para importaciones.
5. **Precisión decimal:** se acepta `Decimal::from_f64` (representación limpia);
   no se busca preservar el ruido binario exacto de JS.
6. **Tipos de movimiento manuales:** el handler manual de inventario solo recibe
   `RESTOCK` y `ADJUSTMENT_OUT` (como la UI actual); `SALE`, `RETURN` y `VOID`
   se registran desde el servicio de ventas.
