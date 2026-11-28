import assert from 'node:assert/strict';
import {
    addBusinessWatch, businessFirmProgress, businessStage, decideBusinessCandidate,
    EMPTY_BUSINESS_TRACKING, matchBusinessProject, parseBusinessTracking, reconcileBusinessTracking,
    type BusinessProject,
} from '../src/lib/business_tracking';
import { loadBusinessTrackingItems } from '../src/lib/business_tracking_data';

const now = '2026-11-28T01:00:00.000Z';
const seed: BusinessProject = {
    id: 'design-1', title: '青葉小学校校舎長寿命化改修工事実施設計業務委託',
    municipality: '奈良市', type: '委託', announcementDate: '2026-05-01', status: '受付中',
    link: 'https://example.com/design-1',
};
const award = { ...seed, status: '落札' as const, winningContractor: 'サンプル設計株式会社' };
let state = addBusinessWatch(EMPTY_BUSINESS_TRACKING, seed, now);
assert.equal(state.watches.length, 1);
assert.equal(state.notifications.length, 0);
state = addBusinessWatch(state, seed, now);
assert.equal(state.watches.length, 1, '同じ案件の重複登録を防ぐ');
state = reconcileBusinessTracking(state, [award], now);
assert.equal(state.notifications.length, 1);
assert.equal(state.notifications[0].project.link, seed.link);
const readId = state.notifications[0].id;
state = { ...state, notifications: state.notifications.map(entry => ({ ...entry, readAt: now })) };
state = reconcileBusinessTracking(state, [award], '2026-11-29T01:00:00.000Z');
assert.equal(state.notifications.length, 1, '翌日の再照合で再通知しない');
assert.equal(state.notifications[0].id, readId);
assert.equal(state.notifications[0].readAt, now, '既読状態を保持する');
const corrected = reconcileBusinessTracking(state, [{ ...award, winningContractor: '訂正設計株式会社', link: 'https://example.com/corrected.pdf' }], now);
assert.equal(corrected.notifications.length, 1);
assert.equal(corrected.notifications[0].firm, '訂正設計株式会社');
assert.equal(corrected.notifications[0].project.link, 'https://example.com/corrected.pdf');
assert.equal(corrected.notifications[0].readAt, now);
assert.equal(corrected.notifications[0].detectedAt, now);
const cancelled = reconcileBusinessTracking(corrected, [{ ...award, cancelled: true }], now);
assert.equal(cancelled.notifications.length, 1);
assert.equal(cancelled.notifications[0].suppressed, true, '取消になった通知は未読に残さない');
const restored = reconcileBusinessTracking(cancelled, [award], now);
assert.equal(restored.notifications.length, 1);
assert.equal(restored.notifications[0].suppressed, false);
assert.equal(restored.notifications[0].readAt, now, '再訂正でも既読通知を増やさない');
assert.equal(addBusinessWatch(EMPTY_BUSINESS_TRACKING, { ...award, link: '', pdfUrl: 'https://example.com/award.pdf' }, now).notifications.length, 1);

const construction: BusinessProject = {
    ...seed, id: 'construction', title: '青葉小学校校舎長寿命化改修工事', type: '工事', announcementDate: '2026-11-20',
};
assert.equal(matchBusinessProject(state.watches[0], construction), 'confirmed');
assert.equal(businessStage(construction), '施工');
state = reconcileBusinessTracking(state, [construction], now);
assert.equal(state.watches[0].projects.length, 2);
assert.equal(state.notifications.length, 1, '施工の追加を設計受注として通知しない');
assert.equal(businessFirmProgress(state, 'サンプル設計', '2026-11-01').length, 1, '受注事務所と関連する施工案件を訪問振り返りへ渡す');
assert.equal(businessFirmProgress(state, '別の設計事務所', '2026-11-01').length, 0);
assert.equal(businessFirmProgress(state, 'サンプル設計', '2026-11-21').length, 0);
state = reconcileBusinessTracking(state, [], now);
assert.equal(state.watches[0].projects.length, 2, '収集対象から消えても追跡履歴を維持する');

const ambiguous = { ...seed, id: 'other-wing', title: '青葉小学校屋内運動場改修工事設計業務' };
assert.equal(matchBusinessProject(state.watches[0], ambiguous), 'candidate', '施設名だけの一致は自動で関連づけない');
assert.equal(matchBusinessProject(state.watches[0], { ...ambiguous, municipality: '生駒市' }), null);
assert.equal(matchBusinessProject(state.watches[0], { ...construction, id: 'late', announcementDate: '2030-11-01' }), 'candidate', '数年後の同名工事を自動追加しない');
const withLocation = { ...state.watches[0], seed: { ...seed, location: '青葉一丁目1' } };
assert.equal(matchBusinessProject(withLocation, { ...construction, id: 'elsewhere', location: '青葉二丁目2' }), 'candidate');

const candidateAward = { ...ambiguous, status: '落札' as const, winningContractor: '別サンプル設計' };
state = reconcileBusinessTracking(state, [candidateAward], now);
assert.equal(state.notifications.length, 1, '未承認候補から通知しない');
state = decideBusinessCandidate(state, state.watches[0].id, candidateAward, false, now);
assert.equal(matchBusinessProject(state.watches[0], candidateAward), null, '除外した候補は再表示しない');
state = decideBusinessCandidate(state, state.watches[0].id, candidateAward, true, now);
assert.equal(state.watches[0].projects.length, 3);
assert.equal(state.notifications.length, 2, '承認した設計落札は出典付き通知を作る');
assert.equal(reconcileBusinessTracking(state, [candidateAward], now).notifications.length, 2);
state = decideBusinessCandidate(state, state.watches[0].id, { ...candidateAward, id: 'new-id', announcementDate: '2026-05-20' }, true, now);
assert.equal(state.notifications.length, 2, 'IDと結果掲載日が変わった同じ案件も再通知しない');
let removed = decideBusinessCandidate(state, state.watches[0].id, candidateAward, false, now);
removed = decideBusinessCandidate(removed, state.watches[0].id, { ...candidateAward, id: 'new-id' }, false, now);
assert.equal(removed.watches[0].projects.filter(project => project.id === candidateAward.id || project.id === 'new-id').length, 0);
assert.equal(removed.notifications.filter(notification => !notification.suppressed).length, 1, '誤って追加した設計受注を外すとその通知も抑止する');

for (const patch of [
    { status: '不調' as const }, { status: '受付中' as const }, { winningContractor: undefined },
    { isForecast: true }, { cancelled: true }, { link: '' }, { winningContractor: '未定' },
]) {
    const guarded = addBusinessWatch(EMPTY_BUSINESS_TRACKING, { ...award, ...patch }, now);
    assert.equal(guarded.notifications.length, 0, JSON.stringify(patch));
}
assert.equal(addBusinessWatch(EMPTY_BUSINESS_TRACKING, award, now).notifications.length, 1, 'すでに判明している設計受注も登録時に一度知らせる');
assert.deepEqual(parseBusinessTracking(JSON.stringify(state)), state);
assert.throws(() => parseBusinessTracking('{bad'), '破損保存を初期データで上書きしない');
assert.throws(() => parseBusinessTracking('{"version":2,"watches":[],"notifications":[]}'));
assert.deepEqual(loadBusinessTrackingItems([]), []);
const items = loadBusinessTrackingItems(['奈良市']);
assert(items.length > 0);
assert(items.every(item => item.municipality === '奈良市'));
assert(items.every(item => !('rawHtml' in item)));
console.log('施設・事業ウォッチ検証成功: 重複登録・段階照合・曖昧候補・除外・設計受注通知・既読・ID変更・出典・市場データ取得');
