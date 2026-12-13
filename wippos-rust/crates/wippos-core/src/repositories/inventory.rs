use rusqlite::{Connection, params};
use rust_decimal::Decimal;
use uuid::Uuid;

use crate::datetime::now_ms;
use crate::error::{CoreError, Result};
use crate::models::inventory::{InventoryMovement, MovementType};
use crate::sql::to_real;

const LIST_SQL: &str = "SELECT * FROM InventoryMovement ORDER BY date DESC, rowid DESC LIMIT ?1";
const LIST_BY_PRODUCT_SQL: &str = "SELECT * FROM InventoryMovement WHERE productId = ?1 \
                                   ORDER BY date DESC, rowid DESC LIMIT ?2";

/// Datos para registrar un movimiento de inventario.
#[derive(Debug, Clone)]
pub struct NewInventoryMovement {
    pub product_id: String,
    /// Cantidad en valor absoluto; el signo lo decide el tipo de movimiento.
    pub quantity: Decimal,
    pub movement_type: MovementType,
    pub reason: Option<String>,
    pub unit: Option<String>,
    pub user_id: Option<String>,
    pub shift_id: Option<String>,
}

impl NewInventoryMovement {
    /// Crea los datos mínimos de un movimiento; el resto queda opcional.
    pub fn new(
        product_id: impl Into<String>,
        quantity: Decimal,
        movement_type: MovementType,
    ) -> Self {
        Self {
            product_id: product_id.into(),
            quantity,
            movement_type,
            reason: None,
            unit: None,
            user_id: None,
            shift_id: None,
        }
    }
}

/// Registra un movimiento y actualiza el stock en la misma transacción.
///
/// Reproduce el handler `add-inventory-movement` de la versión React: la
/// cantidad se toma en absoluto y solo `ADJUSTMENT_OUT` resta existencias.
pub fn add_inventory_movement(
    connection: &mut Connection,
    input: &NewInventoryMovement,
) -> Result<InventoryMovement> {
    let quantity = input.quantity.abs();
    if quantity.is_zero() {
        return Err(CoreError::Validation("Cantidad inválida.".to_string()));
    }
    let signed = if input.movement_type.subtracts_stock() {
        -quantity
    } else {
        quantity
    };
    let signed_real = to_real(signed)?;
    let id = Uuid::new_v4().to_string();
    let date = now_ms();
    let unit = input.unit.clone().unwrap_or_else(|| "PIECES".to_string());

    let transaction = connection.transaction()?;

    let updated = transaction.execute(
        "UPDATE Product SET stock = stock + ?1, updatedAt = ?2 WHERE id = ?3",
        params![signed_real, date, &input.product_id],
    )?;
    if updated == 0 {
        return Err(CoreError::NotFound(format!(
            "producto {}",
            input.product_id
        )));
    }

    transaction.execute(
        "INSERT INTO InventoryMovement (\
             id, productId, quantity, movementType, reason, unit, userId, \
             relatedSaleId, relatedReturnId, shiftId, date, syncStatus\
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, NULL, ?8, ?9, 'PENDING')",
        params![
            &id,
            &input.product_id,
            signed_real,
            input.movement_type.as_str(),
            &input.reason,
            &unit,
            &input.user_id,
            &input.shift_id,
            date,
        ],
    )?;

    transaction.commit()?;

    Ok(InventoryMovement {
        id,
        product_id: input.product_id.clone(),
        quantity: signed,
        movement_type: input.movement_type.clone(),
        reason: input.reason.clone(),
        unit,
        user_id: input.user_id.clone(),
        related_sale_id: None,
        related_return_id: None,
        shift_id: input.shift_id.clone(),
        date,
        sync_status: "PENDING".to_string(),
    })
}

/// Lista los movimientos más recientes, opcionalmente de un solo producto.
pub fn list_inventory_movements(
    connection: &Connection,
    product_id: Option<&str>,
    limit: u32,
) -> Result<Vec<InventoryMovement>> {
    let limit = i64::from(limit);
    let mut movements = Vec::new();

    if let Some(product_id) = product_id {
        let mut statement = connection.prepare(LIST_BY_PRODUCT_SQL)?;
        let rows = statement.query_map(params![product_id, limit], InventoryMovement::from_row)?;
        for row in rows {
            movements.push(row?);
        }
    } else {
        let mut statement = connection.prepare(LIST_SQL)?;
        let rows = statement.query_map(params![limit], InventoryMovement::from_row)?;
        for row in rows {
            movements.push(row?);
        }
    }

    Ok(movements)
}
