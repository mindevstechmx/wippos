import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { POS } from '../POS';
import { AppSettingsProvider } from '@/context/AppSettingsContext';
import { AuthProvider } from '@/context/AuthContext';

const products = [
    {
        id: 'p1',
        sku: 'SKU-001',
        name: 'Cafe Molido',
        salePrice: 35,
        purchasePrice: 20,
        stock: 25,
        decimalQuantity: false,
    },
    {
        id: 'p2',
        sku: 'SKU-002',
        name: 'Pan Blanco',
        salePrice: 15,
        purchasePrice: 8,
        stock: 40,
        decimalQuantity: false,
    },
];

describe('POS UX', () => {
    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('wippos-session', JSON.stringify({ id: 'owner-1', name: 'Dueño', role: 'OWNER' }));
        (window as any).electronAPI = {
            getProducts: vi.fn().mockResolvedValue(products),
            processSale: vi.fn().mockResolvedValue({}),
            openCashDrawer: vi.fn(),
            cutReceipt: vi.fn(),
            getOpenShift: vi.fn().mockResolvedValue({ id: 'shift-1', status: 'OPEN' }),
            getActiveUsers: vi.fn().mockResolvedValue([{ id: 'owner-1', name: 'Dueño', role: 'OWNER', active: true }]),
        };
    });

    const renderPOS = () => render(
        <AuthProvider>
            <AppSettingsProvider>
                <POS />
            </AppSettingsProvider>
        </AuthProvider>
    );

    it('auto agrega por escaneo cuando hay match unico', async () => {
        renderPOS();

        const input = await screen.findByPlaceholderText('Buscar producto... (F10)');
        fireEvent.change(input, { target: { value: 'SKU-001' } });

        await waitFor(() => {
            expect(screen.getByRole('button', { name: /Eliminar Cafe Molido/i })).toBeInTheDocument();
        });
    });

    it('soporta atajos F10, F2 y F8 dentro del POS', async () => {
        renderPOS();

        const input = await screen.findByPlaceholderText('Buscar producto... (F10)');
        fireEvent.blur(input);
        fireEvent.keyDown(window, { key: 'F10' });
        expect(document.activeElement).toBe(input);

        const productButton = await screen.findByRole('button', { name: /Cafe Molido/i });
        fireEvent.click(productButton);

        fireEvent.keyDown(window, { key: 'F2' });
        expect(await screen.findByText('Total a Cobrar')).toBeInTheDocument();

        const cancelCheckout = screen.getByRole('button', { name: 'Cancelar' });
        fireEvent.click(cancelCheckout);

        fireEvent.keyDown(window, { key: 'F8' });
        expect(await screen.findByText('Cancelar ticket')).toBeInTheDocument();
    });

    it('deshace la ultima accion del ticket con Ctrl+Z', async () => {
        renderPOS();

        const productButton = await screen.findByRole('button', { name: /Cafe Molido/i });
        fireEvent.click(productButton);
        fireEvent.focus(screen.getByRole('button', { name: /Cobrar \(F2\)/i }));

        await waitFor(() => {
            expect(screen.getByRole('button', { name: /Eliminar Cafe Molido/i })).toBeInTheDocument();
        });

        fireEvent.keyDown(window, { key: 'z', ctrlKey: true });

        await waitFor(() => {
            expect(screen.getByText('Escanea o busca (F10). Cobrar (F2). Cancelar (F8).')).toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /Eliminar Cafe Molido/i })).not.toBeInTheDocument();
        });
    });

    it('requiere referencia para pagos con tarjeta', async () => {
        renderPOS();

        const productButton = await screen.findByRole('button', { name: /Cafe Molido/i });
        fireEvent.click(productButton);

        fireEvent.keyDown(window, { key: 'F2' });
        await screen.findByText('Total a Cobrar');

        fireEvent.click(screen.getByRole('button', { name: 'Tarjeta' }));
        fireEvent.click(screen.getByRole('button', { name: /Finalizar Venta/i }));

        await waitFor(() => {
            expect(screen.getByText('El folio/autorización de tarjeta es obligatorio.')).toBeInTheDocument();
            expect((window as any).electronAPI.processSale).not.toHaveBeenCalled();
        });
    });

    it('selecciona con flechas y ajusta cantidad con + y -', async () => {
        renderPOS();

        fireEvent.click(await screen.findByRole('button', { name: /Cafe Molido/i }));
        fireEvent.click(await screen.findByRole('button', { name: /Pan Blanco/i }));

        const cafeLine = await screen.findByTestId('ticket-line-p1');
        fireEvent.click(cafeLine);
        fireEvent.focus(screen.getByRole('button', { name: /Cobrar \(F2\)/i }));

        fireEvent.keyDown(window, { key: '+', code: 'Equal', shiftKey: true });
        expect(screen.getByTestId('qty-display-p1').textContent).toContain('2');

        fireEvent.keyDown(window, { key: 'ArrowDown' });
        fireEvent.keyDown(window, { key: '+', code: 'NumpadAdd' });
        expect(screen.getByTestId('qty-display-p2').textContent).toContain('2');

        fireEvent.keyDown(window, { key: '-', code: 'NumpadSubtract' });
        expect(screen.getByTestId('qty-display-p2').textContent).toContain('1');
    });
});
