import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { CompleteInstallationPayload, InstallationStatus } from '@/types/installation';
import { cleanIpcError } from '@/utils/ipcError';

type Props = {
    onCompleted: (status: InstallationStatus) => void;
};

const INITIAL_FORM: CompleteInstallationPayload = {
    businessName: '',
    branchName: '',
    ownerName: '',
    ownerPin: '',
    cashierName: '',
    cashierPin: '',
};

export const SetupWizard: React.FC<Props> = ({ onCompleted }) => {
    const [form, setForm] = React.useState(INITIAL_FORM);
    const [isSubmitting, setIsSubmitting] = React.useState(false);
    const [error, setError] = React.useState('');

    const updateField = <K extends keyof CompleteInstallationPayload>(key: K, value: CompleteInstallationPayload[K]) => {
        setForm((prev) => ({ ...prev, [key]: value }));
    };

    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setError('');

        const formData = new FormData(e.currentTarget);
        const payload: CompleteInstallationPayload = {
            businessName: String(formData.get('businessName') || '').trim(),
            branchName: String(formData.get('branchName') || '').trim(),
            ownerName: String(formData.get('ownerName') || '').trim(),
            ownerPin: String(formData.get('ownerPin') || '').trim(),
            cashierName: String(formData.get('cashierName') || '').trim(),
            cashierPin: String(formData.get('cashierPin') || '').trim(),
        };

        setForm(payload);

        if (!payload.businessName || !payload.branchName || !payload.ownerName || !payload.cashierName) {
            setError('Completa los nombres del negocio, sucursal, dueño y cajero.');
            return;
        }
        if (!/^\d{4,6}$/.test(payload.ownerPin) || !/^\d{4,6}$/.test(payload.cashierPin)) {
            setError('Los PIN deben tener entre 4 y 6 dígitos.');
            return;
        }

        setIsSubmitting(true);
        try {
            const status = await (window as any).electronAPI.completeInstallation(payload);
            onCompleted(status);
        } catch (err: any) {
            setError(cleanIpcError(err, 'No se pudo completar la instalación inicial.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
            <div className="w-full max-w-3xl bg-white rounded-3xl shadow-xl border border-slate-100 p-6 md:p-8">
                <div className="mb-8">
                    <div className="h-14 w-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4">
                        <ShieldCheck size={30} />
                    </div>
                    <h1 className="text-3xl font-black text-slate-800">Configuración inicial</h1>
                    <p className="text-slate-500 mt-2">Define el negocio y crea las primeras credenciales para empezar a operar.</p>
                </div>

                <form onSubmit={handleSubmit} className="grid gap-6">
                    <section className="grid md:grid-cols-2 gap-4">
                        <div>
                            <label className="text-sm font-bold text-slate-500 mb-2 block">Nombre del negocio</label>
                            <input
                                name="businessName"
                                value={form.businessName}
                                onChange={(e) => updateField('businessName', e.target.value)}
                                autoComplete="organization"
                                className="w-full h-12 rounded-xl border border-slate-200 px-3"
                                placeholder="Zapatería Centro"
                            />
                        </div>
                        <div>
                            <label className="text-sm font-bold text-slate-500 mb-2 block">Nombre de la sucursal</label>
                            <input
                                name="branchName"
                                value={form.branchName}
                                onChange={(e) => updateField('branchName', e.target.value)}
                                autoComplete="organization-title"
                                className="w-full h-12 rounded-xl border border-slate-200 px-3"
                                placeholder="Sucursal Centro"
                            />
                        </div>
                    </section>

                    <section className="grid md:grid-cols-2 gap-4">
                        <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                            <h2 className="font-black text-slate-800 mb-3">Dueño</h2>
                            <div className="space-y-3">
                                <div>
                                    <label className="text-sm font-bold text-slate-500 mb-2 block">Nombre</label>
                                    <input
                                        name="ownerName"
                                        value={form.ownerName}
                                        onChange={(e) => updateField('ownerName', e.target.value)}
                                        autoComplete="name"
                                        className="w-full h-12 rounded-xl border border-slate-200 px-3 bg-white"
                                        placeholder="Juan Pérez"
                                    />
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-500 mb-2 block">PIN</label>
                                    <input
                                        name="ownerPin"
                                        type="password"
                                        inputMode="numeric"
                                        maxLength={6}
                                        value={form.ownerPin}
                                        onChange={(e) => updateField('ownerPin', e.target.value.replace(/\D/g, ''))}
                                        autoComplete="new-password"
                                        className="w-full h-12 rounded-xl border border-slate-200 px-3 bg-white"
                                        placeholder="1234"
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                            <h2 className="font-black text-slate-800 mb-3">Primer cajero</h2>
                            <div className="space-y-3">
                                <div>
                                    <label className="text-sm font-bold text-slate-500 mb-2 block">Nombre</label>
                                    <input
                                        name="cashierName"
                                        value={form.cashierName}
                                        onChange={(e) => updateField('cashierName', e.target.value)}
                                        autoComplete="off"
                                        className="w-full h-12 rounded-xl border border-slate-200 px-3 bg-white"
                                        placeholder="María"
                                    />
                                </div>
                                <div>
                                    <label className="text-sm font-bold text-slate-500 mb-2 block">PIN</label>
                                    <input
                                        name="cashierPin"
                                        type="password"
                                        inputMode="numeric"
                                        maxLength={6}
                                        value={form.cashierPin}
                                        onChange={(e) => updateField('cashierPin', e.target.value.replace(/\D/g, ''))}
                                        autoComplete="new-password"
                                        className="w-full h-12 rounded-xl border border-slate-200 px-3 bg-white"
                                        placeholder="1111"
                                    />
                                </div>
                            </div>
                        </div>
                    </section>

                    {error && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-600 px-4 py-3 font-bold text-sm">{error}</div>}

                    <div className="flex justify-end">
                        <button
                            type="submit"
                            disabled={isSubmitting}
                            className="h-12 px-6 rounded-xl bg-primary text-white font-black disabled:opacity-60"
                        >
                            {isSubmitting ? 'Configurando...' : 'Finalizar instalación'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
