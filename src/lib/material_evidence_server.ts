import type { BiddingItem } from '@/types/bidding';
import {
    expandMaterialKeywords, findMaterialEvidence, materialProposalClues, materialPdfProposalClues, materialPdfSource,
    type MaterialEvidenceResult,
} from './material_evidence';
import { loadMaterialPdf, type MaterialPdfDocument } from './material_pdf_server';

export async function searchMaterialEvidence(
    item: BiddingItem,
    keywords: string[],
    loadDocument: (url: string) => Promise<MaterialPdfDocument> = loadMaterialPdf,
): Promise<MaterialEvidenceResult> {
    const terms = expandMaterialKeywords(keywords);
    const sourceUrl = materialPdfSource(item);
    const base = {
        terms, clues: materialProposalClues(item, terms),
        totalPages: 0, searchedPages: 0, truncated: false, hits: [],
    };
    if (!sourceUrl) {
        return { ...base, status: 'no_pdf', message: 'この案件にはPDFのリンクが登録されていません。公式ページの資料をご確認ください。' };
    }
    try {
        const pdf = await loadDocument(sourceUrl);
        const hasText = pdf.pages.some(page => /[\p{L}\p{N}]/u.test(page.text));
        const hits = findMaterialEvidence(pdf.pages, terms);
        const result = {
            ...base, totalPages: pdf.total, searchedPages: pdf.pages.length, truncated: pdf.truncated,
            sourceUrl, hits, clues: [...base.clues, ...materialPdfProposalClues(pdf.pages, terms)],
        };
        if (!hasText) {
            return { ...result, status: 'image_only', message: '文字を読み取れませんでした。画像PDFや図面の可能性があります。原本で目視確認してください。' };
        }
        return {
            ...result,
            status: 'searched',
            message: hits.length
                ? '登録されたPDFの読み取れる文字から一致箇所を確認しました。部屋・数量・採用条件は原本で照合してください。'
                : '読み取れた文字に一致はありませんでした。未採用を意味しません。図面・画像内の文字や別添資料も原本でご確認ください。',
        };
    } catch (error) {
        return {
            ...base, status: 'unavailable',
            message: error instanceof Error && /資料|PDF|取得|接続先|転送/.test(error.message)
                ? error.message : '資料を読み取れませんでした。原本リンクからご確認ください。',
        };
    }
}
