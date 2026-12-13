# Resumen de Estado - WipPos

### 📌 Resumen Arquitectónico
WipPos es un sistema de Punto de Venta **Offline-First** construido con:
*   **Frontend:** React 18, Vite, TypeScript, TailwindCSS y Lucide React (iconografía).
*   **Backend / Contenedor:** Electron (empaquetando la app de React).
*   **Base de Datos Local:** SQLite integrado mediante **Prisma ORM**.
*   **Comunicación:** El frontend se comunica con la base de datos a través de canales IPC (`ipcRenderer` / `ipcMain`) definidos en `preload.ts` y gestionados en `main.ts`.

### 🧩 Módulos Funcionales Activos (UI)

La aplicación cuenta con un menú lateral de navegación global permanente que conecta 4 módulos principales:

**1. Ventas / POS (Ruta `/`)**
*   Interfaz de caja registradora táctil dividida en dos paneles.
*   Panel izquierdo: Barra de búsqueda (con atajo F10 planeado) y cuadrícula visual de productos.
*   Panel derecho: "Ticket Actual" con lista de artículos, cantidades, subtotal y total.
*   Incluye un teclado numérico (Numpad) en pantalla y botones de acción ("Espera" y "Cobrar"). *Actualmente la función de cobro simula limpiar el carrito y emitir una alerta, pendiente de integración real con el hardware de impresión/cajón.*

**2. Catálogo de Productos (Ruta `/products`)**
*   Tabla avanzada que lista todo el inventario extraído directamente de la base de datos SQLite (Prisma).
*   Incluye un buscador con *debounce* (búsqueda en tiempo real sin saturar la BD).
*   Modal superpuesto "Añadir Producto" (Soft UI) totalmente funcional que inserta productos reales usando el endpoint IPC `add-product`.
*   Soporta edición continua y flujo de eliminación (`delete-product`) con diálogos de confirmación.

**3. Resurtido de Inventario (Ruta `/inventory`)**
*   Panel de gestión rápida de stock.
*   Buscador dinámico que permite encontrar un producto y visualizar su stock actual.
*   Formulario para ingresar una "Cantidad a Agregar" y registrar el movimiento.
*   Panel derecho de "Movimientos Recientes" que muestra el historial de resurtidos extraído de una nueva tabla `InventoryMovement` en Prisma, actualizándose en tiempo real mediante `get-inventory-movements`.

**4. Dashboard (Ruta `/dashboard`)**
*   Panel de control gerencial con tarjetas de métricas clave (Ventas del día, Transacciones, Usuarios activos, Alertas de inventario bajo).
*   Tablas resumen para "Ventas Recientes" y "Productos Estrella".
*   *(Nota: Parte de los datos numéricos del dashboard siguen siendo mock-ups o maquetas visuales para futura integración de analíticas reales).*

### 🗄️ Estructura de Base de Datos y Endpoints (Prisma)
El esquema (`schema.prisma`) cuenta con los modelos principales: `User`, `Product`, `Customer`, `Credit`, `CreditPayment`, `Sale` y el recién agregado `InventoryMovement`.

Están implementados y testeados los siguientes "Handlers" en el Main Process (`main.ts`):
*   `get-products` / `add-product` / `update-product` / `delete-product`
*   `add-inventory-movement` (que actualiza el stock del modelo `Product` de forma atómica usando `$transaction`)
*   `get-inventory-movements`

### ⚙️ Características Subyacentes y Trabajo Futuro
*   **Sistema de Sincronización:** El esquema de base de datos incluye campos de `syncStatus` (SYNCED/PENDING) y existe un archivo `syncQueue.ts`, lo que indica que el software está preparado para conectarse a una nube centralizada en segundo plano para sincronizar inventarios entre sucursales.
*   **Módulo Offline:** WipPos corre enteramente de forma nativa e independiente sin requerir internet para operar las ventas.
*   **Autenticación:** Existen archivos como `authMiddleware.ts` y roles de usuario, pero el login *front-facing* actualmente está anulado/saltado para facilitar el entorno de desarrollo fluido.

---
### 🚀 Novedades de la "Ultimate Operational & Analytics Suite"

Se han completado e integrado exitosamente los siguientes módulos adicionales al núcleo de WipPos:

**1. Operatividad con Productos a Granel (Pesables)**
* Al catálogo de productos se añadió un interruptor para marcar productos de "venta fraccionada". 
* En el módulo de Ventas (POS), cuando el cajero selecciona un producto a granel (por ejemplo "Jamón Fino"), un mini-modal táctil permite ingresar fracciones (cantidades como `0.250`). El carrito calcula el costo unitario sobre la fracción exacta proporcionada.

**2. Modal Avanzado de Cobro (Checkout Flow)**
* El proceso ciego de venta fue reemplazado por un modal enfocado al cierre de transacción y cálculo de cambio.
* Cuenta con opciones de pago rápido (Efectivo, Tarjeta, Transferencia).
* Al abrirse en modo Efectivo, el cajero puede dictaminar cuánto dinero entrega el cliente y visualizar inmediatamente el cálculo visual del balance (para prevenir déficit) o el cambio exacto a entregar.

**3. Reportes Analíticos de Utilidad Real (Nuevo Módulo `/reports`)**
* Los `SaleItem` ahora guardan retrospectivamente su propio `purchasePrice` a la hora que se genera la orden para prevenir desfasaje futuro en los costos del producto.
* Implementación de Dashboard Analítico que procesa la base total de ventas contra los gastos de operación (`Expenses`).
* Muestra las utilidades en gráficas proporcionales (Ingresos Totales vs Gastos vs Utilidad Neta Real) y despliega la tabla inteligente con el Top 10 de productos ordenados por el mayor margen de ganancia dejada al negocio (Rentabilidad).

**4. Autoconfiguración y Self-Healing de la Base de Datos**
* **Self-Healing Backup**: A partir de ahora, cada que Electron levanta la aplicación, el proceso subyacente de `main.ts` valida la integridad de la base `dev.db` de Prisma y clona de forma automatizada un nuevo respaldo cronológico dentro de un directorio de copias de seguridad local. Esto funge como prevención contra posible corrupción de BD en comercios activos.
* El modelo de Configuración (`Config`) fue rediseñado y expuesto por IPC para aceptar métricas como símbolo de Moneda (`currencySymbol`) o Formato Local.
