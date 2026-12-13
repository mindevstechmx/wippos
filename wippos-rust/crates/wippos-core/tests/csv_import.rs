use std::collections::HashSet;

use rusqlite::Connection;
use rust_decimal::Decimal;
use wippos_core::{
    CatalogChangeKind, CategoryRepository, InventoryMovement, MovementType, NewProduct, Product,
    ProductRepository, export_stock_csv, import_catalog_csv, import_stock_csv,
    list_inventory_movements, open_database, run_migrations,
};

fn fresh_database() -> Connection {
    let mut connection = open_database(":memory:").expect("abrir base en memoria");
    run_migrations(&mut connection).expect("aplicar migraciones");
    connection
}

fn seed(connection: &Connection, sku: &str, name: &str, stock: Decimal) -> String {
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

fn product_by_sku(connection: &Connection, sku: &str) -> Product {
    ProductRepository::new(connection)
        .find_by_sku(sku)
        .expect("consultar producto")
        .expect("producto existente")
}

fn stock_of(connection: &Connection, sku: &str) -> Decimal {
    product_by_sku(connection, sku).stock
}

fn movements_of(connection: &Connection, product_id: &str) -> Vec<InventoryMovement> {
    list_inventory_movements(connection, Some(product_id), 20).expect("listar movimientos")
}

// ---------------------------------------------------------------------------
// Conteo físico de stock
// ---------------------------------------------------------------------------

#[test]
fn imports_stock_with_comma_delimiter_and_decimal_comma() {
    let mut connection = fresh_database();
    seed(&connection, "A-1", "Arroz", Decimal::new(5, 0));

    let csv = "\u{feff}sku,nombre,stock_actual,stock_nuevo\r\nA-1,Arroz,5,\"12,5\"\r\n";
    let summary = import_stock_csv(&mut connection, csv.as_bytes()).expect("importar stock");

    assert!(summary.errors.is_empty(), "errores: {:?}", summary.errors);
    assert_eq!(summary.unchanged, 0);
    assert_eq!(summary.stale_actual, 0);
    assert_eq!(summary.updated.len(), 1);
    assert_eq!(summary.updated[0].sku, "A-1");
    assert_eq!(summary.updated[0].name, "Arroz");
    assert_eq!(summary.updated[0].previous_stock, Decimal::new(5, 0));
    assert_eq!(summary.updated[0].new_stock, Decimal::new(125, 1));
    assert_eq!(stock_of(&connection, "A-1"), Decimal::new(125, 1));
}

#[test]
fn imports_stock_with_semicolon_delimiter_and_thousands_separator() {
    let mut connection = fresh_database();
    seed(&connection, "B-1", "Frijol", Decimal::new(1, 0));
    seed(&connection, "B-2", "Lenteja", Decimal::new(1, 0));
    seed(&connection, "B-3", "Garbanzo", Decimal::new(1, 0));

    let csv = concat!(
        "sku;nombre;stock_actual;stock_nuevo\n",
        "B-1;Frijol;1;1.234,56\n",
        "B-2;Lenteja;1;$ 1 234,50\n",
        "B-3;Garbanzo;1;\u{a0}7,25\n",
    );
    let summary = import_stock_csv(&mut connection, csv.as_bytes()).expect("importar stock");

    assert!(summary.errors.is_empty(), "errores: {:?}", summary.errors);
    assert_eq!(summary.updated.len(), 3);
    assert_eq!(stock_of(&connection, "B-1"), Decimal::new(123456, 2));
    assert_eq!(stock_of(&connection, "B-2"), Decimal::new(123450, 2));
    assert_eq!(stock_of(&connection, "B-3"), Decimal::new(725, 2));
}

#[test]
fn imports_stock_from_a_windows_1252_file() {
    let mut connection = fresh_database();
    let product_id = seed(&connection, "CAFÉ-1", "Café molido", Decimal::new(2, 0));

    // 0xC9 = 'É' y 0xE9 = 'é' en Windows-1252: el archivo no es UTF-8 válido.
    let mut bytes = b"sku,nombre,stock_nuevo\n".to_vec();
    bytes.extend_from_slice(b"CAF\xC9-1,Caf\xE9 molido,9\n");

    let summary = import_stock_csv(&mut connection, &bytes).expect("importar stock");
    assert!(summary.errors.is_empty(), "errores: {:?}", summary.errors);
    assert_eq!(summary.updated.len(), 1);
    assert_eq!(stock_of(&connection, "CAFÉ-1"), Decimal::new(9, 0));
    assert_eq!(movements_of(&connection, &product_id).len(), 1);
}

#[test]
fn handles_quoted_cells_with_line_breaks_and_reports_the_right_line() {
    let mut connection = fresh_database();
    seed(&connection, "N-1", "Primero", Decimal::new(1, 0));
    seed(&connection, "N-2", "Segundo", Decimal::new(2, 0));

    let csv = concat!(
        "sku,nombre,stock_nuevo\n",
        "N-1,\"Nombre con\nsalto de linea\",4\n",
        "N-2,Segundo,no-es-numero\n",
    );
    let summary = import_stock_csv(&mut connection, csv.as_bytes()).expect("importar stock");

    assert_eq!(summary.updated.len(), 1, "solo la primera fila cambia");
    assert_eq!(stock_of(&connection, "N-1"), Decimal::new(4, 0));
    assert_eq!(summary.errors.len(), 1);
    assert_eq!(
        summary.errors[0].line, 4,
        "el salto interno no parte la fila"
    );
    assert!(summary.errors[0].message.contains("stock_nuevo"));
}

#[test]
fn reports_empty_and_duplicated_skus() {
    let mut connection = fresh_database();
    seed(&connection, "A-1", "Uno", Decimal::new(1, 0));

    let csv = concat!(
        "sku,nombre,stock_nuevo\n",
        "A-1,Uno,3\n",
        ",Sin SKU,4\n",
        "a-1,Uno otra vez,5\n",
    );
    let summary = import_stock_csv(&mut connection, csv.as_bytes()).expect("importar stock");

    assert_eq!(summary.updated.len(), 1);
    assert_eq!(summary.errors.len(), 2);
    assert_eq!(summary.errors[0].line, 3);
    assert!(summary.errors[0].message.contains("falta el SKU"));
    assert_eq!(summary.errors[1].line, 4);
    assert!(
        summary.errors[1]
            .message
            .contains("repetido dentro del archivo")
    );
    assert_eq!(stock_of(&connection, "A-1"), Decimal::new(3, 0));
}

#[test]
fn reports_missing_and_excel_damaged_skus() {
    let mut connection = fresh_database();

    let csv = concat!(
        "sku,stock_nuevo\n",
        "NO-EXISTE,5\n",
        "7.5E+12,5\n",
        "123456789012,5\n",
    );
    let summary = import_stock_csv(&mut connection, csv.as_bytes()).expect("importar stock");

    assert!(summary.updated.is_empty());
    assert_eq!(summary.errors.len(), 3);
    assert!(
        summary.errors[0]
            .message
            .contains("no existe un producto con el SKU NO-EXISTE"),
        "mensaje: {}",
        summary.errors[0].message
    );
    assert!(!summary.errors[0].message.contains("Excel"));
    assert!(summary.errors[1].message.contains("Excel"));
    assert!(summary.errors[2].message.contains("Excel"));
}

#[test]
fn rejects_invalid_stock_values_without_aborting_the_rest() {
    let mut connection = fresh_database();
    seed(&connection, "A-1", "Uno", Decimal::new(1, 0));
    seed(&connection, "B-1", "Dos", Decimal::new(1, 0));
    seed(&connection, "C-1", "Tres", Decimal::new(1, 0));

    let csv = "sku,stock_nuevo\nA-1,texto\nB-1,-4\nC-1,7\n";
    let summary = import_stock_csv(&mut connection, csv.as_bytes()).expect("importar stock");

    assert_eq!(summary.errors.len(), 2);
    assert!(
        summary.errors[0]
            .message
            .contains("stock_nuevo debe ser un número válido")
    );
    assert!(
        summary.errors[1]
            .message
            .contains("stock_nuevo debe ser un número válido")
    );
    assert_eq!(summary.updated.len(), 1);
    assert_eq!(stock_of(&connection, "C-1"), Decimal::new(7, 0));
}

#[test]
fn counts_rows_without_changes() {
    let mut connection = fresh_database();
    let product_id = seed(&connection, "A-1", "Uno", Decimal::new(10, 0));

    let csv = "sku,nombre,stock_actual,stock_nuevo\nA-1,Uno,10,10\n";
    let summary = import_stock_csv(&mut connection, csv.as_bytes()).expect("importar stock");

    assert!(summary.updated.is_empty());
    assert_eq!(summary.unchanged, 1);
    assert!(summary.errors.is_empty());
    assert!(movements_of(&connection, &product_id).is_empty());
    assert_eq!(stock_of(&connection, "A-1"), Decimal::new(10, 0));
}

#[test]
fn creates_signed_adjustment_movements_with_the_react_reason() {
    let mut connection = fresh_database();
    let in_product = seed(&connection, "IN-1", "Entrada", Decimal::new(10, 0));
    let out_product = seed(&connection, "OUT-1", "Salida", Decimal::new(10, 0));

    let csv = "sku,stock_nuevo\nIN-1,12.5\nOUT-1,8\n";
    let summary = import_stock_csv(&mut connection, csv.as_bytes()).expect("importar stock");
    assert!(summary.errors.is_empty(), "errores: {:?}", summary.errors);
    assert_eq!(summary.updated.len(), 2);

    let inbound = movements_of(&connection, &in_product);
    assert_eq!(inbound.len(), 1);
    assert_eq!(inbound[0].movement_type, MovementType::AdjustmentIn);
    assert_eq!(inbound[0].quantity, Decimal::new(25, 1));
    assert_eq!(
        inbound[0].reason.as_deref(),
        Some("Ajuste masivo por conteo físico (CSV)")
    );
    assert_eq!(inbound[0].unit, "PIECES");

    let outbound = movements_of(&connection, &out_product);
    assert_eq!(outbound.len(), 1);
    assert_eq!(outbound[0].movement_type, MovementType::AdjustmentOut);
    assert_eq!(outbound[0].quantity, Decimal::new(-2, 0));
    assert_eq!(
        outbound[0].reason.as_deref(),
        Some("Ajuste masivo por conteo físico (CSV)")
    );

    assert_eq!(stock_of(&connection, "IN-1"), Decimal::new(125, 1));
    assert_eq!(stock_of(&connection, "OUT-1"), Decimal::new(8, 0));
}

#[test]
fn counts_rows_where_stock_actual_is_outdated() {
    let mut connection = fresh_database();
    seed(&connection, "A-1", "Uno", Decimal::new(5, 0));

    let csv = "sku,stock_actual,stock_nuevo\nA-1,9,5\n";
    let summary = import_stock_csv(&mut connection, csv.as_bytes()).expect("importar stock");

    assert_eq!(summary.stale_actual, 1);
    assert_eq!(summary.unchanged, 1);
    assert!(summary.updated.is_empty());
    assert_eq!(stock_of(&connection, "A-1"), Decimal::new(5, 0));
}

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------

#[test]
fn creates_products_and_categories_from_the_catalog() {
    let mut connection = fresh_database();

    let csv = concat!(
        "sku,nombre,categoria,precio_compra,precio_venta,stock,permite_fraccionado,unidad_venta,stock_bajo,activo\n",
        "SKU-1,Cuaderno,Escolar,15.50,25.50,12,si,Piezas,3,si\n",
    );
    let summary = import_catalog_csv(&mut connection, csv.as_bytes()).expect("importar catálogo");

    assert!(summary.errors.is_empty(), "errores: {:?}", summary.errors);
    assert_eq!(summary.created, 1);
    assert_eq!(summary.updated, 0);
    assert_eq!(summary.stock_adjusted, 0);
    assert_eq!(summary.products.len(), 1);
    assert_eq!(summary.products[0].kind, CatalogChangeKind::Created);

    let product = product_by_sku(&connection, "SKU-1");
    assert_eq!(product.name, "Cuaderno");
    assert_eq!(product.purchase_price, Decimal::new(1550, 2));
    assert_eq!(product.sale_price, Decimal::new(2550, 2));
    assert_eq!(product.stock, Decimal::new(12, 0));
    assert!(product.decimal_quantity);
    assert_eq!(product.sale_unit, "Piezas");
    assert_eq!(product.low_stock_threshold, Some(Decimal::new(3, 0)));
    assert!(product.is_active);

    let category = CategoryRepository::new(&connection)
        .find_by_name("Escolar")
        .expect("buscar categoría")
        .expect("categoría creada");
    assert_eq!(product.category_id.as_deref(), Some(category.id.as_str()));
    assert_eq!(category.slug, "escolar");
}

#[test]
fn updates_existing_products_and_adjusts_stock_with_a_movement() {
    let mut connection = fresh_database();
    let product_id = ProductRepository::new(&connection)
        .create(NewProduct {
            sku: "SKU-1".to_string(),
            name: "Cuaderno".to_string(),
            purchase_price: Decimal::new(1000, 2),
            sale_price: Decimal::new(2000, 2),
            stock: Decimal::new(10, 0),
            ..Default::default()
        })
        .expect("crear producto")
        .id;

    let csv = concat!(
        "sku,nombre,precio_compra,precio_venta,stock,unidad_venta,activo\n",
        "SKU-1,Cuaderno grande,12.5,25.5,6,Piezas,no\n",
    );
    let summary = import_catalog_csv(&mut connection, csv.as_bytes()).expect("importar catálogo");

    assert!(summary.errors.is_empty(), "errores: {:?}", summary.errors);
    assert_eq!(summary.created, 0);
    assert_eq!(summary.updated, 1);
    assert_eq!(summary.stock_adjusted, 1);
    assert_eq!(summary.products[0].kind, CatalogChangeKind::Updated);
    assert!(summary.products[0].stock_changed);
    assert_eq!(summary.products[0].previous_stock, Decimal::new(10, 0));
    assert_eq!(summary.products[0].new_stock, Decimal::new(6, 0));

    let product = product_by_sku(&connection, "SKU-1");
    assert_eq!(product.name, "Cuaderno grande");
    assert_eq!(product.purchase_price, Decimal::new(125, 1));
    assert_eq!(product.sale_price, Decimal::new(255, 1));
    assert_eq!(product.stock, Decimal::new(6, 0));
    assert_eq!(product.sale_unit, "Piezas");
    assert!(!product.is_active);
    assert_eq!(
        product.category_id, None,
        "la columna categoria ausente limpia la categoría"
    );

    let movements = movements_of(&connection, &product_id);
    assert_eq!(movements.len(), 1);
    assert_eq!(movements[0].movement_type, MovementType::AdjustmentOut);
    assert_eq!(movements[0].quantity, Decimal::new(-4, 0));
    assert_eq!(movements[0].unit, "Piezas");
    assert_eq!(
        movements[0].reason.as_deref(),
        Some("Ajuste por importación de catálogo (CSV)")
    );
}

#[test]
fn normalizes_accents_to_nfc_and_removes_control_characters() {
    let mut connection = fresh_database();

    let csv = concat!(
        "sku,nombre,categoria,precio_compra,precio_venta,stock\n",
        "CAM-1,Camio\u{301}n,Bebe\u{301}s,10,15,3\n",
        "CAM-2,Cam\u{7}ión,Bebes,10,15,0\n",
    );
    let summary = import_catalog_csv(&mut connection, csv.as_bytes()).expect("importar catálogo");

    assert!(summary.errors.is_empty(), "errores: {:?}", summary.errors);
    assert_eq!(summary.created, 2);

    let first = product_by_sku(&connection, "CAM-1");
    assert_eq!(first.name, "Camión");
    assert_eq!(product_by_sku(&connection, "CAM-2").name, "Camión");

    let categories = CategoryRepository::new(&connection)
        .list()
        .expect("listar categorías");
    let names: HashSet<&str> = categories.iter().map(|item| item.name.as_str()).collect();
    assert!(names.contains("Bebés"), "categorías: {names:?}");
}

#[test]
fn rejects_scientific_skus_when_creating_products() {
    let mut connection = fresh_database();

    let csv = "sku,nombre,precio_compra,precio_venta,stock\n7.5E+12,Basura de Excel,1,2,3\n";
    let summary = import_catalog_csv(&mut connection, csv.as_bytes()).expect("importar catálogo");

    assert_eq!(summary.created, 0);
    assert!(summary.products.is_empty());
    assert_eq!(summary.errors.len(), 1);
    assert!(
        summary.errors[0].message.contains("notación científica"),
        "mensaje: {}",
        summary.errors[0].message
    );
    assert!(
        ProductRepository::new(&connection)
            .list()
            .expect("listar productos")
            .is_empty()
    );
}

#[test]
fn keeps_processing_rows_after_errors_across_batches() {
    let mut connection = fresh_database();

    let mut csv = String::from("sku,nombre,precio_compra,precio_venta,stock\n");
    for index in 0..60 {
        if index == 25 {
            csv.push_str(&format!("E-{index},Mal,no-es-precio,10,1\n"));
        } else {
            csv.push_str(&format!("E-{index},Producto {index},5,10,{index}\n"));
        }
    }

    let summary = import_catalog_csv(&mut connection, csv.as_bytes()).expect("importar catálogo");

    assert_eq!(summary.created, 59);
    assert_eq!(summary.errors.len(), 1);
    assert_eq!(summary.errors[0].line, 27, "encabezado + 25 filas");
    assert!(
        summary.errors[0].message.contains("precio_compra inválido"),
        "mensaje: {}",
        summary.errors[0].message
    );
    assert_eq!(
        ProductRepository::new(&connection)
            .list()
            .expect("listar productos")
            .len(),
        59
    );
}

// ---------------------------------------------------------------------------
// Ida y vuelta
// ---------------------------------------------------------------------------

#[test]
fn round_trip_export_then_import_changes_nothing() {
    let mut connection = fresh_database();
    seed(&connection, "A-1", "Arroz", Decimal::new(125, 1));
    seed(&connection, "B-2", "Frijol", Decimal::new(3, 0));

    let bytes = export_stock_csv(&connection, None).expect("exportar stock");

    let directory = tempfile::tempdir().expect("directorio temporal");
    let path = directory.path().join("stock_masivo.csv");
    std::fs::write(&path, &bytes).expect("escribir CSV");
    let stored = std::fs::read(&path).expect("leer CSV");

    let summary = import_stock_csv(&mut connection, &stored).expect("importar stock");
    assert!(summary.updated.is_empty());
    assert_eq!(summary.unchanged, 2);
    assert_eq!(summary.stale_actual, 0);
    assert!(summary.errors.is_empty());
}
