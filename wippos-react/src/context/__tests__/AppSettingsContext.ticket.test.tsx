import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AppSettingsProvider, useAppSettings } from '../AppSettingsContext';
import { DEFAULT_APP_SETTINGS } from '@/types/appSettings';

const Probe: React.FC = () => {
    const { settings, updateSettings } = useAppSettings();
    return (
        <div>
            <span data-testid="business-name">{settings.ticket.business.name}</span>
            <button
                onClick={() => updateSettings({
                    ticket: {
                        ...settings.ticket,
                        business: { ...settings.ticket.business, name: 'Mi Tienda Test' },
                    },
                })}
            >
                update
            </button>
        </div>
    );
};

describe('AppSettingsContext ticket persistence', () => {
    beforeEach(() => {
        localStorage.clear();
        (window as any).electronAPI = {
            getAppSettings: vi.fn().mockResolvedValue({
                ...DEFAULT_APP_SETTINGS,
                ticket: {
                    ...DEFAULT_APP_SETTINGS.ticket,
                    business: { ...DEFAULT_APP_SETTINGS.ticket.business, name: 'WipPos Inicial' },
                },
            }),
            updateAppSettings: vi.fn().mockResolvedValue({ success: true }),
        };
    });

    it('carga ticketConfig y lo persiste al actualizar', async () => {
        render(
            <AppSettingsProvider>
                <Probe />
            </AppSettingsProvider>
        );

        expect(await screen.findByTestId('business-name')).toHaveTextContent('WipPos Inicial');
        fireEvent.click(screen.getByRole('button', { name: 'update' }));

        await waitFor(() => {
            expect((window as any).electronAPI.updateAppSettings).toHaveBeenCalledTimes(1);
        });
        const payload = (window as any).electronAPI.updateAppSettings.mock.calls[0][0];
        expect(payload.ticket.business.name).toBe('Mi Tienda Test');
    });
});
