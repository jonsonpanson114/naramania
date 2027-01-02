import assert from 'node:assert/strict';
import { extractBiddingInfoFromText, extractTargetedResultsFromPDF } from '../src/services/gemini_service';
import { readAnnouncementTitle, readTargetedResults, type PdfReadCache } from '../src/utils/pdf_read_cache';

// 2026年12月、田原本町の同じ結果PDF20種類を延べ2,506回Geminiに読ませていた。
// 同じPDFを読み直さないことと、エラーや読み落としを「読み終えた」と扱わないことを確かめる。

const URL = 'https://example.jp/result.pdf';
const PDF = Buffer.from('pdf-v1');
const found = (title: string) => ({ title, found: true, status: '落札', winningContractor: '株式会社テスト' });

async function verifyCache() {
    const cache: PdfReadCache = {};
    const asked: string[][] = [];
    const ask = async (_buffer: Buffer, titles: string[]) => {
        asked.push(titles);
        return titles.map(title => title === '無い案件' ? { title, found: false } : found(title));
    };
    const read = (titles: string[], today: string, buffer = PDF) => readTargetedResults(URL, buffer, titles, ask, { cache, today });

    // 1) 同じPDF・同じ案件は読み直さず、増えた案件だけを聞く
    assert.equal((await read(['A', '無い案件'], '2027-01-04'))[0].winningContractor, '株式会社テスト');
    assert.deepEqual((await read(['A', '無い案件'], '2027-01-04')).map(result => result.found), [true, false]);
    assert.equal(asked.length, 1, '2回目はGeminiを呼ばない');
    await read(['A', 'B'], '2027-01-05');
    assert.deepEqual(asked[1], ['B'], '増えた案件だけを聞く');

    // 2) 見つからなかった案件は7日あけて、合計3回まで読む
    await read(['無い案件'], '2027-01-10');
    assert.equal(asked.length, 2);
    await read(['無い案件'], '2027-01-11');
    await read(['無い案件'], '2027-01-18');
    await read(['無い案件'], '2027-03-01');
    assert.equal(asked.length, 4, '3回読んで無ければ終わりにする');

    // 3) PDFが差し替えられたら読み直す
    await read(['A'], '2027-03-02', Buffer.from('pdf-v2'));
    assert.deepEqual(asked[4], ['A']);

    // 4) AIのエラーは保存せず、次の回で読み直す
    const errorCache: PdfReadCache = {};
    assert.deepEqual(await readTargetedResults(URL, PDF, ['A'], async () => null, { cache: errorCache }), []);
    assert.deepEqual(errorCache, {}, 'エラーは記録に残さない');
    await assert.rejects(readAnnouncementTitle(URL, PDF, async () => { throw new Error('停止中'); }, { cache: errorCache }));
    assert.deepEqual(errorCache, {});

    // 5) 公告の案件名も1回だけ読む
    const titleCache: PdfReadCache = {};
    let titleReads = 0;
    const askTitle = async () => { titleReads++; return '町営住宅改修工事'; };
    await readAnnouncementTitle(URL, PDF, askTitle, { cache: titleCache });
    assert.equal((await readAnnouncementTitle(URL, PDF, askTitle, { cache: titleCache })).title, '町営住宅改修工事');
    assert.equal(titleReads, 1);

    // 6) 照合ではGeminiを呼ばない。未読と「読んだが案件名が無い」は区別する
    process.env.PDF_CACHE_ONLY = '1';
    try {
        const never = async () => { throw new Error('照合でGeminiを呼んだ'); };
        assert.equal((await readTargetedResults(URL, PDF, ['A', '未読'], never, { cache: { ...cache } })).length, 0, 'v1のPDFは差し替え済みなので未読');
        assert.equal((await readAnnouncementTitle(URL, PDF, never, { cache: titleCache })).title, '町営住宅改修工事');
        assert.deepEqual(await readAnnouncementTitle(URL, PDF, never, { cache: {} }), { title: null, unread: true });
        const empty: PdfReadCache = {};
        delete process.env.PDF_CACHE_ONLY;
        await readAnnouncementTitle(URL, PDF, async () => null, { cache: empty });
        process.env.PDF_CACHE_ONLY = '1';
        assert.deepEqual(await readAnnouncementTitle(URL, PDF, never, { cache: empty }), { title: null, unread: false });
    } finally {
        delete process.env.PDF_CACHE_ONLY;
    }
}

// 7) PDFは読み違えの少ないモデル、文章だけのものは安いモデルで読む
async function verifyModels() {
    const realFetch = globalThis.fetch;
    const realKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    let calls: string[] = [];
    const respond = (value: unknown, unavailable: string[] = []) => {
        calls = [];
        globalThis.fetch = async (input) => {
            const model = String(input).match(/models\/([^:]+):/)?.[1] ?? '';
            calls.push(model);
            const missing = unavailable.includes(model);
            return new Response(JSON.stringify(missing
                ? { error: { code: 404, message: 'model not found', status: 'NOT_FOUND' } }
                : { candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(value) }] }, finishReason: 'STOP' }] },
            ), { status: missing ? 404 : 200, headers: { 'Content-Type': 'application/json' } });
        };
    };
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'dummy';
    try {
        respond({ results: [{ title: '校舎 改修工事（１期）', found: true, winningContractor: '株式会社テスト' }] });
        assert.deepEqual(
            await extractTargetedResultsFromPDF(PDF, ['校舎改修工事(1期)']),
            [{ title: '校舎改修工事(1期)', found: true, winningContractor: '株式会社テスト' }],
            '空白や全角半角の違いで取りこぼさない',
        );
        assert.deepEqual(calls, ['gemini-3.8-flash']);

        respond({ results: [] }, ['gemini-3.8-flash']);
        assert.deepEqual(await extractTargetedResultsFromPDF(PDF, ['A']), [{ title: 'A', found: false }]);
        assert.deepEqual(calls, ['gemini-3.8-flash', 'gemini-3.6-flash'], '本命が無くなっても止まらない');

        respond({ description: '概要' });
        await extractBiddingInfoFromText('本文');
        assert.deepEqual(calls, ['gemini-3.5-flash-lite']);
    } finally {
        globalThis.fetch = realFetch;
        if (realKey === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
        else process.env.GOOGLE_GENERATIVE_AI_API_KEY = realKey;
    }
}

verifyCache().then(verifyModels).then(() => {
    console.log('PDFの読み取り保存の検証: 7 scenarios passed (使い回し・読み落とし・差し替え・エラー・案件名・照合・モデルの選び方)');
}).catch((error) => {
    console.error(error);
    process.exit(1);
});
