export type UiMode = 'cashier' | 'touch';
export type TicketPaperWidth = '58' | '80';
export type TicketFontFamily = 'system' | 'mono' | 'sans' | 'serif';
export type TicketDensity = 'compact' | 'normal';
export type TicketHeaderAlign = 'left' | 'center';

export type TicketLogoConfig = {
    type: 'none' | 'base64';
    value: string;
    heightPx: number;
};

export type TicketBusinessConfig = {
    name: string;
    address: string;
    phone: string;
    rfc: string;
    footerMessage: string;
};

export type TicketConfig = {
    paperWidth: TicketPaperWidth;
    fontFamily: TicketFontFamily;
    baseFontSize: number;
    headerFontSize: number;
    totalFontSize: number;
    lineHeight: number;
    density: TicketDensity;
    showRfc: boolean;
    showCashier: boolean;
    showPaymentReference: boolean;
    showFooterMessage: boolean;
    headerAlign: TicketHeaderAlign;
    logo: TicketLogoConfig;
    business: TicketBusinessConfig;
};

export type DailyReportSyncConfig = {
    enabled: boolean;
    endpointUrl: string;
    apiKey: string;
    branchName: string;
    branchId: string;
    autoSyncOnShiftClose: boolean;
    lastSyncedAt: string;
    lastSyncError: string;
};

export type ExpenseRegistrationMode = 'EXPENSE' | 'CASH_OUT' | 'BOTH';

export type BackupSettings = {
    autoBackupEnabled: boolean;
    autoBackupIntervalDays: number;
    lastAutoBackupAt: string;
    useCustomDirectory: boolean;
    customDirectoryPath: string;
};

export type AppSettings = {
    uiMode: UiMode;
    inventoryEnabled: boolean;
    taxRate: number;
    returnsEnabled: boolean;
    allowCashierSalesHistory: boolean;
    printMethod: 'SYSTEM' | 'ESCPOS';
    printAutoOnSale: boolean;
    printPaperWidth: '58mm' | '80mm';
    printPrinterName: string;
    cashOutRequiresOwnerOverride: boolean;
    voidWindowMinutes: number;
    highDiscountThreshold: number;
    allowCashierShifts: boolean;
    expenseRegistrationMode: ExpenseRegistrationMode;
    backups: BackupSettings;
    ticket: TicketConfig;
    dailyReportSync: DailyReportSyncConfig;
    nextFolio: number;
};

export const DEFAULT_TICKET_CONFIG: TicketConfig = {
    paperWidth: '80',
    fontFamily: 'system',
    baseFontSize: 12,
    headerFontSize: 16,
    totalFontSize: 20,
    lineHeight: 1.25,
    density: 'normal',
    showRfc: true,
    showCashier: true,
    showPaymentReference: true,
    showFooterMessage: true,
    headerAlign: 'center',
    logo: {
        type: 'none',
        value: '',
        heightPx: 60,
    },
    business: {
        name: 'WipPos',
        address: '',
        phone: '',
        rfc: '',
        footerMessage: 'Gracias por su compra',
    },
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
    uiMode: 'cashier',
    inventoryEnabled: true,
    taxRate: 16,
    returnsEnabled: true,
    allowCashierSalesHistory: false,
    printMethod: 'SYSTEM',
    printAutoOnSale: false,
    printPaperWidth: '80mm',
    printPrinterName: '',
    cashOutRequiresOwnerOverride: true,
    voidWindowMinutes: 20,
    highDiscountThreshold: 10,
    allowCashierShifts: true,
    expenseRegistrationMode: 'EXPENSE',
    backups: {
        autoBackupEnabled: false,
        autoBackupIntervalDays: 7,
        lastAutoBackupAt: '',
        useCustomDirectory: false,
        customDirectoryPath: '',
    },
    ticket: DEFAULT_TICKET_CONFIG,
    dailyReportSync: {
        enabled: false,
        endpointUrl: '',
        apiKey: '',
        branchName: 'Sucursal principal',
        branchId: 'main-branch',
        autoSyncOnShiftClose: false,
        lastSyncedAt: '',
        lastSyncError: '',
    },
    nextFolio: 1,
};

export const normalizeTicketConfig = (raw: unknown, fallbackPaperWidth?: '58mm' | '80mm'): TicketConfig => {
    const value = (raw ?? {}) as Partial<TicketConfig>;
    const business = (value.business ?? {}) as Partial<TicketBusinessConfig>;
    const logo = (value.logo ?? {}) as Partial<TicketLogoConfig>;
    const legacyPaperWidth = fallbackPaperWidth === '58mm' ? '58' : '80';
    const paperWidth = value.paperWidth === '58' || value.paperWidth === '80'
        ? value.paperWidth
        : legacyPaperWidth;

    return {
        paperWidth,
        fontFamily: value.fontFamily === 'mono' || value.fontFamily === 'sans' || value.fontFamily === 'serif' ? value.fontFamily : 'system',
        baseFontSize: Number.isFinite(value.baseFontSize) ? Math.max(9, Number(value.baseFontSize)) : DEFAULT_TICKET_CONFIG.baseFontSize,
        headerFontSize: Number.isFinite(value.headerFontSize) ? Math.max(10, Number(value.headerFontSize)) : DEFAULT_TICKET_CONFIG.headerFontSize,
        totalFontSize: Number.isFinite(value.totalFontSize) ? Math.max(12, Number(value.totalFontSize)) : DEFAULT_TICKET_CONFIG.totalFontSize,
        lineHeight: Number.isFinite(value.lineHeight) ? Math.min(2, Math.max(1, Number(value.lineHeight))) : DEFAULT_TICKET_CONFIG.lineHeight,
        density: value.density === 'compact' ? 'compact' : 'normal',
        showRfc: typeof value.showRfc === 'boolean' ? value.showRfc : DEFAULT_TICKET_CONFIG.showRfc,
        showCashier: typeof value.showCashier === 'boolean' ? value.showCashier : DEFAULT_TICKET_CONFIG.showCashier,
        showPaymentReference: typeof value.showPaymentReference === 'boolean' ? value.showPaymentReference : DEFAULT_TICKET_CONFIG.showPaymentReference,
        showFooterMessage: typeof value.showFooterMessage === 'boolean' ? value.showFooterMessage : DEFAULT_TICKET_CONFIG.showFooterMessage,
        headerAlign: value.headerAlign === 'left' ? 'left' : 'center',
        logo: {
            type: logo.type === 'base64' ? 'base64' : 'none',
            value: typeof logo.value === 'string' ? logo.value : '',
            heightPx: Number.isFinite(logo.heightPx) ? Math.max(30, Math.min(180, Number(logo.heightPx))) : DEFAULT_TICKET_CONFIG.logo.heightPx,
        },
        business: {
            name: typeof business.name === 'string' && business.name.trim() ? business.name : DEFAULT_TICKET_CONFIG.business.name,
            address: typeof business.address === 'string' ? business.address : DEFAULT_TICKET_CONFIG.business.address,
            phone: typeof business.phone === 'string' ? business.phone : DEFAULT_TICKET_CONFIG.business.phone,
            rfc: typeof business.rfc === 'string' ? business.rfc : DEFAULT_TICKET_CONFIG.business.rfc,
            footerMessage: typeof business.footerMessage === 'string' ? business.footerMessage : DEFAULT_TICKET_CONFIG.business.footerMessage,
        },
    };
};

export const normalizeAppSettings = (raw: unknown): AppSettings => {
    const value = (raw ?? {}) as Partial<AppSettings>;
    const ticket = normalizeTicketConfig((value as any).ticket, value.printPaperWidth === '58mm' ? '58mm' : '80mm');
    const dailyReportSync = (value.dailyReportSync ?? {}) as Partial<DailyReportSyncConfig>;
    const backups = (value.backups ?? {}) as Partial<BackupSettings>;
    return {
        uiMode: value.uiMode === 'touch' ? 'touch' : 'cashier',
        inventoryEnabled: typeof value.inventoryEnabled === 'boolean' ? value.inventoryEnabled : DEFAULT_APP_SETTINGS.inventoryEnabled,
        taxRate: Number.isFinite(value.taxRate) ? Math.max(0, Number(value.taxRate)) : DEFAULT_APP_SETTINGS.taxRate,
        returnsEnabled: typeof value.returnsEnabled === 'boolean' ? value.returnsEnabled : DEFAULT_APP_SETTINGS.returnsEnabled,
        allowCashierSalesHistory: typeof value.allowCashierSalesHistory === 'boolean'
            ? value.allowCashierSalesHistory
            : DEFAULT_APP_SETTINGS.allowCashierSalesHistory,
        printMethod: value.printMethod === 'ESCPOS' ? 'ESCPOS' : 'SYSTEM',
        printAutoOnSale: typeof value.printAutoOnSale === 'boolean' ? value.printAutoOnSale : DEFAULT_APP_SETTINGS.printAutoOnSale,
        printPaperWidth: ticket.paperWidth === '58' ? '58mm' : '80mm',
        printPrinterName: typeof value.printPrinterName === 'string' ? value.printPrinterName : DEFAULT_APP_SETTINGS.printPrinterName,
        cashOutRequiresOwnerOverride: typeof value.cashOutRequiresOwnerOverride === 'boolean'
            ? value.cashOutRequiresOwnerOverride
            : DEFAULT_APP_SETTINGS.cashOutRequiresOwnerOverride,
        voidWindowMinutes: Number.isFinite(value.voidWindowMinutes)
            ? Math.max(0, Number(value.voidWindowMinutes))
            : DEFAULT_APP_SETTINGS.voidWindowMinutes,
        highDiscountThreshold: Number.isFinite(value.highDiscountThreshold)
            ? Math.max(0, Number(value.highDiscountThreshold))
            : DEFAULT_APP_SETTINGS.highDiscountThreshold,
        allowCashierShifts: typeof value.allowCashierShifts === 'boolean'
            ? value.allowCashierShifts
            : DEFAULT_APP_SETTINGS.allowCashierShifts,
        expenseRegistrationMode:
            value.expenseRegistrationMode === 'CASH_OUT' || value.expenseRegistrationMode === 'BOTH'
                ? value.expenseRegistrationMode
                : DEFAULT_APP_SETTINGS.expenseRegistrationMode,
        backups: {
            autoBackupEnabled: typeof backups.autoBackupEnabled === 'boolean'
                ? backups.autoBackupEnabled
                : DEFAULT_APP_SETTINGS.backups.autoBackupEnabled,
            autoBackupIntervalDays: Number.isFinite(backups.autoBackupIntervalDays)
                ? Math.max(1, Number(backups.autoBackupIntervalDays))
                : DEFAULT_APP_SETTINGS.backups.autoBackupIntervalDays,
            lastAutoBackupAt: typeof backups.lastAutoBackupAt === 'string' ? backups.lastAutoBackupAt : '',
            useCustomDirectory: typeof backups.useCustomDirectory === 'boolean'
                ? backups.useCustomDirectory
                : DEFAULT_APP_SETTINGS.backups.useCustomDirectory,
            customDirectoryPath: typeof backups.customDirectoryPath === 'string'
                ? backups.customDirectoryPath.trim()
                : DEFAULT_APP_SETTINGS.backups.customDirectoryPath,
        },
        ticket,
        dailyReportSync: {
            enabled: typeof dailyReportSync.enabled === 'boolean' ? dailyReportSync.enabled : DEFAULT_APP_SETTINGS.dailyReportSync.enabled,
            endpointUrl: typeof dailyReportSync.endpointUrl === 'string' ? dailyReportSync.endpointUrl.trim() : DEFAULT_APP_SETTINGS.dailyReportSync.endpointUrl,
            apiKey: typeof dailyReportSync.apiKey === 'string' ? dailyReportSync.apiKey.trim() : DEFAULT_APP_SETTINGS.dailyReportSync.apiKey,
            branchName: typeof dailyReportSync.branchName === 'string' && dailyReportSync.branchName.trim()
                ? dailyReportSync.branchName.trim()
                : DEFAULT_APP_SETTINGS.dailyReportSync.branchName,
            branchId: typeof dailyReportSync.branchId === 'string' && dailyReportSync.branchId.trim()
                ? dailyReportSync.branchId.trim()
                : DEFAULT_APP_SETTINGS.dailyReportSync.branchId,
            autoSyncOnShiftClose: typeof dailyReportSync.autoSyncOnShiftClose === 'boolean'
                ? dailyReportSync.autoSyncOnShiftClose
                : DEFAULT_APP_SETTINGS.dailyReportSync.autoSyncOnShiftClose,
            lastSyncedAt: typeof dailyReportSync.lastSyncedAt === 'string' ? dailyReportSync.lastSyncedAt : '',
            lastSyncError: typeof dailyReportSync.lastSyncError === 'string' ? dailyReportSync.lastSyncError : '',
        },
        nextFolio: Number.isFinite(value.nextFolio) ? Math.max(1, Math.floor(Number(value.nextFolio))) : DEFAULT_APP_SETTINGS.nextFolio,
    };
};
