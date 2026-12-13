import React from 'react';
import { BookOpen, ChevronDown, FileSpreadsheet, PackagePlus, AlertTriangle, ListChecks, ClipboardList } from 'lucide-react';

type Section = {
    id: string;
    title: string;
    icon: React.ReactNode;
    content: React.ReactNode;
};

export const Help: React.FC = () => {
    const [openId, setOpenId] = React.useState<string | null>('actualizar');

    const sections: Section[] = [
        {
            id: 'actualizar',
            title: 'Actualizar inventario masivamente',
            icon: <ClipboardList size={20} />,
            content: (
                <div className="space-y-3 text-sm text-slate-600 leading-relaxed">
                    <p>
                        En <strong>Catálogo</strong>, presiona el botón <strong>Actualizar Inventario</strong>. Se abre una ventana con dos pestañas:
                    </p>
                    <ul className="list-disc list-inside space-y-1">
                        <li><strong>Conteo de stock</strong> (vía segura): solo corrige cantidades de productos existentes; no toca precios, nombres ni crea productos.</li>
                        <li><strong>Catálogo completo:</strong> dar de alta productos nuevos o corregir precios, nombres, categorías y datos maestros.</li>
                    </ul>
                    <p>En ambos casos el flujo es el mismo: <strong>exportar → editar en Excel → cargar el archivo</strong>.</p>
                </div>
            ),
        },
        {
            id: 'conteo',
            title: 'Conteo de stock (inventarios grandes)',
            icon: <ListChecks size={20} />,
            content: (
                <div className="space-y-3 text-sm text-slate-600 leading-relaxed">
                    <ol className="list-decimal list-inside space-y-2">
                        <li>Elige el alcance: <strong>Todo el inventario</strong> o <strong>Por categoría</strong>. Para inventarios grandes conviene contar por secciones (ej. “Zapatos” primero, luego “Ropa”).</li>
                        <li>Presiona <strong>Descargar inventario</strong>. Se genera un archivo con los productos elegidos.</li>
                        <li>Abre el archivo en Excel y llena la columna <code className="bg-slate-100 px-1 rounded">stock_nuevo</code> con lo que contaste físicamente. Las filas que no cambies se ignoran al importar.</li>
                        <li>Guarda el archivo como CSV y presiona <strong>Subir y aplicar</strong> en la misma ventana.</li>
                        <li>Verás la lista de productos actualizados con su stock anterior y nuevo. El resto del catálogo no se toca.</li>
                    </ol>
                    <p className="text-slate-500">
                        Si varias personas cuentan secciones distintas, cada una puede exportar su categoría, llenar su archivo y cargarlo por separado.
                    </p>
                </div>
            ),
        },
        {
            id: 'columnas',
            title: 'Columnas del archivo de stock',
            icon: <FileSpreadsheet size={20} />,
            content: (
                <div className="space-y-3 text-sm text-slate-600 leading-relaxed">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm border-collapse">
                            <thead>
                                <tr className="bg-slate-50 text-slate-500">
                                    <th className="p-2 font-bold border-b border-slate-100">Columna</th>
                                    <th className="p-2 font-bold border-b border-slate-100">Qué es</th>
                                    <th className="p-2 font-bold border-b border-slate-100">¿Se edita?</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr><td className="p-2 font-mono text-xs text-slate-700 border-b border-slate-50">sku</td><td className="p-2 border-b border-slate-50">Clave única del producto</td><td className="p-2 border-b border-slate-50"><strong>No</strong> — es lo que identifica cada fila</td></tr>
                                <tr><td className="p-2 font-mono text-xs text-slate-700 border-b border-slate-50">nombre</td><td className="p-2 border-b border-slate-50">Nombre del producto</td><td className="p-2 border-b border-slate-50">Solo informativa</td></tr>
                                <tr><td className="p-2 font-mono text-xs text-slate-700 border-b border-slate-50">stock_actual</td><td className="p-2 border-b border-slate-50">Stock que tiene el sistema</td><td className="p-2 border-b border-slate-50">Solo informativa</td></tr>
                                <tr><td className="p-2 font-mono text-xs text-slate-700">stock_nuevo</td><td className="p-2">Cantidad contada físicamente</td><td className="p-2"><strong>Sí</strong> — aquí escribes el stock real</td></tr>
                            </tbody>
                        </table>
                    </div>
                    <p className="text-slate-500">Puedes escribir decimales como <code className="bg-slate-100 px-1 rounded">12.5</code> o <code className="bg-slate-100 px-1 rounded">12,5</code>.</p>
                </div>
            ),
        },
        {
            id: 'catalogo',
            title: 'Agregar productos nuevos o editar precios',
            icon: <PackagePlus size={20} />,
            content: (
                <div className="space-y-3 text-sm text-slate-600 leading-relaxed">
                    <ol className="list-decimal list-inside space-y-2">
                        <li>En el modal <strong>Actualizar Inventario</strong>, elige la pestaña <strong>Catálogo completo</strong>.</li>
                        <li>Presiona <strong>Descargar catálogo</strong>: incluye todos los campos (nombre, categoría, precios, stock, unidad, etc.).</li>
                        <li>En Excel edita lo que necesites y <strong>agrega filas al final</strong> para los productos nuevos, con un SKU que no exista.</li>
                        <li>Guarda como CSV y presiona <strong>Subir y aplicar</strong>.</li>
                        <li>Los productos existentes se actualizan por SKU y los nuevos se crean automáticamente. Si escribes una categoría que no existe, también se crea.</li>
                    </ol>
                    <p className="text-slate-500">
                        Si el stock de un producto existente cambia en este archivo, queda registrado como movimiento de inventario igual que en el conteo.
                    </p>
                </div>
            ),
        },
        {
            id: 'errores',
            title: 'Errores comunes',
            icon: <AlertTriangle size={20} />,
            content: (
                <div className="space-y-3 text-sm text-slate-600 leading-relaxed">
                    <ul className="list-disc list-inside space-y-2">
                        <li><strong>“No existe un producto con el SKU…”:</strong> se modificó o borró la columna <code className="bg-slate-100 px-1 rounded">sku</code>. Vuelve a exportar y no toques esa columna.</li>
                        <li><strong>El archivo se guardó con otro formato:</strong> al guardar en Excel elige “CSV (delimitado por comas)”. Si se guardó como .xlsx, el sistema no lo leerá.</li>
                        <li><strong>SKU repetido:</strong> cada SKU debe aparecer una sola vez en el archivo; las filas repetidas se omiten.</li>
                        <li><strong>SKUs que Excel convierte a número:</strong> si un SKU empieza con ceros (<code className="bg-slate-100 px-1 rounded">00123</code>) o es un código largo, selecciona la columna <code className="bg-slate-100 px-1 rounded">sku</code> y dale formato de texto antes de guardar. Si aparece algo como <code className="bg-slate-100 px-1 rounded">7.5E+12</code>, el SKU fue dañado y la fila se omite.</li>
                        <li><strong>El stock no cambió:</strong> se ignoran las filas donde <code className="bg-slate-100 px-1 rounded">stock_nuevo</code> es igual al stock actual.</li>
                    </ul>
                </div>
            ),
        },
        {
            id: 'trazabilidad',
            title: '¿Queda registro de los cambios?',
            icon: <BookOpen size={20} />,
            content: (
                <div className="space-y-3 text-sm text-slate-600 leading-relaxed">
                    <p>
                        Sí. Cada cambio de stock genera un <strong>movimiento de inventario</strong> con su motivo (“Ajuste masivo por conteo físico” o “Ajuste por importación de catálogo”), y la operación completa queda en la <strong>bitácora de auditoría</strong> con el archivo utilizado y el resumen de resultados.
                    </p>
                    <p className="text-slate-500">
                        Puedes consultar los movimientos por producto desde el catálogo y la bitácora en Configuración → Auditoría.
                    </p>
                </div>
            ),
        },
    ];

    return (
        <div className="flex-1 bg-slate-50 p-6 md:p-8 overflow-y-auto w-full">
            <header className="mb-8">
                <h1 className="text-3xl font-black text-slate-800">Ayuda</h1>
                <p className="text-slate-500">Guías para aprovechar mejor WipPos.</p>
            </header>

            <div className="max-w-3xl flex flex-col gap-3">
                {sections.map(section => {
                    const isOpen = openId === section.id;
                    return (
                        <div key={section.id} className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
                            <button
                                onClick={() => setOpenId(isOpen ? null : section.id)}
                                className="w-full flex items-center justify-between gap-3 p-4 text-left hover:bg-slate-50/60 transition-colors"
                            >
                                <span className="flex items-center gap-3 font-bold text-slate-800">
                                    <span className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                                        {section.icon}
                                    </span>
                                    {section.title}
                                </span>
                                <ChevronDown size={20} className={`text-slate-400 transition-transform shrink-0 ${isOpen ? 'rotate-180' : ''}`} />
                            </button>
                            {isOpen && (
                                <div className="px-4 pb-4 pt-1 border-t border-slate-50">
                                    {section.content}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};
