use rusqlite::Connection;
use rust_decimal::Decimal;
use wippos_core::{
    CategoryRepository, CoreError, NewCategory, NewProduct, ProductRepository, export_catalog_csv,
    export_stock_csv, open_database, run_migrations,
};

fn fresh_database() -> Connection {
    let mut connection = open_database(":memory:").expect("abrir base en memoria");
    run_migrations(&mut connection).expect("aplicar migraciones");
    connection
}

fn create_product(
    connection: &Connection,
    sku: &str,
    name: &str,
    category_id: Option<String>,
    stock: Decimal,
    active: bool,
) -> String {
    ProductRepository::new(connection)
        .create(NewProduct {
            sku: sku.to_string(),
            name: name.to_string(),
            category_id,
            stock,
            is_active: active,
            ..Default::default()
        })
        .expect("crear producto")
        .id
}

fn csv_text(bytes: &[u8]) -> String {
    String::from_utf8(bytes.to_vec()).expect("el CSV exportado debe ser UTF-8")
}

fn data_lines(bytes: &[u8]) -> Vec<String> {
    let body = csv_text(bytes);
    let body = body.strip_prefix('\u{feff}').expect("BOM UTF-8");
    body.split("\r\n")
        .map(|line| line.to_string())
        .collect::<Vec<_>>()
}

#[test]
fn exports_active_products_filtered_by_category() {
    let connection = fresh_database();
    let categories = CategoryRepository::new(&connection);
    let calzado = categories
        .create(&NewCategory::new("Calzado"))
        .expect("crear categoría");

    create_product(
        &connection,
        "B-2",
        "Botas",
        Some(calzado.id.clone()),
        Decimal::new(5, 0),
        true,
    );
    create_product(
        &connection,
        "A-1",
        "Arena",
        Some(calzado.id.clone()),
        Decimal::new(125, 1),
        true,
    );
    create_product(&connection, "S-1", "Suelto", None, Decimal::new(3, 0), true);
    create_product(
        &connection,
        "X-1",
        "Inactivo",
        Some(calzado.id.clone()),
        Decimal::new(9, 0),
        false,
    );

    let header = "sku,nombre,stock_actual,stock_nuevo";

    let by_category = export_stock_csv(&connection, Some(std::slice::from_ref(&calzado.id)))
        .expect("exportar por categoría");
    assert_eq!(&by_category[..3], &[0xEF, 0xBB, 0xBF], "BOM UTF-8");
    let lines = data_lines(&by_category);
    assert_eq!(lines.len(), 3, "encabezado y dos productos activos");
    assert_eq!(lines[0], header);
    assert_eq!(lines[1], "A-1,Arena,12.5,12.5");
    assert_eq!(lines[2], "B-2,Botas,5,5");

    let uncategorized = export_stock_csv(&connection, Some(&["__none__".to_string()]))
        .expect("exportar sin categoría");
    let lines = data_lines(&uncategorized);
    assert_eq!(lines.len(), 2);
    assert_eq!(lines[1], "S-1,Suelto,3,3");

    let mixed = export_stock_csv(
        &connection,
        Some(&["__none__".to_string(), calzado.id.clone()]),
    )
    .expect("exportar mezcla");
    assert_eq!(
        data_lines(&mixed).len(),
        4,
        "dos de calzado y uno sin categoría"
    );

    let everything = export_stock_csv(&connection, None).expect("exportar todo");
    let body = csv_text(&everything);
    assert!(body.contains("A-1"));
    assert!(body.contains("B-2"));
    assert!(body.contains("S-1"));
    assert!(!body.contains("X-1"), "los inactivos no se exportan");

    let empty_filter = export_stock_csv(&connection, Some(&[String::new()]))
        .expect("un filtro vacío equivale a todos");
    assert_eq!(data_lines(&empty_filter).len(), 4);
}

#[test]
fn escapes_formulas_commas_and_quotes_in_stock_export() {
    let connection = fresh_database();
    create_product(
        &connection,
        "=1+1",
        "=SUM(A1:A2)",
        None,
        Decimal::new(1, 0),
        true,
    );
    create_product(
        &connection,
        "-PROMO",
        "Guantes, \"cuero\"",
        None,
        Decimal::new(2, 0),
        true,
    );

    let lines = data_lines(&export_stock_csv(&connection, None).expect("exportar"));
    assert_eq!(lines[1], "'-PROMO,\"Guantes, \"\"cuero\"\"\",2,2");
    assert_eq!(lines[2], "'=1+1,'=SUM(A1:A2),1,1");
}

#[test]
fn rejects_stock_export_without_products() {
    let connection = fresh_database();
    let error = export_stock_csv(&connection, None).expect_err("sin productos debe fallar");
    assert!(matches!(error, CoreError::Validation(_)));
}

#[test]
fn exports_catalog_with_flags_and_empty_low_stock() {
    let connection = fresh_database();
    let escolar = CategoryRepository::new(&connection)
        .create(&NewCategory::new("Escolar"))
        .expect("crear categoría");

    ProductRepository::new(&connection)
        .create(NewProduct {
            sku: "SKU-1".to_string(),
            name: "Cuaderno".to_string(),
            category_id: Some(escolar.id.clone()),
            purchase_price: Decimal::new(1550, 2),
            sale_price: Decimal::new(2550, 2),
            stock: Decimal::new(12, 0),
            decimal_quantity: true,
            sale_unit: "Piezas".to_string(),
            low_stock_threshold: None,
            is_active: true,
        })
        .expect("crear producto");

    ProductRepository::new(&connection)
        .create(NewProduct {
            sku: "SKU-2".to_string(),
            name: "Borrador".to_string(),
            low_stock_threshold: Some(Decimal::new(3, 0)),
            is_active: false,
            ..Default::default()
        })
        .expect("crear producto inactivo");

    let bytes = export_catalog_csv(&connection).expect("exportar catálogo");
    assert_eq!(&bytes[..3], &[0xEF, 0xBB, 0xBF], "BOM UTF-8");
    let lines = data_lines(&bytes);
    assert_eq!(
        lines[0],
        "sku,nombre,categoria,precio_compra,precio_venta,stock,permite_fraccionado,unidad_venta,stock_bajo,activo"
    );
    assert_eq!(lines.len(), 3, "ordenado por nombre");
    assert_eq!(lines[1], "SKU-2,Borrador,,0,0,0,no,PIECES,3,no");
    assert_eq!(
        lines[2],
        "SKU-1,Cuaderno,Escolar,15.5,25.5,12,si,Piezas,,si"
    );
}

#[test]
fn rejects_catalog_export_without_products() {
    let connection = fresh_database();
    let error = export_catalog_csv(&connection).expect_err("catálogo vacío debe fallar");
    assert!(matches!(error, CoreError::Validation(_)));
}
