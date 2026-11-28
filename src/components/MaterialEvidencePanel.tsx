'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ExternalLink, FileSearch, LoaderCircle } from 'lucide-react';
import type { BiddingItem } from '@/types/bidding';
import { useMaterialKeywordsText } from '@/lib/use_material_keywords';
import {
    expandMaterialKeywords, materialProposalClues, materialPdfSource, parseMaterialKeywords, pdfPageLink,
    type MaterialEvidenceResult,
} from '@/lib/material_evidence';

export function MaterialEvidencePanel({ item }: { item: BiddingItem }) {
    const savedKeywords = useMaterialKeywordsText();
    const sourceUrl = materialPdfSource(item);
    const [draft, setDraft] = useState<string | null>(null);
    const value = draft ?? savedKeywords;
    const keywords = parseMaterialKeywords(value);
    const terms = expandMaterialKeywords(keywords);
    const clues = materialProposalClues(item, terms);
    const key = JSON.stringify([item.id, keywords]);
    const [response, setResponse] = useState<{ key: string; data: MaterialEvidenceResult } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const requestRef = useRef<AbortController | null>(null);
    const result = response?.key === key ? response.data : null;
    const proposalClues = result?.clues ?? clues;
    const rawKeywords = value.split(/[,、\n]/).map(word => word.trim()).filter(Boolean);
    const invalid = rawKeywords.length > 12 || rawKeywords.some(word => word.normalize('NFKC').length > 40);

    useEffect(() => () => requestRef.current?.abort(), []);

    async function search(event: FormEvent) {
        event.preventDefault();
        if (!keywords.length || invalid) return;
        requestRef.current?.abort();
        const controller = new AbortController();
        requestRef.current = controller;
        setLoading(true);
        setError(null);
        try {
            const res = await fetch('/api/material-evidence', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ itemId: item.id, keywords }),
                signal: controller.signal,
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || '資料を読み取れませんでした。再試行してください。');
            setResponse({ key, data });
        } catch (caught) {
            if (!controller.signal.aborted) {
                setError(caught instanceof Error ? caught.message : '資料を読み取れませんでした。再試行してください。');
            }
        } finally {
            if (!controller.signal.aborted) setLoading(false);
        }
    }

    return (
        <section id="material-evidence" className="paper-panel scroll-mt-5 p-2" aria-labelledby="material-evidence-title">
            <h2 id="material-evidence-title" className="paper-heading">商材の原本確認</h2>
            <div className="space-y-4 px-2 py-3 sm:px-3">
                <p className="text-sm leading-6 text-secondary">
                    登録されたPDFから、商材と同義語を探します。原本の抜粋と、要約から考える提案の手掛かりを分けて確認できます。
                </p>
                <form onSubmit={search} className="space-y-2">
                    <label htmlFor="material-evidence-keywords" className="block text-sm font-bold">調べる商材（カンマ区切り）</label>
                    <div className="flex flex-wrap items-start gap-2">
                        <input
                            id="material-evidence-keywords"
                            type="text"
                            value={value}
                            maxLength={600}
                            onChange={event => { setDraft(event.target.value); setError(null); }}
                            className="min-w-0 flex-1 rounded border border-border bg-white px-3 py-2 text-sm"
                            placeholder="可動間仕切り, トイレブース"
                            aria-describedby="material-evidence-help"
                        />
                        <button
                            type="submit"
                            disabled={loading || !sourceUrl || !keywords.length || invalid}
                            className="paper-button paper-button-primary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {loading ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <FileSearch size={16} aria-hidden="true" />}
                            {loading ? '原本を読み取り中' : 'PDFで確認する'}
                        </button>
                    </div>
                    <p id="material-evidence-help" className="text-xs leading-5 text-secondary">
                        12語まで、各40文字以内。この画面で入力した語は今回の確認に使います。PDFは最大12MB・先頭60ページが対象です。
                    </p>
                    {invalid && <p role="alert" className="text-sm text-amber-900">キーワードを12語以内、各40文字以内にしてください。</p>}
                </form>

                {terms.length > 0 && (
                    <details className="rounded border border-border bg-paper-tint/60 px-3 py-2 text-sm">
                        <summary className="cursor-pointer font-semibold">一緒に探す同義語</summary>
                        <ul className="mt-2 space-y-1 text-xs leading-5 text-secondary">
                            {terms.map(group => <li key={group.keyword}><strong>{group.keyword}</strong>　{group.terms.join(' / ')}</li>)}
                        </ul>
                    </details>
                )}
                {!sourceUrl && <p className="rounded bg-paper-tint p-3 text-sm leading-6">この案件にはPDFのリンクが登録されていません。資料欄の公式ページから原本をご確認ください。</p>}
                {error && <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-3 text-sm leading-6">{error}</p>}
                <div aria-live="polite" aria-busy={loading}>
                    {result && (
                        <div className="space-y-3">
                            <p className="rounded bg-paper-tint p-3 text-sm leading-6">{result.message}</p>
                            {result.totalPages > 0 && (
                                <p className="text-xs leading-5 text-secondary">
                                    読み取り範囲 {result.searchedPages} / {result.totalPages}ページ
                                    {result.truncated ? '（範囲の一部です。残りは原本でご確認ください）' : ''}
                                </p>
                            )}
                            {result.hits.length > 0 && (
                                <>
                                    <h3 className="text-base font-bold">原本PDFの一致箇所</h3>
                                    <p className="text-xs leading-5 text-secondary">同じPDFに別案件や複数の部屋が含まれることがあります。室名は同じ行に明記された場合のみ表示します。1ページ・1商材につき最初の一致を、最大36件表示します。</p>
                                    <ol className="space-y-3">
                                        {result.hits.map(hit => (
                                            <li key={`${hit.page}-${hit.keyword}`} className="rounded border border-border bg-white p-3">
                                                <div className="flex flex-wrap items-center gap-2 text-sm">
                                                    <span className="rounded bg-paper-tint px-2 py-0.5 font-bold text-accent">{hit.keyword}</span>
                                                    <span>一致語「{hit.matchedTerm}」</span>
                                                    {result.sourceUrl && (
                                                        <a href={pdfPageLink(result.sourceUrl, hit.page)} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 font-bold text-accent underline">
                                                            {hit.page}ページを開く <ExternalLink size={14} aria-hidden="true" />
                                                        </a>
                                                    )}
                                                </div>
                                                <blockquote className="mt-2 whitespace-pre-wrap border-l-2 border-accent/40 pl-3 text-sm leading-7 [overflow-wrap:anywhere]">{hit.excerpt}</blockquote>
                                                <p className="mt-2 text-xs text-secondary">{hit.room ? `原本に明記された室名　${hit.room}` : '部屋の特定はできていません。原本の図面・表と照合してください。'}</p>
                                            </li>
                                        ))}
                                    </ol>
                                    {result.hits.length === 36 && <p className="text-xs text-secondary">表示上限の36件に達しました。語を絞って再確認してください。</p>}
                                </>
                            )}
                        </div>
                    )}
                </div>
                {proposalClues.length > 0 && (
                    <div className="rounded border border-amber-200 bg-amber-50/60 p-3">
                        <h3 className="text-sm font-bold text-amber-950">提案の手掛かり（部材の採用は未確認）</h3>
                        <p className="mt-1 text-xs leading-5 text-secondary">案件名・要約・タグや、PDFにある用途名に基づく確認候補です。採用部材や使用する部屋を確定する根拠にはなりません。</p>
                        <ul className="mt-3 space-y-3">
                            {proposalClues.map(clue => (
                                <li key={`${clue.keyword}-${clue.page ?? 'summary'}`} className="text-sm leading-6">
                                    <p className="font-bold">{clue.keyword}　<span className="font-normal text-secondary">{clue.page ? 'PDFの用途名から確認する候補' : clue.basis === 'summary_match' ? '要約等に関連語あり' : '要約等の用途から確認する候補'}</span></p>
                                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{clue.excerpt}</p>
                                    {clue.reason && <p className="mt-1 text-xs text-secondary">{clue.reason}</p>}
                                    {clue.page && result?.sourceUrl && <a href={pdfPageLink(result.sourceUrl, clue.page)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-bold text-accent underline">{clue.page}ページの用途を確認 <ExternalLink size={14} aria-hidden="true" /></a>}
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>
        </section>
    );
}
