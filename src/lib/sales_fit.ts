import type { BiddingItem } from '@/types/bidding';

export type SalesFitLevel = 'toilet' | 'interior' | 'facility' | 'general';

export interface SalesFitResult {
    level: SalesFitLevel;
    label: string;
    shortLabel: string;
    isTarget: boolean;
    badgeClass: string;
}

// トイレブース・間仕切り・建具に直接関わる語
const TOILET_PARTITION_RE = /トイレ|便所|WC棟|間仕切|パーテーション|パーティション|ブース|建具|ドア|扉|内装/;
// 上の語が入っていても、作るのではなく壊す・外構の仕事
const TOILET_EXCLUDE_RE = /(トイレ|便所)[^、・及]{0,6}(撤去|解体|除却)|マンホールトイレ|門扉/;
// 建物をまるごと作る・大きく直す仕事。設備や外装の語が並んでいても内装が動く
const WHOLE_BUILDING_RE = /新築|新設|増築|改築|建て替え|建替|移転|複合施設|大規模改修|大規模改造|長寿命化|リノベ|模様替|建設工事|建設に関する|建設基本計画|建築工事|体育館再整備/;
// 中の間仕切りや建具と縁がある建物
const BUILDING_RE = /校舎|学校|高校|庁舎|公民館|図書館|こども園|保育園|保育所|幼稚園|児童館|学童|バンビーホーム|センター|会館|病院|診療所|スキルスラボ|教育研修棟|体育館|屋内運動場|団地|住宅|支所|出張所|博物館|美術館|集会所|憩いの家|交流館|はうす/;
const RENOVATION_RE = /改修|改造|整備|リニューアル|再整備|改善/;
// 建物の外の仕事。新築・新設と書いてあっても内装は動かない
const OUTDOOR_RE = /ほ場|畑地|農業用|水路|パイプライン|造成|四阿|デッキ|パーゴラ|フェンス|防止柵|スロープ|給油取扱所|駐車場|グラウンド|運動場等|道路|橋梁|下水道|ポンプ|法面|舗装|外構|測量|地質|太陽光|蓄電池|プール|防火水槽|格納庫|分団庫|旧境内|史跡/;
// 設備・屋根外壁・解体だけの仕事
const FACILITY_EXTERIOR_RE = /空調|エアコン|電気設備|受変電|キュービクル|コンデンサ|照明|LED|給排水|給湯|衛生設備|浴槽|ろ過|エレベーター|昇降機|消防設備|自動火災|放送設備|通信|カメラ|映像設備|電源装置|耐震診断|屋根|防水|外壁|塗装|解体|除却|除去|撤去|ベランダ|手摺/;

/**
 * 案件名・概要から、内装建具・トイレブース等の建材営業における狙い目度を判定する。
 */
export function evaluateSalesFit(title: string, description?: string): SalesFitResult {
    // 「体育館の再整備 及び プールの解体」のように1件に2つの仕事が入ることがある。
    // 分けて見て、いちばん自社に近いほうを採る。
    const parts = title.split(/及び|および|並びに|、/).filter(part => part.trim());
    const results = (parts.length > 1 ? [title, ...parts] : [title]).map(part => evaluatePart(part, description));
    const order: SalesFitLevel[] = ['toilet', 'interior', 'facility', 'general'];
    return results.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level))[0];
}

function evaluatePart(title: string, description?: string): SalesFitResult {
    const name = title.normalize('NFKC');
    const text = `${name} ${(description ?? '').normalize('NFKC')}`;
    const facility: SalesFitResult = {
        level: 'facility',
        label: '設備・外まわりが中心',
        shortLabel: '設備・外まわり',
        isTarget: false,
        badgeClass: 'border-stone-200 bg-stone-100 text-stone-600',
    };

    // 除外は案件名だけで判定する。概要は本筋でない工種にも触れるため、
    // 概要の「解体」や「外構」で本命の案件を落とさないようにする。
    const outdoor = OUTDOOR_RE.test(name);
    const facilityOnly = FACILITY_EXTERIOR_RE.test(name) && !WHOLE_BUILDING_RE.test(name);

    if (TOILET_EXCLUDE_RE.test(name)) return facility;
    if (TOILET_PARTITION_RE.test(name) || (!outdoor && !facilityOnly && TOILET_PARTITION_RE.test(text))) {
        return {
            level: 'toilet',
            label: 'トイレ・間仕切り',
            shortLabel: 'トイレ・建具',
            isTarget: true,
            badgeClass: 'border-rose-200 bg-rose-50 text-rose-800',
        };
    }

    if (outdoor || facilityOnly) return facility;

    if (BUILDING_RE.test(name) ? (WHOLE_BUILDING_RE.test(name) || RENOVATION_RE.test(name) || /設計|基本計画/.test(name))
        : WHOLE_BUILDING_RE.test(name)) {
        return {
            level: 'interior',
            label: '建築・内装狙い目',
            shortLabel: '内装狙い目',
            isTarget: true,
            badgeClass: 'border-amber-300 bg-amber-50 text-amber-900',
        };
    }

    return {
        level: 'general',
        label: '一般案件',
        shortLabel: '一般',
        isTarget: false,
        badgeClass: 'border-stone-200 bg-white text-stone-600',
    };
}

/** 収集した案件の判定。一覧・トップ・事務所ページで同じ文章を見て、印がずれないようにする */
export function evaluateItemFit(item: Pick<BiddingItem, 'title' | 'description' | 'brief'>): SalesFitResult {
    return evaluateSalesFit(item.title, [item.description, item.brief?.summary].filter(Boolean).join(' '));
}

export interface DesignTimingEstimate {
    /** 仕様提案しやすい時期のラベル（例: "2026年12月〜2027年2月"） */
    proposalWindow: string;
    /** 本体工事の目安時期ラベル */
    constructionWindow?: string;
    /** 段階の短い説明 */
    stageNote: string;
    /** 現在がちょうど仕様提案の適期かどうか */
    isNowHot: boolean;
}

function addMonths(base: Date, months: number): Date {
    const d = new Date(base.getTime());
    d.setMonth(d.getMonth() + months);
    return d;
}

function formatYearMonth(d: Date): string {
    return `${d.getFullYear()}年${d.getMonth() + 1}月`;
}

/**
 * 設計業務の開札日・公告日から「仕様提案しやすい時期」と「本体工事の目安」を算出する。
 */
export function estimateDesignTiming(
    title: string,
    dateStr?: string,
    type?: string,
    now: Date = new Date(),
): DesignTimingEstimate | null {
    const normalized = title.normalize('NFKC');
    // 種別の「委託」には修繕や点検も入るので、案件名に設計・監理と書いてあるものだけを見る
    const isDesign = /設計|監理|基本計画/.test(normalized) || type === '設計';
    if (!isDesign || !dateStr) return null;

    const match = dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!match) return null;
    const base = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (Number.isNaN(base.getTime())) return null;

    const isSupervisionOnly = /監理/.test(normalized) && !/設計/.test(normalized);
    if (isSupervisionOnly) {
        return {
            proposalWindow: `${formatYearMonth(base)}〜`,
            stageNote: '監理フェーズ（施工・仕様確認期）',
            isNowHot: false,
        };
    }

    const isBasicDesign = /基本設計/.test(normalized);
    const startOffset = isBasicDesign ? 1 : 0;
    const endOffset = isBasicDesign ? 4 : 3;
    const constructionStart = isBasicDesign ? 6 : 4;
    const constructionEnd = isBasicDesign ? 12 : 9;

    const propStart = addMonths(base, startOffset);
    const propEnd = addMonths(base, endOffset);
    const constStart = addMonths(base, constructionStart);
    const constEnd = addMonths(base, constructionEnd);

    const isNowHot = now.getTime() >= base.getTime() && now.getTime() <= propEnd.getTime();

    return {
        proposalWindow: `${formatYearMonth(propStart)}〜${formatYearMonth(propEnd)}`,
        constructionWindow: `${formatYearMonth(constStart)}〜${formatYearMonth(constEnd)}頃`,
        stageNote: isBasicDesign ? '基本設計 → 仕様提案どき' : '実施設計 → 図面・仕様確定前',
        isNowHot,
    };
}
