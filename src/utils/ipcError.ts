const IPC_ERROR_PREFIX = /^Error invoking remote method '[^']+':\s*/;

export const cleanIpcError = (error: unknown, fallback = 'Ocurrió un error inesperado.'): string => {
    const raw = (error instanceof Error ? error.message : String(error ?? '')) || '';
    if (raw.includes('Error invoking remote')) {
        return raw.replace(IPC_ERROR_PREFIX, '') || fallback;
    }
    return raw || fallback;
};
