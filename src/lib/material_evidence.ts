import type { BiddingItem } from '@/types/bidding';

export const MATERIAL_KEYWORDS_STORAGE_KEY = 'naramania_alert_keywords';
export const MATERIAL_KEYWORDS_CHANGED = 'naramania-alert-keywords-changed';
export const DEFAULT_MATERIAL_KEYWORDS = ['サッシ', 'エレベーター'];
export const MAX_MATERIAL_KEYWORDS = 12;

const synonymGroups = [
    ['可動間仕切り', '可動間仕切', '移動間仕切り', '移動間仕切', 'スライディングウォール', 'スライディング・ウォール', 'スライディングウオール'],
    ['トイレブース', '便所ブース', '便房ブース', 'トイレ間仕切り', '便所間仕切り', '便所間仕切'],
    ['サッシ', 'アルミサッシ', 'アルミ窓', '窓枠'],
    ['エレベーター', 'エレベータ', '昇降機'],
    ['空調', '空気調和設備', 'エアコン', '冷暖房', '室外機'],
    ['換気', '換気設備', '換気扇'],
    ['照明', 'LED', '照明器具', '照明設備'],
    ['塗料', '塗装', 'ペンキ'],
    ['給排水', '給水設備', '排水設備', '給排水設備'],
    ['トイレ', '便所', '便器'],
    ['防水', '防水材', '防水工事'],
    ['建具', '扉', 'ドア'],
];

export type MaterialSearchTerm = { keyword: string; terms: string[] };
export type MaterialEvidenceHit = {
    page: number;
    keyword: string;
    matchedTerm: string;
    excerpt: string;
    room?: string;
};
export type MaterialProposalClue = {
    keyword: string;
    excerpt: string;
    basis: 'summary_match' | 'related_use';
    reason?: string;
    page?: number;
};
export type MaterialEvidenceResult = {
    status: 'searched' | 'unavailable' | 'no_pdf' | 'image_only';
    message: string;
    sourceUrl?: string;
    totalPages: number;
    searchedPages: number;
    truncated: boolean;
    hits: MaterialEvidenceHit[];
    terms: MaterialSearchTerm[];
    clues: MaterialProposalClue[];
};

export function parseMaterialKeywords(value: string): string[] {
    return [...new Set(value.split(/[,、\n]/).map(term => term.normalize('NFKC').trim()).filter(Boolean))]
        .filter(term => term.length <= 40)
        .slice(0, MAX_MATERIAL_KEYWORDS);
}

export function materialPdfSource(item: Pick<BiddingItem, 'pdfUrl' | 'link'>): string | undefined {
    if (item.pdfUrl) return item.pdfUrl;
    try {
        return /\.pdf$/i.test(new URL(item.link).pathname) ? item.link : undefined;
    } catch {
        return undefined;
    }
}

function compactText(value: string): string {
    return value.normalize('NFKC').toLocaleLowerCase('ja').replace(/\s+/g, '');
}

export function expandMaterialKeywords(keywords: string[]): MaterialSearchTerm[] {
    return keywords.map(keyword => {
        const group = synonymGroups.find(terms => terms.some(term => compactText(term) === compactText(keyword)));
        return { keyword, terms: [...new Set([keyword, ...(group || [])])] };
    });
}

export function matchingMaterialTerms(text: string, keywords: string[]): string[] {
    const normalized = compactText(text);
    return expandMaterialKeywords(keywords)
        .filter(group => group.terms.some(term => normalized.includes(compactText(term))))
        .map(group => group.keyword);
}

function findExcerpt(text: string, term: string): string | undefined {
    const normalized = text.normalize('NFKC');
    const positions: number[] = [];
    let compact = '';
    for (let index = 0; index < normalized.length; index++) {
        if (/\s/.test(normalized[index])) continue;
        const lowered = normalized[index].toLocaleLowerCase('ja');
        compact += lowered;
        for (let character = 0; character < lowered.length; character++) positions.push(index);
    }
    const start = compact.indexOf(compactText(term));
    if (start === -1) return undefined;
    const from = positions[start];
    const to = positions[start + compactText(term).length - 1] + 1;
    return normalized.slice(Math.max(0, from - 90), Math.min(normalized.length, to + 130)).trim();
}

export function findMaterialEvidence(
    pages: { num: number; text: string }[],
    terms: MaterialSearchTerm[],
): MaterialEvidenceHit[] {
    const hits: MaterialEvidenceHit[] = [];
    for (const page of pages) {
        for (const group of terms) {
            const term = group.terms.find(candidate => compactText(page.text).includes(compactText(candidate)));
            if (!term) continue;
            const excerpt = findExcerpt(page.text, term);
            if (!excerpt) continue;
            // 別行の室名を近接だけで割り当てると、別の部屋の仕様を混同する。
            const matchingLine = page.text.normalize('NFKC').split(/\r?\n/)
                .find(line => compactText(line).includes(compactText(term)));
            const roomMatch = matchingLine?.match(/(?:室名|部屋名)[ \t]*:[ \t]*([^\s、。:]{1,20}(?:室|所|場|庫))(?=\s|、|。|$)/);
            hits.push({
                page: page.num,
                keyword: group.keyword,
                matchedTerm: term,
                excerpt,
                ...(roomMatch ? { room: roomMatch[1].trim() } : {}),
            });
            if (hits.length >= 36) return hits;
        }
    }
    return hits;
}

export function materialProposalClues(item: BiddingItem, terms: MaterialSearchTerm[]): MaterialProposalClue[] {
    const summary = [item.title, item.description, item.brief?.summary, item.brief?.scale, ...(item.tags || [])]
        .filter(Boolean).join('\n');
    return terms.flatMap<MaterialProposalClue>(group => {
        const term = group.terms.find(candidate => compactText(summary).includes(compactText(candidate)));
        const excerpt = term ? findExcerpt(summary, term) : undefined;
        if (excerpt) return [{ keyword: group.keyword, excerpt, basis: 'summary_match' as const }];
        const relatedClue = relatedUseClue(summary, group);
        return relatedClue ? [relatedClue] : [];
    });
}

function relatedUseClue(text: string, group: MaterialSearchTerm): MaterialProposalClue | undefined {
    const partition = group.terms.includes('可動間仕切り');
    const relatedTerms = partition
        ? ['多目的室', '多目的ホール', '大会議室', '会議室']
        : group.terms.includes('トイレブース') ? ['トイレ', '便所', '便房'] : [];
    const relatedTerm = relatedTerms.find(candidate => compactText(text).includes(compactText(candidate)));
    const excerpt = relatedTerm ? findExcerpt(text, relatedTerm) : undefined;
    if (!excerpt) return undefined;
    return {
        keyword: group.keyword, excerpt, basis: 'related_use',
        reason: partition
            ? '部屋の分割・用途変更の検討余地を確認する手掛かりです。可動間仕切りの採用・数量を示すものではありません。'
            : '便房まわりの仕様を確認する手掛かりです。トイレブースの採用・数量を示すものではありません。',
    };
}

export function materialPdfProposalClues(
    pages: { num: number; text: string }[],
    terms: MaterialSearchTerm[],
): MaterialProposalClue[] {
    return terms.flatMap<MaterialProposalClue>(group => {
        const page = pages.find(page => relatedUseClue(page.text, group)
            && !group.terms.some(term => compactText(page.text).includes(compactText(term))));
        const clue = page ? relatedUseClue(page.text, group) : undefined;
        return clue && page ? [{ ...clue, page: page.num }] : [];
    });
}

export function pdfPageLink(sourceUrl: string, page: number): string {
    const url = new URL(sourceUrl);
    url.hash = `page=${page}`;
    return url.toString();
}
