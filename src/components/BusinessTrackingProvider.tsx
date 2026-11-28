'use client';

import { useCallback, useEffect, useState } from 'react';
import { toJstDateKey } from '@/lib/jst_date';
import { EMPTY_BUSINESS_TRACKING, parseBusinessTracking, reconcileBusinessTracking, type BusinessProject, type BusinessTrackingState } from '@/lib/business_tracking';

const STORAGE_KEY = 'naramania_business_tracking_v1';
const CHANGE_EVENT = 'naramania-business-tracking-change';

function storedState(): BusinessTrackingState {
    return parseBusinessTracking(localStorage.getItem(STORAGE_KEY));
}

export function useBusinessTracking() {
    const [state, setState] = useState<BusinessTrackingState>(EMPTY_BUSINESS_TRACKING);
    const [items, setItems] = useState<BusinessProject[]>([]);
    const [ready, setReady] = useState(false);
    const [error, setError] = useState('');
    const [checking, setChecking] = useState(false);

    const update = useCallback(async (change: (previous: BusinessTrackingState) => BusinessTrackingState) => {
        try {
            const persist = () => {
                const next = change(storedState());
                localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
                setState(next);
                window.dispatchEvent(new Event(CHANGE_EVENT));
            };
            if (navigator.locks) await navigator.locks.request(STORAGE_KEY, persist);
            else persist();
            setError('');
            return true;
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : '保存できませんでした。ブラウザの保存設定を確認してください。');
            return false;
        }
    }, []);

    useEffect(() => {
        const sync = () => {
            try {
                setState(storedState());
                setReady(true);
                setError('');
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : '事業ウォッチを読み取れませんでした。');
            }
        };
        const onStorage = (event: StorageEvent) => {
            if (event.key === STORAGE_KEY || event.key === null) sync();
        };
        const timer = window.setTimeout(sync, 0);
        window.addEventListener(CHANGE_EVENT, sync);
        window.addEventListener('storage', onStorage);
        return () => {
            clearTimeout(timer);
            window.removeEventListener(CHANGE_EVENT, sync);
            window.removeEventListener('storage', onStorage);
        };
    }, []);

    const municipalities = Array.from(new Set(state.watches.map(watch => watch.municipality))).sort().join('|');
    const refresh = useCallback(async (signal?: AbortSignal) => {
        if (!municipalities) return;
        setChecking(true);
        try {
            const query = new URLSearchParams();
            municipalities.split('|').forEach(name => query.append('municipality', name));
            const response = await fetch(`/api/tracking?${query}`, { cache: 'no-store', signal });
            if (!response.ok) throw new Error('収集データの確認に失敗しました。再確認してください。');
            const body = await response.json() as { items: BusinessProject[] };
            if (!Array.isArray(body.items)) throw new Error('追跡用データを読み取れませんでした。');
            if (signal?.aborted) return;
            setItems(body.items);
            await update(previous => reconcileBusinessTracking(previous, body.items, new Date().toISOString()));
        } catch (cause) {
            if (!signal?.aborted) setError(cause instanceof Error ? cause.message : '更新を確認できませんでした。');
        } finally {
            if (!signal?.aborted) setChecking(false);
        }
    }, [municipalities, update]);

    useEffect(() => {
        if (!ready || !municipalities) return;
        const controller = new AbortController();
        let lastFocusCheck = Date.now();
        const check = () => { void refresh(controller.signal); };
        const timer = window.setTimeout(check, 0);
        const onFocus = () => {
            if (Date.now() - lastFocusCheck < 60_000) return;
            lastFocusCheck = Date.now();
            check();
        };
        const interval = window.setInterval(() => {
            try {
                const checked = storedState().lastCheckedAt;
                if (!checked || toJstDateKey(new Date(checked)) !== toJstDateKey()) check();
            } catch {
                // 保存エラーは手動再確認の経路で表示する。
            }
        }, 60_000);
        window.addEventListener('focus', onFocus);
        return () => {
            controller.abort();
            clearTimeout(timer);
            clearInterval(interval);
            window.removeEventListener('focus', onFocus);
        };
    }, [ready, municipalities, refresh]);

    return { state, items, ready, error, checking, update, refresh };
}
