use rusqlite::Row;
use rust_decimal::Decimal;

use crate::sql::read_decimal;

/// Venta registrada (tabla `Sale`).
///
/// `status` conserva el texto de la base (`NORMAL`/`VOID`) igual que la versión
/// React, que lo trata como cadena libre.
#[derive(Debug, Clone, PartialEq)]
pub struct Sale {
    pub id: String,
    pub folio: i64,
    pub user_id: Option<String>,
    pub customer_id: Option<String>,
    pub cashier_name: Option<String>,
    /// Milisegundos desde la época Unix.
    pub timestamp: i64,
    pub subtotal: Decimal,
    pub taxes: Decimal,
    pub total: Decimal,
    /// Saldo pendiente de una venta a crédito.
    pub pending_amount: Decimal,
    pub payment_method: String,
    pub payment_reference: Option<String>,
    pub status: String,
    /// Milisegundos desde la época Unix.
    pub voided_at: Option<i64>,
    pub void_reason: Option<String>,
    pub voided_by_user_id: Option<String>,
    pub void_authorized_by_user_id: Option<String>,
    pub shift_id: Option<String>,
    pub sync_status: String,
}

impl Sale {
    /// Mapea una fila con las columnas de `Sale`.
    pub fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get("id")?,
            folio: row.get("folio")?,
            user_id: row.get("userId")?,
            customer_id: row.get("customerId")?,
            cashier_name: row.get("cashierName")?,
            timestamp: row.get("timestamp")?,
            subtotal: read_decimal(row, "subtotal")?,
            taxes: read_decimal(row, "taxes")?,
            total: read_decimal(row, "total")?,
            pending_amount: read_decimal(row, "pendingAmount")?,
            payment_method: row.get("paymentMethod")?,
            payment_reference: row.get("paymentReference")?,
            status: row.get("status")?,
            voided_at: row.get("voidedAt")?,
            void_reason: row.get("voidReason")?,
            voided_by_user_id: row.get("voidedByUserId")?,
            void_authorized_by_user_id: row.get("voidAuthorizedByUserId")?,
            shift_id: row.get("shiftId")?,
            sync_status: row.get("syncStatus")?,
        })
    }
}

/// Renglón de una venta (tabla `SaleItem`).
#[derive(Debug, Clone, PartialEq)]
pub struct SaleItem {
    pub id: String,
    pub sale_id: String,
    pub product_id: String,
    pub quantity: Decimal,
    pub unit: String,
    pub price: Decimal,
    pub purchase_price: Decimal,
    /// `quantity * price`, calculado al registrar la venta.
    pub total: Decimal,
}

impl SaleItem {
    /// Mapea una fila con las columnas de `SaleItem`.
    pub fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get("id")?,
            sale_id: row.get("saleId")?,
            product_id: row.get("productId")?,
            quantity: read_decimal(row, "quantity")?,
            unit: row.get("unit")?,
            price: read_decimal(row, "price")?,
            purchase_price: read_decimal(row, "purchasePrice")?,
            total: read_decimal(row, "total")?,
        })
    }
}

/// Venta con sus renglones, el resultado que devuelve `process-sale`.
#[derive(Debug, Clone, PartialEq)]
pub struct SaleWithItems {
    pub sale: Sale,
    pub items: Vec<SaleItem>,
}
