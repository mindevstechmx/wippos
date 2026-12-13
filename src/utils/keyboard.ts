export const isEditableElement = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) {
        return false;
    }

    if (target.isContentEditable) {
        return true;
    }

    const tag = target.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select';
};

export const sanitizeFreeText = (value: string | null | undefined, maxLength = 500): string | null => {
    if (!value) return null;
    const trimmed = value.trim().replace(/\s+/g, ' ').slice(0, maxLength);
    return trimmed || null;
};
