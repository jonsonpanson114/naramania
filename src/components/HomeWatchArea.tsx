'use client';

import Link from 'next/link';
import { Pin } from 'lucide-react';
import { BusinessTrackingPanel } from '@/components/BusinessTrackingPanel';
import { useBusinessTracking } from '@/components/BusinessTrackingProvider';
import { PinnedFirmsHomePanel } from '@/components/PinnedFirmsHomePanel';
import { WatchResultsPanel } from '@/components/WatchResultsPanel';
import type { FirmProfile } from '@/lib/firms_directory';
import { usePinnedFirms } from '@/lib/pinned_firms';
import { useWatchedIds } from '@/lib/watchlist';
import type { BiddingItem } from '@/types/bidding';

/**
 * トップの「自分で登録したもの」置き場。
 * 登録があるものだけ枠を出し、無いものは1行の案内にまとめる。
 * 以前は未登録でも空の枠が3つ並び、スマホでは最初の画面の半分以上を占めていた。
 */
export function HomeWatchArea({ items, firms }: { items: BiddingItem[]; firms: FirmProfile[] }) {
    const { state, error } = useBusinessTracking();
    const { pinnedKeys } = usePinnedFirms();
    const watchedIds = useWatchedIds();

    const hasBusiness = state.watches.length > 0 || Boolean(error);
    const hasPins = firms.some(firm => pinnedKeys.includes(firm.key));
    const hasWatches = items.some(item => watchedIds.includes(item.id));
    const missing = [
        !hasPins && { href: '/firms', label: 'よく行く設計事務所' },
        !hasWatches && { href: '/search', label: '結果を知りたい案件' },
        !hasBusiness && { href: '/tracking', label: '施設・事業' },
    ].filter((entry): entry is { href: string; label: string } => Boolean(entry));

    return (
        <div className="home-watch-area">
            {hasBusiness && <BusinessTrackingPanel compact />}
            {hasPins && <PinnedFirmsHomePanel firms={firms} />}
            {hasWatches && <WatchResultsPanel items={items} />}
            {missing.length > 0 && (
                <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-1 text-[13px] leading-6 text-secondary">
                    <span className="inline-flex items-center gap-1"><Pin size={13} aria-hidden /> 登録するとここに動きが出ます</span>
                    {missing.map(entry => (
                        <Link key={entry.href} href={entry.href} className="font-bold text-accent underline underline-offset-2">{entry.label}</Link>
                    ))}
                </p>
            )}
        </div>
    );
}
