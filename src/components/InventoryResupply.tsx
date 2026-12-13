import React, { useState, useRef, useEffect } from 'react';
import { Search, Save, PackagePlus, Clock } from 'lucide-react';
import { useNumericHotkeys } from '@/hooks/useNumericHotkeys';

export const InventoryResupply: React.FC = () => {
    const [searchTerm, setSearchTerm] = useState('');
    const [products, setProducts] = useState<any[]>([]);
    const [selectedProduct, setSelectedProduct] = useState<any>(null);
    const [addQuantity, setAddQuantity] = useState('');
    const [movements, setMovements] = useState<any[]>([]);
    const [movementType, setMovementType] = useState<'RESTOCK' | 'ADJUSTMENT_OUT'>('RESTOCK');
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [activeNumpadKey, setActiveNumpadKey] = useState<string | null>(null);
    const [isDisplayActive, setIsDisplayActive] = useState(false);

    const searchTimeout = useRef<number | null>(null);
    const keyFeedbackTimeout = useRef<number | null>(null);

    const triggerKeyFeedback = (key: string) => {
        setActiveNumpadKey(key);
        setIsDisplayActive(true);
        if (keyFeedbackTimeout.current) {
            clearTimeout(keyFeedbackTimeout.current);
        }
        keyFeedbackTimeout.current = window.setTimeout(() => {
            setActiveNumpadKey(null);
            setIsDisplayActive(false);
        }, 140);
    };

    useEffect(() => () => {
        if (keyFeedbackTimeout.current) {
            clearTimeout(keyFeedbackTimeout.current);
        }
    }, []);

    const fetchMovements = async () => {
        if ((window as any).electronAPI && (window as any).electronAPI.getInventoryMovements) {
            const result = await (window as any).electronAPI.getInventoryMovements(5);
            setMovements(result);
        }
    };

    useEffect(() => {
        fetchMovements();
    }, []);

    const fetchProducts = async (query?: string) => {
        if ((window as any).electronAPI) {
            const result = await (window as any).electronAPI.getProducts(query);
            setProducts(result);
        }
    };

    const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;
        setSearchTerm(val);

        if (searchTimeout.current) clearTimeout(searchTimeout.current);
        searchTimeout.current = window.setTimeout(() => {
            fetchProducts(val);
        }, 300);
    };

    const handleSaveMovement = async () => {
        if (!selectedProduct || !addQuantity) return;
        const qty = parseFloat(addQuantity);

        if (qty <= 0) {
            setError('La cantidad debe ser mayor a 0');
            setMessage('');
            return;
        }

        if ((window as any).electronAPI) {
            await (window as any).electronAPI.addInventoryMovement({
                productId: selectedProduct.id,
                quantity: qty,
                reason: movementType === 'RESTOCK' ? 'Resurtido manual' : 'Ajuste de salida',
                movementType,
                unit: selectedProduct.saleUnit || 'PIECES',
            });
            setMessage(`Inventario de ${selectedProduct.name} actualizado.`);
            setError('');
            window.setTimeout(() => setMessage(''), 2000);
            setSelectedProduct(null);
            setAddQuantity('');
            setSearchTerm('');
            setProducts([]);
            fetchMovements();
        }
    };

    useNumericHotkeys({
        enabled: !!selectedProduct,
        onAppendDigit: (digit) => {
            triggerKeyFeedback(digit);
            setAddQuantity(prev => `${prev}${digit}`);
        },
        onDecimal: () => {
            triggerKeyFeedback('.');
            setAddQuantity(prev => {
                if (!prev) return '0.';
                if (prev.includes('.')) return prev;
                return `${prev}.`;
            });
        },
        onClear: () => {
            triggerKeyFeedback('C');
            setAddQuantity('');
        },
        onBackspace: () => {
            triggerKeyFeedback('C');
            setAddQuantity(prev => prev.slice(0, -1));
        },
        onEnter: () => {
            setIsDisplayActive(true);
            handleSaveMovement();
            if (keyFeedbackTimeout.current) {
                clearTimeout(keyFeedbackTimeout.current);
            }
            keyFeedbackTimeout.current = window.setTimeout(() => setIsDisplayActive(false), 140);
        },
    });

    // Numpad generator for quick touch entry
    const renderNumpad = () => {
        const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', 'C'];
        return (
            <div className="grid grid-cols-3 gap-3 mt-4">
                {keys.map(k => (
                    <button
                        key={k}
                        onClick={() => {
                            triggerKeyFeedback(k);
                            if (k === 'C') {
                                setAddQuantity('');
                                return;
                            }
                            if (k === '.') {
                                setAddQuantity(prev => {
                                    if (!prev) return '0.';
                                    if (prev.includes('.')) return prev;
                                    return `${prev}.`;
                                });
                                return;
                            }
                            setAddQuantity(prev => prev + k);
                        }}
                        className={`h-[70px] rounded-2xl text-2xl font-black transition-all shadow-sm ${
                            activeNumpadKey === k
                                ? 'bg-primary text-white scale-[0.98] shadow-lg shadow-primary/20'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 active:bg-slate-300'
                        }`}
                    >
                        {k}
                    </button>
                ))}
            </div>
        );
    };

    return (
        <div className="flex-1 bg-slate-50 p-6 md:p-8 overflow-y-auto w-full">
            <header className="mb-8">
                <h1 className="text-3xl font-black text-slate-800">Entrada de Mercancía</h1>
                <p className="text-slate-500">Resurtido o Ajuste de Inventario</p>
            </header>

            <div className="grid lg:grid-cols-2 gap-8">

                {/* Left Side: Product Selection */}
                <div className="flex flex-col gap-6">
                    <div className="bg-white p-6 rounded-[32px] shadow-sm border border-slate-100">
                        <h2 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                            <Search className="text-primary" /> Paso 1: Busca el Producto
                        </h2>
                        <input
                            className="w-full h-[60px] px-6 text-lg rounded-2xl bg-slate-50 border-0 focus:ring-4 focus:ring-primary/20 outline-none transition-all mb-4"
                            placeholder="Escanea SKU o escribe nombre..."
                            value={searchTerm}
                            onChange={handleSearch}
                            autoFocus
                        />

                        {products.length > 0 && (
                            <div className="max-h-[300px] overflow-y-auto flex flex-col gap-2 pr-2">
                                {products.map(p => (
                                    <button
                                        key={p.id}
                                        onClick={() => { setSelectedProduct(p); setProducts([]); setSearchTerm(p.name); }}
                                        className={`text-left p-4 rounded-2xl transition-all border ${selectedProduct?.id === p.id ? 'bg-primary/10 border-primary shadow-sm' : 'bg-slate-50 border-slate-100 hover:bg-slate-100'}`}
                                    >
                                        <div className="font-bold text-slate-800">{p.name}</div>
                                        <div className="text-sm text-slate-500 font-mono mt-1">SKU: {p.sku} | Stock Actual: {p.stock}</div>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Side: Quantity Entry */}
                <div className="flex flex-col gap-6">
                    <div className={`bg-white p-6 rounded-[32px] shadow-sm border transition-all ${selectedProduct ? 'border-primary ring-4 ring-primary/10' : 'border-slate-100 opacity-50 pointer-events-none'}`}>
                        <h2 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                            <PackagePlus className="text-primary" /> Paso 2: Cantidad Recibida
                        </h2>

                        <div className="grid grid-cols-2 gap-3 mb-4">
                            <button onClick={() => setMovementType('RESTOCK')} className={`h-10 rounded-xl font-bold ${movementType === 'RESTOCK' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>Resurtido</button>
                            <button onClick={() => setMovementType('ADJUSTMENT_OUT')} className={`h-10 rounded-xl font-bold ${movementType === 'ADJUSTMENT_OUT' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>Ajuste salida</button>
                        </div>

                        {selectedProduct && (
                            <div className="p-4 bg-slate-50 rounded-2xl mb-6">
                                <p className="text-sm text-slate-500 mb-1">Stock Actual</p>
                                <p className="text-2xl font-black text-slate-700">{selectedProduct.stock} unidades</p>
                            </div>
                        )}

                        <div className={`h-[80px] rounded-2xl flex items-center justify-end px-6 text-4xl font-black text-primary border-2 shadow-inner overflow-hidden transition-all ${
                            isDisplayActive
                                ? 'bg-primary/5 border-primary/40 ring-4 ring-primary/10'
                                : 'bg-slate-50 border-slate-100'
                        }`}>
                            {addQuantity || '0'}
                        </div>

                        {renderNumpad()}

                        <button
                            onClick={handleSaveMovement}
                            disabled={!addQuantity}
                            className={`w-full h-[70px] mt-6 rounded-2xl font-black text-xl flex items-center justify-center gap-3 transition-all ${addQuantity ? 'bg-primary text-white shadow-lg shadow-primary/30 hover:bg-opacity-90 active:scale-95' : 'bg-slate-100 text-slate-400'}`}
                        >
                            <Save size={28} /> Confirmar Ingreso
                        </button>
                    </div>
                </div>

            </div>

            {message && <div className="mt-4 h-10 px-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 font-bold flex items-center">{message}</div>}
            {error && <div className="mt-4 h-10 px-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-bold flex items-center">{error}</div>}

            {/* Recent Movements */}
            <div className="mt-8 bg-white p-6 rounded-[32px] shadow-sm border border-slate-100">
                <h2 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
                    <Clock className="text-primary" /> Movimientos Recientes
                </h2>
                <div className="space-y-4">
                    {movements.map((m: any) => (
                        <div key={m.id} className="flex justify-between items-center py-3 border-b border-slate-50 last:border-0 text-slate-700">
                            <div>
                                <p className="font-bold">{m.product?.name || 'Producto Desconocido'}</p>
                                <p className="text-sm text-slate-400 font-mono">
                                    {new Date(m.date).toLocaleString()} • {m.reason === 'RESUPPLY' ? 'Resurtido' : 'Ajuste'}
                                </p>
                            </div>
                            <span className="font-black text-emerald-600 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-100">
                                +{m.quantity}
                            </span>
                        </div>
                    ))}
                    {movements.length === 0 && (
                        <div className="text-slate-400 py-4 text-center">No hay movimientos recientes</div>
                    )}
                </div>
            </div>
        </div>
    );
};
