'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { parseFirmVisits, type FirmVisitsState } from '@/lib/firm_visits';

export const FIRM_VISITS_KEY = 'naramania_firm_visits';
const CHANGE_EVENT = 'naramania:firm-visits-changed';

function snapshot(): string {
    try {
        return window.localStorage.getItem(FIRM_VISITS_KEY) ?? '';
    } catch {
        return 'storage-unavailable';
    }
}

function subscribe(callback: () => void) {
    window.addEventListener(CHANGE_EVENT, callback);
    window.addEventListener('storage', callback);
    return () => {
        window.removeEventListener(CHANGE_EVENT, callback);
        window.removeEventListener('storage', callback);
    };
}

export function updateFirmVisits(update: (state: FirmVisitsState) => FirmVisitsState): void {
    const current = parseFirmVisits(window.localStorage.getItem(FIRM_VISITS_KEY));
    window.localStorage.setItem(FIRM_VISITS_KEY, JSON.stringify(update(current)));
    window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function useFirmVisits() {
    const raw = useSyncExternalStore(subscribe, snapshot, () => null);
    return useMemo(() => {
        try {
            return { ready: raw !== null, state: parseFirmVisits(raw), error: '' };
        } catch {
            return {
                ready: raw !== null, state: { version: 1, visits: [] } as FirmVisitsState,
                error: raw === 'storage-unavailable'
                    ? 'このブラウザでは訪問履歴を保存できません。保存設定を確認してください。'
                    : '訪問履歴の保存データを読み取れません。既存データを保護するため保存を停止しています。',
            };
        }
    }, [raw]);
}
