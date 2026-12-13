//! Pantalla de catálogo: productos, categorías y ajuste de inventario.

mod bulk;
mod dialogs;

use std::cmp::Ordering;
use std::time::Duration;

use eframe::egui::{
    self, Align, Align2, CornerRadius, FontId, Frame, Grid, Label, Layout, Margin, RichText,
    ScrollArea, Sense, Stroke, TextEdit, Ui, Vec2,
};
use rust_decimal::Decimal;
use wippos_core::{Category, Product, ProductWithCategory};

use crate::db::{CatalogSnapshot, DbClient, DbCommand, DbReply};
use crate::theme::{
    ACCENT, EMERALD_BG, EMERALD_FG, ROSE_BG, ROSE_FG, SLATE_100, SLATE_400, SLATE_500, SLATE_600,
    SLATE_700, SLATE_800, WHITE, badge, card, category_color, primary_button, secondary_button,
    tab_button,
};
use bulk::{BulkEffect, BulkModal};
use dialogs::{CategoryForm, Dialog, DialogOutcome, ProductForm, StockForm, Submission};

const PAGE_SIZE: usize = 50;
/// Umbral de "stock bajo" que usa la versión React (verde si es mayor a 10).
const LOW_STOCK_LIMIT: i32 = 10;
const TOAST_SECONDS: f64 = 4.0;

/// Estado completo de la pantalla de catálogo.
pub struct CatalogState {
    search: String,
    tab: CatalogTab,
    products: Vec<ProductWithCategory>,
    categories: Vec<Category>,
    sort: ProductSort,
    page: usize,
    dialog: Option<Dialog>,
    bulk: Option<BulkModal>,
    pending: Option<Pending>,
    busy: bool,
    loaded: bool,
    error: Option<String>,
    toast: Option<Toast>,
}

impl Default for CatalogState {
    fn default() -> Self {
        Self {
            search: String::new(),
            tab: CatalogTab::Products,
            products: Vec::new(),
            categories: Vec::new(),
            sort: ProductSort::default(),
            page: 0,
            dialog: None,
            bulk: None,
            pending: None,
            busy: false,
            loaded: false,
            error: None,
            toast: None,
        }
    }
}

impl CatalogState {
    /// Pide al hilo de datos una recarga completa del catálogo.
    pub fn request_load(&mut self, db: &mut DbClient) {
        if db.send(DbCommand::LoadCatalog) {
            self.busy = true;
            self.pending = Some(Pending::Load);
            self.error = None;
        } else {
            self.error = Some(CONNECTION_ERROR.to_string());
        }
    }

    /// Procesa una respuesta del hilo de datos.
    pub fn handle_reply(&mut self, reply: DbReply, now: f64) {
        let pending = self.pending.take();
        self.busy = false;

        match reply {
            DbReply::Loaded(snapshot) => {
                self.apply_snapshot(*snapshot);
                self.loaded = true;
                self.error = None;
            }
            DbReply::Saved { snapshot, message } => {
                self.apply_snapshot(*snapshot);
                self.loaded = true;
                // Solo cierra el diálogo si sigue siendo el que originó el guardado.
                if dialog_matches(pending, self.dialog.as_ref()) {
                    self.dialog = None;
                }
                self.toast = Some(Toast {
                    message,
                    until: now + TOAST_SECONDS,
                    success: true,
                });
            }
            DbReply::Failed(message) => {
                if self.bulk.as_ref().is_some_and(|bulk| bulk.is_busy()) {
                    if let Some(bulk) = &mut self.bulk {
                        bulk.fail(message);
                    }
                } else if dialog_matches(pending, self.dialog.as_ref()) {
                    if let Some(dialog) = &mut self.dialog {
                        dialog.set_error(message);
                    }
                } else {
                    self.error = Some(message);
                }
            }
            DbReply::Exported { bytes } => {
                if let Some(bulk) = &mut self.bulk {
                    bulk.finish_export(bytes);
                }
            }
            DbReply::StockImported { snapshot, summary } => {
                self.apply_snapshot(*snapshot);
                self.loaded = true;
                self.error = None;
                if let Some(bulk) = &mut self.bulk {
                    bulk.finish_stock_import(*summary);
                }
            }
            DbReply::CatalogImported { snapshot, summary } => {
                self.apply_snapshot(*snapshot);
                self.loaded = true;
                self.error = None;
                if let Some(bulk) = &mut self.bulk {
                    bulk.finish_catalog_import(*summary);
                }
            }
        }
    }

    /// Dibuja la pantalla completa.
    pub fn show(&mut self, ui: &mut Ui, db: &mut DbClient) {
        let mut action = None;

        ScrollArea::vertical()
            .id_salt("catalogo_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                ui.add_space(4.0);
                self.header(ui, &mut action);
                ui.add_space(10.0);
                self.feedback(ui);
                self.tab_bar(ui, &mut action);
                ui.add_space(10.0);
                match self.tab {
                    CatalogTab::Products => self.products_tab(ui, &mut action),
                    CatalogTab::Categories => self.categories_tab(ui),
                }
                ui.add_space(24.0);
            });

        if let Some(dialog) = self.dialog.take() {
            let (dialog, outcome) = dialogs::show(ui.ctx(), dialog, &self.categories, self.busy);
            match outcome {
                DialogOutcome::Keep => self.dialog = Some(dialog),
                DialogOutcome::Close => {}
                DialogOutcome::Submit => self.submit(dialog, db),
            }
        }

        let bulk_effect = match self.bulk.as_mut() {
            Some(bulk) => bulk.show(ui.ctx(), &self.categories),
            None => BulkEffect::None,
        };
        self.apply_bulk(bulk_effect, db);

        if let Some(action) = action {
            self.apply(action, db);
        }
    }

    /// Traduce la acción del modal de inventario masivo en comandos del hilo de datos.
    fn apply_bulk(&mut self, effect: BulkEffect, db: &mut DbClient) {
        match effect {
            BulkEffect::None => {}
            BulkEffect::Close => self.bulk = None,
            BulkEffect::Export { mode, category_ids } => {
                let command = match mode {
                    bulk::BulkMode::Stock => DbCommand::ExportStockCsv { category_ids },
                    bulk::BulkMode::Catalog => DbCommand::ExportCatalogCsv,
                };
                if db.send(command) {
                    self.busy = true;
                    if let Some(bulk) = &mut self.bulk {
                        bulk.begin_export();
                    }
                } else if let Some(bulk) = &mut self.bulk {
                    bulk.fail(CONNECTION_ERROR);
                }
            }
            BulkEffect::Import { mode, bytes } => {
                let command = match mode {
                    bulk::BulkMode::Stock => DbCommand::ImportStockCsv { bytes },
                    bulk::BulkMode::Catalog => DbCommand::ImportCatalogCsv { bytes },
                };
                if db.send(command) {
                    self.busy = true;
                    if let Some(bulk) = &mut self.bulk {
                        bulk.begin_import();
                    }
                } else if let Some(bulk) = &mut self.bulk {
                    bulk.fail(CONNECTION_ERROR);
                }
            }
        }
    }

    fn apply(&mut self, action: Action, db: &mut DbClient) {
        match action {
            Action::SetTab(tab) => {
                self.tab = tab;
                self.page = 0;
            }
            Action::Reload => self.request_load(db),
            Action::NewProduct => {
                self.dialog = Some(Dialog::Product(Box::new(ProductForm::create())));
            }
            Action::NewCategory => self.dialog = Some(Dialog::Category(CategoryForm::new())),
            Action::BulkInventory => self.bulk = Some(BulkModal::new()),
            Action::Edit(id) => {
                let product = self.product_by_id(&id);
                if let Some(product) = product {
                    self.dialog = Some(Dialog::Product(Box::new(ProductForm::edit(&product))));
                }
            }
            Action::AdjustStock(id) => {
                let product = self.product_by_id(&id);
                if let Some(product) = product {
                    self.dialog = Some(Dialog::Stock(StockForm::new(&product)));
                }
            }
            Action::Sort(key) => {
                self.sort = if self.sort.key == key {
                    ProductSort {
                        key,
                        direction: self.sort.direction.toggled(),
                    }
                } else {
                    ProductSort {
                        key,
                        direction: SortDirection::Ascending,
                    }
                };
                self.page = 0;
            }
            Action::Page(page) => self.page = page,
        }
    }

    fn product_by_id(&self, id: &str) -> Option<Product> {
        self.products
            .iter()
            .find(|entry| entry.product.id == id)
            .map(|entry| entry.product.clone())
    }

    fn submit(&mut self, mut dialog: Dialog, db: &mut DbClient) {
        let pending = match &dialog {
            Dialog::Product(_) => Pending::Product,
            Dialog::Stock(_) => Pending::Stock,
            Dialog::Category(_) => Pending::Category,
        };

        match dialog.submit() {
            Submission::Command(command) => {
                if db.send(command) {
                    self.busy = true;
                    self.pending = Some(pending);
                    self.dialog = Some(dialog);
                } else {
                    dialog.set_error(CONNECTION_ERROR);
                    self.dialog = Some(dialog);
                }
            }
            Submission::Invalid(message) => {
                dialog.set_error(message);
                self.dialog = Some(dialog);
            }
        }
    }

    fn apply_snapshot(&mut self, snapshot: CatalogSnapshot) {
        self.products = snapshot.products;
        self.categories = snapshot.categories;
        self.clamp_page();
    }

    fn clamp_page(&mut self) {
        let total = visible_products(&self.products, &self.search, self.sort).len();
        let pages = total.div_ceil(PAGE_SIZE).max(1);
        self.page = self.page.min(pages - 1);
    }

    fn header(&mut self, ui: &mut Ui, action: &mut Option<Action>) {
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(
                    RichText::new("Catálogo")
                        .size(28.0)
                        .strong()
                        .color(SLATE_800),
                );
                ui.label(
                    RichText::new("Organiza productos y categorías del inventario.")
                        .color(SLATE_500),
                );
            });
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                let (label, next) = if self.tab == CatalogTab::Products {
                    ("Nuevo producto", Action::NewProduct)
                } else {
                    ("Nueva categoría", Action::NewCategory)
                };
                if ui.add(primary_button(label)).clicked() {
                    *action = Some(next);
                }
                if ui
                    .add_enabled(!self.busy, secondary_button("Actualizar inventario"))
                    .clicked()
                {
                    *action = Some(Action::BulkInventory);
                }
                if ui
                    .add_enabled(!self.busy, secondary_button("Actualizar"))
                    .clicked()
                {
                    *action = Some(Action::Reload);
                }
            });
        });
    }

    fn feedback(&mut self, ui: &mut Ui) {
        let now = ui.input(|input| input.time);
        if self.toast.as_ref().is_some_and(|toast| now >= toast.until) {
            self.toast = None;
        } else if self.toast.is_some() {
            ui.ctx().request_repaint_after(Duration::from_millis(250));
        }

        if let Some(message) = self.error.clone() {
            let mut dismiss = false;
            Frame::new()
                .fill(ROSE_BG)
                .stroke(Stroke::new(1.0, ROSE_FG.gamma_multiply(0.35)))
                .corner_radius(8)
                .inner_margin(Margin::symmetric(12, 8))
                .show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.label(RichText::new(message).color(ROSE_FG).strong());
                        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                            if ui
                                .add(
                                    egui::Button::new(RichText::new("Cerrar").color(ROSE_FG))
                                        .frame(false),
                                )
                                .clicked()
                            {
                                dismiss = true;
                            }
                        });
                    });
                });
            if dismiss {
                self.error = None;
            }
            ui.add_space(8.0);
        }

        if let Some(toast) = &self.toast {
            let message = toast.message.clone();
            let (background, foreground) = if toast.success {
                (EMERALD_BG, EMERALD_FG)
            } else {
                (ROSE_BG, ROSE_FG)
            };
            Frame::new()
                .fill(background)
                .stroke(Stroke::new(1.0, foreground.gamma_multiply(0.35)))
                .corner_radius(8)
                .inner_margin(Margin::symmetric(12, 8))
                .show(ui, |ui| {
                    ui.label(RichText::new(message).color(foreground).strong());
                });
            ui.add_space(8.0);
        }
    }

    fn tab_bar(&mut self, ui: &mut Ui, action: &mut Option<Action>) {
        card().show(ui, |ui| {
            ui.horizontal(|ui| {
                if ui
                    .add(tab_button("Productos", self.tab == CatalogTab::Products))
                    .clicked()
                {
                    *action = Some(Action::SetTab(CatalogTab::Products));
                }
                if ui
                    .add(tab_button("Categorías", self.tab == CatalogTab::Categories))
                    .clicked()
                {
                    *action = Some(Action::SetTab(CatalogTab::Categories));
                }
                if self.busy {
                    ui.spinner();
                }
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    ui.label(
                        RichText::new(product_count_label(self.products.len())).color(SLATE_500),
                    );
                });
            });
        });
    }

    fn products_tab(&mut self, ui: &mut Ui, action: &mut Option<Action>) {
        card().show(ui, |ui| {
            ui.add(
                TextEdit::singleline(&mut self.search)
                    .hint_text("Buscar por nombre, SKU o categoría...")
                    .desired_width(f32::INFINITY)
                    .margin(Margin::symmetric(12, 9))
                    .font(FontId::proportional(16.0))
                    .text_color(SLATE_700),
            );
        });
        ui.add_space(10.0);
        self.products_table(ui, action);
    }

    fn products_table(&mut self, ui: &mut Ui, action: &mut Option<Action>) {
        let entries = visible_products(&self.products, &self.search, self.sort);
        let total = entries.len();
        let pages = total.div_ceil(PAGE_SIZE).max(1);
        let page = self.page.min(pages - 1);
        let start = page * PAGE_SIZE;
        let end = (start + PAGE_SIZE).min(total);
        let page_entries = entries.get(start..end).unwrap_or(&[]);

        card().show(ui, |ui| {
            Grid::new("tabla_productos")
                .num_columns(6)
                .striped(true)
                .spacing(Vec2::new(14.0, 9.0))
                .min_col_width(70.0)
                .show(ui, |ui| {
                    if sort_header(ui, "SKU", ProductSortKey::Sku, self.sort) {
                        *action = Some(Action::Sort(ProductSortKey::Sku));
                    }
                    if sort_header(ui, "Producto", ProductSortKey::Name, self.sort) {
                        *action = Some(Action::Sort(ProductSortKey::Name));
                    }
                    if sort_header(ui, "Categoría", ProductSortKey::Category, self.sort) {
                        *action = Some(Action::Sort(ProductSortKey::Category));
                    }
                    if sort_header(ui, "Precio venta", ProductSortKey::SalePrice, self.sort) {
                        *action = Some(Action::Sort(ProductSortKey::SalePrice));
                    }
                    if sort_header(ui, "Stock", ProductSortKey::Stock, self.sort) {
                        *action = Some(Action::Sort(ProductSortKey::Stock));
                    }
                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                        ui.label(
                            RichText::new("Acciones")
                                .size(13.0)
                                .strong()
                                .color(SLATE_500),
                        );
                    });
                    ui.end_row();

                    if page_entries.is_empty() {
                        let message = if self.loaded {
                            "No se encontraron productos."
                        } else if self.error.is_some() {
                            "No se pudo cargar el catálogo."
                        } else {
                            "Cargando catálogo..."
                        };
                        ui.label(RichText::new(message).color(SLATE_500));
                        for _ in 1..6 {
                            ui.label("");
                        }
                        ui.end_row();
                    } else {
                        for entry in page_entries {
                            let product = &entry.product;
                            ui.label(
                                RichText::new(&product.sku)
                                    .monospace()
                                    .size(13.0)
                                    .color(SLATE_400),
                            );

                            ui.horizontal(|ui| {
                                product_icon(ui);
                                ui.add(
                                    Label::new(
                                        RichText::new(&product.name).strong().color(SLATE_800),
                                    )
                                    .truncate(),
                                );
                            });

                            match &entry.category {
                                Some(category) => category_chip(ui, category),
                                None => {
                                    ui.label(
                                        RichText::new("Sin categoría").size(13.0).color(SLATE_400),
                                    );
                                }
                            }

                            ui.label(
                                RichText::new(format_money(product.sale_price))
                                    .strong()
                                    .color(SLATE_700),
                            );

                            if product.stock <= Decimal::from(LOW_STOCK_LIMIT) {
                                badge(ui, format_quantity(product.stock), ROSE_BG, ROSE_FG);
                            } else {
                                badge(ui, format_quantity(product.stock), EMERALD_BG, EMERALD_FG);
                            }

                            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                if ui.small_button("Ajustar stock").clicked() {
                                    *action = Some(Action::AdjustStock(product.id.clone()));
                                }
                                if ui.small_button("Editar").clicked() {
                                    *action = Some(Action::Edit(product.id.clone()));
                                }
                            });
                            ui.end_row();
                        }
                    }
                });

            if self.loaded {
                ui.add_space(8.0);
                ui.separator();
                ui.horizontal(|ui| {
                    let label = if pages > 1 {
                        format!("{total} productos - Página {} de {pages}", page + 1)
                    } else {
                        product_count_label(total)
                    };
                    ui.label(RichText::new(label).color(SLATE_500).size(13.0));
                    if pages > 1 {
                        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                            if ui
                                .add_enabled(page + 1 < pages, secondary_button("Siguiente"))
                                .clicked()
                            {
                                *action = Some(Action::Page(page + 1));
                            }
                            if ui
                                .add_enabled(page > 0, secondary_button("Anterior"))
                                .clicked()
                            {
                                *action = Some(Action::Page(page - 1));
                            }
                        });
                    }
                });
            }
        });
    }

    fn categories_tab(&mut self, ui: &mut Ui) {
        card().show(ui, |ui| {
            Grid::new("tabla_categorias")
                .num_columns(3)
                .striped(true)
                .spacing(Vec2::new(24.0, 9.0))
                .min_col_width(120.0)
                .show(ui, |ui| {
                    ui.label(label_header("Categoría"));
                    ui.label(label_header("Productos"));
                    ui.label(label_header("Estado"));
                    ui.end_row();

                    for category in &self.categories {
                        let count = self
                            .products
                            .iter()
                            .filter(|entry| {
                                entry
                                    .category
                                    .as_ref()
                                    .is_some_and(|current| current.id == category.id)
                            })
                            .count();

                        ui.horizontal(|ui| {
                            let (rect, _) =
                                ui.allocate_exact_size(Vec2::splat(14.0), Sense::hover());
                            ui.painter().circle_filled(
                                rect.center(),
                                7.0,
                                category_color(&category.color),
                            );
                            ui.label(RichText::new(&category.name).strong().color(SLATE_800));
                        });
                        ui.label(RichText::new(count.to_string()).color(SLATE_600));
                        if category.active {
                            badge(ui, "Activa", EMERALD_BG, EMERALD_FG);
                        } else {
                            badge(ui, "Inactiva", SLATE_100, SLATE_500);
                        }
                        ui.end_row();
                    }
                });

            if self.categories.is_empty() {
                ui.add_space(16.0);
                ui.vertical_centered(|ui| {
                    ui.label(
                        RichText::new(
                            "No hay categorías todavía. Crea la primera para \
                             organizar tu catálogo.",
                        )
                        .color(SLATE_500),
                    );
                });
                ui.add_space(16.0);
            }
        });
    }
}

enum Action {
    SetTab(CatalogTab),
    Reload,
    NewProduct,
    NewCategory,
    BulkInventory,
    Edit(String),
    AdjustStock(String),
    Sort(ProductSortKey),
    Page(usize),
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Pending {
    Load,
    Product,
    Stock,
    Category,
}

/// Indica si el diálogo abierto corresponde a la operación pendiente.
fn dialog_matches(pending: Option<Pending>, dialog: Option<&Dialog>) -> bool {
    matches!(
        (pending, dialog),
        (Some(Pending::Product), Some(Dialog::Product(_)))
            | (Some(Pending::Stock), Some(Dialog::Stock(_)))
            | (Some(Pending::Category), Some(Dialog::Category(_)))
    )
}

struct Toast {
    message: String,
    until: f64,
    success: bool,
}

const CONNECTION_ERROR: &str = "No hay conexión con la base de datos.";

// ---------------------------------------------------------------------------
// Orden y filtrado
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq)]
enum CatalogTab {
    Products,
    Categories,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ProductSortKey {
    Sku,
    Name,
    Category,
    SalePrice,
    Stock,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum SortDirection {
    Ascending,
    Descending,
}

impl SortDirection {
    fn toggled(self) -> Self {
        match self {
            Self::Ascending => Self::Descending,
            Self::Descending => Self::Ascending,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct ProductSort {
    key: ProductSortKey,
    direction: SortDirection,
}

impl Default for ProductSort {
    fn default() -> Self {
        // La consulta del core ordena por categoría y luego por nombre.
        Self {
            key: ProductSortKey::Category,
            direction: SortDirection::Ascending,
        }
    }
}

/// Filtra por nombre, SKU o categoría sin distinguir mayúsculas ni acentos.
fn filter_products<'a>(
    products: &'a [ProductWithCategory],
    search: &str,
) -> Vec<&'a ProductWithCategory> {
    let needle = normalize(search);
    if needle.is_empty() {
        return products.iter().collect();
    }
    products
        .iter()
        .filter(|entry| {
            normalize(&entry.product.name).contains(&needle)
                || normalize(&entry.product.sku).contains(&needle)
                || entry
                    .category
                    .as_ref()
                    .is_some_and(|category| normalize(&category.name).contains(&needle))
        })
        .collect()
}

/// Aplica filtro y orden; el resultado conserva las referencias al catálogo.
fn visible_products<'a>(
    products: &'a [ProductWithCategory],
    search: &str,
    sort: ProductSort,
) -> Vec<&'a ProductWithCategory> {
    let mut entries = filter_products(products, search);
    entries.sort_by(|left, right| {
        let primary = match sort.key {
            ProductSortKey::Sku => compare_text(&left.product.sku, &right.product.sku),
            ProductSortKey::Name => compare_text(&left.product.name, &right.product.name),
            ProductSortKey::Category => compare_text(category_name(left), category_name(right)),
            ProductSortKey::SalePrice => left.product.sale_price.cmp(&right.product.sale_price),
            ProductSortKey::Stock => left.product.stock.cmp(&right.product.stock),
        };
        let ordering = if primary == Ordering::Equal {
            compare_text(&left.product.name, &right.product.name)
        } else {
            primary
        };
        match sort.direction {
            SortDirection::Ascending => ordering,
            SortDirection::Descending => ordering.reverse(),
        }
    });
    entries
}

fn category_name(entry: &ProductWithCategory) -> &str {
    entry
        .category
        .as_ref()
        .map_or("Sin categoría", |category| category.name.as_str())
}

fn compare_text(left: &str, right: &str) -> Ordering {
    normalize(left).cmp(&normalize(right))
}

/// Pasa a minúsculas y quita acentos para comparar texto en español.
fn normalize(text: &str) -> String {
    text.chars()
        .flat_map(char::to_lowercase)
        .map(fold_accent)
        .collect::<String>()
        .trim()
        .to_string()
}

fn fold_accent(character: char) -> char {
    match character {
        'á' | 'à' | 'ä' | 'â' | 'ã' => 'a',
        'é' | 'è' | 'ë' | 'ê' => 'e',
        'í' | 'ì' | 'ï' | 'î' => 'i',
        'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
        'ú' | 'ù' | 'ü' | 'û' => 'u',
        'ñ' => 'n',
        'ç' => 'c',
        other => other,
    }
}

// ---------------------------------------------------------------------------
// Piezas de interfaz
// ---------------------------------------------------------------------------

fn sort_header(ui: &mut Ui, label: &str, key: ProductSortKey, sort: ProductSort) -> bool {
    let active = sort.key == key;
    let arrow = if active {
        match sort.direction {
            SortDirection::Ascending => "  ▲",
            SortDirection::Descending => "  ▼",
        }
    } else {
        ""
    };
    let color = if active { ACCENT } else { SLATE_500 };
    ui.add(
        egui::Button::new(
            RichText::new(format!("{label}{arrow}"))
                .size(13.0)
                .strong()
                .color(color),
        )
        .frame(false),
    )
    .clicked()
}

fn label_header(text: &str) -> RichText {
    RichText::new(text).size(13.0).strong().color(SLATE_500)
}

fn product_icon(ui: &mut Ui) {
    let (rect, _) = ui.allocate_exact_size(Vec2::splat(26.0), Sense::hover());
    ui.painter()
        .rect_filled(rect, CornerRadius::same(6), SLATE_100);
    ui.painter().text(
        rect.center(),
        Align2::CENTER_CENTER,
        "P",
        FontId::proportional(12.0),
        SLATE_500,
    );
}

fn category_chip(ui: &mut Ui, category: &Category) {
    Frame::new()
        .fill(category_color(&category.color))
        .corner_radius(CornerRadius::same(6))
        .inner_margin(Margin::symmetric(8, 2))
        .show(ui, |ui| {
            ui.add(
                Label::new(
                    RichText::new(&category.name)
                        .color(WHITE)
                        .size(13.0)
                        .strong(),
                )
                .truncate(),
            );
        });
}

fn product_count_label(total: usize) -> String {
    if total == 1 {
        "1 producto".to_string()
    } else {
        format!("{total} productos")
    }
}

fn format_quantity(value: Decimal) -> String {
    value.normalize().to_string()
}

fn format_money(value: Decimal) -> String {
    let rounded = value.round_dp(2).normalize();
    let text = rounded.abs().to_string();
    let text = match text.split_once('.') {
        Some((integer, fraction)) => {
            let mut fraction = fraction.to_string();
            while fraction.len() < 2 {
                fraction.push('0');
            }
            format!("{integer}.{fraction}")
        }
        None => format!("{text}.00"),
    };
    if rounded.is_sign_negative() {
        format!("-${text}")
    } else {
        format!("${text}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wippos_core::Category;

    fn category(id: &str, name: &str) -> Category {
        Category {
            id: id.to_string(),
            name: name.to_string(),
            slug: name.to_lowercase(),
            color: "#3b82f6".to_string(),
            active: true,
            created_at: 0,
            updated_at: 0,
        }
    }

    fn product(
        id: &str,
        sku: &str,
        name: &str,
        sale_price: i64,
        stock: i64,
        category_id: Option<&str>,
    ) -> ProductWithCategory {
        ProductWithCategory {
            product: Product {
                id: id.to_string(),
                sku: sku.to_string(),
                name: name.to_string(),
                category_id: category_id.map(str::to_string),
                purchase_price: Decimal::ZERO,
                sale_price: Decimal::from(sale_price),
                stock: Decimal::from(stock),
                decimal_quantity: false,
                sale_unit: "PIECES".to_string(),
                low_stock_threshold: None,
                is_active: true,
                created_at: 0,
                updated_at: 0,
            },
            category: None,
        }
    }

    fn with_category(mut entry: ProductWithCategory, category: Category) -> ProductWithCategory {
        entry.product.category_id = Some(category.id.clone());
        entry.category = Some(category);
        entry
    }

    fn catalog() -> Vec<ProductWithCategory> {
        vec![
            with_category(
                product("p1", "CAF-001", "Café molido", 120, 4, None),
                category("c1", "Abarrotes"),
            ),
            with_category(
                product("p2", "REF-500", "Refresco cola", 18, 40, None),
                category("c2", "Bebidas"),
            ),
            product("p3", "SIN-01", "Producto suelto", 35, 12, None),
        ]
    }

    #[test]
    fn busqueda_vacia_devuelve_todo() {
        let products = catalog();
        assert_eq!(filter_products(&products, "").len(), 3);
        assert_eq!(filter_products(&products, "   ").len(), 3);
    }

    #[test]
    fn filtra_por_nombre_sin_acentos() {
        let products = catalog();
        let found = filter_products(&products, "cafe");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].product.sku, "CAF-001");
    }

    #[test]
    fn filtra_por_sku_sin_distinguir_mayusculas() {
        let products = catalog();
        let found = filter_products(&products, "ref-5");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].product.name, "Refresco cola");
    }

    #[test]
    fn filtra_por_categoria() {
        let products = catalog();
        let found = filter_products(&products, "bebidas");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].product.id, "p2");
    }

    #[test]
    fn ordena_por_categoria_y_nombre_por_defecto() {
        let products = catalog();
        let visible = visible_products(&products, "", ProductSort::default());
        let names: Vec<&str> = visible
            .iter()
            .map(|entry| entry.product.name.as_str())
            .collect();
        assert_eq!(names, ["Café molido", "Refresco cola", "Producto suelto"]);
    }

    #[test]
    fn ordena_por_precio_descendente() {
        let products = catalog();
        let sort = ProductSort {
            key: ProductSortKey::SalePrice,
            direction: SortDirection::Descending,
        };
        let visible = visible_products(&products, "", sort);
        assert_eq!(visible[0].product.sku, "CAF-001");
        assert_eq!(visible[2].product.sku, "REF-500");
    }

    #[test]
    fn formatea_dinero_y_cantidades() {
        assert_eq!(format_money(Decimal::from(12)), "$12.00");
        assert_eq!(format_money(Decimal::new(125, 1)), "$12.50");
        assert_eq!(format_money(Decimal::new(-5, 0)), "-$5.00");
        assert_eq!(format_quantity(Decimal::new(150, 2)), "1.5");
        assert_eq!(format_quantity(Decimal::from(3)), "3");
    }

    #[test]
    fn dibuja_catalogo_y_dialogos_sin_panicos() {
        eframe::egui::__run_test_ui(|ui| {
            let connection = wippos_core::open_and_migrate(":memory:").expect("base en memoria");
            let mut db = DbClient::spawn(connection, ui.ctx().clone()).expect("hilo de datos");

            let mut state = CatalogState {
                products: catalog(),
                categories: vec![category("c1", "Abarrotes"), category("c2", "Bebidas")],
                loaded: true,
                ..CatalogState::default()
            };

            state.show(ui, &mut db);

            state.dialog = Some(Dialog::Product(Box::new(ProductForm::create())));
            state.show(ui, &mut db);

            let stock_form = StockForm::new(&state.products[0].product);
            state.dialog = Some(Dialog::Stock(stock_form));
            state.show(ui, &mut db);

            state.dialog = Some(Dialog::Category(CategoryForm::new()));
            state.show(ui, &mut db);
        });
    }
}
