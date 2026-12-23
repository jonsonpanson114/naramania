import fs from 'fs';
import { downloadPDFBufferWithStatus } from '../src/utils/pdf_utils';
import { extractBiddingInfoFromPDF, extractBiddingInfoFromText } from '../src/services/gemini_service';
import { extractPdfText } from '../src/scrapers/common/pdf_text';
import { buildDateAuditSummary, buildIntelligenceSummary, readQualitySummary, writeQualitySummary } from '../src/lib/quality_summary';
import { extractProjectBrief } from '../src/services/gemini_service';
import { gatherProjectSource } from '../src/services/project_source';
import { sanitizeProjectBrief, selectBriefTargets } from '../src/scrapers/common/project_brief';
import type { BiddingItem } from '../src/types/bidding';

const RESULT_PATH = 'scraper_result.json';
const BATCH_SIZE = 50;

async function delay(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function supportsPdfExtraction(item: BiddingItem): boolean {
    return Boolean(item.pdfUrl && /\.pdf(?:$|\?)/i.test(item.pdfUrl));
}

function hasSummary(item: BiddingItem): boolean {
    return Boolean(item.description?.trim());
}

function parseMunicipalityEnvList(value?: string): Set<string> {
    if (!value) return new Set();

    return new Set(
        value
            .split(/[,\n]/)
            .map((entry) => entry.trim())
            .filter(Boolean),
    );
}

/** 公告ページやPDFから案件の中身を読み取る。1件の失敗で全体を止めない */
async function enrichProjectBriefs(items: BiddingItem[], allItems: BiddingItem[]) {
    const targets = selectBriefTargets(items, new Date());
    console.log(`[brief] 読み取り対象 ${targets.length}件`);
    let found = 0;
    let failed = 0;

    for (const [index, item] of targets.entries()) {
        const checkedAt = new Date().toISOString();
        try {
            const source = await gatherProjectSource(item);
            item.brief = source.noSource
                ? { checkedAt, found: false }
                : sanitizeProjectBrief(item.title, await extractProjectBrief(item, source), checkedAt);
            if (item.brief.found) found += 1;
        } catch (e: unknown) {
            // brief を書かずに残す。次の収集でもう一度読み取り対象になる
            failed += 1;
            console.error(`[brief] ${item.id}:`, e instanceof Error ? e.message : String(e));
        }
        if (index % 5 === 0) fs.writeFileSync(RESULT_PATH, JSON.stringify(allItems, null, 2));
        await delay(1500);
    }

    fs.writeFileSync(RESULT_PATH, JSON.stringify(allItems, null, 2), 'utf-8');
    console.log(`[brief] 中身を読み取れた案件 ${found} / ${targets.length}件`);
    if (failed > 0) console.warn(`::warning::[brief] ${failed}件はエラーで読めませんでした。次の収集で読み直します`);
}

async function main() {
    console.log('--- 🚀 Gemini Intelligence Processor ---');
    console.log('[Native PDF + JSON Schema Enforcement]');

    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY;
    if (!apiKey) {
        console.error('GOOGLE_GENERATIVE_AI_API_KEY is not set. Skipping AI augmentation.');
        return;
    }

    if (!fs.existsSync(RESULT_PATH)) {
        console.error('scraper_result.json not found!');
        return;
    }

    const rawData = fs.readFileSync(RESULT_PATH, 'utf-8');
    const items: BiddingItem[] = JSON.parse(rawData);

    const onlyMunicipalities = parseMunicipalityEnvList(process.env.SCRAPE_ONLY_MUNICIPALITIES);
    const exceptMunicipalities = parseMunicipalityEnvList(process.env.SCRAPE_EXCEPT_MUNICIPALITIES);
    if (onlyMunicipalities.size > 0) {
        console.log(`[intelligence] 対象自治体限定: ${Array.from(onlyMunicipalities).join(', ')}`);
    }
    if (exceptMunicipalities.size > 0) {
        console.log(`[intelligence] 除外自治体: ${Array.from(exceptMunicipalities).join(', ')}`);
    }

    await enrichProjectBriefs(
        items.filter((item) =>
            (onlyMunicipalities.size === 0 || onlyMunicipalities.has(item.municipality))
            && !exceptMunicipalities.has(item.municipality)),
        items,
    );

    // Target items:
    // 1. PDF exists, can be parsed, and AI summary has not been generated yet
    // 2. Existing summary exists but tags are still missing
    const targetItems = items.filter((item) =>
        (onlyMunicipalities.size === 0 || onlyMunicipalities.has(item.municipality))
        && !exceptMunicipalities.has(item.municipality)
        && ((supportsPdfExtraction(item) && !hasSummary(item))
            || (hasSummary(item) && (!item.tags || item.tags.length === 0)))
    );

    console.log(`Found ${targetItems.length} items requiring intelligence or tagging.`);

    if (targetItems.length === 0) {
        console.log('All items are up to date! Exiting.');
        return;
    }

    const batch = targetItems.slice(0, BATCH_SIZE);
    console.log(`Processing batch of ${batch.length} items...`);
    let augmentedCount = 0;
    let taggedCount = 0;
    let failedCount = 0;
    let missingPdfCount = 0;
    const augmentedAt = new Date().toISOString();

    for (let i = 0; i < batch.length; i++) {
        const item = batch[i];
        console.log(`\n[${i + 1}/${batch.length}] Processing: ${item.id} - ${item.title}`);
        
        try {
            if (supportsPdfExtraction(item) && !hasSummary(item)) {
                console.log(`⚡ Using Native PDF Multimodal API: ${item.pdfUrl}`);
                const { buffer: pdfBuffer, status } = await downloadPDFBufferWithStatus(item.pdfUrl!);
                if (pdfBuffer) {
                    let info = await extractBiddingInfoFromPDF(pdfBuffer);

                    if (!info?.description) {
                        console.log('↩ Native PDF extraction failed or returned no summary. Falling back to text extraction...');
                        const pdfText = await extractPdfText(item.pdfUrl!, 8);
                        if (pdfText) {
                            info = await extractBiddingInfoFromText(pdfText);
                        }
                    }

                    if (info) {
                        item.estimatedPrice = info.estimatedPrice || item.estimatedPrice;
                        item.winningContractor = info.winningContractor || item.winningContractor;
                        item.designFirm = info.designFirm || item.designFirm;
                        item.constructionPeriod = info.constructionPeriod || item.constructionPeriod;
                        item.description = info.description || item.description;
                        item.tags = info.tags || item.tags;
                        if (info.description?.trim()) {
                            item.isIntelligenceExtracted = true;
                            item.extractionSource = 'gemini';
                            augmentedCount++;
                        }
                        if (info.tags?.length) taggedCount++;
                        console.log(`✅ Extraction Success! Tags: ${item.tags?.join(', ')}`);
                    } else {
                        failedCount++;
                        console.log('⚠ Intelligence extraction returned no result.');
                    }
                } else if (status === 404 || status === 410) {
                    missingPdfCount++;
                    console.warn(`::warning::Skipping AI extraction because the source PDF returned HTTP ${status}.`);
                } else {
                    failedCount++;
                }
            } else if (hasSummary(item) && (!item.tags || item.tags.length === 0)) {
                console.log(`🏷️  Generating Tags from existing text...`);
                const info = await extractBiddingInfoFromText(item.description!);
                if (info && info.tags) {
                    item.tags = info.tags;
                    taggedCount++;
                    console.log(`✅ Tagging Success! Tags: ${item.tags.join(', ')}`);
                } else {
                    failedCount++;
                }
            }

            // Save frequently
            if (i % 5 === 0) fs.writeFileSync(RESULT_PATH, JSON.stringify(items, null, 2));

            await delay(2000); // Respect rate limits

        } catch (e: unknown) {
            failedCount++;
            console.error(`❌ Error processing ${item.id}:`, e instanceof Error ? e.message : String(e));
        }
    }

    fs.writeFileSync(RESULT_PATH, JSON.stringify(items, null, 2), 'utf-8');
    const existingQuality = readQualitySummary();
    // 引き継ぎたい項目を手で列挙すると、後から index.ts 側にフィールドを足した時に
    // 列挙漏れで静かに消える(実際 municipalityLastScraped と sourceCoverage が
    // ここで毎回消えており、自治体別の最終収集時刻がずっと空だった)。
    // スプレッドで丸ごと引き継ぎ、このスクリプトが更新する分だけ上書きする。
    writeQualitySummary({
        ...existingQuality,
        generatedAt: existingQuality?.generatedAt || augmentedAt,
        source: existingQuality?.source || 'augment_intelligence',
        keptCount: existingQuality?.keptCount ?? items.length,
        municipalityCount: existingQuality?.municipalityCount ?? new Set(items.map((item) => item.municipality)).size,
        oldestAnnouncementDate: existingQuality?.oldestAnnouncementDate ?? null,
        latestAnnouncementDate: existingQuality?.latestAnnouncementDate ?? null,
        dateAudit: buildDateAuditSummary(items),
        intelligence: buildIntelligenceSummary(items, augmentedAt),
    });

    console.log(`\nAI summaries added: ${augmentedCount}`);
    console.log(`Tags added: ${taggedCount}`);
    console.log(`Missing source PDFs skipped: ${missingPdfCount}`);
    console.log(`Failures: ${failedCount}`);

    const attemptedCount = batch.length - missingPdfCount;
    if (attemptedCount > 0 && augmentedCount === 0 && taggedCount === 0 && failedCount >= attemptedCount) {
        throw new Error(
            `AI augmentation failed for all ${attemptedCount} targeted items. Refusing to treat this run as successful.`,
        );
    }

    console.log('\n--- Batch Complete! ---');
}

main();
