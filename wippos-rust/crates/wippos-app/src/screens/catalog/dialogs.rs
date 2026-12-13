//! Diálogos modales del catálogo (producto, ajuste de stock y categoría).

use eframe::egui::{
    self, Align, Align2, Color32, ComboBox, FontId, Frame, Id, Layout, Margin, Modal, RichText,
    Stroke, TextEdit, Ui, Vec2,
};
use rust_decimal::Decimal;
use wippos_core::{Category, MovementType, NewCategory, NewProduct, Product};

use crate::db::DbCommand;
use crate::theme::{
    AMBER_BG, AMBER_FG, EMERALD_BG, EMERALD_FG, SLATE_100, SLATE_200, SLATE_500, SLATE_600,
    SLATE_700, SLATE_800, dialog_frame, error_banner, field_label, hex_from_srgb, primary_button,
    secondary_button,
};

/// Diálogo activo del catálogo.
pub(super) enum Dialog {
    Product(Box<ProductForm>),
    Stock(StockForm),
    Category(CategoryForm),
}

/// Qué debe hacer la pantalla después de dibujar el diálogo.
pub(super) enum DialogOutcome {
    /// Mantener el diálogo abierto.
    Keep,
    /// Cerrarlo sin guardar.
    Close,
    /// Intentar guardar.
    Submit,
}

/// Resultado de validar y convertir el formulario en un comando.
pub(super) enum Submission {
    Command(DbCommand),
    Invalid(String),
}

impl Dialog {
    pub(super) fn id(&self) -> &'static str {
        match self {
            Self::Product(_) => "dialogo_producto",
            Self::Stock(_) => "dialogo_stock",
            Self::Category(_) => "dialogo_categoria",
        }
    }

    pub(super) fn width(&self) -> f32 {
        match self {
            Self::Product(_) | Self::Stock(_) => 560.0,
            Self::Category(_) => 420.0,
        }
    }

    /// Valida los campos y prepara el comando para el hilo de datos.
    pub(super) fn submit(&self) -> Submission {
        let result = match self {
            Self::Product(form) => form.build(),
            Self::Stock(form) => form.build(),
            Self::Category(form) => form.build(),
        };
        match result {
            Ok(command) => Submission::Command(command),
            Err(message) => Submission::Invalid(message),
        }
    }

    /// Coloca un mensaje de error en el formulario correspondiente.
    pub(super) fn set_error(&mut self, message: impl Into<String>) {
        let message = message.into();
        match self {
            Self::Product(form) => form.error = Some(message),
            Self::Stock(form) => form.error = Some(message),
            Self::Category(form) => form.error = Some(message),
        }
    }
}

pub(super) fn show(
    ctx: &egui::Context,
    dialog: Dialog,
    categories: &[Category],
    busy: bool,
) -> (Dialog, DialogOutcome) {
    let mut dialog = dialog;
    let mut outcome = DialogOutcome::Keep;

    Modal::new(Id::unique(dialog.id()))
        .backdrop_color(Color32::from_black_alpha(140))
        .frame(dialog_frame())
        .show(ctx, |ui| {
            ui.set_width(dialog.width());
            match &mut dialog {
                Dialog::Product(form) => product_ui(ui, form, categories, busy, &mut outcome),
                Dialog::Stock(form) => stock_ui(ui, form, busy, &mut outcome),
                Dialog::Category(form) => category_ui(ui, form, busy, &mut outcome),
            }
        });

    (dialog, outcome)
}

// ---------------------------------------------------------------------------
// Producto
// ---------------------------------------------------------------------------

pub(super) struct ProductForm {
    editing: Option<Product>,
    name: String,
    sku: String,
    category_id: Option<String>,
    purchase_price: String,
    sale_price: String,
    stock: String,
    low_stock_threshold: String,
    decimal_quantity: bool,
    error: Option<String>,
}

impl ProductForm {
    pub(super) fn create() -> Self {
        Self {
            editing: None,
            name: String::new(),
            sku: String::new(),
            category_id: None,
            purchase_price: "0".to_string(),
            sale_price: "0".to_string(),
            stock: "0".to_string(),
            low_stock_threshold: String::new(),
            decimal_quantity: false,
            error: None,
        }
    }

    pub(super) fn edit(product: &Product) -> Self {
        Self {
            editing: Some(product.clone()),
            name: product.name.clone(),
            sku: product.sku.clone(),
            category_id: product.category_id.clone(),
            purchase_price: product.purchase_price.normalize().to_string(),
            sale_price: product.sale_price.normalize().to_string(),
            stock: product.stock.normalize().to_string(),
            low_stock_threshold: product
                .low_stock_threshold
                .map(|value| value.normalize().to_string())
                .unwrap_or_default(),
            decimal_quantity: product.decimal_quantity,
            error: None,
        }
    }

    fn build(&self) -> Result<DbCommand, String> {
        let name = self.name.trim().to_string();
        if name.is_empty() {
            return Err("El nombre del producto es obligatorio.".to_string());
        }
        let sku = self.sku.trim().to_string();
        if sku.is_empty() {
            return Err("El SKU es obligatorio.".to_string());
        }
        let purchase_price = non_negative(
            parse_decimal(&self.purchase_price, "El precio de compra")?,
            "El precio de compra",
        )?;
        let sale_price = non_negative(
            parse_decimal(&self.sale_price, "El precio de venta")?,
            "El precio de venta",
        )?;
        let stock = non_negative(parse_decimal(&self.stock, "El stock")?, "El stock")?;
        let low_stock_threshold = if self.low_stock_threshold.trim().is_empty() {
            None
        } else {
            Some(non_negative(
                parse_decimal(&self.low_stock_threshold, "El umbral de stock bajo")?,
                "El umbral de stock bajo",
            )?)
        };

        if let Some(product) = &self.editing {
            let mut updated = product.clone();
            updated.name = name;
            updated.sku = sku;
            updated.category_id = self.category_id.clone();
            updated.purchase_price = purchase_price;
            updated.sale_price = sale_price;
            updated.stock = stock;
            updated.low_stock_threshold = low_stock_threshold;
            updated.decimal_quantity = self.decimal_quantity;
            return Ok(DbCommand::UpdateProduct(Box::new(updated)));
        }

        Ok(DbCommand::CreateProduct(Box::new(NewProduct {
            sku,
            name,
            category_id: self.category_id.clone(),
            purchase_price,
            sale_price,
            stock,
            decimal_quantity: self.decimal_quantity,
            sale_unit: "PIECES".to_string(),
            low_stock_threshold,
            is_active: true,
        })))
    }
}

fn product_ui(
    ui: &mut Ui,
    form: &mut ProductForm,
    categories: &[Category],
    busy: bool,
    outcome: &mut DialogOutcome,
) {
    let title = if form.editing.is_some() {
        "Editar producto"
    } else {
        "Nuevo producto"
    };
    dialog_header(ui, title, None, outcome);

    field_label(ui, "Nombre del producto *");
    text_field(ui, &mut form.name, "Ej. Café molido 1 kg");
    ui.add_space(6.0);

    ui.columns(2, |columns| {
        field_label(&mut columns[0], "SKU / Código *");
        text_field(&mut columns[0], &mut form.sku, "Ej. 7501234567890");
        field_label(&mut columns[1], "Categoría");
        category_combo(&mut columns[1], &mut form.category_id, categories);
    });
    ui.add_space(6.0);

    ui.columns(2, |columns| {
        field_label(&mut columns[0], "Stock");
        text_field(&mut columns[0], &mut form.stock, "0");
        field_label(&mut columns[1], "Umbral de stock bajo");
        text_field(&mut columns[1], &mut form.low_stock_threshold, "Sin umbral");
    });
    ui.add_space(6.0);

    ui.columns(2, |columns| {
        field_label(&mut columns[0], "Precio de compra ($)");
        text_field(&mut columns[0], &mut form.purchase_price, "0.00");
        field_label(&mut columns[1], "Precio de venta ($)");
        text_field(&mut columns[1], &mut form.sale_price, "0.00");
    });
    ui.add_space(10.0);

    ui.checkbox(
        &mut form.decimal_quantity,
        "Permitir venta fraccionada (kg, litros, etc.)",
    );
    ui.add_space(4.0);

    if let Some(error) = &form.error {
        error_banner(ui, error);
        ui.add_space(4.0);
    }

    dialog_footer(ui, busy, "Guardar", outcome);
}

fn category_combo(ui: &mut Ui, selected: &mut Option<String>, categories: &[Category]) {
    let selected_name = selected
        .as_deref()
        .and_then(|id| categories.iter().find(|category| category.id == id))
        .map(|category| category.name.clone())
        .unwrap_or_else(|| "Sin categoría".to_string());

    ComboBox::from_id_salt("categoria_producto")
        .selected_text(selected_name)
        .width(ui.available_width())
        .show_ui(ui, |ui| {
            if ui
                .selectable_label(selected.is_none(), "Sin categoría")
                .clicked()
            {
                *selected = None;
            }
            for category in categories.iter().filter(|category| category.active) {
                let is_selected = selected.as_deref() == Some(category.id.as_str());
                if ui
                    .selectable_label(is_selected, category.name.as_str())
                    .clicked()
                {
                    *selected = Some(category.id.clone());
                }
            }
        });
}

// ---------------------------------------------------------------------------
// Ajuste de stock
// ---------------------------------------------------------------------------

pub(super) struct StockForm {
    product_id: String,
    product_name: String,
    current_stock: Decimal,
    movement: StockMovement,
    quantity: String,
    error: Option<String>,
}

impl StockForm {
    pub(super) fn new(product: &Product) -> Self {
        Self {
            product_id: product.id.clone(),
            product_name: product.name.clone(),
            current_stock: product.stock,
            movement: StockMovement::Restock,
            quantity: String::new(),
            error: None,
        }
    }

    fn build(&self) -> Result<DbCommand, String> {
        let quantity = parse_decimal(&self.quantity, "La cantidad")?;
        if quantity <= Decimal::ZERO {
            return Err("La cantidad debe ser mayor a 0.".to_string());
        }
        Ok(DbCommand::AddStock {
            product_id: self.product_id.clone(),
            product_name: self.product_name.clone(),
            quantity,
            movement_type: self.movement.movement_type(),
            reason: self.movement.reason().to_string(),
        })
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum StockMovement {
    Restock,
    AdjustmentOut,
}

impl StockMovement {
    fn movement_type(self) -> MovementType {
        match self {
            Self::Restock => MovementType::Restock,
            Self::AdjustmentOut => MovementType::AdjustmentOut,
        }
    }

    fn reason(self) -> &'static str {
        match self {
            Self::Restock => "Resurtido desde catálogo",
            Self::AdjustmentOut => "Ajuste de salida desde catálogo",
        }
    }
}

fn stock_ui(ui: &mut Ui, form: &mut StockForm, busy: bool, outcome: &mut DialogOutcome) {
    dialog_header(
        ui,
        "Actualizar inventario",
        Some(&form.product_name),
        outcome,
    );

    Frame::new()
        .fill(SLATE_100)
        .stroke(Stroke::new(1.0, SLATE_200))
        .corner_radius(10)
        .inner_margin(Margin::same(12))
        .show(ui, |ui| {
            ui.label(RichText::new("Stock actual").color(SLATE_500).size(13.0));
            ui.label(
                RichText::new(format!(
                    "{} unidades",
                    super::format_quantity(form.current_stock)
                ))
                .size(22.0)
                .strong()
                .color(SLATE_800),
            );
        });
    ui.add_space(10.0);

    ui.columns(2, |columns| {
        let width = columns[0].available_width();
        if columns[0]
            .add(movement_button(
                "Resurtido",
                form.movement == StockMovement::Restock,
                EMERALD_BG,
                EMERALD_FG,
                width,
            ))
            .clicked()
        {
            form.movement = StockMovement::Restock;
        }
        let width = columns[1].available_width();
        if columns[1]
            .add(movement_button(
                "Ajuste salida",
                form.movement == StockMovement::AdjustmentOut,
                AMBER_BG,
                AMBER_FG,
                width,
            ))
            .clicked()
        {
            form.movement = StockMovement::AdjustmentOut;
        }
    });
    ui.add_space(8.0);

    field_label(ui, "Cantidad");
    ui.add(
        TextEdit::singleline(&mut form.quantity)
            .hint_text("0")
            .desired_width(f32::INFINITY)
            .margin(Margin::symmetric(12, 10))
            .font(FontId::proportional(22.0))
            .align(Align2::RIGHT_CENTER)
            .text_color(SLATE_800),
    );
    ui.add_space(4.0);

    if let Some(error) = &form.error {
        error_banner(ui, error);
        ui.add_space(4.0);
    }

    dialog_footer(ui, busy, "Confirmar ingreso", outcome);
}

fn movement_button(
    label: &str,
    selected: bool,
    active_background: Color32,
    active_foreground: Color32,
    width: f32,
) -> egui::Button<'static> {
    let (background, foreground) = if selected {
        (active_background, active_foreground)
    } else {
        (SLATE_100, SLATE_600)
    };
    egui::Button::new(RichText::new(label.to_string()).color(foreground).strong())
        .fill(background)
        .stroke(Stroke::new(
            1.0,
            if selected { foreground } else { SLATE_200 },
        ))
        .corner_radius(8)
        .min_size(Vec2::new(width, 38.0))
}

// ---------------------------------------------------------------------------
// Categoría
// ---------------------------------------------------------------------------

pub(super) struct CategoryForm {
    name: String,
    color: [u8; 3],
    active: bool,
    error: Option<String>,
}

impl CategoryForm {
    pub(super) fn new() -> Self {
        Self {
            name: String::new(),
            color: [0x3b, 0x82, 0xf6],
            active: true,
            error: None,
        }
    }

    fn build(&self) -> Result<DbCommand, String> {
        let name = self.name.trim();
        if name.is_empty() {
            return Err("El nombre de la categoría es obligatorio.".to_string());
        }
        Ok(DbCommand::CreateCategory(Box::new(NewCategory {
            name: name.to_string(),
            color: Some(hex_from_srgb(self.color)),
            active: Some(self.active),
        })))
    }
}

fn category_ui(ui: &mut Ui, form: &mut CategoryForm, busy: bool, outcome: &mut DialogOutcome) {
    dialog_header(ui, "Nueva categoría", None, outcome);

    field_label(ui, "Nombre *");
    text_field(ui, &mut form.name, "Ej. Abarrotes");
    ui.add_space(6.0);

    field_label(ui, "Color");
    ui.horizontal(|ui| {
        ui.color_edit_button_srgb(&mut form.color);
        ui.label(
            RichText::new(hex_from_srgb(form.color))
                .monospace()
                .color(SLATE_500),
        );
    });
    ui.add_space(6.0);

    ui.checkbox(&mut form.active, "Categoría activa");
    ui.add_space(4.0);

    if let Some(error) = &form.error {
        error_banner(ui, error);
        ui.add_space(4.0);
    }

    dialog_footer(ui, busy, "Guardar", outcome);
}

// ---------------------------------------------------------------------------
// Piezas compartidas
// ---------------------------------------------------------------------------

fn dialog_header(ui: &mut Ui, title: &str, subtitle: Option<&str>, outcome: &mut DialogOutcome) {
    ui.horizontal(|ui| {
        ui.vertical(|ui| {
            ui.label(RichText::new(title).size(22.0).strong().color(SLATE_800));
            if let Some(subtitle) = subtitle {
                ui.label(RichText::new(subtitle).color(SLATE_500));
            }
        });
        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
            if ui
                .add(egui::Button::new(RichText::new("Cerrar").color(SLATE_500)).frame(false))
                .clicked()
            {
                *outcome = DialogOutcome::Close;
            }
        });
    });
    ui.add_space(8.0);
    ui.separator();
    ui.add_space(4.0);
}

fn dialog_footer(ui: &mut Ui, busy: bool, save_label: &str, outcome: &mut DialogOutcome) {
    ui.add_space(6.0);
    ui.horizontal(|ui| {
        if ui
            .add(secondary_button("Cancelar").min_size(Vec2::new(120.0, 40.0)))
            .clicked()
        {
            *outcome = DialogOutcome::Close;
        }
        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
            let label = if busy { "Guardando..." } else { save_label };
            if ui
                .add_enabled(
                    !busy,
                    primary_button(label).min_size(Vec2::new(170.0, 40.0)),
                )
                .clicked()
            {
                *outcome = DialogOutcome::Submit;
            }
        });
    });
}

fn text_field(ui: &mut Ui, value: &mut String, hint: &str) -> egui::Response {
    ui.add(
        TextEdit::singleline(value)
            .hint_text(hint.to_string())
            .desired_width(f32::INFINITY)
            .margin(Margin::symmetric(10, 8))
            .text_color(SLATE_700),
    )
}

fn parse_decimal(value: &str, label: &str) -> Result<Decimal, String> {
    let cleaned = value.trim().replace(',', ".");
    if cleaned.is_empty() {
        return Ok(Decimal::ZERO);
    }
    cleaned
        .parse::<Decimal>()
        .map_err(|_| format!("{label}: escribe un número válido."))
}

fn non_negative(value: Decimal, label: &str) -> Result<Decimal, String> {
    if value.is_sign_negative() {
        Err(format!("{label} no puede ser negativo."))
    } else {
        Ok(value)
    }
}
