#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod db;
mod screens;
mod theme;

use std::path::PathBuf;

use eframe::egui::{
    self, Align, Align2, CornerRadius, FontId, Frame, Label, Layout, Margin, RichText, Sense,
    Stroke, Ui, Vec2,
};
use rusqlite::Connection;

use crate::db::DbClient;
use crate::screens::catalog::CatalogState;
use crate::theme::{
    ACCENT, ACCENT_DARK, ROSE_BG, ROSE_FG, SLATE_50, SLATE_200, SLATE_400, SLATE_500, SLATE_600,
    SLATE_800, WHITE, card, configure,
};

const SECTIONS: [&str; 10] = [
    "Panel de control",
    "Caja",
    "Catálogo",
    "Ventas",
    "Clientes",
    "Turnos / Caja",
    "Movimientos caja",
    "Reportes",
    "Configuración",
    "Ayuda",
];

/// Sección que abre la aplicación (la primera pantalla migrada).
const CATALOG_SECTION: usize = 2;

fn main() -> eframe::Result {
    let database_path = resolve_database_path();
    let database = wippos_core::open_and_migrate(&database_path);

    let options = eframe::NativeOptions {
        // OpenGL (glow) evita el crash del driver Vulkan de Intel (`igvk64.dll`,
        // 31.0.101.2140) que provocaba wgpu por defecto en este equipo. La
        // alternativa verificada era `WGPU_BACKEND=dx12`; glow no depende de
        // variables de entorno.
        renderer: eframe::Renderer::Glow,
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1280.0, 800.0])
            .with_min_inner_size([1024.0, 700.0])
            .with_title("WipPos"),
        ..Default::default()
    };

    eframe::run_native(
        "WipPos",
        options,
        Box::new(move |cc| {
            configure(&cc.egui_ctx);
            Ok(Box::new(WipPosApp::new(cc, database, database_path)))
        }),
    )
}

/// Resuelve la ruta de la base: `WIPPOS_DB` o `%APPDATA%\WipPos\data\dev.db`.
fn resolve_database_path() -> PathBuf {
    if let Some(explicit) = std::env::var_os("WIPPOS_DB").filter(|value| !value.is_empty()) {
        let path = PathBuf::from(explicit);
        create_parent_directory(&path);
        return path;
    }

    let base = std::env::var_os("APPDATA")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    let directory = base.join("WipPos").join("data");
    let _ = std::fs::create_dir_all(&directory);
    directory.join("dev.db")
}

fn create_parent_directory(path: &std::path::Path) {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        let _ = std::fs::create_dir_all(parent);
    }
}

struct WipPosApp {
    section: usize,
    catalog: CatalogState,
    database: Option<DbClient>,
    database_path: PathBuf,
    database_error: Option<String>,
}

impl WipPosApp {
    fn new(
        cc: &eframe::CreationContext<'_>,
        database: Result<Connection, wippos_core::CoreError>,
        database_path: PathBuf,
    ) -> Self {
        let mut app = Self {
            section: CATALOG_SECTION,
            catalog: CatalogState::default(),
            database: None,
            database_path,
            database_error: None,
        };

        match database {
            Ok(connection) => match DbClient::spawn(connection, cc.egui_ctx.clone()) {
                Ok(mut client) => {
                    app.catalog.request_load(&mut client);
                    app.database = Some(client);
                }
                Err(error) => {
                    app.database_error =
                        Some(format!("No se pudo iniciar el hilo de datos: {error}"));
                }
            },
            Err(error) => {
                app.database_error = Some(error.to_string());
            }
        }

        app
    }

    fn sidebar(&mut self, ui: &mut Ui) {
        ui.add_space(10.0);
        ui.horizontal(|ui| {
            let (rect, _) = ui.allocate_exact_size(Vec2::splat(34.0), Sense::hover());
            ui.painter()
                .rect_filled(rect, CornerRadius::same(10), ACCENT);
            ui.painter().text(
                rect.center(),
                Align2::CENTER_CENTER,
                "W",
                FontId::proportional(19.0),
                WHITE,
            );
            ui.vertical(|ui| {
                ui.label(RichText::new("WipPos").size(19.0).strong().color(SLATE_800));
                ui.label(RichText::new("Versión Rust").size(11.0).color(SLATE_400));
            });
        });
        ui.add_space(12.0);
        ui.separator();
        ui.add_space(6.0);

        for (index, section) in SECTIONS.iter().enumerate() {
            if nav_item(ui, self.section == index, section).clicked() {
                self.section = index;
            }
        }

        ui.with_layout(Layout::bottom_up(Align::LEFT), |ui| {
            ui.add_space(4.0);
            ui.add(
                Label::new(
                    RichText::new(format!("BD: {}", self.database_path.display()))
                        .size(10.0)
                        .color(SLATE_400),
                )
                .wrap(),
            );
            ui.label(
                RichText::new(env!("CARGO_PKG_VERSION"))
                    .size(10.0)
                    .color(SLATE_400),
            );
        });
    }
}

impl eframe::App for WipPosApp {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let now = ui.input(|input| input.time);

        if let Some(database) = &mut self.database {
            for reply in database.poll() {
                self.catalog.handle_reply(reply, now);
            }
        }

        egui::Panel::left("navegacion")
            .resizable(false)
            .exact_size(220.0)
            .frame(
                Frame::new()
                    .fill(WHITE)
                    .stroke(Stroke::new(1.0, SLATE_200))
                    .inner_margin(Margin::symmetric(12, 8)),
            )
            .show(ui, |ui| self.sidebar(ui));

        egui::CentralPanel::default()
            .frame(
                Frame::new()
                    .fill(SLATE_50)
                    .inner_margin(Margin::symmetric(24, 16)),
            )
            .show(ui, |ui| {
                if let Some(message) = self.database_error.clone() {
                    database_error_screen(ui, &message, &self.database_path);
                } else if self.section == CATALOG_SECTION {
                    if let Some(database) = &mut self.database {
                        self.catalog.show(ui, database);
                    } else {
                        database_error_screen(
                            ui,
                            "La conexión con la base de datos no está disponible.",
                            &self.database_path,
                        );
                    }
                } else {
                    placeholder(ui, SECTIONS[self.section]);
                }
            });
    }
}

fn nav_item(ui: &mut Ui, selected: bool, label: &str) -> egui::Response {
    let text = RichText::new(label)
        .size(14.5)
        .color(if selected { WHITE } else { SLATE_600 })
        .strong();
    let button = egui::Button::new(text)
        .corner_radius(8)
        .min_size(Vec2::new(ui.available_width(), 36.0));
    let button = if selected {
        button.fill(ACCENT).stroke(Stroke::NONE)
    } else {
        button
    };
    ui.add(button)
}

fn placeholder(ui: &mut Ui, section: &str) {
    ui.add_space(6.0);
    ui.label(RichText::new(section).size(26.0).strong().color(SLATE_800));
    ui.label(RichText::new("Módulo en construcción.").color(SLATE_500));
    ui.add_space(14.0);
    card().show(ui, |ui| {
        ui.label(
            RichText::new(
                "La paridad funcional con la versión React se implementa por fases \
                 según MIGRATION_PLAN.md.",
            )
            .color(SLATE_600),
        );
        ui.add_space(6.0);
        ui.label(
            RichText::new("Disponible en esta compilación: Catálogo.")
                .color(ACCENT_DARK)
                .strong(),
        );
    });
}

fn database_error_screen(ui: &mut Ui, message: &str, path: &std::path::Path) {
    ui.add_space(24.0);
    ui.label(
        RichText::new("No se pudo abrir la base de datos")
            .size(24.0)
            .strong()
            .color(ROSE_FG),
    );
    ui.add_space(8.0);
    Frame::new()
        .fill(ROSE_BG)
        .stroke(Stroke::new(1.0, ROSE_FG.gamma_multiply(0.35)))
        .corner_radius(10)
        .inner_margin(Margin::same(14))
        .show(ui, |ui| {
            ui.label(RichText::new(message).color(ROSE_FG).strong());
        });
    ui.add_space(10.0);
    ui.label(RichText::new(format!("Ruta: {}", path.display())).color(SLATE_500));
    ui.add_space(6.0);
    ui.label(
        RichText::new(
            "Verifica que la carpeta exista, que tengas permisos de escritura y que \
             otra instancia de WipPos no esté usando la base.",
        )
        .color(SLATE_500),
    );
    ui.add_space(10.0);
    ui.label(
        RichText::new("También puedes definir la variable WIPPOS_DB con otra ruta.")
            .color(SLATE_400),
    );
}
