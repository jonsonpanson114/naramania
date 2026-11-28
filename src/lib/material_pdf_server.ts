import { lookup } from 'node:dns/promises';
import https from 'node:https';
import { isIP } from 'node:net';
import { PDFParse } from 'pdf-parse';
import { getData } from 'pdf-parse/worker';
import { MUNICIPALITY_SOURCES } from './municipality_sources';

export const MAX_MATERIAL_PDF_BYTES = 12 * 1024 * 1024;
export const MAX_MATERIAL_PDF_PAGES = 60;
const MAX_TEXT_CHARACTERS = 1_000_000;
const REQUEST_TIMEOUT = 15_000;
const PDF_TIMEOUT = 15_000;
const CACHE_TTL = 15 * 60_000;

export type MaterialPdfDocument = {
    pages: { num: number; text: string }[];
    total: number;
    truncated: boolean;
};

const officialHosts = new Set(MUNICIPALITY_SOURCES.flatMap(group =>
    group.sources.map(source => new URL(source.url).hostname)));
const documents = new Map<string, { expires: number; value: MaterialPdfDocument }>();
const pending = new Map<string, Promise<MaterialPdfDocument>>();

export function validateMaterialPdfUrl(value: string): URL {
    const url = new URL(value);
    const governmentHost = /^(?:www\.)?(?:city|town|vill)\.[a-z-]+\.nara\.jp$/.test(url.hostname)
        || /^(?:www\.)?(?:city|town|vill)\.[a-z-]+\.lg\.jp$/.test(url.hostname);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')
        || (!officialHosts.has(url.hostname) && !governmentHost)) {
        throw new Error('取得対象外の資料URLです。公式ページから原本をご確認ください。');
    }
    url.hash = '';
    return url;
}

export function isPublicPdfAddress(address: string): boolean {
    if (isIP(address) === 4) {
        const [a, b] = address.split('.').map(Number);
        return !(a === 0 || a === 10 || a === 127 || a >= 224
            || (a === 100 && b >= 64 && b <= 127)
            || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
            || (a === 192 && (b === 0 || b === 168))
            || (a === 198 && (b === 18 || b === 19 || b === 51))
            || (a === 203 && b === 0));
    }
    return isIP(address) === 6 && /^[23]/i.test(address)
        && !/^2001:(?:db8|0:|10:|20:)/i.test(address);
}

async function downloadMaterialPdf(value: string, redirects = 0): Promise<Buffer> {
    const url = validateMaterialPdfUrl(value);
    const addresses = await lookup(url.hostname, { all: true, verbatim: true });
    if (!addresses.length || addresses.some(entry => !isPublicPdfAddress(entry.address))) {
        throw new Error('資料の接続先を確認できませんでした。公式ページから原本をご確認ください。');
    }
    return new Promise((resolve, reject) => {
        const request = https.get(url, {
            agent: false,
            headers: { 'User-Agent': 'naramania-document-search/1.0', Accept: 'application/pdf' },
            // DNS検証時のIPへ固定し、再名前解決による内部アドレスへの接続を防ぐ。
            lookup: (_hostname, options, callback) => {
                if (options.all) callback(null, addresses);
                else callback(null, addresses[0].address, addresses[0].family);
            },
        }, response => {
            const status = response.statusCode || 0;
            if (status >= 300 && status < 400 && response.headers.location) {
                response.resume();
                if (redirects >= 2) return reject(new Error('資料の転送が多いため取得できませんでした。'));
                const next = new URL(response.headers.location, url);
                if (next.hostname !== url.hostname) return reject(new Error('別サイトへの転送が必要な資料です。原本を直接ご確認ください。'));
                downloadMaterialPdf(next.toString(), redirects + 1).then(resolve, reject);
                return;
            }
            if (status !== 200) {
                response.resume();
                return reject(new Error(`資料を取得できませんでした（HTTP ${status}）。原本リンクからご確認ください。`));
            }
            if (Number(response.headers['content-length']) > MAX_MATERIAL_PDF_BYTES) {
                response.destroy();
                return reject(new Error('資料が12MBを超えています。原本を直接ご確認ください。'));
            }
            const chunks: Buffer[] = [];
            let size = 0;
            response.on('data', (chunk: Buffer) => {
                size += chunk.length;
                if (size > MAX_MATERIAL_PDF_BYTES) {
                    request.destroy(new Error('資料が12MBを超えています。原本を直接ご確認ください。'));
                    return;
                }
                chunks.push(chunk);
            });
            response.on('error', reject);
            response.on('end', () => {
                const data = Buffer.concat(chunks);
                if (!data.subarray(0, 1024).includes(Buffer.from('%PDF-'))) {
                    reject(new Error('リンク先がPDFではありません。原本を直接ご確認ください。'));
                    return;
                }
                resolve(data);
            });
        });
        const timer = setTimeout(() => request.destroy(new Error('資料の取得がタイムアウトしました。時間をおいて再試行してください。')), REQUEST_TIMEOUT);
        request.once('close', () => clearTimeout(timer));
        request.on('error', reject);
    });
}

export async function parseMaterialPdf(data: Buffer): Promise<MaterialPdfDocument> {
    if (data.length > MAX_MATERIAL_PDF_BYTES) throw new Error('資料が12MBを超えています。');
    PDFParse.setWorker(getData());
    const parser = new PDFParse({ data, isEvalSupported: false, useSystemFonts: false });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const result = await Promise.race([
            parser.getText({ first: MAX_MATERIAL_PDF_PAGES, pageJoiner: '' }),
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => {
                    void parser.destroy();
                    reject(new Error('PDFの読み取りがタイムアウトしました。原本を直接ご確認ください。'));
                }, PDF_TIMEOUT);
            }),
        ]);
        let remaining = MAX_TEXT_CHARACTERS;
        const pages = result.pages.map(page => {
            const text = page.text.slice(0, Math.max(remaining, 0));
            remaining -= page.text.length;
            return { num: page.num, text };
        });
        return { pages, total: result.total, truncated: result.total > MAX_MATERIAL_PDF_PAGES || remaining < 0 };
    } finally {
        if (timer) clearTimeout(timer);
        await parser.destroy();
    }
}

export async function loadMaterialPdf(value: string): Promise<MaterialPdfDocument> {
    const key = validateMaterialPdfUrl(value).toString();
    const cached = documents.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    const existing = pending.get(key);
    if (existing) return existing;
    if (pending.size >= 2) throw new Error('資料を読み取り中です。少し待ってから再試行してください。');
    const work = downloadMaterialPdf(key).then(parseMaterialPdf);
    pending.set(key, work);
    try {
        const value = await work;
        documents.delete(key);
        if (documents.size >= 8) documents.delete(documents.keys().next().value!);
        documents.set(key, { value, expires: Date.now() + CACHE_TTL });
        return value;
    } finally {
        pending.delete(key);
    }
}
