//! Lectura de la configuración guardada en `Config.themeColors`.
//!
//! La versión React persiste todo `appSettings` como JSON dentro de la columna
//! `Config.themeColors` y lo normaliza en cada lectura (`parseAppSettings` de
//! `electron/main.ts` sobre `normalizeAppSettings` de
//! `src/types/appSettings.ts`). Aquí se expone solo el subconjunto que necesita
//! el dominio de ventas, tolerando JSON inválido o incompleto con los mismos
//! valores por defecto.

use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value};

use crate::error::Result;

/// Fila de `Config` que usa la aplicación para las preferencias (`main-branch`).
const FIND_MAIN_CONFIG_SQL: &str =
    "SELECT id, themeColors FROM Config WHERE branchId = 'main-branch'";
const FIND_ANY_CONFIG_SQL: &str =
    "SELECT id, themeColors FROM Config ORDER BY updatedAt DESC LIMIT 1";
const UPDATE_COLORS_SQL: &str = "UPDATE Config SET themeColors = ?1, updatedAt = ?2 WHERE id = ?3";

/// Valores por defecto de `DEFAULT_APP_SETTINGS` que afectan a la venta.
pub const DEFAULT_INVENTORY_ENABLED: bool = true;
pub const DEFAULT_NEXT_FOLIO: i64 = 1;

/// Subconjunto de `appSettings` que necesita el registro de ventas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AppSettingsLite {
    /// `inventoryEnabled`: si es falso, la venta no mueve existencias.
    pub inventory_enabled: bool,
    /// `nextFolio`: folio que usará la siguiente venta.
    pub next_folio: i64,
}

impl Default for AppSettingsLite {
    fn default() -> Self {
        Self {
            inventory_enabled: DEFAULT_INVENTORY_ENABLED,
            next_folio: DEFAULT_NEXT_FOLIO,
        }
    }
}

/// Lee `appSettings` desde `Config.themeColors`.
///
/// Se usa la fila de `main-branch` (la que escribe la versión React); si no
/// existe, se toma la fila más reciente. Sin filas o con JSON inválido se
/// devuelven los valores por defecto, igual que `parseAppSettings`.
pub fn read_app_settings(connection: &Connection) -> Result<AppSettingsLite> {
    Ok(load_config_row(connection)?
        .map(|row| AppSettingsLite::from_json(&row.value))
        .unwrap_or_default())
}

/// Fija `nextFolio` después de registrar una venta, conservando el resto del JSON.
///
/// `process-sale` reescribe `themeColors` con `sale.folio + 1`; aquí se mezcla
/// sobre el JSON original para no perder ajustes que este lector no conoce.
/// Devuelve `Ok(false)` cuando no hay fila de configuración que actualizar.
pub fn write_next_folio(connection: &Connection, next_folio: i64) -> Result<bool> {
    let Some(mut row) = load_config_row(connection)? else {
        return Ok(false);
    };

    let mut object = match row.value {
        Value::Object(object) => object,
        _ => Map::new(),
    };
    object.insert("nextFolio".to_string(), Value::from(next_folio.max(1)));
    row.value = Value::Object(object);

    let encoded = row.value.to_string();
    connection.execute(
        UPDATE_COLORS_SQL,
        params![encoded, crate::datetime::now_ms(), row.id],
    )?;
    Ok(true)
}

impl AppSettingsLite {
    /// Normaliza un `appSettings` ya deserializado.
    ///
    /// Solo acepta los tipos que acepta `normalizeAppSettings`: un
    /// `inventoryEnabled` que no sea booleano y un `nextFolio` que no sea
    /// número vuelven al valor por defecto.
    pub fn from_json(raw: &Value) -> Self {
        let defaults = Self::default();
        let Some(object) = raw.as_object() else {
            return defaults;
        };

        Self {
            inventory_enabled: object
                .get("inventoryEnabled")
                .and_then(Value::as_bool)
                .unwrap_or(defaults.inventory_enabled),
            next_folio: object
                .get("nextFolio")
                .and_then(Value::as_f64)
                .filter(|value| value.is_finite())
                .map(|value| (value.floor() as i64).max(1))
                .unwrap_or(defaults.next_folio),
        }
    }
}

/// Fila de configuración con su JSON ya deserializado.
struct ConfigRow {
    id: String,
    value: Value,
}

/// Busca la fila de configuración y deserializa `themeColors`.
///
/// Un JSON inválido no es un error: se devuelve un objeto vacío para que los
/// llamadores apliquen los valores por defecto (paridad con
/// `parseAppSettings`, que registra el fallo y sigue con los defaults).
fn load_config_row(connection: &Connection) -> Result<Option<ConfigRow>> {
    let found: Option<(String, String)> = connection
        .query_row(FIND_MAIN_CONFIG_SQL, [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .optional()?;
    let found = match found {
        Some(found) => Some(found),
        None => connection
            .query_row(FIND_ANY_CONFIG_SQL, [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .optional()?,
    };

    Ok(found.map(|(id, theme_colors)| ConfigRow {
        id,
        value: serde_json::from_str(&theme_colors).unwrap_or(Value::Null),
    }))
}
