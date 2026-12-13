import React, { useRef } from 'react';
import { Plus, Search, Users } from 'lucide-react';
import { cleanIpcError } from '@/utils/ipcError';

type CustomerRow = {
    id: string;
    name: string;
    phone?: string | null;
    notes?: string | null;
    active: boolean;
    pendingBalance: number;
    creditLimit: number;
    outstandingSales: number;
};

type CustomerStatement = {
    id: string;
    name: string;
    credit?: {
        pendingBalance: number;
        creditLimit: number;
        payments: Array<{ id: string; amount: number; timestamp: string }>;
    } | null;
    sales: Array<{ id: string; folio: number; timestamp: string; total: number; pendingAmount: number }>;
};

const money = (value: number) => Number(value || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

export const Customers: React.FC = () => {
    const [search, setSearch] = React.useState('');
    const [customers, setCustomers] = React.useState<CustomerRow[]>([]);
    const [debtOnly, setDebtOnly] = React.useState(false);
    const [isModalOpen, setIsModalOpen] = React.useState(false);
    const [editingCustomer, setEditingCustomer] = React.useState<CustomerRow | null>(null);
    const [selectedStatement, setSelectedStatement] = React.useState<CustomerStatement | null>(null);
    const [paymentAmount, setPaymentAmount] = React.useState('');
    const [error, setError] = React.useState('');
    const [creditLimitInput, setCreditLimitInput] = React.useState('0');

    const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const loadCustomers = React.useCallback(async (filters?: { search?: string; debtOnly?: boolean }) => {
        const rows = await (window as any).electronAPI?.listCustomers?.(
            filters ?? { search, debtOnly }
        );
        setCustomers(rows || []);
    }, []);

    React.useEffect(() => {
        if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
        searchTimeoutRef.current = setTimeout(() => {
            loadCustomers({ search, debtOnly });
        }, 300);
        return () => {
            if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
        };
    }, [debtOnly, search, loadCustomers]);

    const openCreate = () => {
        setEditingCustomer(null);
        setError('');
        setCreditLimitInput('0');
        setIsModalOpen(true);
    };

    const openEdit = (customer: CustomerRow) => {
        setEditingCustomer(customer);
        setError('');
        setCreditLimitInput(String(customer.creditLimit || 0));
        setIsModalOpen(true);
    };

    const saveCustomer = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setError('');
        const formData = new FormData(e.currentTarget);
        try {
            await (window as any).electronAPI?.upsertCustomer?.({
                id: editingCustomer?.id,
                name: String(formData.get('name') || ''),
                phone: String(formData.get('phone') || ''),
                notes: String(formData.get('notes') || ''),
                creditLimit: Number(formData.get('creditLimit') || 0),
                active: formData.get('active') === 'on',
            });
            setIsModalOpen(false);
            setEditingCustomer(null);
            await loadCustomers();
        } catch (err: any) {
            setError(cleanIpcError(err, 'No se pudo guardar el cliente.'));
        }
    };

    const openStatement = async (customerId: string) => {
        const statement = await (window as any).electronAPI?.getCustomerStatement?.(customerId);
        setSelectedStatement(statement || null);
        setPaymentAmount('');
    };

    const registerPayment = async () => {
        if (!selectedStatement) return;
        try {
            await (window as any).electronAPI?.addCreditPayment?.({
                customerId: selectedStatement.id,
                amount: Number(paymentAmount || 0),
            });
            const statement = await (window as any).electronAPI?.getCustomerStatement?.(selectedStatement.id);
            setSelectedStatement(statement || null);
            setPaymentAmount('');
            await loadCustomers();
        } catch (err: any) {
            setError(cleanIpcError(err, 'No se pudo registrar el abono.'));
        }
    };

    return (
        <div className="flex-1 bg-slate-50 p-6 md:p-8 overflow-y-auto w-full">
            <header className="flex flex-col md:flex-row justify-between md:items-center gap-4 mb-8">
                <div>
                    <h1 className="text-3xl font-black text-slate-800 flex items-center gap-2"><Users className="text-primary" /> Clientes</h1>
                    <p className="text-slate-500">Consulta adeudos, límites de crédito y registra abonos.</p>
                </div>
                <button onClick={openCreate} className="h-[56px] px-5 rounded-2xl bg-primary text-white font-bold flex items-center gap-2">
                    <Plus size={20} /> Nuevo cliente
                </button>
            </header>

            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 mb-6">
                <div className="grid md:grid-cols-[1fr_auto] gap-3">
                    <div className="relative">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
                        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por nombre o teléfono..." className="w-full h-12 pl-11 pr-4 rounded-xl bg-slate-50 border border-slate-200" />
                    </div>
                    <label className="h-12 px-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3 font-medium text-slate-700">
                        <input type="checkbox" checked={debtOnly} onChange={e => setDebtOnly(e.target.checked)} className="h-5 w-5" />
                        Solo clientes con adeudo
                    </label>
                </div>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left">
                        <thead>
                            <tr className="bg-slate-50 text-slate-500 text-sm border-b border-slate-100">
                                <th className="p-4">Cliente</th>
                                <th className="p-4">Teléfono</th>
                                <th className="p-4">Límite</th>
                                <th className="p-4">Debe</th>
                                <th className="p-4">Ventas pendientes</th>
                                <th className="p-4 text-right">Acciones</th>
                            </tr>
                        </thead>
                        <tbody>
                            {customers.map((customer) => (
                                <tr key={customer.id} className="border-b border-slate-50 hover:bg-slate-50/50">
                                    <td className="p-4">
                                        <div className="font-bold text-slate-800">{customer.name}</div>
                                        <div className="text-xs text-slate-500">{customer.active ? 'Activo' : 'Inactivo'}</div>
                                    </td>
                                    <td className="p-4 text-slate-600">{customer.phone || '-'}</td>
                                    <td className="p-4 font-bold text-slate-700">{money(customer.creditLimit)}</td>
                                    <td className="p-4 font-black text-rose-600">{money(customer.pendingBalance)}</td>
                                    <td className="p-4 text-slate-600">{customer.outstandingSales}</td>
                                    <td className="p-4 text-right">
                                        <div className="inline-flex gap-2">
                                            <button onClick={() => openStatement(customer.id)} className="h-10 px-3 rounded-xl bg-slate-100 text-slate-700 font-bold">Estado de cuenta</button>
                                            <button onClick={() => openEdit(customer)} className="h-10 px-3 rounded-xl bg-primary/10 text-primary font-bold">Editar</button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                            {!customers.length && (
                                <tr><td colSpan={6} className="p-8 text-center text-slate-500">No se encontraron clientes.</td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {isModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
                    <div className="bg-white rounded-[32px] w-full max-w-lg shadow-2xl overflow-hidden">
                        <div className="p-6 border-b border-slate-100">
                            <h2 className="text-2xl font-black text-slate-800">{editingCustomer ? 'Editar cliente' : 'Nuevo cliente'}</h2>
                        </div>
                        <form onSubmit={saveCustomer} className="p-6 flex flex-col gap-4">
                            <input name="name" required defaultValue={editingCustomer?.name} placeholder="Nombre del cliente" className="h-12 rounded-xl border border-slate-200 px-4 bg-slate-50" />
                            <input name="phone" defaultValue={editingCustomer?.phone || ''} placeholder="Teléfono" className="h-12 rounded-xl border border-slate-200 px-4 bg-slate-50" />
                            <div className="space-y-2">
                                <label htmlFor="customer-credit-limit" className="block text-sm font-bold text-slate-700">
                                    Límite de crédito
                                </label>
                                <input
                                    id="customer-credit-limit"
                                    name="creditLimit"
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    inputMode="decimal"
                                    value={creditLimitInput}
                                    onChange={e => setCreditLimitInput(e.target.value)}
                                    placeholder="Ej. 5000.00"
                                    className="h-12 w-full rounded-xl border border-slate-200 px-4 bg-slate-50"
                                />
                                <div className="text-sm font-medium text-slate-500">
                                    Disponible para crédito: {money(Number(creditLimitInput || 0))}
                                </div>
                            </div>
                            <textarea name="notes" defaultValue={editingCustomer?.notes || ''} placeholder="Notas" className="min-h-[96px] rounded-xl border border-slate-200 px-4 py-3 bg-slate-50" />
                            <label className="flex items-center gap-3 p-4 rounded-xl bg-slate-50 border border-slate-100">
                                <input type="checkbox" name="active" defaultChecked={editingCustomer ? editingCustomer.active : true} className="h-5 w-5" />
                                <span className="font-medium text-slate-700">Cliente activo</span>
                            </label>
                            {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">{error}</div>}
                            <div className="grid grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsModalOpen(false);
                                        setCreditLimitInput('0');
                                    }}
                                    className="h-12 rounded-xl font-bold bg-slate-100 text-slate-600"
                                >
                                    Cancelar
                                </button>
                                <button type="submit" className="h-12 rounded-xl font-bold bg-primary text-white">Guardar</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {selectedStatement && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
                    <div className="bg-white rounded-[32px] w-full max-w-3xl shadow-2xl overflow-hidden">
                        <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h2 className="text-2xl font-black text-slate-800">{selectedStatement.name}</h2>
                                <p className="text-slate-500">Saldo pendiente: {money(selectedStatement.credit?.pendingBalance || 0)}</p>
                            </div>
                            <button onClick={() => setSelectedStatement(null)} className="h-10 px-3 rounded-xl bg-slate-100 text-slate-700 font-bold">Cerrar</button>
                        </div>
                        <div className="p-6 grid xl:grid-cols-[1.1fr_0.9fr] gap-6">
                            <div className="bg-slate-50 rounded-2xl border border-slate-100 p-4">
                                <h3 className="text-lg font-black text-slate-800 mb-3">Ventas a crédito</h3>
                                <div className="space-y-2 max-h-[320px] overflow-y-auto">
                                    {selectedStatement.sales.map((sale) => (
                                        <div key={sale.id} className="rounded-xl bg-white border border-slate-100 p-3 flex items-center justify-between gap-3">
                                            <div>
                                                <div className="font-bold text-slate-800">Venta #{sale.folio}</div>
                                                <div className="text-sm text-slate-500">{new Date(sale.timestamp).toLocaleString('es-MX')}</div>
                                            </div>
                                            <div className="text-right">
                                                <div className="text-sm text-slate-500">Pendiente</div>
                                                <div className="font-black text-rose-600">{money(sale.pendingAmount)}</div>
                                            </div>
                                        </div>
                                    ))}
                                    {!selectedStatement.sales.length && <div className="text-sm text-slate-400">No tiene ventas pendientes.</div>}
                                </div>
                            </div>
                            <div className="space-y-4">
                                <div className="bg-slate-50 rounded-2xl border border-slate-100 p-4">
                                    <h3 className="text-lg font-black text-slate-800 mb-3">Registrar abono</h3>
                                    <input value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)} type="number" min={0} step="0.01" placeholder="Monto del abono" className="w-full h-12 rounded-xl border border-slate-200 px-4 bg-white" />
                                    <button onClick={registerPayment} className="w-full h-12 mt-3 rounded-xl bg-emerald-600 text-white font-bold">Registrar abono</button>
                                </div>
                                <div className="bg-slate-50 rounded-2xl border border-slate-100 p-4">
                                    <h3 className="text-lg font-black text-slate-800 mb-3">Historial de abonos</h3>
                                    <div className="space-y-2 max-h-[220px] overflow-y-auto">
                                        {(selectedStatement.credit?.payments || []).map((payment) => (
                                            <div key={payment.id} className="rounded-xl bg-white border border-slate-100 p-3 flex items-center justify-between">
                                                <span className="text-sm text-slate-500">{new Date(payment.timestamp).toLocaleString('es-MX')}</span>
                                                <strong className="text-emerald-600">{money(payment.amount)}</strong>
                                            </div>
                                        ))}
                                        {!(selectedStatement.credit?.payments || []).length && <div className="text-sm text-slate-400">Sin abonos registrados.</div>}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
