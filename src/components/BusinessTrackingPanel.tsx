'use client';

import Link from 'next/link';
import type { BiddingItem } from '@/types/bidding';
import { businessStage, decideBusinessCandidate, matchBusinessProject } from '@/lib/business_tracking';
import { useBusinessTracking } from '@/components/BusinessTrackingProvider';

export function BusinessTrackingPanel({ compact = false }: { items?: BiddingItem[]; compact?: boolean }) {
    const { state, items, ready, error, checking, refresh, update } = useBusinessTracking();
    const activeNotifications = state.notifications.filter(notification => !notification.suppressed);
    const unread = activeNotifications.filter(notification => !notification.readAt);
    const notifications = compact ? unread.slice(0, 3) : activeNotifications.slice().reverse();
    return (
        <section className="paper-panel min-w-0" aria-label="施設・事業ウォッチ">
            <div className="paper-heading flex flex-wrap items-center justify-between gap-2">
                <h2>施設・事業ウォッチ</h2>
                <Link href="/tracking" className="font-sans text-sm underline">一覧 {state.watches.length}件</Link>
            </div>
            <div className="space-y-4 p-4">
                <p className="text-sm leading-6 text-secondary">{compact ? '計画・設計・施工をつなげて追跡。案件詳細から登録できます。' : '施設や事業を登録すると、計画から設計・施工までの関連案件を追跡します。更新は収集後の次回利用時と、画面を開いている間に確認します。登録はこのブラウザに保存されます。'}</p>
                {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">{error}</p>}
                {!ready && !error && <p className="text-sm text-secondary">保存した事業を読み込み中…</p>}
                {ready && !state.watches.length && <Link href="/search" className="paper-button">案件を探して事業を登録</Link>}
                {ready && state.watches.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="font-bold">{unread.length ? `設計受注の未読通知 ${unread.length}件` : '未読の設計受注通知はありません'}</span>
                        <button type="button" className="paper-button" disabled={checking} onClick={() => { void refresh(); }}>{checking ? '確認中…' : '更新を確認'}</button>
                    </div>
                )}
                {notifications.map(notification => (
                    <article key={notification.id} className={`rounded border border-border p-3 text-sm ${notification.readAt ? 'bg-background' : 'bg-paper-tint'}`}>
                        <p className="font-bold">設計受注が判明 · {notification.firm}</p>
                        <Link href={`/project/${notification.project.id}`} className="mt-1 block font-semibold leading-6 underline">{notification.project.title}</Link>
                        <p className="mt-1 text-secondary">{notification.project.municipality} · 検知 {new Date(notification.detectedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-3">
                            <a href={notification.project.link || notification.project.pdfUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent underline">確認元の公告・結果</a>
                            {notification.project.pdfUrl && <a href={notification.project.pdfUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline">資料PDF</a>}
                            {!notification.readAt && <button type="button" className="paper-button" onClick={() => update(previous => ({
                                ...previous, notifications: previous.notifications.map(entry => entry.id === notification.id ? { ...entry, readAt: new Date().toISOString() } : entry),
                            }))}>既読にする</button>}
                            {notification.readAt && <span className="text-secondary">既読</span>}
                        </div>
                    </article>
                ))}
                {compact && unread.length > 3 && <Link href="/tracking" className="text-sm font-bold text-accent underline">残りの通知を見る</Link>}
                {!compact && state.watches.map(watch => {
                    const candidates = items.filter(item => matchBusinessProject(watch, item) === 'candidate');
                    const excluded = items.filter(item => watch.excludedIds.includes(item.id));
                    return (
                        <article key={watch.id} className="min-w-0 rounded border border-border p-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="text-xs font-bold text-accent">{watch.municipality}</p>
                                    <h3 className="mt-1 break-words text-lg font-bold">{watch.name}</h3>
                                </div>
                                <button type="button" className="paper-button" onClick={() => {
                                    if (!window.confirm(`「${watch.name}」の事業ウォッチと通知を削除しますか？`)) return;
                                    update(previous => ({ ...previous, watches: previous.watches.filter(entry => entry.id !== watch.id), notifications: previous.notifications.filter(entry => entry.businessId !== watch.id) }));
                                }}>登録を削除</button>
                            </div>
                            <p className="mt-2 text-sm text-secondary">同一案件、または自治体と事業内容が一致する案件を自動追跡。施設名のみが一致する案件は候補として表示します。</p>
                            <ol className="mt-4 space-y-3 border-l-2 border-border pl-4">
                                {watch.projects.map(project => (
                                    <li key={project.id} className="text-sm">
                                        <p className="font-bold text-accent">{businessStage(project)} · {project.cancelled ? '中止' : project.status}</p>
                                        <Link href={`/project/${project.id}`} className="mt-1 block font-semibold leading-6 underline">{project.title}</Link>
                                        <p className="text-secondary">公告 {project.announcementDate || '不明'}{project.winningContractor ? ` · 受注者 ${project.winningContractor}` : ''}</p>
                                        {(project.link || project.pdfUrl) && <a href={project.link || project.pdfUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline">出典を確認</a>}
                                        {project.id !== watch.seed.id && <button type="button" className="paper-button ml-2" onClick={() => update(previous => decideBusinessCandidate(previous, watch.id, project, false, new Date().toISOString()))}>この事業から外す</button>}
                                    </li>
                                ))}
                            </ol>
                            {candidates.length > 0 && <div className="mt-5 space-y-3 border-t border-border pt-4">
                                <h4 className="font-bold">関連する可能性のある案件 {candidates.length}件</h4>
                                <p className="text-sm text-secondary">同じ事業か原文で確認してから追加してください。承認するまで通知には使いません。</p>
                                {candidates.map(candidate => (
                                    <div key={candidate.id} className="rounded bg-background p-3 text-sm">
                                        <Link href={`/project/${candidate.id}`} className="font-bold underline">{candidate.title}</Link>
                                        <p className="mt-1 text-secondary">{candidate.municipality} · 公告 {candidate.announcementDate} · {businessStage(candidate)}</p>
                                        <div className="mt-2 flex flex-wrap gap-2">
                                            {(candidate.link || candidate.pdfUrl) && <a href={candidate.link || candidate.pdfUrl} target="_blank" rel="noopener noreferrer" className="paper-button">原文を確認</a>}
                                            <button type="button" className="paper-button paper-button-primary" onClick={() => update(previous => decideBusinessCandidate(previous, watch.id, candidate, true, new Date().toISOString()))}>同じ事業として追加</button>
                                            <button type="button" className="paper-button" onClick={() => update(previous => decideBusinessCandidate(previous, watch.id, candidate, false, new Date().toISOString()))}>候補から除外</button>
                                        </div>
                                    </div>
                                ))}
                            </div>}
                            {excluded.length > 0 && <details className="mt-4 border-t border-border pt-3 text-sm">
                                <summary className="cursor-pointer font-semibold">除外した候補 {excluded.length}件</summary>
                                <ul className="mt-3 space-y-3">
                                    {excluded.map(candidate => <li key={candidate.id} className="flex flex-wrap items-center justify-between gap-2">
                                        <span>{candidate.title}</span>
                                        <button type="button" className="paper-button" onClick={() => update(previous => ({
                                            ...previous, watches: previous.watches.map(entry => entry.id === watch.id ? { ...entry, excludedIds: entry.excludedIds.filter(id => id !== candidate.id) } : entry),
                                        }))}>候補に戻す</button>
                                    </li>)}
                                </ul>
                            </details>}
                        </article>
                    );
                })}
                {state.lastCheckedAt && <p className="text-xs text-secondary">最終照合 {new Date(state.lastCheckedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })} · 収集データに含まれる範囲で照合</p>}
            </div>
        </section>
    );
}
