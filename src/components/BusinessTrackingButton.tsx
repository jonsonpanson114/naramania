'use client';

import Link from 'next/link';
import type { BiddingItem } from '@/types/bidding';
import { addBusinessWatch, businessProject, matchBusinessProject } from '@/lib/business_tracking';
import { useBusinessTracking } from '@/components/BusinessTrackingProvider';

export function BusinessTrackingButton({ item }: { item: BiddingItem }) {
    const { state, ready, error, update } = useBusinessTracking();
    const project = businessProject(item);
    const watched = state.watches.some(watch => matchBusinessProject(watch, project) === 'confirmed');
    return (
        <div>
            {watched ? (
                <Link href="/tracking" className="paper-button">事業ウォッチ登録済み</Link>
            ) : (
                <button type="button" className="paper-button" disabled={!ready} onClick={() => update(previous => addBusinessWatch(previous, project, new Date().toISOString()))}>
                    施設・事業をウォッチ
                </button>
            )}
            {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
        </div>
    );
}
