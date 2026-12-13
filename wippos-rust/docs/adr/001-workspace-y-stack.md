# ADR-001: Workspace y stack de la versión Rust

- **Estado:** aceptado
- **Fecha:** 2026-12-13

## Contexto

WipPos se migra de Electron/React/Prisma-SQLite a una aplicación nativa en Rust con egui. Se necesita una base compilable que permita trabajo en paralelo (dominio, UI, impresión, sincronización) sin romper la versión en producción (`wippos-react/`).

## Decisión

- Workspace Cargo con cuatro crates: `wippos-core`, `wippos-printing`, `wippos-sync` y `wippos-app` (binario eframe).
- `eframe`/`egui` 0.38 como framework de UI; `rusqlite` 0.44 con `bundled` para SQLite embebido.
- Edición 2024 y toolchain `stable` fijado por `rust-toolchain.toml` con `rustfmt` y `clippy`.
- Dinero con `rust_decimal`, IDs con `uuid` v4 (texto) y fechas con `chrono`.
- La base de datos conserva el esquema Prisma actual para permitir migración directa de datos.

## Consecuencias

- La UI no puede bloquearse con acceso a datos: las consultas van por hilos/worker (se define en ADR posterior).
- `rusqlite` bundled compila SQLite con el proyecto, sin dependencias del sistema.
- Cada crate puede probarse y evolucionar por separado.
