import React from 'react';
import { isEditableElement } from '@/utils/keyboard';

type UseNumericHotkeysParams = {
    enabled: boolean;
    onAppendDigit: (digit: string) => void;
    onDecimal?: () => void;
    onBackspace?: () => void;
    onClear?: () => void;
    onEnter?: () => void;
};

const extractDigit = (event: KeyboardEvent): string | null => {
    if (/^[0-9]$/.test(event.key)) {
        return event.key;
    }

    if (event.code.startsWith('Numpad')) {
        const digit = event.code.replace('Numpad', '');
        if (/^[0-9]$/.test(digit)) {
            return digit;
        }
    }

    return null;
};

export const useNumericHotkeys = ({
    enabled,
    onAppendDigit,
    onDecimal,
    onBackspace,
    onClear,
    onEnter,
}: UseNumericHotkeysParams) => {
    React.useEffect(() => {
        if (!enabled) {
            return;
        }

        const onKeyDown = (event: KeyboardEvent) => {
            if (isEditableElement(event.target)) {
                return;
            }

            const digit = extractDigit(event);
            if (digit !== null) {
                event.preventDefault();
                onAppendDigit(digit);
                return;
            }

            if (event.key === '.' || event.key === ',' || event.code === 'NumpadDecimal') {
                event.preventDefault();
                onDecimal?.();
                return;
            }

            if (event.key === 'Backspace') {
                event.preventDefault();
                onBackspace?.();
                return;
            }

            if (event.key === 'Escape') {
                event.preventDefault();
                onClear?.();
                return;
            }

            if (event.key === 'Enter' || event.code === 'NumpadEnter') {
                event.preventDefault();
                onEnter?.();
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [enabled, onAppendDigit, onBackspace, onClear, onDecimal, onEnter]);
};
