import React, { useState, useEffect } from 'react';
import { POS } from './components/POS';
import { Dashboard } from './components/Dashboard';
import { ProductsCatalog } from './components/ProductsCatalog';
import { Reports } from './components/Reports';
import { Settings } from './components/Settings';
import { SalesHistory } from './components/SalesHistory';
import { LoginScreen } from './components/LoginScreen';
import { ShiftManagement } from './components/ShiftManagement';
import { CashMovements } from './components/CashMovements';
import { SetupWizard } from './components/SetupWizard';
import { SystemRequirementsWizard } from './components/SystemRequirementsWizard';
import { Customers } from './components/Customers';
import { Help } from './components/Help';
import { LayoutDashboard, ShoppingCart, PackageSearch, LineChart, SlidersHorizontal, ReceiptText, Wallet, WalletCards, Users, CircleHelp } from 'lucide-react';
import wipposMark from './assets/wippos-mark.svg';
import { useAppSettings } from '@/context/AppSettingsContext';
import { useAuth } from '@/context/AuthContext';
import { InstallationStatus } from '@/types/installation';

const App: React.FC = () => {
    const [currentRoute, setCurrentRoute] = useState<string>('/dashboard');
    const [installationStatus, setInstallationStatus] = useState<InstallationStatus | null>(null);
    const [isCheckingInstallation, setIsCheckingInstallation] = useState(true);
    const [requirementsApproved, setRequirementsApproved] = useState(false);
    const [isRefreshingUsers, setIsRefreshingUsers] = useState(false);
    const [logoutShift, setLogoutShift] = useState<any>(null);
    const { settings } = useAppSettings();
    const { user, isLoading, logout, refreshActiveUsers } = useAuth();
    const roleLabel = (role: string) => role === 'OWNER' ? 'Dueño' : 'Cajero';

    useEffect(() => {
        const loadInstallationStatus = async () => {
            try {
                if (!(window as any).electronAPI?.getInstallationStatus) {
                    setInstallationStatus({ completed: true, hasOwner: true, hasCashier: true, installedAt: null, businessName: 'WipPos' });
                    return;
                }
                const status = await (window as any).electronAPI.getInstallationStatus();
                setInstallationStatus(status);
            } finally {
                setIsCheckingInstallation(false);
            }
        };

        loadInstallationStatus();
    }, []);

    const handleInstallationCompleted = React.useCallback(async (status: InstallationStatus) => {
        setInstallationStatus(status);
        setIsRefreshingUsers(true);
        try {
            await refreshActiveUsers();
        } finally {
            setIsRefreshingUsers(false);
        }
    }, [refreshActiveUsers]);

    useEffect(() => {
        const handleHash = () => {
            const path = window.location.hash.replace('#', '') || '/dashboard';
            setCurrentRoute(path);
        };

        window.addEventListener('hashchange', handleHash);
        handleHash();
        return () => window.removeEventListener('hashchange', handleHash);
    }, []);

    const routes: Record<string, React.ReactNode> = {
        '/': <POS />,
        '/dashboard': <Dashboard />,
        '/products': <ProductsCatalog />,
        '/reports': <Reports />,
        '/sales': <SalesHistory />,
        '/shifts': <ShiftManagement />,
        '/cash-movements': <CashMovements />,
        '/customers': <Customers />,
        '/settings': <Settings />,
        '/help': <Help />,
    };

    const isRouteAllowed = (path: string): boolean => {
        if (!user) {
            return false;
        }
        const cashierCanSeeSalesHistory = user.role === 'CASHIER'
            ? Boolean(settings.allowCashierSalesHistory || user.permissions?.canViewHistory)
            : true;
        const cashierCanManageShifts = user.role === 'CASHIER'
            ? Boolean(settings.allowCashierShifts || user.permissions?.canCashInOut)
            : true;
        if (path === '/settings' && user.role !== 'OWNER') {
            return false;
        }
        if (path === '/reports' && user.role !== 'OWNER') {
            return false;
        }
        if (path === '/customers' && user.role !== 'OWNER') {
            return false;
        }
        if (path === '/sales' && !cashierCanSeeSalesHistory) {
            return false;
        }
        if (path === '/shifts' && !cashierCanManageShifts) {
            return false;
        }
        if (path === '/cash-movements' && !cashierCanManageShifts) {
            return false;
        }
        return true;
    };

    useEffect(() => {
        if (!isRouteAllowed(currentRoute)) {
            window.location.hash = '#/dashboard';
            setCurrentRoute('/dashboard');
        }
    }, [currentRoute, settings.allowCashierSalesHistory, settings.allowCashierShifts, settings.inventoryEnabled, user?.role, user?.permissions?.canViewHistory, user?.permissions?.canCashInOut]);

    const handleLogoutRequest = React.useCallback(async () => {
        if (!(window as any).electronAPI?.getOpenShift) {
            logout();
            return;
        }

        try {
            const openShift = await (window as any).electronAPI.getOpenShift();
            if (openShift) {
                setLogoutShift(openShift);
                return;
            }
        } catch {
            // Fallback to direct logout if shift state cannot be checked.
        }

        logout();
    }, [logout]);

    const confirmLogoutKeepingShift = React.useCallback(() => {
        setLogoutShift(null);
        logout();
    }, [logout]);

    const goToShiftClose = React.useCallback(() => {
        setLogoutShift(null);
        window.location.hash = '#/shifts';
        setCurrentRoute('/shifts');
    }, []);

    const renderMenu = () => {
        const menus = [
            { path: '/dashboard', icon: <LayoutDashboard size={24} />, label: 'Panel de control' },
            { path: '/', icon: <ShoppingCart size={24} />, label: 'Caja' },
            { path: '/products', icon: <PackageSearch size={24} />, label: 'Catálogo' },
            { path: '/sales', icon: <ReceiptText size={24} />, label: 'Ventas' },
            { path: '/customers', icon: <Users size={24} />, label: 'Clientes' },
            { path: '/shifts', icon: <Wallet size={24} />, label: 'Turnos/Caja' },
            { path: '/cash-movements', icon: <WalletCards size={24} />, label: 'Movimientos caja' },
            { path: '/reports', icon: <LineChart size={24} />, label: 'Reportes' },
            { path: '/settings', icon: <SlidersHorizontal size={24} />, label: 'Configuración' },
            { path: '/help', icon: <CircleHelp size={24} />, label: 'Ayuda' },
        ];

        const visibleMenus = menus.filter(menu => isRouteAllowed(menu.path));

        return (
            <aside className="w-[100px] lg:w-[280px] min-h-0 bg-white border-r border-slate-100 flex flex-col shadow-sm z-10 transition-all hidden md:flex">
                <div className="h-[80px] flex items-center justify-center lg:justify-start lg:px-8 border-b border-slate-100">
                    <div className="flex items-center gap-3 min-w-0">
                        <img src={wipposMark} alt="WipPos" className="h-10 w-10 shrink-0" />
                        <div className="min-w-0">
                            <div className="text-2xl font-black text-primary truncate">WipPos</div>
                            <div className="text-xs font-bold text-slate-400 truncate">
                                {settings.dailyReportSync.branchName || 'Sucursal principal'}
                            </div>
                        </div>
                    </div>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto">
                <nav className="py-6 flex flex-col gap-2 px-4">
                    {visibleMenus.map(menu => (
                        <a
                            key={menu.path}
                            href={`#${menu.path}`}
                            className={`flex items-center gap-4 h-[60px] px-4 rounded-2xl font-bold transition-all ${currentRoute === menu.path ? 'bg-primary text-white shadow-md shadow-primary/20' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}
                        >
                            {menu.icon}
                            <span className="hidden lg:block">{menu.label}</span>
                        </a>
                    ))}
                </nav>
                </div>
                {user && (
                    <div className="p-4 border-t border-slate-100">
                        <p className="text-xs text-slate-400 mb-2">Sesión activa</p>
                        <p className="font-bold text-slate-700 text-sm truncate">{user.name}</p>
                        <p className="text-xs text-slate-500 mb-3">{roleLabel(user.role)}</p>
                        <button onClick={handleLogoutRequest} className="w-full h-9 rounded-lg bg-slate-100 text-slate-600 font-bold">Cerrar sesión</button>
                    </div>
                )}
            </aside>
        );
    }

    if (isLoading || isCheckingInstallation || isRefreshingUsers) {
        return <div className="h-screen flex items-center justify-center text-slate-500">{isRefreshingUsers ? 'Preparando inicio de sesión...' : 'Cargando sesión...'}</div>;
    }

    if (!installationStatus?.completed) {
        if (!requirementsApproved) {
            return <SystemRequirementsWizard onContinue={() => setRequirementsApproved(true)} />;
        }
        return <SetupWizard onCompleted={handleInstallationCompleted} />;
    }

    if (!user) {
        return <LoginScreen />;
    }

    return (
        <div className="flex h-screen bg-slate-50 overflow-hidden font-sans">
            {renderMenu()}
            <main className="flex-1 min-w-0 flex overflow-hidden">
                {(isRouteAllowed(currentRoute) ? routes[currentRoute] : routes['/']) || <POS />}
            </main>
            {logoutShift && (
                <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl p-6">
                        <h3 className="text-2xl font-black text-slate-800 mb-2">Hay un turno abierto</h3>
                        <p className="text-slate-600 mb-4">
                            Puedes cerrar sesión y dejar el turno abierto para retomarlo después, o ir ahora a cerrar caja.
                        </p>
                        <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4 mb-5">
                            <p className="text-sm text-slate-500">Turno abierto por</p>
                            <p className="font-black text-slate-800">{logoutShift.user?.name || 'Usuario actual'}</p>
                            <p className="text-sm text-slate-500">
                                {logoutShift.openedAt ? new Date(logoutShift.openedAt).toLocaleString('es-MX') : ''}
                            </p>
                        </div>
                        <div className="grid gap-3">
                            <button
                                onClick={confirmLogoutKeepingShift}
                                className="h-11 rounded-xl bg-primary text-white font-bold"
                            >
                                Cerrar sesión y dejar turno abierto
                            </button>
                            <button
                                onClick={goToShiftClose}
                                className="h-11 rounded-xl bg-slate-800 text-white font-bold"
                            >
                                Ir a cerrar turno
                            </button>
                            <button
                                onClick={() => setLogoutShift(null)}
                                className="h-11 rounded-xl bg-slate-100 text-slate-600 font-bold"
                            >
                                Cancelar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default App;
