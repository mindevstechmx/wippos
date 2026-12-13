use rusqlite::Connection;
use wippos_core::{latest_schema_version, open_database, run_migrations};

const EXPECTED_TABLES: [&str; 17] = [
    "AuditEvent",
    "CashMovement",
    "Category",
    "Config",
    "Credit",
    "CreditPayment",
    "Customer",
    "Expense",
    "InventoryMovement",
    "Product",
    "Sale",
    "SaleItem",
    "SaleReturn",
    "SaleReturnItem",
    "Shift",
    "User",
    "VoidSale",
];

fn fresh_database() -> Connection {
    let mut connection = open_database(":memory:").expect("abrir base en memoria");
    run_migrations(&mut connection).expect("aplicar migraciones");
    connection
}

fn schema_version(connection: &Connection) -> i64 {
    connection
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .expect("leer user_version")
}

fn object_exists(connection: &Connection, kind: &str, name: &str) -> bool {
    let count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = ?1 AND name = ?2",
            [kind, name],
            |row| row.get(0),
        )
        .expect("consultar sqlite_master");
    count > 0
}

#[test]
fn applies_migrations_from_scratch() {
    let mut connection = open_database(":memory:").expect("abrir base en memoria");
    assert_eq!(schema_version(&connection), 0);

    run_migrations(&mut connection).expect("aplicar migraciones");
    assert_eq!(schema_version(&connection), latest_schema_version());

    for table in EXPECTED_TABLES {
        assert!(
            object_exists(&connection, "table", table),
            "falta la tabla {table}"
        );
    }

    let indexes = [
        "Product_sku_key",
        "Category_slug_key",
        "Sale_timestamp_idx",
        "InventoryMovement_productId_date_idx",
        "VoidSale_saleId_key",
    ];
    for index in indexes {
        assert!(
            object_exists(&connection, "index", index),
            "falta el índice {index}"
        );
    }

    assert!(!object_exists(&connection, "table", "_prisma_migrations"));
}

#[test]
fn running_migrations_twice_is_safe() {
    let mut connection = fresh_database();
    run_migrations(&mut connection).expect("repetir migraciones");
    assert_eq!(schema_version(&connection), latest_schema_version());
}

#[test]
fn adopts_an_existing_prisma_database() {
    let mut connection = fresh_database();
    connection
        .pragma_update(None, "user_version", 0)
        .expect("simular base Prisma");

    run_migrations(&mut connection).expect("adoptar base existente");
    assert_eq!(schema_version(&connection), latest_schema_version());
    assert!(object_exists(&connection, "table", "Product"));
}

#[test]
fn rejects_an_incomplete_schema() {
    let mut connection = open_database(":memory:").expect("abrir base en memoria");
    connection
        .execute_batch("CREATE TABLE \"User\" (\"id\" TEXT NOT NULL PRIMARY KEY);")
        .expect("crear esquema parcial");

    let result = run_migrations(&mut connection);
    assert!(result.is_err(), "un esquema parcial debe rechazarse");
}

#[test]
fn enforces_foreign_keys() {
    let connection = fresh_database();
    let result = connection.execute(
        "INSERT INTO InventoryMovement (\
             id, productId, quantity, movementType, reason, unit, date, syncStatus\
         ) VALUES ('m1', 'no-existe', 1, 'RESTOCK', NULL, 'PIECES', 0, 'PENDING')",
        [],
    );
    assert!(result.is_err(), "la FK del movimiento debe fallar");
}
