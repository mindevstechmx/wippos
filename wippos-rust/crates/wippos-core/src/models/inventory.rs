use rusqlite::Row;
use rust_decimal::Decimal;

use crate::sql::read_decimal;

/// Tipo de movimiento de inventario (columna `movementType`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MovementType {
    Sale,
    Return,
    Void,
    Restock,
    AdjustmentIn,
    AdjustmentOut,
    /// Valor desconocido conservado tal cual viene de la base.
    Other(String),
}

impl MovementType {
    /// Valor textual almacenado en la columna `movementType`.
    pub fn as_str(&self) -> &str {
        match self {
            Self::Sale => "SALE",
            Self::Return => "RETURN",
            Self::Void => "VOID",
            Self::Restock => "RESTOCK",
            Self::AdjustmentIn => "ADJUSTMENT_IN",
            Self::AdjustmentOut => "ADJUSTMENT_OUT",
            Self::Other(value) => value,
        }
    }

    /// Convierte el texto de la base en un tipo de movimiento.
    pub fn parse(value: &str) -> Self {
        match value {
            "SALE" => Self::Sale,
            "RETURN" => Self::Return,
            "VOID" => Self::Void,
            "RESTOCK" => Self::Restock,
            "ADJUSTMENT_IN" => Self::AdjustmentIn,
            "ADJUSTMENT_OUT" => Self::AdjustmentOut,
            other => Self::Other(other.to_string()),
        }
    }

    /// Igual que la versión React: solo `ADJUSTMENT_OUT` resta existencias.
    pub fn subtracts_stock(&self) -> bool {
        matches!(self, Self::AdjustmentOut)
    }
}

/// Movimiento de inventario (tabla `InventoryMovement`).
///
/// `quantity` se guarda con signo, igual que en la versión React.
#[derive(Debug, Clone, PartialEq)]
pub struct InventoryMovement {
    pub id: String,
    pub product_id: String,
    pub quantity: Decimal,
    pub movement_type: MovementType,
    pub reason: Option<String>,
    pub unit: String,
    pub user_id: Option<String>,
    pub related_sale_id: Option<String>,
    pub related_return_id: Option<String>,
    pub shift_id: Option<String>,
    /// Milisegundos desde la época Unix.
    pub date: i64,
    pub sync_status: String,
}

impl InventoryMovement {
    /// Mapea una fila con las columnas de `InventoryMovement`.
    pub fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        let movement_type: String = row.get("movementType")?;
        Ok(Self {
            id: row.get("id")?,
            product_id: row.get("productId")?,
            quantity: read_decimal(row, "quantity")?,
            movement_type: MovementType::parse(&movement_type),
            reason: row.get("reason")?,
            unit: row.get("unit")?,
            user_id: row.get("userId")?,
            related_sale_id: row.get("relatedSaleId")?,
            related_return_id: row.get("relatedReturnId")?,
            shift_id: row.get("shiftId")?,
            date: row.get("date")?,
            sync_status: row.get("syncStatus")?,
        })
    }
}
