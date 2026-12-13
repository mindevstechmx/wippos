use rusqlite::{Connection, OptionalExtension, params};
use rust_decimal::Decimal;

use crate::datetime::now_ms;
use crate::error::{CoreError, Result};
use crate::models::customer::Credit;
use crate::sql::to_real;

const FIND_BY_CUSTOMER_SQL: &str = "SELECT * FROM Credit WHERE customerId = ?1";
const UPDATE_BALANCE_SQL: &str =
    "UPDATE Credit SET pendingBalance = ?1, updatedAt = ?2 WHERE id = ?3";

/// Acceso a la tabla `Credit`.
pub struct CreditRepository<'a> {
    connection: &'a Connection,
}

impl<'a> CreditRepository<'a> {
    pub fn new(connection: &'a Connection) -> Self {
        Self { connection }
    }

    /// Crédito del cliente, si está configurado.
    pub fn find_by_customer(&self, customer_id: &str) -> Result<Option<Credit>> {
        let result =
            self.connection
                .query_row(FIND_BY_CUSTOMER_SQL, params![customer_id], Credit::from_row);
        let credit = result.optional()?;
        Ok(credit)
    }

    /// Fija el saldo pendiente del crédito.
    ///
    /// La versión React solo envía `pendingBalance`, pero `Credit.updatedAt`
    /// lleva `@updatedAt`, así que Prisma lo refresca en la misma escritura.
    pub fn update_pending_balance(&self, credit_id: &str, pending_balance: Decimal) -> Result<()> {
        let changed = self.connection.execute(
            UPDATE_BALANCE_SQL,
            params![to_real(pending_balance)?, now_ms(), credit_id],
        )?;
        if changed == 0 {
            return Err(CoreError::NotFound(format!("crédito {credit_id}")));
        }
        Ok(())
    }
}
