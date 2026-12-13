import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { AppSettingsProvider } from '@/context/AppSettingsContext';
import { AuthProvider } from '@/context/AuthContext';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
        <AuthProvider>
            <AppSettingsProvider>
                <App />
            </AppSettingsProvider>
        </AuthProvider>
    </React.StrictMode>
);
