use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use crate::datetime::now_ms;
use crate::error::{CoreError, Result};
use crate::models::category::{Category, slugify};

const DEFAULT_COLOR: &str = "#3b82f6";

const LIST_SQL: &str = "SELECT * FROM Category ORDER BY name ASC";
const FIND_SQL: &str = "SELECT * FROM Category WHERE id = ?1";
const FIND_BY_NAME_SQL: &str = "SELECT * FROM Category WHERE name = ?1";
const COUNT_BY_NAME_SQL: &str = "SELECT COUNT(*) FROM Category WHERE name = ?1";
const COUNT_BY_SLUG_SQL: &str = "SELECT COUNT(*) FROM Category WHERE slug = ?1";
const INSERT_SQL: &str = "INSERT INTO Category (id, name, slug, color, active, createdAt, updatedAt) \
                          VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)";

/// Datos para crear una categoría.
#[derive(Debug, Clone)]
pub struct NewCategory {
    pub name: String,
    pub color: Option<String>,
    pub active: Option<bool>,
}

impl NewCategory {
    /// Crea los datos mínimos; color y estado usan los valores por defecto.
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            color: None,
            active: None,
        }
    }
}

/// Acceso a la tabla `Category`.
pub struct CategoryRepository<'a> {
    connection: &'a Connection,
}

impl<'a> CategoryRepository<'a> {
    pub fn new(connection: &'a Connection) -> Self {
        Self { connection }
    }

    /// Lista las categorías ordenadas por nombre, como la versión React.
    pub fn list(&self) -> Result<Vec<Category>> {
        let mut statement = self.connection.prepare(LIST_SQL)?;
        let rows = statement.query_map([], Category::from_row)?;
        let mut categories = Vec::new();
        for row in rows {
            categories.push(row?);
        }
        Ok(categories)
    }

    /// Busca una categoría por id.
    pub fn find_by_id(&self, id: &str) -> Result<Option<Category>> {
        let result = self
            .connection
            .query_row(FIND_SQL, params![id], Category::from_row);
        let category = result.optional()?;
        Ok(category)
    }

    /// Busca una categoría por nombre exacto (el nombre es único en la base).
    ///
    /// Es la búsqueda que usa la importación de catálogo (`ensureCategoryByName`
    /// en la versión React) antes de crear una categoría.
    pub fn find_by_name(&self, name: &str) -> Result<Option<Category>> {
        let result = self
            .connection
            .query_row(FIND_BY_NAME_SQL, params![name], Category::from_row);
        let category = result.optional()?;
        Ok(category)
    }

    /// Crea una categoría replicando las validaciones de `upsert-category`.
    ///
    /// El nombre se recorta y es obligatorio; el slug se deriva del nombre y,
    /// si ya existe, se le agrega el instante actual como sufijo.
    pub fn create(&self, input: &NewCategory) -> Result<Category> {
        let name = input.name.trim();
        if name.is_empty() {
            return Err(CoreError::Validation(
                "El nombre de la categoría es obligatorio.".to_string(),
            ));
        }
        if self.exists(COUNT_BY_NAME_SQL, name)? {
            return Err(CoreError::Validation(
                "Ya existe una categoría con ese nombre.".to_string(),
            ));
        }

        let base_slug = slugify(name);
        if base_slug.is_empty() {
            return Err(CoreError::Validation(
                "Nombre de categoría inválido.".to_string(),
            ));
        }

        let slug = if self.exists(COUNT_BY_SLUG_SQL, &base_slug)? {
            format!("{base_slug}-{}", now_ms())
        } else {
            base_slug
        };

        let id = Uuid::new_v4().to_string();
        let now = now_ms();
        let color = input
            .color
            .clone()
            .unwrap_or_else(|| DEFAULT_COLOR.to_string());
        let active = input.active.unwrap_or(true);

        self.connection.execute(
            INSERT_SQL,
            params![&id, name, &slug, &color, active, now, now],
        )?;

        let created = self
            .find_by_id(&id)?
            .ok_or_else(|| CoreError::NotFound(format!("categoría {id}")))?;
        Ok(created)
    }

    fn exists(&self, sql: &str, value: &str) -> Result<bool> {
        let count: i64 = self
            .connection
            .query_row(sql, params![value], |row| row.get(0))?;
        Ok(count > 0)
    }
}
