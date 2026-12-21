/**
 * 「内装・建具狙い目」の判定が、実際にあった案件名で期待どおりになるかを確かめる。
 * 外部アクセスなし。判定(src/lib/sales_fit.ts)を変えたら実行する。
 */
import { estimateDesignTiming, evaluateSalesFit, type SalesFitLevel } from '../src/lib/sales_fit';

const CASES: [string, SalesFitLevel][] = [
    ['奈良高校トイレ環境改善整備工事 第８－３２号', 'toilet'],
    ['市営住宅内装等改修工事', 'toilet'],
    ['鴨公幼稚園トイレ及び屋上防水改修工事', 'toilet'],
    ['須恵児童公園トイレ撤去工事', 'facility'],
    ['マンホールトイレシステム築造工事', 'facility'],
    ['志都美小学校改築工事に伴う実施設計業務', 'interior'],
    ['鎌田学童保育所新設工事に伴う設計業務', 'interior'],
    ['【こ政工第2号】桜井市立みなみこども園建設工事', 'interior'],
    ['芝運動公園総合体育館再整備建築基本設計及び芝運動公園市民プール施設解体基本設計業務委託', 'interior'],
    ['今井認定こども園（本園）高圧進相コンデンサ等取替修繕業務', 'facility'],
    ['庁舎南庭東側スロープ設置工事', 'facility'],
    ['光明中学校ＬＥＤ改修工事', 'facility'],
    ['中央体育館屋根改修に伴う建築設計業務委託', 'facility'],
    ['馬見丘陵公園 徒渉池四阿改修実施設計業務', 'facility'],
    ['令和８年度 県営ほ場整備事業 福住山田地区 実施設計業務', 'facility'],
    ['東消防署東部分署自家給油取扱所新築に伴う建築設計業務委託', 'facility'],
    ['生駒南中学校校舎等解体工事', 'facility'],
    ['旧高取町立高取幼稚園除去工事', 'facility'],
    ['大和郡山市耐震改修促進計画改定業務委託', 'general'],
];

const errors: string[] = [];
for (const [title, expected] of CASES) {
    const { level } = evaluateSalesFit(title);
    if (level !== expected) errors.push(`${title}: 期待 ${expected} / 実際 ${level}`);
}
// 修繕の委託に「仕様提案の時期」を出さない。設計には出す。
if (estimateDesignTiming('高圧進相コンデンサ等取替修繕業務', '2026-12-23', '委託')) errors.push('修繕の委託に提案時期が出ている');
if (!estimateDesignTiming('志都美小学校改築工事に伴う実施設計業務', '2026-12-23', 'コンサル')) errors.push('設計業務に提案時期が出ていない');

if (errors.length) {
    console.error(`狙い目の判定に ${errors.length} 件の食い違い:\n${errors.join('\n')}`);
    process.exit(1);
}
console.log(`狙い目の判定: ${CASES.length}件すべて期待どおりです。`);
