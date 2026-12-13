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
const UPDATE_STOCK_SQL: &str =
    "UPDATE Product SET stock = stock + ?1, updatedAt = ?2 WHERE id = ?3";
const INSERT_MOVEMENT_SQL: &str = "INSERT INTO InventoryMovement (\
                                       id, productId, quantity, movementType, reason, unit, userId, \
                                       relatedSaleId, relatedReturnId, shiftId, date, syncStatus\
                                   ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, ?9, ?10, 'PENDING')";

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

/// Movimiento que se inserta tal cual, ya con su cantidad firmada.
///
/// Es el bloque que comparten el registro manual de inventario y la venta. La
/// variación de existencias va aparte, en [`apply_stock_delta`], porque
/// `process-sale` descuenta `quantity` y registra `-abs(quantity)`.
#[derive(Debug, Clone)]
pub(crate) struct MovementRecord<'a> {
    pub product_id: &'a str,
    /// Cantidad firmada que se guarda en `InventoryMovement.quantity`.
    pub quantity: Decimal,
    pub movement_type: &'a MovementType,
    pub reason: Option<&'a str>,
    pub unit: &'a str,
    pub user_id: Option<&'a str>,
    pub related_sale_id: Option<&'a str>,
    pub shift_id: Option<&'a str>,
    /// Milisegundos desde la época Unix; también refresca `Product.updatedAt`.
    pub date: i64,
}

/// Aplica una variación de existencias sobre un producto.
///
/// No abre transacción: reutiliza la conexión (o la transacción) del llamador,
/// que es lo que permite agrupar la venta completa en un solo `COMMIT`.
pub(crate) fn apply_stock_delta(
    connection: &Connection,
    product_id: &str,
    delta: Decimal,
    date: i64,
) -> Result<()> {
    let changed =
        connection.execute(UPDATE_STOCK_SQL, params![to_real(delta)?, date, product_id])?;
    if changed == 0 {
        return Err(CoreError::NotFound(format!("producto {product_id}")));
    }
    Ok(())
}

/// Inserta un movimiento de inventario sin tocar el stock ni abrir transacción.
pub(crate) fn insert_movement(
    connection: &Connection,
    record: &MovementRecord<'_>,
) -> Result<InventoryMovement> {
    let id = Uuid::new_v4().to_string();
    connection.execute(
        INSERT_MOVEMENT_SQL,
        params![
            &id,
            record.product_id,
            to_real(record.quantity)?,
            record.movement_type.as_str(),
            record.reason,
            record.unit,
            record.user_id,
            record.related_sale_id,
            record.shift_id,
            record.date,
        ],
    )?;

    Ok(InventoryMovement {
        id,
        product_id: record.product_id.to_string(),
        quantity: record.quantity,
        movement_type: record.movement_type.clone(),
        reason: record.reason.map(str::to_string),
        unit: record.unit.to_string(),
        user_id: record.user_id.map(str::to_string),
        related_sale_id: record.related_sale_id.map(str::to_string),
        related_return_id: None,
        shift_id: record.shift_id.map(str::to_string),
        date: record.date,
        sync_status: "PENDING".to_string(),
    })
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
    let date = now_ms();
    let unit = input.unit.clone().unwrap_or_else(|| "PIECES".to_string());

    let transaction = connection.transaction()?;

    apply_stock_delta(&transaction, &input.product_id, signed, date)?;
    let movement = insert_movement(
        &transaction,
        &MovementRecord {
            product_id: &input.product_id,
            quantity: signed,
            movement_type: &input.movement_type,
            reason: input.reason.as_deref(),
            unit: &unit,
            user_id: input.user_id.as_deref(),
            related_sale_id: None,
            shift_id: input.shift_id.as_deref(),
            date,
        },
    )?;

    transaction.commit()?;

    Ok(movement)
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
