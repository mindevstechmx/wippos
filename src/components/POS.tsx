import React from 'react';
import { ShoppingCart, Search, DollarSign, Trash2, Plus, Minus, Undo2 } from 'lucide-react';
import { useAppSettings } from '@/context/AppSettingsContext';
import { useAuth } from '@/context/AuthContext';
import { useNumericHotkeys } from '@/hooks/useNumericHotkeys';
import { isEditableElement } from '@/utils/keyboard';
import { cleanIpcError } from '@/utils/ipcError';

type Product = {
    id: string;
    sku: string;
    name: string;
    categoryId?: string | null;
    category?: { id: string; name: string; color?: string } | null;
    salePrice: number;
    purchasePrice: number;
    stock: number;
    decimalQuantity: boolean;
    saleUnit?: string;
};

type CartItem = {
    id: string;
    sku: string;
    name: string;
    price: number;
    purchasePrice: number;
    qty: number;
    decimalQuantity: boolean;
    unit?: string;
};

type CustomerOption = {
    id: string;
    name: string;
    phone?: string | null;
    pendingBalance: number;
    creditLimit: number;
};

type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER' | 'CREDIT';
const ENABLE_POS_SOUND = false;
const TICKET_DRAFT_PREFIX = 'wippos-ticket-draft';

const moneyFormatter = new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const formatMoney = (value: number): string => moneyFormatter.format(value);
const normalize = (value: string): string => value.trim().toLowerCase();

const parseQty = (qty: string): number | null => {
    const parsed = parseFloat(qty);
    if (Number.isNaN(parsed) || parsed <= 0) {
        return null;
    }
    return parsed;
};

export const POS: React.FC = () => {
    const { settings } = useAppSettings();
    const { user } = useAuth();
    const [searchTerm, setSearchTerm] = React.useState('');
    const [allProducts, setAllProducts] = React.useState<Product[]>([]);
    const [cart, setCart] = React.useState<CartItem[]>([]);
    const [cartHistory, setCartHistory] = React.useState<CartItem[][]>([]);

    const [activeCategory, setActiveCategory] = React.useState('ALL');
    const [visiblePage, setVisiblePage] = React.useState(1);

    const [bulkItemToSelect, setBulkItemToSelect] = React.useState<Product | null>(null);
    const [bulkQtyStr, setBulkQtyStr] = React.useState('');

    const [isCheckoutOpen, setIsCheckoutOpen] = React.useState(false);
    const [isCancelConfirmOpen, setIsCancelConfirmOpen] = React.useState(false);
    const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>('CASH');
    const [tenderedStr, setTenderedStr] = React.useState('');
    const [paymentReference, setPaymentReference] = React.useState('');
    const [checkoutError, setCheckoutError] = React.useState('');
    const [customers, setCustomers] = React.useState<CustomerOption[]>([]);
    const [selectedCustomerId, setSelectedCustomerId] = React.useState('');
    const [discountOpen, setDiscountOpen] = React.useState(false);
    const [discountStr, setDiscountStr] = React.useState('');

    const [selectedLineId, setSelectedLineId] = React.useState<string | null>(null);
    const [editingLineId, setEditingLineId] = React.useState<string | null>(null);
    const [editingQtyStr, setEditingQtyStr] = React.useState('');
    const [lastAddedLineId, setLastAddedLineId] = React.useState<string | null>(null);

    const [searchFeedback, setSearchFeedback] = React.useState('');
    const [toastMessage, setToastMessage] = React.useState('');
    const [showDraftNotice, setShowDraftNotice] = React.useState(false);
    const [openShift, setOpenShift] = React.useState<any>(null);
    const [highlightedQtyLineId, setHighlightedQtyLineId] = React.useState<string | null>(null);

    const searchInputRef = React.useRef<HTMLInputElement | null>(null);
    const ticketBodyRef = React.useRef<HTMLDivElement | null>(null);
    const highlightTimeoutRef = React.useRef<number | null>(null);

    const cartTotal = React.useMemo(() => cart.reduce((acc, line) => acc + (line.qty * line.price), 0), [cart]);
    const discountAmount = React.useMemo(() => {
        const value = parseFloat(discountStr);
        if (!Number.isFinite(value) || value <= 0) {
            return 0;
        }
        return Math.min(value, cartTotal);
    }, [cartTotal, discountStr]);
    const discountedTotal = React.useMemo(() => Math.max(0, cartTotal - discountAmount), [cartTotal, discountAmount]);
    const draftStorageKey = React.useMemo(() => `${TICKET_DRAFT_PREFIX}:${user?.id ?? 'guest'}`, [user?.id]);
    const cashierName = user?.name ?? 'Caja';

    const pushHistory = React.useCallback((snapshot: CartItem[]) => {
        setCartHistory(prev => {
            const next = [...prev, snapshot];
            if (next.length > 30) {
                return next.slice(next.length - 30);
            }
            return next;
        });
    }, []);

    const focusSearch = React.useCallback(() => {
        window.requestAnimationFrame(() => {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
        });
    }, []);

    const showSearchError = React.useCallback((message: string) => {
        setSearchFeedback(message);
        window.setTimeout(() => {
            setSearchFeedback('');
        }, 1600);
    }, []);

    const showToast = React.useCallback((message: string) => {
        setToastMessage(message);
        window.setTimeout(() => {
            setToastMessage('');
        }, 2200);
    }, []);

    const ensureShiftOpenForCart = React.useCallback(() => {
        if (openShift) {
            return true;
        }
        showSearchError('No hay turno abierto. Ve a Turnos/Caja antes de agregar productos.');
        return false;
    }, [openShift, showSearchError]);

    const playAddSoundIfEnabled = React.useCallback(() => {
        if (!ENABLE_POS_SOUND) {
            return;
        }
        // TODO: Wire subtle confirmation sound here behind feature flag.
    }, []);

    React.useEffect(() => {
        if ((window as any).electronAPI) {
            (window as any).electronAPI.getProducts().then((result: Product[]) => {
                setAllProducts(result ?? []);
            }).catch(() => { /* getProducts no crítica */ });
            (window as any).electronAPI.listCustomers?.({}).then((rows: CustomerOption[]) => {
                setCustomers(rows ?? []);
            }).catch(() => { /* listCustomers no crítica */ });
            if ((window as any).electronAPI.getOpenShift) {
                (window as any).electronAPI.getOpenShift().then((shift: any) => setOpenShift(shift ?? null)).catch(() => { /* getOpenShift no crítica */ });
            } else {
                setOpenShift({ id: 'fallback-shift' });
            }
        } else {
            setOpenShift({ id: 'fallback-shift' });
        }

        try {
            const raw = localStorage.getItem(draftStorageKey);
            if (raw) {
                const parsed = JSON.parse(raw) as CartItem[];
                if (Array.isArray(parsed) && parsed.length) {
                    setCart(parsed);
                    setShowDraftNotice(true);
                }
            }
        } catch {
            // Ignore malformed draft payload.
        }

        focusSearch();
    }, [draftStorageKey, focusSearch]);

    React.useEffect(() => {
        if (cart.length) {
            localStorage.setItem(draftStorageKey, JSON.stringify(cart));
            return;
        }
        localStorage.removeItem(draftStorageKey);
    }, [cart, draftStorageKey]);

    React.useEffect(() => {
        if (!openShift && cart.length > 0) {
            setCart([]);
            setCartHistory([]);
            setSelectedLineId(null);
            setEditingLineId(null);
            setShowDraftNotice(false);
        }
    }, [cart.length, openShift]);

    React.useEffect(() => {
        if (!lastAddedLineId) {
            return;
        }
        const timeout = window.setTimeout(() => {
            setLastAddedLineId(null);
        }, 700);
        return () => window.clearTimeout(timeout);
    }, [lastAddedLineId]);

    React.useEffect(() => {
        if (cart.length === 0) {
            focusSearch();
        }
    }, [cart.length, focusSearch]);

    React.useEffect(() => {
        return () => {
            if (highlightTimeoutRef.current) {
                window.clearTimeout(highlightTimeoutRef.current);
            }
        };
    }, []);

    const categories = React.useMemo(() => {
        const byCategory = new Set<string>();
        allProducts.forEach(product => {
            byCategory.add(product.category?.name || 'Sin categoría');
        });
        const sorted = [...byCategory].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
        return ['ALL', ...sorted];
    }, [allProducts]);

    const filteredByCategory = React.useMemo(() => {
        if (activeCategory === 'ALL') {
            return allProducts;
        }
        return allProducts.filter(product => (product.category?.name || 'Sin categoría') === activeCategory);
    }, [activeCategory, allProducts]);

    const normalizedSearch = normalize(searchTerm);

    const matchedProducts = React.useMemo(() => {
        if (!normalizedSearch) {
            return filteredByCategory;
        }
        return filteredByCategory.filter(product => {
            const haystack = `${product.name} ${product.sku}`.toLowerCase();
            return haystack.includes(normalizedSearch);
        });
    }, [filteredByCategory, normalizedSearch]);

    React.useEffect(() => {
        setVisiblePage(1);
    }, [searchTerm, activeCategory, settings.uiMode]);

    const pageSize = settings.uiMode === 'cashier' ? 20 : 12;
    const visibleProducts = matchedProducts.slice(0, visiblePage * pageSize);
    const canLoadMore = visibleProducts.length < matchedProducts.length;

    const completeAddFlow = React.useCallback((itemId: string) => {
        setLastAddedLineId(itemId);
        setSearchTerm('');
        playAddSoundIfEnabled();
        window.requestAnimationFrame(() => {
            if (ticketBodyRef.current) {
                ticketBodyRef.current.scrollTop = ticketBodyRef.current.scrollHeight;
            }
        });
        focusSearch();
    }, [focusSearch, playAddSoundIfEnabled]);

    const applyCartMutation = React.useCallback((mutator: (prev: CartItem[]) => CartItem[]) => {
        setCart(prev => {
            const snapshot = prev.map(item => ({ ...item }));
            pushHistory(snapshot);
            const updated = mutator(prev);
            return updated;
        });
    }, [pushHistory]);

    const addToCart = React.useCallback((product: Product, qty: number) => {
        applyCartMutation(prev => {
            const existing = prev.find(line => line.id === product.id);
            if (existing) {
                return prev.map(line => line.id === product.id ? { ...line, qty: line.qty + qty } : line);
            }
            return [
                ...prev,
                {
                    id: product.id,
                    sku: product.sku,
                    name: product.name,
                    price: product.salePrice,
                    purchasePrice: product.purchasePrice,
                    qty,
                    decimalQuantity: product.decimalQuantity,
                    unit: product.saleUnit || 'PIECES',
                }
            ];
        });
        setSelectedLineId(product.id);
        completeAddFlow(product.id);
    }, [applyCartMutation, completeAddFlow]);

    const removeLine = React.useCallback((lineId: string) => {
        applyCartMutation(prev => prev.filter(line => line.id !== lineId));
        setSelectedLineId(current => current === lineId ? null : current);
    }, [applyCartMutation]);

    const updateQty = React.useCallback((lineId: string, nextQty: number) => {
        if (nextQty <= 0) {
            removeLine(lineId);
            return;
        }
        applyCartMutation(prev => prev.map(line => line.id === lineId ? { ...line, qty: nextQty } : line));
    }, [applyCartMutation, removeLine]);

    const undoLastAction = React.useCallback(() => {
        setCartHistory(prev => {
            if (!prev.length) {
                return prev;
            }
            const snapshot = prev[prev.length - 1];
            setCart(snapshot);
            return prev.slice(0, -1);
        });
    }, []);

    const pulseQtyLine = React.useCallback((lineId: string) => {
        setHighlightedQtyLineId(lineId);
        if (highlightTimeoutRef.current) {
            window.clearTimeout(highlightTimeoutRef.current);
        }
        highlightTimeoutRef.current = window.setTimeout(() => {
            setHighlightedQtyLineId(current => current === lineId ? null : current);
        }, 200);
    }, []);

    const tryAutoAddUniqueMatch = React.useCallback((rawInput: string): boolean => {
        const query = normalize(rawInput);
        if (!query) {
            return false;
        }

        const exact = filteredByCategory.filter(product => {
            return normalize(product.sku) === query || normalize(product.name) === query;
        });

        if (!ensureShiftOpenForCart()) {
            return false;
        }

        if (exact.length === 1) {
            const item = exact[0];
            if (item.decimalQuantity) {
                setBulkItemToSelect(item);
                setBulkQtyStr('');
                return true;
            }
            addToCart(item, 1);
            return true;
        }

        return false;
    }, [addToCart, ensureShiftOpenForCart, filteredByCategory]);

    const handleProductClick = React.useCallback((product: Product) => {
        if (!ensureShiftOpenForCart()) {
            return;
        }
        if (product.decimalQuantity) {
            setBulkItemToSelect(product);
            setBulkQtyStr('');
            return;
        }
        addToCart(product, 1);
    }, [addToCart, ensureShiftOpenForCart]);

    const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.target.value;
        setSearchTerm(value);
        if (!value.trim()) {
            setSearchFeedback('');
            return;
        }
        if (tryAutoAddUniqueMatch(value)) {
            return;
        }
        if (searchFeedback) {
            setSearchFeedback('');
        }
    };

    const confirmBulkAdd = () => {
        const qty = parseQty(bulkQtyStr);
        if (!bulkItemToSelect || qty === null || !ensureShiftOpenForCart()) {
            return;
        }
        addToCart(bulkItemToSelect, qty);
        setBulkItemToSelect(null);
        setBulkQtyStr('');
    };

    const handleCheckout = React.useCallback(() => {
        if (!openShift) {
            showSearchError('No hay turno abierto. Abre turno en Turnos/Caja.');
            return;
        }
        if (cart.length === 0) {
            showSearchError('Ticket vacío. Escanea o busca un producto primero.');
            return;
        }
        setIsCheckoutOpen(true);
        setPaymentMethod('CASH');
        setTenderedStr('');
        setPaymentReference('');
        setSelectedCustomerId('');
        setCheckoutError('');
        setDiscountOpen(false);
        setDiscountStr('');
    }, [cart.length, openShift, showSearchError]);

    const confirmPayment = React.useCallback(async () => {
        if (!cart.length) {
            return;
        }

        const changeDue = paymentMethod === 'CASH' && tenderedStr ? parseFloat(tenderedStr) - discountedTotal : 0;
        if (paymentMethod === 'CASH' && changeDue < 0) {
            setCheckoutError('Cantidad insuficiente para cubrir el total.');
            return;
        }
        if ((paymentMethod === 'CARD' || paymentMethod === 'TRANSFER') && !paymentReference.trim()) {
            setCheckoutError(paymentMethod === 'CARD'
                ? 'El folio/autorización de tarjeta es obligatorio.'
                : 'La referencia SPEI es obligatoria.'
            );
            return;
        }
        if (paymentMethod === 'CREDIT') {
            if (!selectedCustomerId) {
                setCheckoutError('Debes seleccionar un cliente para vender a crédito.');
                return;
            }
            const customer = customers.find((row) => row.id === selectedCustomerId);
            if (!customer) {
                setCheckoutError('Cliente no disponible.');
                return;
            }
            if ((customer.pendingBalance + discountedTotal) > customer.creditLimit) {
                setCheckoutError('El cliente excede su límite de crédito.');
                return;
            }
        }
        setCheckoutError('');

        const saleData = {
            subtotal: cartTotal,
            taxes: 0,
            total: discountedTotal,
            discount: discountAmount,
            paymentMethod,
            paymentReference: paymentReference.trim() || null,
            customerId: paymentMethod === 'CREDIT' ? selectedCustomerId : null,
            cashierName,
            userId: user?.id || null,
            items: cart,
        };

        try {
            if ((window as any).electronAPI) {
                const sale = await (window as any).electronAPI.processSale(saleData);
                (window as any).electronAPI.openCashDrawer();
                (window as any).electronAPI.cutReceipt();
                if (settings.printAutoOnSale && sale?.id) {
                    await (window as any).electronAPI.printSaleTicket?.({ saleId: sale.id });
                }
                const refreshed = await (window as any).electronAPI.getOpenShift?.();
                setOpenShift(refreshed ?? null);
                const refreshedCustomers = await (window as any).electronAPI.listCustomers?.({});
                setCustomers(refreshedCustomers ?? []);
                const refreshedProducts = await (window as any).electronAPI.getProducts();
                setAllProducts(refreshedProducts ?? []);
            }
        } catch (error: any) {
            setCheckoutError(cleanIpcError(error, 'No se pudo procesar la venta.'));
            return;
        }

        showToast(`Venta registrada correctamente.${paymentMethod === 'CASH' ? ` Cambio: ${formatMoney(changeDue)}.` : paymentMethod === 'CREDIT' ? ' Venta registrada a crédito.' : ''}`);

        setCart([]);
        setCartHistory([]);
        setSelectedLineId(null);
        setEditingLineId(null);
        setIsCheckoutOpen(false);
        setPaymentReference('');
        setSelectedCustomerId('');
        setShowDraftNotice(false);
    }, [cart, cartTotal, discountedTotal, cashierName, customers, paymentMethod, paymentReference, selectedCustomerId, settings.printAutoOnSale, showToast, tenderedStr, user?.id]);

    const confirmCancelTicket = React.useCallback(() => {
        if (!cart.length) {
            setIsCancelConfirmOpen(false);
            return;
        }
        applyCartMutation(() => []);
        setSelectedLineId(null);
        setEditingLineId(null);
        setSearchTerm('');
        setIsCancelConfirmOpen(false);
        setShowDraftNotice(false);
        focusSearch();
    }, [applyCartMutation, cart.length, focusSearch]);

    const beginInlineEdit = (line: CartItem) => {
        setEditingLineId(line.id);
        setEditingQtyStr(String(line.qty));
        setSelectedLineId(line.id);
    };

    const confirmInlineQty = React.useCallback(() => {
        if (!editingLineId) {
            return;
        }
        const qty = parseQty(editingQtyStr);
        if (qty === null) {
            setEditingLineId(null);
            setEditingQtyStr('');
            return;
        }
        updateQty(editingLineId, qty);
        setEditingLineId(null);
        setEditingQtyStr('');
    }, [editingLineId, editingQtyStr, updateQty]);

    const cancelInlineEdit = React.useCallback(() => {
        setEditingLineId(null);
        setEditingQtyStr('');
    }, []);

    const getSelectedLine = React.useCallback(() => {
        if (!selectedLineId) {
            return null;
        }
        return cart.find(line => line.id === selectedLineId) || null;
    }, [cart, selectedLineId]);

    const adjustSelectedLineQty = React.useCallback((direction: 1 | -1) => {
        const line = getSelectedLine();
        if (!line) {
            return;
        }
        const step = line.decimalQuantity ? 0.1 : 1;
        const nextQtyRaw = line.qty + (direction * step);
        const nextQty = line.decimalQuantity ? Number(nextQtyRaw.toFixed(3)) : Math.round(nextQtyRaw);
        updateQty(line.id, nextQty);
        pulseQtyLine(line.id);
    }, [getSelectedLine, pulseQtyLine, updateQty]);

    const navigateSelectedLine = React.useCallback((direction: 1 | -1) => {
        if (!cart.length) {
            return;
        }
        if (!selectedLineId) {
            setSelectedLineId(cart[0].id);
            return;
        }
        const currentIndex = cart.findIndex(line => line.id === selectedLineId);
        if (currentIndex < 0) {
            setSelectedLineId(cart[0].id);
            return;
        }
        const nextIndex = direction > 0
            ? (currentIndex + 1) % cart.length
            : (currentIndex - 1 + cart.length) % cart.length;
        const nextId = cart[nextIndex].id;
        setSelectedLineId(nextId);
        window.requestAnimationFrame(() => {
            const targetLine = ticketBodyRef.current?.querySelector(`[data-line-id="${nextId}"]`);
            if (targetLine instanceof HTMLElement) {
                targetLine.scrollIntoView({ block: 'nearest' });
            }
        });
    }, [cart, selectedLineId]);

    const handleSearchInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (editingLineId) {
                confirmInlineQty();
                return;
            }
            if (!tryAutoAddUniqueMatch(searchTerm)) {
                showSearchError('Sin coincidencia exacta para escaneo.');
            }
        }
    };

    const handleScanPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
        const pasted = e.clipboardData.getData('text');
        if (!pasted) {
            return;
        }
        window.setTimeout(() => {
            if (!tryAutoAddUniqueMatch(pasted)) {
                showSearchError('Código no encontrado.');
            }
        }, 0);
    };

    React.useEffect(() => {
        const onGlobalKeyDown = (event: KeyboardEvent) => {
            if (isCheckoutOpen) {
                return;
            }

            if (event.key === 'F10') {
                event.preventDefault();
                focusSearch();
                return;
            }

            if (event.key === 'F2') {
                event.preventDefault();
                handleCheckout();
                return;
            }

            if (event.key === 'F8') {
                event.preventDefault();
                if (cart.length) {
                    setIsCancelConfirmOpen(true);
                }
                return;
            }

            const isTypingContext = isEditableElement(event.target);
            if (isTypingContext) {
                return;
            }

            if (event.ctrlKey && event.key.toLowerCase() === 'z') {
                event.preventDefault();
                undoLastAction();
                return;
            }

            if ((event.key === 'Delete' || event.key === 'Del') && selectedLineId) {
                event.preventDefault();
                removeLine(selectedLineId);
                return;
            }

            if (event.key === 'ArrowDown') {
                event.preventDefault();
                navigateSelectedLine(1);
                return;
            }

            if (event.key === 'ArrowUp') {
                event.preventDefault();
                navigateSelectedLine(-1);
                return;
            }

            const isPlus = event.key === '+' || event.code === 'NumpadAdd' || (event.code === 'Equal' && event.shiftKey);
            if (isPlus) {
                event.preventDefault();
                adjustSelectedLineQty(1);
                return;
            }

            const isMinus = event.key === '-' || event.code === 'NumpadSubtract' || event.code === 'Minus';
            if (isMinus) {
                event.preventDefault();
                adjustSelectedLineQty(-1);
                return;
            }

            if (event.key === 'Escape') {
                if (editingLineId) {
                    event.preventDefault();
                    cancelInlineEdit();
                }
            }
        };

        window.addEventListener('keydown', onGlobalKeyDown);
        return () => window.removeEventListener('keydown', onGlobalKeyDown);
    }, [
        cancelInlineEdit,
        cart.length,
        editingLineId,
        focusSearch,
        handleCheckout,
        isCheckoutOpen,
        navigateSelectedLine,
        adjustSelectedLineQty,
        removeLine,
        selectedLineId,
        undoLastAction,
    ]);

    useNumericHotkeys({
        enabled: isCheckoutOpen && paymentMethod === 'CASH',
        onAppendDigit: (digit) => setTenderedStr(prev => `${prev}${digit}`),
        onDecimal: () => setTenderedStr(prev => {
            if (!prev) {
                return '0.';
            }
            if (prev.includes('.')) {
                return prev;
            }
            return `${prev}.`;
        }),
        onBackspace: () => setTenderedStr(prev => prev.slice(0, -1)),
        onClear: () => setTenderedStr(''),
        onEnter: () => {
            confirmPayment().catch(() => {});
        },
    });

    const quantityButtonSize = settings.uiMode === 'touch' ? 'h-12 w-12 text-xl' : 'h-9 w-9 text-base';
    const linePadding = settings.uiMode === 'touch' ? 'p-4' : 'p-3';
    const catalogButtonHeight = settings.uiMode === 'touch' ? 'min-h-[130px]' : 'min-h-[84px]';

    return (
        <div className="h-full w-full min-w-0 bg-slate-100 p-3 md:p-4">
            {toastMessage && (
                <div className="fixed top-4 right-4 z-[100] rounded-xl bg-emerald-600 text-white px-4 py-3 font-bold shadow-lg">
                    {toastMessage}
                </div>
            )}
            <div className="h-full w-full min-w-0 grid grid-cols-1 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)] gap-4">
                <section className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden min-h-0">
                    <div className="p-4 border-b border-slate-100 space-y-3">
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                            <h1 className="text-xl font-black text-slate-800 flex items-center gap-2">
                                <ShoppingCart className="text-primary" size={22} />
                                Caja
                            </h1>
                        </div>

                        <div className="relative">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
                            <input
                                ref={searchInputRef}
                                autoFocus
                                placeholder="Buscar producto... (F10)"
                                value={searchTerm}
                                onChange={handleSearchChange}
                                onKeyDown={handleSearchInputKeyDown}
                                onPaste={handleScanPaste}
                                className="w-full h-14 pl-11 pr-4 text-lg rounded-xl border border-slate-200 bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                            />
                        </div>

                        {searchFeedback && (
                            <div className="h-10 px-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 text-sm font-bold flex items-center">
                                {searchFeedback}
                            </div>
                        )}

                        {!openShift && (
                            <div className="h-11 px-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-sm font-bold flex items-center">
                                No hay turno abierto. Ve a Turnos/Caja para abrir turno y habilitar Cobrar.
                            </div>
                        )}

                        {showDraftNotice && (
                            <div className="h-11 px-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-sm font-bold flex items-center justify-between gap-2">
                                <span>Se restauró un borrador de ticket en curso.</span>
                                <button
                                    onClick={() => {
                                        setCart([]);
                                        setShowDraftNotice(false);
                                        setCartHistory([]);
                                        showToast('Borrador descartado.');
                                    }}
                                    className="h-8 px-2 rounded-md bg-white border border-amber-300 text-amber-700"
                                >
                                    Descartar borrador
                                </button>
                            </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                            <button
                                onClick={() => setActiveCategory('ALL')}
                                className={`h-9 px-4 rounded-full text-sm font-bold whitespace-nowrap border transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 w-fit ${activeCategory === 'ALL' ? 'bg-primary text-white border-primary' : 'bg-white text-slate-500 border-slate-200 hover:text-slate-700 hover:border-slate-300'}`}
                            >
                                Todas
                            </button>
                            <div className="sm:min-w-[240px]">
                                <select
                                    value={activeCategory === 'ALL' ? '' : activeCategory}
                                    onChange={(e) => setActiveCategory(e.target.value || 'ALL')}
                                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-600 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                                >
                                    <option value="">Filtrar por categoría</option>
                                    {categories.filter(category => category !== 'ALL').map(category => (
                                        <option key={category} value={category}>{category}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-3 md:p-4">
                        {settings.uiMode === 'cashier' ? (
                            <div className="space-y-2">
                                {visibleProducts.map(product => (
                                    <button
                                        key={product.id}
                                        onClick={() => handleProductClick(product)}
                                        className={`w-full ${catalogButtonHeight} px-4 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20`}
                                    >
                                        <div className="flex items-center justify-between gap-4">
                                            <div className="min-w-0">
                                                <p className="font-bold text-slate-800 truncate" title={product.name}>{product.name}</p>
                                                <p className="text-xs text-slate-500 font-mono">{product.sku}</p>
                                            </div>
                                            <div className="text-right">
                                                <p className="font-black text-lg text-slate-800">{formatMoney(product.salePrice)}</p>
                                                <p className="text-xs text-slate-500">Stock: {product.stock.toFixed(product.decimalQuantity ? 3 : 0)}</p>
                                            </div>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                                {visibleProducts.map(product => (
                                    <button
                                        key={product.id}
                                        onClick={() => handleProductClick(product)}
                                        className={`${catalogButtonHeight} rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 transition-colors`}
                                    >
                                        <p className="font-bold text-slate-800 truncate" title={product.name}>{product.name}</p>
                                        <p className="text-xs text-slate-500 font-mono mt-1 truncate">{product.sku}</p>
                                        <p className="mt-3 text-xl font-black text-primary">{formatMoney(product.salePrice)}</p>
                                    </button>
                                ))}
                            </div>
                        )}

                        {canLoadMore && (
                            <button
                                onClick={() => setVisiblePage(prev => prev + 1)}
                                className="mt-4 w-full h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                            >
                                Cargar más productos
                            </button>
                        )}
                    </div>
                </section>

                <section className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col min-h-0 overflow-hidden">
                    <header className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                        <h2 className="text-xl font-black text-slate-800 flex items-center gap-2">
                            <ShoppingCart size={20} /> Ticket Actual
                        </h2>
                        <button
                            onClick={undoLastAction}
                            disabled={cartHistory.length === 0}
                            className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-600 font-bold disabled:opacity-40 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 flex items-center gap-2"
                        >
                            <Undo2 size={16} /> Deshacer
                        </button>
                    </header>

                    <div ref={ticketBodyRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
                        {cart.map(line => (
                            <div
                                key={line.id}
                                data-line-id={line.id}
                                data-testid={`ticket-line-${line.id}`}
                                onClick={() => setSelectedLineId(line.id)}
                                className={`${linePadding} rounded-xl border transition-all cursor-pointer ${selectedLineId === line.id ? 'border-primary ring-2 ring-primary/20 bg-primary/5' : 'border-slate-200 bg-slate-50'} ${lastAddedLineId === line.id ? 'animate-pulse border-emerald-300 bg-emerald-50' : ''} ${highlightedQtyLineId === line.id ? 'ring-2 ring-amber-300 border-amber-400' : ''}`}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <p className="font-black text-slate-800 truncate" title={line.name}>{line.name}</p>
                                        <p className="text-xs text-slate-500">{formatMoney(line.price)} c/u</p>
                                    </div>
                                    <button
                                        onClick={() => removeLine(line.id)}
                                        className={`${quantityButtonSize} rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-200`}
                                        aria-label={`Eliminar ${line.name}`}
                                    >
                                        <Trash2 size={settings.uiMode === 'touch' ? 22 : 16} />
                                    </button>
                                </div>

                                <div className="mt-3 flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={() => {
                                                updateQty(line.id, line.qty - (line.decimalQuantity ? 0.1 : 1));
                                                pulseQtyLine(line.id);
                                            }}
                                            className={`${quantityButtonSize} rounded-lg bg-slate-200 text-slate-700 hover:bg-slate-300 transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20`}
                                            aria-label={`Restar cantidad de ${line.name}`}
                                        >
                                            <Minus size={settings.uiMode === 'touch' ? 22 : 16} />
                                        </button>

                                        {editingLineId === line.id ? (
                                            <input
                                                autoFocus
                                                value={editingQtyStr}
                                                onChange={e => setEditingQtyStr(e.target.value)}
                                                onKeyDown={e => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        confirmInlineQty();
                                                    } else if (e.key === 'Escape') {
                                                        e.preventDefault();
                                                        cancelInlineEdit();
                                                    }
                                                }}
                                                className={`text-center rounded-lg border border-slate-300 bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 font-black ${settings.uiMode === 'touch' ? 'w-24 h-12 text-xl' : 'w-20 h-9 text-lg'}`}
                                            />
                                        ) : (
                                            <button
                                                data-testid={`qty-display-${line.id}`}
                                                onClick={() => beginInlineEdit(line)}
                                                className={`rounded-lg bg-white border border-slate-300 font-black text-slate-800 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 ${settings.uiMode === 'touch' ? 'w-24 h-12 text-xl' : 'w-20 h-9 text-lg'}`}
                                                title="Editar cantidad"
                                            >
                                                {line.qty.toFixed(line.decimalQuantity ? 3 : 0)} {line.unit === 'PIECES' ? 'pz' : line.unit?.toLowerCase()}
                                            </button>
                                        )}

                                        <button
                                            onClick={() => {
                                                updateQty(line.id, line.qty + (line.decimalQuantity ? 0.1 : 1));
                                                pulseQtyLine(line.id);
                                            }}
                                            className={`${quantityButtonSize} rounded-lg bg-slate-200 text-slate-700 hover:bg-slate-300 transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20`}
                                            aria-label={`Sumar cantidad de ${line.name}`}
                                        >
                                            <Plus size={settings.uiMode === 'touch' ? 22 : 16} />
                                        </button>
                                    </div>
                                    <p className="text-xl font-black text-slate-900">{formatMoney(line.qty * line.price)}</p>
                                </div>
                            </div>
                        ))}

                        {cart.length === 0 && (
                            <div className="h-full min-h-[220px] border-2 border-dashed border-slate-200 rounded-2xl text-slate-500 flex items-center justify-center text-center px-6">
                                <p className="font-bold">Escanea o busca (F10). Cobrar (F2). Cancelar (F8).</p>
                            </div>
                        )}
                    </div>

                    <div className="border-t border-slate-100 bg-white">
                        <div className="px-5 py-4">
                            <div className="flex justify-between items-end">
                                <span className="text-2xl font-black text-slate-700">Total</span>
                                <span className="text-5xl md:text-6xl font-black text-primary leading-none">{formatMoney(cartTotal)}</span>
                            </div>
                        </div>
                        <div className="sticky bottom-0 p-4 bg-white border-t border-slate-100">
                            <button
                                onClick={handleCheckout}
                                disabled={!openShift}
                                className={`w-full rounded-2xl bg-primary text-white font-black hover:bg-opacity-90 active:scale-[0.99] transition-all shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 ${settings.uiMode === 'touch' ? 'h-20 text-3xl' : 'h-16 text-2xl'} flex items-center justify-center gap-3`}
                            >
                                <DollarSign size={settings.uiMode === 'touch' ? 34 : 24} />
                                Cobrar (F2)
                            </button>
                        </div>
                    </div>
                </section>
            </div>

            {bulkItemToSelect && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
                    <div className="bg-white rounded-[32px] w-full max-w-sm shadow-2xl p-6 flex flex-col gap-4 text-center">
                        <h2 className="text-2xl font-black text-slate-800">Cantidad</h2>
                        <p className="text-slate-500">{bulkItemToSelect.name}</p>

                        <div className="h-16 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-center text-3xl font-mono text-slate-800">
                            {bulkQtyStr || '0.000'}
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                            {['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', 'C'].map(k => (
                                <button
                                    key={k}
                                    onClick={() => {
                                        if (k === 'C') {
                                            setBulkQtyStr('');
                                        } else {
                                            setBulkQtyStr(prev => prev + k);
                                        }
                                    }}
                                    className="h-14 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 rounded-xl text-xl font-bold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                                >
                                    {k}
                                </button>
                            ))}
                        </div>

                        <div className="flex gap-3 mt-2">
                            <button
                                onClick={() => setBulkItemToSelect(null)}
                                className="flex-1 h-14 rounded-xl font-bold bg-slate-100 text-slate-600 hover:bg-slate-200 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={confirmBulkAdd}
                                className="flex-1 h-14 rounded-xl font-bold bg-primary text-white hover:bg-opacity-90 active:scale-95 transition-all shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                            >
                                Aceptar
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {isCancelConfirmOpen && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
                    <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl">
                        <h3 className="text-2xl font-black text-slate-800">Cancelar ticket</h3>
                        <p className="mt-2 text-slate-500">Esta acción elimina todos los artículos del ticket actual.</p>
                        <div className="mt-6 grid grid-cols-2 gap-3">
                            <button
                                onClick={() => setIsCancelConfirmOpen(false)}
                                className="h-12 rounded-xl font-bold bg-slate-100 text-slate-600 hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                            >
                                Volver
                            </button>
                            <button
                                onClick={confirmCancelTicket}
                                className="h-12 rounded-xl font-bold bg-rose-500 text-white hover:bg-rose-600 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-200"
                            >
                                Confirmar (F8)
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {isCheckoutOpen && (
                <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md">
                    <div className="bg-white rounded-[32px] w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
                        <div className="bg-primary p-6 text-white text-center">
                            <h2 className="text-2xl font-black opacity-90">Total a Cobrar</h2>
                            <div className="text-5xl font-black mt-2">{formatMoney(discountedTotal)}</div>
                        </div>

                        <div className="p-6 flex flex-col gap-6">
                            <div className="flex gap-2 p-1 bg-slate-100 rounded-2xl">
                                {['CASH', 'CARD', 'TRANSFER', 'CREDIT'].map(method => (
                                    <button
                                        key={method}
                                        onClick={() => setPaymentMethod(method as PaymentMethod)}
                                        className={`flex-1 py-3 rounded-xl font-bold transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 ${paymentMethod === method ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                                    >
                                        {method === 'CASH' ? 'Efectivo' : method === 'CARD' ? 'Tarjeta' : method === 'TRANSFER' ? 'Transfer.' : 'Crédito'}
                                    </button>
                                ))}
                            </div>

                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => setDiscountOpen(open => !open)}
                                    className={`h-10 px-4 rounded-xl font-bold flex items-center gap-1 transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 ${discountAmount > 0 ? 'bg-primary text-white' : 'bg-white border border-slate-200 text-slate-600 hover:text-primary'}`}
                                >
                                    <Minus size={16} />$
                                </button>
                                <div className="flex-1 flex items-center gap-2 bg-slate-50 border border-slate-100 rounded-xl px-4 py-2">
                                    {discountOpen ? (
                                        <>
                                            <span className="text-sm font-bold text-slate-500">Descuento $</span>
                                            <input
                                                autoFocus
                                                type="number"
                                                min="0"
                                                max={cartTotal}
                                                value={discountStr}
                                                onChange={e => setDiscountStr(e.target.value)}
                                                placeholder="0.00"
                                                className="w-24 bg-transparent outline-none text-right font-mono font-bold text-lg text-slate-800"
                                            />
                                            {discountAmount > 0 && (
                                                <button
                                                    onClick={() => setDiscountStr('')}
                                                    className="ml-auto text-xs font-bold text-rose-500 hover:text-rose-700"
                                                >
                                                    Quitar
                                                </button>
                                            )}
                                        </>
                                    ) : discountAmount > 0 ? (
                                        <>
                                            <span className="text-sm font-bold text-slate-500">Descuento aplicado</span>
                                            <span className="ml-auto font-black text-primary">-{formatMoney(discountAmount)}</span>
                                        </>
                                    ) : (
                                        <span className="text-sm text-slate-400">Toca -$ para aplicar descuento al total</span>
                                    )}
                                </div>
                            </div>

                            {discountAmount > 0 && (
                                <div className="flex justify-between items-center px-2 text-sm">
                                    <span className="text-slate-500 font-bold">Subtotal</span>
                                    <span className="text-slate-600">{formatMoney(cartTotal)}</span>
                                </div>
                            )}

                            {paymentMethod === 'CASH' && (
                                <div className="bg-slate-50 border border-slate-100 p-4 rounded-2xl">
                                    <label className="text-sm font-bold text-slate-500 mb-2 block text-center">Efectivo Recibido</label>
                                    <div className="h-16 bg-white border-2 border-primary/20 rounded-xl flex items-center justify-center text-3xl font-mono text-slate-800 focus-within:border-primary transition-colors">
                                        $<input
                                            autoFocus
                                            type="number"
                                            value={tenderedStr}
                                            onChange={e => setTenderedStr(e.target.value)}
                                            className="w-32 bg-transparent text-center outline-none"
                                            placeholder="0.00"
                                        />
                                    </div>

                                    <div className="flex justify-between items-center mt-4 px-2">
                                        <span className="font-bold text-slate-500">Cambio:</span>
                                        <span className={`text-2xl font-black ${(parseFloat(tenderedStr || '0') - discountedTotal) >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                            {tenderedStr ? formatMoney(parseFloat(tenderedStr) - discountedTotal) : '$0.00'}
                                        </span>
                                    </div>
                                </div>
                            )}

                            {(paymentMethod === 'CARD' || paymentMethod === 'TRANSFER') && (
                                <div className="bg-slate-50 border border-slate-100 p-4 rounded-2xl">
                                    <label className="text-sm font-bold text-slate-500 mb-2 block">
                                        {paymentMethod === 'CARD' ? 'Folio / Autorización / Transacción' : 'Referencia / Folio SPEI'}
                                    </label>
                                    <input
                                        autoFocus
                                        value={paymentReference}
                                        onChange={e => setPaymentReference(e.target.value)}
                                        placeholder={paymentMethod === 'CARD' ? 'Ej. AUT-93812' : 'Ej. SPEI-228193'}
                                        className="w-full h-14 rounded-xl border border-slate-200 px-4 bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                                    />
                                </div>
                            )}

                            {paymentMethod === 'CREDIT' && (
                                <div className="bg-slate-50 border border-slate-100 p-4 rounded-2xl space-y-3">
                                    <label className="text-sm font-bold text-slate-500 block">
                                        Cliente con crédito
                                    </label>
                                    <select
                                        autoFocus
                                        value={selectedCustomerId}
                                        onChange={e => setSelectedCustomerId(e.target.value)}
                                        className="w-full h-14 rounded-xl border border-slate-200 px-4 bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                                    >
                                        <option value="">Selecciona un cliente...</option>
                                        {customers.filter(customer => customer.creditLimit > 0).map(customer => (
                                            <option key={customer.id} value={customer.id}>
                                                {customer.name} · Debe {formatMoney(customer.pendingBalance)} / Límite {formatMoney(customer.creditLimit)}
                                            </option>
                                        ))}
                                    </select>
                                    {selectedCustomerId && (() => {
                                        const customer = customers.find(row => row.id === selectedCustomerId);
                                        if (!customer) return null;
                                        return (
                                            <div className="rounded-xl bg-white border border-slate-200 p-4 text-sm text-slate-600">
                                                <div className="flex justify-between py-1">
                                                    <span>Saldo actual</span>
                                                    <strong>{formatMoney(customer.pendingBalance)}</strong>
                                                </div>
                                                <div className="flex justify-between py-1">
                                                    <span>Límite</span>
                                                    <strong>{formatMoney(customer.creditLimit)}</strong>
                                                </div>
                                                <div className="flex justify-between py-1">
                                                    <span>Saldo después de esta venta</span>
                                                    <strong className={(customer.pendingBalance + discountedTotal) > customer.creditLimit ? 'text-rose-600' : 'text-emerald-600'}>
                                                        {formatMoney(customer.pendingBalance + discountedTotal)}
                                                    </strong>
                                                </div>
                                            </div>
                                        );
                                    })()}
                                </div>
                            )}

                            {checkoutError && (
                                <div className="h-12 px-4 rounded-xl border border-rose-200 bg-rose-50 text-rose-600 font-bold flex items-center">
                                    {checkoutError}
                                </div>
                            )}

                            <div className="flex gap-3 mt-2">
                                <button
                                    onClick={() => setIsCheckoutOpen(false)}
                                    className="flex-1 h-[60px] rounded-2xl font-bold bg-slate-100 text-slate-600 hover:bg-slate-200 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
                                >
                                    Cancelar
                                </button>
                                <button
                                    onClick={confirmPayment}
                                    disabled={(paymentMethod === 'CASH' && (parseFloat(tenderedStr || '0') < discountedTotal)) || (paymentMethod === 'CREDIT' && !selectedCustomerId)}
                                    className="flex-[2] h-[60px] rounded-2xl font-bold bg-emerald-500 text-white hover:bg-emerald-600 active:scale-95 transition-all shadow-[0_8px_16px_-4px_rgba(16,185,129,0.3)] disabled:opacity-50 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200"
                                >
                                    <DollarSign /> Finalizar Venta
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
