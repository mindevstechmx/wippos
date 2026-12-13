use rusqlite::Row;
use rust_decimal::Decimal;

use crate::sql::read_decimal;

/// Cliente del negocio (tabla `Customer`).
#[derive(Debug, Clone, PartialEq)]
pub struct Customer {
    pub id: String,
    pub name: String,
    pub phone: Option<String>,
    pub notes: Option<String>,
    pub active: bool,
    /// Milisegundos desde la época Unix.
    pub created_at: i64,
    /// Milisegundos desde la época Unix.
    pub updated_at: i64,
}

impl Customer {
    /// Mapea una fila con las columnas de `Customer`.
    pub fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get("id")?,
            name: row.get("name")?,
            phone: row.get("phone")?,
            notes: row.get("notes")?,
            active: row.get("active")?,
            created_at: row.get("createdAt")?,
            updated_at: row.get("updatedAt")?,
        })
    }
}

/// Crédito de un cliente (tabla `Credit`); hay a lo más uno por cliente.
#[derive(Debug, Clone, PartialEq)]
pub struct Credit {
    pub id: String,
    pub customer_id: String,
    pub pending_balance: Decimal,
    pub credit_limit: Decimal,
    /// Milisegundos desde la época Unix.
    pub created_at: i64,
    /// Milisegundos desde la época Unix.
    pub updated_at: i64,
}

impl Credit {
    /// Mapea una fila con las columnas de `Credit`.
    pub fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get("id")?,
            customer_id: row.get("customerId")?,
            pending_balance: read_decimal(row, "pendingBalance")?,
            credit_limit: read_decimal(row, "creditLimit")?,
            created_at: row.get("createdAt")?,
            updated_at: row.get("updatedAt")?,
        })
    }
}

/// Cliente con su crédito (si lo tiene configurado).
#[derive(Debug, Clone, PartialEq)]
pub struct CustomerWithCredit {
    pub customer: Customer,
    pub credit: Option<Credit>,
}
