import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import {
    AppSettings as PersistedAppSettings,
    DEFAULT_APP_SETTINGS,
    DEFAULT_TICKET_CONFIG,
    normalizeAppSettings,
    TicketConfig,
} from '../src/types/appSettings.js';
import { CompleteInstallationPayload } from '../src/types/installation.js';
import { renderTestTicketHtml, renderTicketHtml, TicketSaleLike } from '../src/shared/ticketTemplateRenderer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');
let mainWindow: BrowserWindow | null = null;
const require = createRequire(import.meta.url);
const prismaPkg = require('../generated/prisma-client/default.js');
const { PrismaClient } = prismaPkg;

type Role = 'OWNER' | 'CASHIER';

type UserPermissions = {
    canDiscount: boolean;
    canChangePrice: boolean;
    canReturn: boolean;
    canVoidSale: boolean;
    canCashInOut: boolean;
    canViewHistory: boolean;
};

const isPackagedApp = app.isPackaged;
const runtimeDataDir = isPackagedApp ? path.join(app.getPath('userData'), 'data') : projectRoot;
const runtimeLogsDir = path.join(runtimeDataDir, '.logs');
const runtimeBackupDir = path.join(runtimeLogsDir, 'backup');
const syncQueuePath = path.join(runtimeLogsDir, 'daily-report-sync-queue.json');
const fallbackSeedDbPath = path.resolve(projectRoot, 'build/package-db/dev.db');
const bundledDbPath = isPackagedApp
    ? path.join(process.resourcesPath, 'prisma', 'dev.db')
    : path.resolve(projectRoot, 'prisma/dev.db');
const appIconPath = isPackagedApp
    ? path.join(process.resourcesPath, 'build', 'icons', 'icon.png')
    : path.resolve(projectRoot, 'build/icons/icon.png');
const dbPath = isPackagedApp
    ? path.join(runtimeDataDir, 'dev.db')
    : path.resolve(projectRoot, 'prisma/dev.db');
const toPrismaSqliteUrl = (targetPath: string) => {
    const normalized = targetPath.replace(/\\/g, '/');
    if (/^[A-Za-z]:\//.test(normalized)) {
        return `file:${normalized}`;
    }
    return `file:${normalized}`;
};
const prismaDatabaseUrl = isPackagedApp
    ? toPrismaSqliteUrl(dbPath)
    : (process.env.DATABASE_URL || 'file:./prisma/dev.db');
const createPrismaClient = () => new PrismaClient({
    datasources: {
        db: {
            url: prismaDatabaseUrl,
        },
    },
});
let prisma = createPrismaClient();

const MAX_STARTUP_BACKUPS = 15;
const MAX_AUTO_BACKUPS = 30;
const MAX_SYNC_ATTEMPTS = 10;
const FETCH_TIMEOUT_MS = 8000;
const PRODUCT_IMPORT_PROGRESS_CHANNEL = 'product-import-progress';

type DailyReportQueueItem = {
    id: string;
    payload: any;
    filters: { dateFrom?: string; dateTo?: string };
    endpointUrl: string;
    apiKey: string;
    createdAt: string;
    attemptCount: number;
    lastError: string;
    lastTriedAt: string;
};

const ensureRuntimePaths = () => {
    if (!fs.existsSync(runtimeDataDir)) {
        fs.mkdirSync(runtimeDataDir, { recursive: true });
    }
    if (!fs.existsSync(runtimeBackupDir)) {
        fs.mkdirSync(runtimeBackupDir, { recursive: true });
    }
    if (!fs.existsSync(syncQueuePath)) {
        fs.writeFileSync(syncQueuePath, '[]', 'utf8');
    }
    if (!isPackagedApp && !fs.existsSync(dbPath) && fs.existsSync(fallbackSeedDbPath)) {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
        fs.copyFileSync(fallbackSeedDbPath, dbPath);
    }
    if (!fs.existsSync(dbPath) && fs.existsSync(bundledDbPath)) {
        fs.copyFileSync(bundledDbPath, dbPath);
    }
};

const getSeedDbPath = () => {
    if (isPackagedApp && fs.existsSync(bundledDbPath)) {
        return bundledDbPath;
    }
    if (fs.existsSync(fallbackSeedDbPath)) {
        return fallbackSeedDbPath;
    }
    if (fs.existsSync(bundledDbPath)) {
        return bundledDbPath;
    }
    return '';
};

const recoverDatabaseFromSeed = async () => {
    const seedDbPath = getSeedDbPath();
    if (!seedDbPath) {
        throw new Error('No se encontró una base limpia para recuperación.');
    }

    try {
        await prisma.$disconnect();
    } catch (disconnectError) {
        console.error('Failed to disconnect Prisma:', disconnectError);
    }

    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    fs.copyFileSync(seedDbPath, dbPath);
    prisma = createPrismaClient();
};

const readSyncQueue = (): DailyReportQueueItem[] => {
    try {
        if (!fs.existsSync(syncQueuePath)) {
            return [];
        }
        const raw = fs.readFileSync(syncQueuePath, 'utf8');
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (queueError) {
        console.error('Failed to read sync queue:', queueError);
        return [];
    }
};

const writeSyncQueue = (items: DailyReportQueueItem[]) => {
    fs.writeFileSync(syncQueuePath, JSON.stringify(items, null, 2), 'utf8');
};

const emitProductImportProgress = (payload: { level: 'info' | 'success' | 'error'; message: string; [key: string]: any }) => {
    mainWindow?.webContents.send(PRODUCT_IMPORT_PROGRESS_CHANNEL, {
        ...payload,
        timestamp: new Date().toISOString(),
    });
};

const fetchWithTimeout = async (input: string | URL, init: RequestInit = {}, timeoutMs = FETCH_TIMEOUT_MS) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        return await fetch(input, {
            ...init,
            signal: controller.signal,
        });
    } finally {
        clearTimeout(timer);
    }
};

const detectCsvDelimiter = (text: string) => {
    const firstLine = text.split(/\r?\n/)[0] || '';
    return (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
};

const cleanTextCell = (value: string | undefined) =>
    String(value ?? '')
        .normalize('NFC')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .trim();

const skuExcelWarning = (sku: string) =>
    /^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(sku) || /^\d{12,}$/.test(sku)
        ? ' Si el SKU original tenía ceros a la izquierda o es un código largo, Excel pudo haberlo convertido a número: formatea la columna sku como texto.'
        : '';

const parseCsvRecords = (text: string, delimiter: string) => {
    const records: Array<{ lineNumber: number; values: string[] }> = [];
    let values: string[] = [];
    let current = '';
    let inQuotes = false;
    let lineNumber = 1;
    let recordStartLine = 1;

    const commitValue = () => {
        values.push(current);
        current = '';
    };
    const commitRecord = () => {
        commitValue();
        if (values.some((value) => value.trim() !== '')) {
            records.push({ lineNumber: recordStartLine, values: values.map((value) => value.trim()) });
        }
        values = [];
    };

    for (let index = 0; index < text.length; index += 1) {
        const char = text[index];
        if (inQuotes) {
            if (char === '"') {
                if (text[index + 1] === '"') {
                    current += '"';
                    index += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                if (char === '\n') lineNumber += 1;
                current += char;
            }
            continue;
        }
        if (char === '"') {
            inQuotes = true;
            continue;
        }
        if (char === delimiter) {
            commitValue();
            continue;
        }
        if (char === '\r') continue;
        if (char === '\n') {
            commitRecord();
            lineNumber += 1;
            recordStartLine = lineNumber;
            continue;
        }
        current += char;
    }

    if (current !== '' || values.length > 0) {
        commitRecord();
    }

    return records;
};

const parseBooleanCell = (value: string | undefined, fallback = false) => {
    const normalized = String(value || '').trim().toLowerCase();
    if (!normalized) return fallback;
    return ['1', 'true', 'si', 'sí', 'verdadero', 'activo', 'activa'].includes(normalized);
};

// Tolera números escritos por Excel en español: "12,5" (decimal), "1,234" (miles) y "1.234,56".
const parseStockQuantityCell = (value: string | undefined, fallback: number) => {
    let normalized = String(value ?? '')
        .trim()
        .replace(/[$\s\u00a0]/g, '');
    if (!normalized) return fallback;

    const hasComma = normalized.includes(',');
    const hasDot = normalized.includes('.');

    if (hasComma && hasDot) {
        if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
            normalized = normalized.replace(/\./g, '').replace(/,/g, '.');
        } else {
            normalized = normalized.replace(/,/g, '');
        }
    } else if (hasComma) {
        const parts = normalized.split(',');
        if (parts.length === 2 && /^[+-]?\d*$/.test(parts[0]) && parts[1].length !== 3) {
            normalized = `${parts[0]}.${parts[1]}`;
        } else {
            normalized = normalized.replace(/,/g, '');
        }
    } else if ((normalized.match(/\./g) || []).length > 1) {
        normalized = normalized.replace(/\./g, '');
    }

    const parsed = Number.parseFloat(normalized);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const ensureCategoryByName = async (rawName: string, tx?: any) => {
    const name = rawName.trim();
    if (!name) return null;

    const client = tx || prisma;
    const existing = await client.category.findFirst({
        where: {
            name: {
                equals: name,
            },
        },
    });
    if (existing) return existing;

    const slugBase = slugify(name) || `categoria-${Date.now()}`;
    let slug = slugBase;
    let suffix = 1;
    while (await client.category.findFirst({ where: { slug } })) {
        suffix += 1;
        slug = `${slugBase}-${suffix}`;
    }

    return client.category.create({
        data: {
            name,
            slug,
            color: '#3b82f6',
            active: true,
        },
    });
};

const generateProductsTemplateCsv = () => {
    const header = [
        'sku',
        'nombre',
        'categoria',
        'precio_compra',
        'precio_venta',
        'stock',
        'permite_fraccionado',
        'unidad_venta',
        'stock_bajo',
        'activo',
    ];
    const example = [
        'SKU-001',
        'Zapato Escolar Negro',
        'Escolar',
        '250.00',
        '399.00',
        '12',
        'no',
        'Piezas',
        '3',
        'si',
    ];
    return [header.join(','), example.join(',')].join(os.EOL);
};

const importProductsFromCsvFile = async (
    filePath: string,
    options: { replaceAll?: boolean } = {}
) => {
    emitProductImportProgress({ level: 'info', message: `Leyendo archivo ${path.basename(filePath)}...` });
    const buffer = fs.readFileSync(filePath);
    let raw: string;
    try {
        raw = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
        raw = new TextDecoder('latin1').decode(buffer);
    }
    raw = raw.replace(/^\uFEFF/, '');
    const delimiter = detectCsvDelimiter(raw);
    const records = parseCsvRecords(raw, delimiter);
    if (records.length < 2) {
        throw new Error('El archivo CSV no contiene filas para importar.');
    }

    const header = records[0].values.map((value) => value.toLowerCase());
    const required = ['sku', 'nombre', 'precio_compra', 'precio_venta', 'stock'];
    const missing = required.filter((field) => !header.includes(field));
    if (missing.length) {
        throw new Error(`Faltan columnas obligatorias: ${missing.join(', ')}`);
    }

    const columnIndex = (name: string) => header.indexOf(name);
    let created = 0;
    let updated = 0;
    let errors = 0;
    if (options.replaceAll) {
        emitProductImportProgress({ level: 'info', message: 'Borrando información anterior antes de importar desde cero...' });
        await deleteAllProductsCatalog({ includeOperationalData: true, skipAuditLog: true });
        emitProductImportProgress({ level: 'success', message: 'Limpieza completada. Iniciando importación nueva...' });
    }

    let processed = 0;
    const seenSkus = new Set<string>();
    const BATCH_SIZE = 50;
    const rows = records.slice(1).map((record) => ({ lineNumber: record.lineNumber, row: record.values }));

    for (let batchStart = 0; batchStart < rows.length; batchStart += BATCH_SIZE) {
        const batch = rows.slice(batchStart, batchStart + BATCH_SIZE);

        await prisma.$transaction(async (tx: any) => {
            for (const { lineNumber, row } of batch) {
                const sku = cleanTextCell(row[columnIndex('sku')]);
                const name = cleanTextCell(row[columnIndex('nombre')]);

                if (!sku || !name) {
                    errors += 1;
                    emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: SKU y nombre son obligatorios. Corrige la fila y vuelve a intentar.` });
                    continue;
                }

                const normalizedSku = sku.toLowerCase();
                if (seenSkus.has(normalizedSku)) {
                    errors += 1;
                    emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: el SKU ${sku} está repetido dentro del archivo. Se omitió esta fila.` });
                    continue;
                }
                seenSkus.add(normalizedSku);

                try {
                    const categoryName = cleanTextCell(row[columnIndex('categoria')]);
                    const purchasePrice = parseStockQuantityCell(row[columnIndex('precio_compra')], Number.NaN);
                    const salePrice = parseStockQuantityCell(row[columnIndex('precio_venta')], Number.NaN);
                    const stock = parseStockQuantityCell(row[columnIndex('stock')], Number.NaN);
                    const lowStockCell = row[columnIndex('stock_bajo')];
                    const lowStockThreshold = cleanTextCell(lowStockCell) ? parseStockQuantityCell(lowStockCell, Number.NaN) : null;
                    const validationErrors: string[] = [];

                    if (!Number.isFinite(purchasePrice) || purchasePrice < 0) {
                        validationErrors.push('precio_compra debe ser un número válido mayor o igual a 0');
                    }
                    if (!Number.isFinite(salePrice) || salePrice < 0) {
                        validationErrors.push('precio_venta debe ser un número válido mayor o igual a 0');
                    }
                    if (!Number.isFinite(stock) || stock < 0) {
                        validationErrors.push('stock debe ser un número válido mayor o igual a 0');
                    }
                    if (lowStockThreshold !== null && (!Number.isFinite(lowStockThreshold) || lowStockThreshold < 0)) {
                        validationErrors.push('stock_bajo debe ser un número válido mayor o igual a 0');
                    }

                    if (validationErrors.length) {
                        errors += 1;
                        emitProductImportProgress({
                            level: 'error',
                            message: `Fila ${lineNumber}: ${validationErrors.join('; ')}. Se omitió esta fila hasta corregirla.`,
                        });
                        continue;
                    }

                    const category = categoryName ? await ensureCategoryByName(categoryName, tx) : null;
                    const payload = {
                        sku,
                        name,
                        categoryId: category?.id || null,
                        purchasePrice,
                        salePrice,
                        stock,
                        decimalQuantity: parseBooleanCell(row[columnIndex('permite_fraccionado')]),
                        saleUnit: cleanTextCell(row[columnIndex('unidad_venta')]) || 'Piezas',
                        lowStockThreshold,
                        isActive: parseBooleanCell(row[columnIndex('activo')], true),
                    };

                    const existing = await tx.product.findUnique({ where: { sku } });
                    if (existing) {
                        await tx.product.update({
                            where: { sku },
                            data: payload,
                        });
                        updated += 1;
                        emitProductImportProgress({ level: 'info', message: `Fila ${lineNumber}: producto actualizado (${sku}).` });
                    } else {
                        await tx.product.create({
                            data: payload,
                        });
                        created += 1;
                        emitProductImportProgress({ level: 'success', message: `Fila ${lineNumber}: producto creado (${sku}).` });
                    }
                    processed += 1;
                } catch (error: any) {
                    errors += 1;
                    emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: ${error?.message || 'No se pudo importar.'}` });
                }
            }
        });
    }

    emitProductImportProgress({
        level: errors ? 'info' : 'success',
        message: `Importación terminada. Procesados: ${processed}, nuevos: ${created}, actualizados: ${updated}, errores: ${errors}.`,
    });

    return { processed, created, updated, errors, replacedAll: Boolean(options.replaceAll) };
};

const deleteAllProductsCatalog = async (
    options: { includeOperationalData?: boolean; skipAuditLog?: boolean } = {}
) => {
    const includeOperationalData = Boolean(options.includeOperationalData);

    const counters = await prisma.$transaction(async (tx: any) => {
        const counters = {
            sales: await tx.sale.count(),
            saleItems: await tx.saleItem.count(),
            returns: await tx.saleReturn.count(),
            voidSales: await tx.voidSale.count(),
            cashMovements: await tx.cashMovement.count(),
            inventoryMovements: await tx.inventoryMovement.count(),
            shifts: await tx.shift.count(),
            customers: await tx.customer.count(),
            credits: await tx.credit.count(),
            creditPayments: await tx.creditPayment.count(),
            expenses: await tx.expense.count(),
            products: await tx.product.count(),
            categories: await tx.category.count(),
            users: await tx.user.count(),
        };

        if (includeOperationalData) {
            await tx.saleReturnItem.deleteMany();
            await tx.saleReturn.deleteMany();
            await tx.voidSale.deleteMany();
            await tx.saleItem.deleteMany();
            await tx.sale.deleteMany();
            await tx.cashMovement.deleteMany();
            await tx.auditEvent.deleteMany();
            await tx.inventoryMovement.deleteMany();
            await tx.shift.deleteMany();
            await tx.creditPayment.deleteMany();
            await tx.credit.deleteMany();
            await tx.customer.deleteMany();
            await tx.expense.deleteMany();
            await tx.user.deleteMany();

            await tx.config.update({
                where: { branchId: 'main-branch' },
                data: {
                    installationCompleted: false,
                    installedAt: null,
                },
            });
        } else {
            if (counters.saleItems > 0) {
                throw new Error('No se pueden eliminar solo los productos porque ya existen ventas históricas relacionadas. Usa la opción de borrado total si deseas reiniciar toda la operación.');
            }
            if (counters.inventoryMovements > 0) {
                await tx.inventoryMovement.deleteMany();
            }
        }

        await tx.product.deleteMany();
        await tx.category.deleteMany();

        return counters;
    });

    if (!options.skipAuditLog) {
        await logAudit({
            type: 'CONFIG_UPDATED',
            message: includeOperationalData
                ? 'Se eliminó toda la operación y el catálogo actual'
                : 'Todos los productos y categorías del catálogo fueron eliminados',
            details: { includeOperationalData, counters },
        });
    }

    return { success: true, includeOperationalData, counters };
};

const pruneBackupsInDirectory = (directory: string, prefix: string, limit: number) => {
    if (!fs.existsSync(directory)) {
        return;
    }
    const entries = fs.readdirSync(directory)
        .filter((name) => name.startsWith(prefix) && name.endsWith('.sqlite'))
        .map((name) => ({
            name,
            fullPath: path.join(directory, name),
            mtime: fs.statSync(path.join(directory, name)).mtimeMs,
        }))
        .sort((a, b) => b.mtime - a.mtime);

    entries.slice(limit).forEach((entry) => {
        try {
            fs.unlinkSync(entry.fullPath);
        } catch (error) {
            console.error('Could not prune backup file:', entry.fullPath, error);
        }
    });
};

const createWindow = () => {
    Menu.setApplicationMenu(null);
    mainWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        icon: appIconPath,
        webPreferences: {
            preload: path.join(__dirname, '../preload.cjs'),
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    const isDev = !app.isPackaged;
    const forceDistMode = process.env.WIPPOS_USE_DIST === '1';
    if (isDev) {
        if (forceDistMode) {
            mainWindow.loadFile(path.join(projectRoot, 'dist/index.html'));
        } else {
            mainWindow.loadURL('http://localhost:5173');
            mainWindow.webContents.openDevTools();
        }
    } else {
        mainWindow.loadFile(path.join(projectRoot, 'dist/index.html'));
    }
};

const runMigrationsOnStartup = () => {
    // Migrations are run explicitly by npm scripts before launching Electron.
    // Running them again from the main process caused Windows startup issues.
};

const upsertMainConfig = async () => prisma.config.upsert({
        where: { branchId: 'main-branch' },
        create: {
            branchId: 'main-branch',
            apiKey: 'mock-api-key',
            installationCompleted: false,
            ticketHeader: 'Gracias por su compra',
            ticketFooter: 'WipPos',
            themeColors: JSON.stringify(DEFAULT_APP_SETTINGS),
            currencySymbol: '$',
            decimalLocale: 'es-MX',
            businessName: 'WipPos',
        },
        update: {},
    });

const isMissingConfigTableError = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    return message.includes('main.Config') && message.includes('does not exist');
};

const ensureMainConfig = async () => {
    try {
        return await upsertMainConfig();
    } catch (error) {
        if (!isMissingConfigTableError(error)) {
            throw error;
        }

        console.error('Database missing Config table. Restoring clean seed DB and retrying once.');
        await recoverDatabaseFromSeed();
        return upsertMainConfig();
    }
};

const parseAppSettings = (raw: string | null | undefined): PersistedAppSettings => {
    if (!raw) return DEFAULT_APP_SETTINGS;
    try {
        return normalizeAppSettings(JSON.parse(raw));
    } catch (parseError) {
        console.error('Failed to parse app settings JSON:', parseError);
        return DEFAULT_APP_SETTINGS;
    }
};

const normalizeRole = (role: string): Role => {
    const clean = role.trim().toUpperCase();
    if (clean === 'OWNER' || clean === 'SUPERADMIN' || clean === 'ADMIN') return 'OWNER';
    return 'CASHIER';
};

const slugify = (value: string) => value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

const toLocalDateInput = (value: Date | string) => {
    const date = value instanceof Date ? value : new Date(value);
    const year = date.getFullYear();
    const month = `${date.getMonth() + 1}`.padStart(2, '0');
    const day = `${date.getDate()}`.padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const defaultPermissionsForRole = (role: Role): UserPermissions => {
    if (role === 'OWNER') {
        return {
            canDiscount: true,
            canChangePrice: true,
            canReturn: true,
            canVoidSale: true,
            canCashInOut: true,
            canViewHistory: true,
        };
    }
    return {
        canDiscount: false,
        canChangePrice: false,
        canReturn: true,
        canVoidSale: false,
        canCashInOut: false,
        canViewHistory: false,
    };
};

const toSessionUser = (user: any) => {
    const role = normalizeRole(user.role);
    const defaults = defaultPermissionsForRole(role);
    return {
        id: user.id,
        name: user.name,
        role,
        active: user.active,
        createdAt: user.createdAt,
        permissions: {
            canDiscount: user.canDiscount ?? defaults.canDiscount,
            canChangePrice: user.canChangePrice ?? defaults.canChangePrice,
            canReturn: user.canReturn ?? defaults.canReturn,
            canVoidSale: user.canVoidSale ?? defaults.canVoidSale,
            canCashInOut: user.canCashInOut ?? defaults.canCashInOut,
            canViewHistory: user.canViewHistory ?? defaults.canViewHistory,
        },
    };
};

const hashPin = (pin: string): string => {
    const salt = crypto.randomBytes(16).toString('hex');
    const digest = crypto.scryptSync(pin, salt, 32).toString('hex');
    return `${salt}:${digest}`;
};

const verifyPin = (pin: string, persisted: string): boolean => {
    const [salt, digest] = (persisted || '').split(':');
    if (!salt || !digest) return false;
    const computed = crypto.scryptSync(pin, salt, 32).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(computed, 'hex'), Buffer.from(digest, 'hex'));
};

const buildUsername = async (baseName: string, fallbackPrefix: string, tx?: any) => {
    const slug = baseName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || fallbackPrefix;
    const client = tx || prisma;
    let candidate = slug;
    let suffix = 1;
    while (await client.user.findUnique({ where: { username: candidate } })) {
        suffix += 1;
        candidate = `${slug}-${suffix}`;
    }
    return candidate;
};

const getInstallationStatus = async () => {
    const config = await ensureMainConfig();
    const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
    const hasOwner = users.some((user: any) => normalizeRole(user.role) === 'OWNER');
    const hasCashier = users.some((user: any) => normalizeRole(user.role) === 'CASHIER');

    return {
        completed: Boolean(config.installationCompleted),
        installedAt: config.installedAt?.toISOString() ?? null,
        hasOwner,
        hasCashier,
        businessName: config.businessName ?? null,
    };
};

const validatePin = (pin: string) => {
    if (!pin || pin.length < 4 || pin.length > 6 || !/^\d+$/.test(pin)) {
        throw new Error('El PIN debe tener entre 4 y 6 dígitos.');
    }
};

const resetDatabaseForInstallation = async (tx: any) => {
    await tx.saleReturnItem.deleteMany();
    await tx.saleReturn.deleteMany();
    await tx.voidSale.deleteMany();
    await tx.saleItem.deleteMany();
    await tx.sale.deleteMany();
    await tx.cashMovement.deleteMany();
    await tx.auditEvent.deleteMany();
    await tx.inventoryMovement.deleteMany();
    await tx.shift.deleteMany();
    await tx.creditPayment.deleteMany();
    await tx.credit.deleteMany();
    await tx.customer.deleteMany();
    await tx.expense.deleteMany();
    await tx.product.deleteMany();
    await tx.category.deleteMany();
    await tx.user.deleteMany();
};

const completeInstallation = async (payload: CompleteInstallationPayload) => {
    const businessName = payload?.businessName?.trim();
    const branchName = payload?.branchName?.trim();
    const ownerName = payload?.ownerName?.trim();
    const cashierName = payload?.cashierName?.trim();
    const ownerPin = payload?.ownerPin?.trim();
    const cashierPin = payload?.cashierPin?.trim();

    if (!businessName) throw new Error('El nombre del negocio es obligatorio.');
    if (!branchName) throw new Error('El nombre de la sucursal es obligatorio.');
    if (!ownerName) throw new Error('El nombre del dueño es obligatorio.');
    if (!cashierName) throw new Error('El nombre del cajero es obligatorio.');
    validatePin(ownerPin);
    validatePin(cashierPin);

    const status = await getInstallationStatus();
    if (status.completed) {
        throw new Error('La instalación inicial ya fue completada.');
    }

    const ownerDefaults = defaultPermissionsForRole('OWNER');
    const cashierDefaults = defaultPermissionsForRole('CASHIER');
    const branchId = slugify(branchName) || 'main-branch';

    await prisma.$transaction(async (tx: any) => {
        await resetDatabaseForInstallation(tx);

        const ownerUsername = await buildUsername(ownerName, 'owner', tx);
        const cashierUsername = await buildUsername(cashierName, 'cashier', tx);
        const currentConfig = await tx.config.findUnique({ where: { branchId: 'main-branch' } });
        const currentSettings = parseAppSettings(currentConfig?.themeColors);

        const owner = await tx.user.create({
            data: {
                name: ownerName,
                username: ownerUsername,
                password: 'pin-login',
                role: 'OWNER',
                pinHash: hashPin(ownerPin),
                active: true,
                ...ownerDefaults,
            },
        });

        const cashier = await tx.user.create({
            data: {
                name: cashierName,
                username: cashierUsername,
                password: 'pin-login',
                role: 'CASHIER',
                pinHash: hashPin(cashierPin),
                active: true,
                ...cashierDefaults,
            },
        });

        await tx.config.update({
            where: { branchId: 'main-branch' },
            data: {
                businessName,
                installationCompleted: true,
                installedAt: new Date(),
                themeColors: JSON.stringify({
                    ...currentSettings,
                    dailyReportSync: {
                        ...currentSettings.dailyReportSync,
                        branchName,
                        branchId,
                    },
                    ticket: {
                        ...DEFAULT_TICKET_CONFIG,
                        business: {
                            ...DEFAULT_TICKET_CONFIG.business,
                            name: businessName,
                        },
                    },
                }),
            },
        });

        await tx.auditEvent.createMany({
            data: [
                {
                    type: 'INSTALLATION_COMPLETED',
                    message: `Instalación inicial completada para ${businessName}`,
                    actorUserId: owner.id,
                    entityType: 'CONFIG',
                    entityId: 'main-branch',
                    details: JSON.stringify({ businessName, branchName, branchId }),
                },
                {
                    type: 'USER_CREATED',
                    message: `Cajero inicial creado: ${cashier.name}`,
                    actorUserId: owner.id,
                    entityType: 'USER',
                    entityId: cashier.id,
                },
            ],
        });
    });

    return getInstallationStatus();
};

const getSystemRequirementsStatus = async () => {
    ensureRuntimePaths();

    const checks = [
        {
            id: 'data-dir',
            label: 'Directorio local de datos',
            ok: fs.existsSync(runtimeDataDir),
            detail: runtimeDataDir,
        },
        {
            id: 'database',
            label: 'Base de datos SQLite',
            ok: fs.existsSync(dbPath),
            detail: dbPath,
        },
        {
            id: 'write-access',
            label: 'Permiso de escritura local',
            ok: (() => {
                try {
                    fs.accessSync(runtimeDataDir, fs.constants.W_OK);
                    return true;
                } catch {
                    return false;
                }
            })(),
            detail: runtimeDataDir,
        },
        {
            id: 'openssl',
            label: 'Runtime OpenSSL disponible',
            ok: Boolean(process.versions.openssl),
            detail: process.versions.openssl || 'No disponible',
        },
    ];

    return {
        ok: checks.every((check) => check.ok),
        platform: process.platform,
        arch: process.arch,
        appVersion: app.getVersion(),
        checks,
    };
};

const getRangeBounds = (dateFrom?: string, dateTo?: string) => {
    const start = dateFrom ? new Date(dateFrom) : new Date();
    start.setHours(0, 0, 0, 0);

    const end = dateTo ? new Date(dateTo) : new Date(start);
    end.setHours(23, 59, 59, 999);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
        throw new Error('Rango de fechas inválido para resumen diario.');
    }

    return { start, end };
};

const upsertDailyReportSyncState = async (patch: { lastSyncedAt?: string; lastSyncError?: string }) => {
    const config = await ensureMainConfig();
    const current = parseAppSettings(config.themeColors);
    const next = normalizeAppSettings({
        ...current,
        dailyReportSync: {
            ...current.dailyReportSync,
            ...patch,
        },
    });

    await prisma.config.update({
        where: { branchId: 'main-branch' },
        data: { themeColors: JSON.stringify(next) },
    });

    return next;
};

const updateBackupSettingsState = async (patch: Partial<PersistedAppSettings['backups']>) => {
    const config = await ensureMainConfig();
    const current = parseAppSettings(config.themeColors);
    const next = normalizeAppSettings({
        ...current,
        backups: {
            ...current.backups,
            ...patch,
        },
    });

    await prisma.config.update({
        where: { branchId: 'main-branch' },
        data: { themeColors: JSON.stringify(next) },
    });

    return next;
};

const createBackupSnapshot = async (targetPath: string, auditType = 'BACKUP_CREATED', message = 'Respaldo creado') => {
    fs.copyFileSync(dbPath, targetPath);
    await logAudit({ type: auditType, message, details: { filePath: targetPath } });
    return targetPath;
};

const resolveAutomaticBackupDirectory = (settings: PersistedAppSettings) => {
    const candidate = settings.backups.useCustomDirectory ? settings.backups.customDirectoryPath.trim() : '';

    if (candidate) {
        if (!fs.existsSync(candidate)) {
            fs.mkdirSync(candidate, { recursive: true });
        }
        return candidate;
    }

    if (!fs.existsSync(runtimeBackupDir)) {
        fs.mkdirSync(runtimeBackupDir, { recursive: true });
    }

    return runtimeBackupDir;
};

const maybeRunAutomaticBackup = async () => {
    const config = await ensureMainConfig();
    const settings = parseAppSettings(config.themeColors);
    const backupSettings = settings.backups;

    if (!backupSettings.autoBackupEnabled) {
        return;
    }

    const now = new Date();
    const last = backupSettings.lastAutoBackupAt ? new Date(backupSettings.lastAutoBackupAt) : null;
    const intervalMs = Math.max(1, backupSettings.autoBackupIntervalDays) * 24 * 60 * 60 * 1000;

    if (last && !Number.isNaN(last.getTime()) && (now.getTime() - last.getTime()) < intervalMs) {
        return;
    }

    const backupDir = resolveAutomaticBackupDirectory(settings);
    const filePath = path.join(backupDir, `wippos-auto-backup-${now.toISOString().replace(/[:.]/g, '-')}.sqlite`);
    await createBackupSnapshot(filePath, 'AUTO_BACKUP_CREATED', 'Respaldo automático creado');
    pruneBackupsInDirectory(backupDir, 'wippos-auto-backup-', MAX_AUTO_BACKUPS);
    await updateBackupSettingsState({ lastAutoBackupAt: now.toISOString() });
};

const enqueueDailyReportSync = async (payload: any, filters: { dateFrom?: string; dateTo?: string }, endpointUrl: string, apiKey: string, errorMessage: string) => {
    const queue = readSyncQueue();
    const id = crypto
        .createHash('sha1')
        .update(`${endpointUrl}:${filters.dateFrom || ''}:${filters.dateTo || ''}:${JSON.stringify(payload.range || {})}:${JSON.stringify(payload.summary || {})}`)
        .digest('hex');
    const existingIndex = queue.findIndex((item) => item.id === id);
    const previous = existingIndex >= 0 ? queue[existingIndex] : null;
    const nextItem: DailyReportQueueItem = {
        id,
        payload,
        filters,
        endpointUrl,
        apiKey,
        createdAt: previous?.createdAt || new Date().toISOString(),
        attemptCount: Math.min(MAX_SYNC_ATTEMPTS, (previous?.attemptCount || 0) + 1),
        lastError: errorMessage,
        lastTriedAt: new Date().toISOString(),
    };

    if (existingIndex >= 0) {
        queue[existingIndex] = nextItem;
    } else {
        queue.push(nextItem);
    }
    writeSyncQueue(queue);
};

const flushDailyReportSyncQueue = async () => {
    const queue = readSyncQueue();
    if (!queue.length) {
        return { processed: 0, remaining: 0 };
    }

    const remaining: DailyReportQueueItem[] = [];

    for (const item of queue) {
        try {
            const response = await fetchWithTimeout(item.endpointUrl, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    ...(item.apiKey ? { authorization: `Bearer ${item.apiKey}` } : {}),
                },
                body: JSON.stringify(item.payload),
            });

            if (!response.ok) {
                const body = await response.text().catch(() => '');
                throw new Error(`Sync diario falló (${response.status}): ${body || response.statusText}`);
            }
        } catch (error) {
            const nextAttemptCount = (item.attemptCount || 0) + 1;
            if (nextAttemptCount < MAX_SYNC_ATTEMPTS) {
                remaining.push({
                    ...item,
                    attemptCount: nextAttemptCount,
                    lastError: error instanceof Error ? error.message : String(error),
                    lastTriedAt: new Date().toISOString(),
                });
            }
        }
    }

    writeSyncQueue(remaining);
    return { processed: queue.length, remaining: remaining.length };
};

const getBackupDirectoryInfo = async () => {
    const config = await ensureMainConfig();
    const settings = parseAppSettings(config.themeColors);
    const currentDirectory = resolveAutomaticBackupDirectory(settings);

    return {
        defaultDirectory: runtimeBackupDir,
        currentDirectory,
        usingCustomDirectory: settings.backups.useCustomDirectory && Boolean(settings.backups.customDirectoryPath.trim()),
    };
};

const getDailyReportSyncQueueStatus = async () => {
    const queue = readSyncQueue();
    const nextPending = queue
        .slice()
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))[0];

    return {
        pendingCount: queue.length,
        nextPendingAt: nextPending?.createdAt || '',
        lastQueuedError: queue.length ? queue[queue.length - 1]?.lastError || '' : '',
        queue,
    };
};

const getBackendHealth = async (endpointUrl: string) => {
    if (!endpointUrl?.trim()) {
        throw new Error('Debes capturar el endpoint backend.');
    }

    const target = new URL(endpointUrl);
    target.pathname = '/api/health';
    target.search = '';

    const response = await fetchWithTimeout(target.toString(), { method: 'GET' });
    if (!response.ok) {
        throw new Error(`Backend no disponible (${response.status})`);
    }

    return response.json();
};

const buildDailyReportPayload = async (filters: { dateFrom?: string; dateTo?: string } = {}) => {
    const config = await ensureMainConfig();
    const settings = parseAppSettings(config.themeColors);
    const { start, end } = getRangeBounds(filters.dateFrom, filters.dateTo);
    const whereSalesRange = { timestamp: { gte: start, lte: end } };
    const whereValidSales = { ...whereSalesRange, status: { not: 'VOID' } };
    const whereReturns = { createdAt: { gte: start, lte: end } };
    const whereCashMovements = { createdAt: { gte: start, lte: end } };
    const whereShifts = {
        OR: [
            { openedAt: { gte: start, lte: end } },
            { closedAt: { gte: start, lte: end } },
        ],
    };

    const [
        salesSummary,
        voidedSalesCount,
        returnsSummary,
        returnsByReasonRows,
        salesByMethodRows,
        salesByCashierRows,
        topProductRows,
        cashByTypeRows,
        shifts,
    ] = await Promise.all([
        prisma.sale.aggregate({
            where: whereValidSales,
            _count: { id: true },
            _sum: { total: true, subtotal: true, taxes: true },
        }),
        prisma.sale.count({
            where: { ...whereSalesRange, status: 'VOID' },
        }),
        prisma.saleReturn.aggregate({
            where: whereReturns,
            _count: { id: true },
            _sum: { totalReturned: true },
        }),
        prisma.saleReturn.groupBy({
            by: ['reason'],
            where: whereReturns,
            _count: { _all: true },
            _sum: { totalReturned: true },
        }),
        prisma.sale.groupBy({
            by: ['paymentMethod'],
            where: whereValidSales,
            _count: { _all: true },
            _sum: { total: true },
        }),
        prisma.sale.groupBy({
            by: ['cashierName'],
            where: whereValidSales,
            _count: { _all: true },
            _sum: { total: true },
        }),
        prisma.saleItem.groupBy({
            by: ['productId'],
            where: { sale: { is: whereValidSales } },
            _sum: { quantity: true, total: true },
            orderBy: { _sum: { total: 'desc' } },
            take: 20,
        }),
        prisma.cashMovement.findMany({
            where: whereCashMovements,
            select: {
                id: true,
                type: true,
                amount: true,
                reason: true,
                createdAt: true,
                actor: {
                    select: { name: true },
                },
            },
            orderBy: { createdAt: 'asc' },
        }),
        prisma.cashMovement.groupBy({
            by: ['type'],
            where: whereCashMovements,
            _sum: { amount: true },
        }),
        prisma.shift.findMany({
            where: whereShifts,
            select: {
                openedAt: true,
                closedAt: true,
            },
            orderBy: { openedAt: 'asc' },
        }),
    ]);

    const products = topProductRows.length
        ? await prisma.product.findMany({
            where: { id: { in: topProductRows.map((row: any) => row.productId) } },
            select: { id: true, sku: true, name: true },
        })
        : [];
    const productMap = new Map<string, { id: string; sku: string; name: string }>(
        products.map((product: any) => [product.id, product])
    );

    const salesByMethod = salesByMethodRows.map((row: any) => ({
        paymentMethod: row.paymentMethod || 'UNKNOWN',
        count: row._count._all || 0,
        total: row._sum.total || 0,
    }));

    const salesByCashier = salesByCashierRows.map((row: any) => ({
        cashierName: row.cashierName || 'Sin asignar',
        count: row._count._all || 0,
        total: row._sum.total || 0,
    }));

    const returnsByReason = returnsByReasonRows.map((row: any) => ({
        reason: row.reason || 'Sin motivo',
        count: row._count._all || 0,
        total: row._sum.totalReturned || 0,
    }));

    const topProducts = topProductRows.map((row: any) => {
        const product = productMap.get(row.productId);
        return {
            sku: product?.sku || '',
            name: product?.name || 'Producto',
            quantity: row._sum.quantity || 0,
            total: row._sum.total || 0,
        };
    });

    const cashSummary = cashByTypeRows.reduce((acc: any, movement: any) => {
        if (movement.type === 'CASH_IN') acc.cashIn += Number(movement._sum.amount || 0);
        if (movement.type === 'CASH_OUT') acc.cashOut += Number(movement._sum.amount || 0);
        return acc;
    }, { cashIn: 0, cashOut: 0 });

    return {
        generatedAt: new Date().toISOString(),
        range: {
            dateFrom: start.toISOString(),
            dateTo: end.toISOString(),
        },
        business: {
            name: config.businessName || settings.ticket.business.name || 'WipPos',
            branchId: settings.dailyReportSync.branchId || config.branchId,
        },
        summary: {
            salesCount: salesSummary._count.id || 0,
            voidedSalesCount,
            grossSales: salesSummary._sum.total || 0,
            subtotal: salesSummary._sum.subtotal || 0,
            taxes: salesSummary._sum.taxes || 0,
            returnsCount: returnsSummary._count.id || 0,
            totalReturned: returnsSummary._sum.totalReturned || 0,
            netSales: (salesSummary._sum.total || 0) - (returnsSummary._sum.totalReturned || 0),
            cashIn: cashSummary.cashIn,
            cashOut: cashSummary.cashOut,
            shiftsOpened: shifts.filter((shift: any) => shift.openedAt >= start && shift.openedAt <= end).length,
            shiftsClosed: shifts.filter((shift: any) => shift.closedAt && shift.closedAt >= start && shift.closedAt <= end).length,
        },
        breakdown: {
            salesByMethod,
            salesByCashier,
            returnsByReason,
            topProducts,
        },
    };
};

const syncDailyReport = async (filters: { dateFrom?: string; dateTo?: string } = {}) => {
    const config = await ensureMainConfig();
    const settings = parseAppSettings(config.themeColors);
    const syncSettings = settings.dailyReportSync;

    if (!syncSettings.enabled) {
        throw new Error('La sincronización de resumen diario está desactivada.');
    }
    if (!syncSettings.endpointUrl) {
        throw new Error('Debes configurar la URL del endpoint para resumen diario.');
    }

    const payload = await buildDailyReportPayload(filters);
    try {
        const response = await fetchWithTimeout(syncSettings.endpointUrl, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                ...(syncSettings.apiKey ? { authorization: `Bearer ${syncSettings.apiKey}` } : {}),
            },
            body: JSON.stringify(payload),
        });

        if (!response.ok) {
            const body = await response.text().catch(() => '');
            throw new Error(`Sync diario falló (${response.status}): ${body || response.statusText}`);
        }
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await enqueueDailyReportSync(payload, filters, syncSettings.endpointUrl, syncSettings.apiKey, message);
        await upsertDailyReportSyncState({ lastSyncedAt: '', lastSyncError: message });
        throw error;
    }

    const syncedAt = new Date().toISOString();
    await upsertDailyReportSyncState({ lastSyncedAt: syncedAt, lastSyncError: '' });
    await flushDailyReportSyncQueue();
    await logAudit({
        type: 'DAILY_REPORT_SYNCED',
        message: 'Resumen diario sincronizado',
        entityType: 'CONFIG',
        entityId: config.branchId,
        details: { syncedAt, filters, endpointUrl: syncSettings.endpointUrl },
    });

    return { success: true, syncedAt, payload };
};

const getOpenShift = async () => prisma.shift.findFirst({ where: { status: 'OPEN' }, orderBy: { openedAt: 'desc' } });

const logAudit = async (payload: {
    type: string;
    message: string;
    actorUserId?: string | null;
    authorizedByUserId?: string | null;
    entityType?: string;
    entityId?: string;
    shiftId?: string | null;
    details?: unknown;
}) => {
    await prisma.auditEvent.create({
        data: {
            type: payload.type,
            message: payload.message,
            actorUserId: payload.actorUserId || null,
            authorizedByUserId: payload.authorizedByUserId || null,
            entityType: payload.entityType || null,
            entityId: payload.entityId || null,
            shiftId: payload.shiftId || null,
            details: payload.details ? JSON.stringify(payload.details) : null,
        },
    });
};

const assertStockForSale = (enabled: boolean, items: Array<{ name: string; stock: number; qtyRequested: number }>) => {
    if (!enabled) return;
    for (const item of items) {
        if (item.stock < item.qtyRequested) {
            throw new Error(`Stock insuficiente para ${item.name}. Disponible: ${item.stock}`);
        }
    }
};

const assertValidReturnQuantities = (items: Array<{ saleItemId: string; soldQuantity: number; alreadyReturned: number; requestedReturn: number }>) => {
    for (const item of items) {
        if (!Number.isFinite(item.requestedReturn) || item.requestedReturn <= 0) {
            throw new Error('Cantidad de devolución inválida.');
        }
        const maxAllowed = item.soldQuantity - item.alreadyReturned;
        if (item.requestedReturn > maxAllowed) {
            throw new Error(`No se puede devolver más de lo vendido para ${item.saleItemId}. Máximo: ${maxAllowed}`);
        }
    }
};

const toTicketConfig = (cfg: any, settings: PersistedAppSettings): TicketConfig => ({
    ...settings.ticket,
    business: {
        ...settings.ticket.business,
        name: settings.ticket.business.name || cfg.businessName || 'WipPos',
        address: settings.ticket.business.address || cfg.businessAddress || '',
        phone: settings.ticket.business.phone || cfg.businessPhone || '',
        rfc: settings.ticket.business.rfc || cfg.businessRfc || '',
        footerMessage: settings.ticket.business.footerMessage || cfg.ticketFooter || 'Gracias por su compra',
    },
});

const toSaleTicketModel = (sale: any): TicketSaleLike => ({
    title: sale.status === 'VOID' ? 'Venta anulada' : 'Ticket de venta',
    folio: sale.folio || sale.id,
    timestamp: sale.timestamp,
    cashierName: sale.cashierName || '-',
    paymentMethod: sale.paymentMethod || 'N/A',
    paymentReference: sale.paymentReference || null,
    subtotal: Number(sale.subtotal || 0),
    taxes: Number(sale.taxes || 0),
    total: Number(sale.total || 0),
    items: (sale.items || []).map((item: any) => ({
        name: item.product?.name || 'Producto',
        qty: Number(item.quantity || 0),
        unit: item.unit || item.product?.saleUnit || 'pz',
        price: Number(item.price || 0),
        subtotal: Number(item.total || 0),
        decimalQuantity: Boolean(item.product?.decimalQuantity),
    })),
});

const toReturnTicketModel = (ret: any): TicketSaleLike => ({
    title: 'Comprobante de devolución',
    folio: `DEV-${ret.id.slice(0, 8).toUpperCase()}`,
    timestamp: ret.createdAt,
    cashierName: ret.createdBy || '-',
    paymentMethod: ret.paymentMethod || ret.sale?.paymentMethod || 'N/A',
    paymentReference: ret.sale?.paymentReference || null,
    subtotal: Number(ret.totalReturned || 0),
    taxes: 0,
    total: Number(ret.totalReturned || 0),
    note: `Venta origen: ${ret.sale?.folio || ret.saleId}. Motivo: ${ret.reason}.`,
    items: (ret.items || []).map((item: any) => ({
        name: item.saleItem?.product?.name || 'Producto',
        qty: Number(item.quantity || 0),
        unit: item.saleItem?.unit || item.saleItem?.product?.saleUnit || 'pz',
        price: Number(item.saleItem?.price || 0),
        subtotal: Number(item.total || 0),
        decimalQuantity: Boolean(item.saleItem?.product?.decimalQuantity),
    })),
});

const printHtml = async (html: string, printerName?: string) => {
    const win = new BrowserWindow({ show: false });
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise<void>((resolve, reject) => {
        win.webContents.print(
            { silent: true, printBackground: true, deviceName: printerName || undefined },
            (success, errorType) => {
                if (!success) reject(new Error(errorType || 'No se pudo imprimir'));
                else resolve();
            }
        );
    });
    win.destroy();
};

const exportHtmlToPdf = async (html: string, defaultName: string) => {
    const target = await dialog.showSaveDialog({
        title: 'Exportar reporte PDF',
        defaultPath: path.join(app.getPath('documents'), defaultName),
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });

    if (target.canceled || !target.filePath) {
        return { canceled: true };
    }

    const tempHtmlPath = path.join(app.getPath('temp'), `wippos_report_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.html`);
    fs.writeFileSync(tempHtmlPath, html, 'utf8');

    const win = new BrowserWindow({ show: false });
    try {
        await win.loadFile(tempHtmlPath);
        const pdf = await win.webContents.printToPDF({
            printBackground: true,
            pageSize: 'A4',
            margins: {
                top: 0.4,
                bottom: 0.4,
                left: 0.4,
                right: 0.4,
            },
        });
        fs.writeFileSync(target.filePath, pdf);
    } finally {
        win.destroy();
        try { fs.unlinkSync(tempHtmlPath); } catch { /* ignore */ }
    }

    return { canceled: false, filePath: target.filePath };
};

const parseDetails = (value: string | null) => {
    if (!value) return null;
    try {
        return JSON.parse(value);
    } catch {
        return value;
    }
};

app.whenReady().then(() => {
    ensureRuntimePaths();
    runMigrationsOnStartup();
    if (process.platform === 'darwin' && app.dock && fs.existsSync(appIconPath)) {
        app.dock.setIcon(appIconPath);
    }
    createWindow();

    (async () => {
        await ensureMainConfig();
        await maybeRunAutomaticBackup();
        await flushDailyReportSyncQueue().catch((error) => {
            console.error('Could not flush pending daily report queue on startup:', error);
        });
    })().catch((error) => {
        console.error('Startup initialization failed:', error);
    });

    try {
        if (fs.existsSync(dbPath)) {
            fs.copyFileSync(dbPath, path.join(runtimeBackupDir, `db_backup_${Date.now()}.sqlite`));
            pruneBackupsInDirectory(runtimeBackupDir, 'db_backup_', MAX_STARTUP_BACKUPS);
        }
    } catch (error) {
        console.error('Failed to create startup backup:', error);
    }

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('open-cash-drawer', async () => ({ success: true }));
ipcMain.handle('cut-receipt', async () => ({ success: true }));

ipcMain.handle('get-active-users', async () => {
    const users = await prisma.user.findMany({
        where: { active: true },
        orderBy: { createdAt: 'asc' },
    });
    return users.map(toSessionUser);
});

ipcMain.handle('list-users', async () => {
    const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
    return users.map(toSessionUser);
});

ipcMain.handle('list-customers', async (_, filters: { search?: string; debtOnly?: boolean } = {}) => {
    const where: any = {};
    if (filters.search?.trim()) {
        const text = filters.search.trim();
        where.OR = [
            { name: { contains: text } },
            { phone: { contains: text } },
        ];
    }
    if (filters.debtOnly) {
        where.credit = { is: { pendingBalance: { gt: 0 } } };
    }
    const customers = await prisma.customer.findMany({
        where,
        select: {
            id: true,
            name: true,
            phone: true,
            notes: true,
            active: true,
            createdAt: true,
            updatedAt: true,
            credit: {
                select: {
                    pendingBalance: true,
                    creditLimit: true,
                },
            },
            sales: {
                where: { pendingAmount: { gt: 0 } },
                select: { id: true },
            },
        },
        orderBy: { name: 'asc' },
    }) as any[];
    return customers.map((customer: any) => ({
        ...customer,
        pendingBalance: customer.credit?.pendingBalance || 0,
        creditLimit: customer.credit?.creditLimit || 0,
        outstandingSales: customer.sales.length,
    }));
});

ipcMain.handle('upsert-customer', async (_, payload: { id?: string; name: string; phone?: string; notes?: string; active?: boolean; creditLimit?: number }) => {
    const name = payload?.name?.trim();
    if (!name) throw new Error('El nombre del cliente es obligatorio.');
    const creditLimit = Math.max(0, Number(payload.creditLimit || 0));

    return prisma.$transaction(async (tx: any) => {
        const customer: any = payload.id
            ? await tx.customer.update({
                where: { id: payload.id },
                data: {
                    name,
                    phone: payload.phone?.trim() || null,
                    notes: payload.notes?.trim() || null,
                    active: typeof payload.active === 'boolean' ? payload.active : true,
                },
            })
            : await tx.customer.create({
                data: {
                    name,
                    phone: payload.phone?.trim() || null,
                    notes: payload.notes?.trim() || null,
                    active: typeof payload.active === 'boolean' ? payload.active : true,
                },
            });

        const credit = await tx.credit.upsert({
            where: { customerId: customer.id },
            update: { creditLimit },
            create: { customerId: customer.id, creditLimit, pendingBalance: 0 },
        });

        return { ...customer, credit };
    });
});

ipcMain.handle('get-customer-statement', async (_, customerId: string) => {
    const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        include: {
            credit: { include: { payments: { orderBy: { timestamp: 'desc' } } } },
            sales: { where: { paymentMethod: 'CREDIT' }, orderBy: { timestamp: 'desc' } },
        },
    }) as any;
    if (!customer) throw new Error('Cliente no encontrado.');
    return customer;
});

ipcMain.handle('add-credit-payment', async (_, payload: { customerId: string; amount: number }) => {
    const amount = Number(payload.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Monto inválido.');

    return prisma.$transaction(async (tx: any) => {
        const credit = await tx.credit.findUnique({
            where: { customerId: payload.customerId },
            include: {
                customer: true,
            },
        });
        if (!credit) throw new Error('El cliente no tiene crédito configurado.');
        if (credit.pendingBalance <= 0) throw new Error('El cliente no tiene saldo pendiente.');

        let remaining = Math.min(amount, credit.pendingBalance);
        const sales = await tx.sale.findMany({
            where: { customerId: payload.customerId, paymentMethod: 'CREDIT', pendingAmount: { gt: 0 } },
            orderBy: { timestamp: 'asc' },
        }) as any[];

        for (const sale of sales) {
            if (remaining <= 0) break;
            const applied = Math.min(remaining, sale.pendingAmount || 0);
            await tx.sale.update({
                where: { id: sale.id },
                data: { pendingAmount: Math.max(0, (sale.pendingAmount || 0) - applied) },
            });
            remaining -= applied;
        }

        const appliedAmount = Math.min(amount, credit.pendingBalance);
        await tx.creditPayment.create({
            data: {
                creditId: credit.id,
                amount: appliedAmount,
            },
        });

        const updated = await tx.credit.update({
            where: { id: credit.id },
            data: { pendingBalance: Math.max(0, credit.pendingBalance - appliedAmount) },
        });

        return updated;
    });
});

ipcMain.handle('create-cashier', async (_, payload: { name: string; pin: string }) => {
    const name = payload?.name?.trim();
    const pin = payload?.pin?.trim();
    if (!name) throw new Error('El nombre del cajero es obligatorio.');
    if (!pin || pin.length < 4 || pin.length > 6 || !/^\d+$/.test(pin)) {
        throw new Error('El PIN debe tener entre 4 y 6 dígitos.');
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'cashier';
    const suffix = Math.random().toString(36).slice(2, 6);
    const defaults = defaultPermissionsForRole('CASHIER');
    const user = await prisma.user.create({
        data: {
            name,
            username: `${slug}-${suffix}`,
            password: 'pin-login',
            role: 'CASHIER',
            pinHash: hashPin(pin),
            active: true,
            ...defaults,
        },
    });
    await logAudit({ type: 'USER_CREATED', message: `Cajero creado: ${user.name}`, actorUserId: user.id, entityType: 'USER', entityId: user.id });
    return toSessionUser(user);
});

ipcMain.handle('update-user-permissions', async (_, payload: { userId: string; permissions: UserPermissions }) => {
    const user = await prisma.user.update({
        where: { id: payload.userId },
        data: {
            canDiscount: !!payload.permissions.canDiscount,
            canChangePrice: !!payload.permissions.canChangePrice,
            canReturn: !!payload.permissions.canReturn,
            canVoidSale: !!payload.permissions.canVoidSale,
            canCashInOut: !!payload.permissions.canCashInOut,
            canViewHistory: !!payload.permissions.canViewHistory,
        },
    });
    await logAudit({ type: 'USER_PERMISSIONS_UPDATED', message: `Permisos actualizados: ${user.name}`, actorUserId: user.id, entityType: 'USER', entityId: user.id, details: payload.permissions });
    return toSessionUser(user);
});

ipcMain.handle('set-user-active', async (_, payload: { userId: string; active: boolean }) => {
    const user = await prisma.user.findUnique({ where: { id: payload.userId } });
    if (!user) throw new Error('Usuario no encontrado.');
    if (normalizeRole(user.role) === 'OWNER' && !payload.active) throw new Error('No se puede desactivar al dueño.');
    const updated = await prisma.user.update({ where: { id: payload.userId }, data: { active: payload.active } });
    await logAudit({ type: 'USER_STATUS_UPDATED', message: `Usuario ${updated.name} ${updated.active ? 'activo' : 'inactivo'}`, actorUserId: updated.id, entityType: 'USER', entityId: updated.id });
    return toSessionUser(updated);
});

ipcMain.handle('reset-user-pin', async (_, payload: { userId: string; newPin: string }) => {
    const pin = payload?.newPin?.trim();
    if (!pin || pin.length < 4 || pin.length > 6 || !/^\d+$/.test(pin)) throw new Error('El PIN debe tener entre 4 y 6 dígitos.');
    const user = await prisma.user.findUnique({ where: { id: payload.userId } });
    if (!user) throw new Error('Usuario no encontrado.');
    await prisma.user.update({ where: { id: payload.userId }, data: { pinHash: hashPin(pin) } });
    await logAudit({ type: 'USER_PIN_RESET', message: `PIN actualizado para ${user.name}`, actorUserId: user.id, entityType: 'USER', entityId: user.id });
    return { success: true };
});

ipcMain.handle('login-with-pin', async (_, payload: { userId: string; pin: string }) => {
    const user = await prisma.user.findUnique({ where: { id: payload.userId } });
    if (!user || !user.active) throw new Error('Usuario no disponible.');
    if (!payload?.pin || !verifyPin(payload.pin, user.pinHash)) throw new Error('PIN incorrecto.');
    await logAudit({ type: 'LOGIN', message: `Inicio de sesión: ${user.name}`, actorUserId: user.id });
    return toSessionUser(user);
});

ipcMain.handle('verify-owner-pin', async (_, payload: { pin: string; reason?: string; actorUserId?: string }) => {
    const owner = await prisma.user.findFirst({ where: { active: true, role: { in: ['OWNER', 'SuperAdmin', 'Admin'] } } });
    if (!owner || !verifyPin(payload.pin, owner.pinHash)) {
        throw new Error('PIN de dueño inválido.');
    }
    await logAudit({
        type: 'OWNER_OVERRIDE',
        message: `Autorización OWNER: ${payload.reason || 'N/A'}`,
        actorUserId: payload.actorUserId || null,
        authorizedByUserId: owner.id,
        details: { reason: payload.reason || '' },
    });
    return toSessionUser(owner);
});

ipcMain.handle('get-installation-status', async () => getInstallationStatus());
ipcMain.handle('complete-installation', async (_, payload: CompleteInstallationPayload) => completeInstallation(payload));
ipcMain.handle('get-system-requirements-status', async () => getSystemRequirementsStatus());

ipcMain.handle('logout', async (_, payload: { userId?: string }) => {
    if (payload?.userId) {
        await logAudit({ type: 'LOGOUT', message: 'Cierre de sesión', actorUserId: payload.userId });
    }
    return { success: true };
});

ipcMain.handle('get-products', async (_, opts?: string | { search?: string; page?: number; pageSize?: number }) => {
    const search = typeof opts === 'string' ? opts : opts?.search;
    const where = search
        ? {
            OR: [
                { name: { contains: search } },
                { sku: { contains: search } },
                { category: { is: { name: { contains: search } } } },
            ],
        }
        : undefined;

    const page = typeof opts === 'object' && opts?.page != null ? Math.max(1, opts.page) : undefined;
    const pageSize = page != null && typeof opts === 'object' ? Math.max(1, opts.pageSize ?? 50) : undefined;

    if (page != null) {
        const skip = (page - 1) * (pageSize!);
        const [items, total] = await Promise.all([
            prisma.product.findMany({
                where,
                include: { category: true },
                orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }],
                skip,
                take: pageSize,
            }),
            prisma.product.count({ where }),
        ]);
        return { items, total, page, pageSize };
    }

    return prisma.product.findMany({ where, include: { category: true }, orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }] });
});

ipcMain.handle('upsert-product', async (_, productData: any) => {
    const { id, categoryId, sku, name, ...rest } = productData;
    if (!sku?.trim()) throw new Error('El SKU es obligatorio.');
    if (!name?.trim()) throw new Error('El nombre del producto es obligatorio.');

    const skuTrimmed = sku.trim();
    const duplicate = await prisma.product.findFirst({
        where: { sku: skuTrimmed, ...(id ? { id: { not: id } } : {}) },
    });
    if (duplicate) throw new Error(`Ya existe un producto con el SKU "${skuTrimmed}".`);

    const data = {
        ...rest,
        sku: skuTrimmed,
        name: name.trim(),
        categoryId: categoryId || null,
    };
    if (id) return prisma.product.update({ where: { id }, data, include: { category: true } });
    return prisma.product.create({ data, include: { category: true } });
});

ipcMain.handle('delete-product', async (_, id: string) => {
    const saleCount = await prisma.saleItem.count({ where: { productId: id } });
    if (saleCount > 0) throw new Error(`No se puede eliminar: el producto tiene ${saleCount} venta(s) asociada(s).`);
    return prisma.product.delete({ where: { id } });
});

ipcMain.handle('get-categories', async () => {
    const categories = await prisma.category.findMany({
        include: { _count: { select: { products: true } } },
        orderBy: { name: 'asc' },
    });
    return categories.map((category: any) => ({
        ...category,
        productsCount: category._count.products,
    }));
});

ipcMain.handle('upsert-category', async (_, payload: { id?: string; name: string; color?: string; active?: boolean }) => {
    const name = payload?.name?.trim();
    if (!name) throw new Error('El nombre de la categoría es obligatorio.');

    const existingByName = await prisma.category.findFirst({
        where: {
            name,
            ...(payload.id ? { id: { not: payload.id } } : {}),
        },
    });
    if (existingByName) throw new Error('Ya existe una categoría con ese nombre.');

    const slugBase = slugify(name);
    if (!slugBase) throw new Error('Nombre de categoría inválido.');

    const existingBySlug = await prisma.category.findFirst({
        where: {
            slug: slugBase,
            ...(payload.id ? { id: { not: payload.id } } : {}),
        },
    });

    const slug = existingBySlug ? `${slugBase}-${Date.now()}` : slugBase;
    const data = {
        name,
        slug,
        color: payload.color || '#3b82f6',
        active: typeof payload.active === 'boolean' ? payload.active : true,
    };

    if (payload.id) {
        return prisma.category.update({ where: { id: payload.id }, data });
    }

    return prisma.category.create({ data });
});

ipcMain.handle('delete-category', async (_, id: string) => {
    return prisma.$transaction(async (tx: any) => {
        await tx.product.updateMany({ where: { categoryId: id }, data: { categoryId: null } });
        return tx.category.delete({ where: { id } });
    });
});

ipcMain.handle('add-inventory-movement', async (_, data: {
    productId: string;
    quantity: number;
    reason?: string;
    movementType?: string;
    unit?: string;
    userId?: string;
    shiftId?: string;
}) => {
    const movementType = data.movementType || 'RESTOCK';
    const sign = movementType === 'ADJUSTMENT_OUT' ? -1 : 1;
    const qty = Math.abs(Number(data.quantity || 0));
    if (!qty) throw new Error('Cantidad inválida.');

    let movement: any;

    await prisma.$transaction(async (tx: any) => {
        movement = await tx.inventoryMovement.create({
            data: {
                productId: data.productId,
                quantity: qty * sign,
                movementType,
                reason: data.reason || null,
                unit: data.unit || 'PIECES',
                userId: data.userId || null,
                shiftId: data.shiftId || null,
            },
        });

        await tx.product.update({
            where: { id: data.productId },
            data: { stock: { increment: qty * sign } },
        });
    });

    try {
        await logAudit({
            type: 'INVENTORY_ADJUSTMENT',
            message: `Movimiento inventario ${movementType}`,
            actorUserId: data.userId || null,
            entityType: 'INVENTORY_MOVEMENT',
            entityId: movement.id,
            shiftId: data.shiftId || null,
            details: movement,
        });
    } catch (auditError) {
        console.error('logAudit failed (non-critical):', auditError);
    }

    return movement;
});

ipcMain.handle('get-inventory-movements', async (_, filters: any = {}) => {
    const where: any = {};
    if (filters.productId) where.productId = filters.productId;
    const take = filters.limit || 50;
    return prisma.inventoryMovement.findMany({
        where,
        take,
        orderBy: { date: 'desc' },
        include: { product: true },
    });
});

ipcMain.handle('get-config', async () => ensureMainConfig());

ipcMain.handle('update-config', async (_, data: any) => {
    const updated = await prisma.config.update({ where: { branchId: 'main-branch' }, data });
    await logAudit({ type: 'CONFIG_UPDATED', message: 'Configuración general actualizada', details: data });
    return updated;
});

ipcMain.handle('get-app-settings', async () => {
    const config = await ensureMainConfig();
    return parseAppSettings(config.themeColors);
});

ipcMain.handle('update-app-settings', async (_, settings: Partial<PersistedAppSettings>) => {
    const current = await ensureMainConfig();
    const previous = parseAppSettings(current.themeColors);
    const normalized: PersistedAppSettings = normalizeAppSettings({ ...previous, ...settings });
    await prisma.config.update({ where: { branchId: 'main-branch' }, data: { themeColors: JSON.stringify(normalized) } });
    await logAudit({ type: 'APP_SETTINGS_UPDATED', message: 'Ajustes de app actualizados', details: normalized });
    return normalized;
});

ipcMain.handle('sync-daily-report', async (_, filters: { dateFrom?: string; dateTo?: string } = {}) => {
    return syncDailyReport(filters);
});

ipcMain.handle('retry-pending-daily-reports', async () => {
    const result = await flushDailyReportSyncQueue();
    await upsertDailyReportSyncState({
        lastSyncError: result.remaining ? `Quedan ${result.remaining} reportes pendientes por reenviar.` : '',
    });
    return result;
});

ipcMain.handle('get-daily-report-backend-health', async (_, payload: { endpointUrl: string }) => {
    return getBackendHealth(payload.endpointUrl);
});

ipcMain.handle('upload-ticket-logo', async () => {
    const result = await dialog.showOpenDialog({
        title: 'Seleccionar logo del ticket',
        properties: ['openFile'],
        filters: [
            { name: 'Imagen', extensions: ['png', 'jpg', 'jpeg'] },
        ],
    });
    if (result.canceled || !result.filePaths.length) {
        return null;
    }
    const filePath = result.filePaths[0];
    const ext = path.extname(filePath).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
    const raw = fs.readFileSync(filePath);
    const dataUrl = `data:${mime};base64,${raw.toString('base64')}`;
    return {
        type: 'base64',
        value: dataUrl,
    };
});

ipcMain.handle('get-open-shift', async () => {
    const openShift = await getOpenShift();
    if (!openShift) return null;
    return prisma.shift.findUnique({
        where: { id: openShift.id },
        include: {
            user: true,
            cashMovements: true,
        },
    });
});

ipcMain.handle('open-shift', async (_, payload: { userId: string; openingFloat: number; notes?: string }) => {
    const existing = await getOpenShift();
    if (existing) throw new Error('Ya existe un turno abierto.');
    const amount = Number(payload.openingFloat);
    if (!Number.isFinite(amount) || amount < 0) throw new Error('Efectivo inicial inválido.');

    const sanitizeNotes = (v: string | null | undefined) => v ? v.trim().replace(/\s+/g, ' ').slice(0, 500) || null : null;

    const shift = await prisma.shift.create({
        data: {
            userId: payload.userId,
            openingFloat: amount,
            notes: sanitizeNotes(payload.notes),
            status: 'OPEN',
        },
        include: { user: true },
    });

    await logAudit({
        type: 'SHIFT_OPENED',
        message: `Turno abierto por ${shift.user.name}`,
        actorUserId: payload.userId,
        shiftId: shift.id,
        entityType: 'SHIFT',
        entityId: shift.id,
        details: { openingFloat: amount, notes: payload.notes || null },
    });

    return shift;
});

const computeShiftClose = async (shiftId: string, tx: any = prisma) => {
    const shift = await tx.shift.findUnique({ where: { id: shiftId } });
    if (!shift) throw new Error('Turno no encontrado.');

    const sales = await tx.sale.aggregate({
        where: { shiftId, status: { not: 'VOID' } },
        _sum: { total: true },
    });

    const cashSales = await tx.sale.aggregate({
        where: { shiftId, status: { not: 'VOID' }, paymentMethod: 'CASH' },
        _sum: { total: true },
    });

    const cashReturns = await tx.saleReturn.aggregate({
        where: { shiftId, paymentMethod: 'CASH' },
        _sum: { totalReturned: true },
    });

    const cashIn = await tx.cashMovement.aggregate({
        where: { shiftId, type: 'CASH_IN' },
        _sum: { amount: true },
    });

    const cashOut = await tx.cashMovement.aggregate({
        where: { shiftId, type: 'CASH_OUT' },
        _sum: { amount: true },
    });

    const expectedCash =
        (shift.openingFloat || 0) +
        (cashSales._sum.total || 0) +
        (cashIn._sum.amount || 0) -
        (cashOut._sum.amount || 0) -
        (cashReturns._sum.totalReturned || 0);

    return {
        totalSales: sales._sum.total || 0,
        cashSales: cashSales._sum.total || 0,
        cashIn: cashIn._sum.amount || 0,
        cashOut: cashOut._sum.amount || 0,
        cashReturns: cashReturns._sum.totalReturned || 0,
        expectedCash,
    };
};

ipcMain.handle('close-shift', async (_, payload: { shiftId: string; userId: string; closingCount: number; notes?: string }) => {
    const summary = await computeShiftClose(payload.shiftId);
    const result = await prisma.$transaction(async (tx: any) => {
        const shift = await tx.shift.findUnique({ where: { id: payload.shiftId }, include: { user: true } });
        if (!shift || shift.status !== 'OPEN') throw new Error('Turno no disponible para cierre.');

        const closing = Number(payload.closingCount);
        if (!Number.isFinite(closing) || closing < 0) throw new Error('Efectivo contado inválido.');

        const updated = await tx.shift.update({
            where: { id: payload.shiftId },
            data: {
                closedAt: new Date(),
                closingCount: closing,
                expectedCash: summary.expectedCash,
                difference: closing - summary.expectedCash,
                notes: payload.notes || shift.notes,
                status: 'CLOSED',
            },
            include: { cashMovements: true, user: true },
        });

        return {
            shift: updated,
            summary,
            auditPayload: {
                type: 'SHIFT_CLOSED',
                message: `Turno cerrado por ${shift.user.name}`,
                actorUserId: payload.userId,
                shiftId: shift.id,
                entityType: 'SHIFT',
                entityId: shift.id,
                details: { closingCount: closing, ...summary, difference: closing - summary.expectedCash },
            },
        };
    }, { timeout: 20000, maxWait: 10000 });

    try {
        await logAudit(result.auditPayload);
    } catch (auditError) {
        console.error('logAudit failed (non-critical):', auditError);
    }

    try {
        const current = parseAppSettings((await ensureMainConfig()).themeColors);
        if (current.dailyReportSync.enabled && current.dailyReportSync.autoSyncOnShiftClose && result.shift.closedAt) {
            const localDate = toLocalDateInput(result.shift.closedAt);
            await syncDailyReport({ dateFrom: localDate, dateTo: localDate });
        }
    } catch (error) {
        console.error('Daily report sync after shift close failed:', error);
    }

    return { shift: result.shift, summary: result.summary };
});

ipcMain.handle('add-cash-movement', async (_, payload: {
    shiftId: string;
    actorUserId: string;
    type: 'CASH_IN' | 'CASH_OUT';
    amount: number;
    reason: string;
    ownerPin?: string;
}) => {
    const actor = await prisma.user.findUnique({ where: { id: payload.actorUserId } });
    if (!actor) throw new Error('Usuario no encontrado.');
    const role = normalizeRole(actor.role);
    const settings = parseAppSettings((await ensureMainConfig()).themeColors);

    let authorizedByUserId: string | null = null;
    const needsOverride =
        payload.type === 'CASH_OUT' &&
        settings.cashOutRequiresOwnerOverride &&
        !(actor.canCashInOut || role === 'OWNER');

    if (needsOverride) {
        if (!payload.ownerPin) throw new Error('Se requiere autorización OWNER para retiro.');
        const owner = await prisma.user.findFirst({ where: { active: true, role: { in: ['OWNER', 'SuperAdmin', 'Admin'] } } });
        if (!owner || !verifyPin(payload.ownerPin, owner.pinHash)) throw new Error('PIN OWNER inválido.');
        authorizedByUserId = owner.id;
    } else if (!(actor.canCashInOut || role === 'OWNER')) {
        throw new Error('No tienes permiso para movimientos de efectivo.');
    }

    const amount = Number(payload.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Monto inválido.');
    if (!payload.reason?.trim()) throw new Error('Motivo obligatorio.');

    const shift = await prisma.shift.findUnique({ where: { id: payload.shiftId } });
    if (!shift || shift.status !== 'OPEN') throw new Error('Turno no abierto.');

    const movement = await prisma.cashMovement.create({
        data: {
            shiftId: payload.shiftId,
            actorUserId: payload.actorUserId,
            authorizedByUserId,
            type: payload.type,
            amount,
            reason: payload.reason.trim(),
        },
    });

    await logAudit({
        type: payload.type,
        message: `${payload.type === 'CASH_IN' ? 'Entrada' : 'Retiro'} de efectivo`,
        actorUserId: payload.actorUserId,
        authorizedByUserId,
        shiftId: payload.shiftId,
        entityType: 'CASH_MOVEMENT',
        entityId: movement.id,
        details: movement,
    });

    return movement;
});

ipcMain.handle('get-cash-movements', async (_, filters: any = {}) => {
    const where: any = {};

    if (filters.shiftId) where.shiftId = filters.shiftId;
    if (filters.type && filters.type !== 'ALL') where.type = filters.type;
    if (filters.actorUserId) where.actorUserId = filters.actorUserId;
    if (filters.dateFrom || filters.dateTo) {
        where.createdAt = {};
        if (filters.dateFrom) {
            const start = new Date(filters.dateFrom);
            start.setHours(0, 0, 0, 0);
            where.createdAt.gte = start;
        }
        if (filters.dateTo) {
            const end = new Date(filters.dateTo);
            end.setHours(23, 59, 59, 999);
            where.createdAt.lte = end;
        }
    }

    return prisma.cashMovement.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: filters.limit || 200,
        include: {
            actor: true,
            authorizedBy: true,
            shift: {
                include: { user: true },
            },
        },
    });
});

ipcMain.handle('get-shifts', async (_, filters: any = {}) => {
    const where: any = {};
    if (filters.status && filters.status !== 'ALL') where.status = filters.status;
    if (filters.dateFrom || filters.dateTo) {
        where.openedAt = {};
        if (filters.dateFrom) where.openedAt.gte = new Date(filters.dateFrom);
        if (filters.dateTo) {
            const end = new Date(filters.dateTo);
            end.setHours(23, 59, 59, 999);
            where.openedAt.lte = end;
        }
    }
    return prisma.shift.findMany({
        where,
        include: { user: true },
        orderBy: { openedAt: 'desc' },
        take: filters.limit || 100,
    });
});

ipcMain.handle('get-shift-detail', async (_, shiftId: string) => {
    const shift = await prisma.shift.findUnique({
        where: { id: shiftId },
        include: {
            user: true,
            cashMovements: { include: { actor: true, authorizedBy: true }, orderBy: { createdAt: 'asc' } },
            sales: { include: { items: true }, orderBy: { timestamp: 'asc' } },
            returns: { include: { items: true }, orderBy: { createdAt: 'asc' } },
        },
    });
    if (!shift) throw new Error('Turno no encontrado.');
    const summary = await computeShiftClose(shiftId);
    return { shift, summary };
});

ipcMain.handle('process-sale', async (_, saleData: any) => {
    const settings = parseAppSettings((await ensureMainConfig()).themeColors);

    const subtotal = Number(saleData.subtotal);
    const taxes = Number(saleData.taxes);
    const total = Number(saleData.total);
    if (!Number.isFinite(subtotal)) throw new Error('El subtotal de la venta no es válido.');
    if (!Number.isFinite(taxes)) throw new Error('Los impuestos de la venta no son válidos.');
    if (!Number.isFinite(total)) throw new Error('El total de la venta no es válido.');

    const sale = await prisma.$transaction(async (tx: any) => {
        const openShift = await tx.shift.findFirst({ where: { status: 'OPEN' }, orderBy: { openedAt: 'desc' } });
        if (!openShift) throw new Error('Debes abrir turno antes de vender.');

        const itemIds = [...new Set((saleData.items || []).map((item: any) => String(item.id)))] as string[];
        const products = await tx.product.findMany({
            where: { id: { in: itemIds } },
            select: { id: true, stock: true, name: true },
        });
        const productMap = new Map(products.map((p: any) => [p.id, p]));
        const stockCheckItems: Array<{ name: string; stock: number; qtyRequested: number }> = [];
        for (const item of saleData.items || []) {
            const product = productMap.get(item.id);
            if (!product) throw new Error(`Producto no encontrado: ${item.id}`);
            stockCheckItems.push({ name: (product as any).name, stock: Number((product as any).stock || 0), qtyRequested: Number(item.qty) });
        }
        assertStockForSale(settings.inventoryEnabled, stockCheckItems);

        const folio = settings.nextFolio || (await tx.sale.findFirst({ orderBy: { folio: 'desc' }, select: { folio: true } }))?.folio + 1 || 1;

        let customerId: string | null = null;
        let pendingAmount = 0;

        if (saleData.paymentMethod === 'CREDIT') {
            customerId = saleData.customerId || null;
            if (!customerId) throw new Error('Debes seleccionar un cliente para vender a crédito.');
            const customer = await tx.customer.findUnique({
                where: { id: customerId },
                include: { credit: true },
            }) as any;
            if (!customer || !customer.active) throw new Error('Cliente no disponible.');
            if (!customer.credit) throw new Error('El cliente no tiene crédito configurado.');
            const nextDebt = Number(customer.credit.pendingBalance || 0) + Number(saleData.total || 0);
            if (nextDebt > Number(customer.credit.creditLimit || 0)) {
                throw new Error('El cliente excede su límite de crédito.');
            }
            pendingAmount = Number(saleData.total || 0);
            await tx.credit.update({
                where: { id: customer.credit.id },
                data: { pendingBalance: nextDebt },
            });
        }

        const sale: any = await tx.sale.create({
            data: {
                folio,
                userId: saleData.userId || null,
                customerId,
                cashierName: saleData.cashierName || null,
                subtotal,
                taxes,
                total,
                pendingAmount,
                paymentMethod: saleData.paymentMethod,
                paymentReference: saleData.paymentReference || null,
                syncStatus: 'PENDING',
                shiftId: openShift.id,
                status: 'NORMAL',
                items: {
                    create: (saleData.items || []).map((item: any) => ({
                        product: { connect: { id: item.id } },
                        quantity: Number(item.qty),
                        unit: item.unit || 'PIECES',
                        price: Number(item.price),
                        purchasePrice: Number(item.purchasePrice || 0),
                        total: Number(item.qty) * Number(item.price),
                    })),
                },
            },
            include: {
                items: {
                    include: { product: true },
                },
            },
        });

        if (settings.inventoryEnabled) {
            for (const item of sale.items) {
                await tx.product.update({ where: { id: item.productId }, data: { stock: { decrement: item.quantity } } });
                await tx.inventoryMovement.create({
                    data: {
                        productId: item.productId,
                        quantity: -Math.abs(item.quantity),
                        movementType: 'SALE',
                        reason: `Venta #${sale.folio}`,
                        unit: item.unit,
                        userId: sale.userId || null,
                        relatedSaleId: sale.id,
                        shiftId: sale.shiftId,
                    },
                });
            }
        }

        return sale;
    }, { timeout: 20000, maxWait: 10000 });

    try {
        const config = await ensureMainConfig();
        const current = parseAppSettings(config.themeColors);
        current.nextFolio = sale.folio + 1;
        await prisma.config.update({
            where: { branchId: 'main-branch' },
            data: { themeColors: JSON.stringify(current) },
        });
    } catch (folioError) {
        console.error('Failed to update nextFolio:', folioError);
    }

    try {
        await logAudit({
            type: 'SALE_CREATED',
            message: `Venta #${sale.folio} registrada`,
            actorUserId: sale.userId || null,
            shiftId: sale.shiftId,
            entityType: 'SALE',
            entityId: sale.id,
            details: { total: sale.total, paymentMethod: sale.paymentMethod, customerId: sale.customerId || null, pendingAmount: sale.pendingAmount || 0 },
        });
    } catch (auditError) {
        console.error('logAudit failed (non-critical):', auditError);
    }

    return sale;
});

ipcMain.handle('void-sale', async (_, payload: { saleId: string; reason: string; actorUserId: string; ownerPin?: string }) => {
    if (!payload.reason?.trim()) throw new Error('Debes especificar el motivo de anulación.');
    const settings = parseAppSettings((await ensureMainConfig()).themeColors);
    const actor = await prisma.user.findUnique({ where: { id: payload.actorUserId } });
    if (!actor) throw new Error('Usuario inválido.');

    const result = await prisma.$transaction(async (tx: any) => {
        const sale = await tx.sale.findUnique({ where: { id: payload.saleId }, include: { items: true, returns: true } });
        if (!sale) throw new Error('Venta no encontrada.');
        if (sale.status === 'VOID') throw new Error('La venta ya fue anulada.');
        if (sale.returns?.length > 0) throw new Error('No se puede anular una venta con devoluciones registradas.');

        const ageMinutes = (Date.now() - new Date(sale.timestamp).getTime()) / 60000;
        const actorRole = normalizeRole(actor.role);
        const canVoidDirect = actorRole === 'OWNER' || actor.canVoidSale;

        let authorizedByUserId: string | null = null;
        if (!canVoidDirect || ageMinutes > settings.voidWindowMinutes) {
            if (!payload.ownerPin) throw new Error('Se requiere autorización OWNER para anular esta venta.');
            const owner = await tx.user.findFirst({ where: { active: true, role: { in: ['OWNER', 'SuperAdmin', 'Admin'] } } });
            if (!owner || !verifyPin(payload.ownerPin, owner.pinHash)) throw new Error('PIN OWNER inválido.');
            authorizedByUserId = owner.id;
        }

        await tx.sale.update({
            where: { id: sale.id },
            data: {
                status: 'VOID',
                voidedAt: new Date(),
                voidReason: payload.reason,
                voidedByUserId: actor.id,
                voidAuthorizedByUserId: authorizedByUserId,
            },
        });

        await tx.voidSale.create({
            data: {
                saleId: sale.id,
                reason: payload.reason,
                createdByUserId: actor.id,
                authorizedByUserId,
            },
        });

        if (settings.inventoryEnabled) {
            for (const item of sale.items) {
                await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity } } });
                await tx.inventoryMovement.create({
                    data: {
                        productId: item.productId,
                        quantity: Math.abs(item.quantity),
                        movementType: 'VOID',
                        reason: `Anulación venta #${sale.folio}`,
                        unit: item.unit,
                        userId: actor.id,
                        relatedSaleId: sale.id,
                        shiftId: sale.shiftId,
                    },
                });
            }
        }

        return {
            success: true,
            auditPayload: {
                type: 'SALE_VOIDED',
                message: `Venta #${sale.folio} anulada`,
                actorUserId: actor.id,
                authorizedByUserId,
                shiftId: sale.shiftId,
                entityType: 'SALE',
                entityId: sale.id,
                details: { reason: payload.reason },
            },
        };
    }, { timeout: 20000, maxWait: 10000 });

    try {
        await logAudit(result.auditPayload);
    } catch (auditError) {
        console.error('logAudit failed (non-critical):', auditError);
    }
    return { success: true };
});

ipcMain.handle('delete-sale', async (_, payload: { saleId: string; actorUserId: string }) => {
    const actor = await prisma.user.findUnique({ where: { id: payload.actorUserId } });
    if (!actor || normalizeRole(actor.role) !== 'OWNER') {
        throw new Error('Solo el dueño puede eliminar ventas.');
    }

    const settings = parseAppSettings((await ensureMainConfig()).themeColors);

    const result = await prisma.$transaction(async (tx: any) => {
        const sale = await tx.sale.findUnique({
            where: { id: payload.saleId },
            include: {
                items: { include: { returnItems: true } },
                returns: { include: { items: true } },
            },
        }) as any;

        if (!sale) throw new Error('Venta no encontrada.');
        if (sale.paymentMethod === 'CREDIT') {
            throw new Error('Las ventas a crédito no se pueden eliminar; usa abonos o ajustes manuales.');
        }

        if (settings.inventoryEnabled && sale.status !== 'VOID') {
            for (const item of sale.items) {
                const returnedQty = (item.returnItems || []).reduce((acc: number, row: any) => acc + Number(row.quantity || 0), 0);
                const restoreQty = Math.max(0, Number(item.quantity || 0) - returnedQty);
                if (restoreQty > 0) {
                    await tx.product.update({
                        where: { id: item.productId },
                        data: { stock: { increment: restoreQty } },
                    });
                }
            }
        }

        const returnIds = sale.returns.map((row: any) => row.id);
        if (returnIds.length) {
            await tx.inventoryMovement.deleteMany({ where: { relatedReturnId: { in: returnIds } } });
        }
        await tx.inventoryMovement.deleteMany({ where: { relatedSaleId: sale.id } });
        await tx.voidSale.deleteMany({ where: { saleId: sale.id } });
        await tx.sale.delete({ where: { id: sale.id } });

        return sale;
    }, { timeout: 20000, maxWait: 10000 });

    try {
        await logAudit({
            type: 'SALE_DELETED',
            message: `Venta #${result.folio} eliminada`,
            actorUserId: actor.id,
            entityType: 'SALE',
            entityId: result.id,
            details: { folio: result.folio, total: result.total },
        });
    } catch (auditError) {
        console.error('logAudit failed (non-critical):', auditError);
    }

    return { success: true };
});

ipcMain.handle('get-sales', async (_, filters: any = {}) => {
    const { dateFrom, dateTo, searchText, paymentMethod, page = 1, pageSize = 20 } = filters;
    const where: any = {};

    if (dateFrom || dateTo) {
        where.timestamp = {};
        if (dateFrom) where.timestamp.gte = new Date(dateFrom);
        if (dateTo) {
            const end = new Date(dateTo);
            end.setHours(23, 59, 59, 999);
            where.timestamp.lte = end;
        }
    }

    if (paymentMethod && paymentMethod !== 'ALL') where.paymentMethod = paymentMethod;

    if (searchText?.trim()) {
        const text = searchText.trim();
        const folioCandidate = Number(text);
        where.OR = [
            Number.isFinite(folioCandidate) ? { folio: folioCandidate } : undefined,
            { items: { some: { product: { name: { contains: text } } } } },
            { items: { some: { product: { sku: { contains: text } } } } },
            { paymentReference: { contains: text } },
        ].filter(Boolean);
    }

    const [rows, total] = await Promise.all([
        prisma.sale.findMany({
            where,
            include: {
                items: true,
                returns: { include: { items: true } },
            },
            orderBy: { timestamp: 'desc' },
            skip: (page - 1) * pageSize,
            take: pageSize,
        }),
        prisma.sale.count({ where }),
    ]);

    const data = rows.map((sale: any) => {
        if (sale.status === 'VOID') {
            return {
                id: sale.id,
                folio: sale.folio,
                timestamp: sale.timestamp,
                total: sale.total,
                displayTotal: 0,
                paymentMethod: sale.paymentMethod,
                paymentReference: sale.paymentReference,
                cashierName: sale.cashierName,
                status: 'ANULADA',
            };
        }
        const soldQty = sale.items.reduce((acc: any, item: any) => acc + item.quantity, 0);
        const returnedQty = sale.returns.flatMap((ret: any) => ret.items).reduce((acc: any, item: any) => acc + item.quantity, 0);
        const status = returnedQty <= 0 ? 'NORMAL' : returnedQty >= soldQty ? 'DEVUELTA_TOTAL' : 'DEVUELTA_PARCIAL';
        const displayTotal = status === 'NORMAL' ? sale.total : -sale.total;
        return {
            id: sale.id,
            folio: sale.folio,
            timestamp: sale.timestamp,
            total: sale.total,
            displayTotal,
            paymentMethod: sale.paymentMethod,
            paymentReference: sale.paymentReference,
            cashierName: sale.cashierName,
            status,
        };
    });

    const totalAmount = data
        .filter((s: any) => s.status === 'NORMAL')
        .reduce((acc: number, s: any) => acc + s.total, 0);

    return { page, pageSize, total, totalAmount, rows: data };
});

ipcMain.handle('get-sale-detail', async (_, saleId: string) => {
    const sale = await prisma.sale.findUnique({
        where: { id: saleId },
        include: {
            items: { include: { product: true, returnItems: true } },
            returns: {
                include: {
                    items: {
                        include: {
                            saleItem: { include: { product: true } },
                        },
                    },
                },
                orderBy: { createdAt: 'desc' },
            },
            shift: true,
            voidRecord: true,
        },
    });
    if (!sale) return null;

    let computedStatus = sale.status;
    if (sale.status !== 'VOID') {
        const soldQty = (sale as any).items.reduce((acc: any, item: any) => acc + item.quantity, 0);
        const returnedQty = (sale as any).returns.flatMap((ret: any) => ret.items).reduce((acc: any, item: any) => acc + item.quantity, 0);
        computedStatus = returnedQty <= 0 ? 'NORMAL' : returnedQty >= soldQty ? 'DEVUELTA_TOTAL' : 'DEVUELTA_PARCIAL';
    }

    return { ...sale, computedStatus };
});

ipcMain.handle('create-sale-return', async (_, payload: any) => {
    const { saleId, reason, note, items, createdBy, createdByUserId } = payload ?? {};
    if (!saleId || !reason || !Array.isArray(items) || !items.length) throw new Error('Datos de devolución incompletos.');
    const settings = parseAppSettings((await ensureMainConfig()).themeColors);

    const createdReturn = await prisma.$transaction(async (tx: any) => {
        if (!settings.returnsEnabled) throw new Error('Las devoluciones están deshabilitadas en configuración.');

        const sale = await tx.sale.findUnique({ where: { id: saleId }, include: { items: { include: { returnItems: true } } } });
        if (!sale) throw new Error('Venta no encontrada.');
        if (sale.status === 'VOID') throw new Error('No se puede devolver una venta anulada.');

        const soldQty = sale.items.reduce((acc: any, item: any) => acc + item.quantity, 0);
        const alreadyReturnedQty = sale.items.reduce((acc: any, item: any) => acc + (item.returnItems || []).reduce((a: any, ri: any) => a + ri.quantity, 0), 0);
        if (alreadyReturnedQty >= soldQty) throw new Error('La venta ya fue devuelta en su totalidad.');

        const returnCheckItems: Array<{ saleItemId: string; soldQuantity: number; alreadyReturned: number; requestedReturn: number }> = [];
        for (const requested of items) {
            const saleItem = sale.items.find((it: any) => it.id === requested.saleItemId);
            if (!saleItem) throw new Error('Ítem de venta no encontrado para devolución.');
            const qty = Number(requested.quantity);
            const alreadyReturned = saleItem.returnItems.reduce((acc: number, ri: any) => acc + ri.quantity, 0);
            returnCheckItems.push({ saleItemId: saleItem.id, soldQuantity: saleItem.quantity, alreadyReturned, requestedReturn: qty });
        }
        assertValidReturnQuantities(returnCheckItems);

        const itemsToCreate = items.map((requested: any) => {
            const saleItem = sale.items.find((it: any) => it.id === requested.saleItemId)!;
            const qty = Number(requested.quantity);
            return { saleItemId: saleItem.id, quantity: qty, total: qty * saleItem.price };
        });

        const totalReturned = itemsToCreate.reduce((acc: number, item: any) => acc + item.total, 0);

        const createdReturn = await tx.saleReturn.create({
            data: {
                saleId,
                reason,
                note: note || null,
                createdBy: createdBy || null,
                totalReturned,
                shiftId: sale.shiftId || null,
                paymentMethod: sale.paymentMethod,
                items: { create: itemsToCreate },
            },
            include: {
                items: {
                    include: { saleItem: true },
                },
            },
        });

        if (settings.inventoryEnabled) {
            for (const item of createdReturn.items) {
                const saleItem = item.saleItem;
                if (!saleItem?.productId) continue;
                await tx.product.update({ where: { id: saleItem.productId }, data: { stock: { increment: item.quantity } } });
                await tx.inventoryMovement.create({
                    data: {
                        productId: saleItem.productId,
                        quantity: Math.abs(item.quantity),
                        movementType: 'RETURN',
                        reason: `Devolución venta #${sale.folio}`,
                        unit: saleItem.unit,
                        userId: createdByUserId || sale.userId || null,
                        relatedSaleId: sale.id,
                        relatedReturnId: createdReturn.id,
                        shiftId: sale.shiftId,
                    },
                });
            }
        }

        return createdReturn;
    }, { timeout: 20000, maxWait: 10000 });

    try {
        await logAudit({
            type: 'RETURN_CREATED',
            message: `Devolución registrada para venta #${createdReturn.saleId}`,
            actorUserId: createdByUserId || null,
            shiftId: createdReturn.shiftId,
            entityType: 'SALE_RETURN',
            entityId: createdReturn.id,
            details: { reason, totalReturned: createdReturn.totalReturned },
        });
    } catch (auditError) {
        console.error('logAudit failed (non-critical):', auditError);
    }

    return createdReturn;
});

ipcMain.handle('print-sale-ticket', async (_, payload: { saleId: string }) => {
    const sale = await prisma.sale.findUnique({
        where: { id: payload.saleId },
        include: { items: { include: { product: true } } },
    });
    if (!sale) throw new Error('Venta no encontrada.');

    const cfg = await ensureMainConfig();
    const settings = parseAppSettings(cfg.themeColors);
    const ticket = toTicketConfig(cfg, settings);
    const { html } = renderTicketHtml(toSaleTicketModel(sale), ticket, { escposMode: settings.printMethod === 'ESCPOS' });
    await printHtml(html, settings.printPrinterName || undefined);
    await logAudit({ type: 'TICKET_REPRINTED', message: `Ticket reimpreso venta #${sale.folio}`, entityType: 'SALE', entityId: sale.id, actorUserId: sale.userId || null, shiftId: sale.shiftId || null });
    return { success: true };
});

ipcMain.handle('print-return-ticket', async (_, payload: { returnId: string }) => {
    const ret = await prisma.saleReturn.findUnique({
        where: { id: payload.returnId },
        include: {
            sale: true,
            items: {
                include: {
                    saleItem: {
                        include: { product: true },
                    },
                },
            },
        },
    });
    if (!ret) throw new Error('Devolución no encontrada.');
    const cfg = await ensureMainConfig();
    const settings = parseAppSettings(cfg.themeColors);
    const ticket = toTicketConfig(cfg, settings);
    const { html } = renderTicketHtml(toReturnTicketModel(ret), ticket, { escposMode: settings.printMethod === 'ESCPOS' });
    await printHtml(html, settings.printPrinterName || undefined);
    return { success: true };
});

ipcMain.handle('print-test-ticket', async (_, payload?: { ticketConfig?: TicketConfig }) => {
    const cfg = await ensureMainConfig();
    const settings = parseAppSettings(cfg.themeColors);
    const ticket = payload?.ticketConfig
        ? { ...toTicketConfig(cfg, settings), ...payload.ticketConfig, business: { ...toTicketConfig(cfg, settings).business, ...payload.ticketConfig.business } }
        : toTicketConfig(cfg, settings);
    const { html } = renderTestTicketHtml(ticket, { escposMode: settings.printMethod === 'ESCPOS' });
    await printHtml(html, settings.printPrinterName || undefined);
    return { success: true };
});

ipcMain.handle('list-printers', async () => {
    if (!mainWindow) return [];
    const printers = await mainWindow.webContents.getPrintersAsync();
    return printers.map((p) => ({ name: p.name, displayName: p.displayName || p.name, isDefault: p.isDefault }));
});

ipcMain.handle('get-utility-report', async (_, filters: any = {}) => {
    const whereExpenses: any = {};
    const whereSaleItems: any = { sale: { is: { status: { not: 'VOID' } } } };
    const whereSales: any = { status: { not: 'VOID' } };

    if (filters.dateFrom || filters.dateTo) {
        whereExpenses.date = {};
        whereSaleItems.sale.is.timestamp = {};
        whereSales.timestamp = {};

        if (filters.dateFrom) {
            const start = new Date(filters.dateFrom);
            whereExpenses.date.gte = start;
            whereSaleItems.sale.is.timestamp.gte = start;
            whereSales.timestamp.gte = start;
        }

        if (filters.dateTo) {
            const end = new Date(filters.dateTo);
            end.setHours(23, 59, 59, 999);
            whereExpenses.date.lte = end;
            whereSaleItems.sale.is.timestamp.lte = end;
            whereSales.timestamp.lte = end;
        }
    }

    const [expenses, incomes, sales] = await Promise.all([
        prisma.expense.aggregate({ where: whereExpenses, _sum: { amount: true } }),
        prisma.sale.aggregate({ where: whereSales, _sum: { total: true } }),
        prisma.saleItem.findMany({
            where: whereSaleItems,
            select: {
                productId: true,
                quantity: true,
                price: true,
                purchasePrice: true,
                product: {
                    select: { name: true },
                },
            },
        }),
    ]);

    let grossUtility = 0;
    const productMargins: Record<string, { name: string; margin: number; qty: number }> = {};

    for (const item of sales) {
        const margin = (item.price - item.purchasePrice) * item.quantity;
        grossUtility += margin;
        if (!productMargins[item.productId]) productMargins[item.productId] = { name: item.product.name, margin: 0, qty: 0 };
        productMargins[item.productId].margin += margin;
        productMargins[item.productId].qty += item.quantity;
    }

    const totalExpenses = expenses._sum.amount || 0;
    const netUtility = grossUtility - totalExpenses;
    const topProducts = Object.values(productMargins).sort((a, b) => b.margin - a.margin).slice(0, 10);

    return { grossUtility, netUtility, totalExpenses, totalIncomes: incomes._sum.total || 0, topProducts };
});

ipcMain.handle('get-operational-report', async (_, filters: any = {}) => {
    const whereSales: any = { status: { not: 'VOID' } };
    const whereReturns: any = {};
    const whereShifts: any = {};

    if (filters.dateFrom || filters.dateTo) {
        whereSales.timestamp = {};
        whereReturns.createdAt = {};
        whereShifts.openedAt = {};
        if (filters.dateFrom) {
            const start = new Date(filters.dateFrom);
            whereSales.timestamp.gte = start;
            whereReturns.createdAt.gte = start;
            whereShifts.openedAt.gte = start;
        }
        if (filters.dateTo) {
            const end = new Date(filters.dateTo);
            end.setHours(23, 59, 59, 999);
            whereSales.timestamp.lte = end;
            whereReturns.createdAt.lte = end;
            whereShifts.openedAt.lte = end;
        }
    }

    const whereCashMovements: any = {};

    if (filters.dateFrom || filters.dateTo) {
        whereCashMovements.createdAt = {};
        if (filters.dateFrom) {
            const start = new Date(filters.dateFrom);
            whereCashMovements.createdAt.gte = start;
        }
        if (filters.dateTo) {
            const end = new Date(filters.dateTo);
            end.setHours(23, 59, 59, 999);
            whereCashMovements.createdAt.lte = end;
        }
    }

    const topProductsWhere = Object.keys(whereSales).length
        ? { sale: { is: whereSales } }
        : {};

    const [salesByMethod, salesByDay, topProducts, returnsByReason, shifts, cashMovements, cashByType] = await Promise.all([
        prisma.sale.groupBy({ by: ['paymentMethod'], where: whereSales, _sum: { total: true }, _count: { _all: true } }),
        prisma.sale.findMany({ where: whereSales, select: { timestamp: true, total: true } }),
        prisma.saleItem.groupBy({
            by: ['productId'],
            where: topProductsWhere,
            _sum: { quantity: true, total: true },
            orderBy: { _sum: { total: 'desc' } },
            take: 10,
        }),
        prisma.saleReturn.groupBy({ by: ['reason'], where: whereReturns, _sum: { totalReturned: true }, _count: { _all: true } }),
        prisma.shift.findMany({ where: whereShifts, orderBy: { openedAt: 'desc' }, include: { user: true } }),
        prisma.cashMovement.findMany({ where: whereCashMovements, include: { actor: true }, orderBy: { createdAt: 'desc' }, take: 100 }),
        prisma.cashMovement.groupBy({ by: ['type'], where: whereCashMovements, _sum: { amount: true }, _count: { _all: true } }),
    ]);

    const products = await prisma.product.findMany({ where: { id: { in: topProducts.map((p: any) => p.productId) } }, select: { id: true, name: true } });
    const productMap = new Map(products.map((p: any) => [p.id, p.name]));

    const byDayMap = new Map<string, number>();
    for (const sale of salesByDay) {
        const day = new Date(sale.timestamp).toISOString().slice(0, 10);
        byDayMap.set(day, (byDayMap.get(day) || 0) + sale.total);
    }

    const cashSummary = cashByType.reduce((acc: any, row: any) => {
        if (row.type === 'CASH_IN') {
            acc.cashIn = row._sum.amount || 0;
            acc.cashInCount = row._count._all || 0;
        }
        if (row.type === 'CASH_OUT') {
            acc.cashOut = row._sum.amount || 0;
            acc.cashOutCount = row._count._all || 0;
        }
        return acc;
    }, { cashIn: 0, cashOut: 0, cashInCount: 0, cashOutCount: 0 });

    return {
        salesByMethod,
        salesByDay: Array.from(byDayMap.entries()).map(([day, total]) => ({ day, total })),
        topProducts: topProducts.map((p: any) => ({
            productId: p.productId,
            name: productMap.get(p.productId) || 'Producto',
            qty: p._sum.quantity || 0,
            total: p._sum.total || 0,
        })),
        returnsByReason,
        shifts,
        cashSummary,
        cashMovements,
    };
});

ipcMain.handle('get-inventory-status', async () => {
    const lowStockThreshold = 10;
    const lowStockCount = await prisma.product.count({ where: { stock: { lte: lowStockThreshold } } });
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todaySales = await prisma.sale.aggregate({ where: { timestamp: { gte: today }, status: { not: 'VOID' } }, _sum: { total: true }, _count: { id: true } });
    const totalProducts = await prisma.product.count();

    return {
        lowStockItems: lowStockCount,
        todaySalesTotal: todaySales._sum.total || 0,
        todayTransactions: todaySales._count.id,
        totalProducts,
    };
});

ipcMain.handle('get-audit-events', async (_, filters: any = {}) => {
    const where: any = {};
    if (filters.userId && filters.userId !== 'ALL') where.actorUserId = filters.userId;
    if (filters.type && filters.type !== 'ALL') where.type = filters.type;
    if (filters.dateFrom || filters.dateTo) {
        where.createdAt = {};
        if (filters.dateFrom) where.createdAt.gte = new Date(filters.dateFrom);
        if (filters.dateTo) {
            const end = new Date(filters.dateTo);
            end.setHours(23, 59, 59, 999);
            where.createdAt.lte = end;
        }
    }

    const rows = await prisma.auditEvent.findMany({
        where,
        include: { actor: true, authorizedBy: true },
        orderBy: { createdAt: 'desc' },
        take: filters.limit || 500,
    });

    return rows.map((row: any) => ({
        ...row,
        details: parseDetails(row.details),
    }));
});

const saveCsvWithDialog = async (defaultName: string, header: string[], rows: Array<(string | number | null | undefined)[]>) => {
    const result = await dialog.showSaveDialog({
        title: 'Guardar exportación CSV',
        defaultPath: path.join(app.getPath('documents'), defaultName),
        filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };

    const escape = (value: any) => {
        let text = String(value ?? '');
        if (/^[=+\-@\t\r]/.test(text)) {
            text = `'${text}`;
        }
        if (text.includes(',') || text.includes('"') || text.includes('\n')) {
            return `"${text.replace(/"/g, '""')}"`;
        }
        return text;
    };

    const csv = [header.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join(os.EOL);
    fs.writeFileSync(result.filePath, csv, 'utf8');
    return { canceled: false, filePath: result.filePath };
};

ipcMain.handle('export-sales-csv', async (_, filters: any = {}) => {
    const sales = await prisma.sale.findMany({
        where: {
            timestamp: {
                gte: filters.dateFrom ? new Date(filters.dateFrom) : undefined,
                lte: filters.dateTo ? new Date(new Date(filters.dateTo).setHours(23, 59, 59, 999)) : undefined,
            },
        },
        orderBy: { timestamp: 'desc' },
    });
    return saveCsvWithDialog(
        `ventas_${Date.now()}.csv`,
        ['folio', 'fecha', 'total', 'metodo', 'referencia', 'estado', 'cajero'],
        sales.map((s: any) => [s.folio, s.timestamp.toISOString(), s.total, s.paymentMethod, s.paymentReference, s.status, s.cashierName])
    );
});

ipcMain.handle('export-returns-csv', async (_, filters: any = {}) => {
    const returns = await prisma.saleReturn.findMany({
        where: {
            createdAt: {
                gte: filters.dateFrom ? new Date(filters.dateFrom) : undefined,
                lte: filters.dateTo ? new Date(new Date(filters.dateTo).setHours(23, 59, 59, 999)) : undefined,
            },
        },
        include: { sale: true },
        orderBy: { createdAt: 'desc' },
    });

    return saveCsvWithDialog(
        `devoluciones_${Date.now()}.csv`,
        ['venta_folio', 'fecha', 'motivo', 'total_devuelto', 'creado_por'],
        returns.map((r: any) => [r.sale?.folio || '', r.createdAt.toISOString(), r.reason, r.totalReturned, r.createdBy])
    );
});

ipcMain.handle('export-shifts-csv', async (_, filters: any = {}) => {
    const shifts = await prisma.shift.findMany({
        where: {
            openedAt: {
                gte: filters.dateFrom ? new Date(filters.dateFrom) : undefined,
                lte: filters.dateTo ? new Date(new Date(filters.dateTo).setHours(23, 59, 59, 999)) : undefined,
            },
        },
        include: { user: true },
        orderBy: { openedAt: 'desc' },
    });

    return saveCsvWithDialog(
        `turnos_${Date.now()}.csv`,
        ['id', 'usuario', 'apertura', 'cierre', 'fondo', 'contado', 'esperado', 'diferencia', 'estado'],
        shifts.map((s: any) => [
            s.id,
            s.user.name,
            s.openedAt.toISOString(),
            s.closedAt?.toISOString() || '',
            s.openingFloat,
            s.closingCount,
            s.expectedCash,
            s.difference,
            s.status,
        ])
    );
});

ipcMain.handle('export-audit-csv', async (_, filters: any = {}) => {
    const events = await prisma.auditEvent.findMany({
        where: {
            createdAt: {
                gte: filters.dateFrom ? new Date(filters.dateFrom) : undefined,
                lte: filters.dateTo ? new Date(new Date(filters.dateTo).setHours(23, 59, 59, 999)) : undefined,
            },
        },
        include: { actor: true, authorizedBy: true },
        orderBy: { createdAt: 'desc' },
    });

    return saveCsvWithDialog(
        `bitacora_${Date.now()}.csv`,
        ['fecha', 'tipo', 'mensaje', 'actor', 'autorizado_por', 'entidad', 'entidad_id', 'detalles'],
        events.map((e: any) => [
            e.createdAt.toISOString(),
            e.type,
            e.message,
            e.actor?.name || '',
            e.authorizedBy?.name || '',
            e.entityType,
            e.entityId,
            e.details,
        ])
    );
});

ipcMain.handle('download-products-import-template-csv', async () => {
    const target = await dialog.showSaveDialog({
        title: 'Guardar plantilla CSV de productos',
        defaultPath: path.join(app.getPath('downloads'), 'plantilla_productos_wippos.csv'),
        filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (target.canceled || !target.filePath) return { canceled: true };

    fs.writeFileSync(target.filePath, '\uFEFF' + generateProductsTemplateCsv(), 'utf8');
    return { canceled: false, filePath: target.filePath };
});

ipcMain.handle('import-products-csv', async (_, options: { replaceAll?: boolean } = {}) => {
    const chosen = await dialog.showOpenDialog({
        title: 'Seleccionar archivo CSV de productos',
        properties: ['openFile'],
        filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (chosen.canceled || !chosen.filePaths?.length) return { canceled: true };

    emitProductImportProgress({ level: 'info', message: 'Iniciando importación de productos...' });
    const summary = await importProductsFromCsvFile(chosen.filePaths[0], options);
    await logAudit({
        type: 'CONFIG_UPDATED',
        message: 'Importación de productos desde CSV',
        details: {
            filePath: chosen.filePaths[0],
            replaceAll: Boolean(options.replaceAll),
            ...summary,
        },
    });

    return { canceled: false, filePath: chosen.filePaths[0], ...summary };
});

ipcMain.handle('export-stock-update-csv', async (_, options: { categoryIds?: string[] } = {}) => {
    const where: any = { isActive: true };
    const requestedCategoryIds = (options.categoryIds || []).filter((id) => Boolean(id));
    if (requestedCategoryIds.length) {
        const includeUncategorized = requestedCategoryIds.includes('__none__');
        const categoryIds = requestedCategoryIds.filter((id) => id !== '__none__');
        if (includeUncategorized && categoryIds.length) {
            where.OR = [{ categoryId: { in: categoryIds } }, { categoryId: null }];
        } else if (includeUncategorized) {
            where.categoryId = null;
        } else {
            where.categoryId = { in: categoryIds };
        }
    }

    const products = await prisma.product.findMany({
        where,
        select: { sku: true, name: true, stock: true },
        orderBy: { sku: 'asc' },
    });
    if (!products.length) {
        throw new Error('No hay productos activos para exportar con ese filtro.');
    }

    const target = await dialog.showSaveDialog({
        title: 'Guardar CSV para actualización masiva de stock',
        defaultPath: path.join(app.getPath('documents'), `stock_masivo_${Date.now()}.csv`),
        filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (target.canceled || !target.filePath) return { canceled: true };

    const escape = (value: any) => {
        let text = String(value ?? '');
        if (/^[=+\-@\t\r]/.test(text)) {
            text = `'${text}`;
        }
        if (text.includes(',') || text.includes('"') || text.includes('\n')) {
            return `"${text.replace(/"/g, '""')}"`;
        }
        return text;
    };

    const rows = products.map((p: any) => [p.sku, p.name, p.stock, p.stock].map(escape).join(','));
    const csv = ['sku,nombre,stock_actual,stock_nuevo', ...rows].join(os.EOL);
    fs.writeFileSync(target.filePath, '\uFEFF' + csv, 'utf8');

    try {
        await logAudit({
            type: 'INVENTORY_ADJUSTMENT',
            message: 'Exportación de inventario para actualización masiva de stock',
            details: { filePath: target.filePath, productos: products.length },
        });
    } catch (auditError) {
        console.error('logAudit failed (non-critical):', auditError);
    }

    return { canceled: false, filePath: target.filePath, rows: products.length };
});

ipcMain.handle('export-catalog-csv', async () => {
    const products = await prisma.product.findMany({
        include: { category: true },
        orderBy: { name: 'asc' },
    });
    if (!products.length) {
        throw new Error('No hay productos en el catálogo para exportar.');
    }

    const target = await dialog.showSaveDialog({
        title: 'Guardar catálogo completo en CSV',
        defaultPath: path.join(app.getPath('documents'), `catalogo_${Date.now()}.csv`),
        filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (target.canceled || !target.filePath) return { canceled: true };

    const escape = (value: any) => {
        let text = String(value ?? '');
        if (/^[=+\-@\t\r]/.test(text)) {
            text = `'${text}`;
        }
        if (text.includes(',') || text.includes('"') || text.includes('\n')) {
            return `"${text.replace(/"/g, '""')}"`;
        }
        return text;
    };

    const header = ['sku', 'nombre', 'categoria', 'precio_compra', 'precio_venta', 'stock', 'permite_fraccionado', 'unidad_venta', 'stock_bajo', 'activo'];
    const rows = products.map((p: any) => [
        p.sku,
        p.name,
        p.category?.name || '',
        p.purchasePrice,
        p.salePrice,
        p.stock,
        p.decimalQuantity ? 'si' : 'no',
        p.saleUnit || 'Piezas',
        p.lowStockThreshold ?? '',
        p.isActive ? 'si' : 'no',
    ].map(escape).join(','));
    const csv = [header.join(','), ...rows].join(os.EOL);
    fs.writeFileSync(target.filePath, '\uFEFF' + csv, 'utf8');

    try {
        await logAudit({
            type: 'CONFIG_UPDATED',
            message: 'Exportación de catálogo completo',
            details: { filePath: target.filePath, productos: products.length },
        });
    } catch (auditError) {
        console.error('logAudit failed (non-critical):', auditError);
    }

    return { canceled: false, filePath: target.filePath, rows: products.length };
});

const importStockUpdateFromCsvFile = async (filePath: string) => {
    emitProductImportProgress({ level: 'info', message: `Leyendo archivo ${path.basename(filePath)}...` });
    const buffer = fs.readFileSync(filePath);
    let raw: string;
    try {
        raw = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
        raw = new TextDecoder('latin1').decode(buffer);
    }
    raw = raw.replace(/^\uFEFF/, '');
    const delimiter = detectCsvDelimiter(raw);
    const records = parseCsvRecords(raw, delimiter);
    if (records.length < 2) {
        throw new Error('El archivo CSV no contiene filas para procesar.');
    }

    const header = records[0].values.map((value) => value.toLowerCase());
    const required = ['sku', 'stock_nuevo'];
    const missing = required.filter((field) => !header.includes(field));
    if (missing.length) {
        throw new Error(`Faltan columnas obligatorias: ${missing.join(', ')}`);
    }
    const columnIndex = (name: string) => header.indexOf(name);

    let updated = 0;
    let unchanged = 0;
    let errors = 0;
    let staleActualCount = 0;
    const seenSkus = new Set<string>();
    const BATCH_SIZE = 50;

    const rows = records.slice(1).map((record) => ({ lineNumber: record.lineNumber, row: record.values }));

    for (let batchStart = 0; batchStart < rows.length; batchStart += BATCH_SIZE) {
        const batch = rows.slice(batchStart, batchStart + BATCH_SIZE);

        await prisma.$transaction(async (tx: any) => {
            for (const { lineNumber, row } of batch) {
                const sku = cleanTextCell(row[columnIndex('sku')]);
                if (!sku) {
                    errors += 1;
                    emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: falta el SKU. Se omitió.` });
                    continue;
                }

                const normalizedSku = sku.toLowerCase();
                if (seenSkus.has(normalizedSku)) {
                    errors += 1;
                    emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: el SKU ${sku} está repetido dentro del archivo. Se omitió.` });
                    continue;
                }
                seenSkus.add(normalizedSku);

                try {
                    const stockNuevo = parseStockQuantityCell(row[columnIndex('stock_nuevo')], Number.NaN);
                    if (!Number.isFinite(stockNuevo) || stockNuevo < 0) {
                        errors += 1;
                        emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: stock_nuevo debe ser un número válido mayor o igual a 0. Se omitió.` });
                        continue;
                    }

                    const product = await tx.product.findUnique({ where: { sku } });
                    if (!product) {
                        errors += 1;
                        emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: no existe un producto con el SKU ${sku}. Se omitió.${skuExcelWarning(sku)}` });
                        continue;
                    }

                    const currentStock = Number(product.stock || 0);

                    const reportedCell = cleanTextCell(row[columnIndex('stock_actual')]);
                    if (reportedCell) {
                        const reportedStock = parseStockQuantityCell(reportedCell, Number.NaN);
                        if (Number.isFinite(reportedStock) && Math.abs(reportedStock - currentStock) > 0.0001) {
                            staleActualCount += 1;
                        }
                    }

                    if (Math.abs(stockNuevo - currentStock) <= 0.0001) {
                        unchanged += 1;
                        continue;
                    }

                    const delta = stockNuevo - currentStock;
                    const movementType = delta > 0 ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT';
                    await tx.inventoryMovement.create({
                        data: {
                            productId: product.id,
                            quantity: Math.abs(delta),
                            movementType,
                            reason: 'Ajuste masivo por conteo físico (CSV)',
                            unit: product.saleUnit || 'PIECES',
                        },
                    });

                    await tx.product.update({
                        where: { id: product.id },
                        data: { stock: stockNuevo },
                    });

                    updated += 1;
                    const roundedNuevo = Math.round(stockNuevo * 1000) / 1000;
                    emitProductImportProgress({
                        level: delta > 0 ? 'success' : 'info',
                        message: `${sku} · ${product.name}: ${currentStock} → ${roundedNuevo}`,
                        productUpdated: {
                            sku,
                            name: product.name,
                            previousStock: currentStock,
                            newStock: roundedNuevo,
                        },
                    });
                } catch (error: any) {
                    errors += 1;
                    emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: ${error?.message || 'No se pudo actualizar el stock.'}` });
                }
            }
        });
    }

    emitProductImportProgress({
        level: errors ? 'info' : 'success',
        message: `Actualización masiva terminada. Actualizados: ${updated}, sin cambio: ${unchanged}, errores: ${errors}.`,
    });

    return { processedRows: rows.length, updated, unchanged, errors, staleActualCount };
};

ipcMain.handle('import-stock-update-csv', async () => {
    const chosen = await dialog.showOpenDialog({
        title: 'Seleccionar archivo CSV con los stocks actualizados',
        properties: ['openFile'],
        filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (chosen.canceled || !chosen.filePaths?.length) return { canceled: true };

    const summary = await importStockUpdateFromCsvFile(chosen.filePaths[0]);

    try {
        await logAudit({
            type: 'INVENTORY_ADJUSTMENT',
            message: 'Actualización masiva de stock desde CSV',
            details: {
                filePath: chosen.filePaths[0],
                ...summary,
            },
        });
    } catch (auditError) {
        console.error('logAudit failed (non-critical):', auditError);
    }

    return { canceled: false, filePath: chosen.filePaths[0], ...summary };
});

const importCatalogFromCsvFile = async (filePath: string) => {
    emitProductImportProgress({ level: 'info', message: `Leyendo archivo ${path.basename(filePath)}...` });
    const buffer = fs.readFileSync(filePath);
    let raw: string;
    try {
        raw = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
        raw = new TextDecoder('latin1').decode(buffer);
    }
    raw = raw.replace(/^\uFEFF/, '');
    const delimiter = detectCsvDelimiter(raw);
    const records = parseCsvRecords(raw, delimiter);
    if (records.length < 2) {
        throw new Error('El archivo CSV no contiene filas para procesar.');
    }

    const header = records[0].values.map((value) => value.toLowerCase());
    const required = ['sku', 'nombre', 'precio_compra', 'precio_venta', 'stock'];
    const missing = required.filter((field) => !header.includes(field));
    if (missing.length) {
        throw new Error(`Faltan columnas obligatorias: ${missing.join(', ')}`);
    }
    const columnIndex = (name: string) => header.indexOf(name);

    let created = 0;
    let updated = 0;
    let stockAdjusted = 0;
    let errors = 0;
    const seenSkus = new Set<string>();
    const BATCH_SIZE = 50;

    const rows = records.slice(1).map((record) => ({ lineNumber: record.lineNumber, row: record.values }));

    for (let batchStart = 0; batchStart < rows.length; batchStart += BATCH_SIZE) {
        const batch = rows.slice(batchStart, batchStart + BATCH_SIZE);

        await prisma.$transaction(async (tx: any) => {
            for (const { lineNumber, row } of batch) {
                const sku = cleanTextCell(row[columnIndex('sku')]);
                const name = cleanTextCell(row[columnIndex('nombre')]);

                if (!sku || !name) {
                    errors += 1;
                    emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: SKU y nombre son obligatorios.` });
                    continue;
                }

                const normalizedSku = sku.toLowerCase();
                if (seenSkus.has(normalizedSku)) {
                    errors += 1;
                    emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: el SKU ${sku} está repetido dentro del archivo. Se omitió.` });
                    continue;
                }
                seenSkus.add(normalizedSku);

                try {
                    const categoryName = cleanTextCell(row[columnIndex('categoria')]);
                    const purchasePrice = parseStockQuantityCell(row[columnIndex('precio_compra')], Number.NaN);
                    const salePrice = parseStockQuantityCell(row[columnIndex('precio_venta')], Number.NaN);
                    const stock = parseStockQuantityCell(row[columnIndex('stock')], Number.NaN);
                    const lowStockCell = row[columnIndex('stock_bajo')];
                    const lowStockThreshold = cleanTextCell(lowStockCell) ? parseStockQuantityCell(lowStockCell, Number.NaN) : null;

                    const validationErrors: string[] = [];
                    if (!Number.isFinite(purchasePrice) || purchasePrice < 0) validationErrors.push('precio_compra inválido');
                    if (!Number.isFinite(salePrice) || salePrice < 0) validationErrors.push('precio_venta inválido');
                    if (!Number.isFinite(stock) || stock < 0) validationErrors.push('stock inválido');
                    if (lowStockThreshold !== null && (!Number.isFinite(lowStockThreshold) || lowStockThreshold < 0)) validationErrors.push('stock_bajo inválido');

                    if (validationErrors.length) {
                        errors += 1;
                        emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: ${validationErrors.join('; ')}. Se omitió.` });
                        continue;
                    }

                    const category = categoryName ? await ensureCategoryByName(categoryName, tx) : null;
                    const payload = {
                        sku,
                        name,
                        categoryId: category?.id || null,
                        purchasePrice,
                        salePrice,
                        decimalQuantity: parseBooleanCell(row[columnIndex('permite_fraccionado')]),
                        saleUnit: cleanTextCell(row[columnIndex('unidad_venta')]) || 'Piezas',
                        lowStockThreshold,
                        isActive: parseBooleanCell(row[columnIndex('activo')], true),
                    };

                    const existing = await tx.product.findUnique({ where: { sku } });
                    if (!existing && /^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(sku)) {
                        errors += 1;
                        emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: el SKU ${sku} parece una notación científica generada por Excel. Formatea la columna sku como texto y vuelve a exportar; no se creó el producto.` });
                        continue;
                    }
                    if (existing) {
                        const previousStock = Number(existing.stock || 0);
                        const stockChanged = Math.abs(stock - previousStock) > 0.0001;

                        if (stockChanged) {
                            const delta = stock - previousStock;
                            await tx.inventoryMovement.create({
                                data: {
                                    productId: existing.id,
                                    quantity: Math.abs(delta),
                                    movementType: delta > 0 ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT',
                                    reason: 'Ajuste por importación de catálogo (CSV)',
                                    unit: payload.saleUnit,
                                },
                            });
                            stockAdjusted += 1;
                        }

                        await tx.product.update({ where: { sku }, data: { ...payload, stock } });
                        updated += 1;
                        emitProductImportProgress({
                            level: 'info',
                            message: `${sku} · ${name}: ${stockChanged ? `${previousStock} → ${stock}` : 'datos actualizados'}`,
                            catalogProduct: {
                                sku,
                                name,
                                type: 'updated',
                                stockChanged,
                                previousStock,
                                newStock: Math.round(stock * 1000) / 1000,
                            },
                        });
                    } else {
                        await tx.product.create({ data: { ...payload, stock } });
                        created += 1;
                        emitProductImportProgress({
                            level: 'success',
                            message: `${sku} · ${name}: producto nuevo con stock ${Math.round(stock * 1000) / 1000}`,
                            catalogProduct: {
                                sku,
                                name,
                                type: 'created',
                                stockChanged: true,
                                previousStock: 0,
                                newStock: Math.round(stock * 1000) / 1000,
                            },
                        });
                    }
                } catch (error: any) {
                    errors += 1;
                    emitProductImportProgress({ level: 'error', message: `Fila ${lineNumber}: ${error?.message || 'No se pudo procesar el producto.'}` });
                }
            }
        });
    }

    emitProductImportProgress({
        level: errors ? 'info' : 'success',
        message: `Importación de catálogo terminada. Nuevos: ${created}, actualizados: ${updated}, con ajuste de stock: ${stockAdjusted}, errores: ${errors}.`,
    });

    return { processedRows: rows.length, created, updated, stockAdjusted, errors };
};

ipcMain.handle('import-catalog-csv', async () => {
    const chosen = await dialog.showOpenDialog({
        title: 'Seleccionar archivo CSV de catálogo',
        properties: ['openFile'],
        filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (chosen.canceled || !chosen.filePaths?.length) return { canceled: true };

    const summary = await importCatalogFromCsvFile(chosen.filePaths[0]);

    try {
        await logAudit({
            type: 'CONFIG_UPDATED',
            message: 'Importación de catálogo desde CSV',
            details: {
                filePath: chosen.filePaths[0],
                ...summary,
            },
        });
    } catch (auditError) {
        console.error('logAudit failed (non-critical):', auditError);
    }

    return { canceled: false, filePath: chosen.filePaths[0], ...summary };
});

ipcMain.handle('delete-all-products', async (_, options: { includeOperationalData?: boolean } = {}) => {
    return deleteAllProductsCatalog(options);
});

ipcMain.handle('delete-catalog-only', async () => {
    return prisma.$transaction(async (tx: any) => {
        await tx.inventoryMovement.deleteMany();
        await tx.product.deleteMany();
        await tx.category.deleteMany();
        return { success: true };
    });
});

const escapeHtml = (value: any): string =>
    String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const buildSalesPdfHtml = (sales: any[], meta: { businessName: string; address: string; phone: string; rfc: string; dateFrom?: string; dateTo?: string; searchText?: string; paymentMethod?: string; generatedAt: string }) => {
    const fmtCurrency = (value: number) => `$${Number(value || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const fmtDate = (value: Date) => new Date(value).toLocaleDateString('es-MX');
    const fmtDateTime = (value: Date) => new Date(value).toLocaleString('es-MX');

    const paymentMethodLabel = (method: string) => {
        switch ((method || '').toUpperCase()) {
            case 'CASH': return 'Efectivo';
            case 'CARD': return 'Tarjeta';
            case 'TRANSFER': return 'Transferencia';
            case 'CREDIT': return 'Crédito';
            default: return method || 'Sin definir';
        }
    };

    const rows = sales.map((sale: any) => {
        if (sale.status === 'VOID') {
            return { ...sale, status: 'ANULADA', displayTotal: 0 };
        }
        const soldQty = sale.items.reduce((acc: number, item: any) => acc + item.quantity, 0);
        const returnedQty = sale.returns.flatMap((ret: any) => ret.items).reduce((acc: number, item: any) => acc + item.quantity, 0);
        const status = returnedQty <= 0 ? 'NORMAL' : returnedQty >= soldQty ? 'DEVUELTA_TOTAL' : 'DEVUELTA_PARCIAL';
        const displayTotal = status === 'NORMAL' ? sale.total : -sale.total;
        return { ...sale, status, displayTotal };
    });

    const statusLabel = (status: string) => {
        if (status === 'ANULADA') return 'Anulada';
        if (status === 'DEVUELTA_TOTAL') return 'Devuelta';
        if (status === 'DEVUELTA_PARCIAL') return 'Parcial';
        return 'Normal';
    };

    const normalSales = rows.filter((r: any) => r.status === 'NORMAL');
    const totalAmount = normalSales.reduce((acc: number, s: any) => acc + s.total, 0);
    const byMethod = rows
        .filter((r: any) => r.status === 'NORMAL')
        .reduce((acc: Record<string, number>, s: any) => {
            const key = paymentMethodLabel(s.paymentMethod);
            acc[key] = (acc[key] || 0) + s.total;
            return acc;
        }, {});

    const periodLabel = meta.dateFrom || meta.dateTo
        ? `del ${meta.dateFrom ? fmtDate(new Date(meta.dateFrom)) : 'inicio'} al ${meta.dateTo ? fmtDate(new Date(meta.dateTo)) : 'hoy'}`
        : 'historial completo';

    const contactParts = [meta.address, meta.phone, meta.rfc].filter(Boolean);

    return `
        <html>
        <head>
            <meta charset="utf-8" />
            <title>Historial de ventas</title>
            <style>
                @page { size: A4; margin: 14mm; }
                body { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif; color: #0f172a; margin: 0; }
                .header { background: #3b82f6; color: #ffffff; border-radius: 14px; padding: 22px 26px; display: flex; justify-content: space-between; align-items: center; }
                .header .business h1 { font-size: 22px; margin: 0 0 4px; }
                .header .business p { margin: 2px 0; font-size: 12px; color: #dbeafe; }
                .header .brand { text-align: right; }
                .header .brand .title { font-size: 18px; font-weight: 800; }
                .header .brand .period { font-size: 12px; color: #dbeafe; }
                h2 { font-size: 15px; margin: 22px 0 10px; color: #1e293b; }
                .table-wrap { border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
                table { width: 100%; border-collapse: collapse; font-size: 12px; }
                thead th { background: #f1f5f9; color: #475569; text-align: left; padding: 9px 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.03em; }
                tbody td { padding: 8px 12px; border-top: 1px solid #f1f5f9; }
                tbody tr:nth-child(even) { background: #f8fafc; }
                .total-col { text-align: right; font-weight: 700; }
                .amount { font-weight: 800; }
                .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 700; }
                .badge-normal { background: #d1fae5; color: #047857; }
                .badge-return { background: #fef3c7; color: #b45309; }
                .badge-void { background: #fee2e2; color: #b91c1c; }
                .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin-top: 18px; }
                .summary .card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 16px; }
                .summary .card .label { font-size: 11px; color: #64748b; }
                .summary .card .value { font-size: 18px; font-weight: 800; color: #3b82f6; }
                .summary .card .value.small { font-size: 14px; }
                .footer { margin-top: 24px; text-align: center; font-size: 11px; color: #94a3b8; }
                .empty { padding: 28px; text-align: center; color: #64748b; }
            </style>
        </head>
        <body>
            <div class="header">
                <div class="business">
                    <h1>${escapeHtml(meta.businessName || 'WipPos')}</h1>
                    ${contactParts.length ? contactParts.map((p) => `<p>${escapeHtml(p)}</p>`).join('') : ''}
                </div>
                <div class="brand">
                    <div class="title">Historial de ventas</div>
                    <div class="period">Periodo: ${escapeHtml(periodLabel)}</div>
                </div>
            </div>

            <h2>Ventas (${rows.length} registro${rows.length === 1 ? '' : 's'})</h2>
            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>Fecha</th>
                            <th>Folio</th>
                            <th>Método</th>
                            <th>Referencia</th>
                            <th>Cajero</th>
                            <th>Estado</th>
                            <th class="total-col">Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.length
                            ? rows.map((r: any) => `
                                <tr>
                                    <td>${escapeHtml(fmtDateTime(r.timestamp))}</td>
                                    <td>${escapeHtml(r.folio)}</td>
                                    <td>${escapeHtml(paymentMethodLabel(r.paymentMethod))}</td>
                                    <td>${escapeHtml(r.paymentReference || '-')}</td>
                                    <td>${escapeHtml(r.cashierName || '-')}</td>
                                    <td><span class="badge ${r.status === 'NORMAL' ? 'badge-normal' : r.status === 'ANULADA' ? 'badge-void' : 'badge-return'}">${escapeHtml(statusLabel(r.status))}</span></td>
                                    <td class="total-col amount">${r.status === 'NORMAL' ? fmtCurrency(r.total) : `-${fmtCurrency(Math.abs(r.displayTotal ?? r.total))}`}</td>
                                </tr>`).join('')
                            : '<tr><td colspan="7" class="empty">No hay ventas para los filtros seleccionados.</td></tr>'}
                    </tbody>
                </table>
            </div>

            <div class="summary">
                <div class="card">
                    <div class="label">Ventas normales</div>
                    <div class="value">${normalSales.length}</div>
                </div>
                <div class="card">
                    <div class="label">Monto total</div>
                    <div class="value">${fmtCurrency(totalAmount)}</div>
                </div>
                ${Object.entries(byMethod).map(([method, amount]) => `
                    <div class="card">
                        <div class="label">${escapeHtml(method)}</div>
                        <div class="value small">${fmtCurrency(amount as number)}</div>
                    </div>`).join('')}
            </div>

            <div class="footer">
                Generado el ${escapeHtml(new Date(meta.generatedAt).toLocaleString('es-MX'))} con WipPos
            </div>
        </body>
        </html>
    `;
};

ipcMain.handle('export-sales-pdf', async (_, filters: any = {}) => {
    const { dateFrom, dateTo, searchText, paymentMethod } = filters;
    const where: any = {};

    if (dateFrom || dateTo) {
        where.timestamp = {};
        if (dateFrom) where.timestamp.gte = new Date(dateFrom);
        if (dateTo) {
            const end = new Date(dateTo);
            end.setHours(23, 59, 59, 999);
            where.timestamp.lte = end;
        }
    }

    if (paymentMethod && paymentMethod !== 'ALL') where.paymentMethod = paymentMethod;

    if (searchText?.trim()) {
        const text = searchText.trim();
        const folioCandidate = Number(text);
        where.OR = [
            Number.isFinite(folioCandidate) ? { folio: folioCandidate } : undefined,
            { items: { some: { product: { name: { contains: text } } } } },
            { items: { some: { product: { sku: { contains: text } } } } },
            { paymentReference: { contains: text } },
        ].filter(Boolean);
    }

    const [sales, config] = await Promise.all([
        prisma.sale.findMany({
            where,
            include: {
                items: true,
                returns: { include: { items: true } },
            },
            orderBy: { timestamp: 'desc' },
        }),
        ensureMainConfig(),
    ]);
    const settings = parseAppSettings(config.themeColors);
    const business = settings.ticket.business;

    const html = buildSalesPdfHtml(sales, {
        businessName: config.businessName || business.name || 'WipPos',
        address: business.address,
        phone: business.phone,
        rfc: business.rfc,
        dateFrom,
        dateTo,
        searchText,
        paymentMethod,
        generatedAt: new Date().toISOString(),
    });

    return exportHtmlToPdf(html, `ventas_${dateFrom || 'inicio'}-${dateTo || 'fin'}.pdf`);
});

ipcMain.handle('export-report-pdf', async (_, payload: { html: string; fileName?: string }) => {
    if (!payload?.html?.trim()) {
        throw new Error('No hay contenido para exportar.');
    }

    return exportHtmlToPdf(payload.html, payload.fileName || `reporte_${Date.now()}.pdf`);
});

const buildInventoryPdfHtml = (products: any[], meta: { businessName: string; address: string; phone: string; rfc: string; generatedAt: string }) => {
    const fmtCurrency = (value: number) => `$${Number(value || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const fmtQty = (value: number, decimalQuantity: boolean) => decimalQuantity ? Number(value || 0).toLocaleString('es-MX', { maximumFractionDigits: 3 }) : Math.trunc(Number(value || 0)).toLocaleString('es-MX');
    const contactParts = [meta.address, meta.phone, meta.rfc].filter(Boolean);
    const totalUnits = products.reduce((acc: number, p: any) => acc + Number(p.stock || 0), 0);
    const lowStock = products.filter((p: any) => p.lowStockThreshold != null && Number(p.stock || 0) <= Number(p.lowStockThreshold || 0));
    const outOfStock = products.filter((p: any) => Number(p.stock || 0) <= 0);

    return `
        <html>
        <head>
            <meta charset="utf-8" />
            <title>Inventario</title>
            <style>
                @page { size: A4; margin: 14mm; }
                body { font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif; color: #0f172a; margin: 0; }
                .header { background: #3b82f6; color: #ffffff; border-radius: 14px; padding: 22px 26px; display: flex; justify-content: space-between; align-items: center; }
                .header .business h1 { font-size: 22px; margin: 0 0 4px; }
                .header .business p { margin: 2px 0; font-size: 12px; color: #dbeafe; }
                .header .brand { text-align: right; }
                .header .brand .title { font-size: 18px; font-weight: 800; }
                h2 { font-size: 15px; margin: 22px 0 10px; color: #1e293b; }
                .table-wrap { border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
                table { width: 100%; border-collapse: collapse; font-size: 12px; }
                thead th { background: #f1f5f9; color: #475569; text-align: left; padding: 9px 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.03em; }
                tbody td { padding: 8px 12px; border-top: 1px solid #f1f5f9; }
                tbody tr:nth-child(even) { background: #f8fafc; }
                .qty-col { text-align: right; }
                .stock-low { color: #b91c1c; font-weight: 700; }
                .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 700; }
                .badge-ok { background: #d1fae5; color: #047857; }
                .badge-low { background: #fee2e2; color: #b91c1c; }
                .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin-top: 18px; }
                .summary .card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 16px; }
                .summary .card .label { font-size: 11px; color: #64748b; }
                .summary .card .value { font-size: 18px; font-weight: 800; color: #3b82f6; }
                .footer { margin-top: 24px; text-align: center; font-size: 11px; color: #94a3b8; }
                .empty { padding: 28px; text-align: center; color: #64748b; }
            </style>
        </head>
        <body>
            <div class="header">
                <div class="business">
                    <h1>${escapeHtml(meta.businessName || 'WipPos')}</h1>
                    ${contactParts.length ? contactParts.map((p) => `<p>${escapeHtml(p)}</p>`).join('') : ''}
                </div>
                <div class="brand">
                    <div class="title">Inventario actual</div>
                </div>
            </div>

            ${outOfStock.length > 0 ? `
            <h2 style="color:#b91c1c;">Sin stock (${outOfStock.length} producto${outOfStock.length === 1 ? '' : 's'})</h2>
            <div class="table-wrap" style="border-color:#fecaca;">
                <table>
                    <thead>
                        <tr>
                            <th>SKU</th>
                            <th>Producto</th>
                            <th>Categoría</th>
                            <th>Precio venta</th>
                            <th class="qty-col">Stock</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${outOfStock.map((p: any) => `
                            <tr>
                                <td>${escapeHtml(p.sku)}</td>
                                <td>${escapeHtml(p.name)}</td>
                                <td>${escapeHtml(p.category?.name || 'Sin categoría')}</td>
                                <td>${fmtCurrency(p.salePrice)}</td>
                                <td class="qty-col stock-low">0</td>
                            </tr>`).join('')}
                    </tbody>
                </table>
            </div>
            ` : ''}

            <h2>Stock por producto (${products.length} producto${products.length === 1 ? '' : 's'})</h2>
            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>SKU</th>
                            <th>Producto</th>
                            <th>Categoría</th>
                            <th>Precio venta</th>
                            <th class="qty-col">Stock</th>
                            <th>Estado</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${products.length
                            ? products.map((p: any) => `
                                <tr>
                                    <td>${escapeHtml(p.sku)}</td>
                                    <td>${escapeHtml(p.name)}</td>
                                    <td>${escapeHtml(p.category?.name || 'Sin categoría')}</td>
                                    <td>${fmtCurrency(p.salePrice)}</td>
                                    <td class="qty-col ${p.lowStockThreshold != null && Number(p.stock || 0) <= Number(p.lowStockThreshold || 0) ? 'stock-low' : ''}">${fmtQty(p.stock, p.decimalQuantity)}</td>
                                    <td>${p.lowStockThreshold != null && Number(p.stock || 0) <= Number(p.lowStockThreshold || 0)
                                        ? '<span class="badge badge-low">Bajo</span>'
                                        : '<span class="badge badge-ok">OK</span>'}</td>
                                </tr>`).join('')
                            : '<tr><td colspan="6" class="empty">No hay productos en el catálogo.</td></tr>'}
                    </tbody>
                </table>
            </div>

            <div class="summary">
                <div class="card">
                    <div class="label">Productos</div>
                    <div class="value">${products.length}</div>
                </div>
                <div class="card">
                    <div class="label">Unidades en stock</div>
                    <div class="value">${Math.trunc(totalUnits).toLocaleString('es-MX')}</div>
                </div>
                <div class="card">
                    <div class="label">Productos bajo stock</div>
                    <div class="value">${lowStock.length}</div>
                </div>
            </div>

            <div class="footer">
                Generado el ${escapeHtml(new Date(meta.generatedAt).toLocaleString('es-MX'))} con WipPos
            </div>
        </body>
        </html>
    `;
};

ipcMain.handle('export-inventory-pdf', async () => {
    const products = await prisma.product.findMany({
        include: { category: true },
        orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }],
    });
    const config = await ensureMainConfig();
    const settings = parseAppSettings(config.themeColors);
    const business = settings.ticket.business;
    const html = buildInventoryPdfHtml(products, {
        businessName: config.businessName || business.name || 'WipPos',
        address: business.address,
        phone: business.phone,
        rfc: business.rfc,
        generatedAt: new Date().toISOString(),
    });
    return exportHtmlToPdf(html, `inventario_${new Date().toISOString().slice(0, 10)}.pdf`);
});

ipcMain.handle('create-backup', async () => {
    const target = await dialog.showSaveDialog({
        title: 'Crear respaldo',
        defaultPath: path.join(app.getPath('documents'), `wippos-backup-${Date.now()}.sqlite`),
        filters: [{ name: 'SQLite', extensions: ['sqlite', 'db'] }],
    });
    if (target.canceled || !target.filePath) return { canceled: true };

    await createBackupSnapshot(target.filePath);
    return { canceled: false, filePath: target.filePath };
});

ipcMain.handle('select-backup-directory', async () => {
    const chosen = await dialog.showOpenDialog({
        title: 'Seleccionar carpeta para respaldos automáticos',
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: runtimeBackupDir,
    });

    if (chosen.canceled || !chosen.filePaths?.length) {
        return { canceled: true };
    }

    const directoryPath = chosen.filePaths[0];
    if (!fs.existsSync(directoryPath)) {
        fs.mkdirSync(directoryPath, { recursive: true });
    }

    return { canceled: false, directoryPath };
});

ipcMain.handle('get-backup-directory-info', async () => {
    return getBackupDirectoryInfo();
});

ipcMain.handle('get-daily-report-sync-queue-status', async () => {
    return getDailyReportSyncQueueStatus();
});

ipcMain.handle('restore-backup', async () => {
    const chosen = await dialog.showOpenDialog({
        title: 'Restaurar respaldo',
        properties: ['openFile'],
        filters: [{ name: 'SQLite', extensions: ['sqlite', 'db'] }],
    });
    if (chosen.canceled || !chosen.filePaths?.length) return { canceled: true };

    const source = chosen.filePaths[0];
    if (!fs.existsSync(source)) throw new Error('Archivo de respaldo no encontrado.');
    const header = fs.readFileSync(source).subarray(0, 16).toString('utf8');
    if (!header.startsWith('SQLite format 3')) {
        throw new Error('El archivo seleccionado no parece ser una base SQLite válida.');
    }

    const safetySnapshotPath = path.join(runtimeBackupDir, `pre-restore-${Date.now()}.sqlite`);
    fs.copyFileSync(dbPath, safetySnapshotPath);
    pruneBackupsInDirectory(runtimeBackupDir, 'pre-restore-', MAX_STARTUP_BACKUPS);

    try {
        fs.copyFileSync(source, dbPath);
    } catch (copyError) {
        // Intentar restaurar desde el snapshot de seguridad
        try {
            fs.copyFileSync(safetySnapshotPath, dbPath);
        } catch {
            // No se pudo restaurar ni el snapshot — error crítico
        }
        throw new Error(`No se pudo copiar el respaldo: ${copyError}`);
    }

    try {
        await logAudit({ type: 'BACKUP_RESTORED', message: 'Respaldo restaurado', details: { source, safetySnapshotPath } });
    } catch (auditError) {
        console.error('logAudit failed (non-critical):', auditError);
    }

    app.relaunch();
    app.exit(0);
    return { canceled: false, source };
});
