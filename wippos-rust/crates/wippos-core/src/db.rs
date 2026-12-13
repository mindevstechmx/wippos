use std::path::Path;

use rusqlite::Connection;

use crate::error::{CoreError, Result};

/// Migraciones embebidas, aplicadas en orden con `PRAGMA user_version`.
///
/// El DDL es un espejo del esquema Prisma de `wippos-react/prisma/migrations`.
const MIGRATIONS: &[&str] = &[include_str!("../../../migrations/0001_initial.sql")];

/// Tablas que debe tener una base creada por la versión React + Prisma.
const LEGACY_TABLES: &[&str] = &[
    "User",
    "Category",
    "Product",
    "Customer",
    "Credit",
    "CreditPayment",
    "Shift",
    "Sale",
    "SaleItem",
    "SaleReturn",
    "SaleReturnItem",
    "Expense",
    "Config",
    "InventoryMovement",
    "CashMovement",
    "AuditEvent",
    "VoidSale",
];

/// Columnas agregadas después del esquema base; si faltan, la base es vieja.
const LEGACY_COLUMNS: &[(&str, &str)] = &[
    ("User", "canViewHistory"),
    ("Product", "categoryId"),
    ("Config", "installationCompleted"),
    ("InventoryMovement", "movementType"),
    ("Sale", "pendingAmount"),
    ("Customer", "phone"),
];

/// Abre la base SQLite con las mismas opciones que usa la versión React.
pub fn open_database(path: impl AsRef<Path>) -> rusqlite::Result<Connection> {
    let connection = Connection::open(path)?;
    connection.pragma_update(None, "journal_mode", "WAL")?;
    connection.pragma_update(None, "foreign_keys", "ON")?;
    Ok(connection)
}

/// Abre la base y garantiza que el esquema esté al día.
pub fn open_and_migrate(path: impl AsRef<Path>) -> Result<Connection> {
    let mut connection = open_database(path)?;
    run_migrations(&mut connection)?;
    Ok(connection)
}

/// Versión de esquema que conoce esta compilación.
pub fn latest_schema_version() -> i64 {
    MIGRATIONS.len() as i64
}

/// Aplica las migraciones pendientes sobre una conexión existente.
///
/// Si la base fue creada por Prisma (tiene las tablas del esquema actual pero
/// `user_version` en cero) se marca como migrada sin recrear nada, para poder
/// abrir directamente el `dev.db` de un cliente.
pub fn run_migrations(connection: &mut Connection) -> Result<()> {
    let latest = latest_schema_version();
    let current: i64 = connection.pragma_query_value(None, "user_version", |row| row.get(0))?;

    if !(0..=latest).contains(&current) {
        return Err(CoreError::Migration(format!(
            "la base tiene la versión de esquema {current} y esta compilación solo conoce {latest}"
        )));
    }

    if current == latest {
        return Ok(());
    }

    if current == 0 && adopt_existing_schema(connection)? {
        return Ok(());
    }

    for (index, sql) in MIGRATIONS.iter().enumerate().skip(current as usize) {
        let version = index as i64 + 1;
        let transaction = connection.transaction()?;
        transaction.execute_batch(sql)?;
        transaction.pragma_update(None, "user_version", version)?;
        transaction.commit()?;
    }

    Ok(())
}

/// Detecta una base creada por Prisma y la marca como migrada.
fn adopt_existing_schema(connection: &Connection) -> Result<bool> {
    let mut found = 0usize;
    for table in LEGACY_TABLES {
        if table_exists(connection, table)? {
            found += 1;
        }
    }

    if found == 0 {
        return Ok(false);
    }

    if found < LEGACY_TABLES.len() {
        return Err(CoreError::Migration(format!(
            "esquema incompleto: se encontraron {found} de {} tablas",
            LEGACY_TABLES.len()
        )));
    }

    for (table, column) in LEGACY_COLUMNS {
        if !column_exists(connection, table, column)? {
            return Err(CoreError::Migration(format!(
                "esquema incompatible: falta la columna \"{table}\".\"{column}\"; \
                 actualice la base con la versión React antes de abrirla aquí"
            )));
        }
    }

    connection.pragma_update(None, "user_version", latest_schema_version())?;
    Ok(true)
}

/// Indica si existe una tabla con ese nombre.
fn table_exists(connection: &Connection, name: &str) -> Result<bool> {
    let count: i64 = connection.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
        [name],
        |row| row.get(0),
    )?;
    Ok(count > 0)
}

/// Indica si existe una columna en una tabla del esquema propio.
fn column_exists(connection: &Connection, table: &str, column: &str) -> Result<bool> {
    let sql = format!("PRAGMA table_info(\"{table}\")");
    let mut statement = connection.prepare(&sql)?;
    let mut rows = statement.query([])?;
    while let Some(row) = rows.next()? {
        let name: String = row.get(1)?;
        if name == column {
            return Ok(true);
        }
    }
    Ok(false)
}
