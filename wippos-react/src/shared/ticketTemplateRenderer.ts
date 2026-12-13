import { DEFAULT_TICKET_CONFIG, TicketConfig } from '../types/appSettings.js';

export type TicketLineItem = {
    name: string;
    qty: number;
    unit: string;
    price: number;
    subtotal: number;
    decimalQuantity?: boolean;
};

export type TicketSaleLike = {
    title?: string;
    folio: string;
    timestamp: string | Date;
    cashierName?: string;
    paymentMethod: string;
    paymentReference?: string | null;
    changeAmount?: number | null;
    subtotal: number;
    taxes: number;
    total: number;
    items: TicketLineItem[];
    note?: string;
};

const escapeHtml = (value: string): string => (
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
);

const fontFamilyCss = (fontFamily: TicketConfig['fontFamily']) => {
    if (fontFamily === 'mono') return '"Courier New", ui-monospace, SFMono-Regular, Menlo, monospace';
    if (fontFamily === 'sans') return 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    if (fontFamily === 'serif') return 'ui-serif, Georgia, Cambria, "Times New Roman", serif';
    return '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
};

const paperWidthPx = (paperWidth: TicketConfig['paperWidth']): number => (paperWidth === '58' ? 220 : 300);

const densityPx = (density: TicketConfig['density']): number => (density === 'compact' ? 2 : 4);

const formatMoney = (value: number): string => `$${Number(value || 0).toFixed(2)}`;

const formatQty = (qty: number, decimal?: boolean): string => Number(qty).toFixed(decimal ? 3 : 0);
const paymentMethodLabel = (value: string): string => {
    const method = String(value || '').toUpperCase();
    if (method === 'CASH') return 'Efectivo';
    if (method === 'CARD') return 'Tarjeta';
    if (method === 'TRANSFER') return 'Transferencia';
    if (method === 'CREDIT') return 'Crédito';
    return value || '-';
};

const normalizedConfig = (config: TicketConfig): TicketConfig => ({
    ...DEFAULT_TICKET_CONFIG,
    ...config,
    logo: {
        ...DEFAULT_TICKET_CONFIG.logo,
        ...config.logo,
    },
    business: {
        ...DEFAULT_TICKET_CONFIG.business,
        ...config.business,
    },
});

const buildRowsHtml = (items: TicketLineItem[], compact: boolean): string => items.map((item) => {
    const itemName = escapeHtml(item.name || 'Producto');
    const unit = escapeHtml(item.unit || 'pz');
    return `<tr>
        <td class="name" title="${itemName}">${itemName}</td>
        <td class="qty">${formatQty(item.qty, item.decimalQuantity)} ${unit}</td>
        <td class="amount">${formatMoney(item.subtotal)}</td>
    </tr>
    <tr>
        <td class="muted" colspan="2">${formatMoney(item.price)} c/u</td>
        <td class="muted amount"></td>
    </tr>
    ${compact ? '' : '<tr><td colspan="3" class="spacer"></td></tr>'}`;
}).join('');

export const renderTicketHtml = (
    saleLike: TicketSaleLike,
    config: TicketConfig,
    options?: { escposMode?: boolean }
): { html: string; widthPx: number } => {
    const cfg = normalizedConfig(config);
    const widthPx = paperWidthPx(cfg.paperWidth);
    const lineGap = densityPx(cfg.density);
    const escposMode = Boolean(options?.escposMode);
    const showLogo = cfg.logo.type === 'base64' && !!cfg.logo.value && !escposMode;
    const logoWarning = cfg.logo.type === 'base64' && !!cfg.logo.value && escposMode;

    const rows = buildRowsHtml(saleLike.items, cfg.density === 'compact');
    const title = saleLike.title ? escapeHtml(saleLike.title) : 'Ticket';

    const headerLines = [
        cfg.business.name,
        cfg.business.address,
        cfg.business.phone ? `Tel: ${cfg.business.phone}` : '',
        cfg.showRfc && cfg.business.rfc ? `RFC: ${cfg.business.rfc}` : '',
    ].filter(Boolean);

    const headerHtml = headerLines.map((line) => `<div class="header-line">${escapeHtml(line)}</div>`).join('');

    const footerHtml = cfg.showFooterMessage && cfg.business.footerMessage
        ? `<div class="footer">${escapeHtml(cfg.business.footerMessage)}</div>`
        : '';

    const referenceHtml = cfg.showPaymentReference
        ? `<div><span class="label">Referencia:</span> ${escapeHtml(saleLike.paymentReference || '-')}</div>`
        : '';

    const cashierHtml = cfg.showCashier
        ? `<div><span class="label">Cajero:</span> ${escapeHtml(saleLike.cashierName || '-')}</div>`
        : '';

    const logoHtml = showLogo
        ? `<div class="logo-wrap"><img src="${cfg.logo.value}" alt="Logo" style="height:${cfg.logo.heightPx}px" /></div>`
        : '';

    const changeHtml = Number.isFinite(saleLike.changeAmount)
        ? `<div class="totals-row"><span>Cambio</span><strong>${formatMoney(Number(saleLike.changeAmount))}</strong></div>`
        : '';

    const noteHtml = saleLike.note ? `<div class="note">${escapeHtml(saleLike.note)}</div>` : '';

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
        width: ${widthPx}px;
        margin: 0 auto;
        padding: 6px;
        color: #111827;
        background: #fff;
        font-family: ${fontFamilyCss(cfg.fontFamily)};
        font-size: ${cfg.baseFontSize}px;
        line-height: ${cfg.lineHeight};
        word-break: break-word;
    }
    .header { text-align: ${cfg.headerAlign}; margin-bottom: ${lineGap + 2}px; }
    .logo-wrap { text-align: center; margin-bottom: ${lineGap + 2}px; }
    .logo-wrap img { max-width: 100%; width: auto; object-fit: contain; }
    .header-title { font-size: ${cfg.headerFontSize}px; font-weight: 800; margin-bottom: ${lineGap}px; }
    .header-line { margin: 0; white-space: pre-wrap; }
    .divider { border-top: 1px dashed #6b7280; margin: ${lineGap + 2}px 0; }
    .meta { display: grid; gap: ${Math.max(1, lineGap - 1)}px; }
    .label { font-weight: 700; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    td { padding: ${Math.max(1, lineGap - 2)}px 0; vertical-align: top; }
    .name { width: 56%; padding-right: 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .qty { width: 22%; text-align: right; white-space: nowrap; }
    .amount { width: 22%; text-align: right; white-space: nowrap; }
    .muted { color: #6b7280; font-size: ${Math.max(10, cfg.baseFontSize - 1)}px; }
    .spacer { height: ${lineGap}px; }
    .totals { margin-top: ${lineGap + 2}px; display: grid; gap: ${Math.max(1, lineGap - 1)}px; }
    .totals-row { display: flex; justify-content: space-between; gap: 8px; }
    .total-row { font-size: ${cfg.totalFontSize}px; font-weight: 800; }
    .footer { text-align: center; margin-top: ${lineGap + 2}px; }
    .warn { margin-top: ${lineGap + 2}px; color: #b45309; font-size: ${Math.max(10, cfg.baseFontSize - 1)}px; text-align: center; }
    .note { margin-top: ${lineGap + 2}px; color: #374151; }
</style>
</head>
<body>
    ${logoHtml}
    <section class="header">
        <div class="header-title">${title}</div>
        ${headerHtml}
    </section>
    <div class="divider"></div>
    <section class="meta">
        <div><span class="label">Folio:</span> ${escapeHtml(saleLike.folio)}</div>
        <div><span class="label">Fecha:</span> ${new Date(saleLike.timestamp).toLocaleString()}</div>
        ${cashierHtml}
    </section>
    <div class="divider"></div>
    <table>
        ${rows}
    </table>
    <div class="divider"></div>
    <section class="totals">
        <div class="totals-row"><span>Subtotal</span><span>${formatMoney(saleLike.subtotal)}</span></div>
        <div class="totals-row"><span>Impuesto</span><span>${formatMoney(saleLike.taxes)}</span></div>
        <div class="totals-row total-row"><span>Total</span><span>${formatMoney(saleLike.total)}</span></div>
        ${changeHtml}
    </section>
    <div class="divider"></div>
    <section class="meta">
        <div><span class="label">Método:</span> ${escapeHtml(paymentMethodLabel(saleLike.paymentMethod))}</div>
        ${referenceHtml}
    </section>
    ${noteHtml}
    ${footerHtml}
    ${logoWarning ? '<div class="warn">Logo no soportado en ESC/POS directo.</div>' : ''}
</body>
</html>`;

    return { html, widthPx };
};

export const renderTestTicketHtml = (config: TicketConfig, options?: { escposMode?: boolean }): { html: string; widthPx: number } => {
    const mock: TicketSaleLike = {
        title: 'Ticket de prueba',
        folio: 'TEST-0001',
        timestamp: new Date(),
        cashierName: 'Cajero Demo',
        paymentMethod: 'TRANSFER',
        paymentReference: 'SPEI-1234567890',
        changeAmount: 12.5,
        subtotal: 132.5,
        taxes: 21.2,
        total: 153.7,
        items: [
            { name: 'Café Molido Premium 500g', qty: 1, unit: 'pz', price: 78, subtotal: 78, decimalQuantity: false },
            { name: 'Queso Manchego a granel', qty: 0.75, unit: 'kg', price: 96, subtotal: 72, decimalQuantity: true },
            { name: 'Pan Integral', qty: 1, unit: 'pz', price: 3.7, subtotal: 3.7, decimalQuantity: false },
        ],
        note: 'Vista previa de formato.',
    };
    return renderTicketHtml(mock, config, options);
};
