import React from 'react';
import { Download, FolderUp, FileSpreadsheet, X } from 'lucide-react';
import { cleanIpcError } from '@/utils/ipcError';

type Mode = 'stock' | 'catalog';
type Scope = 'all' | 'categories';

type Category = {
    id: string;
    name: string;
    color?: string;
    active?: boolean;
};

type StockItem = {
    sku: string;
    name?: string;
    previousStock: number;
    newStock: number;
};

type CatalogItem = {
    sku: string;
    name?: string;
    previousStock: number;
    newStock: number;
    type: 'created' | 'updated';
    stockChanged: boolean;
};

type BulkInventoryUpdateModalProps = {
    isOpen: boolean;
    onClose: () => void;
    onApplied?: () => void;
};

const formatQty = (value: number) => Math.round(value * 1000) / 1000;

export const BulkInventoryUpdateModal: React.FC<BulkInventoryUpdateModalProps> = ({ isOpen, onClose, onApplied }) => {
    const [mode, setMode] = React.useState<Mode>('stock');
    const [scope, setScope] = React.useState<Scope>('all');
    const [categories, setCategories] = React.useState<Category[]>([]);
    const [selectedCategoryIds, setSelectedCategoryIds] = React.useState<string[]>([]);
    const [stockItems, setStockItems] = React.useState<StockItem[]>([]);
    const [catalogItems, setCatalogItems] = React.useState<CatalogItem[]>([]);
    const [issues, setIssues] = React.useState<string[]>([]);
    const [summary, setSummary] = React.useState('');
    const [summaryIsError, setSummaryIsError] = React.useState(false);
    const [isExporting, setIsExporting] = React.useState(false);
    const [isApplying, setIsApplying] = React.useState(false);
    const [exportedPath, setExportedPath] = React.useState('');
    const listRef = React.useRef<HTMLDivElement | null>(null);

    React.useEffect(() => {
        if (!isOpen) return;

        setMode('stock');
        setScope('all');
        setSelectedCategoryIds([]);
        setStockItems([]);
        setCatalogItems([]);
        setIssues([]);
        setSummary('');
        setSummaryIsError(false);
        setExportedPath('');
        setIsApplying(false);

        (window as any).electronAPI?.getCategories?.()
            .then((rows: Category[]) => setCategories(rows || []))
            .catch(() => setCategories([]));

        const unsubscribe = (window as any).electronAPI?.onProductImportProgress?.((payload: any) => {
            if (payload?.productUpdated) {
                setStockItems(prev => [...prev, payload.productUpdated as StockItem]);
            } else if (payload?.catalogProduct) {
                setCatalogItems(prev => [...prev, payload.catalogProduct as CatalogItem]);
            } else if (payload?.level === 'error') {
                setIssues(prev => [...prev, String(payload.message || '')].slice(-100));
            }
        });
        return () => {
            if (typeof unsubscribe === 'function') unsubscribe();
        };
    }, [isOpen]);

    const displayItems = mode === 'stock' ? stockItems : catalogItems;

    React.useEffect(() => {
        const el = listRef.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [displayItems]);

    if (!isOpen) return null;

    const isBusy = isExporting || isApplying;
    const categoryScopeMissing = mode === 'stock' && scope === 'categories' && selectedCategoryIds.length === 0;

    const toggleCategory = (id: string) => {
        setSelectedCategoryIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]);
    };

    const handleClose = () => {
        if (isBusy) return;
        setSummary('');
        setSummaryIsError(false);
        onClose();
    };

    const handleExport = async () => {
        if (categoryScopeMissing) {
            setSummary('Selecciona al menos una categoría para exportar.');
            setSummaryIsError(true);
            return;
        }
        setIsExporting(true);
        setSummary('');
        setSummaryIsError(false);
        try {
            const result = mode === 'stock'
                ? await (window as any).electronAPI?.exportStockUpdateCsv?.({
                    categoryIds: scope === 'categories' ? selectedCategoryIds : undefined,
                })
                : await (window as any).electronAPI?.exportCatalogCsv?.();
            if (!result || result.canceled) return;
            setExportedPath(result.filePath);
            setSummary(mode === 'stock'
                ? `Inventario exportado: ${result.rows} productos.`
                : `Catálogo exportado: ${result.rows} productos.`);
        } catch (error: any) {
            setSummary(cleanIpcError(error, 'No se pudo exportar el archivo.'));
            setSummaryIsError(true);
        } finally {
            setIsExporting(false);
        }
    };

    const handleApply = async () => {
        setIsApplying(true);
        setSummary('');
        setSummaryIsError(false);
        try {
            if (mode === 'stock') {
                const result = await (window as any).electronAPI?.importStockUpdateCsv?.();
                if (!result || result.canceled) {
                    setSummary('Actualización cancelada.');
                    return;
                }
                setSummary(
                    `Actualización terminada: ${result.updated} producto${result.updated === 1 ? '' : 's'} actualizado${result.updated === 1 ? '' : 's'}, ${result.unchanged} sin cambio${result.unchanged === 1 ? '' : 's'}${result.errors ? `, ${result.errors} con error${result.errors === 1 ? '' : 'es'}` : ''}.` +
                    (result.staleActualCount
                        ? ` Atención: ${result.staleActualCount} filas traían un stock_actual distinto al del sistema (se respetó stock_nuevo).`
                        : '')
                );
                if (onApplied && result.updated > 0) onApplied();
            } else {
                const result = await (window as any).electronAPI?.importCatalogCsv?.();
                if (!result || result.canceled) {
                    setSummary('Importación cancelada.');
                    return;
                }
                setSummary(
                    `Importación terminada: ${result.created} nuevo${result.created === 1 ? '' : 's'}, ${result.updated} actualizado${result.updated === 1 ? '' : 's'}` +
                    (result.stockAdjusted ? ` (${result.stockAdjusted} con ajuste de stock)` : '') +
                    (result.errors ? `, ${result.errors} con error${result.errors === 1 ? '' : 'es'}` : '') + '.'
                );
                if (onApplied && (result.created > 0 || result.updated > 0)) onApplied();
            }
        } catch (error: any) {
            setSummary(cleanIpcError(error, 'No se pudo procesar el archivo.'));
            setSummaryIsError(true);
        } finally {
            setIsApplying(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <div className="bg-white rounded-[32px] w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
                <div className="p-5 pb-4 border-b border-slate-100 flex items-start justify-between gap-4">
                    <div>
                        <h2 className="text-xl font-black text-slate-800">Actualizar inventario</h2>
                        <p className="text-slate-500 mt-0.5 text-xs">Ajusta el stock o administra el catálogo desde Excel.</p>
                    </div>
                    <button onClick={handleClose} disabled={isBusy} className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                        <X size={20} />
                    </button>
                </div>

                <div className="p-5 pt-4 overflow-y-auto flex flex-col gap-3">
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            onClick={() => setMode('stock')}
                            className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${mode === 'stock' ? 'border-primary bg-primary/5 ring-2 ring-primary/20' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
                        >
                            <div className={`text-sm font-bold ${mode === 'stock' ? 'text-primary' : 'text-slate-700'}`}>Conteo de stock</div>
                            <div className="text-xs text-slate-500">Solo cantidades · vía segura</div>
                        </button>
                        <button
                            onClick={() => setMode('catalog')}
                            className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${mode === 'catalog' ? 'border-primary bg-primary/5 ring-2 ring-primary/20' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
                        >
                            <div className={`text-sm font-bold ${mode === 'catalog' ? 'text-primary' : 'text-slate-700'}`}>Catálogo completo</div>
                            <div className="text-xs text-slate-500">Altas, precios y datos</div>
                        </button>
                    </div>

                    <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2">
                        <p className="text-xs text-slate-500 leading-relaxed">
                            <span className="font-bold text-slate-600">¿Qué pestaña uso?</span>{' '}
                            <strong>Solo quiero corregir cantidades</strong> (conteo físico) → <strong>Conteo de stock</strong> (vía segura).{' '}
                            <strong>Voy a dar de alta productos o corregir precios/datos</strong> → <strong>Catálogo completo</strong>.
                        </p>
                    </div>

                    {mode === 'stock' && (
                        <div className="flex flex-col gap-2">
                            <div className="flex gap-2">
                                <button
                                    onClick={() => setScope('all')}
                                    className={`h-9 px-3 rounded-lg font-bold text-xs transition-colors ${scope === 'all' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                                >
                                    Todo el inventario
                                </button>
                                <button
                                    onClick={() => setScope('categories')}
                                    className={`h-9 px-3 rounded-lg font-bold text-xs transition-colors ${scope === 'categories' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                                >
                                    Por categoría
                                </button>
                            </div>
                            {scope === 'categories' && (
                                <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5 rounded-xl border border-slate-100 bg-slate-50 p-2">
                                    {categories.map(category => (
                                        <button
                                            key={category.id}
                                            onClick={() => toggleCategory(category.id)}
                                            className={`h-8 px-3 rounded-lg text-xs font-bold transition-colors ${selectedCategoryIds.includes(category.id) ? 'bg-primary text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'}`}
                                        >
                                            {category.name}
                                        </button>
                                    ))}
                                    <button
                                        onClick={() => toggleCategory('__none__')}
                                        className={`h-8 px-3 rounded-lg text-xs font-bold transition-colors ${selectedCategoryIds.includes('__none__') ? 'bg-primary text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'}`}
                                    >
                                        Sin categoría
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                        <button
                            onClick={handleExport}
                            disabled={isBusy || categoryScopeMissing}
                            className="h-12 px-4 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold flex items-center justify-center gap-2 hover:bg-slate-50 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                            <Download size={16} /> {isExporting
                                ? 'Descargando...'
                                : mode === 'stock' ? 'Descargar inventario' : 'Descargar catálogo'}
                        </button>
                        <button
                            onClick={handleApply}
                            disabled={isBusy}
                            className="h-12 px-4 rounded-xl bg-primary text-white font-bold flex items-center justify-center gap-2 disabled:opacity-60"
                        >
                            <FolderUp size={16} /> {isApplying ? 'Aplicando cambios...' : 'Subir y aplicar'}
                        </button>
                    </div>

                    {exportedPath && (
                        <p className="text-xs text-emerald-600 font-medium break-all">Último archivo: {exportedPath}</p>
                    )}

                    <div className="rounded-xl bg-slate-50 border border-slate-100 px-4 py-3">
                        {mode === 'stock' ? (
                            <p className="text-xs text-slate-500 leading-relaxed">
                                <span className="font-bold text-slate-600">Instrucciones:</span>{' '}
                                <span className="font-bold text-slate-600">1.</span> Descarga el inventario.{' '}
                                <span className="font-bold text-slate-600">2.</span> En Excel llena la columna <code>stock_nuevo</code> con lo que contaste; no modifiques la columna <code>sku</code>. Guarda como CSV.{' '}
                                <span className="font-bold text-slate-600">3.</span> Súbelo aquí: solo se aplican las filas cuyo stock cambió y cada ajuste queda registrado en movimientos de inventario.
                            </p>
                        ) : (
                            <p className="text-xs text-slate-500 leading-relaxed">
                                <span className="font-bold text-slate-600">Instrucciones:</span>{' '}
                                <span className="font-bold text-slate-600">1.</span> Descarga el catálogo completo.{' '}
                                <span className="font-bold text-slate-600">2.</span> En Excel edita precios, nombres, categorías o stock, y agrega filas nuevas con su SKU (la categoría se crea sola si no existe). Guarda como CSV.{' '}
                                <span className="font-bold text-slate-600">3.</span> Súbelo aquí: los productos existentes se actualizan por SKU y los nuevos se crean automáticamente.
                            </p>
                        )}
                    </div>

                    {summary && (
                        <div className={`p-3 rounded-xl text-sm font-medium ${summaryIsError ? 'bg-rose-50 text-rose-600 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
                            {summary}
                        </div>
                    )}

                    {(displayItems.length > 0 || issues.length > 0) && (
                        <div className="rounded-xl border border-slate-200 overflow-hidden">
                            <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-100 font-bold text-slate-700 text-sm">
                                <FileSpreadsheet size={15} />
                                {mode === 'stock' ? `Productos actualizados (${stockItems.length})` : `Productos procesados (${catalogItems.length})`}
                            </div>
                            {displayItems.length > 0 && (
                                <div ref={listRef} className="max-h-52 overflow-y-auto divide-y divide-slate-50">
                                    {mode === 'stock' && stockItems.map((item, index) => {
                                        const delta = formatQty(item.newStock - item.previousStock);
                                        return (
                                            <div key={`${item.sku}-${index}`} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                                                <div className="min-w-0">
                                                    <span className="font-semibold text-slate-800 truncate block">{item.name || item.sku}</span>
                                                    <span className="text-xs text-slate-400 font-mono">{item.sku}</span>
                                                </div>
                                                <div className="flex items-center gap-2 whitespace-nowrap font-bold">
                                                    <span className="text-slate-400">{formatQty(item.previousStock)}</span>
                                                    <span className="text-slate-300">→</span>
                                                    <span className="text-slate-800">{formatQty(item.newStock)}</span>
                                                    <span className={`px-2 py-0.5 rounded-full text-xs ${delta > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                                        {delta > 0 ? `+${delta}` : delta}
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                    {mode === 'catalog' && catalogItems.map((item, index) => (
                                        <div key={`${item.sku}-${index}`} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                                            <div className="min-w-0">
                                                <span className="font-semibold text-slate-800 truncate block">{item.name || item.sku}</span>
                                                <span className="text-xs text-slate-400 font-mono">{item.sku}</span>
                                            </div>
                                            <div className="flex items-center gap-2 whitespace-nowrap">
                                                {item.type === 'created' ? (
                                                    <>
                                                        <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-primary/10 text-primary">Nuevo</span>
                                                        <span className="font-bold text-slate-800">stock {formatQty(item.newStock)}</span>
                                                    </>
                                                ) : item.stockChanged ? (
                                                    <div className="flex items-center gap-2 font-bold">
                                                        <span className="text-slate-400">{formatQty(item.previousStock)}</span>
                                                        <span className="text-slate-300">→</span>
                                                        <span className="text-slate-800">{formatQty(item.newStock)}</span>
                                                        <span className={`px-2 py-0.5 rounded-full text-xs ${item.newStock - item.previousStock > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                                            {item.newStock - item.previousStock > 0 ? '+' : ''}{formatQty(item.newStock - item.previousStock)}
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <span className="text-xs font-medium text-slate-400">datos actualizados</span>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {displayItems.length === 0 && (
                                <div className="px-4 py-3 text-sm text-slate-500">No hubo productos para actualizar.</div>
                            )}
                            {issues.length > 0 && (
                                <div className="border-t border-rose-100 bg-rose-50 px-4 py-2.5">
                                    <div className="text-xs font-bold text-rose-600 mb-1">Filas omitidas por error ({issues.length})</div>
                                    <div className="max-h-24 overflow-y-auto text-xs text-rose-500 space-y-0.5 font-mono">
                                        {issues.map((issue, index) => <div key={index}>{issue}</div>)}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
