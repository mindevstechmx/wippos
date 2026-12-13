use rust_decimal::Decimal;

/// Producto cuyo stock cambió durante una importación de conteo físico.
#[derive(Debug, Clone, PartialEq)]
pub struct StockChange {
    pub sku: String,
    pub name: String,
    pub previous_stock: Decimal,
    pub new_stock: Decimal,
}

/// Problema detectado en una fila del archivo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CsvRowError {
    /// Línea (1-based) donde empieza la fila en el archivo.
    pub line: usize,
    /// Descripción del problema, sin el prefijo "Fila N:".
    pub message: String,
}

/// Resultado de [`import_stock_csv`](crate::import_stock_csv).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct StockImportSummary {
    /// Productos cuyo stock se actualizó.
    pub updated: Vec<StockChange>,
    /// Filas válidas cuyo stock ya coincidía con la base.
    pub unchanged: usize,
    /// Filas rechazadas.
    pub errors: Vec<CsvRowError>,
    /// Filas con `stock_actual` distinto al stock de la base (aviso, no error).
    pub stale_actual: usize,
}

/// Acción aplicada a un producto por la importación de catálogo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CatalogChangeKind {
    Created,
    Updated,
}

impl CatalogChangeKind {
    /// Etiqueta estable para la UI y los logs.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Created => "created",
            Self::Updated => "updated",
        }
    }
}

/// Producto creado o actualizado por [`import_catalog_csv`](crate::import_catalog_csv).
#[derive(Debug, Clone, PartialEq)]
pub struct CatalogChange {
    pub sku: String,
    pub name: String,
    pub kind: CatalogChangeKind,
    pub stock_changed: bool,
    pub previous_stock: Decimal,
    pub new_stock: Decimal,
}

/// Resultado de [`import_catalog_csv`](crate::import_catalog_csv).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct CatalogImportSummary {
    /// Productos nuevos.
    pub created: usize,
    /// Productos existentes actualizados.
    pub updated: usize,
    /// Productos existentes cuyo stock cambió (y generaron movimiento).
    pub stock_adjusted: usize,
    /// Filas rechazadas.
    pub errors: Vec<CsvRowError>,
    /// Detalle de cada producto creado o actualizado.
    pub products: Vec<CatalogChange>,
}
