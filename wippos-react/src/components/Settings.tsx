import React from 'react';
import { SlidersHorizontal, Save, Upload, RotateCcw, Printer, FileSpreadsheet, Download, FolderUp } from 'lucide-react';
import { useAppSettings } from '@/context/AppSettingsContext';
import { DEFAULT_TICKET_CONFIG } from '@/types/appSettings';
import { renderTestTicketHtml } from '@/shared/ticketTemplateRenderer';
import { Users } from './Users';
import { AuditLog } from './AuditLog';
import { cleanIpcError } from '@/utils/ipcError';

export const Settings: React.FC = () => {
    const { settings, updateSettings } = useAppSettings();
    const [draft, setDraft] = React.useState(settings);
    const [activeTab, setActiveTab] = React.useState<'ui' | 'operation' | 'sync' | 'printing' | 'imports' | 'backups' | 'ticket' | 'users' | 'audit'>('ui');
    const [isSaving, setIsSaving] = React.useState(false);
    const [savedMessage, setSavedMessage] = React.useState('');
    const [printers, setPrinters] = React.useState<Array<{ name: string; displayName: string }>>([]);
    const [isPrintingTest, setIsPrintingTest] = React.useState(false);
    const [ticketMessage, setTicketMessage] = React.useState('');
    const [backupDirectoryInfo, setBackupDirectoryInfo] = React.useState<{ defaultDirectory: string; currentDirectory: string; usingCustomDirectory: boolean } | null>(null);
    const [syncQueueInfo, setSyncQueueInfo] = React.useState<{ pendingCount: number; nextPendingAt: string; lastQueuedError: string } | null>(null);
    const [syncHealthMessage, setSyncHealthMessage] = React.useState('');
    const [isCheckingSyncHealth, setIsCheckingSyncHealth] = React.useState(false);
    const [isRetryingPendingSync, setIsRetryingPendingSync] = React.useState(false);
    const [importLogs, setImportLogs] = React.useState<Array<{ timestamp: string; level: 'info' | 'success' | 'error'; message: string }>>([]);
    const [importSummary, setImportSummary] = React.useState('');
    const [isImportingProducts, setIsImportingProducts] = React.useState(false);
    const [isDownloadingTemplate, setIsDownloadingTemplate] = React.useState(false);
    const [isDeletingAllProducts, setIsDeletingAllProducts] = React.useState(false);
    const [isCleaningCatalog, setIsCleaningCatalog] = React.useState(false);
    const [replaceAllOnImport, setReplaceAllOnImport] = React.useState(false);

    const [isDraftDirty, setIsDraftDirty] = React.useState(false);

    React.useEffect(() => {
        if (!isDraftDirty) {
            setDraft(settings);
        }
    }, [settings, isDraftDirty]);

    React.useEffect(() => {
        (window as any).electronAPI?.listPrinters?.().then((rows: any[]) => {
            setPrinters((rows || []).map((row) => ({ name: row.name, displayName: row.displayName || row.name })));
        }).catch(() => setPrinters([]));
    }, []);

    const loadBackupDirectoryInfo = React.useCallback(() => {
        (window as any).electronAPI?.getBackupDirectoryInfo?.()
            .then((info: any) => setBackupDirectoryInfo(info || null))
            .catch(() => setBackupDirectoryInfo(null));
    }, []);

    React.useEffect(() => {
        loadBackupDirectoryInfo();
    }, [loadBackupDirectoryInfo]);

    const loadSyncQueueInfo = React.useCallback(() => {
        (window as any).electronAPI?.getDailyReportSyncQueueStatus?.()
            .then((info: any) => setSyncQueueInfo(info || null))
            .catch(() => setSyncQueueInfo(null));
    }, []);

    React.useEffect(() => {
        loadSyncQueueInfo();
    }, [loadSyncQueueInfo]);

    React.useEffect(() => {
        const unsubscribe = (window as any).electronAPI?.onProductImportProgress?.((payload: any) => {
            setImportLogs(prev => [...prev, payload].slice(-200));
        });
        return () => {
            if (typeof unsubscribe === 'function') {
                unsubscribe();
            }
        };
    }, []);

    const updateDraft = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => {
        setIsDraftDirty(true);
        setDraft(prev => ({ ...prev, [key]: value }));
    };

    const updateTicket = (patch: Partial<typeof draft.ticket>) => {
        setDraft(prev => {
            const nextTicket = { ...prev.ticket, ...patch };
            return {
                ...prev,
                printPaperWidth: nextTicket.paperWidth === '58' ? '58mm' : '80mm',
                ticket: nextTicket,
            };
        });
    };

    const updateTicketBusiness = (patch: Partial<typeof draft.ticket.business>) => {
        setDraft(prev => ({
            ...prev,
            ticket: {
                ...prev.ticket,
                business: {
                    ...prev.ticket.business,
                    ...patch,
                },
            },
        }));
    };

    const updateDailyReportSync = (patch: Partial<typeof draft.dailyReportSync>) => {
        setDraft(prev => ({
            ...prev,
            dailyReportSync: {
                ...prev.dailyReportSync,
                ...patch,
            },
        }));
    };

    const preview = React.useMemo(
        () => renderTestTicketHtml(draft.ticket, { escposMode: draft.printMethod === 'ESCPOS' }),
        [draft.printMethod, draft.ticket]
    );

    const handleSave = async () => {
        setIsSaving(true);
        try {
            await updateSettings(draft);
            loadBackupDirectoryInfo();
            loadSyncQueueInfo();
            setSavedMessage('Configuración guardada correctamente.');
            window.setTimeout(() => setSavedMessage(''), 2200);
        } finally {
            setIsSaving(false);
        }
    };

    const handleUploadLogo = async () => {
        const result = await (window as any).electronAPI?.uploadTicketLogo?.();
        if (!result) {
            return;
        }
        updateTicket({
            logo: {
                type: 'base64',
                value: result.value || '',
                heightPx: draft.ticket.logo.heightPx,
            },
        });
        setTicketMessage('Logo cargado. Guarda configuración para aplicarlo globalmente.');
        window.setTimeout(() => setTicketMessage(''), 2600);
    };

    const handlePrintTest = async () => {
        setIsPrintingTest(true);
        setTicketMessage('Imprimiendo ticket de prueba...');
        try {
            await (window as any).electronAPI?.printTestTicket?.({ ticketConfig: draft.ticket });
            setTicketMessage('Ticket de prueba enviado correctamente.');
        } catch (error: any) {
            setTicketMessage(cleanIpcError(error, 'No se pudo imprimir la prueba.'));
        } finally {
            setIsPrintingTest(false);
            window.setTimeout(() => setTicketMessage(''), 3200);
        }
    };

    const handlePickBackupDirectory = async () => {
        const result = await (window as any).electronAPI?.selectBackupDirectory?.();
        if (!result || result.canceled || !result.directoryPath) {
            return;
        }

        updateDraft('backups', {
            ...draft.backups,
            useCustomDirectory: true,
            customDirectoryPath: result.directoryPath,
        });

        setBackupDirectoryInfo(prev => prev ? {
            ...prev,
            currentDirectory: result.directoryPath,
            usingCustomDirectory: true,
        } : {
            defaultDirectory: result.directoryPath,
            currentDirectory: result.directoryPath,
            usingCustomDirectory: true,
        });
    };

    const handleCheckSyncHealth = async () => {
        setIsCheckingSyncHealth(true);
        try {
            const payload = await (window as any).electronAPI?.getDailyReportBackendHealth?.({
                endpointUrl: draft.dailyReportSync.endpointUrl,
            });
            setSyncHealthMessage(payload?.ok ? 'Backend web disponible.' : 'No se pudo validar el backend.');
        } catch (error: any) {
            setSyncHealthMessage(cleanIpcError(error, 'No se pudo conectar al backend.'));
        } finally {
            setIsCheckingSyncHealth(false);
            window.setTimeout(() => setSyncHealthMessage(''), 3200);
        }
    };

    const handleRetryPendingSync = async () => {
        setIsRetryingPendingSync(true);
        try {
            const result = await (window as any).electronAPI?.retryPendingDailyReports?.();
            loadSyncQueueInfo();
            setSyncHealthMessage(result?.remaining
                ? `Se reenviaron pendientes, pero aún quedan ${result.remaining}.`
                : 'Todos los reportes pendientes fueron reenviados.');
        } catch (error: any) {
            setSyncHealthMessage(cleanIpcError(error, 'No se pudieron reenviar los pendientes.'));
        } finally {
            setIsRetryingPendingSync(false);
            window.setTimeout(() => setSyncHealthMessage(''), 3200);
        }
    };

    const handleDownloadTemplate = async () => {
        setIsDownloadingTemplate(true);
        try {
            const result = await (window as any).electronAPI?.downloadProductsImportTemplateCsv?.();
            if (!result?.canceled) {
                setImportSummary(`Plantilla guardada en: ${result.filePath}`);
            }
        } catch (error: any) {
            setImportSummary(cleanIpcError(error, 'No se pudo generar la plantilla CSV.'));
        } finally {
            setIsDownloadingTemplate(false);
        }
    };

    const handleImportProductsCsv = async () => {
        if (replaceAllOnImport) {
            const accepted = window.confirm(
                'Se borrarán productos, categorías, ventas, devoluciones, clientes, turnos, movimientos, créditos y gastos antes de importar desde cero. ¿Deseas continuar?'
            );
            if (!accepted) {
                return;
            }
        }

        setImportLogs([]);
        setImportSummary('');
        setIsImportingProducts(true);
        try {
            const result = await (window as any).electronAPI?.importProductsCsv?.({ replaceAll: replaceAllOnImport });
            if (result?.canceled) {
                setImportSummary('Importación cancelada.');
                return;
            }
            setImportSummary(
                result?.replacedAll
                    ? `Importación desde cero terminada. Nuevos: ${result.created}, actualizados: ${result.updated}, errores: ${result.errors}.`
                    : `Importación terminada. Nuevos: ${result.created}, actualizados: ${result.updated}, errores: ${result.errors}.`
            );
        } catch (error: any) {
            setImportSummary(cleanIpcError(error, 'No se pudo importar el archivo CSV.'));
        } finally {
            setIsImportingProducts(false);
        }
    };

    const handleDeleteAllProducts = async () => {
        if (!window.confirm('Se eliminarán productos, categorías, ventas, devoluciones, clientes, turnos, movimientos, créditos, gastos y usuarios. Esta acción no se puede deshacer. ¿Deseas continuar?')) {
            return;
        }

        if (!window.confirm('Confirmación final: se borrará toda la operación relacionada al catálogo actual. ¿Aceptas continuar?')) {
            return;
        }

        setIsDeletingAllProducts(true);
        try {
            await (window as any).electronAPI?.deleteAllProducts?.({ includeOperationalData: true });
            setImportSummary('Se eliminó toda la operación, usuarios y catálogo. Ya puedes volver a configurar desde cero.');
            setImportLogs(prev => [...prev, {
                timestamp: new Date().toISOString(),
                level: 'success',
                message: 'Se eliminó toda la operación, usuarios y catálogo actual.',
            }]);
        } catch (error: any) {
            setImportSummary(cleanIpcError(error, 'No se pudieron eliminar los productos.'));
        } finally {
            setIsDeletingAllProducts(false);
        }
    };

    const handleCleanCatalog = async () => {
        if (!window.confirm('Se eliminarán todos los productos, categorías y movimientos de inventario. Las ventas y demás datos se conservan. ¿Deseas continuar?')) {
            return;
        }
        setIsCleaningCatalog(true);
        try {
            await (window as any).electronAPI?.deleteCatalogOnly?.();
            setImportSummary('Inventario limpiado correctamente.');
            setImportLogs(prev => [...prev, {
                timestamp: new Date().toISOString(),
                level: 'success',
                message: 'Se eliminaron productos, categorías y movimientos de inventario.',
            }]);
        } catch (error: any) {
            setImportSummary(cleanIpcError(error, 'No se pudo limpiar el inventario.'));
        } finally {
            setIsCleaningCatalog(false);
        }
    };

    const tabs: Array<{ id: typeof activeTab; label: string }> = [
        { id: 'ui', label: 'Interfaz' },
        { id: 'operation', label: 'Operación' },
        { id: 'sync', label: 'Reporte web' },
        { id: 'printing', label: 'Impresión' },
        { id: 'imports', label: 'Importar/Exportar' },
        { id: 'backups', label: 'Respaldos' },
        { id: 'ticket', label: 'Ticket' },
        { id: 'users', label: 'Usuarios' },
        { id: 'audit', label: 'Bitácora' },
    ];

    return (
        <div className="flex-1 min-w-0 bg-slate-50 p-6 md:p-8 overflow-y-auto w-full">
            <header className="mb-8">
                <h1 className="text-3xl font-black text-slate-800 flex items-center gap-2">
                    <SlidersHorizontal className="text-primary" /> Configuración
                </h1>
                <p className="text-slate-500">Parámetros centrales del sistema para operación de caja.</p>
            </header>

            <div className="grid gap-6 max-w-6xl w-full min-w-0">
                <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-3">
                    <div className="flex flex-wrap gap-2">
                        {tabs.map(tab => (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id)}
                                className={`h-11 px-4 rounded-xl font-bold text-sm md:text-base whitespace-nowrap transition-colors ${
                                    activeTab === tab.id
                                        ? 'bg-primary text-white'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                {activeTab === 'ui' && (
                <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
                    <h2 className="text-xl font-black text-slate-800 mb-4">Interfaz de caja</h2>
                    <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
                        <div>
                            <span className="font-bold text-slate-700 block">Activar modo táctil</span>
                            <span className="text-sm text-slate-500">Aumenta targets y espaciado en la pantalla de ventas.</span>
                        </div>
                        <input
                            type="checkbox"
                            checked={draft.uiMode === 'touch'}
                            onChange={e => updateDraft('uiMode', e.target.checked ? 'touch' : 'cashier')}
                            className="h-5 w-5"
                        />
                    </label>
                </section>
                )}

                {activeTab === 'operation' && (
                <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
                    <h2 className="text-xl font-black text-slate-800 mb-4">Operación</h2>
                    <div className="space-y-4">
                        <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
                            <span className="font-bold text-slate-700">Activar inventario</span>
                            <input type="checkbox" checked={draft.inventoryEnabled} onChange={e => updateDraft('inventoryEnabled', e.target.checked)} className="h-5 w-5" />
                        </label>
                        <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
                            <span className="font-bold text-slate-700">Permitir devoluciones</span>
                            <input type="checkbox" checked={draft.returnsEnabled} onChange={e => updateDraft('returnsEnabled', e.target.checked)} className="h-5 w-5" />
                        </label>
                        <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
                            <span className="font-bold text-slate-700">Permitir historial de ventas a Cajero</span>
                            <input type="checkbox" checked={draft.allowCashierSalesHistory} onChange={e => updateDraft('allowCashierSalesHistory', e.target.checked)} className="h-5 w-5" />
                        </label>
                        <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
                            <span className="font-bold text-slate-700">Permitir turnos a Cajero</span>
                            <input type="checkbox" checked={draft.allowCashierShifts} onChange={e => updateDraft('allowCashierShifts', e.target.checked)} className="h-5 w-5" />
                        </label>
                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 grid md:grid-cols-[1fr_220px] gap-3 items-center">
                            <label className="font-bold text-slate-700">Impuesto (%)</label>
                            <input type="number" min={0} step="0.01" value={draft.taxRate} onChange={e => updateDraft('taxRate', Number(e.target.value))} className="h-12 rounded-xl border border-slate-200 px-3 bg-white" />
                        </div>
                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 grid md:grid-cols-[1fr_220px] gap-3 items-center">
                            <label className="font-bold text-slate-700">Siguiente folio</label>
                            <input type="number" min={1} step="1" value={draft.nextFolio} onChange={e => updateDraft('nextFolio', Math.max(1, Math.floor(Number(e.target.value)) || 1))} className="h-12 rounded-xl border border-slate-200 px-3 bg-white" />
                        </div>
                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 grid md:grid-cols-[1fr_220px] gap-3 items-center">
                            <label className="font-bold text-slate-700">Ventana para anular venta (min)</label>
                            <input type="number" min={0} step="1" value={draft.voidWindowMinutes} onChange={e => updateDraft('voidWindowMinutes', Number(e.target.value))} className="h-12 rounded-xl border border-slate-200 px-3 bg-white" />
                        </div>
                        <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
                            <span className="font-bold text-slate-700">Retiro de efectivo requiere override OWNER</span>
                            <input type="checkbox" checked={draft.cashOutRequiresOwnerOverride} onChange={e => updateDraft('cashOutRequiresOwnerOverride', e.target.checked)} className="h-5 w-5" />
                        </label>
                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 grid md:grid-cols-[1fr_260px] gap-3 items-center">
                            <div>
                                <label className="font-bold text-slate-700 block">Cómo registrar gastos</label>
                                <p className="text-sm text-slate-500">Define si los gastos se controlan fuera de caja, como retiros de caja o en ambos registros.</p>
                            </div>
                            <select value={draft.expenseRegistrationMode} onChange={e => updateDraft('expenseRegistrationMode', e.target.value as any)} className="h-12 rounded-xl border border-slate-200 px-3 bg-white">
                                <option value="EXPENSE">Solo como gasto administrativo</option>
                                <option value="CASH_OUT">Solo como retiro de caja</option>
                                <option value="BOTH">Ambos registros por separado</option>
                            </select>
                        </div>
                    </div>
                </section>
                )}

                {activeTab === 'sync' && (
                <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
                    <h2 className="text-xl font-black text-slate-800 mb-4">Reporte diario web</h2>
                    <div className="space-y-4">
                        <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
                            <div>
                                <span className="font-bold text-slate-700 block">Activar envío de resumen diario</span>
                                <span className="text-sm text-slate-500">Envía un consolidado de ventas a tu backend cuando lo solicites o al cerrar turno.</span>
                            </div>
                            <input
                                type="checkbox"
                                checked={draft.dailyReportSync.enabled}
                                onChange={e => updateDailyReportSync({ enabled: e.target.checked })}
                                className="h-5 w-5"
                            />
                        </label>

                        <div className="grid md:grid-cols-2 gap-3">
                            <div>
                                <label className="text-sm font-bold text-slate-700 block mb-1">Endpoint backend</label>
                                <input
                                    value={draft.dailyReportSync.endpointUrl}
                                    onChange={e => updateDailyReportSync({ endpointUrl: e.target.value })}
                                    placeholder="https://tu-dominio/api/reports/daily"
                                    className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white"
                                />
                            </div>
                            <div>
                                <label className="text-sm font-bold text-slate-700 block mb-1">API key</label>
                                <input
                                    value={draft.dailyReportSync.apiKey}
                                    onChange={e => updateDailyReportSync({ apiKey: e.target.value })}
                                    placeholder="Bearer token o API key"
                                    className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white"
                                />
                            </div>
                            <div>
                                <label className="text-sm font-bold text-slate-700 block mb-1">Nombre de la sucursal</label>
                                <input
                                    value={draft.dailyReportSync.branchName}
                                    onChange={e => updateDailyReportSync({ branchName: e.target.value })}
                                    placeholder="Sucursal Centro"
                                    className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white"
                                />
                            </div>
                            <div>
                                <label className="text-sm font-bold text-slate-700 block mb-1">Sucursal / branchId</label>
                                <input
                                    value={draft.dailyReportSync.branchId}
                                    onChange={e => updateDailyReportSync({ branchId: e.target.value })}
                                    placeholder="main-branch"
                                    className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white"
                                />
                            </div>
                            <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
                                <div>
                                    <span className="font-bold text-slate-700 block">Autoenviar al cerrar turno</span>
                                    <span className="text-sm text-slate-500">No bloquea el cierre si el backend falla.</span>
                                </div>
                                <input
                                    type="checkbox"
                                    checked={draft.dailyReportSync.autoSyncOnShiftClose}
                                    onChange={e => updateDailyReportSync({ autoSyncOnShiftClose: e.target.checked })}
                                    className="h-5 w-5"
                                />
                            </label>
                        </div>

                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 text-sm text-slate-600">
                            <div><strong>Último envío:</strong> {draft.dailyReportSync.lastSyncedAt || 'Sin envíos todavía'}</div>
                            <div><strong>Último error:</strong> {draft.dailyReportSync.lastSyncError || 'Ninguno'}</div>
                            <div><strong>En cola por reenviar:</strong> {syncQueueInfo?.pendingCount ?? 0}</div>
                            <div><strong>Siguiente pendiente:</strong> {syncQueueInfo?.nextPendingAt || 'Ninguno'}</div>
                            <div><strong>Último error en cola:</strong> {syncQueueInfo?.lastQueuedError || 'Ninguno'}</div>
                        </div>

                        <div className="grid md:grid-cols-2 gap-3">
                            <button
                                onClick={handleCheckSyncHealth}
                                disabled={isCheckingSyncHealth}
                                className="h-11 rounded-xl bg-slate-100 text-slate-700 font-bold disabled:opacity-60"
                            >
                                {isCheckingSyncHealth ? 'Probando conexión...' : 'Probar conexión'}
                            </button>
                            <button
                                onClick={handleRetryPendingSync}
                                disabled={isRetryingPendingSync || !syncQueueInfo?.pendingCount}
                                className="h-11 rounded-xl bg-amber-100 text-amber-700 font-bold disabled:opacity-60"
                            >
                                {isRetryingPendingSync ? 'Reintentando...' : 'Reintentar pendientes'}
                            </button>
                        </div>

                        {syncHealthMessage && (
                            <div className="p-3 rounded-xl bg-slate-100 text-slate-700 text-sm font-medium">
                                {syncHealthMessage}
                            </div>
                        )}
                    </div>
                </section>
                )}

                {activeTab === 'printing' && (
                <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
                    <h2 className="text-xl font-black text-slate-800 mb-4">Impresión</h2>
                    <div className="space-y-4">
                        <div className="grid md:grid-cols-2 gap-3">
                            <select value={draft.printMethod} onChange={e => updateDraft('printMethod', e.target.value as any)} className="h-12 rounded-xl border border-slate-200 px-3 bg-white">
                                <option value="SYSTEM">Impresión del sistema</option>
                                <option value="ESCPOS">ESC/POS directo (preparado)</option>
                            </select>
                            <select value={draft.printPrinterName} onChange={e => updateDraft('printPrinterName', e.target.value)} className="h-12 rounded-xl border border-slate-200 px-3 bg-white">
                                <option value="">Impresora predeterminada</option>
                                {printers.map(printer => <option key={printer.name} value={printer.name}>{printer.displayName}</option>)}
                            </select>
                        </div>
                        <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
                            <span className="font-bold text-slate-700">Imprimir automáticamente al cobrar</span>
                            <input type="checkbox" checked={draft.printAutoOnSale} onChange={e => updateDraft('printAutoOnSale', e.target.checked)} className="h-5 w-5" />
                        </label>
                        <div className="grid md:grid-cols-1 gap-3">
                            <button onClick={handlePrintTest} disabled={isPrintingTest} className="h-11 rounded-xl bg-slate-100 text-slate-700 font-bold disabled:opacity-60 flex items-center justify-center gap-2">
                                <Printer size={16} /> {isPrintingTest ? 'Imprimiendo...' : 'Imprimir prueba'}
                            </button>
                        </div>
                    </div>
                </section>
                )}

                {activeTab === 'imports' && (
                <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
                    <h2 className="text-xl font-black text-slate-800 mb-4">Importar / Exportar productos</h2>
                    <div className="space-y-4">
                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 grid xl:grid-cols-[280px_1fr] gap-4 items-start">
                            <button
                                onClick={handleDownloadTemplate}
                                disabled={isDownloadingTemplate}
                                className="h-11 px-4 rounded-xl bg-slate-100 text-slate-700 font-bold flex items-center justify-center gap-2 disabled:opacity-60"
                            >
                                <Download size={16} /> {isDownloadingTemplate ? 'Generando plantilla...' : 'Descargar plantilla CSV'}
                            </button>
                            <div>
                                <div className="font-bold text-slate-700 mb-1">Cómo llenar la plantilla</div>
                                <div className="text-sm text-slate-500 space-y-1">
                                    <p><strong>sku</strong>: clave única del producto.</p>
                                    <p><strong>nombre</strong>: nombre visible del producto.</p>
                                    <p><strong>categoria</strong>: si no existe, se crea automáticamente.</p>
                                    <p><strong>precio_compra</strong> y <strong>precio_venta</strong>: usa números, por ejemplo <code>250.00</code>.</p>
                                    <p><strong>stock</strong> y <strong>stock_bajo</strong>: cantidades numéricas.</p>
                                    <p><strong>permite_fraccionado</strong>: escribe <code>si</code> o <code>no</code>.</p>
                                    <p><strong>unidad_venta</strong>: por ejemplo <code>Piezas</code>, <code>Pares</code> o <code>Cajas</code>.</p>
                                    <p><strong>activo</strong>: escribe <code>si</code> o <code>no</code>.</p>
                                </div>
                            </div>
                        </div>

                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                            <div className="font-bold text-slate-700 mb-1">Importar productos desde CSV</div>
                            <p className="text-sm text-slate-500 mb-3">
                                El sistema puede actualizar productos existentes por SKU y agregar nuevos, o borrar toda la operación relacionada para importar desde cero. Si encuentra filas con errores, las omitirá y las marcará en el log para que puedas corregirlas.
                            </p>
                            <label className="flex items-center justify-between p-4 mb-3 bg-amber-50 rounded-xl border border-amber-200">
                                <div>
                                    <div className="font-bold text-amber-900">Importar desde cero</div>
                                    <div className="text-sm text-amber-800">
                                        Borra productos, categorías, ventas, devoluciones, clientes, turnos, movimientos, créditos y gastos antes de cargar el CSV.
                                    </div>
                                </div>
                                <input
                                    type="checkbox"
                                    checked={replaceAllOnImport}
                                    onChange={e => setReplaceAllOnImport(e.target.checked)}
                                    className="h-5 w-5"
                                />
                            </label>
                            <div className="flex flex-wrap gap-3">
                                <button
                                    onClick={handleImportProductsCsv}
                                    disabled={isImportingProducts}
                                    className="h-11 px-4 rounded-xl bg-primary text-white font-bold flex items-center justify-center gap-2 disabled:opacity-60"
                                >
                                    <FolderUp size={16} /> {isImportingProducts ? 'Importando productos...' : replaceAllOnImport ? 'Seleccionar archivo e importar desde cero' : 'Seleccionar archivo e importar'}
                                </button>
                                <button
                                    onClick={handleCleanCatalog}
                                    disabled={isCleaningCatalog}
                                    className="h-11 px-4 rounded-xl bg-amber-100 text-amber-700 font-bold flex items-center justify-center gap-2 disabled:opacity-60"
                                >
                                    {isCleaningCatalog ? 'Limpiando...' : 'Limpiar inventario'}
                                </button>
                                <button
                                    onClick={handleDeleteAllProducts}
                                    disabled={isDeletingAllProducts}
                                    className="h-11 px-4 rounded-xl bg-rose-100 text-rose-700 font-bold flex items-center justify-center gap-2 disabled:opacity-60"
                                >
                                    {isDeletingAllProducts ? 'Eliminando información...' : 'Eliminar todo e iniciar de cero'}
                                </button>
                            </div>
                        </div>

                        {importSummary && (
                            <div className="p-3 rounded-xl bg-slate-100 text-slate-700 text-sm font-medium">
                                {importSummary}
                            </div>
                        )}

                        <div className="p-4 bg-slate-950 rounded-xl border border-slate-800">
                            <div className="flex items-center gap-2 text-slate-100 font-bold mb-3">
                                <FileSpreadsheet size={16} /> Log de importación en vivo
                            </div>
                            <div className="h-72 overflow-y-auto rounded-lg bg-slate-900 border border-slate-800 p-3 font-mono text-xs space-y-2">
                                {importLogs.length ? importLogs.map((entry, index) => (
                                    <div
                                        key={`${entry.timestamp}-${index}`}
                                        className={`${
                                            entry.level === 'error'
                                                ? 'text-rose-300'
                                                : entry.level === 'success'
                                                    ? 'text-emerald-300'
                                                    : 'text-slate-200'
                                        }`}
                                    >
                                        [{new Date(entry.timestamp).toLocaleTimeString('es-MX')}] {entry.message}
                                    </div>
                                )) : (
                                    <div className="text-slate-400">Todavía no se ha ejecutado ninguna importación.</div>
                                )}
                            </div>
                        </div>
                    </div>
                </section>
                )}

                {activeTab === 'backups' && (
                <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
                    <h2 className="text-xl font-black text-slate-800 mb-4">Respaldos</h2>
                    <div className="space-y-4">
                        <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
                            <div>
                                <span className="font-bold text-slate-700 block">Respaldo automático</span>
                                <span className="text-sm text-slate-500">Crea una copia local automática al iniciar la app cuando se cumpla el intervalo.</span>
                            </div>
                            <input
                                type="checkbox"
                                checked={draft.backups.autoBackupEnabled}
                                onChange={e => updateDraft('backups', { ...draft.backups, autoBackupEnabled: e.target.checked })}
                                className="h-5 w-5"
                            />
                        </label>
                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 grid md:grid-cols-[1fr_220px] gap-3 items-center">
                            <div>
                                <label className="font-bold text-slate-700 block">Cada cuántos días</label>
                                <p className="text-sm text-slate-500">Intervalo mínimo para volver a generar un respaldo automático.</p>
                            </div>
                            <input
                                type="number"
                                min={1}
                                step={1}
                                value={draft.backups.autoBackupIntervalDays}
                                onChange={e => updateDraft('backups', { ...draft.backups, autoBackupIntervalDays: Number(e.target.value) })}
                                className="h-12 rounded-xl border border-slate-200 px-3 bg-white"
                            />
                        </div>
                        <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
                            <div>
                                <span className="font-bold text-slate-700 block">Usar carpeta personalizada</span>
                                <span className="text-sm text-slate-500">Si la desactivas, los respaldos automáticos se guardan en la carpeta interna de la app.</span>
                            </div>
                            <input
                                type="checkbox"
                                checked={draft.backups.useCustomDirectory}
                                onChange={e => updateDraft('backups', {
                                    ...draft.backups,
                                    useCustomDirectory: e.target.checked,
                                })}
                                className="h-5 w-5"
                            />
                        </label>
                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 space-y-3">
                            <div>
                                <div className="font-bold text-slate-700">Carpeta actual para respaldos automáticos</div>
                                <div className="text-sm text-slate-600 break-all">
                                    {draft.backups.useCustomDirectory && draft.backups.customDirectoryPath
                                        ? draft.backups.customDirectoryPath
                                        : (backupDirectoryInfo?.defaultDirectory || 'Carpeta interna de la app')}
                                </div>
                            </div>
                            <div className="text-sm text-slate-500">
                                Carpeta interna por defecto: {backupDirectoryInfo?.defaultDirectory || 'Cargando ruta...'}
                            </div>
                            <div className="flex flex-wrap gap-3">
                                <button
                                    type="button"
                                    onClick={handlePickBackupDirectory}
                                    disabled={!draft.backups.useCustomDirectory}
                                    className="h-11 px-4 rounded-xl bg-slate-100 text-slate-700 font-bold disabled:opacity-50"
                                >
                                    Elegir carpeta
                                </button>
                                {draft.backups.useCustomDirectory && draft.backups.customDirectoryPath && (
                                    <button
                                        type="button"
                                        onClick={() => updateDraft('backups', {
                                            ...draft.backups,
                                            customDirectoryPath: '',
                                        })}
                                        className="h-11 px-4 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold"
                                    >
                                        Limpiar ruta
                                    </button>
                                )}
                            </div>
                        </div>
                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 text-sm text-slate-600">
                            <div><strong>Último respaldo automático:</strong> {draft.backups.lastAutoBackupAt || 'Todavía no se ha generado'}</div>
                        </div>
                        <div className="grid md:grid-cols-2 gap-3">
                            <button onClick={() => (window as any).electronAPI.createBackup?.()} className="h-11 rounded-xl bg-emerald-100 text-emerald-700 font-bold">Crear respaldo ahora</button>
                            <button onClick={() => (window as any).electronAPI.restoreBackup?.()} className="h-11 rounded-xl bg-amber-100 text-amber-700 font-bold">Restaurar respaldo</button>
                        </div>
                    </div>
                </section>
                )}

                {activeTab === 'ticket' && (
                <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
                    <div className="flex items-center justify-between gap-3 mb-4">
                        <h2 className="text-xl font-black text-slate-800">Ticket</h2>
                        <button
                            onClick={() => updateTicket(DEFAULT_TICKET_CONFIG)}
                            className="h-10 px-3 rounded-xl bg-slate-100 text-slate-700 font-bold flex items-center gap-2"
                        >
                            <RotateCcw size={16} /> Restaurar valores por defecto
                        </button>
                    </div>
                    <div className="grid xl:grid-cols-[1.1fr_0.9fr] gap-6">
                        <div className="space-y-4">
                            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 grid md:grid-cols-2 gap-3">
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">Nombre del negocio *</label>
                                    <input value={draft.ticket.business.name} onChange={e => updateTicketBusiness({ name: e.target.value })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white" />
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">Teléfono</label>
                                    <input value={draft.ticket.business.phone} onChange={e => updateTicketBusiness({ phone: e.target.value })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white" />
                                </div>
                                <div className="md:col-span-2">
                                    <label className="text-sm font-bold text-slate-700 block mb-1">Dirección</label>
                                    <textarea value={draft.ticket.business.address} onChange={e => updateTicketBusiness({ address: e.target.value })} rows={2} className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white" />
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">RFC (opcional)</label>
                                    <input value={draft.ticket.business.rfc} onChange={e => updateTicketBusiness({ rfc: e.target.value })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white" />
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">Mensaje final</label>
                                    <input value={draft.ticket.business.footerMessage} onChange={e => updateTicketBusiness({ footerMessage: e.target.value })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white" />
                                </div>
                            </div>

                            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 grid md:grid-cols-2 gap-3">
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">Ancho de papel</label>
                                    <select value={draft.ticket.paperWidth} onChange={e => updateTicket({ paperWidth: e.target.value as any })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white">
                                        <option value="58">58mm</option>
                                        <option value="80">80mm</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">Fuente</label>
                                    <select value={draft.ticket.fontFamily} onChange={e => updateTicket({ fontFamily: e.target.value as any })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white">
                                        <option value="system">System (default)</option>
                                        <option value="mono">Monospace</option>
                                        <option value="sans">Sans</option>
                                        <option value="serif">Serif</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">baseFontSize (px)</label>
                                    <input type="number" min={9} max={20} value={draft.ticket.baseFontSize} onChange={e => updateTicket({ baseFontSize: Number(e.target.value) })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white" />
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">headerFontSize (px)</label>
                                    <input type="number" min={10} max={28} value={draft.ticket.headerFontSize} onChange={e => updateTicket({ headerFontSize: Number(e.target.value) })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white" />
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">totalFontSize (px)</label>
                                    <input type="number" min={12} max={36} value={draft.ticket.totalFontSize} onChange={e => updateTicket({ totalFontSize: Number(e.target.value) })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white" />
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">Interlineado</label>
                                    <input type="number" min={1} max={2} step="0.05" value={draft.ticket.lineHeight} onChange={e => updateTicket({ lineHeight: Number(e.target.value) })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white" />
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">Densidad</label>
                                    <select value={draft.ticket.density} onChange={e => updateTicket({ density: e.target.value as any })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white">
                                        <option value="normal">Normal</option>
                                        <option value="compact">Compacta</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-700 block mb-1">Alineación encabezado</label>
                                    <select value={draft.ticket.headerAlign} onChange={e => updateTicket({ headerAlign: e.target.value as any })} className="h-11 w-full rounded-xl border border-slate-200 px-3 bg-white">
                                        <option value="center">Centro</option>
                                        <option value="left">Izquierda</option>
                                    </select>
                                </div>
                            </div>

                            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                                <div className="grid md:grid-cols-2 gap-3">
                                    <label className="flex items-center justify-between rounded-xl bg-white border border-slate-200 px-3 h-11 font-semibold text-slate-700">
                                        Mostrar RFC
                                        <input type="checkbox" checked={draft.ticket.showRfc} onChange={e => updateTicket({ showRfc: e.target.checked })} />
                                    </label>
                                    <label className="flex items-center justify-between rounded-xl bg-white border border-slate-200 px-3 h-11 font-semibold text-slate-700">
                                        Mostrar cajero
                                        <input type="checkbox" checked={draft.ticket.showCashier} onChange={e => updateTicket({ showCashier: e.target.checked })} />
                                    </label>
                                    <label className="flex items-center justify-between rounded-xl bg-white border border-slate-200 px-3 h-11 font-semibold text-slate-700">
                                        Mostrar referencia pago
                                        <input type="checkbox" checked={draft.ticket.showPaymentReference} onChange={e => updateTicket({ showPaymentReference: e.target.checked })} />
                                    </label>
                                    <label className="flex items-center justify-between rounded-xl bg-white border border-slate-200 px-3 h-11 font-semibold text-slate-700">
                                        Mostrar mensaje final
                                        <input type="checkbox" checked={draft.ticket.showFooterMessage} onChange={e => updateTicket({ showFooterMessage: e.target.checked })} />
                                    </label>
                                </div>
                            </div>

                            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 space-y-3">
                                <div className="flex items-center justify-between">
                                    <span className="font-bold text-slate-700">Logo</span>
                                    <button onClick={handleUploadLogo} className="h-10 px-3 rounded-xl bg-white border border-slate-200 font-bold text-slate-700 flex items-center gap-2">
                                        <Upload size={16} /> Subir logo
                                    </button>
                                </div>
                                <div className="grid md:grid-cols-[1fr_140px] gap-3">
                                    <input value={draft.ticket.logo.type === 'base64' ? 'Logo cargado' : 'Sin logo'} disabled className="h-11 rounded-xl border border-slate-200 px-3 bg-white text-slate-500" />
                                    <input type="number" min={30} max={180} value={draft.ticket.logo.heightPx} onChange={e => updateTicket({ logo: { ...draft.ticket.logo, heightPx: Number(e.target.value) } })} className="h-11 rounded-xl border border-slate-200 px-3 bg-white" />
                                </div>
                                {draft.ticket.logo.type === 'base64' && (
                                    <button
                                        onClick={() => updateTicket({ logo: { ...draft.ticket.logo, type: 'none', value: '' } })}
                                        className="h-10 px-3 rounded-xl bg-rose-50 text-rose-700 font-bold"
                                    >
                                        Quitar logo
                                    </button>
                                )}
                                {draft.printMethod === 'ESCPOS' && draft.ticket.logo.type === 'base64' && (
                                    <div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-700 px-3 py-2 text-sm font-semibold">
                                        Logo no soportado en ESC/POS directo (fallback: se omite sin bloquear impresión).
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="bg-slate-100 rounded-2xl p-4 border border-slate-200 min-h-[640px]">
                            <div className="text-sm font-bold text-slate-600 mb-3">Vista previa en vivo</div>
                            <div className="h-[600px] overflow-auto rounded-xl border border-slate-300 bg-white p-3 flex items-start justify-center">
                                <iframe
                                    title="Vista previa ticket"
                                    srcDoc={preview.html}
                                    style={{ width: `${preview.widthPx + 10}px`, height: '560px', border: 'none', background: '#fff' }}
                                />
                            </div>
                            {ticketMessage && <div className="mt-3 text-sm font-bold text-primary">{ticketMessage}</div>}
                        </div>
                    </div>
                </section>
                )}

                {activeTab === 'users' && (
                <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
                    <div className="mb-4">
                        <h2 className="text-xl font-black text-slate-800">Usuarios</h2>
                        <p className="text-slate-500 text-sm">Alta, baja, PIN y permisos de cajeros.</p>
                    </div>
                    <Users embedded />
                </section>
                )}

                {activeTab === 'audit' && (
                <section className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
                    <div className="mb-4">
                        <h2 className="text-xl font-black text-slate-800">Bitácora</h2>
                        <p className="text-slate-500 text-sm">Eventos importantes de operación y seguridad.</p>
                    </div>
                    <AuditLog embedded />
                </section>
                )}

                <div className="flex items-center gap-3">
                    <button
                        onClick={handleSave}
                        disabled={isSaving}
                        className="h-12 px-6 rounded-xl font-bold bg-primary text-white hover:bg-opacity-90 transition-all disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 flex items-center gap-2"
                    >
                        <Save size={18} /> {isSaving ? 'Guardando...' : 'Guardar Configuración'}
                    </button>
                    {savedMessage && <span className="text-emerald-600 font-bold">{savedMessage}</span>}
                </div>
            </div>
        </div>
    );
};
