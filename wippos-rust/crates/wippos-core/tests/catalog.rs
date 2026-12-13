use rusqlite::Connection;
use rust_decimal::Decimal;
use wippos_core::{
    CategoryRepository, CoreError, NewCategory, NewProduct, ProductRepository, open_database,
    run_migrations,
};

fn fresh_database() -> Connection {
    let mut connection = open_database(":memory:").expect("abrir base en memoria");
    run_migrations(&mut connection).expect("aplicar migraciones");
    connection
}

fn base_product(sku: &str, name: &str) -> NewProduct {
    NewProduct {
        sku: sku.to_string(),
        name: name.to_string(),
        ..Default::default()
    }
}

#[test]
fn creates_and_lists_categories_and_products() {
    let connection = fresh_database();
    let categories = CategoryRepository::new(&connection);
    let products = ProductRepository::new(&connection);

    let category = categories
        .create(&NewCategory::new("Calzado"))
        .expect("crear categoría");
    assert_eq!(category.name, "Calzado");
    assert_eq!(category.slug, "calzado");
    assert_eq!(category.color, "#3b82f6");
    assert!(category.active);

    let product = products
        .create(NewProduct {
            sku: " ZAP-001 ".to_string(),
            name: " Zapato casual ".to_string(),
            category_id: Some(category.id.clone()),
            purchase_price: Decimal::new(8000, 2),
            sale_price: Decimal::new(12999, 2),
            stock: Decimal::new(10, 0),
            ..Default::default()
        })
        .expect("crear producto");
    assert_eq!(product.sku, "ZAP-001");
    assert_eq!(product.name, "Zapato casual");
    assert_eq!(product.sale_unit, "PIECES");
    assert_eq!(product.sale_price.round_dp(2), Decimal::new(12999, 2));
    assert_eq!(product.stock, Decimal::new(10, 0));
    assert!(product.created_at > 0);

    let listed = products.list().expect("listar productos");
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].product.id, product.id);
    let listed_category = listed[0].category.as_ref().expect("categoría asociada");
    assert_eq!(listed_category.name, "Calzado");
    assert_eq!(listed_category.color, "#3b82f6");

    let found = products.find_by_sku("ZAP-001").expect("buscar por SKU");
    assert_eq!(
        found.as_ref().map(|item| item.id.as_str()),
        Some(product.id.as_str())
    );
}

#[test]
fn lists_categories_sorted_by_name() {
    let connection = fresh_database();
    let categories = CategoryRepository::new(&connection);
    categories
        .create(&NewCategory::new("Zapatos"))
        .expect("crear Zapatos");
    categories
        .create(&NewCategory::new("Accesorios"))
        .expect("crear Accesorios");

    let names: Vec<String> = categories
        .list()
        .expect("listar categorías")
        .into_iter()
        .map(|category| category.name)
        .collect();
    assert_eq!(names.len(), 2);
    assert_eq!(names[0], "Accesorios");
    assert_eq!(names[1], "Zapatos");
}

#[test]
fn category_slug_avoids_collisions() {
    let connection = fresh_database();
    let categories = CategoryRepository::new(&connection);
    let first = categories
        .create(&NewCategory::new("Calzado"))
        .expect("crear Calzado");
    let second = categories
        .create(&NewCategory::new("Calzado!"))
        .expect("crear variante");
    assert_eq!(first.slug, "calzado");
    assert!(second.slug.starts_with("calzado-"));

    let duplicate = categories.create(&NewCategory::new("Calzado"));
    assert!(matches!(duplicate, Err(CoreError::Validation(_))));
}

#[test]
fn updates_a_product_and_rejects_duplicate_sku() {
    let connection = fresh_database();
    let products = ProductRepository::new(&connection);

    let first = products
        .create(base_product("A-1", "Uno"))
        .expect("crear primer producto");
    let second = products
        .create(base_product("A-2", "Dos"))
        .expect("crear segundo producto");

    let mut edited = first.clone();
    edited.name = "Uno editado".to_string();
    edited.sale_price = Decimal::new(15000, 2);
    let saved = products.update(&edited).expect("actualizar producto");
    assert_eq!(saved.name, "Uno editado");
    assert_eq!(saved.sale_price.round_dp(2), Decimal::new(15000, 2));
    assert!(saved.updated_at >= first.updated_at);

    let mut duplicated = second;
    duplicated.sku = "A-1".to_string();
    let error = products
        .update(&duplicated)
        .expect_err("el SKU repetido debe fallar");
    assert!(matches!(error, CoreError::Validation(_)));
}

#[test]
fn rejects_a_product_without_name_or_sku() {
    let connection = fresh_database();
    let products = ProductRepository::new(&connection);

    let without_sku = products.create(base_product("   ", "Sin SKU"));
    assert!(matches!(without_sku, Err(CoreError::Validation(_))));

    let without_name = products.create(base_product("SKU-1", "   "));
    assert!(matches!(without_name, Err(CoreError::Validation(_))));
}
