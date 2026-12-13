use rusqlite::Row;
use rust_decimal::Decimal;
use rust_decimal::prelude::{FromPrimitive, ToPrimitive};

use crate::error::{CoreError, Result};

/// Lee una columna `REAL` y la convierte a `Decimal`.
pub(crate) fn read_decimal(row: &Row<'_>, column: &str) -> rusqlite::Result<Decimal> {
    let value: f64 = row.get(column)?;
    Ok(from_f64(value))
}

/// Lee una columna `REAL` anulable y la convierte a `Decimal`.
pub(crate) fn read_optional_decimal(
    row: &Row<'_>,
    column: &str,
) -> rusqlite::Result<Option<Decimal>> {
    let value: Option<f64> = row.get(column)?;
    Ok(value.map(from_f64))
}

/// Convierte un `f64` almacenado en SQLite a `Decimal`.
///
/// `from_f64` conserva los dígitos significativos que un `f64` puede
/// representar de forma garantizada, de modo que `0.1` sigue siendo `0.1`.
fn from_f64(value: f64) -> Decimal {
    Decimal::from_f64(value).unwrap_or_default()
}

/// Convierte un `Decimal` al `REAL` que entiende SQLite.
pub(crate) fn to_real(value: Decimal) -> Result<f64> {
    match value.to_f64() {
        Some(real) => Ok(real),
        None => Err(CoreError::Validation(format!(
            "valor numérico fuera de rango: {value}"
        ))),
    }
}
