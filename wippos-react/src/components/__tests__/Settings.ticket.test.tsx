import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Settings } from '../Settings';
import { AppSettingsProvider } from '@/context/AppSettingsContext';
import { AuthProvider } from '@/context/AuthContext';
import { DEFAULT_APP_SETTINGS } from '@/types/appSettings';

describe('Settings ticket print test', () => {
    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('wippos-session', JSON.stringify({ id: 'owner-1', name: 'Dueño', role: 'OWNER' }));
        (window as any).electronAPI = {
            getActiveUsers: vi.fn().mockResolvedValue([{ id: 'owner-1', name: 'Dueño', role: 'OWNER', active: true }]),
            getAppSettings: vi.fn().mockResolvedValue(DEFAULT_APP_SETTINGS),
            updateAppSettings: vi.fn().mockResolvedValue({ success: true }),
            listPrinters: vi.fn().mockResolvedValue([]),
            printTestTicket: vi.fn().mockResolvedValue({ success: true }),
            uploadTicketLogo: vi.fn().mockResolvedValue(null),
            createBackup: vi.fn(),
            restoreBackup: vi.fn(),
        };
    });

    it('envia ticketConfig al imprimir prueba', async () => {
        render(
            <AuthProvider>
                <AppSettingsProvider>
                    <Settings />
                </AppSettingsProvider>
            </AuthProvider>
        );

        fireEvent.click(await screen.findByRole('button', { name: /Impresión/i }));
        const button = await screen.findByRole('button', { name: /Imprimir prueba/i });
        fireEvent.click(button);

        await waitFor(() => {
            expect((window as any).electronAPI.printTestTicket).toHaveBeenCalledTimes(1);
        });

        const payload = (window as any).electronAPI.printTestTicket.mock.calls[0][0];
        expect(payload.ticketConfig).toBeTruthy();
        expect(payload.ticketConfig.business.name).toBe(DEFAULT_APP_SETTINGS.ticket.business.name);
    });
});
