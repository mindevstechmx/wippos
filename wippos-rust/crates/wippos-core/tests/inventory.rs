use rusqlite::Connection;
use rust_decimal::Decimal;
use wippos_core::{
    CoreError, MovementType, NewInventoryMovement, NewProduct, ProductRepository,
    add_inventory_movement, list_inventory_movements, open_database, run_migrations,
};

fn fresh_database() -> Connection {
    let mut connection = open_database(":memory:").expect("abrir base en memoria");
    run_migrations(&mut connection).expect("aplicar migraciones");
    connection
}

fn seed_product(connection: &Connection) -> String {
    ProductRepository::new(connection)
        .create(NewProduct {
            sku: "INV-1".to_string(),
            name: "Producto de prueba".to_string(),
            stock: Decimal::new(10, 0),
            ..Default::default()
        })
        .expect("crear producto")
        .id
}

fn stock_of(connection: &Connection, product_id: &str) -> Decimal {
    ProductRepository::new(connection)
        .find_by_id(product_id)
        .expect("consultar producto")
        .expect("producto existente")
        .stock
}

#[test]
fn movements_update_stock_and_are_recorded() {
    let mut connection = fresh_database();
    let product_id = seed_product(&connection);

    add_inventory_movement(
        &mut connection,
        &NewInventoryMovement::new(
            product_id.as_str(),
            Decimal::new(5, 0),
            MovementType::AdjustmentIn,
        ),
    )
    .expect("entrada de inventario");
    assert_eq!(stock_of(&connection, &product_id), Decimal::new(15, 0));

    add_inventory_movement(
        &mut connection,
        &NewInventoryMovement::new(
            product_id.as_str(),
            Decimal::new(3, 0),
            MovementType::AdjustmentOut,
        ),
    )
    .expect("salida de inventario");
    assert_eq!(stock_of(&connection, &product_id), Decimal::new(12, 0));

    add_inventory_movement(
        &mut connection,
        &NewInventoryMovement::new(
            product_id.as_str(),
            Decimal::new(25, 1),
            MovementType::Restock,
        ),
    )
    .expect("reabasto");
    assert_eq!(stock_of(&connection, &product_id), Decimal::new(145, 1));

    let movements =
        list_inventory_movements(&connection, Some(&product_id), 10).expect("listar movimientos");
    assert_eq!(movements.len(), 3);
    assert!(movements.iter().all(|item| item.sync_status == "PENDING"));

    let outbound = movements
        .iter()
        .find(|item| item.movement_type == MovementType::AdjustmentOut)
        .expect("movimiento de salida");
    assert_eq!(outbound.quantity, Decimal::new(-3, 0));
    assert_eq!(outbound.unit, "PIECES");
}

#[test]
fn movement_for_an_unknown_product_rolls_back() {
    let mut connection = fresh_database();
    let product_id = seed_product(&connection);

    let result = add_inventory_movement(
        &mut connection,
        &NewInventoryMovement::new("no-existe", Decimal::new(1, 0), MovementType::Restock),
    );
    assert!(matches!(result, Err(CoreError::NotFound(_))));

    let movements = list_inventory_movements(&connection, None, 10).expect("listar movimientos");
    assert!(movements.is_empty());
    assert_eq!(stock_of(&connection, &product_id), Decimal::new(10, 0));
}

#[test]
fn rejects_zero_quantity() {
    let mut connection = fresh_database();
    let product_id = seed_product(&connection);

    let result = add_inventory_movement(
        &mut connection,
        &NewInventoryMovement::new(product_id.as_str(), Decimal::ZERO, MovementType::Restock),
    );
    assert!(matches!(result, Err(CoreError::Validation(_))));
    assert_eq!(stock_of(&connection, &product_id), Decimal::new(10, 0));
}
