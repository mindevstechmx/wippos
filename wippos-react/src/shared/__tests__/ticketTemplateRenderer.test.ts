import { describe, it, expect } from 'vitest';
import { DEFAULT_TICKET_CONFIG } from '@/types/appSettings';
import { renderTestTicketHtml } from '../ticketTemplateRenderer';

describe('ticketTemplateRenderer', () => {
    it('aplica cambios de tipografia y tamaños en CSS', () => {
        const config = {
            ...DEFAULT_TICKET_CONFIG,
            fontFamily: 'mono' as const,
            baseFontSize: 11,
            headerFontSize: 18,
            totalFontSize: 26,
        };
        const { html } = renderTestTicketHtml(config);
        expect(html).toContain('font-family: "Courier New"');
        expect(html).toContain('font-size: 11px');
        expect(html).toContain('font-size: 18px');
        expect(html).toContain('font-size: 26px');
    });

    it('cambia ancho entre 58 y 80mm', () => {
        const narrow = renderTestTicketHtml({ ...DEFAULT_TICKET_CONFIG, paperWidth: '58' });
        const wide = renderTestTicketHtml({ ...DEFAULT_TICKET_CONFIG, paperWidth: '80' });
        expect(narrow.widthPx).toBe(220);
        expect(wide.widthPx).toBe(300);
        expect(narrow.html).toContain('width: 220px');
        expect(wide.html).toContain('width: 300px');
    });
});
