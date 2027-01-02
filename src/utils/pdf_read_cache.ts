import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
    extractAnnouncementTitleFromPDF,
    extractTargetedResultsFromPDF,
    type TargetedPdfResultInfo,
} from '../services/gemini_service';

/**
 * PDFをGeminiで読んだ結果の保存場所。
 *
 * 結果PDFは一度公表されると中身が変わらないのに、収集と照合のたびに全部読み直していた
 * (田原本町は同じ20種類を2026年12月に延べ2,506回)。中身が同じPDFの、調べ済みの案件は保存した答えを使う。
 * AIのエラーは保存しない。保存すると「読んだが情報なし」と区別できず、二度と読まれなくなる。
 */
const CACHE_PATH = path.join(process.cwd(), 'pdf_read_cache.json');

// 読み落としで永久に「見つからない」とならないよう、日を空けて何度かは読み直す
const MISS_RETRY_DAYS = 7;
const MAX_MISSES = 3;

type ResultAnswer = Omit<TargetedPdfResultInfo, 'title'> & { readAt: string; misses?: number };
type CacheEntry = {
    /** PDFの中身のハッシュ。差し替えられたら読み直す */
    sha: string;
    results?: Record<string, ResultAnswer>;
    /** 公告PDFから読んだ案件名。null は「読んだが案件名が無かった」 */
    announcementTitle?: string | null;
};
export type PdfReadCache = Record<string, CacheEntry>;

type Options = { cache?: PdfReadCache; today?: string };

let sharedCache: PdfReadCache | undefined;

/** 照合(audit)用。Geminiを呼ばず、収集が保存した答えだけを使う */
export function isPdfCacheOnly(): boolean {
    return process.env.PDF_CACHE_ONLY === '1';
}

function loadCache(): PdfReadCache {
    if (!sharedCache) {
        sharedCache = fs.existsSync(CACHE_PATH) ? JSON.parse(fs.readFileSync(CACHE_PATH, 'utf-8')) as PdfReadCache : {};
    }
    return sharedCache;
}

function saveCache(cache: PdfReadCache): void {
    if (cache !== sharedCache) return;
    fs.writeFileSync(CACHE_PATH, `${JSON.stringify(cache, null, 2)}\n`);
}

function todayInTokyo(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(new Date());
}

function entryFor(cache: PdfReadCache, pdfUrl: string, buffer: Buffer): CacheEntry {
    const sha = crypto.createHash('sha256').update(buffer).digest('hex');
    return cache[pdfUrl]?.sha === sha ? cache[pdfUrl] : { sha };
}

function needsReading(answer: ResultAnswer | undefined, today: string): boolean {
    if (!answer) return true;
    if (answer.found || (answer.misses ?? 1) >= MAX_MISSES) return false;
    return Date.parse(today) - Date.parse(answer.readAt) >= MISS_RETRY_DAYS * 86400000;
}

/** 結果PDFから案件ごとの結果を得る。まだ調べていない案件だけをGeminiに聞く */
export async function readTargetedResults(
    pdfUrl: string,
    buffer: Buffer,
    titles: string[],
    ask: typeof extractTargetedResultsFromPDF = extractTargetedResultsFromPDF,
    { cache = loadCache(), today = todayInTokyo() }: Options = {},
): Promise<TargetedPdfResultInfo[]> {
    const entry = entryFor(cache, pdfUrl, buffer);
    const answers = { ...entry.results };
    const pending = Array.from(new Set(titles)).filter(title => needsReading(answers[title], today));

    if (pending.length > 0 && !isPdfCacheOnly()) {
        const results = await ask(buffer, pending);
        if (results) {
            for (const title of pending) {
                const result = results.find(candidate => candidate.title === title);
                answers[title] = result?.found
                    ? { found: true, status: result.status, winningContractor: result.winningContractor, readAt: today }
                    : { found: false, readAt: today, misses: (answers[title]?.misses ?? 0) + 1 };
            }
            cache[pdfUrl] = { ...entry, results: answers };
            saveCache(cache);
        }
    }

    return titles.flatMap(title => {
        const answer = answers[title];
        return answer ? [{ title, found: answer.found, status: answer.status, winningContractor: answer.winningContractor }] : [];
    });
}

/** 公告PDFの案件名を得る。unread は、照合中で、収集がまだ読んでいないPDF */
export async function readAnnouncementTitle(
    pdfUrl: string,
    buffer: Buffer,
    ask: typeof extractAnnouncementTitleFromPDF = extractAnnouncementTitleFromPDF,
    { cache = loadCache() }: Options = {},
): Promise<{ title: string | null; unread?: boolean }> {
    const entry = entryFor(cache, pdfUrl, buffer);
    if (entry.announcementTitle) return { title: entry.announcementTitle };
    if (isPdfCacheOnly()) return { title: null, unread: entry.announcementTitle === undefined };

    const title = await ask(buffer);
    cache[pdfUrl] = { ...entry, announcementTitle: title };
    saveCache(cache);
    return { title };
}
