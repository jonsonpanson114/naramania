import assert from 'node:assert/strict';
import { parseFirmVisits, prepareFirmVisit, recordFirmVisit, setVisitTaskDone, validVisitDate, visitsForFirm } from '../src/lib/firm_visits';
import type { FirmProfile, FirmTimelineEntry } from '../src/lib/firms_directory';

const entry = (id: string, date: string, status = '受付中'): FirmTimelineEntry => ({
    id, date, status, area: '奈良', source: '奈良市', title: `${id}設計業務`, href: `/project/${id}`,
    external: false, fitLevel: 'general', fitLabel: '確認', isTarget: false,
});
const firm: FirmProfile = {
    key: 'テスト設計', name: 'テスト設計', naraCount: 1, osakaCount: 0, newsCount: 0,
    targetCount: 0, latestDate: '2026-11-01', entries: [entry('known', '2026-11-01')],
};
let checks = 0;
const check = (label: string, run: () => void) => {
    run();
    checks += 1;
    console.log(`PASS ${label}`);
};

check('未登録では全件を訪問後の新着と判定しない', () => {
    const prepared = prepareFirmVisit(firm, [], '2026-11-28');
    assert.equal(prepared.previous, undefined);
    assert.equal(prepared.datedEntries.length, 0);
    assert.equal(prepared.changes.length, 0);
});

const first = recordFirmVisit(parseFirmVisits(null), firm, {
    date: '2026-11-10', memo: '仕様を確認した', homework: '図面を持参\n\n見積を確認',
}, '2026-11-10T02:00:00.000Z');
check('日付・メモ・宿題と比較基準を保存し再読み込みできる', () => {
    const loaded = parseFirmVisits(JSON.stringify(first));
    assert.equal(loaded.visits[0].memo, '仕様を確認した');
    assert.equal(loaded.visits[0].tasks.length, 2);
    assert.equal(loaded.visits[0].snapshot[0].status, '受付中');
});

const updatedFirm = { ...firm, entries: [
    entry('known', '2026-11-01', '落札'), entry('new', '2026-11-11', '落札'),
    entry('same-day', '2026-11-10', '落札'), entry('late-report', '2026-10-01', '落札'),
    entry('future', '2026-12-01'),
] };
check('同日・未来・古い資料を訪問後の日付に含めず古い結果更新も拾う', () => {
    const prepared = prepareFirmVisit(updatedFirm, first.visits, '2026-11-28');
    assert.deepEqual(prepared.datedEntries.map(item => item.id), ['new']);
    assert(prepared.changes.some(change => change.entry.id === 'known' && change.reason.includes('受付中 → 落札')));
    assert(prepared.changes.some(change => change.entry.id === 'late-report' && change.reason.includes('受注日とは限りません')));
});

check('宿題は次の訪問でも持ち越し、完了後は除外し再開もできる', () => {
    const next = recordFirmVisit(first, updatedFirm, { date: '2026-11-20', memo: '', homework: '回答を送る' }, '2026-11-20T02:00:00Z');
    assert.equal(prepareFirmVisit(updatedFirm, visitsForFirm(next, firm.key)).carryOver.length, 3);
    const task = first.visits[0].tasks[0];
    const done = setVisitTaskDone(next, first.visits[0].id, task.id, true);
    assert.equal(prepareFirmVisit(updatedFirm, visitsForFirm(done, firm.key)).carryOver.length, 2);
    const restored = setVisitTaskDone(done, first.visits[0].id, task.id, false);
    assert.equal(prepareFirmVisit(updatedFirm, visitsForFirm(restored, firm.key)).carryOver.length, 3);
});

check('後日入力した古い訪問が直近訪問を上書きしない', () => {
    const next = recordFirmVisit(first, firm, { date: '2026-11-01', memo: '', homework: '' }, '2026-11-28T02:00:00Z');
    assert.equal(visitsForFirm(next, firm.key)[0].date, '2026-11-10');
});

check('不正日付・未来訪問・壊れた保存データを拒否する', () => {
    assert.equal(validVisitDate('2026-02-30'), false);
    assert.equal(validVisitDate('2026-11-28'), true);
    assert.throws(() => recordFirmVisit(first, firm, { date: '2026-11-29', memo: '', homework: '' }, '2026-11-28T02:00:00Z'));
    assert.throws(() => parseFirmVisits('{"version":1,"visits":[{}]}'));
    assert.equal(visitsForFirm(first, '別の設計事務所').length, 0);
});

console.log(`${checks} checks passed`);
