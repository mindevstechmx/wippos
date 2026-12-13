use rusqlite::Row;
use rust_decimal::Decimal;

use crate::models::category::Category;
use crate::sql::{read_decimal, read_optional_decimal};

/// Producto del catálogo (tabla `Product`).
#[derive(Debug, Clone, PartialEq)]
pub struct Product {
    pub id: String,
    pub sku: String,
    pub name: String,
    pub category_id: Option<String>,
    pub purchase_price: Decimal,
    pub sale_price: Decimal,
    pub stock: Decimal,
    pub decimal_quantity: bool,
    pub sale_unit: String,
    pub low_stock_threshold: Option<Decimal>,
    pub is_active: bool,
    /// Milisegundos desde la época Unix.
    pub created_at: i64,
    /// Milisegundos desde la época Unix.
    pub updated_at: i64,
}

impl Product {
    /// Mapea una fila con las columnas de `Product`.
    pub fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get("id")?,
            sku: row.get("sku")?,
            name: row.get("name")?,
            category_id: row.get("categoryId")?,
            purchase_price: read_decimal(row, "purchasePrice")?,
            sale_price: read_decimal(row, "salePrice")?,
            stock: read_decimal(row, "stock")?,
            decimal_quantity: row.get("decimalQuantity")?,
            sale_unit: row.get("saleUnit")?,
            low_stock_threshold: read_optional_decimal(row, "lowStockThreshold")?,
            is_active: row.get("isActive")?,
            created_at: row.get("createdAt")?,
            updated_at: row.get("updatedAt")?,
        })
    }
}

/// Producto junto con su categoría (resultado de un `LEFT JOIN`).
#[derive(Debug, Clone, PartialEq)]
pub struct ProductWithCategory {
    pub product: Product,
    pub category: Option<Category>,
}

/// Datos para crear un producto.
#[derive(Debug, Clone)]
pub struct NewProduct {
    pub sku: String,
    pub name: String,
    pub category_id: Option<String>,
    pub purchase_price: Decimal,
    pub sale_price: Decimal,
    pub stock: Decimal,
    pub decimal_quantity: bool,
    pub sale_unit: String,
    pub low_stock_threshold: Option<Decimal>,
    pub is_active: bool,
}

impl Default for NewProduct {
    fn default() -> Self {
        Self {
            sku: String::new(),
            name: String::new(),
            category_id: None,
            purchase_price: Decimal::ZERO,
            sale_price: Decimal::ZERO,
            stock: Decimal::ZERO,
            decimal_quantity: false,
            sale_unit: "PIECES".to_string(),
            low_stock_threshold: None,
            is_active: true,
        }
    }
}
