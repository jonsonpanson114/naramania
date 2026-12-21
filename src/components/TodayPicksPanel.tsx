import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { MunicipalityBadge, ProjectTypeBadge } from '@/components/ProjectLabels';
import { addDaysJstDateKey } from '@/lib/jst_date';
import { QUICK_LINKS } from '@/lib/quick_links';
import { evaluateItemFit } from '@/lib/sales_fit';
import type { BiddingItem } from '@/types/bidding';

const SHOWN = 5;

function daysUntil(dateKey: string, today: string): number {
    return Math.round((Date.parse(`${dateKey}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/**
 * トップの一番上。自社に関係ある受付中の案件を、開札が近い順に出す。
 * 公告の新しさだけで選ぶと、設備の修繕がトイレ改修より上に来てしまうため、
 * 検索画面の「自社に関係ある受付中」と同じ条件で選ぶ。
 */
export function TodayPicksPanel({ items, today }: { items: BiddingItem[]; today: string }) {
    const picks = items
        .filter(item => QUICK_LINKS.salesTarget.matches(item, new Date()))
        .sort((a, b) => (a.biddingDate || '9999').localeCompare(b.biddingDate || '9999')
            || a.title.localeCompare(b.title, 'ja'));
    const newSince = addDaysJstDateKey(-7, new Date(`${today}T12:00:00+09:00`));

    return (
        <section className="paper-panel home-picks" aria-labelledby="today-picks">
            <div className="home-section-heading">
                <h2 id="today-picks">今日見るべき案件</h2>
                <span>トイレ・間仕切り・内装の受付中 {picks.length}件、開札が近い順</span>
            </div>
            {picks.length > 0 ? (
                <ul>
                    {picks.slice(0, SHOWN).map(item => {
                        const fit = evaluateItemFit(item);
                        const date = item.biddingDate?.slice(0, 10);
                        const price = item.estimatedPrice || item.brief?.price;
                        const period = item.constructionPeriod || item.brief?.period;
                        const isNew = Boolean(item.announcementDate) && item.announcementDate.slice(0, 10) >= newSince;
                        return (
                            <li key={item.id}>
                                <Link href={`/project/${item.id}`} className="home-pick group">
                                    <span className="home-pick-date">
                                        {date ? (
                                            <>
                                                <span className="home-pick-label">開札</span>
                                                <time dateTime={date}>{Number(date.slice(5, 7))}/{Number(date.slice(8, 10))}</time>
                                                <span className="home-pick-label">{daysUntil(date, today) === 0 ? '今日' : `あと${daysUntil(date, today)}日`}</span>
                                            </>
                                        ) : <span className="home-pick-label">開札日 未定</span>}
                                    </span>
                                    <span className="min-w-0">
                                        <span className="home-pick-title group-hover:underline">{item.title}</span>
                                        <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                            <span className={`rounded border px-1.5 py-0.5 text-xs font-bold ${fit.badgeClass}`}>{fit.shortLabel}</span>
                                            <MunicipalityBadge name={item.municipality} />
                                            <ProjectTypeBadge type={item.type} />
                                            {isNew && <span className="text-xs font-bold text-amber-800">新着</span>}
                                        </span>
                                        {(price || period) && (
                                            <span className="mt-1 block text-[13px] leading-5 text-secondary">
                                                {[price && `予定価格 ${price}`, period && `工期 ${period}`].filter(Boolean).join('　')}
                                            </span>
                                        )}
                                    </span>
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <p className="px-4 py-5 text-sm leading-6 text-secondary">自社に関係ある受付中の案件は、いまありません。下の「案件の動き」で新着と結果を確認できます。</p>
            )}
            <Link href="/search?quick=salesTarget" className="flex w-fit items-center gap-1.5 rounded px-4 py-3 text-sm font-bold text-accent hover:underline">
                {picks.length > SHOWN ? `残り${picks.length - SHOWN}件も見る` : '一覧で見る'} <ArrowRight size={15} aria-hidden />
            </Link>
        </section>
    );
}
