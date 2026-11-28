import { NextRequest, NextResponse } from 'next/server';
import { loadBusinessTrackingItems } from '@/lib/business_tracking_data';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    const municipalities = request.nextUrl.searchParams.getAll('municipality').filter(value => value.length <= 30).slice(0, 50);
    try {
        return NextResponse.json({ items: loadBusinessTrackingItems(municipalities) }, { headers: { 'Cache-Control': 'no-store' } });
    } catch {
        return NextResponse.json({ error: '収集データを読み取れませんでした。時間をおいて再確認してください。' }, { status: 500 });
    }
}
