//! Utilidades de texto y CSV compartidas por exportadores e importadores.
//!
//! Cada función replica el comportamiento equivalente de
//! `wippos-react/electron/main.ts` (`decode`/`TextDecoder`, `detectCsvDelimiter`,
//! `parseCsvRecords`, `cleanTextCell`, `parseStockQuantityCell`,
//! `parseBooleanCell`, `skuExcelWarning` y `escape`).

use std::borrow::Cow;
use std::str::FromStr;

use rust_decimal::Decimal;
use rust_decimal::prelude::FromPrimitive;
use unicode_normalization::UnicodeNormalization;

/// Fila del archivo con la línea (1-based) donde empieza.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CsvRecord {
    pub(crate) line: usize,
    pub(crate) values: Vec<String>,
}

/// Decodifica el archivo como UTF-8 estricto y cae a Windows-1252 si falla.
///
/// Equivale al `new TextDecoder('utf-8', { fatal: true })` con respaldo
/// `latin1` de la versión React: en los navegadores `latin1` es en realidad
/// Windows-1252. El BOM inicial se descarta.
pub(crate) fn decode(bytes: &[u8]) -> String {
    let decoded: Cow<'_, str> = match std::str::from_utf8(bytes) {
        Ok(text) => Cow::Borrowed(text),
        Err(_) => encoding_rs::WINDOWS_1252.decode(bytes).0,
    };
    decoded
        .strip_prefix('\u{feff}')
        .unwrap_or(decoded.as_ref())
        .to_string()
}

/// Elige `;` cuando la primera línea tiene más puntos y comas que comas.
pub(crate) fn detect_delimiter(text: &str) -> char {
    let first_line = text.split('\n').next().unwrap_or("");
    let semicolons = first_line.matches(';').count();
    let commas = first_line.matches(',').count();
    if semicolons > commas { ';' } else { ',' }
}

/// Parser de CSV con el mismo comportamiento que `parseCsvRecords` de React.
///
/// Soporta campos entre comillas con delimitadores y saltos de línea, comillas
/// escapadas (`""`), descarta los `\r` fuera de comillas, recorta cada celda y
/// omite las filas cuyas celdas quedan vacías.
pub(crate) fn parse_records(text: &str, delimiter: char) -> Vec<CsvRecord> {
    let mut records = Vec::new();
    let mut values: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut line = 1usize;
    let mut record_start = 1usize;
    let mut chars = text.chars().peekable();

    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    current.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                if ch == '\n' {
                    line += 1;
                }
                current.push(ch);
            }
            continue;
        }

        match ch {
            '"' => in_quotes = true,
            '\r' => {}
            '\n' => {
                commit_record(&mut records, &mut values, &mut current, record_start);
                line += 1;
                record_start = line;
            }
            _ if ch == delimiter => values.push(std::mem::take(&mut current)),
            _ => current.push(ch),
        }
    }

    if !current.is_empty() || !values.is_empty() {
        commit_record(&mut records, &mut values, &mut current, record_start);
    }

    records
}

/// Cierra la fila en curso si tiene al menos una celda con contenido.
fn commit_record(
    records: &mut Vec<CsvRecord>,
    values: &mut Vec<String>,
    current: &mut String,
    line: usize,
) {
    values.push(std::mem::take(current));
    if values.iter().any(|value| !value.trim().is_empty()) {
        records.push(CsvRecord {
            line,
            values: values
                .iter()
                .map(|value| value.trim().to_string())
                .collect(),
        });
    }
    values.clear();
}

/// Normaliza una celda de texto: NFC, sin caracteres de control y recortada.
pub(crate) fn clean_text(value: Option<&str>) -> String {
    let Some(value) = value else {
        return String::new();
    };
    value
        .nfc()
        .filter(|ch| !is_control(*ch))
        .collect::<String>()
        .trim()
        .to_string()
}

/// Caracteres de control que elimina `cleanTextCell` (conserva tab, LF y CR).
fn is_control(ch: char) -> bool {
    matches!(ch, '\u{0}'..='\u{8}' | '\u{b}' | '\u{c}' | '\u{e}'..='\u{1f}' | '\u{7f}')
}

/// Convierte una celda numérica tolerante (estilo Excel es-MX) en `Decimal`.
///
/// Acepta `12,5`, `1.234,56`, `1,234`, espacios, NBSP y `$`, igual que
/// `parseStockQuantityCell`. Devuelve `None` cuando la celda no es un número.
pub(crate) fn parse_quantity(value: Option<&str>) -> Option<Decimal> {
    let value = value?;
    let cleaned: String = value
        .chars()
        .filter(|ch| !matches!(ch, '$' | '\u{a0}' | '\u{feff}') && !ch.is_whitespace())
        .collect();
    if cleaned.is_empty() {
        return None;
    }
    parse_number(&normalize_separators(&cleaned))
}

/// Reescribe los separadores decimales/de miles al formato que entiende Rust.
fn normalize_separators(value: &str) -> String {
    let has_comma = value.contains(',');
    let has_dot = value.contains('.');

    if has_comma && has_dot {
        return if value.rfind(',') > value.rfind('.') {
            value.replace('.', "").replace(',', ".")
        } else {
            value.replace(',', "")
        };
    }

    if has_comma {
        let parts: Vec<&str> = value.split(',').collect();
        if parts.len() == 2 && is_plain_integer(parts[0]) && parts[1].len() != 3 {
            return format!("{}.{}", parts[0], parts[1]);
        }
        return value.replace(',', "");
    }

    if value.matches('.').count() > 1 {
        return value.replace('.', "");
    }

    value.to_string()
}

/// Interpreta celdas de sí/no como la versión React (`parseBooleanCell`).
pub(crate) fn parse_boolean(value: Option<&str>, fallback: bool) -> bool {
    let normalized = clean_text(value).to_lowercase();
    if normalized.is_empty() {
        return fallback;
    }
    matches!(
        normalized.as_str(),
        "1" | "true" | "si" | "sí" | "verdadero" | "activo" | "activa"
    )
}

/// Indica si el SKU parece una notación científica generada por Excel.
pub(crate) fn looks_scientific(sku: &str) -> bool {
    let trimmed = sku.trim();
    let body = strip_sign(trimmed);
    let Some(index) = body.find(['e', 'E']) else {
        return false;
    };
    let (mantissa, exponent) = body.split_at(index);
    if !is_signed_digits(&exponent[1..]) {
        return false;
    }

    let mut parts = mantissa.splitn(2, '.');
    let integer = parts.next().unwrap_or("");
    if integer.is_empty() || !integer.chars().all(|ch| ch.is_ascii_digit()) {
        return false;
    }
    match parts.next() {
        Some(fraction) => !fraction.is_empty() && fraction.chars().all(|ch| ch.is_ascii_digit()),
        None => true,
    }
}

/// Aviso para SKUs que Excel pudo haber convertido a número.
pub(crate) fn excel_warning(sku: &str) -> &'static str {
    let trimmed = sku.trim();
    let lost_leading_zeros = trimmed.len() >= 12 && trimmed.chars().all(|ch| ch.is_ascii_digit());
    if looks_scientific(sku) || lost_leading_zeros {
        " Si el SKU original tenía ceros a la izquierda o es un código largo, \
         Excel pudo haberlo convertido a número: formatea la columna sku como texto."
    } else {
        ""
    }
}

/// Escapa una celda y neutraliza fórmulas (`=`, `+`, `-`, `@`, tab o CR).
///
/// Igual que `escape` en React: antepone un apóstrofo cuando la celda puede
/// interpretarse como fórmula y entrecomilla si contiene coma, comilla o salto.
pub(crate) fn escape_cell(value: &str) -> String {
    let mut text = value.to_string();
    if text.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        text.insert(0, '\'');
    }
    if text.contains(',') || text.contains('"') || text.contains('\n') {
        format!("\"{}\"", text.replace('"', "\"\""))
    } else {
        text
    }
}

/// Convierte texto ya normalizado en `Decimal`, con respaldo `f64`.
fn parse_number(value: &str) -> Option<Decimal> {
    if let Ok(decimal) = Decimal::from_str(value) {
        return Some(decimal);
    }
    let parsed: f64 = value.parse().ok()?;
    if !parsed.is_finite() {
        return None;
    }
    Decimal::from_f64(parsed)
}

/// `^[+-]?\d*$`: signo opcional y solo dígitos (admite cadena vacía).
fn is_plain_integer(value: &str) -> bool {
    strip_sign(value).chars().all(|ch| ch.is_ascii_digit())
}

/// `^[+-]?\d+$`: signo opcional y al menos un dígito.
fn is_signed_digits(value: &str) -> bool {
    let digits = strip_sign(value);
    !digits.is_empty() && digits.chars().all(|ch| ch.is_ascii_digit())
}

/// Quita un signo `+` o `-` inicial, si lo hay.
fn strip_sign(value: &str) -> &str {
    value
        .strip_prefix('+')
        .or_else(|| value.strip_prefix('-'))
        .unwrap_or(value)
}
