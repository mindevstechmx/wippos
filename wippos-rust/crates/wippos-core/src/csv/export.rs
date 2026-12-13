//! Exportación CSV de inventario y catálogo compatible con la versión React.

use rusqlite::Connection;
use rusqlite::params_from_iter;

use crate::csv::text::escape_cell;
use crate::error::{CoreError, Result};
use crate::sql::{read_decimal, read_optional_decimal};

/// Encabezado del archivo de conteo físico.
const STOCK_HEADER: [&str; 4] = ["sku", "nombre", "stock_actual", "stock_nuevo"];
/// Encabezado del archivo de catálogo.
const CATALOG_HEADER: [&str; 10] = [
    "sku",
    "nombre",
    "categoria",
    "precio_compra",
    "precio_venta",
    "stock",
    "permite_fraccionado",
    "unidad_venta",
    "stock_bajo",
    "activo",
];
/// Salto de línea que usaba `os.EOL` en la versión React para Windows.
const EOL: &str = "\r\n";
const BOM: char = '\u{feff}';
/// Identificador especial para "Sin categoría".
const UNCATEGORIZED: &str = "__none__";
/// Unidad que exporta React cuando el producto no tiene `saleUnit`.
const DEFAULT_SALE_UNIT: &str = "Piezas";

/// Exporta los productos activos para la actualización masiva de stock.
///
/// Columnas: `sku,nombre,stock_actual,stock_nuevo`, ordenadas por SKU. El
/// filtro por categorías acepta ids y el valor especial `__none__`; `None` o una
/// lista vacía exporta todo. Devuelve un error de validación si el filtro no
/// deja productos, igual que el handler `export-stock-update-csv`.
pub fn export_stock_csv(
    connection: &Connection,
    category_ids: Option<&[String]>,
) -> Result<Vec<u8>> {
    let (filter, filters) = stock_filter(category_ids);
    let sql = format!("SELECT p.sku, p.name, p.stock FROM Product p {filter} ORDER BY p.sku ASC");

    let mut statement = connection.prepare(&sql)?;
    let mut rows = statement.query(params_from_iter(filters.iter()))?;
    let mut output = Vec::new();
    while let Some(row) = rows.next()? {
        let sku: String = row.get("sku")?;
        let name: String = row.get("name")?;
        let stock = read_decimal(row, "stock")?.to_string();
        output.push(vec![sku, name, stock.clone(), stock]);
    }

    if output.is_empty() {
        return Err(CoreError::Validation(
            "No hay productos activos para exportar con ese filtro.".to_string(),
        ));
    }

    Ok(render(&STOCK_HEADER, &output))
}

/// Exporta el catálogo completo (activos e inactivos) ordenado por nombre.
///
/// Columnas: `sku,nombre,categoria,precio_compra,precio_venta,stock`,
/// `permite_fraccionado`, `unidad_venta`, `stock_bajo` y `activo`. Los campos
/// booleanos se escriben como `si`/`no` y `stock_bajo` queda vacío si es NULL.
pub fn export_catalog_csv(connection: &Connection) -> Result<Vec<u8>> {
    let sql = "SELECT p.sku, p.name, c.name AS categoryName, p.purchasePrice, \
                      p.salePrice, p.stock, p.decimalQuantity, p.saleUnit, \
                      p.lowStockThreshold, p.isActive \
               FROM Product p \
               LEFT JOIN Category c ON c.id = p.categoryId \
               ORDER BY p.name ASC";

    let mut statement = connection.prepare(sql)?;
    let mut rows = statement.query([])?;
    let mut output = Vec::new();
    while let Some(row) = rows.next()? {
        let sku: String = row.get("sku")?;
        let name: String = row.get("name")?;
        let category: Option<String> = row.get("categoryName")?;
        let purchase_price = read_decimal(row, "purchasePrice")?;
        let sale_price = read_decimal(row, "salePrice")?;
        let stock = read_decimal(row, "stock")?;
        let decimal_quantity: bool = row.get("decimalQuantity")?;
        let sale_unit: String = row.get("saleUnit")?;
        let low_stock = read_optional_decimal(row, "lowStockThreshold")?;
        let is_active: bool = row.get("isActive")?;

        let sale_unit = if sale_unit.is_empty() {
            DEFAULT_SALE_UNIT.to_string()
        } else {
            sale_unit
        };

        output.push(vec![
            sku,
            name,
            category.unwrap_or_default(),
            purchase_price.to_string(),
            sale_price.to_string(),
            stock.to_string(),
            if decimal_quantity { "si" } else { "no" }.to_string(),
            sale_unit,
            low_stock.map(|value| value.to_string()).unwrap_or_default(),
            if is_active { "si" } else { "no" }.to_string(),
        ]);
    }

    if output.is_empty() {
        return Err(CoreError::Validation(
            "No hay productos en el catálogo para exportar.".to_string(),
        ));
    }

    Ok(render(&CATALOG_HEADER, &output))
}

/// Construye el `WHERE` de productos activos con el filtro de categorías.
fn stock_filter(category_ids: Option<&[String]>) -> (String, Vec<String>) {
    let mut sql = String::from("WHERE p.isActive = 1");
    let mut filters: Vec<String> = Vec::new();

    let Some(ids) = category_ids else {
        return (sql, filters);
    };
    let requested: Vec<&String> = ids.iter().filter(|id| !id.is_empty()).collect();
    if requested.is_empty() {
        return (sql, filters);
    }

    let include_uncategorized = requested.iter().any(|id| id.as_str() == UNCATEGORIZED);
    let concrete: Vec<&String> = requested
        .iter()
        .copied()
        .filter(|id| id.as_str() != UNCATEGORIZED)
        .collect();

    if concrete.is_empty() {
        if include_uncategorized {
            sql.push_str(" AND p.categoryId IS NULL");
        }
        return (sql, filters);
    }

    let placeholders = vec!["?"; concrete.len()].join(", ");
    if include_uncategorized {
        sql.push_str(&format!(
            " AND (p.categoryId IN ({placeholders}) OR p.categoryId IS NULL)"
        ));
    } else {
        sql.push_str(&format!(" AND p.categoryId IN ({placeholders})"));
    }
    filters.extend(concrete.into_iter().cloned());

    (sql, filters)
}

/// Une encabezado y filas en un CSV con BOM UTF-8 y fin de línea de Windows.
fn render(header: &[&str], rows: &[Vec<String>]) -> Vec<u8> {
    let mut output = String::from(BOM);
    output.push_str(&header.join(","));
    for row in rows {
        output.push_str(EOL);
        let cells: Vec<String> = row.iter().map(|cell| escape_cell(cell)).collect();
        output.push_str(&cells.join(","));
    }
    output.into_bytes()
}
