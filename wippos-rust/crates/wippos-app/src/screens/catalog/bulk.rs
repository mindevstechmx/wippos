//! Modal de actualización masiva de inventario (conteo de stock y catálogo).
//!
//! Reproduce `wippos-react/src/components/BulkInventoryUpdateModal.tsx`: dos
//! pestañas (conteo de stock y catálogo completo), filtro por categorías,
//! descarga/importación de CSV y resumen con el detalle de cada producto.
//! La generación y la aplicación del CSV ocurren en el hilo de datos; aquí solo
//! se conserva el estado de la pantalla y se abren los diálogos nativos.

use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use eframe::egui::{
    self, Align, Color32, CursorIcon, Frame, Id, Label, Layout, Margin, Modal, RichText,
    ScrollArea, Sense, Stroke, Ui, Vec2,
};
use rust_decimal::Decimal;
use wippos_core::{
    CatalogChange, CatalogChangeKind, CatalogImportSummary, Category, CsvRowError, StockChange,
    StockImportSummary,
};

use crate::theme::{
    ACCENT, ACCENT_DARK, AMBER_BG, AMBER_FG, EMERALD_BG, EMERALD_FG, ROSE_BG, ROSE_FG, SLATE_50,
    SLATE_100, SLATE_200, SLATE_400, SLATE_500, SLATE_600, SLATE_700, SLATE_800, WHITE, badge,
    primary_button, secondary_button,
};

const MODAL_WIDTH: f32 = 640.0;
const MODAL_MAX_HEIGHT: f32 = 560.0;
const LIST_MAX_HEIGHT: f32 = 170.0;
const ISSUES_MAX_HEIGHT: f32 = 104.0;
/// Identificador especial para "Sin categoría" (misma convención que el core).
const UNCATEGORIZED_ID: &str = "__none__";
/// Fondo suave del acento para insignias y tarjetas seleccionadas.
const ACCENT_SOFT: Color32 = Color32::from_rgb(0xdb, 0xe9, 0xfe);

/// Pestaña activa del modal.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum BulkMode {
    Stock,
    Catalog,
}

impl BulkMode {
    fn label(self) -> &'static str {
        match self {
            Self::Stock => "Conteo de stock",
            Self::Catalog => "Catálogo completo",
        }
    }

    fn subtitle(self) -> &'static str {
        match self {
            Self::Stock => "Solo cantidades · vía segura",
            Self::Catalog => "Altas, precios y datos",
        }
    }

    fn export_label(self) -> &'static str {
        match self {
            Self::Stock => "Descargar inventario",
            Self::Catalog => "Descargar catálogo",
        }
    }

    fn file_prefix(self) -> &'static str {
        match self {
            Self::Stock => "stock_masivo",
            Self::Catalog => "catalogo",
        }
    }

    fn save_title(self) -> &'static str {
        match self {
            Self::Stock => "Guardar CSV para actualización masiva de stock",
            Self::Catalog => "Guardar catálogo completo en CSV",
        }
    }

    fn cancel_text(self) -> &'static str {
        match self {
            Self::Stock => "Actualización cancelada.",
            Self::Catalog => "Importación cancelada.",
        }
    }

    fn items_title(self, count: usize) -> String {
        match self {
            Self::Stock => format!("Productos actualizados ({count})"),
            Self::Catalog => format!("Productos procesados ({count})"),
        }
    }

    fn instructions(self) -> [&'static str; 3] {
        match self {
            Self::Stock => [
                "1. Descarga el inventario.",
                "2. En Excel llena la columna stock_nuevo con lo que contaste; no modifiques la \
                 columna sku. Guarda como CSV.",
                "3. Súbelo aquí: solo se aplican las filas cuyo stock cambió y cada ajuste queda \
                 registrado en movimientos de inventario.",
            ],
            Self::Catalog => [
                "1. Descarga el catálogo completo.",
                "2. En Excel edita precios, nombres, categorías o stock, y agrega filas nuevas con \
                 su SKU (la categoría se crea sola si no existe). Guarda como CSV.",
                "3. Súbelo aquí: los productos existentes se actualizan por SKU y los nuevos se \
                 crean automáticamente.",
            ],
        }
    }
}

/// Alcance del conteo de stock.
#[derive(Clone, Copy, PartialEq, Eq)]
enum BulkScope {
    All,
    Categories,
}

/// Qué operación está esperando respuesta del hilo de datos.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Busy {
    Export,
    Import,
}

/// Qué debe hacer la pantalla de catálogo después de dibujar el modal.
pub(super) enum BulkEffect {
    None,
    Close,
    Export {
        mode: BulkMode,
        category_ids: Option<Vec<String>>,
    },
    Import {
        mode: BulkMode,
        bytes: Vec<u8>,
    },
}

/// Tono del mensaje de resultado.
#[derive(Clone, Copy, PartialEq, Eq)]
enum SummaryTone {
    Success,
    Info,
    Error,
}

struct Summary {
    text: String,
    tone: SummaryTone,
}

impl Summary {
    fn success(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            tone: SummaryTone::Success,
        }
    }

    fn info(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            tone: SummaryTone::Info,
        }
    }

    fn error(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            tone: SummaryTone::Error,
        }
    }
}

/// Resultado de intentar abrir el archivo a importar.
enum ImportPick {
    Canceled,
    Failed(String),
    Bytes(Vec<u8>),
}

/// Estado completo del modal "Actualizar inventario".
pub(super) struct BulkModal {
    mode: BulkMode,
    scope: BulkScope,
    selected: Vec<String>,
    busy: Option<Busy>,
    summary: Option<Summary>,
    export_path: Option<PathBuf>,
    stock: Vec<StockChange>,
    catalog: Vec<CatalogChange>,
    issues: Vec<CsvRowError>,
}

impl Default for BulkModal {
    fn default() -> Self {
        Self {
            mode: BulkMode::Stock,
            scope: BulkScope::All,
            selected: Vec::new(),
            busy: None,
            summary: None,
            export_path: None,
            stock: Vec::new(),
            catalog: Vec::new(),
            issues: Vec::new(),
        }
    }
}

impl BulkModal {
    /// Abre el modal con el estado limpio, como el `useEffect` de React.
    pub(super) fn new() -> Self {
        Self::default()
    }

    pub(super) fn is_busy(&self) -> bool {
        self.busy.is_some()
    }

    /// Marca el inicio de una descarga (la UI muestra "Descargando...").
    pub(super) fn begin_export(&mut self) {
        self.busy = Some(Busy::Export);
        self.summary = None;
        self.export_path = None;
    }

    /// Marca el inicio de una importación ("Aplicando cambios...").
    pub(super) fn begin_import(&mut self) {
        self.busy = Some(Busy::Import);
        self.summary = None;
    }

    /// Muestra un error en el modal y libera los botones.
    pub(super) fn fail(&mut self, message: impl Into<String>) {
        self.busy = None;
        self.summary = Some(Summary::error(message));
    }

    /// Guarda el CSV recién generado y reporta cuántos productos incluye.
    pub(super) fn finish_export(&mut self, bytes: Vec<u8>) {
        self.busy = None;
        let rows = csv_rows(&bytes);
        let Some(path) = save_dialog(self.mode) else {
            // Cancelar el diálogo nativo no es un error: no se muestra nada.
            return;
        };
        match std::fs::write(&path, &bytes) {
            Ok(()) => {
                self.export_path = Some(path);
                self.summary = Some(Summary::success(export_message(self.mode, rows)));
            }
            Err(error) => self.fail(format!("No se pudo guardar el archivo: {error}")),
        }
    }

    /// Aplica el resumen del conteo de stock (la instantánea ya se refrescó).
    pub(super) fn finish_stock_import(&mut self, summary: StockImportSummary) {
        self.busy = None;
        self.summary = Some(Summary::success(stock_summary(&summary)));
        self.stock = summary.updated;
        self.issues = summary.errors;
    }

    /// Aplica el resumen de la importación de catálogo.
    pub(super) fn finish_catalog_import(&mut self, summary: CatalogImportSummary) {
        self.busy = None;
        self.summary = Some(Summary::success(catalog_summary(&summary)));
        self.catalog = summary.products;
        self.issues = summary.errors;
    }

    /// Dibuja el modal completo y devuelve la acción que debe ejecutar la pantalla.
    pub(super) fn show(&mut self, ctx: &egui::Context, categories: &[Category]) -> BulkEffect {
        let mut effect = BulkEffect::None;

        let response = Modal::new(Id::unique("actualizar_inventario"))
            .backdrop_color(Color32::from_black_alpha(140))
            .frame(
                Frame::new()
                    .fill(WHITE)
                    .stroke(Stroke::new(1.0, SLATE_200))
                    .corner_radius(16)
                    .inner_margin(Margin::same(18)),
            )
            .show(ctx, |ui| {
                ui.set_width(MODAL_WIDTH);
                ScrollArea::vertical()
                    .id_salt("actualizar_inventario_scroll")
                    .auto_shrink([false, true])
                    .max_height(MODAL_MAX_HEIGHT)
                    .show(ui, |ui| {
                        self.header(ui, &mut effect);
                        ui.add_space(8.0);
                        self.mode_cards(ui);
                        ui.add_space(8.0);
                        guide_box(ui);
                        ui.add_space(8.0);
                        if self.mode == BulkMode::Stock {
                            self.stock_scope(ui, categories);
                            ui.add_space(8.0);
                        }
                        self.action_buttons(ui, &mut effect);
                        ui.add_space(8.0);
                        if let Some(path) = &self.export_path {
                            ui.add(
                                Label::new(
                                    RichText::new(format!("Último archivo: {}", path.display()))
                                        .size(11.5)
                                        .strong()
                                        .color(EMERALD_FG),
                                )
                                .wrap(),
                            );
                            ui.add_space(6.0);
                        }
                        instructions_box(ui, self.mode);
                        if self.summary.is_some() {
                            ui.add_space(8.0);
                            self.summary_box(ui);
                        }
                        if self.has_results() {
                            ui.add_space(8.0);
                            self.results(ui);
                        }
                        ui.add_space(2.0);
                    });
            });

        if response.should_close() && !self.is_busy() {
            effect = BulkEffect::Close;
        }
        if self.is_busy() {
            ctx.request_repaint();
        }
        effect
    }

    fn has_results(&self) -> bool {
        let items = match self.mode {
            BulkMode::Stock => self.stock.len(),
            BulkMode::Catalog => self.catalog.len(),
        };
        items > 0 || !self.issues.is_empty()
    }

    fn header(&self, ui: &mut Ui, effect: &mut BulkEffect) {
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(
                    RichText::new("Actualizar inventario")
                        .size(22.0)
                        .strong()
                        .color(SLATE_800),
                );
                ui.label(
                    RichText::new("Ajusta el stock o administra el catálogo desde Excel.")
                        .size(12.5)
                        .color(SLATE_500),
                );
            });
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                let close = egui::Button::new(RichText::new("Cerrar").size(13.0).color(SLATE_500))
                    .frame(false);
                if ui.add_enabled(!self.is_busy(), close).clicked() {
                    *effect = BulkEffect::Close;
                }
            });
        });
        ui.add_space(6.0);
        ui.separator();
        ui.add_space(6.0);
    }

    fn mode_cards(&mut self, ui: &mut Ui) {
        let current = self.mode;
        let mut picked = None;
        ui.columns(2, |columns| {
            if mode_card(&mut columns[0], current == BulkMode::Stock, BulkMode::Stock) {
                picked = Some(BulkMode::Stock);
            }
            if mode_card(
                &mut columns[1],
                current == BulkMode::Catalog,
                BulkMode::Catalog,
            ) {
                picked = Some(BulkMode::Catalog);
            }
        });
        if let Some(mode) = picked
            && !self.is_busy()
        {
            self.mode = mode;
        }
    }

    fn stock_scope(&mut self, ui: &mut Ui, categories: &[Category]) {
        ui.horizontal(|ui| {
            if scope_button(ui, self.scope == BulkScope::All, "Todo el inventario") {
                self.scope = BulkScope::All;
            }
            if scope_button(ui, self.scope == BulkScope::Categories, "Por categoría") {
                self.scope = BulkScope::Categories;
            }
        });
        if self.scope != BulkScope::Categories {
            return;
        }
        ui.add_space(6.0);
        Frame::new()
            .fill(SLATE_50)
            .stroke(Stroke::new(1.0, SLATE_100))
            .corner_radius(10)
            .inner_margin(Margin::same(8))
            .show(ui, |ui| {
                ScrollArea::vertical()
                    .id_salt("categorias_conteo")
                    .auto_shrink([false, true])
                    .max_height(92.0)
                    .show(ui, |ui| {
                        let mut picked: Option<String> = None;
                        ui.horizontal_wrapped(|ui| {
                            for category in categories {
                                let selected = self.selected.iter().any(|id| id == &category.id);
                                if chip(ui, &category.name, selected) {
                                    picked = Some(category.id.clone());
                                }
                            }
                            let uncategorized =
                                self.selected.iter().any(|id| id == UNCATEGORIZED_ID);
                            if chip(ui, "Sin categoría", uncategorized) {
                                picked = Some(UNCATEGORIZED_ID.to_string());
                            }
                        });
                        if let Some(id) = picked {
                            toggle_selected(&mut self.selected, id);
                        }
                    });
            });
    }

    fn action_buttons(&mut self, ui: &mut Ui, effect: &mut BulkEffect) {
        let missing_scope =
            self.mode == BulkMode::Stock && scope_missing(self.scope, &self.selected);
        ui.horizontal(|ui| {
            let export_text = if self.busy == Some(Busy::Export) {
                "Descargando..."
            } else {
                self.mode.export_label()
            };
            let export = secondary_button(export_text).min_size(Vec2::new(210.0, 42.0));
            if ui
                .add_enabled(!self.is_busy() && !missing_scope, export)
                .clicked()
            {
                *effect = BulkEffect::Export {
                    mode: self.mode,
                    category_ids: selected_filter(self.mode, self.scope, &self.selected),
                };
            }

            let import_text = if self.busy == Some(Busy::Import) {
                "Aplicando cambios..."
            } else {
                "Subir y aplicar"
            };
            let import = primary_button(import_text).min_size(Vec2::new(190.0, 42.0));
            if ui.add_enabled(!self.is_busy(), import).clicked() {
                match pick_import_file() {
                    ImportPick::Bytes(bytes) => {
                        *effect = BulkEffect::Import {
                            mode: self.mode,
                            bytes,
                        };
                    }
                    ImportPick::Canceled => {
                        self.summary = Some(Summary::info(self.mode.cancel_text()));
                    }
                    ImportPick::Failed(message) => self.fail(message),
                }
            }

            if self.is_busy() {
                ui.spinner();
            }
        });
        if missing_scope {
            ui.add_space(4.0);
            ui.add(
                Label::new(
                    RichText::new("Selecciona al menos una categoría para descargar.")
                        .size(12.0)
                        .color(AMBER_FG),
                )
                .wrap(),
            );
        }
    }

    fn summary_box(&self, ui: &mut Ui) {
        let Some(summary) = &self.summary else {
            return;
        };
        let (background, foreground) = match summary.tone {
            SummaryTone::Success => (EMERALD_BG, EMERALD_FG),
            SummaryTone::Info => (SLATE_100, SLATE_600),
            SummaryTone::Error => (ROSE_BG, ROSE_FG),
        };
        Frame::new()
            .fill(background)
            .stroke(Stroke::new(1.0, foreground.gamma_multiply(0.35)))
            .corner_radius(8)
            .inner_margin(Margin::symmetric(10, 8))
            .show(ui, |ui| {
                ui.add(
                    Label::new(
                        RichText::new(&summary.text)
                            .size(13.0)
                            .strong()
                            .color(foreground),
                    )
                    .wrap(),
                );
            });
    }

    fn results(&self, ui: &mut Ui) {
        let count = match self.mode {
            BulkMode::Stock => self.stock.len(),
            BulkMode::Catalog => self.catalog.len(),
        };
        Frame::new()
            .fill(WHITE)
            .stroke(Stroke::new(1.0, SLATE_200))
            .corner_radius(10)
            .inner_margin(Margin::same(10))
            .show(ui, |ui| {
                ui.label(
                    RichText::new(self.mode.items_title(count))
                        .size(13.0)
                        .strong()
                        .color(SLATE_700),
                );
                ui.add_space(4.0);
                if count == 0 {
                    ui.label(
                        RichText::new("No hubo productos para actualizar.")
                            .size(12.5)
                            .color(SLATE_500),
                    );
                } else {
                    ScrollArea::vertical()
                        .id_salt("resultados_inventario")
                        .auto_shrink([false, true])
                        .max_height(LIST_MAX_HEIGHT)
                        .show(ui, |ui| match self.mode {
                            BulkMode::Stock => {
                                for change in &self.stock {
                                    stock_row(ui, change);
                                }
                            }
                            BulkMode::Catalog => {
                                for change in &self.catalog {
                                    catalog_row(ui, change);
                                }
                            }
                        });
                }
                if !self.issues.is_empty() {
                    ui.add_space(4.0);
                    issues_box(ui, &self.issues);
                }
            });
    }
}

// ---------------------------------------------------------------------------
// Filas de resultados
// ---------------------------------------------------------------------------

fn stock_row(ui: &mut Ui, change: &StockChange) {
    ui.horizontal(|ui| {
        row_title(ui, &change.name, &change.sku);
        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
            delta_chip(ui, change.new_stock - change.previous_stock);
            transition(ui, change.previous_stock, change.new_stock);
        });
    });
    ui.separator();
}

fn catalog_row(ui: &mut Ui, change: &CatalogChange) {
    ui.horizontal(|ui| {
        row_title(ui, &change.name, &change.sku);
        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
            match change.kind {
                CatalogChangeKind::Created => {
                    ui.label(
                        RichText::new(format!(
                            "stock {}",
                            super::format_quantity(change.new_stock)
                        ))
                        .size(13.0)
                        .strong()
                        .color(SLATE_800),
                    );
                    badge(ui, "Nuevo", ACCENT_SOFT, ACCENT_DARK);
                }
                CatalogChangeKind::Updated => {
                    if change.stock_changed {
                        delta_chip(ui, change.new_stock - change.previous_stock);
                        transition(ui, change.previous_stock, change.new_stock);
                    } else {
                        ui.label(
                            RichText::new("datos actualizados")
                                .size(12.0)
                                .strong()
                                .color(SLATE_400),
                        );
                    }
                }
            }
        });
    });
    ui.separator();
}

fn row_title(ui: &mut Ui, name: &str, sku: &str) {
    // Reserva espacio para el bloque anterior → nuevo de la derecha: así un
    // nombre largo se recorta en lugar de empujar los valores fuera de la fila.
    let width = (ui.available_width() - 220.0).max(140.0);
    ui.allocate_ui_with_layout(Vec2::new(width, 0.0), Layout::top_down(Align::LEFT), |ui| {
        ui.set_max_width(width);
        ui.add(Label::new(RichText::new(name).size(13.0).strong().color(SLATE_800)).truncate());
        ui.label(RichText::new(sku).monospace().size(11.0).color(SLATE_400));
    });
}

fn transition(ui: &mut Ui, previous: Decimal, new: Decimal) {
    ui.label(
        RichText::new(super::format_quantity(new))
            .size(13.0)
            .strong()
            .color(SLATE_800),
    );
    ui.label(RichText::new("→").size(13.0).color(SLATE_400));
    ui.label(
        RichText::new(super::format_quantity(previous))
            .size(13.0)
            .strong()
            .color(SLATE_400),
    );
}

fn delta_chip(ui: &mut Ui, delta: Decimal) {
    let (background, foreground) = if delta > Decimal::ZERO {
        (EMERALD_BG, EMERALD_FG)
    } else {
        (AMBER_BG, AMBER_FG)
    };
    badge(ui, format_delta(delta), background, foreground);
}

fn issues_box(ui: &mut Ui, issues: &[CsvRowError]) {
    Frame::new()
        .fill(ROSE_BG)
        .corner_radius(8)
        .inner_margin(Margin::same(8))
        .show(ui, |ui| {
            ui.label(
                RichText::new(format!("Filas omitidas por error ({})", issues.len()))
                    .size(12.0)
                    .strong()
                    .color(ROSE_FG),
            );
            ui.add_space(2.0);
            ScrollArea::vertical()
                .id_salt("errores_inventario")
                .auto_shrink([false, true])
                .max_height(ISSUES_MAX_HEIGHT)
                .show(ui, |ui| {
                    for issue in issues {
                        ui.label(
                            RichText::new(format!("Fila {}: {}", issue.line, issue.message))
                                .monospace()
                                .size(11.0)
                                .color(ROSE_FG),
                        );
                    }
                });
        });
}

// ---------------------------------------------------------------------------
// Piezas de interfaz
// ---------------------------------------------------------------------------

fn mode_card(ui: &mut Ui, selected: bool, mode: BulkMode) -> bool {
    let (background, stroke, title_color) = if selected {
        (ACCENT_SOFT, Stroke::new(1.5, ACCENT), ACCENT_DARK)
    } else {
        (WHITE, Stroke::new(1.0, SLATE_200), SLATE_700)
    };
    let response = Frame::new()
        .fill(background)
        .stroke(stroke)
        .corner_radius(12)
        .inner_margin(Margin::symmetric(12, 9))
        .show(ui, |ui| {
            ui.set_min_width(ui.available_width());
            ui.label(
                RichText::new(mode.label())
                    .size(14.0)
                    .strong()
                    .color(title_color),
            );
            ui.label(RichText::new(mode.subtitle()).size(12.0).color(SLATE_500));
        })
        .response
        .interact(Sense::click());
    response.on_hover_cursor(CursorIcon::PointingHand).clicked()
}

fn guide_box(ui: &mut Ui) {
    Frame::new()
        .fill(SLATE_50)
        .stroke(Stroke::new(1.0, SLATE_100))
        .corner_radius(10)
        .inner_margin(Margin::symmetric(10, 8))
        .show(ui, |ui| {
            ui.label(
                RichText::new("¿Qué pestaña uso?")
                    .size(12.0)
                    .strong()
                    .color(SLATE_600),
            );
            ui.add(
                Label::new(
                    RichText::new(
                        "Solo quiero corregir cantidades (conteo físico) → Conteo de stock \
                         (vía segura). Voy a dar de alta productos o corregir precios/datos → \
                         Catálogo completo.",
                    )
                    .size(12.0)
                    .color(SLATE_500),
                )
                .wrap(),
            );
        });
}

fn instructions_box(ui: &mut Ui, mode: BulkMode) {
    Frame::new()
        .fill(SLATE_50)
        .stroke(Stroke::new(1.0, SLATE_100))
        .corner_radius(10)
        .inner_margin(Margin::symmetric(10, 8))
        .show(ui, |ui| {
            ui.label(
                RichText::new("Instrucciones")
                    .size(12.0)
                    .strong()
                    .color(SLATE_600),
            );
            ui.add_space(2.0);
            for step in mode.instructions() {
                ui.add(Label::new(RichText::new(step).size(11.5).color(SLATE_500)).wrap());
            }
        });
}

fn scope_button(ui: &mut Ui, selected: bool, label: &str) -> bool {
    let text = RichText::new(label.to_string())
        .size(12.5)
        .strong()
        .color(if selected { WHITE } else { SLATE_600 });
    let button = egui::Button::new(text)
        .fill(if selected { SLATE_800 } else { SLATE_100 })
        .stroke(Stroke::new(
            1.0,
            if selected { SLATE_800 } else { SLATE_200 },
        ))
        .corner_radius(8)
        .min_size(Vec2::new(0.0, 32.0));
    ui.add(button).clicked()
}

fn chip(ui: &mut Ui, label: &str, selected: bool) -> bool {
    let text = RichText::new(label.to_string())
        .size(12.0)
        .strong()
        .color(if selected { WHITE } else { SLATE_600 });
    let button = egui::Button::new(text)
        .fill(if selected { ACCENT } else { WHITE })
        .stroke(Stroke::new(1.0, if selected { ACCENT } else { SLATE_200 }))
        .corner_radius(8)
        .min_size(Vec2::new(0.0, 28.0));
    ui.add(button).clicked()
}

// ---------------------------------------------------------------------------
// Diálogos nativos
// ---------------------------------------------------------------------------

fn pick_import_file() -> ImportPick {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("CSV", &["csv"])
        .set_title("Seleccionar archivo CSV")
        .pick_file()
    else {
        return ImportPick::Canceled;
    };
    match std::fs::read(&path) {
        Ok(bytes) => ImportPick::Bytes(bytes),
        Err(error) => ImportPick::Failed(format!("No se pudo leer el archivo: {error}")),
    }
}

fn save_dialog(mode: BulkMode) -> Option<PathBuf> {
    rfd::FileDialog::new()
        .add_filter("CSV", &["csv"])
        .set_title(mode.save_title())
        .set_file_name(export_file_name(mode, now_millis()))
        .save_file()
}

fn now_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis())
        .unwrap_or_default()
}

// ---------------------------------------------------------------------------
// Lógica de estado (probada sin diálogos nativos)
// ---------------------------------------------------------------------------

/// Filtro que recibe el core: `None` = todo el inventario.
fn selected_filter(mode: BulkMode, scope: BulkScope, selected: &[String]) -> Option<Vec<String>> {
    if mode != BulkMode::Stock || scope != BulkScope::Categories {
        return None;
    }
    let mut ids: Vec<String> = selected
        .iter()
        .map(|id| id.trim().to_string())
        .filter(|id| !id.is_empty())
        .collect();
    ids.sort();
    ids.dedup();
    if ids.is_empty() { None } else { Some(ids) }
}

/// Verdadero si el alcance "por categoría" no tiene ninguna categoría marcada.
fn scope_missing(scope: BulkScope, selected: &[String]) -> bool {
    scope == BulkScope::Categories && selected.is_empty()
}

fn toggle_selected(selected: &mut Vec<String>, id: String) {
    if let Some(index) = selected.iter().position(|current| *current == id) {
        selected.remove(index);
    } else {
        selected.push(id);
    }
}

fn export_file_name(mode: BulkMode, timestamp_ms: u128) -> String {
    format!("{}_{timestamp_ms}.csv", mode.file_prefix())
}

fn export_message(mode: BulkMode, rows: usize) -> String {
    match mode {
        BulkMode::Stock => format!("Inventario exportado: {rows} productos."),
        BulkMode::Catalog => format!("Catálogo exportado: {rows} productos."),
    }
}

fn stock_summary(summary: &StockImportSummary) -> String {
    let updated = summary.updated.len();
    let errors = summary.errors.len();
    let mut text = format!(
        "Actualización terminada: {updated} {} {}, {} {}",
        plural(updated, "producto", "productos"),
        plural(updated, "actualizado", "actualizados"),
        summary.unchanged,
        plural(summary.unchanged, "sin cambio", "sin cambios"),
    );
    if errors > 0 {
        text.push_str(&format!(
            ", {errors} {}",
            plural(errors, "con error", "con errores")
        ));
    }
    text.push('.');
    if summary.stale_actual > 0 {
        let verb = if summary.stale_actual == 1 {
            "traía"
        } else {
            "traían"
        };
        text.push_str(&format!(
            " Atención: {} {} {verb} un stock_actual distinto al del sistema \
             (se respetó stock_nuevo).",
            summary.stale_actual,
            plural(summary.stale_actual, "fila", "filas"),
        ));
    }
    text
}

fn catalog_summary(summary: &CatalogImportSummary) -> String {
    let errors = summary.errors.len();
    let mut text = format!(
        "Importación terminada: {} {}, {} {}",
        summary.created,
        plural(summary.created, "nuevo", "nuevos"),
        summary.updated,
        plural(summary.updated, "actualizado", "actualizados"),
    );
    if summary.stock_adjusted > 0 {
        text.push_str(&format!(
            " ({} con ajuste de stock)",
            summary.stock_adjusted
        ));
    }
    if errors > 0 {
        text.push_str(&format!(
            ", {errors} {}",
            plural(errors, "con error", "con errores")
        ));
    }
    text.push('.');
    text
}

fn plural(count: usize, singular: &'static str, multiple: &'static str) -> &'static str {
    if count == 1 { singular } else { multiple }
}

/// Delta con signo y máximo tres decimales (igual que `formatQty` de React).
fn format_delta(value: Decimal) -> String {
    let rounded = value.round_dp(3).normalize();
    if rounded.is_zero() {
        "0".to_string()
    } else if rounded.is_sign_negative() {
        rounded.to_string()
    } else {
        format!("+{rounded}")
    }
}

/// Filas de datos de un CSV con encabezado (sin contar la cabecera).
fn csv_rows(bytes: &[u8]) -> usize {
    bytes
        .iter()
        .filter(|byte| **byte == b'\n')
        .count()
        .saturating_sub(1)
}

#[cfg(test)]
mod tests {
    use super::*;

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

    fn stock_change(sku: &str, previous: i64, new: i64) -> StockChange {
        StockChange {
            sku: sku.to_string(),
            name: format!("Producto {sku}"),
            previous_stock: Decimal::from(previous),
            new_stock: Decimal::from(new),
        }
    }

    fn catalog_change(sku: &str, kind: CatalogChangeKind, stock_changed: bool) -> CatalogChange {
        CatalogChange {
            sku: sku.to_string(),
            name: format!("Producto {sku}"),
            kind,
            stock_changed,
            previous_stock: Decimal::from(3),
            new_stock: Decimal::from(8),
        }
    }

    #[test]
    fn resumen_de_stock_con_plural_y_aviso() {
        let summary = StockImportSummary {
            updated: vec![stock_change("A", 1, 4), stock_change("B", 9, 2)],
            unchanged: 3,
            errors: vec![CsvRowError {
                line: 5,
                message: "no existe un producto con el SKU X.".to_string(),
            }],
            stale_actual: 2,
        };
        assert_eq!(
            stock_summary(&summary),
            "Actualización terminada: 2 productos actualizados, 3 sin cambios, 1 con error. \
             Atención: 2 filas traían un stock_actual distinto al del sistema \
             (se respetó stock_nuevo)."
        );
    }

    #[test]
    fn resumen_de_stock_en_singular() {
        let summary = StockImportSummary {
            updated: vec![stock_change("A", 1, 4)],
            unchanged: 1,
            errors: Vec::new(),
            stale_actual: 1,
        };
        assert_eq!(
            stock_summary(&summary),
            "Actualización terminada: 1 producto actualizado, 1 sin cambio. \
             Atención: 1 fila traía un stock_actual distinto al del sistema \
             (se respetó stock_nuevo)."
        );
    }

    #[test]
    fn resumen_de_catalogo_con_ajuste_y_errores() {
        let summary = CatalogImportSummary {
            created: 1,
            updated: 2,
            stock_adjusted: 1,
            errors: vec![CsvRowError {
                line: 7,
                message: "precio_venta inválido.".to_string(),
            }],
            products: Vec::new(),
        };
        assert_eq!(
            catalog_summary(&summary),
            "Importación terminada: 1 nuevo, 2 actualizados (1 con ajuste de stock), \
             1 con error."
        );
    }

    #[test]
    fn resumen_de_catalogo_sin_ajustes_ni_errores() {
        let summary = CatalogImportSummary {
            created: 2,
            updated: 0,
            stock_adjusted: 0,
            errors: Vec::new(),
            products: Vec::new(),
        };
        assert_eq!(
            catalog_summary(&summary),
            "Importación terminada: 2 nuevos, 0 actualizados."
        );
    }

    #[test]
    fn alcance_por_categoria_filtra_y_ordena() {
        assert_eq!(selected_filter(BulkMode::Stock, BulkScope::All, &[]), None);
        assert_eq!(
            selected_filter(
                BulkMode::Catalog,
                BulkScope::Categories,
                &["c1".to_string()]
            ),
            None
        );

        let selected = vec![
            "c2".to_string(),
            UNCATEGORIZED_ID.to_string(),
            "c1".to_string(),
            "c2".to_string(),
        ];
        assert_eq!(
            selected_filter(BulkMode::Stock, BulkScope::Categories, &selected),
            Some(vec![
                UNCATEGORIZED_ID.to_string(),
                "c1".to_string(),
                "c2".to_string()
            ])
        );
    }

    #[test]
    fn alcance_por_categoria_requiere_seleccion() {
        assert!(!scope_missing(BulkScope::All, &[]));
        assert!(scope_missing(BulkScope::Categories, &[]));
        assert!(!scope_missing(BulkScope::Categories, &["c1".to_string()]));
    }

    #[test]
    fn alterna_categorias_seleccionadas() {
        let mut selected = Vec::new();
        toggle_selected(&mut selected, "c1".to_string());
        toggle_selected(&mut selected, UNCATEGORIZED_ID.to_string());
        assert_eq!(
            selected,
            vec!["c1".to_string(), UNCATEGORIZED_ID.to_string()]
        );
        toggle_selected(&mut selected, "c1".to_string());
        assert_eq!(selected, vec![UNCATEGORIZED_ID.to_string()]);
    }

    #[test]
    fn delta_con_signo_y_tres_decimales() {
        assert_eq!(format_delta(Decimal::new(2500, 3)), "+2.5");
        assert_eq!(format_delta(Decimal::new(-75, 2)), "-0.75");
        assert_eq!(format_delta(Decimal::ZERO), "0");
    }

    #[test]
    fn nombre_de_archivo_con_marca_de_tiempo() {
        assert_eq!(
            export_file_name(BulkMode::Stock, 1_700_000_000_000),
            "stock_masivo_1700000000000.csv"
        );
        assert_eq!(export_file_name(BulkMode::Catalog, 42), "catalogo_42.csv");
        assert_eq!(
            export_message(BulkMode::Stock, 12),
            "Inventario exportado: 12 productos."
        );
    }

    #[test]
    fn cuenta_filas_de_datos_del_csv() {
        assert_eq!(csv_rows(b"sku\r\na\r\nb\r\n"), 2);
        assert_eq!(csv_rows(b"sku"), 0);
    }

    #[test]
    fn dibuja_el_modal_sin_panicos() {
        eframe::egui::__run_test_ui(|ui| {
            let categories = vec![category("c1", "Abarrotes"), category("c2", "Bebidas")];
            let mut modal = BulkModal::new();

            assert!(matches!(
                modal.show(ui.ctx(), &categories),
                BulkEffect::None
            ));

            modal.scope = BulkScope::Categories;
            modal.selected = vec!["c1".to_string()];
            modal.show(ui.ctx(), &categories);

            modal.mode = BulkMode::Catalog;
            modal.summary = Some(Summary::success("Importación terminada."));
            modal.catalog = vec![
                catalog_change("A", CatalogChangeKind::Created, false),
                catalog_change("B", CatalogChangeKind::Updated, true),
                catalog_change("C", CatalogChangeKind::Updated, false),
            ];
            modal.issues = vec![CsvRowError {
                line: 4,
                message: "SKU y nombre son obligatorios.".to_string(),
            }];
            modal.show(ui.ctx(), &categories);

            modal.mode = BulkMode::Stock;
            modal.stock = vec![stock_change("A", 5, 9)];
            modal.show(ui.ctx(), &categories);
        });
    }
}
