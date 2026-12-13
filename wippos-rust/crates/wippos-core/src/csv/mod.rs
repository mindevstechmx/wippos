//! Intercambio CSV de inventario y catálogo.
//!
//! Exportación con BOM UTF-8 y protección anti-fórmulas, e importación
//! tolerante (UTF-8/Windows-1252, `,`/`;`, NFC, números estilo Excel es-MX)
//! con paridad funcional respecto a `wippos-react/electron/main.ts`.

pub(crate) mod text;

mod export;
mod import;
mod types;

pub use export::export_catalog_csv;
pub use export::export_stock_csv;
pub use import::import_catalog_csv;
pub use import::import_stock_csv;
pub use types::CatalogChange;
pub use types::CatalogChangeKind;
pub use types::CatalogImportSummary;
pub use types::CsvRowError;
pub use types::StockChange;
pub use types::StockImportSummary;
