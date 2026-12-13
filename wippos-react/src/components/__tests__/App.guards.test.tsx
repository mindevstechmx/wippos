import { render, screen } from '@testing-library/react';
import App from '@/App';
import { AppSettingsProvider } from '@/context/AppSettingsContext';
import { AuthProvider } from '@/context/AuthContext';

const renderApp = () => render(
    <AuthProvider>
        <AppSettingsProvider>
            <App />
        </AppSettingsProvider>
    </AuthProvider>
);

describe('App guards by role', () => {
    beforeEach(() => {
        localStorage.setItem('wippos-session', JSON.stringify({ id: 'cash-1', name: 'Caja 1', role: 'CASHIER' }));
        localStorage.setItem('wippos-app-settings-fallback', JSON.stringify({
            uiMode: 'cashier',
            inventoryEnabled: true,
            taxRate: 16,
            returnsEnabled: true,
            allowCashierSalesHistory: false,
        }));

        (window as any).electronAPI = {
            getProducts: vi.fn().mockResolvedValue([]),
            getActiveUsers: vi.fn().mockResolvedValue([{ id: 'cash-1', name: 'Caja 1', role: 'CASHIER', active: true }]),
            getAppSettings: vi.fn().mockResolvedValue({
                uiMode: 'cashier',
                inventoryEnabled: true,
                taxRate: 16,
                returnsEnabled: true,
                allowCashierSalesHistory: false,
            }),
        };
    });

    it('cajero no ve reportes/configuracion/usuarios', async () => {
        renderApp();

        expect(screen.queryByText('Reportes')).not.toBeInTheDocument();
        expect(screen.queryByText('Configuración')).not.toBeInTheDocument();
        expect(screen.queryByText('Usuarios')).not.toBeInTheDocument();
        expect(screen.queryByText('Ventas')).not.toBeInTheDocument();
    });
});
