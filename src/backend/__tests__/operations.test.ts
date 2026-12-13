import { assertShiftOpen, buildTicketHtml, canCashOut, computeShiftClose, createAuditPayload, getVoidInventoryRevert } from '../operations';

describe('operations rules', () => {
    it('no permite vender sin turno abierto', () => {
        expect(() => assertShiftOpen(null)).toThrow('Debes abrir turno antes de vender.');
        expect(() => assertShiftOpen('shift-1')).not.toThrow();
    });

    it('calcula efectivo esperado y diferencia en cierre', () => {
        const result = computeShiftClose({
            openingFloat: 100,
            cashSales: 300,
            cashIn: 50,
            cashOut: 20,
            cashReturns: 30,
            countedCash: 390,
        });
        expect(result.expectedCash).toBe(400);
        expect(result.difference).toBe(-10);
    });

    it('cash out requiere permiso o override', () => {
        expect(canCashOut({ isOwner: false, canCashInOut: false, requiresOwnerOverride: true, ownerPinProvided: false }).allowed).toBe(false);
        expect(canCashOut({ isOwner: false, canCashInOut: false, requiresOwnerOverride: true, ownerPinProvided: true }).allowed).toBe(true);
        expect(canCashOut({ isOwner: false, canCashInOut: true, requiresOwnerOverride: true, ownerPinProvided: false }).allowed).toBe(true);
    });

    it('genera plantilla de impresión básica', () => {
        const html = buildTicketHtml({
            businessName: 'Tienda Demo',
            folio: 123,
            paymentMethod: 'CARD',
            paymentReference: 'AUTH-789',
            total: 250.5,
            cashierName: 'Ana',
        });
        expect(html).toContain('Tienda Demo');
        expect(html).toContain('Folio: 123');
        expect(html).toContain('AUTH-789');
        expect(html).toContain('Total: $250.50');
    });

    it('void revierte inventario solo cuando está activo', () => {
        expect(getVoidInventoryRevert(false, [{ productId: 'p1', qty: 2 }])).toEqual([]);
        expect(getVoidInventoryRevert(true, [{ productId: 'p1', qty: 2 }, { productId: 'p2', qty: 1.5 }])).toEqual([
            { productId: 'p1', increment: 2 },
            { productId: 'p2', increment: 1.5 },
        ]);
    });

    it('genera payload de auditoría', () => {
        const payload = createAuditPayload('SALE_CREATED', 'user-1', 'Venta creada');
        expect(payload.type).toBe('SALE_CREATED');
        expect(payload.actorUserId).toBe('user-1');
        expect(payload.message).toBe('Venta creada');
        expect(payload.createdAt).toBeTruthy();
    });
});
