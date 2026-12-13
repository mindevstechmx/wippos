import React from 'react';
import { ReceiptText, Filter, RotateCcw, Search, Trash2 } from 'lucide-react';
import { useAppSettings } from '@/context/AppSettingsContext';
import { useAuth } from '@/context/AuthContext';
import { cleanIpcError } from '@/utils/ipcError';

type SalesRow = {
    id: string;
    folio: number;
    timestamp: string;
    total: number;
    displayTotal: number;
    paymentMethod: string;
    paymentReference?: string | null;
    cashierName?: string | null;
    status: 'NORMAL' | 'DEVUELTA_TOTAL' | 'DEVUELTA_PARCIAL' | 'ANULADA';
};

const paymentMethodLabel = (method: string): string => {
    if (method === 'CASH') return 'Efectivo';
    if (method === 'CARD') return 'Tarjeta';
    if (method === 'TRANSFER') return 'Transferencia';
    if (method === 'CREDIT') return 'Crédito';
    return method;
};

const statusLabel = (status: SalesRow['status']): string => {
    if (status === 'ANULADA') return 'Anulada';
    if (status === 'DEVUELTA_TOTAL') return 'Devuelta';
    if (status === 'DEVUELTA_PARCIAL') return 'Parcial';
    return 'Normal';
};

export const SalesHistory: React.FC = () => {
    const { settings } = useAppSettings();
    const { user } = useAuth();

    const [rows, setRows] = React.useState<SalesRow[]>([]);
    const [page, setPage] = React.useState(1);
    const [total, setTotal] = React.useState(0);
    const [totalAmount, setTotalAmount] = React.useState(0);
    const [isLoading, setIsLoading] = React.useState(false);

    const today = new Date().toISOString().slice(0, 10);
    const [text, setText] = React.useState('');
    const [paymentMethod, setPaymentMethod] = React.useState('ALL');
    const [dateFrom, setDateFrom] = React.useState(today);
    const [dateTo, setDateTo] = React.useState('');

    const [selectedSaleId, setSelectedSaleId] = React.useState<string | null>(null);
    const [selectedDetail, setSelectedDetail] = React.useState<any>(null);

    const [isReturnOpen, setIsReturnOpen] = React.useState(false);
    const [returnReason, setReturnReason] = React.useState('ERROR_COBRO');
    const [returnNote, setReturnNote] = React.useState('');
    const [returnQtyByItem, setReturnQtyByItem] = React.useState<Record<string, string>>({});
    const [returnError, setReturnError] = React.useState('');
    const [isVoidOpen, setIsVoidOpen] = React.useState(false);
    const [voidReason, setVoidReason] = React.useState('');
    const [voidOwnerPin, setVoidOwnerPin] = React.useState('');
    const [voidError, setVoidError] = React.useState('');
    const [deleteError, setDeleteError] = React.useState('');

    const pageSize = 20;

    const loadSales = React.useCallback(async (targetPage: number) => {
        if (!(window as any).electronAPI?.getSales) {
            return;
        }

        setIsLoading(true);
        try {
            const result = await (window as any).electronAPI.getSales({
                page: targetPage,
                pageSize,
                searchText: text,
                paymentMethod,
                dateFrom: dateFrom || undefined,
                dateTo: dateTo || undefined,
            });
            setRows(result?.rows ?? []);
            setTotal(result?.total ?? 0);
            setTotalAmount(result?.totalAmount ?? 0);
            setPage(targetPage);
        } finally {
            setIsLoading(false);
        }
    }, [dateFrom, dateTo, paymentMethod, text]);

    const loadSaleDetail = React.useCallback(async (saleId: string) => {
        if (!(window as any).electronAPI?.getSaleDetail) {
            return;
        }
        const result = await (window as any).electronAPI.getSaleDetail(saleId);
        setSelectedDetail(result);
    }, []);

    React.useEffect(() => {
        loadSales(1);
    }, [loadSales]);

    const availableToReturn = (item: any): number => {
        const returned = (item.returnItems || []).reduce((acc: number, ri: any) => acc + ri.quantity, 0);
        return Math.max(0, item.quantity - returned);
    };

    const openReturnModal = () => {
        if (!selectedDetail) return;
        const defaults: Record<string, string> = {};
        selectedDetail.items.forEach((item: any) => {
            defaults[item.id] = '';
        });
        setReturnQtyByItem(defaults);
        setReturnError('');
        setReturnReason('ERROR_COBRO');
        setReturnNote('');
        setIsReturnOpen(true);
    };

    const submitReturn = async () => {
        if (!selectedDetail) return;

        const items = selectedDetail.items
            .map((item: any) => ({
                saleItemId: item.id,
                quantity: Number(returnQtyByItem[item.id] || '0'),
                max: availableToReturn(item),
            }))
            .filter((it: any) => it.quantity > 0);

        if (!items.length) {
            setReturnError('Debes capturar al menos una cantidad mayor a cero.');
            return;
        }

        for (const item of items) {
            if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
                setReturnError('Hay cantidades inválidas en la devolución.');
                return;
            }
            if (item.quantity > item.max) {
                setReturnError('No puedes devolver más cantidad de la vendida.');
                return;
            }
        }

        try {
            await (window as any).electronAPI.createSaleReturn({
                saleId: selectedDetail.id,
                reason: returnReason,
                note: returnNote || null,
                createdBy: user?.name || 'Caja',
                createdByUserId: user?.id || null,
                items,
            });
            setIsReturnOpen(false);
            await Promise.all([
                loadSaleDetail(selectedDetail.id),
                loadSales(page),
            ]);
            // Intentar imprimir, si falla no bloquea la devolución
            try {
                const latest = await (window as any).electronAPI.getSaleDetail(selectedDetail.id);
                const lastReturn = latest?.returns?.[0];
                if (lastReturn?.id) {
                    await (window as any).electronAPI.printReturnTicket?.({ returnId: lastReturn.id });
                }
            } catch {
                // Impresión no disponible — no es un error crítico
            }
        } catch (error: any) {
            setReturnError(cleanIpcError(error, 'No se pudo registrar la devolución.'));
        }
    };

    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const submitVoid = async () => {
        if (!selectedDetail || !voidReason.trim()) {
            setVoidError('Debes capturar motivo de anulación.');
            return;
        }
        try {
            await (window as any).electronAPI.voidSale({
                saleId: selectedDetail.id,
                reason: voidReason.trim(),
                actorUserId: user?.id,
                ownerPin: voidOwnerPin || undefined,
            });
            setIsVoidOpen(false);
            setVoidReason('');
            setVoidOwnerPin('');
            setVoidError('');
            const refreshed = await (window as any).electronAPI.getSaleDetail(selectedDetail.id);
            setSelectedDetail(refreshed);
            await loadSales(page);
        } catch (error: any) {
            setVoidError(cleanIpcError(error, 'No se pudo anular la venta.'));
        }
    };

    const submitDelete = async (saleId: string) => {
        if (!user?.id) {
            return;
        }
        try {
            await (window as any).electronAPI.deleteSale({
                saleId,
                actorUserId: user.id,
            });
            setDeleteError('');
            if (selectedDetail?.id === saleId) {
                setSelectedDetail(null);
                setSelectedSaleId(null);
            }
            await loadSales(page);
        } catch (error: any) {
            setDeleteError(cleanIpcError(error, 'No se pudo eliminar la venta.'));
        }
    };

    return (
        <div className="flex-1 bg-slate-50 p-6 md:p-8 overflow-y-auto w-full">
            <header className="mb-8">
                <h1 className="text-3xl font-black text-slate-800 flex items-center gap-2">
                    <ReceiptText className="text-primary" /> Ventas
                </h1>
                <p className="text-slate-500">Historial de ventas con filtros y detalle.</p>
            </header>

            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 mb-6">
                <div className="grid md:grid-cols-5 gap-3">
                    <div className="md:col-span-2 relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <input
                            value={text}
                            onChange={e => setText(e.target.value)}
                            placeholder="Folio, SKU, producto o referencia"
                            className="w-full h-11 rounded-xl border border-slate-200 pl-10 pr-3"
                        />
                    </div>
                    <select
                        value={paymentMethod}
                        onChange={e => setPaymentMethod(e.target.value)}
                        className="h-11 rounded-xl border border-slate-200 px-3"
                    >
                        <option value="ALL">Todos los métodos</option>
                        <option value="CASH">Efectivo</option>
                        <option value="CARD">Tarjeta</option>
                        <option value="TRANSFER">Transferencia</option>
                    </select>
                    <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3" />
                    <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3" />
                </div>
                <div className="flex gap-3 mt-3">
                    <button onClick={() => loadSales(1)} className="h-10 px-4 rounded-xl bg-primary text-white font-bold flex items-center gap-2">
                        <Filter size={16} /> Aplicar
                    </button>
                    <button
                        onClick={() => {
                            setText('');
                            setPaymentMethod('ALL');
                            setDateFrom(today);
                            setDateTo('');
                            loadSales(1);
                        }}
                        className="h-10 px-4 rounded-xl bg-slate-100 text-slate-600 font-bold"
                    >
                        Limpiar
                    </button>
                </div>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 mb-4 flex items-center justify-between gap-3">
                <div className="text-sm text-slate-500">
                    {total > 0 ? (
                        <>Se encontraron <span className="font-bold text-slate-700">{total}</span> venta{total > 1 ? 's' : ''}</>
                    ) : (
                        'No se encontraron ventas'
                    )}
                </div>
                <div className="flex items-center gap-3">
                    <div className="text-lg font-black text-primary">
                        ${totalAmount.toFixed(2)}
                    </div>
                </div>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 font-medium">
                                <th className="p-4">Fecha/Hora</th>
                                <th className="p-4">Folio</th>
                                <th className="p-4">Total</th>
                                <th className="p-4">Método</th>
                                <th className="p-4">Cajero</th>
                                <th className="p-4">Estado</th>
                                <th className="p-4 text-right">Acciones</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(row => (
                                <tr
                                    key={row.id}
                                    onClick={async () => {
                                        setSelectedSaleId(row.id);
                                        await loadSaleDetail(row.id);
                                    }}
                                    className={`border-b border-slate-50 hover:bg-slate-50 cursor-pointer ${selectedSaleId === row.id ? 'bg-primary/5' : ''}`}
                                >
                                    <td className="p-4 text-sm text-slate-600">{new Date(row.timestamp).toLocaleString()}</td>
                                    <td className="p-4 font-mono">{row.folio}</td>
                                    <td className={`p-4 font-black ${row.status === 'NORMAL' ? 'text-slate-800' : 'text-rose-500'}`}>
                                        {row.status === 'NORMAL' ? `$${row.total.toFixed(2)}` : `-$${Math.abs(row.displayTotal ?? row.total).toFixed(2)}`}
                                    </td>
                                    <td className="p-4">{paymentMethodLabel(row.paymentMethod)}</td>
                                    <td className="p-4">{row.cashierName || '-'}</td>
                                    <td className="p-4">
                                        <span className={`px-2 py-1 rounded-full text-xs font-bold ${row.status === 'NORMAL' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                            {statusLabel(row.status)}
                                        </span>
                                    </td>
                                    <td className="p-4 text-right">
                                        {user?.role === 'OWNER' && (
                                            <button
                                                onClick={async (e) => {
                                                    e.stopPropagation();
                                                    if (window.confirm(`¿Eliminar definitivamente la venta #${row.folio}?`)) {
                                                        await submitDelete(row.id);
                                                    }
                                                }}
                                                className="h-9 px-3 rounded-lg bg-rose-50 text-rose-600 font-bold inline-flex items-center gap-2"
                                            >
                                                <Trash2 size={16} /> Eliminar
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                            {!rows.length && (
                                <tr>
                                    <td colSpan={7} className="p-8 text-center text-slate-500">
                                        {isLoading ? 'Cargando ventas...' : 'No hay ventas para los filtros actuales.'}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                <div className="p-4 border-t border-slate-100 flex items-center justify-between">
                    <p className="text-sm text-slate-500">Página {page} de {totalPages} ({total} registros)</p>
                    <div className="flex gap-2">
                        <button disabled={page <= 1} onClick={() => loadSales(page - 1)} className="h-9 px-3 rounded-lg bg-slate-100 disabled:opacity-40">Anterior</button>
                        <button disabled={page >= totalPages} onClick={() => loadSales(page + 1)} className="h-9 px-3 rounded-lg bg-slate-100 disabled:opacity-40">Siguiente</button>
                    </div>
                </div>
            </div>

            {selectedDetail && (
                <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col">
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h2 className="text-2xl font-black text-slate-800">Venta #{selectedDetail.folio}</h2>
                                <p className="text-slate-500 text-sm">{new Date(selectedDetail.timestamp).toLocaleString('es-MX')} • {paymentMethodLabel(selectedDetail.paymentMethod)}</p>
                            </div>
                            <div className="flex gap-2">
                                <button
                                    onClick={async () => {
                                        try {
                                            await (window as any).electronAPI.printSaleTicket?.({ saleId: selectedDetail.id });
                                        } catch {
                                            // Impresión no disponible — no crítico
                                        }
                                    }}
                                    className="h-10 px-3 rounded-xl bg-slate-100 font-bold"
                                >
                                    Reimprimir
                                </button>
                                {selectedDetail.status !== 'VOID' && selectedDetail.computedStatus !== 'DEVUELTA_TOTAL' && (user?.role === 'OWNER' || user?.permissions?.canVoidSale) && (
                                    <button onClick={() => { setIsVoidOpen(true); setVoidReason(''); setVoidOwnerPin(''); setVoidError(''); }} className="h-10 px-3 rounded-xl bg-rose-500 text-white font-bold">
                                        Anular
                                    </button>
                                )}
                                {settings.returnsEnabled && selectedDetail.computedStatus !== 'DEVUELTA_TOTAL' && (user?.role === 'OWNER' || user?.permissions?.canReturn) && (
                                    <button onClick={openReturnModal} className="h-10 px-3 rounded-xl bg-amber-500 text-white font-bold flex items-center gap-2">
                                        <RotateCcw size={16} /> Devolver
                                    </button>
                                )}
                                {user?.role === 'OWNER' && (
                                    <button
                                        onClick={async () => {
                                            if (window.confirm(`¿Eliminar definitivamente la venta #${selectedDetail.folio}?`)) {
                                                await submitDelete(selectedDetail.id);
                                            }
                                        }}
                                        className="h-10 px-3 rounded-xl bg-rose-50 text-rose-600 font-bold flex items-center gap-2"
                                    >
                                        <Trash2 size={16} /> Eliminar
                                    </button>
                                )}
                                <button onClick={() => setSelectedDetail(null)} className="h-10 px-3 rounded-xl bg-slate-100 font-bold">Cerrar</button>
                            </div>
                        </div>

                        <div className="p-5 overflow-y-auto space-y-5">
                            <div className="grid md:grid-cols-2 gap-3 text-sm">
                                <div className="p-3 bg-slate-50 rounded-xl">Referencia: <span className="font-bold">{selectedDetail.paymentReference || '-'}</span></div>
                                <div className="p-3 bg-slate-50 rounded-xl">Cajero: <span className="font-bold">{selectedDetail.cashierName || '-'}</span></div>
                                {selectedDetail.status === 'VOID' && <div className="p-3 bg-rose-50 rounded-xl text-rose-700 font-bold md:col-span-2">Venta anulada: {selectedDetail.voidReason || 'sin motivo'}</div>}
                                {selectedDetail.computedStatus === 'DEVUELTA_TOTAL' && <div className="p-3 bg-amber-50 rounded-xl text-amber-700 font-bold md:col-span-2">Venta devuelta totalmente</div>}
                                {selectedDetail.computedStatus === 'DEVUELTA_PARCIAL' && <div className="p-3 bg-amber-50 rounded-xl text-amber-700 font-bold md:col-span-2">Venta con devolución parcial</div>}
                            </div>

                            <div className="bg-white border border-slate-100 rounded-2xl overflow-hidden">
                                <table className="w-full text-left">
                                    <thead>
                                        <tr className="bg-slate-50 text-slate-500 text-sm">
                                            <th className="p-3">Producto</th>
                                            <th className="p-3 text-right">Cantidad</th>
                                            <th className="p-3 text-right">Precio</th>
                                            <th className="p-3 text-right">Subtotal</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {selectedDetail.items.map((item: any) => {
                                            const returned = (item.returnItems || []).reduce((acc: number, ri: any) => acc + ri.quantity, 0);
                                            return (
                                                <tr key={item.id} className="border-t border-slate-50">
                                                    <td className="p-3">{item.product?.name || 'Producto'}</td>
                                                    <td className="p-3 text-right">
                                                        {item.quantity.toFixed(item.product?.decimalQuantity ? 3 : 0)}
                                                        {returned > 0 && <span className="text-rose-500 ml-1">(-{returned.toFixed(item.product?.decimalQuantity ? 3 : 0)})</span>}
                                                    </td>
                                                    <td className="p-3 text-right">${item.price.toFixed(2)}</td>
                                                    <td className="p-3 text-right font-bold">${item.total.toFixed(2)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>

                            {deleteError && (
                                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">
                                    {deleteError}
                                </div>
                            )}

                            <div className="grid md:grid-cols-1 gap-3">
                                <div className="p-4 bg-primary/10 text-primary rounded-xl">Total: <strong>${selectedDetail.total.toFixed(2)}</strong></div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {isReturnOpen && selectedDetail && (
                <div className="fixed inset-0 z-[60] bg-slate-900/55 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl w-full max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-2xl font-black text-slate-800">Registrar devolución</h3>
                            <button onClick={() => setIsReturnOpen(false)} className="h-10 px-3 rounded-xl bg-slate-100 font-bold">Cerrar</button>
                        </div>

                        <div className="p-5 space-y-4 overflow-y-auto">
                            <select value={returnReason} onChange={e => setReturnReason(e.target.value)} className="w-full h-11 rounded-xl border border-slate-200 px-3">
                                <option value="PRODUCTO_DEFECTUOSO">Producto defectuoso</option>
                                <option value="ERROR_COBRO">Error de cobro</option>
                                <option value="CLIENTE_CAMBIO_OPINION">Cliente cambió de opinión</option>
                                <option value="OTRO">Otro</option>
                            </select>
                            <textarea value={returnNote} onChange={e => setReturnNote(e.target.value)} rows={3} placeholder="Nota opcional" className="w-full rounded-xl border border-slate-200 p-3" />

                            <div className="space-y-3">
                                {selectedDetail.items.map((item: any) => {
                                    const max = availableToReturn(item);
                                    return (
                                        <div key={item.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50 grid grid-cols-[1fr_130px_110px] gap-3 items-center">
                                            <div>
                                                <p className="font-bold text-slate-800">{item.product?.name}</p>
                                                <p className="text-xs text-slate-500">Máx. devolvible: {max.toFixed(item.product?.decimalQuantity ? 3 : 0)}</p>
                                            </div>
                                            <input
                                                data-testid={`return-qty-${item.id}`}
                                                type="number"
                                                min={0}
                                                step={item.product?.decimalQuantity ? '0.001' : '1'}
                                                value={returnQtyByItem[item.id] ?? ''}
                                                onChange={e => setReturnQtyByItem(prev => ({ ...prev, [item.id]: e.target.value }))}
                                                className="h-10 rounded-lg border border-slate-200 px-2"
                                            />
                                            <span className="font-bold text-slate-500">de {item.quantity}</span>
                                        </div>
                                    );
                                })}
                            </div>

                            {returnError && <div className="h-11 px-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-600 font-bold flex items-center">{returnError}</div>}
                        </div>

                        <div className="p-5 border-t border-slate-100 flex justify-end gap-3">
                            <button onClick={() => setIsReturnOpen(false)} className="h-11 px-4 rounded-xl bg-slate-100 font-bold">Cancelar</button>
                            <button onClick={submitReturn} className="h-11 px-4 rounded-xl bg-amber-500 text-white font-bold">Confirmar devolución</button>
                        </div>
                    </div>
                </div>
            )}

            {isVoidOpen && selectedDetail && (
                <div className="fixed inset-0 z-[60] bg-slate-900/55 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl w-full max-w-xl overflow-hidden flex flex-col">
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-2xl font-black text-slate-800">Anular venta #{selectedDetail.folio}</h3>
                            <button onClick={() => setIsVoidOpen(false)} className="h-10 px-3 rounded-xl bg-slate-100 font-bold">Cerrar</button>
                        </div>
                        <div className="p-5 space-y-3">
                            <textarea value={voidReason} onChange={e => setVoidReason(e.target.value)} rows={3} placeholder="Motivo obligatorio" className="w-full rounded-xl border border-slate-200 p-3" />
                            <input value={voidOwnerPin} onChange={e => setVoidOwnerPin(e.target.value.replace(/\D/g, '').slice(0, 6))} type="password" placeholder="PIN de dueño (si aplica por ventana o permisos)" className="w-full h-11 rounded-xl border border-slate-200 px-3" />
                            {voidError && <div className="h-11 px-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-600 font-bold flex items-center">{voidError}</div>}
                        </div>
                        <div className="p-5 border-t border-slate-100 flex justify-end gap-3">
                            <button onClick={() => setIsVoidOpen(false)} className="h-11 px-4 rounded-xl bg-slate-100 font-bold">Cancelar</button>
                            <button onClick={submitVoid} className="h-11 px-4 rounded-xl bg-rose-600 text-white font-bold">Confirmar anulación</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
