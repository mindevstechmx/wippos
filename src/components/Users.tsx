import React from 'react';
import { Users2, UserPlus, RefreshCw, KeyRound } from 'lucide-react';
import { cleanIpcError } from '@/utils/ipcError';

type UserRow = {
    id: string;
    name: string;
    role: 'OWNER' | 'CASHIER';
    active: boolean;
    createdAt?: string;
    permissions?: {
        canDiscount: boolean;
        canChangePrice: boolean;
        canReturn: boolean;
        canVoidSale: boolean;
        canCashInOut: boolean;
        canViewHistory: boolean;
    };
};

export const Users: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
    const [users, setUsers] = React.useState<UserRow[]>([]);
    const [isLoading, setIsLoading] = React.useState(false);

    const [newName, setNewName] = React.useState('');
    const [newPin, setNewPin] = React.useState('');
    const [message, setMessage] = React.useState('');
    const [error, setError] = React.useState('');

    const [pinResetUser, setPinResetUser] = React.useState<UserRow | null>(null);
    const [pinResetValue, setPinResetValue] = React.useState('');
    const [permissionUser, setPermissionUser] = React.useState<UserRow | null>(null);
    const [permissionDraft, setPermissionDraft] = React.useState<UserRow['permissions'] | null>(null);

    const permissionLabels: Record<keyof NonNullable<UserRow['permissions']>, string> = {
        canDiscount: 'Aplicar descuentos',
        canChangePrice: 'Cambiar precios',
        canReturn: 'Hacer devoluciones',
        canVoidSale: 'Cancelar ventas',
        canCashInOut: 'Registrar entradas y retiros de caja',
        canViewHistory: 'Ver historial de ventas',
    };

    const loadUsers = React.useCallback(async () => {
        if (!(window as any).electronAPI?.listUsers) {
            return;
        }
        setIsLoading(true);
        try {
            const result = await (window as any).electronAPI.listUsers();
            setUsers(result ?? []);
        } finally {
            setIsLoading(false);
        }
    }, []);

    React.useEffect(() => {
        loadUsers();
    }, [loadUsers]);

    const showMessage = (text: string) => {
        setMessage(text);
        setError('');
        window.setTimeout(() => setMessage(''), 2200);
    };

    const showError = (text: string) => {
        setError(text);
        setMessage('');
    };

    const createCashier = async () => {
        try {
            await (window as any).electronAPI.createCashier({ name: newName, pin: newPin });
            setNewName('');
            setNewPin('');
            showMessage('Cajero creado correctamente.');
            await loadUsers();
        } catch (err: any) {
            showError(cleanIpcError(err, 'No se pudo crear el cajero.'));
        }
    };

    const toggleActive = async (user: UserRow) => {
        try {
            await (window as any).electronAPI.setUserActive({ userId: user.id, active: !user.active });
            showMessage(user.active ? 'Usuario desactivado.' : 'Usuario reactivado.');
            await loadUsers();
        } catch (err: any) {
            showError(cleanIpcError(err, 'No se pudo actualizar el usuario.'));
        }
    };

    const submitPinReset = async () => {
        if (!pinResetUser) return;
        try {
            await (window as any).electronAPI.resetUserPin({ userId: pinResetUser.id, newPin: pinResetValue });
            setPinResetUser(null);
            setPinResetValue('');
            showMessage('PIN actualizado correctamente.');
        } catch (err: any) {
            showError(cleanIpcError(err, 'No se pudo resetear PIN.'));
        }
    };

    const savePermissions = async () => {
        if (!permissionUser || !permissionDraft) return;
        try {
            await (window as any).electronAPI.updateUserPermissions({ userId: permissionUser.id, permissions: permissionDraft });
            setPermissionUser(null);
            setPermissionDraft(null);
            showMessage('Permisos actualizados.');
            await loadUsers();
        } catch (err: any) {
            showError(cleanIpcError(err, 'No se pudieron actualizar permisos.'));
        }
    };

    return (
        <div className={`${embedded ? 'w-full' : 'flex-1 bg-slate-50 p-6 md:p-8 overflow-y-auto w-full'}`}>
            {!embedded && (
            <header className="mb-8 flex items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-black text-slate-800 flex items-center gap-2">
                        <Users2 className="text-primary" /> Usuarios
                    </h1>
                    <p className="text-slate-500">Alta, baja y reseteo de PIN para cajeros.</p>
                </div>
                <button onClick={loadUsers} className="h-11 px-4 rounded-xl bg-white border border-slate-200 font-bold text-slate-600 flex items-center gap-2">
                    <RefreshCw size={16} /> Refrescar
                </button>
            </header>
            )}

            <div className="grid lg:grid-cols-[360px_1fr] gap-6">
                <section className="bg-white rounded-2xl border border-slate-100 p-5 shadow-sm">
                    <h2 className="text-xl font-black text-slate-800 mb-4 flex items-center gap-2">
                        <UserPlus size={18} className="text-primary" /> Nuevo cajero
                    </h2>
                    <div className="space-y-3">
                        <input
                            value={newName}
                            onChange={e => setNewName(e.target.value)}
                            placeholder="Nombre del cajero"
                            className="w-full h-11 rounded-xl border border-slate-200 px-3"
                        />
                        <input
                            value={newPin}
                            onChange={e => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="PIN (4-6 dígitos)"
                            className="w-full h-11 rounded-xl border border-slate-200 px-3"
                        />
                        <button onClick={createCashier} className="w-full h-11 rounded-xl bg-primary text-white font-bold">
                            Crear cajero
                        </button>
                    </div>

                    {message && <div className="mt-3 h-10 px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-sm flex items-center">{message}</div>}
                    {error && <div className="mt-3 h-10 px-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold text-sm flex items-center">{error}</div>}
                </section>

                <section className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 font-medium">
                                    <th className="p-4">Nombre</th>
                                    <th className="p-4">Rol</th>
                                    <th className="p-4">Estado</th>
                                    <th className="p-4">Creado</th>
                                    <th className="p-4 text-right">Acciones</th>
                                </tr>
                            </thead>
                            <tbody>
                                {users.map(user => (
                                    <tr key={user.id} className="border-b border-slate-50">
                                        <td className="p-4 font-bold text-slate-700">{user.name}</td>
                                        <td className="p-4">{user.role === 'OWNER' ? 'Dueño' : 'Cajero'}</td>
                                        <td className="p-4">
                                            <span className={`px-2 py-1 rounded-full text-xs font-bold ${user.active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                                                {user.active ? 'Activo' : 'Inactivo'}
                                            </span>
                                        </td>
                                        <td className="p-4 text-sm text-slate-500">{user.createdAt ? new Date(user.createdAt).toLocaleDateString() : '-'}</td>
                                        <td className="p-4 text-right">
                                            {user.role === 'CASHIER' && (
                                                <div className="inline-flex gap-2">
                                                    <button onClick={() => setPinResetUser(user)} className="h-9 px-3 rounded-lg bg-slate-100 text-slate-600 font-bold flex items-center gap-1">
                                                        <KeyRound size={14} /> PIN
                                                    </button>
                                                    <button onClick={() => { setPermissionUser(user); setPermissionDraft(user.permissions || null); }} className="h-9 px-3 rounded-lg bg-slate-100 text-slate-600 font-bold">
                                                        Permisos
                                                    </button>
                                                    <button onClick={() => toggleActive(user)} className="h-9 px-3 rounded-lg bg-slate-100 text-slate-600 font-bold">
                                                        {user.active ? 'Desactivar' : 'Activar'}
                                                    </button>
                                                </div>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                                {!users.length && (
                                    <tr>
                                        <td colSpan={5} className="p-8 text-center text-slate-500">
                                            {isLoading ? 'Cargando usuarios...' : 'No hay usuarios disponibles.'}
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>
            </div>

            {pinResetUser && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-sm p-5 shadow-xl">
                        <h3 className="text-xl font-black text-slate-800 mb-1">Resetear PIN</h3>
                        <p className="text-sm text-slate-500 mb-4">Usuario: {pinResetUser.name}</p>
                        <input
                            value={pinResetValue}
                            onChange={e => setPinResetValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="Nuevo PIN (4-6 dígitos)"
                            className="w-full h-11 rounded-xl border border-slate-200 px-3 mb-4"
                        />
                        <div className="flex gap-2">
                            <button onClick={() => setPinResetUser(null)} className="flex-1 h-11 rounded-xl bg-slate-100 text-slate-600 font-bold">Cancelar</button>
                            <button onClick={submitPinReset} className="flex-1 h-11 rounded-xl bg-primary text-white font-bold">Guardar</button>
                        </div>
                    </div>
                </div>
            )}

            {permissionUser && permissionDraft && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-xl p-5 shadow-xl">
                        <h3 className="text-xl font-black text-slate-800 mb-1">Permisos de {permissionUser.name}</h3>
                        <div className="grid md:grid-cols-2 gap-3 mt-4">
                            {Object.entries(permissionDraft).map(([key, val]) => (
                                <label key={key} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100">
                                    <span className="font-bold text-slate-700 text-sm">{permissionLabels[key as keyof typeof permissionLabels] || key}</span>
                                    <input type="checkbox" checked={!!val} onChange={e => setPermissionDraft(prev => ({ ...(prev as any), [key]: e.target.checked }))} />
                                </label>
                            ))}
                        </div>
                        <div className="flex gap-2 mt-4">
                            <button onClick={() => { setPermissionUser(null); setPermissionDraft(null); }} className="flex-1 h-11 rounded-xl bg-slate-100 text-slate-600 font-bold">Cancelar</button>
                            <button onClick={savePermissions} className="flex-1 h-11 rounded-xl bg-primary text-white font-bold">Guardar</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
