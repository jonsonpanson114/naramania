import type { BiddingItem } from '@/types/bidding';
import { firmKey } from '@/lib/watched_firms';

export type BusinessStage = '計画・調査' | '設計' | '工事監理' | '施工' | '維持管理' | 'その他';
export type BusinessProject = Pick<BiddingItem, 'id' | 'municipality' | 'title' | 'type' | 'announcementDate' | 'biddingDate' | 'status' | 'winningContractor' | 'designFirm' | 'link' | 'pdfUrl' | 'isForecast' | 'cancelled'> & { location?: string };

export interface BusinessWatch {
    id: string;
    name: string;
    municipality: string;
    seed: BusinessProject;
    projects: BusinessProject[];
    approvedIds: string[];
    excludedIds: string[];
    createdAt: string;
}

export interface BusinessNotification {
    id: string;
    businessId: string;
    project: BusinessProject;
    firm: string;
    detectedAt: string;
    readAt?: string;
    suppressed?: boolean;
}

export interface BusinessTrackingState {
    version: 1;
    watches: BusinessWatch[];
    notifications: BusinessNotification[];
    lastCheckedAt?: string;
}

export const EMPTY_BUSINESS_TRACKING: BusinessTrackingState = { version: 1, watches: [], notifications: [] };

export function businessProject(item: BiddingItem): BusinessProject {
    return {
        id: item.id, municipality: item.municipality, title: item.title, type: item.type,
        announcementDate: item.announcementDate, biddingDate: item.biddingDate, status: item.status,
        winningContractor: item.winningContractor, designFirm: item.designFirm,
        link: item.link, pdfUrl: item.pdfUrl, isForecast: item.isForecast, cancelled: item.cancelled,
        location: item.brief?.location,
    };
}

function normalized(value: string): string {
    return value.normalize('NFKC').toLowerCase().replace(/[\s・「」『』【】()（）,，、。]/g, '');
}

export function businessStage(item: BusinessProject): BusinessStage {
    if (/設計/.test(item.title)) return '設計';
    if (/監理/.test(item.title)) return '工事監理';
    if (item.isForecast || /基本構想|基本計画|調査|整備計画|実施計画/.test(item.title)) return '計画・調査';
    if (/保守|点検|維持|管理/.test(item.title)) return '維持管理';
    if (/工事|建設|改修|解体|新築|増築/.test(item.title)) return '施工';
    return 'その他';
}

function businessKey(item: BusinessProject): string {
    return normalized(item.title)
        .replace(/(?:基本設計及び実施設計|基本実施設計|基本設計|実施設計|設計監理|工事監理|設計|施工)(?:業務)?(?:委託)?(?:業務)?$/, '')
        .replace(/(?:工事)?(?:業務委託|委託業務|委託|業務)$/, '')
        .replace(/(?:に伴う|に係る|の)$/, '')
        .replace(/(?:工事|事業)$/, '');
}

function facilityKey(item: BusinessProject): string {
    const title = normalized(item.title).replace(/^(?:令和|平成)\d+年度/, '');
    const match = title.match(/^(.{1,}?(?:小学校|中学校|高等学校|義務教育学校|図書館|公民館|文化会館|体育館|保育所|保育園|幼稚園|こども園|庁舎|センター|公営住宅|市営住宅|県営住宅|病院|公園))/);
    return match?.[1] ?? '';
}

export function matchBusinessProject(watch: BusinessWatch, item: BusinessProject): 'confirmed' | 'candidate' | null {
    if (watch.municipality !== item.municipality) return null;
    if (watch.excludedIds.includes(item.id)) return null;
    if (watch.seed.id === item.id || watch.approvedIds.includes(item.id) || watch.projects.some(project => project.id === item.id)) return 'confirmed';
    const seedKey = businessKey(watch.seed);
    const itemKey = businessKey(item);
    const conflictingLocation = watch.seed.location && item.location && normalized(watch.seed.location) !== normalized(item.location);
    const elapsedDays = Math.abs(Date.parse(item.announcementDate) - Date.parse(watch.seed.announcementDate)) / 86_400_000;
    // 施設名だけでは別工区や別年度の工事を区別できないため、自動登録は工事内容まで一致するものに限る。
    if (seedKey === itemKey && seedKey.length >= 10 && /改修|新築|新設|建設|整備|解体|増築|建替|更新/.test(seedKey)) {
        return conflictingLocation || !Number.isFinite(elapsedDays) || elapsedDays > 730 ? 'candidate' : 'confirmed';
    }
    const facility = facilityKey(watch.seed);
    if (facility && facility === facilityKey(item)) return 'candidate';
    if (seedKey.length >= 8 && itemKey.length >= 8 && (seedKey.includes(itemKey) || itemKey.includes(seedKey))) return 'candidate';
    return null;
}

function awardKey(project: BusinessProject): string {
    return normalized([project.municipality, project.title].join('|'));
}

function hasDesignAward(project: BusinessProject): boolean {
    const firm = project.winningContractor?.trim();
    return businessStage(project) === '設計' && !project.isForecast && !project.cancelled
        && project.status === '落札' && !!firm && !/^(?:未定|不明|未取得|なし|未登録|[-ー—])$/.test(firm)
        && !!(project.link || project.pdfUrl);
}

export function addBusinessWatch(state: BusinessTrackingState, item: BusinessProject, now: string): BusinessTrackingState {
    if (state.watches.some(watch => matchBusinessProject(watch, item) === 'confirmed')) return state;
    const watch: BusinessWatch = {
        id: `business-${item.id}`, name: item.title, municipality: item.municipality, seed: item,
        projects: [item], approvedIds: [], excludedIds: [], createdAt: now,
    };
    return reconcileBusinessTracking({ ...state, watches: [...state.watches, watch] }, [item], now);
}

export function reconcileBusinessTracking(state: BusinessTrackingState, items: BusinessProject[], now: string): BusinessTrackingState {
    const notifications = [...state.notifications];
    const seen = new Set(notifications.map(notification => notification.id));
    const watches = state.watches.map(watch => {
        const projects = new Map(watch.projects.map(project => [project.id, project]));
        for (const item of items) {
            if (matchBusinessProject(watch, item) === 'confirmed') projects.set(item.id, item);
        }
        const accepted = Array.from(projects.values()).filter(project => !watch.excludedIds.includes(project.id))
            .sort((a, b) => (a.announcementDate || '').localeCompare(b.announcementDate || '') || a.id.localeCompare(b.id));
        const latestProjects = new Map(accepted.map(project => [awardKey(project), project]));
        for (const project of latestProjects.values()) {
            const id = `${watch.id}:design-award:${awardKey(project)}`;
            const existingIndex = notifications.findIndex(notification => notification.businessId === watch.id && awardKey(notification.project) === awardKey(project));
            if (existingIndex >= 0) {
                const existing = notifications[existingIndex];
                notifications[existingIndex] = {
                    ...existing, project, firm: project.winningContractor?.trim() || existing.firm,
                    suppressed: !hasDesignAward(project),
                };
                continue;
            }
            if (!hasDesignAward(project) || seen.has(id)) continue;
            notifications.push({ id, businessId: watch.id, project, firm: project.winningContractor!.trim(), detectedAt: now });
            seen.add(id);
        }
        return { ...watch, projects: accepted };
    });
    return { ...state, watches, notifications, lastCheckedAt: now };
}

export function decideBusinessCandidate(state: BusinessTrackingState, businessId: string, item: BusinessProject, approve: boolean, now: string): BusinessTrackingState {
    const watches = state.watches.map(watch => watch.id !== businessId ? watch : {
        ...watch,
        approvedIds: approve ? Array.from(new Set([...watch.approvedIds, item.id])) : watch.approvedIds.filter(id => id !== item.id),
        excludedIds: approve ? watch.excludedIds.filter(id => id !== item.id) : Array.from(new Set([...watch.excludedIds, item.id])),
        projects: approve ? watch.projects : watch.projects.filter(project => project.id !== item.id),
    });
    const notifications = approve ? state.notifications : state.notifications.map(notification => notification.businessId === businessId && awardKey(notification.project) === awardKey(item)
        ? { ...notification, suppressed: true } : notification);
    return reconcileBusinessTracking({ ...state, watches, notifications }, [item], now);
}

export function parseBusinessTracking(value: string | null): BusinessTrackingState {
    if (!value) return { version: 1, watches: [], notifications: [] };
    const state = JSON.parse(value) as BusinessTrackingState;
    const validProject = (project: BusinessProject) => project && typeof project.id === 'string' && typeof project.title === 'string' && typeof project.municipality === 'string' && typeof project.link === 'string';
    if (state?.version !== 1 || !Array.isArray(state.watches) || !Array.isArray(state.notifications)
        || !state.watches.every(watch => typeof watch.id === 'string' && typeof watch.name === 'string' && typeof watch.municipality === 'string' && validProject(watch.seed) && Array.isArray(watch.projects) && watch.projects.every(validProject) && Array.isArray(watch.approvedIds) && watch.approvedIds.every(id => typeof id === 'string') && Array.isArray(watch.excludedIds) && watch.excludedIds.every(id => typeof id === 'string'))
        || !state.notifications.every(notification => typeof notification.id === 'string' && typeof notification.businessId === 'string' && typeof notification.firm === 'string' && typeof notification.detectedAt === 'string' && validProject(notification.project))) {
        throw new Error('事業ウォッチの保存データを読み取れません。保存内容を確認してください。');
    }
    return state;
}

export function businessFirmProgress(state: BusinessTrackingState, firmName: string, since: string) {
    const key = firmKey(firmName);
    if (!key) return [];
    return state.watches.flatMap(watch => {
        const latestProjects = Array.from(new Map(watch.projects.map(project => [awardKey(project), project])).values());
        const designAward = latestProjects.some(project => hasDesignAward(project)
            && !!project.winningContractor && firmKey(project.winningContractor) === key);
        if (!designAward) return [];
        return watch.projects.filter(project => ['施工', '工事監理'].includes(businessStage(project))
            && project.announcementDate >= since).map(project => ({ businessId: watch.id, businessName: watch.name, project }));
    });
}
