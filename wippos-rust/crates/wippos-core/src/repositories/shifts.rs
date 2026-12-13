use rusqlite::{Connection, OptionalExtension};

use crate::error::Result;
use crate::models::shift::Shift;

const FIND_OPEN_SQL: &str =
    "SELECT * FROM Shift WHERE status = 'OPEN' ORDER BY openedAt DESC LIMIT 1";

/// Acceso a la tabla `Shift`.
///
/// Solo cubre lo que necesita el registro de ventas; la apertura, el cierre y
/// el arqueo se agregan en otra entrega de la fase 3.
pub struct ShiftRepository<'a> {
    connection: &'a Connection,
}

impl<'a> ShiftRepository<'a> {
    pub fn new(connection: &'a Connection) -> Self {
        Self { connection }
    }

    /// Turno abierto más reciente (`status = 'OPEN'` ordenado por `openedAt`).
    ///
    /// Es la misma consulta que hace `process-sale` antes de vender.
    pub fn find_open(&self) -> Result<Option<Shift>> {
        let result = self
            .connection
            .query_row(FIND_OPEN_SQL, [], Shift::from_row);
        let shift = result.optional()?;
        Ok(shift)
    }
}
