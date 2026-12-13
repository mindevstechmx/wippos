-- Migracion inicial de WipPos (version Rust).
--
-- Espejo del esquema Prisma que vive en wippos-react/prisma/migrations:
--   * 202603040001_baseline_existing
--   * 202603040002_phase1_ops_models
--   * 20260420134000_installation_state
--   * 20260420183000_product_categories
--   * 20260420200000_customers_credit_sales
--   * 20260421150000_add_operational_indexes
--
-- Cualquier cambio de esquema requiere un ADR aprobado por el arquitecto.
--
-- Convenciones compatibles con Prisma (SQLite):
--   * IDs: TEXT con UUID v4.
--   * Booleanos: BOOLEAN con DEFAULT true/false (se persisten como 0/1).
--   * Fechas: columnas DATETIME con milisegundos desde la epoca Unix (UTC),
--     que es el formato que escribe el cliente Prisma en las bases actuales.
--     Por eso el codigo Rust siempre envia el valor (no usa CURRENT_TIMESTAMP).
--   * Dinero y cantidades: REAL, leidos y escritos con rust_decimal.

CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "pinHash" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "canDiscount" BOOLEAN NOT NULL DEFAULT false,
    "canChangePrice" BOOLEAN NOT NULL DEFAULT false,
    "canReturn" BOOLEAN NOT NULL DEFAULT true,
    "canVoidSale" BOOLEAN NOT NULL DEFAULT false,
    "canCashInOut" BOOLEAN NOT NULL DEFAULT false,
    "canViewHistory" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE TABLE "Category" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#3b82f6',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE TABLE "Product" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "categoryId" TEXT,
    "purchasePrice" REAL NOT NULL,
    "salePrice" REAL NOT NULL,
    "stock" REAL NOT NULL,
    "decimalQuantity" BOOLEAN NOT NULL DEFAULT false,
    "saleUnit" TEXT NOT NULL DEFAULT 'PIECES',
    "lowStockThreshold" REAL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "Customer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE TABLE "Credit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "customerId" TEXT NOT NULL,
    "pendingBalance" REAL NOT NULL,
    "creditLimit" REAL NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Credit_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "CreditPayment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "creditId" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditPayment_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "Credit" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "Shift" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "openedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" DATETIME,
    "openingFloat" REAL NOT NULL,
    "closingCount" REAL,
    "expectedCash" REAL,
    "difference" REAL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    CONSTRAINT "Shift_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "Sale" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "folio" INTEGER NOT NULL,
    "userId" TEXT,
    "customerId" TEXT,
    "cashierName" TEXT,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "subtotal" REAL NOT NULL,
    "taxes" REAL NOT NULL,
    "total" REAL NOT NULL,
    "pendingAmount" REAL NOT NULL DEFAULT 0,
    "paymentMethod" TEXT NOT NULL,
    "paymentReference" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NORMAL',
    "voidedAt" DATETIME,
    "voidReason" TEXT,
    "voidedByUserId" TEXT,
    "voidAuthorizedByUserId" TEXT,
    "shiftId" TEXT,
    "syncStatus" TEXT NOT NULL DEFAULT 'PENDING',
    CONSTRAINT "Sale_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Sale_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Sale_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "SaleItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "saleId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" REAL NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'PIECES',
    "price" REAL NOT NULL,
    "purchasePrice" REAL NOT NULL DEFAULT 0,
    "total" REAL NOT NULL,
    CONSTRAINT "SaleItem_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SaleItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "SaleReturn" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "saleId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "totalReturned" REAL NOT NULL,
    "createdBy" TEXT,
    "shiftId" TEXT,
    "paymentMethod" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SaleReturn_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SaleReturn_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "SaleReturnItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "saleReturnId" TEXT NOT NULL,
    "saleItemId" TEXT NOT NULL,
    "quantity" REAL NOT NULL,
    "total" REAL NOT NULL,
    CONSTRAINT "SaleReturnItem_saleReturnId_fkey" FOREIGN KEY ("saleReturnId") REFERENCES "SaleReturn" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SaleReturnItem_saleItemId_fkey" FOREIGN KEY ("saleItemId") REFERENCES "SaleItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "Expense" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "concept" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "date" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "categoryId" TEXT NOT NULL,
    "ticketPhotoPath" TEXT
);

CREATE TABLE "Config" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "branchId" TEXT NOT NULL,
    "apiKey" TEXT NOT NULL,
    "installationCompleted" BOOLEAN NOT NULL DEFAULT false,
    "installedAt" DATETIME,
    "ticketHeader" TEXT NOT NULL,
    "ticketFooter" TEXT NOT NULL,
    "themeColors" TEXT NOT NULL,
    "currencySymbol" TEXT NOT NULL DEFAULT '$',
    "decimalLocale" TEXT NOT NULL DEFAULT 'es-MX',
    "businessName" TEXT,
    "businessPhone" TEXT,
    "businessAddress" TEXT,
    "businessRfc" TEXT,
    "updatedAt" DATETIME NOT NULL
);

CREATE TABLE "InventoryMovement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productId" TEXT NOT NULL,
    "quantity" REAL NOT NULL,
    "movementType" TEXT NOT NULL DEFAULT 'RESTOCK',
    "reason" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'PIECES',
    "userId" TEXT,
    "relatedSaleId" TEXT,
    "relatedReturnId" TEXT,
    "shiftId" TEXT,
    "date" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "syncStatus" TEXT NOT NULL DEFAULT 'PENDING',
    CONSTRAINT "InventoryMovement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "CashMovement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shiftId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "authorizedByUserId" TEXT,
    "type" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CashMovement_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CashMovement_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CashMovement_authorizedByUserId_fkey" FOREIGN KEY ("authorizedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "actorUserId" TEXT,
    "authorizedByUserId" TEXT,
    "entityType" TEXT,
    "entityId" TEXT,
    "shiftId" TEXT,
    "details" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "AuditEvent_authorizedByUserId_fkey" FOREIGN KEY ("authorizedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "AuditEvent_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "VoidSale" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "saleId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "authorizedByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VoidSale_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE UNIQUE INDEX "Product_sku_key" ON "Product"("sku");
CREATE UNIQUE INDEX "Category_name_key" ON "Category"("name");
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");
CREATE UNIQUE INDEX "Sale_folio_key" ON "Sale"("folio");
CREATE UNIQUE INDEX "Credit_customerId_key" ON "Credit"("customerId");
CREATE UNIQUE INDEX "Config_branchId_key" ON "Config"("branchId");
CREATE UNIQUE INDEX "VoidSale_saleId_key" ON "VoidSale"("saleId");

CREATE INDEX "Sale_timestamp_idx" ON "Sale"("timestamp");
CREATE INDEX "Sale_status_timestamp_idx" ON "Sale"("status", "timestamp");
CREATE INDEX "Sale_shiftId_timestamp_idx" ON "Sale"("shiftId", "timestamp");
CREATE INDEX "Sale_customerId_timestamp_idx" ON "Sale"("customerId", "timestamp");

CREATE INDEX "SaleReturn_createdAt_idx" ON "SaleReturn"("createdAt");
CREATE INDEX "SaleReturn_saleId_createdAt_idx" ON "SaleReturn"("saleId", "createdAt");
CREATE INDEX "SaleReturn_shiftId_createdAt_idx" ON "SaleReturn"("shiftId", "createdAt");

CREATE INDEX "CreditPayment_creditId_timestamp_idx" ON "CreditPayment"("creditId", "timestamp");

CREATE INDEX "Expense_date_idx" ON "Expense"("date");
CREATE INDEX "Expense_categoryId_date_idx" ON "Expense"("categoryId", "date");

CREATE INDEX "InventoryMovement_date_idx" ON "InventoryMovement"("date");
CREATE INDEX "InventoryMovement_productId_date_idx" ON "InventoryMovement"("productId", "date");
CREATE INDEX "InventoryMovement_relatedSaleId_idx" ON "InventoryMovement"("relatedSaleId");
CREATE INDEX "InventoryMovement_shiftId_date_idx" ON "InventoryMovement"("shiftId", "date");

CREATE INDEX "Shift_status_openedAt_idx" ON "Shift"("status", "openedAt");
CREATE INDEX "Shift_userId_openedAt_idx" ON "Shift"("userId", "openedAt");
CREATE INDEX "Shift_closedAt_idx" ON "Shift"("closedAt");

CREATE INDEX "CashMovement_createdAt_idx" ON "CashMovement"("createdAt");
CREATE INDEX "CashMovement_shiftId_createdAt_idx" ON "CashMovement"("shiftId", "createdAt");
CREATE INDEX "CashMovement_type_createdAt_idx" ON "CashMovement"("type", "createdAt");
CREATE INDEX "CashMovement_actorUserId_createdAt_idx" ON "CashMovement"("actorUserId", "createdAt");

CREATE INDEX "AuditEvent_createdAt_idx" ON "AuditEvent"("createdAt");
CREATE INDEX "AuditEvent_type_createdAt_idx" ON "AuditEvent"("type", "createdAt");
CREATE INDEX "AuditEvent_actorUserId_createdAt_idx" ON "AuditEvent"("actorUserId", "createdAt");
CREATE INDEX "AuditEvent_shiftId_createdAt_idx" ON "AuditEvent"("shiftId", "createdAt");
