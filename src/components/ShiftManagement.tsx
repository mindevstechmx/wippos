import React from 'react';
import { Wallet, FolderClock } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useNumericHotkeys } from '@/hooks/useNumericHotkeys';
import { cleanIpcError } from '@/utils/ipcError';

export const ShiftManagement: React.FC = () => {
    const { user } = useAuth();
    const [openShift, setOpenShift] = React.useState<any>(null);
    const [shifts, setShifts] = React.useState<any[]>([]);
    const [detail, setDetail] = React.useState<any>(null);
    const [isOpenShiftModalOpen, setIsOpenShiftModalOpen] = React.useState(false);
    const [isCloseShiftModalOpen, setIsCloseShiftModalOpen] = React.useState(false);

    const [openingFloat, setOpeningFloat] = React.useState('');
    const [closeCount, setCloseCount] = React.useState('');
    const [activeNumericField, setActiveNumericField] = React.useState<'openingFloat' | 'closeCount'>('openingFloat');

    const [message, setMessage] = React.useState('');
    const [error, setError] = React.useState('');

    const formatDateTime = (value: string) => new Date(value).toLocaleString('es-MX');
    const shiftStatusLabel = (status: string) => status === 'OPEN' ? 'Abierto' : status === 'CLOSED' ? 'Cerrado' : status;
    const moneyInputValue = React.useMemo(() => {
        const amount = Number(openingFloat || 0);
        if (!openingFloat) {
            return '';
        }
        return Number.isFinite(amount) ? amount.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }) : '';
    }, [openingFloat]);
    const closeMoneyInputValue = React.useMemo(() => {
        const amount = Number(closeCount || 0);
        if (!closeCount) {
            return '';
        }
        return Number.isFinite(amount) ? amount.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }) : '';
    }, [closeCount]);

    const notify = (msg: string) => {
        setMessage(msg);
        setError('');
        window.setTimeout(() => setMessage(''), 2000);
    };

    const fail = (msg: string) => {
        setError(msg);
        setMessage('');
    };

    const load = React.useCallback(async () => {
        if (!(window as any).electronAPI?.getOpenShift) return;
        const [open, rows] = await Promise.all([
            (window as any).electronAPI.getOpenShift(),
            (window as any).electronAPI.getShifts({ limit: 100 }),
        ]);
        setOpenShift(open);
        setShifts(rows || []);
    }, []);

    React.useEffect(() => { load(); }, [load]);

    React.useEffect(() => {
        if (!openShift) {
            setActiveNumericField('openingFloat');
            return;
        }
        setActiveNumericField('closeCount');
    }, [openShift?.id]);

    const open = async () => {
        if (!user) return;
        try {
            await (window as any).electronAPI.openShift({ userId: user.id, openingFloat: Number(openingFloat || 0) });
            setOpeningFloat('');
            setIsOpenShiftModalOpen(false);
            notify('Turno abierto.');
            await load();
        } catch (err: any) {
            fail(cleanIpcError(err, 'No se pudo abrir turno.'));
        }
    };

    const close = async () => {
        if (!openShift || !user) return;
        try {
            await (window as any).electronAPI.closeShift({ shiftId: openShift.id, userId: user.id, closingCount: Number(closeCount || 0) });
            setCloseCount('');
            setIsCloseShiftModalOpen(false);
            notify('Turno cerrado.');
            await load();
        } catch (err: any) {
            fail(cleanIpcError(err, 'No se pudo cerrar turno.'));
        }
    };

    const applyNumericMutation = React.useCallback((mutator: (current: string) => string) => {
        if (activeNumericField === 'openingFloat') {
            setOpeningFloat(prev => mutator(prev));
            return;
        }
        setCloseCount(prev => mutator(prev));
    }, [activeNumericField]);

    useNumericHotkeys({
        enabled: true,
        onAppendDigit: (digit) => {
            applyNumericMutation(current => `${current}${digit}`);
        },
        onDecimal: () => {
            applyNumericMutation(current => {
                if (!current) return '0.';
                if (current.includes('.')) return current;
                return `${current}.`;
            });
        },
        onBackspace: () => {
            applyNumericMutation(current => current.slice(0, -1));
        },
        onClear: () => {
            applyNumericMutation(() => '');
        },
        onEnter: () => {
            if (!openShift && activeNumericField === 'openingFloat') {
                open();
                return;
            }
            if (openShift && activeNumericField === 'closeCount') {
                close();
                return;
            }
        },
    });

    const openDetail = async (shiftId: string) => {
        const result = await (window as any).electronAPI.getShiftDetail(shiftId);
        setDetail(result);
    };

    return (
        <div className="flex-1 bg-slate-50 p-6 md:p-8 overflow-y-auto w-full">
            <header className="mb-8">
                <h1 className="text-3xl font-black text-slate-800 flex items-center gap-2"><Wallet className="text-primary" /> Turnos y Caja</h1>
                <p className="text-slate-500">Apertura, cierre y movimientos de efectivo por turno.</p>
            </header>

            {message && <div className="mb-4 h-10 px-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 font-bold flex items-center">{message}</div>}
            {error && <div className="mb-4 h-10 px-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-bold flex items-center">{error}</div>}

            <div className="grid gap-6">
                <section className="bg-white rounded-2xl border border-slate-100 p-5 shadow-sm">
                    <h2 className="text-xl font-black text-slate-800 mb-4">Turno actual</h2>
                    {!openShift ? (
                        <div className="flex flex-col items-center justify-center gap-3 text-center">
                            <p className="text-slate-500 text-sm">Inicia la caja capturando el efectivo con el que arrancará el turno.</p>
                            <button onClick={() => setIsOpenShiftModalOpen(true)} className="w-full md:w-auto px-6 h-11 rounded-xl bg-primary text-white font-bold">Abrir caja</button>
                        </div>
                    ) : (
                        <div className="flex flex-col items-center gap-4">
                            <div className="w-full p-3 rounded-xl bg-slate-50 border border-slate-100 min-h-[88px] flex flex-col justify-center">
                                <p className="text-sm text-slate-500">Turno abierto por</p>
                                <p className="font-black text-slate-800">{openShift.user?.name}</p>
                                <p className="text-sm text-slate-500">{formatDateTime(openShift.openedAt)}</p>
                            </div>
                            <button onClick={() => setIsCloseShiftModalOpen(true)} className="w-full md:w-auto px-6 h-11 rounded-xl bg-slate-800 text-white font-bold">Cerrar turno</button>
                        </div>
                    )}
                </section>
            </div>

            <section className="mt-6 bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                    <h2 className="text-xl font-black text-slate-800 flex items-center gap-2"><FolderClock size={18} className="text-primary" /> Historial de turnos</h2>
                    <button onClick={async () => { try { await (window as any).electronAPI.exportShiftsCsv({}); } catch { /* no crítico */ } }} className="h-10 px-3 rounded-xl bg-slate-100 text-slate-600 font-bold">Exportar CSV</button>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left">
                        <thead>
                            <tr className="bg-slate-50 text-slate-500 text-sm border-b border-slate-100">
                                <th className="p-3">Apertura</th>
                                <th className="p-3">Usuario</th>
                                <th className="p-3">Estado</th>
                                <th className="p-3">Fondo</th>
                                <th className="p-3">Diferencia</th>
                            </tr>
                        </thead>
                        <tbody>
                            {shifts.map(shift => (
                                <tr key={shift.id} onClick={() => openDetail(shift.id)} className="border-b border-slate-50 hover:bg-slate-50 cursor-pointer">
                                    <td className="p-3 text-sm">{formatDateTime(shift.openedAt)}</td>
                                    <td className="p-3">{shift.user?.name || '-'}</td>
                                    <td className="p-3">
                                        <span className={`px-2 py-1 rounded-full text-xs font-bold ${shift.status === 'OPEN' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                                            {shiftStatusLabel(shift.status)}
                                        </span>
                                    </td>
                                    <td className="p-3">${Number(shift.openingFloat).toFixed(2)}</td>
                                    <td className="p-3">{shift.difference != null ? `$${Number(shift.difference).toFixed(2)}` : '-'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </section>

            {detail && (
                <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col">
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-2xl font-black text-slate-800">Detalle turno</h3>
                            <button onClick={() => setDetail(null)} className="h-10 px-3 rounded-xl bg-slate-100 font-bold">Cerrar</button>
                        </div>
                        <div className="p-5 overflow-y-auto space-y-4">
                            <div className="grid md:grid-cols-3 gap-3">
                                <div className="p-3 bg-slate-50 rounded-xl">Ventas efectivo: <strong>${Number(detail.summary.cashSales || 0).toFixed(2)}</strong></div>
                                <div className="p-3 bg-slate-50 rounded-xl">Entradas de caja: <strong>${Number(detail.summary.cashIn || 0).toFixed(2)}</strong></div>
                                <div className="p-3 bg-slate-50 rounded-xl">Retiros de caja: <strong>${Number(detail.summary.cashOut || 0).toFixed(2)}</strong></div>
                                <div className="p-3 bg-slate-50 rounded-xl">Devoluciones efectivo: <strong>${Number(detail.summary.cashReturns || 0).toFixed(2)}</strong></div>
                                <div className="p-3 bg-primary/10 rounded-xl text-primary">Esperado: <strong>${Number(detail.summary.expectedCash || 0).toFixed(2)}</strong></div>
                                <div className="p-3 bg-slate-100 rounded-xl">Diferencia: <strong>{detail.shift.difference == null ? '-' : `$${Number(detail.shift.difference).toFixed(2)}`}</strong></div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {isOpenShiftModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl p-6">
                        <h3 className="text-2xl font-black text-slate-800 mb-2">Abrir caja</h3>
                        <p className="text-slate-500 mb-4">Ingresa el efectivo inicial con el que comienza este turno.</p>
                        <div className="space-y-3">
                            <label className="block">
                                <span className="text-sm font-bold text-slate-600 block mb-2">Efectivo inicial</span>
                                <input
                                    autoFocus
                                    value={openingFloat}
                                    onFocus={() => setActiveNumericField('openingFloat')}
                                    onChange={e => setOpeningFloat(e.target.value)}
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    placeholder="0.00"
                                    className="w-full h-12 rounded-xl border border-slate-200 px-3 text-lg"
                                />
                            </label>
                            <div className="h-12 rounded-xl bg-slate-50 border border-slate-100 px-4 flex items-center justify-between">
                                <span className="text-sm font-bold text-slate-500">Monto capturado</span>
                                <span className="text-xl font-black text-slate-800">{moneyInputValue || '$0.00'}</span>
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3 mt-5">
                            <button
                                onClick={() => {
                                    setIsOpenShiftModalOpen(false);
                                    setOpeningFloat('');
                                }}
                                className="h-11 rounded-xl bg-slate-100 text-slate-600 font-bold"
                            >
                                Cancelar
                            </button>
                            <button onClick={open} className="h-11 rounded-xl bg-primary text-white font-bold">
                                Confirmar apertura
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {isCloseShiftModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl p-6">
                        <h3 className="text-2xl font-black text-slate-800 mb-2">Cerrar turno</h3>
                        <p className="text-slate-500 mb-4">Ingresa el dinero contado actualmente en caja para cerrar este turno.</p>
                        <div className="space-y-3">
                            <label className="block">
                                <span className="text-sm font-bold text-slate-600 block mb-2">Dinero en caja</span>
                                <input
                                    autoFocus
                                    value={closeCount}
                                    onFocus={() => setActiveNumericField('closeCount')}
                                    onChange={e => setCloseCount(e.target.value)}
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    placeholder="0.00"
                                    className="w-full h-12 rounded-xl border border-slate-200 px-3 text-lg"
                                />
                            </label>
                            <div className="h-12 rounded-xl bg-slate-50 border border-slate-100 px-4 flex items-center justify-between">
                                <span className="text-sm font-bold text-slate-500">Monto capturado</span>
                                <span className="text-xl font-black text-slate-800">{closeMoneyInputValue || '$0.00'}</span>
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3 mt-5">
                            <button
                                onClick={() => {
                                    setIsCloseShiftModalOpen(false);
                                    setCloseCount('');
                                }}
                                className="h-11 rounded-xl bg-slate-100 text-slate-600 font-bold"
                            >
                                Cancelar
                            </button>
                            <button onClick={close} className="h-11 rounded-xl bg-slate-800 text-white font-bold">
                                Confirmar cierre
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
