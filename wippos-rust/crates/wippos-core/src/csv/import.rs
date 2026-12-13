//! Importación CSV de conteo físico de stock y de catálogo completo.
//!
//! Reproduce `importStockUpdateFromCsvFile` e `importCatalogFromCsvFile`:
//! procesa el archivo por lotes de 50 filas, cada lote en su propia transacción,
//! y una fila con error no aborta el resto.

use std::collections::HashSet;
use std::result::Result as StdResult;

use rusqlite::{Connection, params};
use rust_decimal::Decimal;
use uuid::Uuid;

use crate::csv::text::{
    CsvRecord, clean_text, decode, detect_delimiter, excel_warning, looks_scientific,
    parse_boolean, parse_quantity, parse_records,
};
use crate::csv::types::{
    CatalogChange, CatalogChangeKind, CatalogImportSummary, CsvRowError, StockChange,
    StockImportSummary,
};
use crate::datetime::now_ms;
use crate::error::{CoreError, Result};
use crate::models::inventory::MovementType;
use crate::models::product::{NewProduct, Product};
use crate::repositories::categories::{CategoryRepository, NewCategory};
use crate::repositories::products::ProductRepository;
use crate::sql::to_real;

/// Filas por transacción, igual que `BATCH_SIZE` en la versión React.
const BATCH_SIZE: usize = 50;
const STOCK_REASON: &str = "Ajuste masivo por conteo físico (CSV)";
const CATALOG_REASON: &str = "Ajuste por importación de catálogo (CSV)";
const DEFAULT_SALE_UNIT: &str = "PIECES";
const STOCK_REQUIRED: [&str; 2] = ["sku", "stock_nuevo"];
const CATALOG_REQUIRED: [&str; 5] = ["sku", "nombre", "precio_compra", "precio_venta", "stock"];

/// Error legible de una fila; el lote sigue con las demás.
type RowOutcome<T> = StdResult<T, String>;

/// Archivo ya decodificado y separado en encabezado y filas.
struct Table {
    header: Vec<String>,
    records: Vec<CsvRecord>,
}

impl Table {
    /// Decodifica, detecta el delimitador y valida las columnas obligatorias.
    fn read(bytes: &[u8], required: &[&str]) -> Result<Self> {
        let text = decode(bytes);
        let delimiter = detect_delimiter(&text);
        let mut records = parse_records(&text, delimiter);
        if records.len() < 2 {
            return Err(CoreError::Validation(
                "El archivo CSV no contiene filas para procesar.".to_string(),
            ));
        }

        let header: Vec<String> = records
            .remove(0)
            .values
            .iter()
            .map(|value| value.to_lowercase())
            .collect();
        let missing: Vec<&str> = required
            .iter()
            .copied()
            .filter(|field| !header.iter().any(|cell| cell.as_str() == *field))
            .collect();
        if !missing.is_empty() {
            return Err(CoreError::Validation(format!(
                "Faltan columnas obligatorias: {}",
                missing.join(", ")
            )));
        }

        Ok(Self { header, records })
    }

    /// Celda de la fila; `None` cuando la columna no existe o la fila es corta.
    fn cell<'a>(&self, record: &'a CsvRecord, name: &str) -> Option<&'a str> {
        let index = self.header.iter().position(|cell| cell.as_str() == name)?;
        record.values.get(index).map(String::as_str)
    }
}

/// Aplica los stocks de un archivo de conteo físico.
///
/// Reglas: SKU y `stock_nuevo` obligatorios, SKU repetido o inexistente es
/// error, `stock_nuevo` inválido o negativo es error y las filas sin cambio se
/// cuentan como `unchanged` sin tocar la base. Cada cambio crea un movimiento
/// `ADJUSTMENT_IN`/`ADJUSTMENT_OUT` en la misma transacción del lote.
pub fn import_stock_csv(connection: &mut Connection, bytes: &[u8]) -> Result<StockImportSummary> {
    let table = Table::read(bytes, &STOCK_REQUIRED)?;
    let mut summary = StockImportSummary::default();
    let mut seen: HashSet<String> = HashSet::new();

    for batch in table.records.chunks(BATCH_SIZE) {
        let transaction = connection.transaction()?;
        {
            let products = ProductRepository::new(&transaction);
            for record in batch {
                match apply_stock_row(&transaction, &products, &table, record, &mut seen) {
                    Ok(row) => {
                        if row.unchanged {
                            summary.unchanged += 1;
                        }
                        if row.stale {
                            summary.stale_actual += 1;
                        }
                        if let Some(change) = row.change {
                            summary.updated.push(change);
                        }
                    }
                    Err(message) => summary.errors.push(CsvRowError {
                        line: record.line,
                        message,
                    }),
                }
            }
        }
        transaction.commit()?;
    }

    Ok(summary)
}

/// Resultado de una fila del conteo físico.
struct StockRow {
    change: Option<StockChange>,
    unchanged: bool,
    stale: bool,
}

/// Procesa una fila de conteo físico dentro de la transacción del lote.
fn apply_stock_row(
    connection: &Connection,
    products: &ProductRepository<'_>,
    table: &Table,
    record: &CsvRecord,
    seen: &mut HashSet<String>,
) -> RowOutcome<StockRow> {
    let sku = clean_text(table.cell(record, "sku"));
    if sku.is_empty() {
        return Err("falta el SKU. Se omitió.".to_string());
    }
    if !seen.insert(sku.to_lowercase()) {
        return Err(format!(
            "el SKU {sku} está repetido dentro del archivo. Se omitió."
        ));
    }

    let new_stock = parse_quantity(table.cell(record, "stock_nuevo"))
        .filter(|value| *value >= Decimal::ZERO)
        .ok_or_else(|| {
            "stock_nuevo debe ser un número válido mayor o igual a 0. Se omitió.".to_string()
        })?;

    let product = products
        .find_by_sku(&sku)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| {
            format!(
                "no existe un producto con el SKU {sku}. Se omitió.{}",
                excel_warning(&sku)
            )
        })?;

    let previous_stock = product.stock;
    let tolerance = tolerance();

    let mut stale = false;
    let reported = clean_text(table.cell(record, "stock_actual"));
    if !reported.is_empty()
        && let Some(reported_stock) = parse_quantity(Some(&reported))
    {
        stale = (reported_stock - previous_stock).abs() > tolerance;
    }

    let delta = new_stock - previous_stock;
    if delta.abs() <= tolerance {
        return Ok(StockRow {
            change: None,
            unchanged: true,
            stale,
        });
    }

    let movement_type = if delta.is_sign_negative() {
        MovementType::AdjustmentOut
    } else {
        MovementType::AdjustmentIn
    };
    insert_movement(
        connection,
        &product.id,
        delta.abs(),
        &movement_type,
        STOCK_REASON,
        unit_or_default(&product.sale_unit),
    )?;
    connection
        .execute(
            "UPDATE Product SET stock = ?1, updatedAt = ?2 WHERE id = ?3",
            params![
                to_real(new_stock).map_err(|error| error.to_string())?,
                now_ms(),
                &product.id,
            ],
        )
        .map_err(|error| error.to_string())?;

    Ok(StockRow {
        change: Some(StockChange {
            sku,
            name: product.name,
            previous_stock,
            new_stock,
        }),
        unchanged: false,
        stale,
    })
}

/// Debe coincidir con `Math.abs(a - b) <= 0.0001` de la versión React.
fn tolerance() -> Decimal {
    Decimal::new(1, 4)
}

/// Unidad del movimiento: `saleUnit` del producto o `PIECES` si viene vacía.
fn unit_or_default(unit: &str) -> &str {
    if unit.is_empty() {
        DEFAULT_SALE_UNIT
    } else {
        unit
    }
}

/// Registra un movimiento con cantidad firmada, igual que el resto del dominio.
fn insert_movement(
    connection: &Connection,
    product_id: &str,
    quantity: Decimal,
    movement_type: &MovementType,
    reason: &str,
    unit: &str,
) -> RowOutcome<()> {
    let signed = if movement_type.subtracts_stock() {
        -quantity
    } else {
        quantity
    };
    let id = Uuid::new_v4().to_string();
    connection
        .execute(
            "INSERT INTO InventoryMovement (\
                 id, productId, quantity, movementType, reason, unit, userId, \
                 relatedSaleId, relatedReturnId, shiftId, date, syncStatus\
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, NULL, NULL, NULL, ?7, 'PENDING')",
            params![
                &id,
                product_id,
                to_real(signed).map_err(|error| error.to_string())?,
                movement_type.as_str(),
                reason,
                unit,
                now_ms(),
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

/// Aplica un archivo de catálogo completo (alta y actualización por SKU).
///
/// Columnas obligatorias: `sku`, `nombre`, `precio_compra`, `precio_venta` y
/// `stock`; opcionales: `categoria`, `permite_fraccionado`, `unidad_venta`,
/// `stock_bajo` y `activo`. Las categorías se crean por nombre si no existen y
/// los SKU con notación científica de Excel se rechazan al crear.
pub fn import_catalog_csv(
    connection: &mut Connection,
    bytes: &[u8],
) -> Result<CatalogImportSummary> {
    let table = Table::read(bytes, &CATALOG_REQUIRED)?;
    let mut summary = CatalogImportSummary::default();
    let mut seen: HashSet<String> = HashSet::new();

    for batch in table.records.chunks(BATCH_SIZE) {
        let transaction = connection.transaction()?;
        {
            let products = ProductRepository::new(&transaction);
            let categories = CategoryRepository::new(&transaction);
            for record in batch {
                let outcome = apply_catalog_row(
                    &transaction,
                    &products,
                    &categories,
                    &table,
                    record,
                    &mut seen,
                );
                match outcome {
                    Ok(row) => {
                        if row.stock_adjusted {
                            summary.stock_adjusted += 1;
                        }
                        match row.change.kind {
                            CatalogChangeKind::Created => summary.created += 1,
                            CatalogChangeKind::Updated => summary.updated += 1,
                        }
                        summary.products.push(row.change);
                    }
                    Err(message) => summary.errors.push(CsvRowError {
                        line: record.line,
                        message,
                    }),
                }
            }
        }
        transaction.commit()?;
    }

    Ok(summary)
}

/// Resultado de una fila del catálogo.
struct CatalogRow {
    change: CatalogChange,
    stock_adjusted: bool,
}

/// Procesa una fila de catálogo dentro de la transacción del lote.
fn apply_catalog_row(
    connection: &Connection,
    products: &ProductRepository<'_>,
    categories: &CategoryRepository<'_>,
    table: &Table,
    record: &CsvRecord,
    seen: &mut HashSet<String>,
) -> RowOutcome<CatalogRow> {
    let sku = clean_text(table.cell(record, "sku"));
    let name = clean_text(table.cell(record, "nombre"));
    if sku.is_empty() || name.is_empty() {
        return Err("SKU y nombre son obligatorios.".to_string());
    }
    if !seen.insert(sku.to_lowercase()) {
        return Err(format!(
            "el SKU {sku} está repetido dentro del archivo. Se omitió."
        ));
    }

    let mut problems: Vec<String> = Vec::new();
    let purchase_price = valid_money(
        table.cell(record, "precio_compra"),
        "precio_compra",
        &mut problems,
    );
    let sale_price = valid_money(
        table.cell(record, "precio_venta"),
        "precio_venta",
        &mut problems,
    );
    let stock = valid_money(table.cell(record, "stock"), "stock", &mut problems);
    let low_stock_cell = clean_text(table.cell(record, "stock_bajo"));
    let low_stock = if low_stock_cell.is_empty() {
        None
    } else if let Some(value) =
        parse_quantity(Some(&low_stock_cell)).filter(|amount| *amount >= Decimal::ZERO)
    {
        Some(value)
    } else {
        problems.push("stock_bajo inválido".to_string());
        None
    };
    if !problems.is_empty() {
        return Err(format!("{}. Se omitió.", problems.join("; ")));
    }

    let decimal_quantity = parse_boolean(table.cell(record, "permite_fraccionado"), false);
    let raw_unit = clean_text(table.cell(record, "unidad_venta"));
    let sale_unit = if raw_unit.is_empty() {
        DEFAULT_SALE_UNIT.to_string()
    } else {
        raw_unit
    };
    let is_active = parse_boolean(table.cell(record, "activo"), true);

    // React crea la categoría antes de validar el SKU científico.
    let category_name = clean_text(table.cell(record, "categoria"));
    let category_id = if category_name.is_empty() {
        None
    } else {
        Some(ensure_category(categories, &category_name)?)
    };

    let existing = products
        .find_by_sku(&sku)
        .map_err(|error| error.to_string())?;

    if existing.is_none() && looks_scientific(&sku) {
        return Err(format!(
            "el SKU {sku} parece una notación científica generada por Excel. Formatea la \
             columna sku como texto y vuelve a exportar; no se creó el producto."
        ));
    }

    match existing {
        Some(existing) => {
            let previous_stock = existing.stock;
            let stock_changed = (stock - previous_stock).abs() > tolerance();
            if stock_changed {
                let delta = stock - previous_stock;
                let movement_type = if delta.is_sign_negative() {
                    MovementType::AdjustmentOut
                } else {
                    MovementType::AdjustmentIn
                };
                insert_movement(
                    connection,
                    &existing.id,
                    delta.abs(),
                    &movement_type,
                    CATALOG_REASON,
                    &sale_unit,
                )?;
            }

            let product = Product {
                id: existing.id,
                sku: existing.sku,
                name: name.clone(),
                category_id,
                purchase_price,
                sale_price,
                stock,
                decimal_quantity,
                sale_unit,
                low_stock_threshold: low_stock,
                is_active,
                created_at: existing.created_at,
                updated_at: existing.updated_at,
            };
            products
                .update(&product)
                .map_err(|error| error.to_string())?;

            Ok(CatalogRow {
                change: CatalogChange {
                    sku,
                    name,
                    kind: CatalogChangeKind::Updated,
                    stock_changed,
                    previous_stock,
                    new_stock: stock,
                },
                stock_adjusted: stock_changed,
            })
        }
        None => {
            products
                .create(NewProduct {
                    sku: sku.clone(),
                    name: name.clone(),
                    category_id,
                    purchase_price,
                    sale_price,
                    stock,
                    decimal_quantity,
                    sale_unit,
                    low_stock_threshold: low_stock,
                    is_active,
                })
                .map_err(|error| error.to_string())?;

            Ok(CatalogRow {
                change: CatalogChange {
                    sku,
                    name,
                    kind: CatalogChangeKind::Created,
                    stock_changed: true,
                    previous_stock: Decimal::ZERO,
                    new_stock: stock,
                },
                stock_adjusted: false,
            })
        }
    }
}

/// Interpreta una celda monetaria/cantidad no negativa y anota el problema.
fn valid_money(raw: Option<&str>, label: &str, problems: &mut Vec<String>) -> Decimal {
    match parse_quantity(raw).filter(|amount| *amount >= Decimal::ZERO) {
        Some(amount) => amount,
        None => {
            problems.push(format!("{label} inválido"));
            Decimal::ZERO
        }
    }
}

/// Devuelve el id de la categoría con ese nombre, creándola si no existe.
fn ensure_category(categories: &CategoryRepository<'_>, name: &str) -> RowOutcome<String> {
    if let Some(existing) = categories
        .find_by_name(name)
        .map_err(|error| error.to_string())?
    {
        return Ok(existing.id);
    }
    categories
        .create(&NewCategory::new(name))
        .map(|category| category.id)
        .map_err(|error| error.to_string())
}
