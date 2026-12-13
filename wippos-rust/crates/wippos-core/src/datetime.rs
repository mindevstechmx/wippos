use std::time::{SystemTime, UNIX_EPOCH};

/// Instante actual en milisegundos desde la época Unix (UTC).
///
/// Es el mismo formato que escribe el cliente Prisma en las columnas
/// `DATETIME` del esquema actual.
pub fn now_ms() -> i64 {
    match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(elapsed) => elapsed.as_millis() as i64,
        Err(_) => 0,
    }
}
