import fs from 'fs';
import path from 'path';
import type { BiddingItem } from '@/types/bidding';
import { businessProject, type BusinessProject } from '@/lib/business_tracking';

function readItems(file: string): unknown {
    const filePath = path.join(process.cwd(), file);
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
}

export function loadBusinessTrackingItems(municipalities: string[]): BusinessProject[] {
    const selected = new Set(municipalities);
    if (!selected.size) return [];
    const snapshots = readItems('municipality_snapshots.json') as Record<string, BiddingItem[]> | null;
    const market = readItems('market_items.json') as BiddingItem[] | null;
    const published = readItems('scraper_result.json') as BiddingItem[] | null;
    const items = new Map<string, BusinessProject>();
    for (const item of [...Object.values(snapshots ?? {}).flat(), ...(market ?? []), ...(published ?? [])]) {
        if (selected.has(item.municipality)) items.set(item.id, businessProject(item));
    }
    return Array.from(items.values());
}
