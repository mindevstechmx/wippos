//! Reglas puras de venta y devolución (`salesRules.ts`).

use rust_decimal::Decimal;
use wippos_core::{
    CoreError, ReturnCheckItem, SaleStockItem, assert_stock_for_sale,
    assert_valid_return_quantities,
};

fn stock_item(name: &str, stock: &str, qty: &str) -> SaleStockItem {
    SaleStockItem {
        name: name.to_string(),
        stock: Decimal::from_str_exact(stock).expect("stock"),
        qty_requested: Decimal::from_str_exact(qty).expect("cantidad"),
    }
}

fn return_item(
    sale_item_id: &str,
    sold: &str,
    already_returned: &str,
    requested: &str,
) -> ReturnCheckItem {
    ReturnCheckItem {
        sale_item_id: sale_item_id.to_string(),
        sold_quantity: Decimal::from_str_exact(sold).expect("vendido"),
        already_returned: Decimal::from_str_exact(already_returned).expect("devuelto"),
        requested_return: Decimal::from_str_exact(requested).expect("solicitado"),
    }
}

fn validation_message(error: CoreError) -> String {
    match error {
        CoreError::Validation(message) => message,
        other => panic!("se esperaba un error de validación, se recibió {other:?}"),
    }
}

#[test]
fn accepts_stock_equal_or_above_the_requested_quantity() {
    let items = [
        stock_item("Camisa", "3", "3"),
        stock_item("Pantalón", "10", "2"),
    ];
    assert!(assert_stock_for_sale(true, &items).is_ok());
}

#[test]
fn rejects_stock_below_the_requested_quantity() {
    let items = [stock_item("Camisa", "3", "4")];
    let error = assert_stock_for_sale(true, &items).expect_err("debe fallar");
    assert_eq!(
        validation_message(error),
        "Stock insuficiente para Camisa. Disponible: 3"
    );
}

#[test]
fn formats_decimal_stock_like_javascript() {
    let items = [stock_item("Queso", "2.50", "3")];
    let error = assert_stock_for_sale(true, &items).expect_err("debe fallar");
    assert_eq!(
        validation_message(error),
        "Stock insuficiente para Queso. Disponible: 2.5"
    );
}

#[test]
fn ignores_stock_when_inventory_is_disabled() {
    let items = [stock_item("Camisa", "0", "4")];
    assert!(assert_stock_for_sale(false, &items).is_ok());
    assert!(assert_stock_for_sale(true, &[]).is_ok());
}

#[test]
fn accepts_returns_within_the_sold_quantity() {
    let items = [
        return_item("item-1", "5", "2", "3"),
        return_item("item-2", "1", "0", "1"),
    ];
    assert!(assert_valid_return_quantities(&items).is_ok());
}

#[test]
fn rejects_returns_without_a_positive_quantity() {
    for requested in ["0", "-1"] {
        let items = [return_item("item-1", "5", "0", requested)];
        let error = assert_valid_return_quantities(&items).expect_err("debe fallar");
        assert_eq!(
            validation_message(error),
            "Cantidad de devolución inválida."
        );
    }
}

#[test]
fn rejects_returns_above_the_pending_quantity() {
    let items = [return_item("item-1", "5", "2", "4")];
    let error = assert_valid_return_quantities(&items).expect_err("debe fallar");
    assert_eq!(
        validation_message(error),
        "No se puede devolver más de lo vendido para item-1. Máximo: 3"
    );
}

#[test]
fn rejects_returns_when_everything_is_already_returned() {
    let items = [return_item("item-9", "2", "2", "1")];
    let error = assert_valid_return_quantities(&items).expect_err("debe fallar");
    assert_eq!(
        validation_message(error),
        "No se puede devolver más de lo vendido para item-9. Máximo: 0"
    );
}
