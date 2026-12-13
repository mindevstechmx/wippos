//! Registro de ventas (porte de `process-sale` de
//! `wippos-react/electron/main.ts`).

use rusqlite::{Connection, params};
use rust_decimal::Decimal;
use uuid::Uuid;

use crate::datetime::now_ms;
use crate::error::{CoreError, Result};
use crate::models::inventory::MovementType;
use crate::models::product::Product;
use crate::models::sale::{Sale, SaleItem, SaleWithItems};
use crate::repositories::credits::CreditRepository;
use crate::repositories::customers::CustomerRepository;
use crate::repositories::inventory::{MovementRecord, apply_stock_delta, insert_movement};
use crate::repositories::products::ProductRepository;
use crate::repositories::shifts::ShiftRepository;
use crate::sales::rules::{SaleStockItem, assert_stock_for_sale};
use crate::settings::{read_app_settings, write_next_folio};
use crate::sql::to_real;

/// Método de pago que activa la validación de crédito.
pub const CREDIT_PAYMENT_METHOD: &str = "CREDIT";

/// Unidad que se guarda cuando el renglón no trae una.
const DEFAULT_UNIT: &str = "PIECES";

const MAX_FOLIO_SQL: &str = "SELECT MAX(folio) FROM Sale";
const INSERT_SALE_SQL: &str = "INSERT INTO Sale (\
                                   id, folio, userId, customerId, cashierName, timestamp, \
                                   subtotal, taxes, total, pendingAmount, paymentMethod, \
                                   paymentReference, status, shiftId, syncStatus\
                               ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, \
                                   'NORMAL', ?13, 'PENDING')";
const INSERT_SALE_ITEM_SQL: &str = "INSERT INTO SaleItem (\
                                        id, saleId, productId, quantity, unit, price, \
                                        purchasePrice, total\
                                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)";

/// Renglón que envía el punto de venta.
#[derive(Debug, Clone, PartialEq)]
pub struct NewSaleItem {
    pub product_id: String,
    pub quantity: Decimal,
    /// Unidad de venta; vacía se guarda como `PIECES`, igual que React.
    pub unit: String,
    pub price: Decimal,
    pub purchase_price: Decimal,
}

/// Venta que envía el punto de venta.
///
/// `subtotal`, `taxes` y `total` se reciben ya calculados por la UI, tal como
/// los manda la versión React; el núcleo no los recalcula.
#[derive(Debug, Clone, PartialEq)]
pub struct NewSale {
    pub subtotal: Decimal,
    pub taxes: Decimal,
    pub total: Decimal,
    pub payment_method: String,
    pub payment_reference: Option<String>,
    pub customer_id: Option<String>,
    pub user_id: Option<String>,
    pub cashier_name: Option<String>,
    pub items: Vec<NewSaleItem>,
}

/// Resultado de la validación de crédito.
struct CreditCheck {
    customer_id: String,
    pending_amount: Decimal,
}

/// Registra una venta completa en una sola transacción.
///
/// Reproduce `process-sale`: exige turno abierto, valida productos y
/// existencias, resuelve el folio, aplica el crédito, inserta venta y renglones
/// y, si el inventario está activo, descuenta existencias con su movimiento
/// `SALE` negativo. Cualquier error deshace todo el registro.
pub fn create_sale(connection: &mut Connection, input: &NewSale) -> Result<SaleWithItems> {
    // La configuración se lee antes de abrir la transacción, igual que React.
    let settings = read_app_settings(connection)?;

    let transaction = connection.transaction()?;

    let shift = ShiftRepository::new(&transaction)
        .find_open()?
        .ok_or_else(|| CoreError::Validation("Debes abrir turno antes de vender.".to_string()))?;

    let products = load_products(&transaction, input)?;
    let stock_check: Vec<SaleStockItem> = products
        .iter()
        .zip(&input.items)
        .map(|(product, item)| SaleStockItem {
            name: product.name.clone(),
            stock: product.stock,
            qty_requested: item.quantity,
        })
        .collect();
    assert_stock_for_sale(settings.inventory_enabled, &stock_check)?;

    let folio = resolve_folio(&transaction, settings.next_folio)?;
    let credit = check_credit(&transaction, input)?;
    // React solo asocia cliente a la venta cuando es a crédito.
    let customer_id = credit.as_ref().map(|check| check.customer_id.clone());
    let pending_amount = credit
        .as_ref()
        .map_or(Decimal::ZERO, |check| check.pending_amount);

    let sale_id = Uuid::new_v4().to_string();
    let timestamp = now_ms();

    transaction.execute(
        INSERT_SALE_SQL,
        params![
            &sale_id,
            folio,
            empty_as_none(input.user_id.as_deref()),
            customer_id.as_deref(),
            empty_as_none(input.cashier_name.as_deref()),
            timestamp,
            to_real(input.subtotal)?,
            to_real(input.taxes)?,
            to_real(input.total)?,
            to_real(pending_amount)?,
            &input.payment_method,
            empty_as_none(input.payment_reference.as_deref()),
            &shift.id,
        ],
    )?;

    let items = insert_items(&transaction, &sale_id, &input.items)?;

    if settings.inventory_enabled {
        record_sale_movements(&transaction, input, &items, &sale_id, &shift.id, folio)?;
    }

    transaction.commit()?;

    // Igual que `process-sale`: el folio siguiente se guarda después del
    // `COMMIT` y un fallo aquí no revierte la venta ya registrada.
    let _ = write_next_folio(connection, folio + 1);

    let sale = Sale {
        id: sale_id,
        folio,
        user_id: empty_as_none(input.user_id.as_deref()).map(str::to_string),
        customer_id,
        cashier_name: empty_as_none(input.cashier_name.as_deref()).map(str::to_string),
        timestamp,
        subtotal: input.subtotal,
        taxes: input.taxes,
        total: input.total,
        pending_amount,
        payment_method: input.payment_method.clone(),
        payment_reference: empty_as_none(input.payment_reference.as_deref()).map(str::to_string),
        status: "NORMAL".to_string(),
        voided_at: None,
        void_reason: None,
        voided_by_user_id: None,
        void_authorized_by_user_id: None,
        shift_id: Some(shift.id),
        sync_status: "PENDING".to_string(),
    };

    Ok(SaleWithItems { sale, items })
}

/// Carga un producto por renglón y falla con el mensaje de React si falta.
fn load_products(connection: &Connection, input: &NewSale) -> Result<Vec<Product>> {
    let repository = ProductRepository::new(connection);
    let mut products = Vec::with_capacity(input.items.len());

    for item in &input.items {
        let product = repository.find_by_id(&item.product_id)?.ok_or_else(|| {
            CoreError::Validation(format!("Producto no encontrado: {}", item.product_id))
        })?;
        products.push(product);
    }

    Ok(products)
}

/// Folio de la venta: `nextFolio` configurado o `MAX(folio) + 1`, mínimo 1.
fn resolve_folio(connection: &Connection, next_folio: i64) -> Result<i64> {
    if next_folio > 0 {
        return Ok(next_folio);
    }

    let max_folio: Option<i64> = connection.query_row(MAX_FOLIO_SQL, [], |row| row.get(0))?;
    Ok(max_folio.unwrap_or(0) + 1)
}

/// Valida la venta a crédito y actualiza el saldo pendiente del cliente.
///
/// Devuelve `None` para cualquier método de pago distinto de `CREDIT`; en ese
/// caso la venta no se asocia a cliente, igual que `process-sale`.
fn check_credit(connection: &Connection, input: &NewSale) -> Result<Option<CreditCheck>> {
    if input.payment_method != CREDIT_PAYMENT_METHOD {
        return Ok(None);
    }

    let customer_id = empty_as_none(input.customer_id.as_deref())
        .ok_or_else(|| {
            CoreError::Validation("Debes seleccionar un cliente para vender a crédito.".to_string())
        })?
        .to_string();

    let customer = CustomerRepository::new(connection)
        .find_with_credit(&customer_id)?
        .filter(|found| found.customer.active)
        .ok_or_else(|| CoreError::Validation("Cliente no disponible.".to_string()))?;

    let credit = customer.credit.ok_or_else(|| {
        CoreError::Validation("El cliente no tiene crédito configurado.".to_string())
    })?;

    let next_debt = credit.pending_balance + input.total;
    if next_debt > credit.credit_limit {
        return Err(CoreError::Validation(
            "El cliente excede su límite de crédito.".to_string(),
        ));
    }

    CreditRepository::new(connection).update_pending_balance(&credit.id, next_debt)?;

    Ok(Some(CreditCheck {
        customer_id,
        pending_amount: input.total,
    }))
}

/// Inserta los renglones y devuelve su representación de dominio.
fn insert_items(
    connection: &Connection,
    sale_id: &str,
    items: &[NewSaleItem],
) -> Result<Vec<SaleItem>> {
    let mut inserted = Vec::with_capacity(items.len());

    for item in items {
        let id = Uuid::new_v4().to_string();
        let unit = if item.unit.is_empty() {
            DEFAULT_UNIT.to_string()
        } else {
            item.unit.clone()
        };
        let total = item.quantity * item.price;

        connection.execute(
            INSERT_SALE_ITEM_SQL,
            params![
                &id,
                sale_id,
                &item.product_id,
                to_real(item.quantity)?,
                &unit,
                to_real(item.price)?,
                to_real(item.purchase_price)?,
                to_real(total)?,
            ],
        )?;

        inserted.push(SaleItem {
            id,
            sale_id: sale_id.to_string(),
            product_id: item.product_id.clone(),
            quantity: item.quantity,
            unit,
            price: item.price,
            purchase_price: item.purchase_price,
            total,
        });
    }

    Ok(inserted)
}

/// Descuenta existencias y registra un movimiento `SALE` por renglón.
///
/// La cantidad guardada es `-abs(quantity)` y el descuento usa `quantity`, tal
/// como hace `process-sale`; por eso los dos valores se envían por separado.
fn record_sale_movements(
    connection: &Connection,
    input: &NewSale,
    items: &[SaleItem],
    sale_id: &str,
    shift_id: &str,
    folio: i64,
) -> Result<()> {
    let reason = format!("Venta #{folio}");
    let movement_type = MovementType::Sale;
    let date = now_ms();

    for (item, sale_item) in input.items.iter().zip(items) {
        apply_stock_delta(connection, &sale_item.product_id, -item.quantity, date)?;
        insert_movement(
            connection,
            &MovementRecord {
                product_id: &sale_item.product_id,
                quantity: -sale_item.quantity.abs(),
                movement_type: &movement_type,
                reason: Some(&reason),
                unit: &sale_item.unit,
                user_id: empty_as_none(input.user_id.as_deref()),
                related_sale_id: Some(sale_id),
                shift_id: Some(shift_id),
                date,
            },
        )?;
    }

    Ok(())
}

/// Convierte el `""` que React trata como ausente en `None`.
fn empty_as_none(value: Option<&str>) -> Option<&str> {
    value.filter(|text| !text.is_empty())
}
