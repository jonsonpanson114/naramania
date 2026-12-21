import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { BIG_PROJECTS, MAP_TITLE, PROPO_ROWS } from '@/data/design_map';

const SHOWN = 5;

/**
 * トップの「決まる・設計・工事」の早見表。中身は設計案件マップ(/design-map)と同じデータ。
 * 設計中か、もうすぐ設計者が決まる大型案件を、BIG_PROJECTS の並び順で上から出す。
 * 件数と調査日はデータから数える(ここに数字を直接書くと、月ごとの更新で古くなる)。
 */
export function DesignMapEntry() {
    const surveyDate = MAP_TITLE.meta.find(entry => entry.k === '調査日')?.v;
    const projects = BIG_PROJECTS.filter(project => project.s === 2 && (project.design || project.decide));
    const openPropoCount = PROPO_ROWS.filter(row => row.status === '募集中').length;

    return (
        <section className="paper-panel home-schedule" aria-labelledby="design-map-entry">
            <div className="home-section-heading">
                <h2 id="design-map-entry">設計案件マップ</h2>
                <span>いつ決まる・いつまで設計・いつ工事{surveyDate ? `（${surveyDate} 調べ）` : ''}</span>
            </div>
            <ul>
                {projects.slice(0, SHOWN).map(project => (
                    <li key={project.n} className="home-schedule-row">
                        <p className="home-schedule-name">{project.n}</p>
                        <dl>
                            <div><dt>決まる</dt><dd>{project.firm ? <b>{project.firm}に決定</b> : project.decide ?? '未確認'}</dd></div>
                            <div><dt>設計</dt><dd>{project.design ?? '未確認'}</dd></div>
                            <div><dt>工事</dt><dd>{project.build ?? '未確認'}</dd></div>
                        </dl>
                    </li>
                ))}
            </ul>
            <Link href="/design-map" className="flex w-fit items-center gap-1.5 rounded px-4 py-3 text-sm font-bold text-accent hover:underline">
                大型案件{BIG_PROJECTS.length}件と募集中のプロポ{openPropoCount}件をマップで見る <ArrowRight size={14} aria-hidden="true" />
            </Link>
        </section>
    );
}
