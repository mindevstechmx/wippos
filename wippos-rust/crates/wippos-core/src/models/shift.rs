use rusqlite::Row;
use rust_decimal::Decimal;

use crate::sql::{read_decimal, read_optional_decimal};

/// Turno de caja (tabla `Shift`).
///
/// `status` conserva el texto de la base (`OPEN`/`CLOSED`) porque la versión
/// React lo compara como cadena.
#[derive(Debug, Clone, PartialEq)]
pub struct Shift {
    pub id: String,
    pub user_id: String,
    /// Milisegundos desde la época Unix.
    pub opened_at: i64,
    /// Milisegundos desde la época Unix.
    pub closed_at: Option<i64>,
    pub opening_float: Decimal,
    pub closing_count: Option<Decimal>,
    pub expected_cash: Option<Decimal>,
    pub difference: Option<Decimal>,
    pub status: String,
    pub notes: Option<String>,
}

impl Shift {
    /// Valor de `status` para un turno abierto.
    pub const STATUS_OPEN: &'static str = "OPEN";

    /// Mapea una fila con las columnas de `Shift`.
    pub fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get("id")?,
            user_id: row.get("userId")?,
            opened_at: row.get("openedAt")?,
            closed_at: row.get("closedAt")?,
            opening_float: read_decimal(row, "openingFloat")?,
            closing_count: read_optional_decimal(row, "closingCount")?,
            expected_cash: read_optional_decimal(row, "expectedCash")?,
            difference: read_optional_decimal(row, "difference")?,
            status: row.get("status")?,
            notes: row.get("notes")?,
        })
    }
}
