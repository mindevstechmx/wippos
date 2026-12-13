# WipPos

Repositorio del sistema de **punto de venta (POS) WipPos** de [Mindevs.tech](https://mindevs.tech).

El proyecto se está preparando para una migración tecnológica, por lo que el código vive en dos carpetas hermanas para conservar ambas versiones:

| Carpeta | Descripción | Estado |
|---|---|---|
| [`wippos-react/`](wippos-react/) | Versión actual: Electron + React + TypeScript + Prisma/SQLite. Es la que está en producción y se empaqueta para Windows/macOS/Linux. | ✅ Activa |
| [`wippos-rust/`](wippos-rust/) | Versión objetivo de la migración a Rust. | 🚧 En planeación |

## Documentación

- Versión React: [README detallado](wippos-react/README.md), [documentación técnica](wippos-react/docs/).
- Versión Rust: [plan de migración](wippos-rust/README.md).

## Notas

- Cada carpeta es un proyecto independiente con sus propias dependencias y scripts de build.
- La base de datos de la versión en producción es local (SQLite) y no forma parte del repositorio.
