import React from 'react';
import { SessionUser } from '@/types/auth';

const SESSION_KEY = 'wippos-session';
const OWNER_FALLBACK: SessionUser = { id: 'owner-local', name: 'Dueño', role: 'OWNER', active: true };

type AuthContextType = {
    user: SessionUser | null;
    isLoading: boolean;
    activeUsers: SessionUser[];
    refreshActiveUsers: () => Promise<void>;
    login: (userId: string, pin: string) => Promise<void>;
    logout: () => void;
};

const AuthContext = React.createContext<AuthContextType | undefined>(undefined);

const readSession = (): SessionUser | null => {
    try {
        const raw = localStorage.getItem(SESSION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as SessionUser;
        if (parsed?.id && (parsed?.role === 'OWNER' || parsed?.role === 'CASHIER')) {
            return parsed;
        }
        return null;
    } catch {
        return null;
    }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = React.useState<SessionUser | null>(() => readSession());
    const [activeUsers, setActiveUsers] = React.useState<SessionUser[]>([]);
    const [isLoading, setIsLoading] = React.useState(true);

    const refreshActiveUsers = React.useCallback(async () => {
        try {
            if (!(window as any).electronAPI?.getActiveUsers) {
                setActiveUsers([OWNER_FALLBACK]);
                setUser(prev => {
                    if (!prev) {
                        return prev;
                    }
                    if (prev.id === OWNER_FALLBACK.id) {
                        return prev;
                    }
                    localStorage.removeItem(SESSION_KEY);
                    return null;
                });
                return;
            }
            const users = await (window as any).electronAPI.getActiveUsers();
            if (Array.isArray(users) && users.length > 0) {
                setActiveUsers(users);
                setUser(prev => {
                    if (!prev) {
                        return prev;
                    }

                    const exactMatch = users.find((candidate: SessionUser) => candidate.id === prev.id);
                    if (exactMatch) {
                        localStorage.setItem(SESSION_KEY, JSON.stringify(exactMatch));
                        return exactMatch;
                    }

                    const sameRole = users.find((candidate: SessionUser) => candidate.role === prev.role);
                    if (sameRole) {
                        localStorage.setItem(SESSION_KEY, JSON.stringify(sameRole));
                        return sameRole;
                    }

                    localStorage.removeItem(SESSION_KEY);
                    return null;
                });
                return;
            }
            setActiveUsers([OWNER_FALLBACK]);
            setUser(prev => {
                if (!prev) {
                    return prev;
                }
                if (prev.id === OWNER_FALLBACK.id) {
                    return prev;
                }
                localStorage.removeItem(SESSION_KEY);
                return null;
            });
        } catch {
            setActiveUsers([OWNER_FALLBACK]);
            setUser(prev => {
                if (!prev) {
                    return prev;
                }
                if (prev.id === OWNER_FALLBACK.id) {
                    return prev;
                }
                localStorage.removeItem(SESSION_KEY);
                return null;
            });
        }
    }, []);

    React.useEffect(() => {
        const bootstrap = async () => {
            try {
                await refreshActiveUsers();
            } finally {
                setIsLoading(false);
            }
        };
        bootstrap();
    }, [refreshActiveUsers]);

    const login = React.useCallback(async (userId: string, pin: string) => {
        if (!(window as any).electronAPI?.loginWithPin) {
            const fallback: SessionUser = { id: 'owner-local', name: 'Dueño', role: 'OWNER' };
            setUser(fallback);
            localStorage.setItem(SESSION_KEY, JSON.stringify(fallback));
            return;
        }

        const logged = await (window as any).electronAPI.loginWithPin({ userId, pin });
        setUser(logged);
        localStorage.setItem(SESSION_KEY, JSON.stringify(logged));
    }, []);

    const logout = React.useCallback(() => {
        if (user && (window as any).electronAPI?.logout) {
            (window as any).electronAPI.logout({ userId: user.id }).catch((logoutError: any) => console.error('Logout call failed:', logoutError));
        }
        setUser(null);
        localStorage.removeItem(SESSION_KEY);
    }, [user]);

    return (
        <AuthContext.Provider value={{ user, isLoading, activeUsers, refreshActiveUsers, login, logout }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = (): AuthContextType => {
    const context = React.useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used inside AuthProvider');
    }
    return context;
};
