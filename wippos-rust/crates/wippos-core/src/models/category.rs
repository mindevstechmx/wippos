use rusqlite::Row;

/// Categoría de productos (tabla `Category`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Category {
    pub id: String,
    pub name: String,
    pub slug: String,
    pub color: String,
    pub active: bool,
    /// Milisegundos desde la época Unix.
    pub created_at: i64,
    /// Milisegundos desde la época Unix.
    pub updated_at: i64,
}

impl Category {
    /// Mapea una fila con las columnas de `Category`.
    pub fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get("id")?,
            name: row.get("name")?,
            slug: row.get("slug")?,
            color: row.get("color")?,
            active: row.get("active")?,
            created_at: row.get("createdAt")?,
            updated_at: row.get("updatedAt")?,
        })
    }
}

/// Réplica de `slugify` de `wippos-react/electron/main.ts`.
///
/// Pasa a minúsculas, quita acentos del español, cambia cualquier otro
/// carácter por `-` y recorta los guiones de los extremos.
pub fn slugify(value: &str) -> String {
    let mut slug = String::with_capacity(value.len());
    let mut pending_dash = false;

    for raw in value.trim().chars().flat_map(char::to_lowercase) {
        let mapped = fold_accent(raw);
        if mapped.is_ascii_alphanumeric() {
            if pending_dash && !slug.is_empty() {
                slug.push('-');
            }
            pending_dash = false;
            slug.push(mapped);
        } else {
            pending_dash = true;
        }
    }

    slug
}

/// reduce los caracteres acentuados del español a su letra base.
fn fold_accent(value: char) -> char {
    match value {
        'á' | 'à' | 'ä' | 'â' | 'ã' | 'å' => 'a',
        'é' | 'è' | 'ë' | 'ê' => 'e',
        'í' | 'ì' | 'ï' | 'î' => 'i',
        'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
        'ú' | 'ù' | 'ü' | 'û' => 'u',
        'ñ' => 'n',
        'ç' => 'c',
        other => other,
    }
}
