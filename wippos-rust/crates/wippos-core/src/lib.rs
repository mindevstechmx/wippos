//! Dominio, reglas de negocio y acceso a datos de WipPos.

use std::path::Path;

use rusqlite::Connection;

pub fn open_database(path: impl AsRef<Path>) -> rusqlite::Result<Connection> {
    let connection = Connection::open(path)?;
    connection.pragma_update(None, "journal_mode", "WAL")?;
    connection.pragma_update(None, "foreign_keys", "ON")?;
    Ok(connection)
}
