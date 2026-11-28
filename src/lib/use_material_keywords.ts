'use client';

import { useSyncExternalStore } from 'react';
import { DEFAULT_MATERIAL_KEYWORDS, MATERIAL_KEYWORDS_CHANGED, MATERIAL_KEYWORDS_STORAGE_KEY } from './material_evidence';

const defaults = DEFAULT_MATERIAL_KEYWORDS.join(', ');

function subscribe(onChange: () => void) {
    window.addEventListener('storage', onChange);
    window.addEventListener(MATERIAL_KEYWORDS_CHANGED, onChange);
    return () => {
        window.removeEventListener('storage', onChange);
        window.removeEventListener(MATERIAL_KEYWORDS_CHANGED, onChange);
    };
}

function readKeywords() {
    try {
        return window.localStorage.getItem(MATERIAL_KEYWORDS_STORAGE_KEY) ?? defaults;
    } catch {
        return defaults;
    }
}

export function useMaterialKeywordsText() {
    return useSyncExternalStore(subscribe, readKeywords, () => defaults);
}

export function saveMaterialKeywords(value: string) {
    window.localStorage.setItem(MATERIAL_KEYWORDS_STORAGE_KEY, value);
    window.dispatchEvent(new Event(MATERIAL_KEYWORDS_CHANGED));
}
