import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BiddingItem } from '@/types/bidding';

function readCatalog<T>(file: string, empty: T): T {
    const path = join(process.cwd(), file);
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as T : empty;
}

export function loadPublishedProjects(): BiddingItem[] {
    return readCatalog<BiddingItem[]>('scraper_result.json', []);
}

export function findPublishedProject(id: string, published = loadPublishedProjects()): BiddingItem | undefined {
    const current = published.find(item => item.id === id)
        ?? readCatalog<BiddingItem[]>('market_items.json', []).find(item => item.id === id);
    if (current) return current;
    const snapshots = readCatalog<Record<string, BiddingItem[]>>('municipality_snapshots.json', {});
    return Object.values(snapshots).flat().find(item => item.id === id);
}
