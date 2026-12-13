//! Hilo de base de datos de la aplicación.
//!
//! La UI nunca toca `rusqlite` directamente: envía comandos por un canal y el
//! hilo trabajador (dueño de la conexión) devuelve el resultado con una copia
//! fresca del catálogo. Así el repintado de egui no se bloquea con SQL.

use std::sync::mpsc::{self, Receiver, Sender};
use std::thread;

use eframe::egui::Context;
use rusqlite::Connection;
use rust_decimal::Decimal;

use wippos_core::{
    CatalogImportSummary, Category, CategoryRepository, MovementType, NewCategory,
    NewInventoryMovement, NewProduct, Product, ProductRepository, ProductWithCategory,
    StockImportSummary, add_inventory_movement, export_catalog_csv, export_stock_csv,
    import_catalog_csv, import_stock_csv,
};

/// Copia del catálogo que viaja entre el hilo de datos y la UI.
#[derive(Debug, Default)]
pub struct CatalogSnapshot {
    pub products: Vec<ProductWithCategory>,
    pub categories: Vec<Category>,
}

/// Operaciones que la UI puede pedir al hilo de datos.
pub enum DbCommand {
    /// Recarga productos y categorías.
    LoadCatalog,
    CreateProduct(Box<NewProduct>),
    UpdateProduct(Box<Product>),
    CreateCategory(Box<NewCategory>),
    /// Registra un movimiento manual de inventario (resurtido o ajuste de salida).
    AddStock {
        product_id: String,
        product_name: String,
        quantity: Decimal,
        movement_type: MovementType,
        reason: String,
    },
    /// Genera el CSV de conteo de stock; `None` exporta todo el inventario y el
    /// valor especial `__none__` filtra productos sin categoría.
    ExportStockCsv {
        category_ids: Option<Vec<String>>,
    },
    /// Genera el CSV del catálogo completo.
    ExportCatalogCsv,
    /// Aplica un CSV de conteo de stock.
    ImportStockCsv {
        bytes: Vec<u8>,
    },
    /// Aplica un CSV de catálogo completo.
    ImportCatalogCsv {
        bytes: Vec<u8>,
    },
}

/// Respuestas del hilo de datos.
pub enum DbReply {
    /// Catálogo recargado sin operación previa.
    Loaded(Box<CatalogSnapshot>),
    /// Operación aplicada; incluye el catálogo actualizado y el mensaje para la UI.
    Saved {
        snapshot: Box<CatalogSnapshot>,
        message: String,
    },
    /// Error legible para el usuario español (es-MX).
    Failed(String),
    /// CSV generado y listo para que la UI lo guarde en disco.
    Exported { bytes: Vec<u8> },
    /// Conteo de stock aplicado; el catálogo se recarga por si cambió el stock.
    StockImported {
        snapshot: Box<CatalogSnapshot>,
        summary: Box<StockImportSummary>,
    },
    /// Catálogo aplicado; la instantánea incluye productos y categorías nuevas.
    CatalogImported {
        snapshot: Box<CatalogSnapshot>,
        summary: Box<CatalogImportSummary>,
    },
}

/// Cliente del hilo de datos que usa la UI.
pub struct DbClient {
    commands: Sender<DbCommand>,
    replies: Receiver<DbReply>,
}

impl DbClient {
    /// Arranca el hilo trabajador con la conexión ya migrada.
    pub fn spawn(connection: Connection, ctx: Context) -> std::io::Result<Self> {
        let (command_tx, command_rx) = mpsc::channel();
        let (reply_tx, reply_rx) = mpsc::channel();

        thread::Builder::new()
            .name("wippos-datos".to_string())
            .spawn(move || worker_loop(connection, command_rx, reply_tx, ctx))?;

        Ok(Self {
            commands: command_tx,
            replies: reply_rx,
        })
    }

    /// Envía un comando. Devuelve `false` si el hilo de datos terminó.
    pub fn send(&mut self, command: DbCommand) -> bool {
        self.commands.send(command).is_ok()
    }

    /// Recoge las respuestas disponibles sin bloquear.
    pub fn poll(&self) -> Vec<DbReply> {
        self.replies.try_iter().collect()
    }
}

fn worker_loop(
    mut connection: Connection,
    commands: Receiver<DbCommand>,
    replies: Sender<DbReply>,
    ctx: Context,
) {
    while let Ok(command) = commands.recv() {
        let reply = execute(&mut connection, command);
        if replies.send(reply).is_err() {
            break;
        }
        ctx.request_repaint();
    }
}

fn execute(connection: &mut Connection, command: DbCommand) -> DbReply {
    match command {
        DbCommand::LoadCatalog => load_reply(connection),
        DbCommand::CreateProduct(input) => {
            let result = ProductRepository::new(connection).create(*input);
            finish(connection, result, |product| {
                format!("Producto \"{}\" creado.", product.name)
            })
        }
        DbCommand::UpdateProduct(product) => {
            let result = ProductRepository::new(connection).update(&product);
            finish(connection, result, |product| {
                format!("Producto \"{}\" actualizado.", product.name)
            })
        }
        DbCommand::CreateCategory(input) => {
            let result = CategoryRepository::new(connection).create(&input);
            finish(connection, result, |category| {
                format!("Categoría \"{}\" creada.", category.name)
            })
        }
        DbCommand::AddStock {
            product_id,
            product_name,
            quantity,
            movement_type,
            reason,
        } => {
            let mut movement = NewInventoryMovement::new(product_id, quantity, movement_type);
            movement.reason = Some(reason);
            movement.unit = Some("PIECES".to_string());
            let result = add_inventory_movement(connection, &movement);
            finish(connection, result, |_| {
                format!("Inventario de \"{product_name}\" actualizado.")
            })
        }
        DbCommand::ExportStockCsv { category_ids } => {
            match export_stock_csv(connection, category_ids.as_deref()) {
                Ok(bytes) => DbReply::Exported { bytes },
                Err(error) => DbReply::Failed(error_message(&error)),
            }
        }
        DbCommand::ExportCatalogCsv => match export_catalog_csv(connection) {
            Ok(bytes) => DbReply::Exported { bytes },
            Err(error) => DbReply::Failed(error_message(&error)),
        },
        DbCommand::ImportStockCsv { bytes } => match import_stock_csv(connection, &bytes) {
            Ok(summary) => match load_snapshot(connection) {
                Ok(snapshot) => DbReply::StockImported {
                    snapshot: Box::new(snapshot),
                    summary: Box::new(summary),
                },
                Err(error) => DbReply::Failed(error),
            },
            Err(error) => DbReply::Failed(error_message(&error)),
        },
        DbCommand::ImportCatalogCsv { bytes } => match import_catalog_csv(connection, &bytes) {
            Ok(summary) => match load_snapshot(connection) {
                Ok(snapshot) => DbReply::CatalogImported {
                    snapshot: Box::new(snapshot),
                    summary: Box::new(summary),
                },
                Err(error) => DbReply::Failed(error),
            },
            Err(error) => DbReply::Failed(error_message(&error)),
        },
    }
}

fn load_reply(connection: &Connection) -> DbReply {
    match load_snapshot(connection) {
        Ok(snapshot) => DbReply::Loaded(Box::new(snapshot)),
        Err(error) => DbReply::Failed(error),
    }
}

fn finish<T>(
    connection: &Connection,
    result: wippos_core::Result<T>,
    message: impl FnOnce(&T) -> String,
) -> DbReply {
    match result {
        Ok(value) => match load_snapshot(connection) {
            Ok(snapshot) => DbReply::Saved {
                snapshot: Box::new(snapshot),
                message: message(&value),
            },
            Err(error) => DbReply::Failed(error),
        },
        Err(error) => DbReply::Failed(error_message(&error)),
    }
}

fn load_snapshot(connection: &Connection) -> Result<CatalogSnapshot, String> {
    let products = ProductRepository::new(connection)
        .list()
        .map_err(|error| error_message(&error))?;
    let categories = CategoryRepository::new(connection)
        .list()
        .map_err(|error| error_message(&error))?;
    Ok(CatalogSnapshot {
        products,
        categories,
    })
}

/// Traduce un error del core a un mensaje directo para el usuario.
fn error_message(error: &wippos_core::CoreError) -> String {
    match error {
        wippos_core::CoreError::Validation(message) => message.clone(),
        wippos_core::CoreError::NotFound(message) => format!("No se encontró {message}."),
        other => other.to_string(),
    }
}
