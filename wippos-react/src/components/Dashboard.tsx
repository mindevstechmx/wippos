import React from 'react';
import { TrendingUp, Package, DollarSign, ReceiptText } from 'lucide-react';

type DashboardStats = {
    todaySalesTotal: number;
    todayTransactions: number;
    totalProducts: number;
    lowStockItems: number;
};

type RecentSale = {
    id: string;
    folio: number;
    timestamp: string;
    total: number;
    status: string;
    cashierName?: string | null;
};

const timeAgo = (timestamp: string) => {
    const diffMinutes = Math.max(0, Math.floor((Date.now() - new Date(timestamp).getTime()) / 60000));
    if (diffMinutes < 1) return 'Hace un momento';
    if (diffMinutes < 60) return `Hace ${diffMinutes} min`;
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `Hace ${diffHours} h`;
    const diffDays = Math.floor(diffHours / 24);
    return `Hace ${diffDays} día${diffDays === 1 ? '' : 's'}`;
};

export const Dashboard: React.FC = () => {
    const [dashData, setDashData] = React.useState<DashboardStats | null>(null);
    const [recentSales, setRecentSales] = React.useState<RecentSale[]>([]);

    React.useEffect(() => {
        if (!(window as any).electronAPI) {
            return;
        }

        let cancelled = false;

        (window as any).electronAPI.getInventoryStatus?.().then((inventory: any) => {
            if (!cancelled) setDashData(inventory ?? null);
        }).catch(() => { if (!cancelled) setDashData(null); });

        (window as any).electronAPI.getSales?.({ page: 1, pageSize: 5 }).then((sales: any) => {
            if (!cancelled) setRecentSales((sales?.rows || []).filter((row: RecentSale) => row.status !== 'ANULADA'));
        }).catch(() => { if (!cancelled) setRecentSales([]); });

        return () => { cancelled = true; };
    }, []);

    const stats = dashData ? [
        { label: 'Ventas de hoy', value: `$${dashData.todaySalesTotal.toFixed(2)}`, icon: DollarSign, color: 'text-emerald-500', bg: 'bg-emerald-100' },
        { label: 'Transacciones', value: dashData.todayTransactions.toString(), icon: TrendingUp, color: 'text-blue-500', bg: 'bg-blue-100' },
        { label: 'Productos en catálogo', value: dashData.totalProducts.toString(), icon: Package, color: 'text-indigo-500', bg: 'bg-indigo-100' },
        { label: 'Productos con stock bajo', value: dashData.lowStockItems.toString(), icon: ReceiptText, color: 'text-rose-500', bg: 'bg-rose-100' },
    ] : [
        { label: 'Cargando...', value: '-', icon: DollarSign, color: 'text-slate-400', bg: 'bg-slate-100' },
    ];

    return (
        <div className="h-full w-full min-w-0 bg-slate-50 p-4 md:p-8 font-sans overflow-y-auto">
            <div className="w-full min-w-0 max-w-none">
                <header className="mb-8">
                    <h1 className="text-3xl font-black text-slate-800">Panel de Control</h1>
                    <p className="text-slate-500">Resumen de la sucursal</p>
                </header>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                    {stats.map((s, i) => (
                        <div key={i} className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 flex items-center gap-4 min-w-0">
                            <div className={`p-4 rounded-xl ${s.bg}`}>
                                <s.icon className={`w-8 h-8 ${s.color}`} />
                            </div>
                            <div className="min-w-0">
                                <p className="text-sm font-medium text-slate-500">{s.label}</p>
                                <h3 className="text-2xl font-bold text-slate-800 truncate">{s.value}</h3>
                            </div>
                        </div>
                    ))}
                </div>

                <div className="mt-8 bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
                    <h2 className="text-xl font-bold text-slate-800 mb-4">Actividad reciente</h2>
                    <div className="space-y-4">
                        {recentSales.length > 0 ? recentSales.map((sale) => (
                            <div key={sale.id} className="flex justify-between items-center gap-4 py-3 border-b border-slate-50 last:border-0">
                                <div className="min-w-0">
                                    <p className="font-medium text-slate-700 truncate">Ticket #{sale.folio}</p>
                                    <p className="text-sm text-slate-400 truncate">
                                        {timeAgo(sale.timestamp)}
                                        {sale.cashierName ? ` · ${sale.cashierName}` : ''}
                                    </p>
                                </div>
                                <span className="font-bold text-emerald-600 whitespace-nowrap">${Number(sale.total || 0).toFixed(2)}</span>
                            </div>
                        )) : (
                            <div className="py-6 text-slate-500">
                                No hay tickets recientes. Si acabas de hacer la configuración inicial, la base quedó limpia correctamente.
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
