import React from 'react';
import { ArrowDownCircle, ArrowUpCircle, WalletCards } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useAppSettings } from '@/context/AppSettingsContext';
import { cleanIpcError } from '@/utils/ipcError';

type CashMovementRow = {
    id: string;
    type: 'CASH_IN' | 'CASH_OUT';
    amount: number;
    reason: string;
    createdAt: string;
    actor?: { name?: string } | null;
    authorizedBy?: { name?: string } | null;
    shift?: { id: string; user?: { name?: string } | null } | null;
};

const money = (value: number) => Number(value || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

export const CashMovements: React.FC = () => {
    const { user } = useAuth();
    const { settings } = useAppSettings();
    const [openShift, setOpenShift] = React.useState<any>(null);
    const [movements, setMovements] = React.useState<CashMovementRow[]>([]);
    const [cashType, setCashType] = React.useState<'CASH_IN' | 'CASH_OUT'>('CASH_IN');
    const [cashAmount, setCashAmount] = React.useState('');
    const [cashReason, setCashReason] = React.useState('');
    const [ownerPin, setOwnerPin] = React.useState('');
    const [message, setMessage] = React.useState('');
    const [error, setError] = React.useState('');
    const [filters, setFilters] = React.useState({ dateFrom: '', dateTo: '', type: 'ALL' });

    const load = React.useCallback(async () => {
        if (!(window as any).electronAPI) return;
        const [open, rows] = await Promise.all([
            (window as any).electronAPI.getOpenShift?.(),
            (window as any).electronAPI.getCashMovements?.({
                dateFrom: filters.dateFrom || undefined,
                dateTo: filters.dateTo || undefined,
                type: filters.type,
            }),
        ]);
        setOpenShift(open);
        setMovements(rows || []);
    }, [filters.dateFrom, filters.dateTo, filters.type]);

    React.useEffect(() => {
        load();
    }, [load]);

    const notify = (msg: string) => {
        setMessage(msg);
        setError('');
        window.setTimeout(() => setMessage(''), 2200);
    };

    const fail = (msg: string) => {
        setError(msg);
        setMessage('');
    };

    const addCashMovement = async () => {
        if (!openShift || !user) return;
        try {
            await (window as any).electronAPI.addCashMovement({
                shiftId: openShift.id,
                actorUserId: user.id,
                type: cashType,
                amount: Number(cashAmount || 0),
                reason: cashReason,
                ownerPin: ownerPin || undefined,
            });
            setCashAmount('');
            setCashReason('');
            setOwnerPin('');
            notify('Movimiento de caja registrado.');
            await load();
        } catch (err: any) {
            fail(cleanIpcError(err, 'No se pudo registrar movimiento.'));
        }
    };

    const summary = movements.reduce((acc, movement) => {
        if (movement.type === 'CASH_IN') acc.cashIn += Number(movement.amount || 0);
        if (movement.type === 'CASH_OUT') acc.cashOut += Number(movement.amount || 0);
        return acc;
    }, { cashIn: 0, cashOut: 0 });

    return (
        <div className="flex-1 bg-slate-50 p-6 md:p-8 overflow-y-auto w-full">
            <header className="mb-8">
                <h1 className="text-3xl font-black text-slate-800 flex items-center gap-2"><WalletCards className="text-primary" /> Movimientos de caja</h1>
                <p className="text-slate-500">Consulta historial de entradas y retiros, y registra nuevos movimientos del turno abierto.</p>
            </header>

            {message && <div className="mb-4 h-10 px-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 font-bold flex items-center">{message}</div>}
            {error && <div className="mb-4 h-10 px-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-bold flex items-center">{error}</div>}

            <div className="grid xl:grid-cols-[380px_1fr] gap-6">
                <section className="bg-white rounded-2xl border border-slate-100 p-5 shadow-sm h-fit">
                    <h2 className="text-xl font-black text-slate-800 mb-4">Registrar movimiento</h2>
                    {!openShift ? (
                        <div className="rounded-xl bg-slate-50 border border-slate-100 p-4 text-slate-500">
                            Abre un turno para registrar entradas y retiros de efectivo.
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="rounded-xl bg-slate-50 border border-slate-100 p-4">
                                <div className="text-sm text-slate-500">Turno abierto</div>
                                <div className="font-black text-slate-800">{openShift.user?.name || 'Sin usuario'}</div>
                                <div className="text-sm text-slate-500">{new Date(openShift.openedAt).toLocaleString('es-MX')}</div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <button onClick={() => setCashType('CASH_IN')} className={`h-10 rounded-xl font-bold ${cashType === 'CASH_IN' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}><ArrowUpCircle size={16} className="inline mr-2" />Entrada</button>
                                <button onClick={() => setCashType('CASH_OUT')} className={`h-10 rounded-xl font-bold ${cashType === 'CASH_OUT' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600'}`}><ArrowDownCircle size={16} className="inline mr-2" />Retiro</button>
                            </div>
                            <input value={cashAmount} onChange={e => setCashAmount(e.target.value)} type="number" min={0} step="0.01" placeholder="Monto" className="w-full h-11 rounded-xl border border-slate-200 px-3" />
                            <div className="rounded-xl bg-slate-50 border border-slate-100 px-4 py-3 flex items-center justify-between">
                                <span className="text-sm font-bold text-slate-500">Monto capturado</span>
                                <span className="text-xl font-black text-slate-800">{money(Number(cashAmount || 0))}</span>
                            </div>
                            <input value={cashReason} onChange={e => setCashReason(e.target.value)} placeholder={cashType === 'CASH_IN' ? 'Motivo de la entrada' : 'Motivo del retiro'} className="w-full h-11 rounded-xl border border-slate-200 px-3" />
                            <input value={ownerPin} onChange={e => setOwnerPin(e.target.value.replace(/\D/g, '').slice(0, 6))} type="password" placeholder="PIN de dueño (si aplica)" className="w-full h-11 rounded-xl border border-slate-200 px-3" />
                            <button onClick={addCashMovement} className="w-full h-11 rounded-xl bg-primary text-white font-bold">Registrar movimiento</button>
                            <div className="rounded-xl bg-slate-50 border border-slate-100 p-4 text-sm text-slate-600">
                                <div><strong>Política de gastos:</strong> {settings.expenseRegistrationMode === 'EXPENSE' ? 'Los gastos administrativos se registran fuera de caja.' : settings.expenseRegistrationMode === 'CASH_OUT' ? 'Los gastos se registran como retiro de caja.' : 'Registra gastos administrativos y retiros de caja por separado.'}</div>
                            </div>
                        </div>
                    )}
                </section>

                <section className="space-y-6">
                    <div className="grid md:grid-cols-3 gap-4">
                        <div className="bg-white rounded-2xl border border-slate-100 p-5 shadow-sm">
                            <div className="text-sm font-bold text-slate-400">Entradas</div>
                            <div className="text-3xl font-black text-emerald-600 mt-2">{money(summary.cashIn)}</div>
                        </div>
                        <div className="bg-white rounded-2xl border border-slate-100 p-5 shadow-sm">
                            <div className="text-sm font-bold text-slate-400">Retiros</div>
                            <div className="text-3xl font-black text-amber-600 mt-2">{money(summary.cashOut)}</div>
                        </div>
                        <div className="bg-white rounded-2xl border border-slate-100 p-5 shadow-sm">
                            <div className="text-sm font-bold text-slate-400">Neto</div>
                            <div className="text-3xl font-black text-slate-800 mt-2">{money(summary.cashIn - summary.cashOut)}</div>
                        </div>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                        <div className="p-4 border-b border-slate-100 grid md:grid-cols-[1fr_1fr_180px] gap-3">
                            <input type="date" value={filters.dateFrom} onChange={e => setFilters(prev => ({ ...prev, dateFrom: e.target.value }))} className="h-11 rounded-xl border border-slate-200 px-3 bg-white" />
                            <input type="date" value={filters.dateTo} onChange={e => setFilters(prev => ({ ...prev, dateTo: e.target.value }))} className="h-11 rounded-xl border border-slate-200 px-3 bg-white" />
                            <select value={filters.type} onChange={e => setFilters(prev => ({ ...prev, type: e.target.value }))} className="h-11 rounded-xl border border-slate-200 px-3 bg-white">
                                <option value="ALL">Todos los movimientos</option>
                                <option value="CASH_IN">Entradas</option>
                                <option value="CASH_OUT">Retiros</option>
                            </select>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-500 text-sm border-b border-slate-100">
                                        <th className="p-3">Fecha</th>
                                        <th className="p-3">Tipo</th>
                                        <th className="p-3">Monto</th>
                                        <th className="p-3">Motivo</th>
                                        <th className="p-3">Usuario</th>
                                        <th className="p-3">Autorizó</th>
                                        <th className="p-3">Turno</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {movements.map((movement) => (
                                        <tr key={movement.id} className="border-b border-slate-50 hover:bg-slate-50/50">
                                            <td className="p-3 text-sm">{new Date(movement.createdAt).toLocaleString('es-MX')}</td>
                                            <td className="p-3">
                                                <span className={`px-2 py-1 rounded-full text-xs font-bold ${movement.type === 'CASH_IN' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                                    {movement.type === 'CASH_IN' ? 'Entrada' : 'Retiro'}
                                                </span>
                                            </td>
                                            <td className="p-3 font-bold">{money(movement.amount)}</td>
                                            <td className="p-3 text-slate-600">{movement.reason}</td>
                                            <td className="p-3">{movement.actor?.name || '-'}</td>
                                            <td className="p-3">{movement.authorizedBy?.name || '-'}</td>
                                            <td className="p-3 text-sm text-slate-500">{movement.shift?.user?.name || '-'}</td>
                                        </tr>
                                    ))}
                                    {!movements.length && (
                                        <tr>
                                            <td colSpan={7} className="p-8 text-center text-slate-500">No hay movimientos registrados en ese rango.</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </section>
            </div>
        </div>
    );
};
