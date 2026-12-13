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
