//! Tema visual compartido por las pantallas de WipPos.
//!
//! Reproduce a grandes rasgos el sistema visual de la versión React: fondo
//! claro, tarjetas blancas con borde suave y acento azul `#3b82f6`.

use eframe::egui::{
    self, Color32, CornerRadius, FontFamily, FontId, Frame, Margin, RichText, Stroke, TextStyle,
    Ui, Vec2,
};

/// Acento principal de la aplicación (`#3b82f6`).
pub const ACCENT: Color32 = Color32::from_rgb(0x3b, 0x82, 0xf6);
/// Variante oscura del acento para textos sobre fondo claro.
pub const ACCENT_DARK: Color32 = Color32::from_rgb(0x1d, 0x4e, 0xd8);

pub const WHITE: Color32 = Color32::WHITE;
pub const SLATE_50: Color32 = Color32::from_rgb(0xf8, 0xfa, 0xfc);
pub const SLATE_100: Color32 = Color32::from_rgb(0xf1, 0xf5, 0xf9);
pub const SLATE_200: Color32 = Color32::from_rgb(0xe2, 0xe8, 0xf0);
pub const SLATE_400: Color32 = Color32::from_rgb(0x94, 0xa3, 0xb8);
pub const SLATE_500: Color32 = Color32::from_rgb(0x64, 0x74, 0x8b);
pub const SLATE_600: Color32 = Color32::from_rgb(0x47, 0x55, 0x69);
pub const SLATE_700: Color32 = Color32::from_rgb(0x33, 0x41, 0x55);
pub const SLATE_800: Color32 = Color32::from_rgb(0x1e, 0x29, 0x3b);

pub const EMERALD_BG: Color32 = Color32::from_rgb(0xd1, 0xfa, 0xe5);
pub const EMERALD_FG: Color32 = Color32::from_rgb(0x04, 0x78, 0x57);
pub const ROSE_BG: Color32 = Color32::from_rgb(0xff, 0xe4, 0xe6);
pub const ROSE_FG: Color32 = Color32::from_rgb(0xbe, 0x12, 0x3c);
pub const AMBER_BG: Color32 = Color32::from_rgb(0xfe, 0xf3, 0xc7);
pub const AMBER_FG: Color32 = Color32::from_rgb(0xb4, 0x53, 0x09);

/// Aplica tipografía, colores y espaciado al contexto de egui.
pub fn configure(ctx: &egui::Context) {
    ctx.set_theme(egui::ThemePreference::Light);

    let mut visuals = egui::Visuals::light();
    visuals.panel_fill = SLATE_50;
    visuals.window_fill = WHITE;
    visuals.extreme_bg_color = SLATE_100;
    visuals.faint_bg_color = SLATE_50;
    visuals.override_text_color = Some(SLATE_800);
    visuals.selection.bg_fill = ACCENT;
    visuals.selection.stroke = Stroke::new(1.0, WHITE);
    visuals.window_stroke = Stroke::new(1.0, SLATE_200);
    visuals.widgets.inactive.bg_stroke = Stroke::new(1.0, SLATE_200);
    visuals.widgets.inactive.weak_bg_fill = SLATE_100;
    visuals.widgets.hovered.weak_bg_fill = SLATE_200;
    visuals.widgets.active.weak_bg_fill = SLATE_200;
    ctx.set_visuals(visuals);

    ctx.all_styles_mut(|style| {
        style.text_styles.insert(
            TextStyle::Heading,
            FontId::new(24.0, FontFamily::Proportional),
        );
        style
            .text_styles
            .insert(TextStyle::Body, FontId::new(15.0, FontFamily::Proportional));
        style.text_styles.insert(
            TextStyle::Button,
            FontId::new(14.5, FontFamily::Proportional),
        );
        style.text_styles.insert(
            TextStyle::Small,
            FontId::new(12.5, FontFamily::Proportional),
        );
        style.text_styles.insert(
            TextStyle::Monospace,
            FontId::new(13.5, FontFamily::Monospace),
        );
        style.spacing.item_spacing = Vec2::new(8.0, 8.0);
        style.spacing.button_padding = Vec2::new(12.0, 7.0);
        style.spacing.interact_size.y = 28.0;
    });
}

/// Tarjeta blanca con borde suave, equivalente a las tarjetas de React.
pub fn card() -> Frame {
    Frame::new()
        .fill(WHITE)
        .stroke(Stroke::new(1.0, SLATE_200))
        .corner_radius(12)
        .inner_margin(Margin::same(16))
}

/// Marco de los diálogos modales.
pub fn dialog_frame() -> Frame {
    Frame::new()
        .fill(WHITE)
        .stroke(Stroke::new(1.0, SLATE_200))
        .corner_radius(16)
        .inner_margin(Margin::same(24))
}

/// Botón principal (fondo azul, texto blanco).
pub fn primary_button(text: impl Into<String>) -> egui::Button<'static> {
    egui::Button::new(RichText::new(text.into()).color(WHITE).strong())
        .fill(ACCENT)
        .corner_radius(8)
        .min_size(Vec2::new(0.0, 36.0))
}

/// Botón secundario (fondo gris claro, texto oscuro).
pub fn secondary_button(text: impl Into<String>) -> egui::Button<'static> {
    egui::Button::new(RichText::new(text.into()).color(SLATE_600).strong())
        .fill(SLATE_100)
        .stroke(Stroke::new(1.0, SLATE_200))
        .corner_radius(8)
        .min_size(Vec2::new(0.0, 36.0))
}

/// Pestaña de la barra de secciones.
pub fn tab_button(text: &str, selected: bool) -> egui::Button<'static> {
    let text_color = if selected { WHITE } else { SLATE_600 };
    let fill = if selected { ACCENT } else { SLATE_100 };
    egui::Button::new(RichText::new(text.to_string()).color(text_color).strong())
        .fill(fill)
        .stroke(Stroke::new(1.0, if selected { ACCENT } else { SLATE_200 }))
        .corner_radius(8)
        .min_size(Vec2::new(96.0, 34.0))
}

/// Etiqueta pequeña en mayúsculas para los formularios.
pub fn field_label(ui: &mut Ui, text: &str) {
    ui.label(RichText::new(text).size(13.0).strong().color(SLATE_500));
}

/// Etiqueta con relleno de color (stock, estados, categorías).
pub fn badge(ui: &mut Ui, text: impl Into<String>, background: Color32, foreground: Color32) {
    Frame::new()
        .fill(background)
        .corner_radius(CornerRadius::same(10))
        .inner_margin(Margin::symmetric(8, 2))
        .show(ui, |ui| {
            ui.label(
                RichText::new(text.into())
                    .color(foreground)
                    .size(13.0)
                    .strong(),
            );
        });
}

/// Cintillo rojo para errores dentro de un formulario.
pub fn error_banner(ui: &mut Ui, message: &str) {
    Frame::new()
        .fill(ROSE_BG)
        .stroke(Stroke::new(1.0, ROSE_FG.gamma_multiply(0.35)))
        .corner_radius(8)
        .inner_margin(Margin::symmetric(12, 8))
        .show(ui, |ui| {
            ui.label(RichText::new(message).color(ROSE_FG).strong());
        });
}

/// Interpreta un color `#rrggbb` de la base y cae al acento si es inválido.
pub fn category_color(value: &str) -> Color32 {
    parse_hex_color(value).unwrap_or(ACCENT)
}

/// Convierte `#rrggbb` (con o sin `#`) a un color de egui.
pub fn parse_hex_color(value: &str) -> Option<Color32> {
    let trimmed = value.trim();
    let hex = trimmed.strip_prefix('#').unwrap_or(trimmed);
    if hex.len() != 6 || !hex.is_ascii() {
        return None;
    }
    let red = u8::from_str_radix(&hex[0..2], 16).ok()?;
    let green = u8::from_str_radix(&hex[2..4], 16).ok()?;
    let blue = u8::from_str_radix(&hex[4..6], 16).ok()?;
    Some(Color32::from_rgb(red, green, blue))
}

/// Serializa un color RGB al formato `#rrggbb` que guarda la base.
pub fn hex_from_srgb(color: [u8; 3]) -> String {
    format!("#{:02x}{:02x}{:02x}", color[0], color[1], color[2])
}
