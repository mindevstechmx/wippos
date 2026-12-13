import { assertStockForSale, assertValidReturnQuantities } from '../salesRules';

describe('salesRules', () => {
    it('inventory ON valida stock insuficiente', () => {
        expect(() => assertStockForSale(true, [
            { id: 'p1', name: 'Producto', stock: 1, qtyRequested: 2 }
        ])).toThrow(/Stock insuficiente/);
    });

    it('inventory OFF no valida stock insuficiente', () => {
        expect(() => assertStockForSale(false, [
            { id: 'p1', name: 'Producto', stock: 1, qtyRequested: 2 }
        ])).not.toThrow();
    });

    it('devolucion no permite exceder cantidad vendida', () => {
        expect(() => assertValidReturnQuantities([
            { saleItemId: 'si-1', soldQuantity: 3, alreadyReturned: 1, requestedReturn: 3 }
        ])).toThrow(/No se puede devolver más de lo vendido/);
    });
});
