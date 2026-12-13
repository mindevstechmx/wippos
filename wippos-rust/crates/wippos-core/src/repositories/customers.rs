use rusqlite::{Connection, OptionalExtension, params};

use crate::error::Result;
use crate::models::customer::{Credit, Customer, CustomerWithCredit};

const FIND_SQL: &str = "SELECT * FROM Customer WHERE id = ?1";
const FIND_CREDIT_SQL: &str = "SELECT * FROM Credit WHERE customerId = ?1";

/// Acceso a la tabla `Customer`.
///
/// Solo cubre lo que necesita el registro de ventas a crédito; el alta y la
/// edición de clientes se agregan en otra entrega de la fase 3.
pub struct CustomerRepository<'a> {
    connection: &'a Connection,
}

impl<'a> CustomerRepository<'a> {
    pub fn new(connection: &'a Connection) -> Self {
        Self { connection }
    }

    /// Busca un cliente por id junto con su crédito (`include: { credit: true }`).
    pub fn find_with_credit(&self, id: &str) -> Result<Option<CustomerWithCredit>> {
        let customer: Option<Customer> = self
            .connection
            .query_row(FIND_SQL, params![id], Customer::from_row)
            .optional()?;

        let Some(customer) = customer else {
            return Ok(None);
        };

        let credit: Option<Credit> = self
            .connection
            .query_row(FIND_CREDIT_SQL, params![&customer.id], Credit::from_row)
            .optional()?;

        Ok(Some(CustomerWithCredit { customer, credit }))
    }
}
