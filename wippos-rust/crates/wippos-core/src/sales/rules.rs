//! Reglas puras del punto de venta.
//!
//! Porte directo de `wippos-react/src/backend/salesRules.ts`. Los mensajes de
//! error son los mismos que ve el cajero en la versión React, incluidos los
//! valores interpolados.

use rust_decimal::Decimal;

use crate::error::{CoreError, Result};

/// Existencias de un producto frente a lo que pide el carrito.
#[derive(Debug, Clone, PartialEq)]
pub struct SaleStockItem {
    pub name: String,
    pub stock: Decimal,
    pub qty_requested: Decimal,
}

/// Lo ya devuelto de un renglón de venta frente a lo que se quiere devolver.
#[derive(Debug, Clone, PartialEq)]
pub struct ReturnCheckItem {
    pub sale_item_id: String,
    pub sold_quantity: Decimal,
    pub already_returned: Decimal,
    pub requested_return: Decimal,
}

/// Valida existencias antes de vender (`assertStockForSale`).
///
/// Con el inventario desactivado no hay nada que validar. La comparación es por
/// renglón, no agregada por producto, igual que en React.
pub fn assert_stock_for_sale(inventory_enabled: bool, items: &[SaleStockItem]) -> Result<()> {
    if !inventory_enabled {
        return Ok(());
    }

    for item in items {
        if item.stock < item.qty_requested {
            return Err(CoreError::Validation(format!(
                "Stock insuficiente para {}. Disponible: {}",
                item.name,
                format_decimal(item.stock)
            )));
        }
    }

    Ok(())
}

/// Valida cantidades de una devolución (`assertValidReturnQuantities`).
///
/// Cada renglón debe pedir una cantidad positiva que no exceda lo vendido
/// menos lo ya devuelto.
pub fn assert_valid_return_quantities(items: &[ReturnCheckItem]) -> Result<()> {
    for item in items {
        if item.requested_return <= Decimal::ZERO {
            return Err(CoreError::Validation(
                "Cantidad de devolución inválida.".to_string(),
            ));
        }

        let max_allowed = item.sold_quantity - item.already_returned;
        if item.requested_return > max_allowed {
            return Err(CoreError::Validation(format!(
                "No se puede devolver más de lo vendido para {}. Máximo: {}",
                item.sale_item_id,
                format_decimal(max_allowed)
            )));
        }
    }

    Ok(())
}

/// Formatea un decimal como lo haría `String(valor)` en JavaScript.
///
/// `normalize` quita los ceros de relleno, de modo que `10.00` se muestra como
/// `10` y no como `10.00`, igual que un `number` en React.
fn format_decimal(value: Decimal) -> String {
    value.normalize().to_string()
}
