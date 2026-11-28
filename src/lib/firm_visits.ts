import type { FirmProfile, FirmTimelineEntry } from '@/lib/firms_directory';
import { toJstDateKey } from '@/lib/jst_date';

export interface VisitTask {
    id: string;
    text: string;
    done: boolean;
}

export interface VisitSnapshot {
    id: string;
    status: string;
    amount: string;
}

export interface FirmVisit {
    id: string;
    firmKey: string;
    date: string;
    memo: string;
    tasks: VisitTask[];
    savedAt: string;
    snapshot: VisitSnapshot[];
}

export interface FirmVisitsState {
    version: 1;
    visits: FirmVisit[];
}

export function validVisitDate(date: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function parseFirmVisits(raw: string | null): FirmVisitsState {
    if (!raw) return { version: 1, visits: [] };
    const state = JSON.parse(raw) as FirmVisitsState;
    const valid = state?.version === 1 && Array.isArray(state.visits) && state.visits.every(visit =>
        visit && typeof visit.id === 'string' && typeof visit.firmKey === 'string'
        && validVisitDate(visit.date) && typeof visit.memo === 'string'
        && typeof visit.savedAt === 'string' && Number.isFinite(Date.parse(visit.savedAt))
        && Array.isArray(visit.tasks) && visit.tasks.every(task => task && typeof task.id === 'string'
            && typeof task.text === 'string' && typeof task.done === 'boolean')
        && Array.isArray(visit.snapshot) && visit.snapshot.every(entry => entry && typeof entry.id === 'string'
            && typeof entry.status === 'string' && typeof entry.amount === 'string'));
    if (!valid) throw new Error('訪問履歴の保存データを読み取れません。ブラウザの保存内容を確認してください。');
    return state;
}

export function visitsForFirm(state: FirmVisitsState, firmKey: string): FirmVisit[] {
    return state.visits.filter(visit => visit.firmKey === firmKey)
        .sort((a, b) => b.date.localeCompare(a.date) || b.savedAt.localeCompare(a.savedAt));
}

export function recordFirmVisit(
    state: FirmVisitsState,
    firm: FirmProfile,
    draft: { date: string; memo: string; homework: string },
    now = new Date().toISOString(),
): FirmVisitsState {
    if (!validVisitDate(draft.date) || draft.date > toJstDateKey(new Date(now))) {
        throw new Error('訪問日は今日以前の正しい日付を入力してください。');
    }
    if (draft.memo.length > 10000 || draft.homework.length > 10000) throw new Error('メモ・宿題はそれぞれ10,000文字以内で入力してください。');
    const id = crypto.randomUUID();
    const visit: FirmVisit = {
        id, firmKey: firm.key, date: draft.date, memo: draft.memo.trim(), savedAt: now,
        tasks: draft.homework.split(/\r?\n/).map(text => text.trim()).filter(Boolean)
            .map((text, index) => ({ id: `${id}-${index}`, text, done: false })),
        snapshot: firm.entries.map(entry => ({ id: entry.id, status: entry.status ?? '', amount: entry.amount ?? '' })),
    };
    return { version: 1, visits: [...state.visits, visit] };
}

export function setVisitTaskDone(state: FirmVisitsState, visitId: string, taskId: string, done: boolean): FirmVisitsState {
    return { ...state, visits: state.visits.map(visit => visit.id !== visitId ? visit : {
        ...visit, tasks: visit.tasks.map(task => task.id !== taskId ? task : { ...task, done }),
    }) };
}

export function prepareFirmVisit(firm: FirmProfile, visits: FirmVisit[], today = toJstDateKey()) {
    const previous = visits[0];
    const carryOver = visits.flatMap(visit => visit.tasks.filter(task => !task.done).map(task => ({ ...task, visitId: visit.id, visitDate: visit.date })));
    if (!previous) return { previous, carryOver, datedEntries: [] as FirmTimelineEntry[], changes: [] as Array<{ entry: FirmTimelineEntry; reason: string }> };
    const datedEntries = firm.entries.filter(entry => validVisitDate(entry.date) && entry.date > previous.date && entry.date <= today);
    const oldEntries = new Map(previous.snapshot.map(entry => [entry.id, entry]));
    const changes = firm.entries.flatMap(entry => {
        const old = oldEntries.get(entry.id);
        if (!old) return [{ entry, reason: '記録保存後に一覧へ追加（受注日とは限りません）' }];
        const reasons: string[] = [];
        if (old.status !== (entry.status ?? '')) reasons.push(`状態 ${old.status || '未取得'} → ${entry.status || '未取得'}`);
        if (old.amount !== (entry.amount ?? '')) reasons.push(`金額 ${old.amount || '未取得'} → ${entry.amount || '未取得'}`);
        return reasons.length > 0 ? [{ entry, reason: reasons.join(' / ') }] : [];
    });
    return { previous, carryOver, datedEntries, changes };
}
