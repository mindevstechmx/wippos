import React from 'react';
import { ScrollText } from 'lucide-react';

const auditTypeLabel = (type: string): string => {
    const labels: Record<string, string> = {
        INSTALLATION_COMPLETED: 'Instalación completada',
        USER_CREATED: 'Usuario creado',
        USER_PERMISSIONS_UPDATED: 'Permisos actualizados',
        USER_STATUS_UPDATED: 'Estado de usuario actualizado',
        USER_PIN_RESET: 'PIN restablecido',
        LOGIN: 'Inicio de sesión',
        LOGOUT: 'Cierre de sesión',
        OWNER_OVERRIDE: 'Autorización de dueño',
        APP_SETTINGS_UPDATED: 'Ajustes actualizados',
        CONFIG_UPDATED: 'Configuración actualizada',
        SHIFT_OPENED: 'Turno abierto',
        SHIFT_CLOSED: 'Turno cerrado',
        CASH_IN: 'Entrada de caja',
        CASH_OUT: 'Retiro de caja',
        SALE_CREATED: 'Venta registrada',
        SALE_VOIDED: 'Venta anulada',
        SALE_DELETED: 'Venta eliminada',
        INVENTORY_ADJUSTMENT: 'Ajuste de inventario',
    };
    return labels[type] || type.replaceAll('_', ' ').toLowerCase();
};

export const AuditLog: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
    const [rows, setRows] = React.useState<any[]>([]);
    const [userId, setUserId] = React.useState('ALL');
    const [type, setType] = React.useState('ALL');
    const [dateFrom, setDateFrom] = React.useState('');
    const [dateTo, setDateTo] = React.useState('');
    const [users, setUsers] = React.useState<any[]>([]);

    const load = React.useCallback(async () => {
        const [events, usersData] = await Promise.all([
            (window as any).electronAPI.getAuditEvents({ userId, type, dateFrom: dateFrom || undefined, dateTo: dateTo || undefined, limit: 400 }),
            (window as any).electronAPI.listUsers(),
        ]);
        setRows(events || []);
        setUsers(usersData || []);
    }, [dateFrom, dateTo, type, userId]);

    React.useEffect(() => { load(); }, [load]);

    return (
        <div className={`${embedded ? 'w-full' : 'flex-1 bg-slate-50 p-6 md:p-8 overflow-y-auto w-full'}`}>
            {!embedded && (
            <header className="mb-8">
                <h1 className="text-3xl font-black text-slate-800 flex items-center gap-2"><ScrollText className="text-primary" /> Bitácora</h1>
                <p className="text-slate-500">Eventos críticos de operación y seguridad.</p>
            </header>
            )}

            <div className="bg-white rounded-2xl border border-slate-100 p-4 mb-6">
                <div className="grid md:grid-cols-5 gap-3">
                    <select value={userId} onChange={e => setUserId(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3">
                        <option value="ALL">Todos los usuarios</option>
                        {users.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                    <input value={type} onChange={e => setType(e.target.value)} placeholder="Tipo de evento (o TODOS)" className="h-11 rounded-xl border border-slate-200 px-3" />
                    <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3" />
                    <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3" />
                    <button onClick={load} className="h-11 rounded-xl bg-primary text-white font-bold">Aplicar</button>
                </div>
                <button onClick={async () => { try { await (window as any).electronAPI.exportAuditCsv({ dateFrom: dateFrom || undefined, dateTo: dateTo || undefined }); } catch { /* no crítico */ } }} className="mt-3 h-10 px-3 rounded-xl bg-slate-100 text-slate-600 font-bold">Exportar CSV</button>
            </div>

            <div className="bg-white rounded-2xl border border-slate-100 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left">
                        <thead>
                            <tr className="bg-slate-50 text-slate-500 text-sm border-b border-slate-100">
                                <th className="p-3">Fecha</th>
                                <th className="p-3">Tipo</th>
                                <th className="p-3">Actor</th>
                                <th className="p-3">Mensaje</th>
                                <th className="p-3">Autorizó</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => (
                                <tr key={row.id} className="border-b border-slate-50">
                                    <td className="p-3 text-sm text-slate-500">{new Date(row.createdAt).toLocaleString()}</td>
                                    <td className="p-3 text-sm font-semibold text-slate-700">{auditTypeLabel(row.type)}</td>
                                    <td className="p-3">{row.actor?.name || '-'}</td>
                                    <td className="p-3">{row.message}</td>
                                    <td className="p-3">{row.authorizedBy?.name || '-'}</td>
                                </tr>
                            ))}
                            {!rows.length && <tr><td colSpan={5} className="p-8 text-center text-slate-500">Sin eventos para los filtros seleccionados.</td></tr>}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};
