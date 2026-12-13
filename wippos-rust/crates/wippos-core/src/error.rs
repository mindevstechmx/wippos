use thiserror::Error;

/// Errores del núcleo de WipPos.
#[derive(Debug, Error)]
pub enum CoreError {
    /// Fallo al ejecutar una sentencia SQLite.
    #[error("error de base de datos: {0}")]
    Sqlite(#[from] rusqlite::Error),
    /// La base no coincide con el esquema que conoce esta compilación.
    #[error("error de migración: {0}")]
    Migration(String),
    /// Datos de entrada inválidos (validaciones de negocio).
    #[error("dato inválido: {0}")]
    Validation(String),
    /// El registro solicitado no existe.
    #[error("registro no encontrado: {0}")]
    NotFound(String),
}

/// Resultado con el error de dominio de WipPos.
pub type Result<T> = std::result::Result<T, CoreError>;
