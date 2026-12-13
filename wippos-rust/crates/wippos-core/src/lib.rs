//! Dominio, reglas de negocio y acceso a datos de WipPos.

mod datetime;
mod db;
mod error;
mod models;
mod repositories;
mod sql;

pub use db::latest_schema_version;
pub use db::open_and_migrate;
pub use db::open_database;
pub use db::run_migrations;
pub use error::CoreError;
pub use error::Result;
pub use models::category::Category;
pub use models::category::slugify;
pub use models::inventory::InventoryMovement;
pub use models::inventory::MovementType;
pub use models::product::NewProduct;
pub use models::product::Product;
pub use models::product::ProductWithCategory;
pub use repositories::categories::CategoryRepository;
pub use repositories::categories::NewCategory;
pub use repositories::inventory::NewInventoryMovement;
pub use repositories::inventory::add_inventory_movement;
pub use repositories::inventory::list_inventory_movements;
pub use repositories::products::ProductRepository;
