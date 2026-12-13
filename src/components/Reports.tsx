import React, { useEffect, useMemo, useState } from 'react';
import { DollarSign, FileText, Package, TrendingUp, Wallet } from 'lucide-react';

type ReportTab = 'cuts' | 'sales';
type RangePreset = 'today' | 'week' | 'month' | 'custom';

const paymentMethodLabel = (method: string) => {
    switch ((method || '').toUpperCase()) {
        case 'CASH':
            return 'Efectivo';
        case 'CARD':
            return 'Tarjeta';
        case 'TRANSFER':
            return 'Transferencia';
        case 'CREDIT':
            return 'Crédito';
        default:
            return method || 'Sin definir';
    }
};

const currencyFormatter = new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const formatCurrency = (value: number) => currencyFormatter.format(Number(value || 0));
const formatDate = (value: string) => value ? new Date(`${value}T12:00:00`).toLocaleDateString('es-MX') : '-';

const toInputDate = (value: Date) => {
    const year = value.getFullYear();
    const month = `${value.getMonth() + 1}`.padStart(2, '0');
    const day = `${value.getDate()}`.padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const getPresetDates = (preset: Exclude<RangePreset, 'custom'>) => {
    const now = new Date();
    const start = new Date(now);
    const end = new Date(now);

    if (preset === 'today') {
        return { from: toInputDate(start), to: toInputDate(end) };
    }

    if (preset === 'week') {
        const day = start.getDay();
        const diff = day === 0 ? 6 : day - 1;
        start.setDate(start.getDate() - diff);
        return { from: toInputDate(start), to: toInputDate(end) };
    }

    start.setDate(1);
    return { from: toInputDate(start), to: toInputDate(end) };
};

export const Reports: React.FC = () => {
    const [activeTab, setActiveTab] = useState<ReportTab>('cuts');
    const [rangePreset, setRangePreset] = useState<RangePreset>('today');
    const initialDates = useMemo(() => getPresetDates('today'), []);
    const [dateFrom, setDateFrom] = useState(initialDates.from);
    const [dateTo, setDateTo] = useState(initialDates.to);
    const [reportData, setReportData] = useState<any>(null);

    const loadReport = async (nextFrom = dateFrom, nextTo = dateTo) => {
        if (!(window as any).electronAPI) return;
        const filters = { dateFrom: nextFrom || undefined, dateTo: nextTo || undefined };
        const [utility, operational] = await Promise.all([
            (window as any).electronAPI.getUtilityReport(filters),
            (window as any).electronAPI.getOperationalReport(filters),
        ]);
        setReportData({ ...utility, operational });
    };

    useEffect(() => {
        loadReport(initialDates.from, initialDates.to);
    }, []);

    const applyPreset = (preset: Exclude<RangePreset, 'custom'>) => {
        const next = getPresetDates(preset);
        setRangePreset(preset);
        setDateFrom(next.from);
        setDateTo(next.to);
        loadReport(next.from, next.to);
    };

    if (!reportData) {
        return <div className="p-8 flex items-center justify-center text-slate-500">Cargando reportes...</div>;
    }

    const { totalIncomes, operational } = reportData;
    const cashSummary = operational?.cashSummary || { cashIn: 0, cashOut: 0 };
    const returnsRows = operational?.returnsByReason || [];
    const salesMethodRows = operational?.salesByMethod || [];
    const topSellingProducts = operational?.topProducts || [];
    const returnsTotal = returnsRows.reduce((sum: number, row: any) => sum + Number(row.total || row._sum?.totalReturned || 0), 0);
    const totalTransactions = salesMethodRows.reduce((sum: number, row: any) => sum + Number(row.count || row._count?._all || 0), 0);
    const netCashFlow = Number(totalIncomes || 0) + Number(cashSummary.cashIn || 0) - Number(cashSummary.cashOut || 0) - Number(returnsTotal || 0);
    const productTopName = topSellingProducts[0]?.name || 'Sin ventas';

    const exportReportPdf = async () => {
        const html = `
            <html>
            <head>
                <meta charset="utf-8" />
                <title>Reporte</title>
                <style>
                    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; padding: 32px; }
                    h1 { font-size: 24px; margin: 0 0 8px; }
                    h2 { font-size: 16px; margin: 28px 0 10px; }
                    p { margin: 0 0 6px; color: #475569; }
                    .meta { margin-bottom: 18px; }
                    .list { border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
                    .row { display: flex; justify-content: space-between; gap: 16px; padding: 10px 14px; border-bottom: 1px solid #e2e8f0; }
                    .row:last-child { border-bottom: 0; }
                    .label { color: #475569; }
                    .value { font-weight: 700; }
                    .section { margin-bottom: 20px; }
                </style>
            </head>
            <body>
                <h1>Reporte ${activeTab === 'cuts' ? 'de corte' : 'de ventas'}</h1>
                <div class="meta">
                    <p>Periodo: ${formatDate(dateFrom)} al ${formatDate(dateTo)}</p>
                </div>

                <div class="section">
                    <h2>Resumen</h2>
                    <div class="list">
                        <div class="row"><span class="label">Corte del periodo</span><span class="value">${formatCurrency(netCashFlow)}</span></div>
                        <div class="row"><span class="label">Ventas del periodo</span><span class="value">${formatCurrency(totalIncomes)}</span></div>
                        <div class="row"><span class="label">Devoluciones</span><span class="value">${formatCurrency(returnsTotal)}</span></div>
                        <div class="row"><span class="label">Entradas de caja</span><span class="value">${formatCurrency(cashSummary.cashIn)}</span></div>
                        <div class="row"><span class="label">Retiros de caja</span><span class="value">${formatCurrency(cashSummary.cashOut)}</span></div>
                    </div>
                </div>

                <div class="section">
                    <h2>Ventas por método</h2>
                    <div class="list">
                        ${salesMethodRows.length
                            ? salesMethodRows.map((row: any) => `<div class="row"><span class="label">${paymentMethodLabel(row.paymentMethod)}</span><span class="value">${formatCurrency(Number(row.total || row._sum?.total || 0))}</span></div>`).join('')
                            : '<div class="row"><span class="label">Sin datos</span><span class="value">-</span></div>'}
                    </div>
                </div>

                <div class="section">
                    <h2>Productos más vendidos</h2>
                    <div class="list">
                        ${topSellingProducts.length
                            ? topSellingProducts.slice(0, 20).map((row: any) => `<div class="row"><span class="label">${row.name}</span><span class="value">${formatCurrency(Number(row.total || 0))}</span></div>`).join('')
                            : '<div class="row"><span class="label">Sin ventas</span><span class="value">-</span></div>'}
                    </div>
                </div>
            </body>
            </html>
        `;

        await (window as any).electronAPI.exportReportPdf?.({
            html,
            fileName: `reporte-${dateFrom || 'inicio'}-${dateTo || 'fin'}.pdf`,
        });
    };

    const tabs: Array<{ id: ReportTab; label: string }> = [
        { id: 'cuts', label: 'Corte' },
        { id: 'sales', label: 'Ventas' },
    ];

    return (
        <div className="flex-1 bg-slate-50 p-6 md:p-8 overflow-y-auto w-full">
            <header className="mb-8">
                <h1 className="text-3xl font-black text-slate-800">Reportes</h1>
                <p className="text-slate-500">Consulta cortes y ventas del negocio.</p>

                <div className="mt-4 bg-white rounded-2xl shadow-sm border border-slate-100 p-3">
                    <div className="flex gap-2 overflow-x-auto">
                        {tabs.map(tab => (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id)}
                                className={`h-11 px-4 rounded-xl font-bold whitespace-nowrap transition-colors ${
                                    activeTab === tab.id
                                        ? 'bg-primary text-white'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="mt-4">
                    <div className="flex flex-nowrap items-center gap-3 overflow-x-auto">
                        <input
                            type="date"
                            value={dateFrom}
                            onChange={e => {
                                setRangePreset('custom');
                                setDateFrom(e.target.value);
                            }}
                            className="h-11 min-w-[210px] rounded-xl border border-slate-200 px-3 bg-white"
                        />
                        <input
                            type="date"
                            value={dateTo}
                            onChange={e => {
                                setRangePreset('custom');
                                setDateTo(e.target.value);
                            }}
                            className="h-11 min-w-[210px] rounded-xl border border-slate-200 px-3 bg-white"
                        />
                        <button onClick={() => loadReport()} className="h-11 px-5 rounded-xl bg-primary text-white font-bold whitespace-nowrap">Filtrar</button>
                        <div className="flex flex-nowrap gap-2">
                            <button onClick={() => applyPreset('today')} className={`h-10 px-4 rounded-xl font-bold ${rangePreset === 'today' ? 'bg-primary text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>Hoy</button>
                            <button onClick={() => applyPreset('week')} className={`h-10 px-4 rounded-xl font-bold ${rangePreset === 'week' ? 'bg-primary text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>Esta semana</button>
                            <button onClick={() => applyPreset('month')} className={`h-10 px-4 rounded-xl font-bold ${rangePreset === 'month' ? 'bg-primary text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>Este mes</button>
                        </div>
                        <button onClick={exportReportPdf} className="h-11 px-5 rounded-xl bg-slate-100 text-slate-700 font-bold flex items-center justify-center gap-2 whitespace-nowrap">
                            <FileText size={16} /> Exportar PDF
                        </button>
                    </div>
                </div>
            </header>

            {activeTab === 'cuts' && (
                <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                        <div className="bg-primary text-white p-6 rounded-[24px] shadow-md flex items-center gap-4 relative overflow-hidden">
                            <div className="absolute -right-4 -top-4 opacity-10">
                                <DollarSign size={100} />
                            </div>
                            <div className="h-14 w-14 rounded-2xl bg-white/20 flex items-center justify-center text-white backdrop-blur-sm relative z-10">
                                <DollarSign size={28} />
                            </div>
                            <div className="relative z-10">
                                <p className="text-sm font-bold text-white/80">Corte del periodo</p>
                                <h3 className="text-3xl font-black">{formatCurrency(netCashFlow)}</h3>
                            </div>
                        </div>

                        <div className="bg-white p-6 rounded-[24px] shadow-sm border border-slate-100 flex items-center gap-4">
                            <div className="h-14 w-14 rounded-2xl bg-emerald-100 flex items-center justify-center text-emerald-600">
                                <TrendingUp size={28} />
                            </div>
                            <div>
                                <p className="text-sm font-bold text-slate-400">Ventas del periodo</p>
                                <h3 className="text-2xl font-black text-slate-800">{formatCurrency(totalIncomes)}</h3>
                                <p className="text-xs text-slate-400">{totalTransactions} transacciones</p>
                            </div>
                        </div>

                        <div className="bg-white p-6 rounded-[24px] shadow-sm border border-slate-100 flex items-center gap-4">
                            <div className="h-14 w-14 rounded-2xl bg-amber-100 flex items-center justify-center text-amber-600">
                                <Wallet size={28} />
                            </div>
                            <div>
                                <p className="text-sm font-bold text-slate-400">Salidas del periodo</p>
                                <h3 className="text-2xl font-black text-slate-800">{formatCurrency(Number(cashSummary.cashOut || 0) + Number(returnsTotal || 0))}</h3>
                                <p className="text-xs text-slate-400">Retiros + devoluciones</p>
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr] gap-6">
                        <div className="bg-white p-6 rounded-[24px] shadow-sm border border-slate-100">
                            <h2 className="text-xl font-black text-slate-800 mb-4">Resumen del corte</h2>
                            <div className="space-y-3">
                                <div className="flex justify-between text-sm"><span className="text-slate-500">Ventas</span><strong>{formatCurrency(totalIncomes)}</strong></div>
                                <div className="flex justify-between text-sm"><span className="text-slate-500">Devoluciones</span><strong>{formatCurrency(returnsTotal)}</strong></div>
                                <div className="flex justify-between text-sm"><span className="text-slate-500">Entradas de caja</span><strong>{formatCurrency(cashSummary.cashIn)}</strong></div>
                                <div className="flex justify-between text-sm"><span className="text-slate-500">Retiros de caja</span><strong>{formatCurrency(cashSummary.cashOut)}</strong></div>
                                <div className="pt-3 mt-3 border-t border-slate-100 flex justify-between text-base"><span className="font-bold text-slate-700">Neto esperado</span><strong className="text-primary">{formatCurrency(netCashFlow)}</strong></div>
                            </div>
                        </div>

                        <div className="bg-white p-6 rounded-[24px] shadow-sm border border-slate-100">
                            <h2 className="text-xl font-black text-slate-800 mb-4">Ventas por método</h2>
                            <div className="space-y-3">
                                {salesMethodRows.map((row: any) => (
                                    <div key={row.paymentMethod} className="flex justify-between text-sm">
                                        <span className="text-slate-600">{paymentMethodLabel(row.paymentMethod)}</span>
                                        <strong>{formatCurrency(Number(row.total || row._sum?.total || 0))}</strong>
                                    </div>
                                ))}
                                {salesMethodRows.length === 0 && <div className="text-sm text-slate-400">Sin ventas en el rango seleccionado.</div>}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {activeTab === 'sales' && (
                <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
                        <div className="bg-white p-6 rounded-[24px] shadow-sm border border-slate-100">
                            <p className="text-sm font-bold text-slate-400">Ventas registradas</p>
                            <h3 className="text-3xl font-black text-slate-800">{totalTransactions}</h3>
                        </div>
                        <div className="bg-white p-6 rounded-[24px] shadow-sm border border-slate-100">
                            <p className="text-sm font-bold text-slate-400">Total vendido</p>
                            <h3 className="text-3xl font-black text-slate-800">{formatCurrency(totalIncomes)}</h3>
                        </div>
                        <div className="bg-white p-6 rounded-[24px] shadow-sm border border-slate-100">
                            <p className="text-sm font-bold text-slate-400">Total devuelto</p>
                            <h3 className="text-3xl font-black text-slate-800">{formatCurrency(returnsTotal)}</h3>
                        </div>
                        <div className="bg-white p-6 rounded-[24px] shadow-sm border border-slate-100">
                            <p className="text-sm font-bold text-slate-400">Producto top</p>
                            <h3 className="text-xl font-black text-slate-800">{productTopName}</h3>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        <div className="bg-white p-6 rounded-[24px] shadow-sm border border-slate-100">
                            <h2 className="text-xl font-black text-slate-800 mb-4">Ventas por método</h2>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left">
                                    <thead>
                                        <tr className="text-slate-400 text-sm border-b border-slate-100">
                                            <th className="pb-3">Método</th>
                                            <th className="pb-3 text-right">Operaciones</th>
                                            <th className="pb-3 text-right">Importe</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {salesMethodRows.map((row: any) => (
                                            <tr key={row.paymentMethod} className="border-b last:border-0 border-slate-50">
                                                <td className="py-3 font-medium text-slate-700">{paymentMethodLabel(row.paymentMethod)}</td>
                                                <td className="py-3 text-right text-slate-500">{row.count || row._count?._all || 0}</td>
                                                <td className="py-3 text-right font-bold text-slate-800">{formatCurrency(Number(row.total || row._sum?.total || 0))}</td>
                                            </tr>
                                        ))}
                                        {salesMethodRows.length === 0 && (
                                            <tr><td colSpan={3} className="text-center py-4 text-slate-400">Sin ventas en el rango seleccionado</td></tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div className="bg-white p-6 rounded-[24px] shadow-sm border border-slate-100">
                            <h2 className="text-xl font-black text-slate-800 mb-4 flex items-center gap-2">
                                <Package className="text-primary" /> Productos más vendidos
                            </h2>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left">
                                    <thead>
                                        <tr className="text-slate-400 text-sm border-b border-slate-100">
                                            <th className="pb-3">Producto</th>
                                            <th className="pb-3 text-right">Cantidad</th>
                                            <th className="pb-3 text-right">Venta total</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {topSellingProducts.map((product: any, index: number) => (
                                            <tr key={`${product.name}-${index}`} className="border-b last:border-0 border-slate-50">
                                                <td className="py-3 font-medium text-slate-700">{product.name}</td>
                                                <td className="py-3 text-right text-slate-500">{product.qty || product.quantity || 0}</td>
                                                <td className="py-3 text-right font-bold text-slate-800">{formatCurrency(product.total)}</td>
                                            </tr>
                                        ))}
                                        {topSellingProducts.length === 0 && (
                                            <tr><td colSpan={3} className="text-center py-4 text-slate-400">Sin ventas registradas</td></tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
