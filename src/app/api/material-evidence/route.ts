import { NextResponse } from 'next/server';
import { findPublishedProject } from '@/lib/project_catalog';
import { MAX_MATERIAL_KEYWORDS } from '@/lib/material_evidence';
import { searchMaterialEvidence } from '@/lib/material_evidence_server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function json(value: unknown, status = 200) {
    return NextResponse.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
    if (Number(request.headers.get('content-length')) > 8192) return json({ error: '検索条件が長すぎます。' }, 413);
    let input: unknown;
    try {
        // Content-Lengthのないリクエストも読み取り量を制限する。
        const reader = request.body?.getReader();
        if (!reader) return json({ error: '検索条件を入力してください。' }, 400);
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                size += value.byteLength;
                if (size > 8192) {
                    await reader.cancel();
                    return json({ error: '検索条件が長すぎます。' }, 413);
                }
                chunks.push(value);
            }
        } finally {
            reader.releaseLock();
        }
        input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
        return json({ error: '検索条件を読み取れませんでした。' }, 400);
    }
    if (!input || typeof input !== 'object' || !('itemId' in input) || !('keywords' in input)) {
        return json({ error: '案件と商材キーワードを指定してください。' }, 400);
    }
    const { itemId, keywords } = input;
    if (typeof itemId !== 'string' || itemId.length > 1000 || !Array.isArray(keywords)
        || !keywords.length || keywords.length > MAX_MATERIAL_KEYWORDS
        || keywords.some(word => typeof word !== 'string' || !word.trim() || word.length > 40)) {
        return json({ error: 'キーワードは1〜12語、各40文字以内で指定してください。' }, 400);
    }
    let item;
    try {
        item = findPublishedProject(itemId);
    } catch {
        return json({ error: '案件データを読み取れませんでした。時間をおいて再試行してください。' }, 503);
    }
    if (!item) return json({ error: '案件が見つかりません。案件一覧から開き直してください。' }, 404);
    return json(await searchMaterialEvidence(item, keywords));
}
