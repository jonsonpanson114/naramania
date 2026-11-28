import assert from 'node:assert/strict';
import {
    expandMaterialKeywords, findMaterialEvidence, materialPdfSource, materialProposalClues, materialPdfProposalClues,
    matchingMaterialTerms, parseMaterialKeywords, pdfPageLink,
} from '../src/lib/material_evidence';
import { isPublicPdfAddress, parseMaterialPdf, validateMaterialPdfUrl } from '../src/lib/material_pdf_server';
import { searchMaterialEvidence } from '../src/lib/material_evidence_server';
import { POST } from '../src/app/api/material-evidence/route';
import { loadPublishedProjects } from '../src/lib/project_catalog';
import type { BiddingItem } from '../src/types/bidding';

const item: BiddingItem = {
    id: 'fixture', title: '多目的室と便所の改修', municipality: '奈良市', type: '工事',
    announcementDate: '2026-11-01', status: '受付中',
    link: 'https://www.city.kashihara.nara.jp/example.html',
    pdfUrl: 'https://www.city.kashihara.nara.jp/example.pdf',
};

function fixturePdf(): Buffer {
    const texts = ['LED light fixture', 'Sliding wall fixture'];
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 700] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 700] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        ...texts.map(text => {
            const stream = `BT /F1 14 Tf 30 650 Td (${text}) Tj ET`;
            return `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
        }),
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((object, index) => {
        offsets.push(Buffer.byteLength(pdf));
        pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });
    const start = Buffer.byteLength(pdf);
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    pdf += offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
    pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
    return Buffer.from(pdf);
}

async function run() {
    assert.deepEqual(parseMaterialKeywords('可動間仕切り、トイレブース,可動間仕切り\nＬＥＤ'), ['可動間仕切り', 'トイレブース', 'LED']);
    const terms = expandMaterialKeywords(['可動間仕切り', 'トイレブース', '照明']);
    assert.ok(terms[0].terms.includes('スライディングウォール'));
    assert.ok(terms[1].terms.includes('便所ブース'));
    assert.deepEqual(matchingMaterialTerms('スライディング\nウォール　ＬＥＤ', ['可動間仕切り', '照明']), ['可動間仕切り', '照明']);
    const hits = findMaterialEvidence([
        { num: 2, text: '室名:多目的室 スライディングウォールを設置する。' },
        { num: 5, text: '室名:会議室\nこのページは別案件。\n便所ブースの修繕' },
        { num: 8, text: 'L E D 照明器具の交換' },
    ], terms);
    assert.equal(hits[0].page, 2);
    assert.equal(hits[0].room, '多目的室');
    assert.equal(hits[1].keyword, 'トイレブース');
    assert.equal(hits[1].room, undefined, '別行の部屋を一致箇所へ割り当てない');
    assert.equal(hits[2].page, 8);
    assert.equal(pdfPageLink(item.pdfUrl!, 5), item.pdfUrl + '#page=5');
    const clues = materialProposalClues(item, terms);
    assert.equal(clues.length, 2);
    assert.ok(clues.every(clue => clue.basis === 'related_use'));
    assert.ok(clues.every(clue => clue.reason?.includes('採用')));
    const pdfClues = materialPdfProposalClues([{ num: 3, text: '2階 多目的室' }], terms);
    assert.equal(pdfClues.length, 1);
    assert.equal(pdfClues[0].page, 3);
    assert.equal(pdfClues[0].basis, 'related_use');
    assert.equal(findMaterialEvidence([{ num: 3, text: '2階 多目的室' }], terms).length, 0, '用途名を部材の根拠へ昇格させない');
    const sourceOnly = { ...item, pdfUrl: undefined, link: 'https://www.city.kashihara.nara.jp/example.PDF?download=1' };
    assert.equal(materialPdfSource(sourceOnly), sourceOnly.link);
    assert.equal(materialPdfSource({ ...sourceOnly, link: item.link }), undefined);

    for (const address of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1', '100.64.0.1', '::1', '::ffff:127.0.0.1', 'fe80::1', '2001:db8::1']) {
        assert.equal(isPublicPdfAddress(address), false, address);
    }
    assert.equal(isPublicPdfAddress('8.8.8.8'), true);
    assert.equal(isPublicPdfAddress('2606:4700::1111'), true);
    for (const url of ['http://www.city.kashihara.nara.jp/a.pdf', 'https://localhost/a.pdf', 'https://127.0.0.1/a.pdf', 'https://www.city.kashihara.nara.jp.evil.test/a.pdf', 'https://user:pass@www.city.kashihara.nara.jp/a.pdf', 'https://www.city.kashihara.nara.jp:8443/a.pdf']) {
        assert.throws(() => validateMaterialPdfUrl(url), { name: 'Error' }, url);
    }
    assert.equal(validateMaterialPdfUrl(item.pdfUrl!).hostname, 'www.city.kashihara.nara.jp');
    const pdf = await parseMaterialPdf(fixturePdf());
    assert.equal(pdf.total, 2);
    assert.equal(pdf.pages.length, 2);
    assert.ok(pdf.pages[0].text.includes('LED'));
    assert.ok(pdf.pages[1].text.includes('Sliding wall'));

    const noPdf = await searchMaterialEvidence({ ...item, pdfUrl: undefined }, ['照明']);
    assert.equal(noPdf.status, 'no_pdf');
    const searched = await searchMaterialEvidence(sourceOnly, ['照明'], async url => {
        assert.equal(url, sourceOnly.link);
        return pdf;
    });
    assert.equal(searched.status, 'searched');
    assert.equal(searched.hits[0].page, 1);
    const imageOnly = await searchMaterialEvidence(item, ['照明'], async () => ({ pages: [{ num: 1, text: '' }], total: 1, truncated: false }));
    assert.equal(imageOnly.status, 'image_only');
    const failed = await searchMaterialEvidence(item, ['照明'], async () => { throw new Error('資料の取得失敗'); });
    assert.equal(failed.status, 'unavailable');
    const noMatch = await searchMaterialEvidence(item, ['照明'], async () => ({ pages: [{ num: 1, text: 'unrelated page' }], total: 80, truncated: true }));
    assert.equal(noMatch.status, 'searched');
    assert.equal(noMatch.hits.length, 0);
    assert.equal(noMatch.truncated, true);
    assert.ok(noMatch.message.includes('未採用を意味しません'));

    const request = (data: unknown) => new Request('http://localhost/api/material-evidence', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    assert.equal((await POST(request({ itemId: item.id, keywords: [] }))).status, 400);
    assert.equal((await POST(request({ itemId: item.id, keywords: ['a'.repeat(41)] }))).status, 400);
    assert.equal((await POST(request({ itemId: item.id, keywords: Array(13).fill('x') }))).status, 400);
    assert.equal((await POST(request({ itemId: 'fixture-not-in-catalog', keywords: ['照明'], url: 'http://127.0.0.1' }))).status, 404);
    assert.equal((await POST(request({ payload: 'x'.repeat(9000) }))).status, 413);
    const legacy = loadPublishedProjects().find(entry => !materialPdfSource(entry))!;
    assert.ok(legacy, '既存のPDFリンク無し案件を検証する');
    const legacyResponse = await POST(request({ itemId: legacy.id, keywords: ['可動間仕切り'] }));
    assert.equal(legacyResponse.status, 200);
    assert.equal((await legacyResponse.json()).status, 'no_pdf');
    console.log('PASS material evidence: synonyms, page/context/room evidence, separated proposal clues, PDF-link fallback, SSRF guards, real PDF parsing, image-only and failure states, bounded API input, legacy catalog.');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
