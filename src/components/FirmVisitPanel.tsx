'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { FirmProfile, FirmTimelineEntry } from '@/lib/firms_directory';
import { prepareFirmVisit, recordFirmVisit, setVisitTaskDone, visitsForFirm } from '@/lib/firm_visits';
import { updateFirmVisits, useFirmVisits } from '@/lib/firm_visits_store';
import { toJstDateKey } from '@/lib/jst_date';
import { BusinessTrackingFirmProgress } from '@/components/BusinessTrackingFirmProgress';

function EntryLink({ entry }: { entry: FirmTimelineEntry }) {
    const className = 'font-semibold text-accent underline-offset-4 hover:underline';
    return entry.external
        ? <a href={entry.href} target="_blank" rel="noopener noreferrer" className={className}>{entry.title} ↗</a>
        : <Link href={entry.href} className={className}>{entry.title}</Link>;
}

export function FirmVisitPanel({ firm }: { firm: FirmProfile }) {
    const { state, ready, error: storageError } = useFirmVisits();
    const [date, setDate] = useState(() => toJstDateKey());
    const [memo, setMemo] = useState('');
    const [homework, setHomework] = useState('');
    const [feedback, setFeedback] = useState('');
    const [error, setError] = useState('');
    const visits = visitsForFirm(state, firm.key);
    const { previous, carryOver, datedEntries, changes } = prepareFirmVisit(firm, visits);

    function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setFeedback('');
        setError('');
        try {
            updateFirmVisits(current => recordFirmVisit(current, firm, { date, memo, homework }));
            setMemo('');
            setHomework('');
            setFeedback('訪問記録を保存しました。');
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : '訪問記録を保存できませんでした。入力内容を確認してください。');
        }
    }

    function completeTask(visitId: string, taskId: string, done: boolean) {
        setError('');
        try {
            updateFirmVisits(current => setVisitTaskDone(current, visitId, taskId, done));
        } catch {
            setError('宿題の状態を保存できませんでした。ブラウザの保存設定を確認してください。');
        }
    }

    return (
        <section id="visit-prep" className="mt-4 scroll-mt-4 space-y-4 border-b border-border pb-5" aria-labelledby="firm-visit-title">
            <h3 id="firm-visit-title" className="paper-heading">次回の訪問準備</h3>
            <p className="text-xs leading-5 text-secondary">訪問記録・宿題はこのブラウザに保存されます。ほかの端末には同期されません。</p>
            {!ready && <p className="text-sm text-secondary">訪問履歴を読み込んでいます。</p>}
            {storageError && <p role="alert" className="rounded border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{storageError}</p>}
            {ready && !storageError && (
                <>
                    <div className="rounded-lg border border-border bg-paper-tint/40 p-3">
                        <p className="text-sm font-bold">{previous ? `前回訪問 ${previous.date}` : '訪問履歴は未登録です'}</p>
                        {previous?.memo && <p className="mt-2 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-6">{previous.memo}</p>}
                        <p className="mt-1 text-xs leading-5 text-secondary">
                            {previous
                                ? '訪問日より後の日付の案件と、記録保存時点からの変化を分けて確認できます。'
                                : '初回の訪問日・メモ・宿題を記録すると、次回ここで持ち越しと案件の変化を確認できます。'}
                        </p>
                    </div>

                    <div>
                        <h4 className="text-sm font-bold">持ち越しの宿題（{carryOver.length}件）</h4>
                        {carryOver.length === 0 ? <p className="mt-1 text-sm text-secondary">未完了の宿題はありません。</p> : (
                            <ul className="mt-2 space-y-2">
                                {carryOver.map(task => (
                                    <li key={task.id}>
                                        <label className="flex items-start gap-2 text-sm leading-6">
                                            <input type="checkbox" checked={task.done} onChange={event => completeTask(task.visitId, task.id, event.target.checked)} className="mt-1.5 h-4 w-4 shrink-0 accent-accent" />
                                            <span className="min-w-0 break-words">{task.text}<span className="ml-2 text-xs text-secondary">{task.visitDate}の宿題</span></span>
                                        </label>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    {previous && (
                        <div className="space-y-3">
                            <div>
                                <h4 className="text-sm font-bold">前回訪問後の日付の案件・記事（{datedEntries.length}件）</h4>
                                <p className="mt-1 text-xs leading-5 text-secondary">開札日・公告日・記事日を表示しています。収集日や受注が判明した日とは異なります。同日の動きは含みません。</p>
                                {datedEntries.length > 0 ? (
                                    <ul className="mt-2 max-h-72 divide-y divide-border overflow-y-auto">
                                        {datedEntries.map(entry => (
                                            <li key={entry.id} className="py-2 text-sm leading-6">
                                                <EntryLink entry={entry} />
                                                <p className="text-xs text-secondary">{entry.source} · {entry.dateLabel ?? '資料の日付'} {entry.date}{entry.status ? ` · ${entry.status}` : ''}</p>
                                            </li>
                                        ))}
                                    </ul>
                                ) : <p className="mt-2 text-sm text-secondary">該当する日付の案件・記事はありません。</p>}
                            </div>
                            <div>
                                <h4 className="text-sm font-bold">記録保存時点からの変化（{changes.length}件）</h4>
                                <p className="mt-1 text-xs text-secondary">比較基準 {new Date(previous.savedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}</p>
                                {changes.length > 0 ? (
                                    <ul className="mt-2 max-h-72 divide-y divide-border overflow-y-auto">
                                        {changes.map(({ entry, reason }) => (
                                            <li key={entry.id} className="py-2 text-sm leading-6"><EntryLink entry={entry} /><p className="text-xs leading-5 text-secondary">{reason}</p></li>
                                        ))}
                                    </ul>
                                ) : <p className="mt-2 text-sm text-secondary">追加・状態・金額の変化はありません。</p>}
                            </div>
                        </div>
                    )}
                    {previous && <BusinessTrackingFirmProgress firmName={firm.name} since={previous.date} />}

                    <details className="rounded-lg border border-border bg-white p-3" open={visits.length === 0}>
                        <summary className="cursor-pointer text-sm font-bold">訪問を記録する</summary>
                        <form onSubmit={save} className="mt-3 space-y-3">
                            <label className="block text-sm font-semibold">訪問日
                                <input type="date" required value={date} max={toJstDateKey()} onChange={event => setDate(event.target.value)} className="mt-1 block min-h-10 max-w-full rounded border border-border bg-white px-3 font-normal" />
                            </label>
                            <label className="block text-sm font-semibold">訪問メモ
                                <textarea value={memo} maxLength={10000} onChange={event => setMemo(event.target.value)} rows={3} placeholder="話した内容、先方の反応など" className="mt-1 block w-full rounded border border-border bg-white p-2 text-sm font-normal" />
                            </label>
                            <label className="block text-sm font-semibold">宿題・次回確認すること
                                <textarea value={homework} maxLength={10000} onChange={event => setHomework(event.target.value)} rows={2} placeholder="1行に1件ずつ入力" className="mt-1 block w-full rounded border border-border bg-white p-2 text-sm font-normal" />
                            </label>
                            <button type="submit" className="paper-button paper-button-primary">訪問記録を保存</button>
                        </form>
                    </details>
                    {feedback && <p role="status" className="text-sm font-semibold text-accent">{feedback}</p>}
                    {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}

                    {visits.length > 0 && (
                        <details className="rounded-lg border border-border bg-white p-3">
                            <summary className="cursor-pointer text-sm font-bold">訪問履歴（{visits.length}件）</summary>
                            <ul className="mt-2 divide-y divide-border">
                                {visits.map(visit => (
                                    <li key={visit.id} className="space-y-2 py-3">
                                        <p className="text-sm font-bold">{visit.date}</p>
                                        <p className="text-sm leading-6 whitespace-pre-wrap break-words">{visit.memo || 'メモなし'}</p>
                                        {visit.tasks.map(task => (
                                            <label key={task.id} className="flex items-start gap-2 text-sm leading-6">
                                                <input type="checkbox" checked={task.done} onChange={event => completeTask(visit.id, task.id, event.target.checked)} className="mt-1.5 h-4 w-4 shrink-0 accent-accent" />
                                                <span className={`min-w-0 break-words ${task.done ? 'text-secondary line-through' : ''}`}>{task.text}</span>
                                            </label>
                                        ))}
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}
                </>
            )}
        </section>
    );
}
