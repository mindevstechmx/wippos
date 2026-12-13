import React from 'react';
import { LockKeyhole } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { cleanIpcError } from '@/utils/ipcError';

export const LoginScreen: React.FC = () => {
    const { activeUsers, login, refreshActiveUsers } = useAuth();
    const [selectedUserId, setSelectedUserId] = React.useState('');
    const [pin, setPin] = React.useState('');
    const [error, setError] = React.useState('');
    const [isSubmitting, setIsSubmitting] = React.useState(false);

    const roleLabel = (role: string) => role === 'OWNER' ? 'Dueño' : 'Cajero';

    React.useEffect(() => {
        if (activeUsers.length && !selectedUserId) {
            setSelectedUserId(activeUsers[0].id);
        }
    }, [activeUsers, selectedUserId]);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedUserId) {
            setError('Selecciona un usuario.');
            return;
        }
        if (!/^\d{4,6}$/.test(pin)) {
            setError('El PIN debe tener entre 4 y 6 dígitos.');
            return;
        }
        setIsSubmitting(true);
        setError('');
        try {
            await login(selectedUserId, pin);
            setPin('');
        } catch (err: any) {
            setError(cleanIpcError(err, 'No se pudo iniciar sesión.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-slate-100 p-6">
                <div className="mb-6 text-center">
                    <div className="mx-auto h-14 w-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-3">
                        <LockKeyhole size={28} />
                    </div>
                    <h1 className="text-3xl font-black text-slate-800">Ingreso a Caja</h1>
                    <p className="text-slate-500 text-sm mt-1">Selecciona usuario y captura PIN.</p>
                </div>

                <form onSubmit={submit} className="space-y-4">
                    <div>
                        <label className="text-sm font-bold text-slate-500 mb-2 block">Usuario</label>
                        <select
                            value={selectedUserId}
                            onChange={e => setSelectedUserId(e.target.value)}
                            className="w-full h-12 rounded-xl border border-slate-200 px-3"
                        >
                            {!activeUsers.length && <option value="">Sin usuarios disponibles</option>}
                            {activeUsers.map(user => (
                                <option key={user.id} value={user.id}>{user.name} ({roleLabel(user.role)})</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="text-sm font-bold text-slate-500 mb-2 block">PIN</label>
                        <input
                            type="password"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={6}
                            value={pin}
                            onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
                            className="w-full h-12 rounded-xl border border-slate-200 px-3 text-center text-xl font-black tracking-[0.25em]"
                            placeholder="••••"
                            autoFocus
                        />
                    </div>

                    {error && <div className="h-11 px-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 font-bold text-sm flex items-center">{error}</div>}

                    <button
                        type="submit"
                        disabled={isSubmitting || !activeUsers.length}
                        className="w-full h-12 rounded-xl bg-primary text-white font-black disabled:opacity-60"
                    >
                        {isSubmitting ? 'Validando...' : 'Ingresar'}
                    </button>
                </form>

                <button
                    onClick={refreshActiveUsers}
                    className="w-full mt-3 h-10 rounded-xl bg-slate-100 text-slate-600 font-bold"
                >
                    Recargar usuarios
                </button>
            </div>
        </div>
    );
};
