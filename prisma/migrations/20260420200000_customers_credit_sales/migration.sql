CREATE TABLE "new_Customer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

INSERT INTO "new_Customer" ("createdAt", "id", "name", "updatedAt")
SELECT "createdAt", "id", "name", "updatedAt"
FROM "Customer";

DROP TABLE "Customer";
ALTER TABLE "new_Customer" RENAME TO "Customer";

CREATE TABLE "new_Sale" (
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

INSERT INTO "new_Sale" (
    "cashierName", "folio", "id", "paymentMethod", "paymentReference", "shiftId",
    "status", "subtotal", "syncStatus", "taxes", "timestamp", "total",
    "userId", "voidAuthorizedByUserId", "voidReason", "voidedAt", "voidedByUserId"
)
SELECT
    "cashierName", "folio", "id", "paymentMethod", "paymentReference", "shiftId",
    "status", "subtotal", "syncStatus", "taxes", "timestamp", "total",
    "userId", "voidAuthorizedByUserId", "voidReason", "voidedAt", "voidedByUserId"
FROM "Sale";

DROP TABLE "Sale";
ALTER TABLE "new_Sale" RENAME TO "Sale";

CREATE UNIQUE INDEX "Sale_folio_key" ON "Sale"("folio");
