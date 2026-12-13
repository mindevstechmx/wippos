import React, { useEffect, useRef, useState } from 'react';
import { Search, Plus, Edit2, Trash2, Package, ArrowUpDown, ChevronUp, ChevronDown, Boxes, Save, FileText, FileSpreadsheet } from 'lucide-react';
import { useNumericHotkeys } from '@/hooks/useNumericHotkeys';
import { useAppSettings } from '@/context/AppSettingsContext';
import { cleanIpcError } from '@/utils/ipcError';
import { BulkInventoryUpdateModal } from './BulkInventoryUpdateModal';

type Category = {
    id: string;
    name: string;
    color: string;
    active: boolean;
    productsCount?: number;
};

type ProductRow = {
    id: string;
    sku: string;
    name: string;
    purchasePrice: number;
    salePrice: number;
    stock: number;
    decimalQuantity: boolean;
    categoryId?: string | null;
    category?: Category | null;
};

type SortDirection = 'asc' | 'desc';
type ProductSortKey = 'sku' | 'name' | 'category' | 'salePrice' | 'stock';
type CategorySortKey = 'name' | 'productsCount' | 'active';

const compareText = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' });

export const ProductsCatalog: React.FC = () => {
    const { settings } = useAppSettings();
    const isTouchMode = settings.uiMode === 'touch';
    const [activeTab, setActiveTab] = useState<'products' | 'categories'>('products');
    const [products, setProducts] = useState<ProductRow[]>([]);
    const [totalProducts, setTotalProducts] = useState(0);
    const [currentPage, setCurrentPage] = useState(1);
    const pageSize = 50;
    const [categories, setCategories] = useState<Category[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [isProductModalOpen, setIsProductModalOpen] = useState(false);
    const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
    const [editingProduct, setEditingProduct] = useState<ProductRow | null>(null);
    const [editingCategory, setEditingCategory] = useState<Category | null>(null);
    const [productSaveError, setProductSaveError] = useState('');
    const [categorySaveError, setCategorySaveError] = useState('');
    const [stockSaveError, setStockSaveError] = useState('');
    const [isSavingProduct, setIsSavingProduct] = useState(false);
    const [isSavingCategory, setIsSavingCategory] = useState(false);
    const [isSavingStock, setIsSavingStock] = useState(false);
    const [productSort, setProductSort] = useState<{ key: ProductSortKey; direction: SortDirection }>({ key: 'name', direction: 'asc' });
    const [categorySort, setCategorySort] = useState<{ key: CategorySortKey; direction: SortDirection }>({ key: 'name', direction: 'asc' });
    const [isStockModalOpen, setIsStockModalOpen] = useState(false);
    const [stockProduct, setStockProduct] = useState<ProductRow | null>(null);
    const [stockMovementType, setStockMovementType] = useState<'RESTOCK' | 'ADJUSTMENT_OUT'>('RESTOCK');
    const [stockQtyStr, setStockQtyStr] = useState('');
    const [isExportingPdf, setIsExportingPdf] = useState(false);
    const [isBulkStockModalOpen, setIsBulkStockModalOpen] = useState(false);
    const searchTimeout = useRef<NodeJS.Timeout | null>(null);

    const fetchProducts = async (query?: string, page: number = 1) => {
        if ((window as any).electronAPI?.getProducts) {
            const result = await (window as any).electronAPI.getProducts({ search: query, page, pageSize });
            setProducts(result.items || []);
            setTotalProducts(result.total || 0);
            setCurrentPage(page);
        }
    };

    const fetchCategories = async () => {
        if ((window as any).electronAPI?.getCategories) {
            const result = await (window as any).electronAPI.getCategories();
            setCategories(result || []);
        }
    };

    useEffect(() => {
        fetchProducts();
        fetchCategories();
    }, []);

    const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;
        setSearchTerm(val);
        if (searchTimeout.current) clearTimeout(searchTimeout.current);
        searchTimeout.current = setTimeout(() => fetchProducts(val, 1), 300);
    };

    const handleDeleteProduct = async (id: string, name: string) => {
        if (window.confirm(`¿Deseas eliminar "${name}"?`)) {
            try {
                await (window as any).electronAPI.deleteProduct(id);
                fetchProducts(searchTerm);
            } catch (err: any) {
                alert(cleanIpcError(err, 'No se pudo eliminar el producto.'));
            }
        }
    };

    const handleDeleteCategory = async (id: string, name: string) => {
        if (window.confirm(`¿Deseas eliminar la categoría "${name}"? Los productos quedarán sin categoría.`)) {
            try {
                await (window as any).electronAPI.deleteCategory(id);
                await Promise.all([fetchCategories(), fetchProducts(searchTerm)]);
            } catch (err: any) {
                alert(cleanIpcError(err, 'No se pudo eliminar la categoría.'));
            }
        }
    };

    const handleSaveProduct = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setProductSaveError('');
        const formData = new FormData(e.currentTarget);
        const data = {
            id: editingProduct?.id || undefined,
            sku: String(formData.get('sku') || ''),
            name: String(formData.get('name') || ''),
            categoryId: String(formData.get('categoryId') || '') || undefined,
            purchasePrice: parseFloat(String(formData.get('purchasePrice') || 0)),
            salePrice: parseFloat(String(formData.get('salePrice') || 0)),
            stock: parseFloat(String(formData.get('stock') || 0)),
            decimalQuantity: formData.get('decimalQuantity') === 'on',
        };

        try {
            setIsSavingProduct(true);
            await (window as any).electronAPI.upsertProduct(data);
            setIsProductModalOpen(false);
            setEditingProduct(null);
            await Promise.all([fetchProducts(searchTerm), fetchCategories()]);
        } catch (error: any) {
            setProductSaveError(cleanIpcError(error, 'No se pudo guardar el producto.'));
        } finally {
            setIsSavingProduct(false);
        }
    };

    const handleSaveCategory = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setCategorySaveError('');
        const formData = new FormData(e.currentTarget);
        try {
            setIsSavingCategory(true);
            await (window as any).electronAPI.upsertCategory({
                id: editingCategory?.id || undefined,
                name: String(formData.get('name') || ''),
                color: String(formData.get('color') || '#3b82f6'),
                active: formData.get('active') === 'on',
            });
            setIsCategoryModalOpen(false);
            setEditingCategory(null);
            await Promise.all([fetchCategories(), fetchProducts(searchTerm)]);
        } catch (error: any) {
            setCategorySaveError(cleanIpcError(error, 'No se pudo guardar la categoría.'));
        } finally {
            setIsSavingCategory(false);
        }
    };

    const openStockModal = (product: ProductRow) => {
        setStockProduct(product);
        setStockMovementType('RESTOCK');
        setStockQtyStr('');
        setStockSaveError('');
        setIsStockModalOpen(true);
    };

    const handleSaveStock = async () => {
        if (!stockProduct) {
            return;
        }
        const qty = Number.parseFloat(stockQtyStr || '0');
        if (!Number.isFinite(qty) || qty <= 0) {
            setStockSaveError('La cantidad debe ser mayor a 0.');
            return;
        }

        try {
            setIsSavingStock(true);
            setStockSaveError('');
            await (window as any).electronAPI.addInventoryMovement({
                productId: stockProduct.id,
                quantity: qty,
                reason: stockMovementType === 'RESTOCK' ? 'Resurtido desde catálogo' : 'Ajuste de salida desde catálogo',
                movementType: stockMovementType,
                unit: 'PIECES',
            });
            setIsStockModalOpen(false);
            setStockProduct(null);
            setStockQtyStr('');
            await fetchProducts(searchTerm);
        } catch (error: any) {
            setStockSaveError(cleanIpcError(error, 'No se pudo actualizar el stock.'));
        } finally {
            setIsSavingStock(false);
        }
    };

    const handleExportPdf = async () => {
        if (isExportingPdf) return;
        try {
            setIsExportingPdf(true);
            await (window as any).electronAPI.exportInventoryPdf();
        } catch (err: any) {
            alert(cleanIpcError(err, 'No se pudo exportar el PDF de inventario.'));
        } finally {
            setIsExportingPdf(false);
        }
    };

    const toggleProductSort = (key: ProductSortKey) => {
        setProductSort((current) => ({
            key,
            direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc',
        }));
    };

    const toggleCategorySort = (key: CategorySortKey) => {
        setCategorySort((current) => ({
            key,
            direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc',
        }));
    };

    const sortedProducts = [...products].sort((left, right) => {
        let result = 0;
        switch (productSort.key) {
            case 'sku':
                result = compareText(left.sku || '', right.sku || '');
                break;
            case 'name':
                result = compareText(left.name || '', right.name || '');
                break;
            case 'category':
                result = compareText(left.category?.name || 'Sin categoría', right.category?.name || 'Sin categoría');
                break;
            case 'salePrice':
                result = left.salePrice - right.salePrice;
                break;
            case 'stock':
                result = left.stock - right.stock;
                break;
        }
        return productSort.direction === 'asc' ? result : -result;
    });

    const totalPages = Math.max(1, Math.ceil(totalProducts / pageSize));

    const sortedCategories = [...categories].sort((left, right) => {
        let result = 0;
        switch (categorySort.key) {
            case 'name':
                result = compareText(left.name || '', right.name || '');
                break;
            case 'productsCount':
                result = (left.productsCount || 0) - (right.productsCount || 0);
                break;
            case 'active':
                result = Number(left.active) - Number(right.active);
                break;
        }
        return categorySort.direction === 'asc' ? result : -result;
    });

    const renderSortIcon = (active: boolean, direction: SortDirection) => {
        if (!active) return <ArrowUpDown size={14} className="text-slate-400" />;
        return direction === 'asc'
            ? <ChevronUp size={14} className="text-primary" />
            : <ChevronDown size={14} className="text-primary" />;
    };

    useNumericHotkeys({
        enabled: isStockModalOpen,
        onAppendDigit: (digit) => setStockQtyStr(prev => `${prev}${digit}`),
        onDecimal: () => setStockQtyStr(prev => {
            if (!prev) return '0.';
            if (prev.includes('.')) return prev;
            return `${prev}.`;
        }),
        onBackspace: () => setStockQtyStr(prev => prev.slice(0, -1)),
        onClear: () => setStockQtyStr(''),
        onEnter: () => {
            handleSaveStock();
        },
    });

    return (
        <div className="flex-1 bg-slate-50 p-6 md:p-8 overflow-y-auto w-full">
            <header className="flex flex-col md:flex-row justify-between md:items-center gap-4 mb-8">
                <div>
                    <h1 className="text-3xl font-black text-slate-800">Catálogo</h1>
                    <p className="text-slate-500">Organiza productos y categorías del inventario.</p>
                </div>
                <button
                    onClick={() => activeTab === 'products'
                        ? (setEditingProduct(null), setProductSaveError(''), setIsProductModalOpen(true))
                        : (setEditingCategory(null), setCategorySaveError(''), setIsCategoryModalOpen(true))}
                    className="h-[60px] px-6 bg-primary text-white rounded-2xl font-bold flex items-center gap-2 shadow-sm"
                >
                    <Plus size={24} /> {activeTab === 'products' ? 'Nuevo producto' : 'Nueva categoría'}
                </button>
            </header>

            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-3 mb-6">
                <div className="flex gap-2 overflow-x-auto items-center">
                    <button onClick={() => setActiveTab('products')} className={`h-11 px-4 rounded-xl font-bold ${activeTab === 'products' ? 'bg-primary text-white' : 'bg-slate-100 text-slate-600'}`}>Productos</button>
                    <button onClick={() => setActiveTab('categories')} className={`h-11 px-4 rounded-xl font-bold ${activeTab === 'categories' ? 'bg-primary text-white' : 'bg-slate-100 text-slate-600'}`}>Categorías</button>
                    <div className="flex-1" />
                    <button
                        onClick={handleExportPdf}
                        disabled={isExportingPdf}
                        className="h-11 px-4 rounded-xl font-bold flex items-center gap-2 text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Exportar inventario a PDF"
                    >
                        <FileText size={18} />
                        {isExportingPdf ? 'Exportando...' : 'PDF'}
                    </button>
                    <button
                        onClick={() => setIsBulkStockModalOpen(true)}
                        className="h-11 px-4 rounded-xl font-bold flex items-center gap-2 text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
                        title="Exporta el inventario a CSV, actualízalo en Excel y vuelve a cargarlo para ajustar el stock masivamente"
                    >
                        <FileSpreadsheet size={18} />
                        Actualizar Inventario
                    </button>
                </div>
            </div>

            {activeTab === 'products' && (
                <>
                    <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100 flex items-center gap-4 mb-6">
                        <div className="relative flex-1">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={24} />
                            <input className="w-full h-[60px] pl-14 pr-4 text-lg rounded-xl bg-slate-50 border-0 focus:ring-4 focus:ring-primary/20 outline-none" placeholder="Buscar por nombre, SKU o categoría..." value={searchTerm} onChange={handleSearch} />
                        </div>
                    </div>

                    <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 font-medium">
                                        <th className="p-4">
                                            <button type="button" onClick={() => toggleProductSort('sku')} className="inline-flex items-center gap-2 font-bold text-slate-500 hover:text-slate-700">
                                                SKU
                                                {renderSortIcon(productSort.key === 'sku', productSort.direction)}
                                            </button>
                                        </th>
                                        <th className="p-4">
                                            <button type="button" onClick={() => toggleProductSort('name')} className="inline-flex items-center gap-2 font-bold text-slate-500 hover:text-slate-700">
                                                Producto
                                                {renderSortIcon(productSort.key === 'name', productSort.direction)}
                                            </button>
                                        </th>
                                        <th className="p-4">
                                            <button type="button" onClick={() => toggleProductSort('category')} className="inline-flex items-center gap-2 font-bold text-slate-500 hover:text-slate-700">
                                                Categoría
                                                {renderSortIcon(productSort.key === 'category', productSort.direction)}
                                            </button>
                                        </th>
                                        <th className="p-4">
                                            <button type="button" onClick={() => toggleProductSort('salePrice')} className="inline-flex items-center gap-2 font-bold text-slate-500 hover:text-slate-700">
                                                Precio venta
                                                {renderSortIcon(productSort.key === 'salePrice', productSort.direction)}
                                            </button>
                                        </th>
                                        <th className="p-4">
                                            <button type="button" onClick={() => toggleProductSort('stock')} className="inline-flex items-center gap-2 font-bold text-slate-500 hover:text-slate-700">
                                                Stock
                                                {renderSortIcon(productSort.key === 'stock', productSort.direction)}
                                            </button>
                                        </th>
                                        <th className="p-4 text-right">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {sortedProducts.map((p) => (
                                        <tr key={p.id} className="border-b border-slate-50 hover:bg-slate-50/50">
                                            <td className="p-4 font-mono text-sm text-slate-400">{p.sku}</td>
                                            <td className="p-4 font-medium text-slate-800 flex items-center gap-3">
                                                <div className="h-10 w-10 rounded-lg bg-slate-100 flex items-center justify-center">
                                                    <Package size={20} className="text-slate-500" />
                                                </div>
                                                {p.name}
                                            </td>
                                            <td className="p-4">
                                                {p.category ? (
                                                    <span className="px-3 py-1 rounded-lg text-sm font-bold text-white truncate inline-block max-w-[160px]" style={{ backgroundColor: p.category.color || '#3b82f6' }}>
                                                        {p.category.name}
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-400 text-sm">Sin categoría</span>
                                                )}
                                            </td>
                                            <td className="p-4 font-bold text-slate-700">${p.salePrice.toFixed(2)}</td>
                                            <td className="p-4"><span className={`px-3 py-1 rounded-full text-sm font-bold ${p.stock > 10 ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>{p.stock}</span></td>
                                            <td className="p-4 text-right">
                                                <button onClick={() => openStockModal(p)} className="p-2 text-slate-400 hover:text-emerald-600" title="Actualizar stock"><Boxes size={20} /></button>
                                                <button onClick={() => { setEditingProduct(p); setProductSaveError(''); setIsProductModalOpen(true); }} className="p-2 text-slate-400 hover:text-primary"><Edit2 size={20} /></button>
                                                <button onClick={() => handleDeleteProduct(p.id, p.name)} className="p-2 text-slate-400 hover:text-rose-500"><Trash2 size={20} /></button>
                                            </td>
                                        </tr>
                                    ))}
                                    {!products.length && <tr><td colSpan={6} className="p-8 text-center text-slate-500">No se encontraron productos.</td></tr>}
                                </tbody>
                            </table>
                        </div>

                        {totalPages > 1 && (
                            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100">
                                <span className="text-sm text-slate-500">
                                    {totalProducts} producto{totalProducts > 1 ? 's' : ''} &mdash; P&aacute;gina {currentPage} de {totalPages}
                                </span>
                                <div className="flex gap-2">
                                    <button
                                        onClick={() => fetchProducts(searchTerm, currentPage - 1)}
                                        disabled={currentPage <= 1}
                                        className="h-9 px-4 rounded-lg text-sm font-bold bg-slate-100 text-slate-600 disabled:opacity-40 hover:bg-slate-200 transition-colors"
                                    >
                                        Anterior
                                    </button>
                                    <button
                                        onClick={() => fetchProducts(searchTerm, currentPage + 1)}
                                        disabled={currentPage >= totalPages}
                                        className="h-9 px-4 rounded-lg text-sm font-bold bg-slate-100 text-slate-600 disabled:opacity-40 hover:bg-slate-200 transition-colors"
                                    >
                                        Siguiente
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </>
            )}

            {isStockModalOpen && stockProduct && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
                    <div className="bg-white rounded-[32px] w-full max-w-xl shadow-2xl overflow-hidden flex flex-col">
                        <div className="p-6 border-b border-slate-100">
                            <h2 className="text-2xl font-black text-slate-800">Actualizar inventario</h2>
                            <p className="text-slate-500 mt-1">{stockProduct.name}</p>
                        </div>
                        <div className="p-6 flex flex-col gap-4">
                            <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4">
                                <div className="text-sm text-slate-500">Stock actual</div>
                                <div className="text-2xl font-black text-slate-800 mt-1">{stockProduct.stock} unidades</div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <button onClick={() => setStockMovementType('RESTOCK')} className={`h-11 rounded-xl font-bold ${stockMovementType === 'RESTOCK' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>Resurtido</button>
                                <button onClick={() => setStockMovementType('ADJUSTMENT_OUT')} className={`h-11 rounded-xl font-bold ${stockMovementType === 'ADJUSTMENT_OUT' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>Ajuste salida</button>
                            </div>

                            <input
                                type="number"
                                inputMode="decimal"
                                min={0}
                                step="any"
                                value={stockQtyStr}
                                onChange={e => setStockQtyStr(e.target.value)}
                                placeholder="0"
                                className="w-full h-[60px] px-4 rounded-xl bg-slate-50 border-2 border-slate-200 text-2xl font-black text-primary text-right outline-none focus:border-primary/40 focus:ring-4 focus:ring-primary/10"
                            />

                            {isTouchMode && (
                                <div className="grid grid-cols-3 gap-3">
                                    {['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', 'C'].map(key => (
                                        <button
                                            key={key}
                                            onClick={() => {
                                                if (key === 'C') {
                                                    setStockQtyStr('');
                                                    return;
                                                }
                                                if (key === '.') {
                                                    setStockQtyStr(prev => {
                                                        if (!prev) return '0.';
                                                        if (prev.includes('.')) return prev;
                                                        return `${prev}.`;
                                                    });
                                                    return;
                                                }
                                                setStockQtyStr(prev => `${prev}${key}`);
                                            }}
                                            className="h-[68px] bg-slate-100 hover:bg-slate-200 active:bg-slate-300 rounded-2xl text-2xl font-black text-slate-700 transition-colors shadow-sm"
                                        >
                                            {key}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {stockSaveError && (
                                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">
                                    {stockSaveError}
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-3 mt-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsStockModalOpen(false);
                                        setStockProduct(null);
                                        setStockQtyStr('');
                                    }}
                                    className="h-[56px] rounded-xl font-bold bg-slate-100 text-slate-600"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSaveStock}
                                    disabled={isSavingStock}
                                    className="h-[56px] rounded-xl font-bold bg-primary text-white disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                >
                                    <Save size={18} />
                                    {isSavingStock ? 'Guardando...' : 'Confirmar ingreso'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {activeTab === 'categories' && (
                <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 font-medium">
                                    <th className="p-4">
                                        <button type="button" onClick={() => toggleCategorySort('name')} className="inline-flex items-center gap-2 font-bold text-slate-500 hover:text-slate-700">
                                            Categoría
                                            {renderSortIcon(categorySort.key === 'name', categorySort.direction)}
                                        </button>
                                    </th>
                                    <th className="p-4">
                                        <button type="button" onClick={() => toggleCategorySort('productsCount')} className="inline-flex items-center gap-2 font-bold text-slate-500 hover:text-slate-700">
                                            Productos
                                            {renderSortIcon(categorySort.key === 'productsCount', categorySort.direction)}
                                        </button>
                                    </th>
                                    <th className="p-4">
                                        <button type="button" onClick={() => toggleCategorySort('active')} className="inline-flex items-center gap-2 font-bold text-slate-500 hover:text-slate-700">
                                            Estado
                                            {renderSortIcon(categorySort.key === 'active', categorySort.direction)}
                                        </button>
                                    </th>
                                    <th className="p-4 text-right">Acciones</th>
                                </tr>
                            </thead>
                            <tbody>
                                {sortedCategories.map((category) => (
                                    <tr key={category.id} className="border-b border-slate-50 hover:bg-slate-50/50">
                                        <td className="p-4">
                                            <div className="flex items-center gap-3">
                                                <span className="h-4 w-4 rounded-full" style={{ backgroundColor: category.color || '#3b82f6' }} />
                                                <span className="font-semibold text-slate-800">{category.name}</span>
                                            </div>
                                        </td>
                                        <td className="p-4 text-slate-600">{category.productsCount || 0}</td>
                                        <td className="p-4">
                                            <span className={`px-3 py-1 rounded-full text-xs font-bold ${category.active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                                                {category.active ? 'Activa' : 'Inactiva'}
                                            </span>
                                        </td>
                                        <td className="p-4 text-right">
                                            <button onClick={() => { setEditingCategory(category); setCategorySaveError(''); setIsCategoryModalOpen(true); }} className="p-2 text-slate-400 hover:text-primary"><Edit2 size={18} /></button>
                                            <button onClick={() => handleDeleteCategory(category.id, category.name)} className="p-2 text-slate-400 hover:text-rose-500"><Trash2 size={18} /></button>
                                        </td>
                                    </tr>
                                ))}
                                {!categories.length && (
                                    <tr>
                                        <td colSpan={4} className="p-8 text-center text-slate-500">
                                            No hay categorías todavía. Crea la primera para organizar tu catálogo.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {isProductModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
                    <div className="bg-white rounded-[32px] w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
                        <div className="p-6 border-b border-slate-100">
                            <h2 className="text-2xl font-black text-slate-800">{editingProduct ? 'Editar producto' : 'Nuevo producto'}</h2>
                        </div>
                        <form onSubmit={handleSaveProduct} className="flex-1 overflow-y-auto p-6 flex flex-col gap-4">
                            <div>
                                <label className="block text-sm font-bold text-slate-500 mb-2">Nombre del producto</label>
                                <input name="name" defaultValue={editingProduct?.name} required className="w-full h-[60px] px-4 rounded-xl bg-slate-50 border border-slate-200" />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-bold text-slate-500 mb-2">SKU / Código</label>
                                    <input name="sku" defaultValue={editingProduct?.sku} required className="w-full h-[60px] px-4 rounded-xl bg-slate-50 border border-slate-200 uppercase font-mono" />
                                </div>
                                <div>
                                    <label className="block text-sm font-bold text-slate-500 mb-2">Categoría</label>
                                    <select name="categoryId" defaultValue={editingProduct?.categoryId || ''} className="w-full h-[60px] px-4 rounded-xl bg-slate-50 border border-slate-200">
                                        <option value="">Sin categoría</option>
                                        {categories.filter(c => c.active).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-bold text-slate-500 mb-2">Stock inicial</label>
                                    <input name="stock" type="number" step="0.01" defaultValue={editingProduct?.stock || 0} required className="w-full h-[60px] px-4 rounded-xl bg-slate-50 border border-slate-200" />
                                </div>
                                <div>
                                    <label className="block text-sm font-bold text-slate-500 mb-2">Permitir venta fraccionada</label>
                                    <label className="w-full h-[60px] px-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3 font-medium text-slate-700">
                                        <input type="checkbox" name="decimalQuantity" defaultChecked={editingProduct?.decimalQuantity} className="w-5 h-5" />
                                        Sí
                                    </label>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-bold text-slate-500 mb-2">P. compra ($)</label>
                                    <input name="purchasePrice" type="number" step="0.01" defaultValue={editingProduct?.purchasePrice || 0} required className="w-full h-[60px] px-4 rounded-xl bg-slate-50 border border-slate-200" />
                                </div>
                                <div>
                                    <label className="block text-sm font-bold text-slate-500 mb-2">P. venta ($)</label>
                                    <input name="salePrice" type="number" step="0.01" defaultValue={editingProduct?.salePrice || 0} required className="w-full h-[60px] px-4 rounded-xl bg-slate-50 border border-slate-200 font-black text-emerald-600" />
                                </div>
                            </div>
                            {productSaveError && (
                                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">
                                    {productSaveError}
                                </div>
                            )}
                            <div className="grid grid-cols-2 gap-3 mt-4">
                                <button type="button" onClick={() => setIsProductModalOpen(false)} className="h-[60px] rounded-xl font-bold bg-slate-100 text-slate-600">Cancelar</button>
                                <button type="submit" disabled={isSavingProduct} className="h-[60px] rounded-xl font-bold bg-primary text-white disabled:opacity-60 disabled:cursor-not-allowed">
                                    {isSavingProduct ? 'Guardando...' : 'Guardar'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {isCategoryModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
                    <div className="bg-white rounded-[32px] w-full max-w-md shadow-2xl overflow-hidden flex flex-col">
                        <div className="p-6 border-b border-slate-100">
                            <h2 className="text-2xl font-black text-slate-800">{editingCategory ? 'Editar categoría' : 'Nueva categoría'}</h2>
                        </div>
                        <form onSubmit={handleSaveCategory} className="p-6 flex flex-col gap-4">
                            <div>
                                <label className="block text-sm font-bold text-slate-500 mb-2">Nombre</label>
                                <input name="name" defaultValue={editingCategory?.name} required className="w-full h-[56px] px-4 rounded-xl bg-slate-50 border border-slate-200" />
                            </div>
                            <div>
                                <label className="block text-sm font-bold text-slate-500 mb-2">Color</label>
                                <input name="color" type="color" defaultValue={editingCategory?.color || '#3b82f6'} className="w-full h-[56px] rounded-xl bg-slate-50 border border-slate-200 p-2" />
                            </div>
                            <label className="flex items-center gap-3 p-4 bg-slate-50 rounded-xl">
                                <input type="checkbox" name="active" defaultChecked={editingCategory ? editingCategory.active : true} className="w-5 h-5" />
                                <span className="font-medium text-slate-700">Categoría activa</span>
                            </label>
                            {categorySaveError && (
                                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">
                                    {categorySaveError}
                                </div>
                            )}
                            <div className="grid grid-cols-2 gap-3 mt-2">
                                <button type="button" onClick={() => setIsCategoryModalOpen(false)} className="h-[56px] rounded-xl font-bold bg-slate-100 text-slate-600">Cancelar</button>
                                <button type="submit" disabled={isSavingCategory} className="h-[56px] rounded-xl font-bold bg-primary text-white disabled:opacity-60 disabled:cursor-not-allowed">
                                    {isSavingCategory ? 'Guardando...' : 'Guardar'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <BulkInventoryUpdateModal
                isOpen={isBulkStockModalOpen}
                onClose={() => setIsBulkStockModalOpen(false)}
                onApplied={() => fetchProducts(searchTerm)}
            />
        </div>
    );
};
