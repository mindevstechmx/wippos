import React from 'react';
import { AppSettings, DEFAULT_APP_SETTINGS, normalizeAppSettings } from '@/types/appSettings';

type AppSettingsContextType = {
    settings: AppSettings;
    isLoading: boolean;
    updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
    reloadSettings: () => Promise<void>;
};

const SETTINGS_FALLBACK_KEY = 'wippos-app-settings-fallback';

const AppSettingsContext = React.createContext<AppSettingsContextType | undefined>(undefined);

const readFallback = (): AppSettings => {
    try {
        const raw = localStorage.getItem(SETTINGS_FALLBACK_KEY);
        if (!raw) {
            return DEFAULT_APP_SETTINGS;
        }
        return normalizeAppSettings(JSON.parse(raw));
    } catch {
        return DEFAULT_APP_SETTINGS;
    }
};

const writeFallback = (settings: AppSettings) => {
    localStorage.setItem(SETTINGS_FALLBACK_KEY, JSON.stringify(settings));
};

export const AppSettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [settings, setSettings] = React.useState<AppSettings>(() => readFallback());
    const [isLoading, setIsLoading] = React.useState(true);

    const reloadSettings = React.useCallback(async () => {
        const fallback = readFallback();
        setSettings(fallback);

        if (!(window as any).electronAPI?.getAppSettings) {
            setIsLoading(false);
            return;
        }

        try {
            const central = await (window as any).electronAPI.getAppSettings();
            const normalized = normalizeAppSettings(central);
            setSettings(normalized);
            writeFallback(normalized);
        } catch {
            setSettings(fallback);
        } finally {
            setIsLoading(false);
        }
    }, []);

    React.useEffect(() => {
        reloadSettings();
    }, [reloadSettings]);

    const updateSettings = React.useCallback(async (patch: Partial<AppSettings>) => {
        const next = normalizeAppSettings({ ...settings, ...patch });
        setSettings(next);
        writeFallback(next);

        if ((window as any).electronAPI?.updateAppSettings) {
            await (window as any).electronAPI.updateAppSettings(next);
        }
    }, [settings]);

    return (
        <AppSettingsContext.Provider value={{ settings, isLoading, updateSettings, reloadSettings }}>
            {children}
        </AppSettingsContext.Provider>
    );
};

export const useAppSettings = (): AppSettingsContextType => {
    const context = React.useContext(AppSettingsContext);
    if (!context) {
        throw new Error('useAppSettings must be used inside AppSettingsProvider');
    }
    return context;
};
