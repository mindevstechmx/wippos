import React from 'react';
import { CheckCircle2, AlertTriangle, RefreshCcw } from 'lucide-react';
import { SystemRequirementsStatus } from '@/types/installation';
import { cleanIpcError } from '@/utils/ipcError';

type Props = {
    onContinue: () => void;
};

export const SystemRequirementsWizard: React.FC<Props> = ({ onContinue }) => {
    const [status, setStatus] = React.useState<SystemRequirementsStatus | null>(null);
    const [isLoading, setIsLoading] = React.useState(true);
    const [error, setError] = React.useState('');

    const load = React.useCallback(async () => {
        setIsLoading(true);
        setError('');
        try {
            if (!(window as any).electronAPI?.getSystemRequirementsStatus) {
                setStatus({
                    ok: true,
                    platform: 'unknown',
                    arch: 'unknown',
                    appVersion: 'dev',
                    checks: [],
                });
                return;
            }
            const result = await (window as any).electronAPI.getSystemRequirementsStatus();
            setStatus(result);
        } catch (err: any) {
            setError(cleanIpcError(err, 'No se pudieron validar los requisitos del sistema.'));
        } finally {
            setIsLoading(false);
        }
    }, []);

    React.useEffect(() => {
        load();
    }, [load]);

    return (
        <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
            <div className="w-full max-w-3xl bg-white rounded-3xl shadow-xl border border-slate-100 p-6 md:p-8">
                <div className="mb-8">
                    <h1 className="text-3xl font-black text-slate-800">Requisitos del sistema</h1>
                    <p className="text-slate-500 mt-2">Verificamos el entorno local antes de crear la instalación inicial.</p>
                </div>

                {isLoading ? (
                    <div className="py-10 text-slate-500 font-semibold">Validando entorno...</div>
                ) : (
                    <div className="space-y-4">
                        {status && (
                            <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4 text-sm text-slate-600">
                                Plataforma: <span className="font-bold">{status.platform}</span> · Arquitectura: <span className="font-bold">{status.arch}</span> · Versión app: <span className="font-bold">{status.appVersion}</span>
                            </div>
                        )}

                        <div className="space-y-3">
                            {(status?.checks || []).map((check) => (
                                <div key={check.id} className="flex items-start justify-between gap-4 rounded-2xl border border-slate-100 bg-slate-50 p-4">
                                    <div>
                                        <div className="font-bold text-slate-800">{check.label}</div>
                                        <div className="text-sm text-slate-500 mt-1">{check.detail}</div>
                                    </div>
                                    {check.ok ? (
                                        <CheckCircle2 className="text-emerald-600 shrink-0" size={22} />
                                    ) : (
                                        <AlertTriangle className="text-amber-600 shrink-0" size={22} />
                                    )}
                                </div>
                            ))}
                        </div>

                        {error && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-600 px-4 py-3 font-bold text-sm">{error}</div>}

                        {status && !status.ok && (
                            <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-700 px-4 py-3 font-semibold text-sm">
                                Corrige los requisitos marcados antes de continuar con la instalación.
                            </div>
                        )}

                        <div className="flex justify-between gap-3 pt-2">
                            <button onClick={load} className="h-11 px-4 rounded-xl bg-slate-100 text-slate-700 font-bold flex items-center gap-2">
                                <RefreshCcw size={16} /> Revalidar
                            </button>
                            <button
                                onClick={onContinue}
                                disabled={!status?.ok}
                                className="h-11 px-5 rounded-xl bg-primary text-white font-black disabled:opacity-50"
                            >
                                Continuar
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
