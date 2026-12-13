export type SaleStockItem = {
    id: string;
    name: string;
    stock: number;
    qtyRequested: number;
};

export const assertStockForSale = (inventoryEnabled: boolean, items: SaleStockItem[]) => {
    if (!inventoryEnabled) {
        return;
    }

    for (const item of items) {
        if (item.stock < item.qtyRequested) {
            throw new Error(`Stock insuficiente para ${item.name}. Disponible: ${item.stock}`);
        }
    }
};

export type ReturnCheckItem = {
    saleItemId: string;
    soldQuantity: number;
    alreadyReturned: number;
    requestedReturn: number;
};

export const assertValidReturnQuantities = (items: ReturnCheckItem[]) => {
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
