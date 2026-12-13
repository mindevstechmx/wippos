export const assertStockForSale = (inventoryEnabled, items) => {
    if (!inventoryEnabled) {
        return;
    }
    for (const item of items) {
        if (item.stock < item.qtyRequested) {
            throw new Error(`Stock insuficiente para ${item.name}. Disponible: ${item.stock}`);
        }
    }
};
export const assertValidReturnQuantities = (items) => {
    for (const item of items) {
        if (!Number.isFinite(item.requestedReturn) || item.requestedReturn <= 0) {
            throw new Error('Cantidad de devolución inválida.');
        }
        const maxAllowed = item.soldQuantity - item.alreadyReturned;
        if (item.requestedReturn > maxAllowed) {
            throw new Error(`No se puede devolver más de lo vendido para ${item.saleItemId}. Máximo: ${maxAllowed}`);
        }
    }
};
