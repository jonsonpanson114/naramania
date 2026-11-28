'use client';

import Link from 'next/link';
import { businessFirmProgress, businessStage } from '@/lib/business_tracking';
import { useBusinessTracking } from '@/components/BusinessTrackingProvider';

export function BusinessTrackingFirmProgress({ firmName, since }: { firmName: string; since: string }) {
    const { state, error } = useBusinessTracking();
    const progress = businessFirmProgress(state, firmName, since);
    if (error) return <p role="alert" className="text-sm text-red-800">{error}</p>;
    if (!progress.length) return null;
    return (
        <section className="mt-4 rounded border border-border bg-paper-tint p-3" aria-label="ウォッチ事業の進展">
            <h3 className="font-bold">ウォッチ事業の進展</h3>
            <p className="mt-1 text-xs leading-6 text-secondary">前回訪問日以降の公告です。同日の公告を含みます。手動承認または事業内容の一致を確認した案件が対象です。</p>
            <ul className="mt-2 space-y-3">
                {progress.map(({ businessId, project }) => (
                    <li key={`${businessId}:${project.id}`} className="text-sm">
                        <p className="font-bold text-accent">{businessStage(project)} · {project.announcementDate}</p>
                        <Link href={`/project/${project.id}`} className="block font-semibold leading-6 underline">{project.title}</Link>
                        {(project.link || project.pdfUrl) && <a href={project.link || project.pdfUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline">出典を確認</a>}
                    </li>
                ))}
            </ul>
        </section>
    );
}
