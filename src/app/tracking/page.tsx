import { AppShell } from '@/components/AppShell';
import { BusinessTrackingPanel } from '@/components/BusinessTrackingPanel';

export default function TrackingPage() {
    return (
        <AppShell>
            <header className="mb-6">
                <h1 className="paper-title">施設・事業を追う</h1>
                <p className="mt-3 text-sm leading-7 text-secondary">案件詳細の「施設・事業をウォッチ」から登録できます。異なる工区や工事内容は、候補の原文を確認して関連づけます。</p>
            </header>
            <BusinessTrackingPanel />
        </AppShell>
    );
}
