#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use eframe::egui;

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

fn main() -> eframe::Result {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1280.0, 800.0])
            .with_min_inner_size([1024.0, 700.0])
            .with_title("WipPos"),
        ..Default::default()
    };

    eframe::run_native(
        "WipPos",
        options,
        Box::new(|_cc| Ok(Box::new(WipPosApp::default()))),
    )
}

#[derive(Default)]
struct WipPosApp {
    selected_section: usize,
}

impl eframe::App for WipPosApp {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        egui::Panel::left("navegacion")
            .resizable(false)
            .exact_size(220.0)
            .show(ui, |ui| {
                ui.add_space(16.0);
                ui.heading("WipPos");
                ui.label(
                    egui::RichText::new("Versión Rust (en desarrollo)")
                        .small()
                        .weak(),
                );
                ui.separator();
                ui.add_space(8.0);

                for (index, section) in SECTIONS.iter().enumerate() {
                    let selected = self.selected_section == index;
                    if ui.selectable_label(selected, *section).clicked() {
                        self.selected_section = index;
                    }
                }
            });

        egui::CentralPanel::default().show(ui, |ui| {
            ui.heading(SECTIONS[self.selected_section]);
            ui.separator();
            ui.label(
                "Módulo en construcción. La paridad funcional con la versión React \
                 se implementa por fases según MIGRATION_PLAN.md.",
            );
        });
    }
}
