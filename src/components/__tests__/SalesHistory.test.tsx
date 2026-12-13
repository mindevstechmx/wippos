import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SalesHistory } from '../SalesHistory';
import { AppSettingsProvider } from '@/context/AppSettingsContext';
import { AuthProvider } from '@/context/AuthContext';

const renderHistory = () => render(
    <AuthProvider>
        <AppSettingsProvider>
            <SalesHistory />
        </AppSettingsProvider>
    </AuthProvider>
);

describe('SalesHistory returns', () => {
    beforeEach(() => {
        localStorage.setItem('wippos-session', JSON.stringify({ id: 'owner-1', name: 'Dueño', role: 'OWNER' }));
        (window as any).electronAPI = {
            getActiveUsers: vi.fn().mockResolvedValue([{ id: 'owner-1', name: 'Dueño', role: 'OWNER', active: true }]),
            getSales: vi.fn().mockResolvedValue({
                page: 1,
                pageSize: 20,
                total: 1,
                rows: [{
                    id: 'sale-1',
                    folio: 123,
                    timestamp: new Date().toISOString(),
                    total: 100,
                    paymentMethod: 'CARD',
                    paymentReference: 'TX-1',
                    cashierName: 'Caja',
                    status: 'NORMAL',
                }],
            }),
            getSaleDetail: vi.fn().mockResolvedValue({
                id: 'sale-1',
                folio: 123,
                timestamp: new Date().toISOString(),
                subtotal: 86,
                taxes: 14,
                total: 100,
                paymentMethod: 'CARD',
                paymentReference: 'TX-1',
                items: [{
                    id: 'si-1',
                    quantity: 2,
                    price: 50,
                    total: 100,
                    product: { name: 'Producto A', decimalQuantity: false },
                    returnItems: [],
                }],
                returns: [],
            }),
            createSaleReturn: vi.fn(),
        };
    });

    it('no permite devolver más cantidad de la vendida', async () => {
        renderHistory();

        const row = await screen.findByText('123');
        fireEvent.click(row);

        await screen.findByText('Venta #123');
        fireEvent.click(screen.getByRole('button', { name: /Devolver/i }));

        const qtyInput = await screen.findByTestId('return-qty-si-1');
        fireEvent.change(qtyInput, { target: { value: '3' } });
        fireEvent.click(screen.getByRole('button', { name: 'Confirmar devolución' }));

        await waitFor(() => {
            expect(screen.getByText('No puedes devolver más cantidad de la vendida.')).toBeInTheDocument();
            expect((window as any).electronAPI.createSaleReturn).not.toHaveBeenCalled();
        });
    });
});
