use rusqlite::{Connection, OptionalExtension, Row, params};
use uuid::Uuid;

use crate::datetime::now_ms;
use crate::error::{CoreError, Result};
use crate::models::category::Category;
use crate::models::product::{NewProduct, Product, ProductWithCategory};
use crate::sql::to_real;

/// Productos con su categoría, en el mismo orden que la versión React.
const LIST_SQL: &str = "\
SELECT p.id, p.sku, p.name, p.categoryId, p.purchasePrice, p.salePrice, p.stock, \
       p.decimalQuantity, p.saleUnit, p.lowStockThreshold, p.isActive, \
       p.createdAt, p.updatedAt, \
       c.id AS categoryRowId, c.name AS categoryRowName, c.slug AS categoryRowSlug, \
       c.color AS categoryRowColor, c.active AS categoryRowActive, \
       c.createdAt AS categoryRowCreatedAt, c.updatedAt AS categoryRowUpdatedAt \
FROM Product p \
LEFT JOIN Category c ON c.id = p.categoryId \
ORDER BY c.name ASC, p.name ASC";

const FIND_SQL: &str = "SELECT * FROM Product WHERE id = ?1";
const FIND_BY_SKU_SQL: &str = "SELECT * FROM Product WHERE sku = ?1";
const COUNT_BY_SKU_SQL: &str = "SELECT COUNT(*) FROM Product WHERE sku = ?1";
const COUNT_BY_SKU_EXCEPT_SQL: &str = "SELECT COUNT(*) FROM Product WHERE sku = ?1 AND id <> ?2";
const COUNT_CATEGORY_SQL: &str = "SELECT COUNT(*) FROM Category WHERE id = ?1";
const INSERT_SQL: &str = "INSERT INTO Product (\
                              id, sku, name, categoryId, purchasePrice, salePrice, stock, \
                              decimalQuantity, saleUnit, lowStockThreshold, isActive, \
                              createdAt, updatedAt\
                          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)";
const UPDATE_SQL: &str = "UPDATE Product SET \
                              sku = ?1, name = ?2, categoryId = ?3, purchasePrice = ?4, \
                              salePrice = ?5, stock = ?6, decimalQuantity = ?7, \
                              saleUnit = ?8, lowStockThreshold = ?9, isActive = ?10, \
                              updatedAt = ?11 \
                          WHERE id = ?12";

/// Acceso a la tabla `Product`.
pub struct ProductRepository<'a> {
    connection: &'a Connection,
}

impl<'a> ProductRepository<'a> {
    pub fn new(connection: &'a Connection) -> Self {
        Self { connection }
    }

    /// Lista todos los productos junto con su categoría.
    pub fn list(&self) -> Result<Vec<ProductWithCategory>> {
        let mut statement = self.connection.prepare(LIST_SQL)?;
        let rows = statement.query_map([], map_product_with_category)?;
        let mut products = Vec::new();
        for row in rows {
            products.push(row?);
        }
        Ok(products)
    }

    /// Busca un producto por id.
    pub fn find_by_id(&self, id: &str) -> Result<Option<Product>> {
        let result = self
            .connection
            .query_row(FIND_SQL, params![id], Product::from_row);
        let product = result.optional()?;
        Ok(product)
    }

    /// Busca un producto por SKU (único en la base).
    pub fn find_by_sku(&self, sku: &str) -> Result<Option<Product>> {
        let result = self
            .connection
            .query_row(FIND_BY_SKU_SQL, params![sku], Product::from_row);
        let product = result.optional()?;
        Ok(product)
    }

    /// Crea un producto replicando las validaciones de `upsert-product`.
    pub fn create(&self, input: NewProduct) -> Result<Product> {
        let sku = input.sku.trim().to_string();
        let name = input.name.trim().to_string();
        if sku.is_empty() {
            return Err(CoreError::Validation("El SKU es obligatorio.".to_string()));
        }
        if name.is_empty() {
            return Err(CoreError::Validation(
                "El nombre del producto es obligatorio.".to_string(),
            ));
        }
        if self.sku_taken(&sku, None)? {
            return Err(duplicate_sku_error(&sku));
        }
        if let Some(category_id) = input.category_id.as_deref() {
            self.ensure_category(category_id)?;
        }

        let sale_unit = if input.sale_unit.trim().is_empty() {
            "PIECES".to_string()
        } else {
            input.sale_unit.trim().to_string()
        };
        let id = Uuid::new_v4().to_string();
        let now = now_ms();
        let low_stock_threshold = input.low_stock_threshold.map(to_real).transpose()?;

        self.connection.execute(
            INSERT_SQL,
            params![
                &id,
                &sku,
                &name,
                &input.category_id,
                to_real(input.purchase_price)?,
                to_real(input.sale_price)?,
                to_real(input.stock)?,
                input.decimal_quantity,
                &sale_unit,
                low_stock_threshold,
                input.is_active,
                now,
                now,
            ],
        )?;

        let created = self
            .find_by_id(&id)?
            .ok_or_else(|| CoreError::NotFound(format!("producto {id}")))?;
        Ok(created)
    }

    /// Actualiza la fila completa de un producto y refresca `updatedAt`.
    pub fn update(&self, product: &Product) -> Result<Product> {
        let sku = product.sku.trim().to_string();
        let name = product.name.trim().to_string();
        if sku.is_empty() {
            return Err(CoreError::Validation("El SKU es obligatorio.".to_string()));
        }
        if name.is_empty() {
            return Err(CoreError::Validation(
                "El nombre del producto es obligatorio.".to_string(),
            ));
        }
        if self.sku_taken(&sku, Some(&product.id))? {
            return Err(duplicate_sku_error(&sku));
        }
        if let Some(category_id) = product.category_id.as_deref() {
            self.ensure_category(category_id)?;
        }

        let low_stock_threshold = product.low_stock_threshold.map(to_real).transpose()?;
        let updated_at = now_ms();
        let changed = self.connection.execute(
            UPDATE_SQL,
            params![
                &sku,
                &name,
                &product.category_id,
                to_real(product.purchase_price)?,
                to_real(product.sale_price)?,
                to_real(product.stock)?,
                product.decimal_quantity,
                &product.sale_unit,
                low_stock_threshold,
                product.is_active,
                updated_at,
                &product.id,
            ],
        )?;

        if changed == 0 {
            return Err(CoreError::NotFound(format!("producto {}", product.id)));
        }

        let saved = self
            .find_by_id(&product.id)?
            .ok_or_else(|| CoreError::NotFound(format!("producto {}", product.id)))?;
        Ok(saved)
    }

    fn sku_taken(&self, sku: &str, exclude_id: Option<&str>) -> Result<bool> {
        let count: i64 = match exclude_id {
            Some(id) => {
                self.connection
                    .query_row(COUNT_BY_SKU_EXCEPT_SQL, params![sku, id], |row| row.get(0))?
            }
            None => self
                .connection
                .query_row(COUNT_BY_SKU_SQL, params![sku], |row| row.get(0))?,
        };
        Ok(count > 0)
    }

    fn ensure_category(&self, category_id: &str) -> Result<()> {
        let count: i64 =
            self.connection
                .query_row(COUNT_CATEGORY_SQL, params![category_id], |row| row.get(0))?;
        if count == 0 {
            return Err(CoreError::Validation(format!(
                "No existe la categoría \"{category_id}\"."
            )));
        }
        Ok(())
    }
}

/// Mapea una fila del `LEFT JOIN` de productos con categorías.
fn map_product_with_category(row: &Row<'_>) -> rusqlite::Result<ProductWithCategory> {
    let product = Product::from_row(row)?;
    let category_id: Option<String> = row.get("categoryRowId")?;
    let category = match category_id {
        Some(id) => Some(Category {
            id,
            name: row.get("categoryRowName")?,
            slug: row.get("categoryRowSlug")?,
            color: row.get("categoryRowColor")?,
            active: row.get("categoryRowActive")?,
            created_at: row.get("categoryRowCreatedAt")?,
            updated_at: row.get("categoryRowUpdatedAt")?,
        }),
        None => None,
    };
    Ok(ProductWithCategory { product, category })
}

fn duplicate_sku_error(sku: &str) -> CoreError {
    CoreError::Validation(format!("Ya existe un producto con el SKU \"{sku}\"."))
}
