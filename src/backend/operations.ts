export type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER';

export type ShiftCloseInput = {
    openingFloat: number;
    cashSales: number;
    cashIn: number;
    cashOut: number;
    cashReturns: number;
    countedCash: number;
};

export const assertShiftOpen = (shiftId: string | null | undefined) => {
    if (!shiftId) {
        throw new Error('Debes abrir turno antes de vender.');
    }
};

export const computeShiftClose = (input: ShiftCloseInput) => {
    const expectedCash = input.openingFloat + input.cashSales + input.cashIn - input.cashOut - input.cashReturns;
    const difference = input.countedCash - expectedCash;
    return { expectedCash, difference };
};

export const canCashOut = (params: {
    isOwner: boolean;
    canCashInOut: boolean;
    requiresOwnerOverride: boolean;
    ownerPinProvided: boolean;
}) => {
    if (params.isOwner || params.canCashInOut) {
        return { allowed: true, requiresOverride: false };
    }
    if (params.requiresOwnerOverride && params.ownerPinProvided) {
        return { allowed: true, requiresOverride: true };
    }
    return { allowed: false, requiresOverride: params.requiresOwnerOverride };
};

export const buildTicketHtml = (payload: {
    businessName: string;
    folio: number;
    paymentMethod: PaymentMethod;
    paymentReference?: string | null;
    total: number;
    cashierName: string;
}) => {
    return `<!doctype html><html><body><h3>${payload.businessName}</h3><p>Folio: ${payload.folio}</p><p>Cajero: ${payload.cashierName}</p><p>Método: ${payload.paymentMethod}</p><p>Referencia: ${payload.paymentReference || '-'}</p><p>Total: $${payload.total.toFixed(2)}</p></body></html>`;
};

export const getVoidInventoryRevert = (inventoryEnabled: boolean, items: Array<{ productId: string; qty: number }>) => {
    if (!inventoryEnabled) {
        return [];
    }
    return items.map(item => ({ productId: item.productId, increment: Math.abs(item.qty) }));
};

export const createAuditPayload = (type: string, actorUserId: string, message: string) => ({
    type,
    actorUserId,
    message,
    createdAt: new Date().toISOString(),
});
