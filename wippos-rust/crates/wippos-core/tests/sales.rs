//! Registro de ventas sobre una base temporal (`process-sale`).

use rusqlite::{Connection, params};
use rust_decimal::Decimal;
use tempfile::TempDir;
use wippos_core::{
    AppSettingsLite, CoreError, MovementType, NewProduct, NewSale, NewSaleItem, ProductRepository,
    Sale, SaleItem, create_sale, list_inventory_movements, open_and_migrate, read_app_settings,
};

/// Instante fijo para filas sembradas (milisegundos desde la época Unix).
const NOW: i64 = 1_700_000_000_000;

const DEFAULT_SETTINGS: &str =
    r#"{"inventoryEnabled":true,"nextFolio":1,"taxRate":16,"uiMode":"touch"}"#;

/// Base temporal en archivo, como la `dev.db` real.
struct TestDb {
    // El directorio se conserva vivo mientras dure la prueba.
    _dir: TempDir,
    connection: Connection,
}

impl TestDb {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("directorio temporal");
        let connection = open_and_migrate(dir.path().join("dev.db")).expect("abrir base temporal");
        seed_config(&connection, DEFAULT_SETTINGS);
        Self {
            _dir: dir,
            connection,
        }
    }

    fn set_settings(&self, json: &str) {
        let changed = self
            .connection
            .execute(
                "UPDATE Config SET themeColors = ?1 WHERE branchId = 'main-branch'",
                params![json],
            )
            .expect("actualizar configuración");
        assert_eq!(changed, 1, "debe existir la fila de configuración");
    }

    fn settings_json(&self) -> String {
        self.connection
            .query_row(
                "SELECT themeColors FROM Config WHERE branchId = 'main-branch'",
                [],
                |row| row.get(0),
            )
            .expect("leer configuración")
    }
}

fn seed_config(connection: &Connection, settings_json: &str) {
    connection
        .execute(
            "INSERT INTO Config (\
                 id, branchId, apiKey, ticketHeader, ticketFooter, themeColors, updatedAt\
             ) VALUES ('cfg-main', 'main-branch', 'api-key', 'WipPos', 'Gracias', ?1, ?2)",
            params![settings_json, NOW],
        )
        .expect("crear configuración");
}

fn seed_user(connection: &Connection) -> String {
    let id = "user-1".to_string();
    connection
        .execute(
            "INSERT INTO \"User\" (id, name, username, password, role, createdAt, updatedAt) \
             VALUES (?1, 'Cajera', 'cajera', 'hash', 'Cajero', ?2, ?2)",
            params![&id, NOW],
        )
        .expect("crear usuario");
    id
}

fn seed_shift(connection: &Connection, user_id: &str) -> String {
    let id = "shift-1".to_string();
    connection
        .execute(
            "INSERT INTO \"Shift\" (id, userId, openedAt, openingFloat, status) \
             VALUES (?1, ?2, ?3, 500.0, 'OPEN')",
            params![&id, user_id, NOW],
        )
        .expect("crear turno");
    id
}

fn seed_product(connection: &Connection, sku: &str, name: &str, stock: Decimal) -> String {
    ProductRepository::new(connection)
        .create(NewProduct {
            sku: sku.to_string(),
            name: name.to_string(),
            stock,
            ..Default::default()
        })
        .expect("crear producto")
        .id
}

/// Cliente con crédito; devuelve el id del crédito.
fn seed_credit_customer(
    connection: &Connection,
    customer_id: &str,
    active: bool,
    pending_balance: f64,
    credit_limit: f64,
) -> String {
    connection
        .execute(
            "INSERT INTO Customer (id, name, active, createdAt, updatedAt) \
             VALUES (?1, 'Cliente de prueba', ?2, ?3, ?3)",
            params![customer_id, active, NOW],
        )
        .expect("crear cliente");

    let credit_id = format!("credit-{customer_id}");
    connection
        .execute(
            "INSERT INTO Credit (id, customerId, pendingBalance, creditLimit, createdAt, updatedAt) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
            params![&credit_id, customer_id, pending_balance, credit_limit, NOW],
        )
        .expect("crear crédito");
    credit_id
}

fn item(product_id: &str, quantity: i64, price: i64) -> NewSaleItem {
    NewSaleItem {
        product_id: product_id.to_string(),
        quantity: Decimal::from(quantity),
        unit: "PIECES".to_string(),
        price: Decimal::from(price),
        purchase_price: Decimal::from(price / 2),
    }
}

fn cash_sale(user_id: &str, items: Vec<NewSaleItem>) -> NewSale {
    NewSale {
        subtotal: Decimal::from(100),
        taxes: Decimal::ZERO,
        total: Decimal::from(100),
        payment_method: "CASH".to_string(),
        payment_reference: None,
        customer_id: None,
        user_id: Some(user_id.to_string()),
        cashier_name: Some("Cajera".to_string()),
        items,
    }
}

fn stock_of(connection: &Connection, product_id: &str) -> Decimal {
    ProductRepository::new(connection)
        .find_by_id(product_id)
        .expect("consultar producto")
        .expect("producto existente")
        .stock
}

fn count(connection: &Connection, sql: &str) -> i64 {
    connection
        .query_row(sql, [], |row| row.get(0))
        .expect("contar filas")
}

fn validation_message(error: CoreError) -> String {
    match error {
        CoreError::Validation(message) => message,
        other => panic!("se esperaba un error de validación, se recibió {other:?}"),
    }
}

fn sale_by_id(connection: &Connection, id: &str) -> Sale {
    connection
        .query_row(
            "SELECT * FROM Sale WHERE id = ?1",
            params![id],
            Sale::from_row,
        )
        .expect("leer venta")
}

fn sale_item_by_id(connection: &Connection, id: &str) -> SaleItem {
    connection
        .query_row(
            "SELECT * FROM SaleItem WHERE id = ?1",
            params![id],
            SaleItem::from_row,
        )
        .expect("leer renglón")
}

#[test]
fn registers_a_cash_sale_with_stock_and_movement() {
    let mut db = TestDb::new();
    let user_id = seed_user(&db.connection);
    let shift_id = seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));

    let created = create_sale(
        &mut db.connection,
        &cash_sale(&user_id, vec![item(&product_id, 2, 50)]),
    )
    .expect("registrar venta");

    assert_eq!(created.sale.folio, 1);
    assert_eq!(created.sale.status, "NORMAL");
    assert_eq!(created.sale.sync_status, "PENDING");
    assert_eq!(created.sale.payment_method, "CASH");
    assert_eq!(created.sale.shift_id.as_deref(), Some(shift_id.as_str()));
    assert_eq!(created.sale.user_id.as_deref(), Some(user_id.as_str()));
    assert_eq!(created.sale.cashier_name.as_deref(), Some("Cajera"));
    assert_eq!(created.sale.customer_id, None);
    assert_eq!(created.sale.pending_amount, Decimal::ZERO);
    assert_eq!(created.sale.total, Decimal::from(100));
    assert!(created.sale.timestamp > 0);

    assert_eq!(created.items.len(), 1);
    let sale_item = &created.items[0];
    assert_eq!(sale_item.sale_id, created.sale.id);
    assert_eq!(sale_item.product_id, product_id);
    assert_eq!(sale_item.quantity, Decimal::from(2));
    assert_eq!(sale_item.unit, "PIECES");
    assert_eq!(sale_item.price, Decimal::from(50));
    assert_eq!(sale_item.purchase_price, Decimal::from(25));
    assert_eq!(sale_item.total, Decimal::from(100));

    // La venta y el renglón quedan persistidos tal como se devolvieron.
    assert_eq!(sale_by_id(&db.connection, &created.sale.id), created.sale);
    assert_eq!(&sale_item_by_id(&db.connection, &sale_item.id), sale_item);

    assert_eq!(stock_of(&db.connection, &product_id), Decimal::from(8));

    let movements =
        list_inventory_movements(&db.connection, Some(&product_id), 10).expect("movimientos");
    assert_eq!(movements.len(), 1);
    let movement = &movements[0];
    assert_eq!(movement.movement_type, MovementType::Sale);
    assert_eq!(movement.quantity, Decimal::from(-2));
    assert_eq!(movement.reason.as_deref(), Some("Venta #1"));
    assert_eq!(
        movement.related_sale_id.as_deref(),
        Some(created.sale.id.as_str())
    );
    assert_eq!(movement.shift_id.as_deref(), Some(shift_id.as_str()));
    assert_eq!(movement.user_id.as_deref(), Some(user_id.as_str()));
    assert_eq!(movement.unit, "PIECES");
    assert_eq!(movement.sync_status, "PENDING");
}

#[test]
fn registers_several_items_and_moves_each_stock() {
    let mut db = TestDb::new();
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let first = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));
    let second = seed_product(&db.connection, "B-2", "Pantalón", Decimal::from(5));

    let created = create_sale(
        &mut db.connection,
        &cash_sale(&user_id, vec![item(&first, 3, 100), item(&second, 5, 200)]),
    )
    .expect("registrar venta");

    assert_eq!(created.items.len(), 2);
    assert_eq!(stock_of(&db.connection, &first), Decimal::from(7));
    assert_eq!(stock_of(&db.connection, &second), Decimal::ZERO);

    let movements = list_inventory_movements(&db.connection, None, 10).expect("movimientos");
    assert_eq!(movements.len(), 2);
    assert!(
        movements
            .iter()
            .all(|movement| movement.movement_type == MovementType::Sale
                && movement.quantity < Decimal::ZERO)
    );
}

#[test]
fn disabled_inventory_leaves_stock_and_movements_untouched() {
    let mut db = TestDb::new();
    db.set_settings(r#"{"inventoryEnabled":false,"nextFolio":1}"#);
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));

    let created = create_sale(
        &mut db.connection,
        &cash_sale(&user_id, vec![item(&product_id, 4, 50)]),
    )
    .expect("registrar venta");

    assert_eq!(created.items.len(), 1);
    assert_eq!(stock_of(&db.connection, &product_id), Decimal::from(10));
    assert!(
        list_inventory_movements(&db.connection, None, 10)
            .expect("movimientos")
            .is_empty()
    );
}

#[test]
fn ignores_stock_shortage_when_inventory_is_disabled() {
    let mut db = TestDb::new();
    db.set_settings(r#"{"inventoryEnabled":false,"nextFolio":1}"#);
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::ZERO);

    create_sale(
        &mut db.connection,
        &cash_sale(&user_id, vec![item(&product_id, 2, 50)]),
    )
    .expect("vender sin existencias con inventario desactivado");
}

#[test]
fn requires_an_open_shift() {
    let mut db = TestDb::new();
    let user_id = seed_user(&db.connection);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));

    let error = create_sale(
        &mut db.connection,
        &cash_sale(&user_id, vec![item(&product_id, 1, 50)]),
    )
    .expect_err("no debe vender sin turno");

    assert_eq!(
        validation_message(error),
        "Debes abrir turno antes de vender."
    );
    assert_eq!(count(&db.connection, "SELECT COUNT(*) FROM Sale"), 0);
    assert_eq!(stock_of(&db.connection, &product_id), Decimal::from(10));
}

#[test]
fn rejects_a_sale_with_a_missing_product_and_rolls_everything_back() {
    let mut db = TestDb::new();
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));

    let error = create_sale(
        &mut db.connection,
        &cash_sale(
            &user_id,
            vec![item(&product_id, 2, 50), item("no-existe", 1, 10)],
        ),
    )
    .expect_err("el producto inexistente debe fallar");

    assert_eq!(
        validation_message(error),
        "Producto no encontrado: no-existe"
    );
    assert_eq!(count(&db.connection, "SELECT COUNT(*) FROM Sale"), 0);
    assert_eq!(count(&db.connection, "SELECT COUNT(*) FROM SaleItem"), 0);
    assert_eq!(
        count(&db.connection, "SELECT COUNT(*) FROM InventoryMovement"),
        0
    );
    assert_eq!(stock_of(&db.connection, &product_id), Decimal::from(10));
}

#[test]
fn rejects_a_sale_above_the_available_stock() {
    let mut db = TestDb::new();
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(3));

    let error = create_sale(
        &mut db.connection,
        &cash_sale(&user_id, vec![item(&product_id, 4, 50)]),
    )
    .expect_err("no hay existencias suficientes");

    assert_eq!(
        validation_message(error),
        "Stock insuficiente para Camisa. Disponible: 3"
    );
    assert_eq!(count(&db.connection, "SELECT COUNT(*) FROM Sale"), 0);
    assert_eq!(stock_of(&db.connection, &product_id), Decimal::from(3));
}

#[test]
fn register_a_credit_sale_updating_the_pending_balance() {
    let mut db = TestDb::new();
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));
    let credit_id = seed_credit_customer(&db.connection, "customer-1", true, 100.0, 500.0);

    let mut sale = cash_sale(&user_id, vec![item(&product_id, 2, 50)]);
    sale.payment_method = "CREDIT".to_string();
    sale.customer_id = Some("customer-1".to_string());

    let created = create_sale(&mut db.connection, &sale).expect("venta a crédito");

    assert_eq!(created.sale.customer_id.as_deref(), Some("customer-1"));
    assert_eq!(created.sale.pending_amount, Decimal::from(100));
    assert_eq!(created.sale.payment_method, "CREDIT");

    let balance: f64 = db
        .connection
        .query_row(
            "SELECT pendingBalance FROM Credit WHERE id = ?1",
            params![&credit_id],
            |row| row.get(0),
        )
        .expect("leer saldo");
    assert_eq!(balance, 200.0);
}

#[test]
fn credit_sale_requires_a_customer() {
    let mut db = TestDb::new();
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));

    let mut sale = cash_sale(&user_id, vec![item(&product_id, 1, 50)]);
    sale.payment_method = "CREDIT".to_string();

    let error = create_sale(&mut db.connection, &sale).expect_err("falta el cliente");
    assert_eq!(
        validation_message(error),
        "Debes seleccionar un cliente para vender a crédito."
    );
    assert_eq!(count(&db.connection, "SELECT COUNT(*) FROM Sale"), 0);
}

#[test]
fn credit_sale_above_the_limit_rolls_back() {
    let mut db = TestDb::new();
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));
    let credit_id = seed_credit_customer(&db.connection, "customer-1", true, 0.0, 50.0);

    let mut sale = cash_sale(&user_id, vec![item(&product_id, 2, 50)]);
    sale.payment_method = "CREDIT".to_string();
    sale.customer_id = Some("customer-1".to_string());

    let error = create_sale(&mut db.connection, &sale).expect_err("excede el límite");

    assert_eq!(
        validation_message(error),
        "El cliente excede su límite de crédito."
    );
    assert_eq!(count(&db.connection, "SELECT COUNT(*) FROM Sale"), 0);
    assert_eq!(
        count(&db.connection, "SELECT COUNT(*) FROM InventoryMovement"),
        0
    );
    assert_eq!(stock_of(&db.connection, &product_id), Decimal::from(10));

    let balance: f64 = db
        .connection
        .query_row(
            "SELECT pendingBalance FROM Credit WHERE id = ?1",
            params![&credit_id],
            |row| row.get(0),
        )
        .expect("leer saldo");
    assert_eq!(balance, 0.0);
}

#[test]
fn credit_sale_requires_an_active_customer_with_credit() {
    let mut db = TestDb::new();
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));

    let mut sale = cash_sale(&user_id, vec![item(&product_id, 1, 50)]);
    sale.payment_method = "CREDIT".to_string();
    sale.customer_id = Some("sin-registro".to_string());
    let error = create_sale(&mut db.connection, &sale).expect_err("cliente inexistente");
    assert_eq!(validation_message(error), "Cliente no disponible.");

    seed_credit_customer(&db.connection, "customer-2", false, 0.0, 500.0);
    sale.customer_id = Some("customer-2".to_string());
    let error = create_sale(&mut db.connection, &sale).expect_err("cliente inactivo");
    assert_eq!(validation_message(error), "Cliente no disponible.");
}

#[test]
fn respects_the_configured_next_folio_and_advances_it() {
    let mut db = TestDb::new();
    db.set_settings(r#"{"inventoryEnabled":true,"nextFolio":57,"taxRate":16}"#);
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));

    let created = create_sale(
        &mut db.connection,
        &cash_sale(&user_id, vec![item(&product_id, 1, 50)]),
    )
    .expect("registrar venta");

    assert_eq!(created.sale.folio, 57);
    let stored = db.settings_json();
    assert!(
        stored.contains(r#""nextFolio":58"#),
        "nextFolio actualizado: {stored}"
    );
    assert!(
        stored.contains(r#""taxRate":16"#),
        "los demás ajustes se conservan: {stored}"
    );
}

#[test]
fn consecutive_sales_use_consecutive_folios() {
    let mut db = TestDb::new();
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));

    let first = create_sale(
        &mut db.connection,
        &cash_sale(&user_id, vec![item(&product_id, 1, 50)]),
    )
    .expect("primera venta");
    let second = create_sale(
        &mut db.connection,
        &cash_sale(&user_id, vec![item(&product_id, 1, 50)]),
    )
    .expect("segunda venta");

    assert_eq!(first.sale.folio, 1);
    assert_eq!(second.sale.folio, 2);
    assert_eq!(stock_of(&db.connection, &product_id), Decimal::from(8));
    assert_eq!(
        count(&db.connection, "SELECT COUNT(*) FROM InventoryMovement"),
        2
    );
}

#[test]
fn sale_without_configuration_uses_the_defaults() {
    let mut db = TestDb::new();
    db.connection
        .execute("DELETE FROM Config", [])
        .expect("borrar configuración");
    let user_id = seed_user(&db.connection);
    seed_shift(&db.connection, &user_id);
    let product_id = seed_product(&db.connection, "A-1", "Camisa", Decimal::from(10));

    let created = create_sale(
        &mut db.connection,
        &cash_sale(&user_id, vec![item(&product_id, 2, 50)]),
    )
    .expect("registrar venta sin configuración");

    assert_eq!(created.sale.folio, 1, "nextFolio por defecto");
    assert_eq!(stock_of(&db.connection, &product_id), Decimal::from(8));
}

#[test]
fn invalid_settings_json_falls_back_to_the_react_defaults() {
    let db = TestDb::new();
    let default = AppSettingsLite {
        inventory_enabled: true,
        next_folio: 1,
    };

    db.set_settings("{esto no es json");
    assert_eq!(
        read_app_settings(&db.connection).expect("leer configuración"),
        default
    );

    db.set_settings(r#"{"inventoryEnabled":"no","nextFolio":"5"}"#);
    assert_eq!(
        read_app_settings(&db.connection).expect("leer configuración"),
        default,
        "los tipos inválidos vuelven al valor por defecto"
    );

    db.set_settings(r#"{"inventoryEnabled":false,"nextFolio":0}"#);
    assert_eq!(
        read_app_settings(&db.connection).expect("leer configuración"),
        AppSettingsLite {
            inventory_enabled: false,
            next_folio: 1,
        },
        "nextFolio menor a 1 se normaliza a 1"
    );

    db.set_settings(r#"{"nextFolio":57.9}"#);
    assert_eq!(
        read_app_settings(&db.connection)
            .expect("leer configuración")
            .next_folio,
        57,
        "nextFolio se redondea hacia abajo"
    );
}
