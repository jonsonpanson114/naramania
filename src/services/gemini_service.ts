
import { GoogleGenerativeAI, type Part } from "@google/generative-ai";

export interface ExtractedBiddingInfo {
    estimatedPrice?: string;
    winningContractor?: string;
    designFirm?: string;
    constructionPeriod?: string;
    description?: string;
    tags?: string[];
}

export interface TargetedPdfResultInfo {
    title: string;
    found: boolean;
    status?: string;
    winningContractor?: string;
}

const BIDDING_INFO_SCHEMA = {
    type: "object",
    properties: {
        estimatedPrice: { type: "string", nullable: true },
        winningContractor: { type: "string", nullable: true },
        designFirm: { type: "string", nullable: true },
        constructionPeriod: { type: "string", nullable: true },
        description: { type: "string" },
        tags: {
            type: "array",
            items: { type: "string" }
        }
    },
    required: ["description"]
};

// 先頭が本命で、提供が終わって使えない(404)ときだけ次へ移る。
// gemini-3.7-flash は 3.8-flash に、gemini-2.5-flash は 3.5-flash-lite に自動で転送される
// (ai.google.dev/gemini-api/docs/deprecations)ため、並べても予備にならない。
// 環境変数を設定したときは、そこに書いたモデルだけを書いた順に使う。
//
// PDFに gemini-3.5-flash-lite は使わない。2027-01-02 に同じ資料で比べたところ、
// 結果PDF81件中2件で落札者名を読み違え(タツタ→タッタ等)、概要では落札金額が抜けた。
const PDF_EXTRACTION_MODELS = buildModelCandidates(
    process.env.GOOGLE_GENERATIVE_AI_PDF_MODEL,
    process.env.GOOGLE_GENERATIVE_AI_PDF_MODELS,
    ["gemini-3.8-flash", "gemini-3.6-flash"],
);
const TEXT_EXTRACTION_MODELS = buildModelCandidates(
    process.env.GOOGLE_GENERATIVE_AI_TEXT_MODEL,
    process.env.GOOGLE_GENERATIVE_AI_TEXT_MODELS,
    ["gemini-3.5-flash-lite", "gemini-3.8-flash"],
);

function buildModelCandidates(
    primary: string | undefined,
    extraList: string | undefined,
    defaultModels: string[],
): string[] {
    const configured = [primary, ...(extraList || '').split(',')]
        .map((model) => model?.trim())
        .filter((model): model is string => Boolean(model));

    return Array.from(new Set(configured.length > 0 ? configured : defaultModels));
}

function getApiKey(): string {
    return process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || "";
}

function isRetryableStatus(status: number): boolean {
    return status === 429 || status === 500 || status === 503;
}

function isModelUnavailableStatus(status: number): boolean {
    return status === 404;
}

function getErrorStatus(error: unknown): number {
    return error && typeof error === 'object' && 'status' in error ? (error.status as number) : 500;
}

// 請求額の内訳をあとから確かめられるよう、1回ごとの使用量を実行記録に残す。思考分も出力として課金される
function logUsage(label: string, modelName: string, usage: unknown): void {
    const u = (usage || {}) as { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
    console.log(`[gemini] ${label} ${modelName} 入力${u.promptTokenCount ?? 0} 出力${u.candidatesTokenCount ?? 0} 思考${u.thoughtsTokenCount ?? 0}`);
}

/** JSONの答えを1つ得る。答えが得られなければ例外にする */
async function generateJson<T>(options: {
    label: string;
    models: string[];
    parts: (string | Part)[];
    schema: object;
    retries: number;
}): Promise<T> {
    const apiKey = getApiKey();
    if (!apiKey) throw new Error("Gemini のAPIキーが設定されていません");

    const genAI = new GoogleGenerativeAI(apiKey);
    for (const modelName of options.models) {
        const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: {
                responseMimeType: "application/json",
                responseSchema: options.schema as never,
            },
        });

        for (let attempt = 1; attempt <= options.retries; attempt++) {
            try {
                const result = await model.generateContent(options.parts);
                logUsage(options.label, modelName, result.response.usageMetadata);
                return JSON.parse(result.response.text()) as T;
            } catch (error: unknown) {
                const status = getErrorStatus(error);
                if (isModelUnavailableStatus(status)) {
                    console.warn(`[gemini] ${modelName} は使えません。次のモデルを試します`);
                    break;
                }
                if (!isRetryableStatus(status) || attempt === options.retries) throw error;
                await new Promise(resolve => setTimeout(resolve, status === 429 ? 20000 : 10000));
            }
        }
    }

    throw new Error(`使える Gemini のモデルがありません: ${options.models.join(', ')}`);
}

function pdfPart(pdfBuffer: Buffer, mimeType: string = "application/pdf"): Part {
    return { inlineData: { data: pdfBuffer.toString("base64"), mimeType } };
}

export async function extractBiddingInfoFromPDF(pdfBuffer: Buffer, mimeType: string = "application/pdf"): Promise<ExtractedBiddingInfo | null> {
    if (!getApiKey()) return null;

    const prompt = `
この入札資料（PDF）から情報を抽出してください。
「落札業者名」は最優先で探し、JVの場合はJV名をそのまま抽出してください。
タグは、案件内容にふさわしい一般的な用語を3つまで選んでください（例：耐震, 改修, 建築, 電気, 空調, 調査）。
`;

    try {
        return await generateJson<ExtractedBiddingInfo>({
            label: "資料の要約",
            models: PDF_EXTRACTION_MODELS,
            parts: [prompt, pdfPart(pdfBuffer, mimeType)],
            schema: BIDDING_INFO_SCHEMA,
            retries: 5,
        });
    } catch (error: unknown) {
        console.error("Gemini Native PDF API Error:", error);
        return null;
    }
}

export async function extractBiddingInfoFromText(text: string): Promise<ExtractedBiddingInfo | null> {
    if (!getApiKey()) return null;

    const prompt = `テキストから入札情報を抽出してください:\n---\n${text}\n---`;

    try {
        return await generateJson<ExtractedBiddingInfo>({
            label: "本文の要約",
            models: TEXT_EXTRACTION_MODELS,
            parts: [prompt],
            schema: BIDDING_INFO_SCHEMA,
            retries: 5,
        });
    } catch (error: unknown) {
        console.error("Gemini API Error:", error);
        return null;
    }
}

/**
 * 入札公告PDFから案件名だけを取り出す。
 *
 * 高取町のようにHTML側へ案件名を出さず、スキャン画像のPDFだけを貼る自治体があり、
 * pdf-parse ではテキスト層が無いため1文字も取れない。案件名が無いと
 * 「入札情報（令和8年9月29日執行）」のような見出ししか残らず、
 * 建築案件かどうかを判定できずに丸ごと除外されてしまう。
 *
 * 既存の BIDDING_INFO_SCHEMA に項目を足すと全自治体の抽出結果に影響するため、
 * 案件名専用の最小スキーマで独立させている。
 *
 * 読めたが案件名が無ければ null、AIが答えられなければ例外にする(extractProjectBrief と同じ理由)。
 */
export async function extractAnnouncementTitleFromPDF(
    pdfBuffer: Buffer,
    mimeType: string = "application/pdf",
): Promise<string | null> {
    const prompt = `
この入札公告から「工事名」「業務名」にあたる案件名を1つだけ抜き出してください。
原文の表記をそのまま使い、番号・記号・説明文は含めないでください。
案件名が読み取れない場合は空文字を返してください。
`;

    const parsed = await generateJson<{ title?: string }>({
        label: "公告の案件名",
        models: PDF_EXTRACTION_MODELS,
        parts: [prompt, pdfPart(pdfBuffer, mimeType)],
        schema: {
            type: "object",
            properties: { title: { type: "string" } },
            required: ["title"],
        },
        retries: 3,
    });
    return parsed.title?.trim() || null;
}

export interface ProjectBrief {
    /** この案件の資料に書かれていたか。別の案件の資料しか無ければ false */
    found: boolean;
    /** 何をする工事・業務か。案件名の言い換えではなく中身を書く */
    summary?: string;
    /** 施工場所・履行場所 */
    location?: string;
    /** 構造・階数・面積・棟数・数量などの規模 */
    scale?: string;
    /** 工期・履行期間 */
    period?: string;
    /** 予定価格・最低制限価格など */
    price?: string;
    /** 等級・業種・実績・地域などの参加資格 */
    qualification?: string;
}

const PROJECT_BRIEF_SCHEMA = {
    type: "object",
    properties: {
        found: { type: "boolean" },
        summary: { type: "string", nullable: true },
        location: { type: "string", nullable: true },
        scale: { type: "string", nullable: true },
        period: { type: "string", nullable: true },
        price: { type: "string", nullable: true },
        qualification: { type: "string", nullable: true },
    },
    required: ["found"],
};

/**
 * 案件名を指定して、公告ページやPDFから中身を読み取る。
 *
 * 以前の抽出は案件を指定しておらず「概要」の中身も指示していなかったため、
 * 49件中42件が案件名の繰り返しで、住所だけ・別の資料の題名だけの概要もあった。
 * 1つの資料に複数の案件が載る自治体が多いので、案件名で対象を絞らせる。
 *
 * AIが答えられなかったとき(キーの失効・停止・不調)は例外にする。null を返すと
 * 「資料に記述が無かった」と区別できず、読み終えた案件として二度と読まれなくなる。
 */
export async function extractProjectBrief(
    target: { title: string; municipality: string },
    source: { pageText?: string; pdfs?: Buffer[] },
): Promise<ProjectBrief> {
    const prompt = `
次の資料から、指定した案件1件についてだけ情報を抜き出してください。

案件名: ${target.title}
発注者: ${target.municipality}

守ること:
- 資料に書かれていることだけを答える。推測で補わない。書かれていない項目は null にする
- 資料には別の案件も載っていることがある。指定の案件の内容だけを使う
- 指定の案件についての記述が資料に無ければ found を false にする
- summary は、どの建物の何を、どう工事するのかを1〜3文で書く。案件名の繰り返しや「〜の入札公告です」は書かない
- location は施工場所、scale は構造・階数・面積・棟数・数量、period は工期、price は予定価格など金額、qualification は等級・業種・実績など参加資格

${source.pageText ? `--- 公告ページの本文 ---\n${source.pageText}\n---` : ""}
`;
    return generateJson<ProjectBrief>({
        label: "案件の概要",
        models: PDF_EXTRACTION_MODELS,
        parts: [prompt, ...(source.pdfs || []).map(pdf => pdfPart(pdf))],
        schema: PROJECT_BRIEF_SCHEMA,
        retries: 3,
    });
}

const TARGETED_RESULTS_SCHEMA = {
    type: "object",
    properties: {
        results: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    title: { type: "string" },
                    found: { type: "boolean" },
                    status: { type: "string", nullable: true },
                    winningContractor: { type: "string", nullable: true },
                },
                required: ["title", "found"],
            },
        },
    },
    required: ["results"],
};

export async function extractTargetedResultsFromPDF(
    pdfBuffer: Buffer,
    titles: string[],
    mimeType: string = "application/pdf",
): Promise<TargetedPdfResultInfo[] | null> {
    if (!getApiKey() || titles.length === 0) return null;

    const prompt = `
このPDFは入札結果資料です。次の案件名ごとに、PDF内に存在するかどうかを判定し、見つかった場合は結果ステータス（落札・不調・取止め等）と落札者名を抽出してください。
表記ゆれがあっても同じ案件なら一致として扱ってください。
案件名:
${titles.map((title, index) => `${index + 1}. ${title}`).join("\n")}
`;

    // 空白や全角半角の違いだけで、読めた結果を取りこぼさない
    const normalize = (title: string) => title.normalize("NFKC").replace(/\s+/g, "");
    const pick = (results: TargetedPdfResultInfo[] | undefined, title: string) =>
        results?.find(result => normalize(result.title) === normalize(title));

    try {
        const parsed = await generateJson<{ results?: TargetedPdfResultInfo[] }>({
            label: "入札結果",
            models: PDF_EXTRACTION_MODELS,
            parts: [prompt, pdfPart(pdfBuffer, mimeType)],
            schema: TARGETED_RESULTS_SCHEMA,
            retries: 3,
        });
        return titles.map(title => ({ ...(pick(parsed.results, title) ?? { found: false }), title }));
    } catch (error: unknown) {
        console.error("Gemini Targeted PDF API Error:", error);
        return null;
    }
}
