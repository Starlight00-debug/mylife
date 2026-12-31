import {
  blobToBase64,
  DEFAULT_GEMINI_MODEL,
  GeminiError,
  sendGeminiRequest,
  type GeminiClientOptions,
  type GeminiContentPart,
} from "./ai";
import { base } from "./data";
import {
  type LevelTestFormNumber,
  type LevelTestReadingItem,
  type LevelTestSpeakingItem,
} from "./lang-data/level-tests";
import { prepareMediaForGemini } from "./piano-media";
import {
  isLevelTestScore,
  type TalkLang,
  type TalkScore,
  type TalkSubscores,
} from "./talk-score";
import type { VoiceTake } from "./voice-recorder";

export const LEVEL_TEST_PRIMARY_MODEL = DEFAULT_GEMINI_MODEL;
export const LEVEL_TEST_RUBRIC_VERSION = 1;
export const LEVEL_TEST_INTERVAL_DAYS = 14;
export const MAX_RERECORDS_PER_ITEM = 1;
export const LEVEL_TEST_MAX_RECORD_SEC = 35;

export const LEVEL_TEST_FORM_LABELS: Record<LevelTestFormNumber, string> = {
  1: "시험지 A",
  2: "시험지 B",
  3: "시험지 C",
};

const LANG_ENGLISH_NAMES: Record<TalkLang, string> = {
  en: "English",
  ja: "Japanese",
  zh: "Mandarin Chinese (Simplified)",
};

export interface ReadingTranscriptEntry {
  transcript: string;
  hiragana?: string;
}

export interface ReadingDeliveryItemResult {
  id: string;
  index: number;
  expected: string;
  heard: string;
  score: number;
  skipped: boolean;
}

export interface ReadingTranscriptionResult {
  transcripts: Record<number, ReadingTranscriptEntry>;
  model: string;
}

export interface SpeakingEvaluationResult {
  scores: TalkSubscores;
  speakingScore: number;
  pronunciationTips: string[];
  strength: string;
  nextFocus: string;
  model: string;
}

export interface LevelTestResultSummary {
  form: LevelTestFormNumber;
  readingScore: number;
  speakingScore: number;
  total: number;
  scores: TalkSubscores;
  pronunciationTips: string[];
  strength: string;
  nextFocus: string;
  readingItems: ReadingDeliveryItemResult[];
  model: string;
  differentModel: boolean;
}

export const LEVEL_TEST_SPEAKING_RUBRIC_PROMPT = [
  "당신은 언어 회화 레벨 테스트 채점관입니다. 학습자의 말하기 녹음을 듣고 응답된 각 문항별로 아래 4개 항목을 0~5 정수로 채점하세요.",
  "고정 채점 기준 (level-test v1):",
  "- sentence(문장 만들기): 0=무응답·이해 불가, 1=단어 1~2개 나열, 2=아주 짧은 고정 구문, 3=기본 단문 완성, 4=자연스러운 연결 문장, 5=풍부하고 자연스러운 복문 구사",
  "- vocabulary(어휘): 0=관련 어휘 없음, 1=극소수 기초 단어, 2=제한적 반복 어휘, 3=질문에 맞는 기본 어휘, 4=적절하고 정확한 어휘, 5=다양하고 자연스러운 어휘",
  "- grammar(문법 정확성): 0=의미 파악 불가, 1=문법 오류로 이해 어려움, 2=잦은 오류지만 뜻 짐작 가능, 3=기본 문법 대체로 맞음, 4=가벼운 실수만 있음, 5=대체로 정확하고 자연스러움",
  "- flow(질문에 맞게 답하기): 0=질문과 무관·무응답, 1=질문 일부만 겨우 반응, 2=핵심은 맞으나 매우 짧음, 3=질문에 적절히 답함, 4=충분한 내용으로 자연스럽게 답함, 5=질문 의도에 정확하고 구체적으로 답함",
  "규칙: 발음 점수는 절대 만들지 마세요. 실제로 들린 고칠 발음 조언만 쉬운 한국어로 최대 2개까지 pronunciationTips에 적고, 뚜렷한 발음 문제가 없으면 빈 배열로 두세요.",
  "넘긴 문항은 채점 목록(perQuestion)에 넣지 마세요(앱이 0점으로 합산합니다).",
  "strength에는 잘한 점 1개, nextFocus에는 다음에 연습할 점 1개를 짧은 한국어 한 문장으로 적으세요.",
].join(" ");

export function pickNextLevelTestForm(
  lang: TalkLang,
  rows: readonly TalkScore[],
): LevelTestFormNumber {
  const latest = [...rows]
    .filter((r) => isLevelTestScore(r) && r.lang === lang && r.testForm)
    .sort((a, b) =>
      a.date === b.date
        ? a.createdAt.localeCompare(b.createdAt)
        : a.date.localeCompare(b.date),
    )
    .at(-1);
  if (!latest?.testForm) return 1;
  return (((latest.testForm % 3) + 1) as LevelTestFormNumber);
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const baseMs = Date.parse(`${isoDate}T12:00:00Z`);
  if (!Number.isFinite(baseMs)) return isoDate;
  return new Date(baseMs + days * 86400000).toISOString().slice(0, 10);
}

export function isDifferentLevelTestModel(
  row: Pick<TalkScore, "model" | "scoringModel">,
): boolean {
  const used = (row.scoringModel || row.model || "").trim();
  return Boolean(used) && used !== LEVEL_TEST_PRIMARY_MODEL;
}

export function resolveLevelTestModel(
  readingModel: string,
  speakingModel: string,
): { model: string; differentModel: boolean } {
  const r = readingModel.trim();
  const s = speakingModel.trim();
  const model =
    r && s ? (r === s ? r : `${r} / ${s}`) : r || s || LEVEL_TEST_PRIMARY_MODEL;
  return {
    model,
    differentModel: model !== LEVEL_TEST_PRIMARY_MODEL,
  };
}

export function computeLevelTestTotal(
  readingScore: number,
  speakingScore: number,
): number {
  return Math.round((readingScore + speakingScore) / 2);
}

function toHalfWidth(text: string): string {
  return text.replace(/[０-９Ａ-Ｚａ-ｚ]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
  );
}

function katakanaToHiragana(text: string): string {
  return text.replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60),
  );
}

const EN_NUMBER_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bzero\b/g, "0"],
  [/\bthirty\b/g, "30"],
  [/\btwenty\b/g, "20"],
  [/\bforty\b/g, "40"],
  [/\bfifty\b/g, "50"],
  [/\bsixty\b/g, "60"],
  [/\bseventy\b/g, "70"],
  [/\beighty\b/g, "80"],
  [/\bninety\b/g, "90"],
  [/\bten\b/g, "10"],
  [/\beleven\b/g, "11"],
  [/\btwelve\b/g, "12"],
  [/\bthirteen\b/g, "13"],
  [/\bfourteen\b/g, "14"],
  [/\bfifteen\b/g, "15"],
  [/\bsixteen\b/g, "16"],
  [/\bseventeen\b/g, "17"],
  [/\beighteen\b/g, "18"],
  [/\bnineteen\b/g, "19"],
  [/\bone\b/g, "1"],
  [/\btwo\b/g, "2"],
  [/\bthree\b/g, "3"],
  [/\bfour\b/g, "4"],
  [/\bfive\b/g, "5"],
  [/\bsix\b/g, "6"],
  [/\bseven\b/g, "7"],
  [/\beight\b/g, "8"],
  [/\bnine\b/g, "9"],
];

function normalizeChineseNumbers(text: string): string {
  const digitMap: Record<string, number> = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    两: 2,
    兩: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  return text.replace(/[一二两兩三四五六七八九]?十[一二两兩三四五六七八九]?|[零〇一二两兩三四五六七八九]/g, (match) => {
    if (match.includes("十")) {
      const [tensStr, onesStr] = match.split("十");
      const tens = tensStr ? (digitMap[tensStr] ?? 1) : 1;
      const ones = onesStr ? (digitMap[onesStr] ?? 0) : 0;
      return String(tens * 10 + ones);
    }
    return String(digitMap[match] ?? match);
  });
}

// Common kanji/counter readings used across Japanese level-test reading forms
// so kanji vs kana or digit vs kanji numeral never penalizes delivery scores.
const JA_KANJI_EQUIVALENTS: ReadonlyArray<readonly [string, string]> = [
  ["日本語", "にほんご"],
  ["練習", "れんしゅう"],
  ["毎日", "まいにち"],
  ["難しい", "むずかしい"],
  ["少し", "すこし"],
  ["予定", "よてい"],
  ["明日", "あした"],
  ["ホテル", "ほてる"],
  ["コーヒー", "こーひー"],
  ["コンビニ", "こんびに"],
  ["カフェ", "かふぇ"],
  ["メニュー", "めにゅー"],
  ["歩いて", "あるいて"],
  ["歩い", "あるい"],
  ["十分", "じゅっぷん"],
  ["10分", "じゅっぷん"],
  ["じっぷん", "じゅっぷん"],
  ["二杯", "にはい"],
  ["2杯", "にはい"],
  ["2はい", "にはい"],
  ["二はい", "にはい"],
  ["八時", "はちじ"],
  ["8時", "はちじ"],
  ["8じ", "はちじ"],
  ["三つ", "みっつ"],
  ["3つ", "みっつ"],
  ["二つ", "ふたつ"],
  ["2つ", "ふたつ"],
  ["三回", "さんかい"],
  ["3回", "さんかい"],
  ["3かい", "さんかい"],
  ["毎週", "まいしゅう"],
  ["公園", "こうえん"],
  ["近く", "ちかく"],
  ["予約", "よやく"],
  ["席", "せき"],
  ["温泉", "おんせん"],
  ["旅行", "りょこう"],
  ["時間", "じかん"],
  ["友達", "ともだち"],
  ["昨日", "きのう"],
  ["今日", "きょう"],
  ["楽しい", "たのしい"],
  ["過ごし", "すごし"],
  ["話して", "はなして"],
  ["会社", "かいしゃ"],
  ["電車", "でんしゃ"],
  ["行き", "いき"],
  ["行っ", "いっ"],
  ["思っ", "おもっ"],
  ["見ても", "みても"],
  ["お願い", "おねがい"],
  ["水", "みず"],
  ["駅", "えき"],
  ["朝", "あさ"],
  ["出る", "でる"],
  ["雨", "あめ"],
  ["杯", "はい"],
  ["分", "ふん"],
  ["時", "じ"],
  ["回", "かい"],
];

function jaNumberToHiragana(num: number): string {
  const ones = [
    "ぜろ",
    "いち",
    "に",
    "さん",
    "よん",
    "ご",
    "ろく",
    "なな",
    "はち",
    "きゅう",
  ];
  if (num < 10) return ones[num] ?? String(num);
  if (num < 100) {
    const t = Math.floor(num / 10);
    const o = num % 10;
    return `${t === 1 ? "" : ones[t]}じゅう${o ? ones[o] : ""}`;
  }
  return String(num);
}

function normalizeJapaneseForDelivery(text: string): string {
  let s = toHalfWidth(text).trim();
  for (const [kanji, kana] of JA_KANJI_EQUIVALENTS) {
    s = s.split(kanji).join(kana);
  }
  s = katakanaToHiragana(s);
  // Normalize remaining standalone kanji numerals and Arabic digits to hiragana
  s = s.replace(/[一二三四五六七八九]?十[一二三四五六七八九]?|[〇一二三四五六七八九]/g, (m) => {
    const map: Record<string, number> = {
      〇: 0,
      一: 1,
      二: 2,
      三: 3,
      四: 4,
      五: 5,
      六: 6,
      七: 7,
      八: 8,
      九: 9,
    };
    if (m.includes("十")) {
      const [tStr, oStr] = m.split("十");
      const n = (tStr ? (map[tStr] ?? 1) : 1) * 10 + (oStr ? (map[oStr] ?? 0) : 0);
      return jaNumberToHiragana(n);
    }
    return jaNumberToHiragana(map[m] ?? 0);
  });
  s = s.replace(/\d+/g, (digits) => {
    const n = Number(digits);
    return Number.isInteger(n) && n >= 0 && n < 100
      ? jaNumberToHiragana(n)
      : digits;
  });
  return s.replace(/[\s\p{P}\p{S}]+/gu, "");
}

export function normalizeForDelivery(lang: TalkLang, text: string): string {
  const half = toHalfWidth(text).trim();
  if (!half) return "";
  if (lang === "ja") return normalizeJapaneseForDelivery(half);
  if (lang === "zh") {
    return normalizeChineseNumbers(half)
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}]+/gu, "");
  }
  let en = half.toLowerCase();
  for (const [pattern, digit] of EN_NUMBER_WORDS) {
    en = en.replace(pattern, digit);
  }
  return en.replace(/[\s\p{P}\p{S}]+/gu, "");
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const curr = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[n];
}

function normalizedSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 100;
  const maxLen = Math.max(a.length, b.length);
  const dist = levenshtein(a, b);
  return Math.max(0, Math.min(100, Math.round((1 - dist / maxLen) * 100)));
}

export function scoreReadingDelivery(
  lang: TalkLang,
  item: Pick<LevelTestReadingItem, "text" | "reading">,
  heard: ReadingTranscriptEntry | string | undefined,
): number {
  const entry: ReadingTranscriptEntry =
    typeof heard === "string"
      ? { transcript: heard }
      : (heard ?? { transcript: "" });
  const heardText = entry.transcript?.trim() ?? "";
  const heardHiragana = entry.hiragana?.trim() ?? "";
  if (!heardText && !heardHiragana) return 0;

  const refCandidates = [normalizeForDelivery(lang, item.text)];
  if (lang === "ja" && item.reading) {
    refCandidates.push(normalizeForDelivery("ja", item.reading));
  }
  const heardCandidates: string[] = [];
  if (heardText) heardCandidates.push(normalizeForDelivery(lang, heardText));
  if (lang === "ja" && heardHiragana) {
    heardCandidates.push(normalizeForDelivery("ja", heardHiragana));
  }

  let best = 0;
  for (const h of heardCandidates) {
    for (const r of refCandidates) {
      best = Math.max(best, normalizedSimilarity(h, r));
    }
  }
  return best;
}

export function computeReadingDeliveryResults(
  lang: TalkLang,
  items: readonly LevelTestReadingItem[],
  transcripts: Readonly<Record<number, ReadingTranscriptEntry>>,
  recordedIndices: ReadonlySet<number>,
): { readingScore: number; results: ReadingDeliveryItemResult[] } {
  const results: ReadingDeliveryItemResult[] = items.map((item, idx) => {
    const oneBased = idx + 1;
    const skipped = !recordedIndices.has(oneBased);
    const entry = skipped ? undefined : transcripts[oneBased];
    const score = skipped ? 0 : scoreReadingDelivery(lang, item, entry);
    return {
      id: item.id,
      index: oneBased,
      expected: item.text,
      heard: entry?.transcript?.trim() ?? "",
      score,
      skipped,
    };
  });
  const total = results.reduce((sum, r) => sum + r.score, 0);
  const readingScore = results.length ? Math.round(total / results.length) : 0;
  return { readingScore, results };
}

async function takeToInlineAudioPart(
  take: VoiceTake,
): Promise<{ inlineData: { mimeType: string; data: string } }> {
  const prepared = await prepareMediaForGemini(
    take.blob,
    "audio",
    take.mimeType,
  );
  const data = await blobToBase64(prepared.blob);
  return { inlineData: { mimeType: prepared.mimeType, data } };
}

/**
 * Request 1: Transcribe recorded reading clips literally.
 * By design, this function never receives the reference answer sentences.
 */
export async function requestReadingTranscriptions(
  lang: TalkLang,
  recordings: readonly { index: number; take: VoiceTake }[],
  options?: GeminiClientOptions,
): Promise<ReadingTranscriptionResult> {
  if (!recordings.length) {
    return { transcripts: {}, model: "" };
  }
  const parts: GeminiContentPart[] = [
    {
      text: [
        `다음은 ${LANG_ENGLISH_NAMES[lang]} 읽기 녹음 ${recordings.length}개입니다.`,
        "각 번호의 오디오에서 실제로 들리는 말만 그대로 받아쓰세요.",
        "들리지 않거나 침묵이면 빈 문자열(\"\")로 적고, 들리지 않은 단어를 추측해 채우지 마세요.",
        lang === "ja"
          ? "일본어는 들린 그대로의 transcript와 함께, 들린 소리를 순수 히라가나로 적은 hiragana도 함께 반환하세요."
          : "",
      ]
        .filter(Boolean)
        .join(" "),
    },
  ];
  for (const rec of recordings) {
    parts.push({ text: `오디오 ${rec.index}번:` });
    parts.push(await takeToInlineAudioPart(rec.take));
  }

  let usedModel = "";
  const raw = await sendGeminiRequest({
    feature: "language",
    model: LEVEL_TEST_PRIMARY_MODEL,
    ignoreRecentModel: true,
    skipRememberModel: true,
    onResponseModel: (m) => {
      usedModel = m;
    },
    systemInstruction:
      "You are a verbatim speech transcriber. Transcribe only what is actually spoken in each numbered audio clip. Never invent missing words. Output strict JSON matching the schema.",
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          items: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                index: { type: "INTEGER" },
                transcript: { type: "STRING" },
                ...(lang === "ja" ? { hiragana: { type: "STRING" } } : {}),
              },
              required: ["index", "transcript"],
            },
          },
        },
        required: ["items"],
      },
    },
    options,
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new GeminiError("malformed");
  }
  const list = (parsed as { items?: unknown } | null)?.items;
  if (!Array.isArray(list)) throw new GeminiError("malformed");

  const validIndices = new Set(recordings.map((r) => r.index));
  const transcripts: Record<number, ReadingTranscriptEntry> = {};
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.index !== "number" ||
      !Number.isInteger(obj.index) ||
      !validIndices.has(obj.index) ||
      typeof obj.transcript !== "string"
    )
      continue;
    transcripts[obj.index] = {
      transcript: obj.transcript.trim(),
      ...(typeof obj.hiragana === "string" && obj.hiragana.trim()
        ? { hiragana: obj.hiragana.trim() }
        : {}),
    };
  }
  for (const rec of recordings) {
    if (!(rec.index in transcripts)) {
      throw new GeminiError("malformed");
    }
  }
  return { transcripts, model: usedModel || LEVEL_TEST_PRIMARY_MODEL };
}

export function aggregateSpeakingScores(
  totalQuestions: number,
  perQuestion: ReadonlyMap<number, TalkSubscores>,
): { scores: TalkSubscores; speakingScore: number } {
  const denom = Math.max(1, totalQuestions);
  let sentenceSum = 0;
  let vocabularySum = 0;
  let grammarSum = 0;
  let flowSum = 0;
  for (let i = 1; i <= denom; i++) {
    const q = perQuestion.get(i);
    if (!q) continue;
    sentenceSum += q.sentence;
    vocabularySum += q.vocabulary;
    grammarSum += q.grammar;
    flowSum += q.flow;
  }
  const scores: TalkSubscores = {
    sentence: Math.round(sentenceSum / denom),
    vocabulary: Math.round(vocabularySum / denom),
    grammar: Math.round(grammarSum / denom),
    flow: Math.round(flowSum / denom),
  };
  const totalPoints = sentenceSum + vocabularySum + grammarSum + flowSum;
  const speakingScore = Math.round((totalPoints / (denom * 20)) * 100);
  return { scores, speakingScore };
}

/**
 * Request 2: Evaluate recorded speaking answers in a single Gemini request.
 * Skipped questions are scored 0 in app code.
 */
export async function requestSpeakingEvaluation(
  lang: TalkLang,
  questions: readonly LevelTestSpeakingItem[],
  recordings: readonly { index: number; take: VoiceTake }[],
  options?: GeminiClientOptions,
): Promise<SpeakingEvaluationResult> {
  if (!recordings.length) {
    return {
      scores: { sentence: 0, vocabulary: 0, grammar: 0, flow: 0 },
      speakingScore: 0,
      pronunciationTips: [],
      strength: "말하기 문항을 모두 넘겼어요.",
      nextFocus: "다음 시험에서는 첫 번째 쉬운 질문부터 짧게 한 문장 말해 보세요.",
      model: "",
    };
  }

  const byIndex = new Map(recordings.map((r) => [r.index, r.take]));
  const parts: GeminiContentPart[] = [
    {
      text: `${LANG_ENGLISH_NAMES[lang]} 말하기 시험(${questions.length}문항)입니다. 녹음이 있는 문항만 perQuestion에 채점하세요. 넘긴 문항은 앱이 0점으로 처리합니다.`,
    },
  ];
  for (let i = 0; i < questions.length; i++) {
    const idx = i + 1;
    const q = questions[i];
    const take = byIndex.get(idx);
    if (take) {
      parts.push({
        text: `질문 ${idx} (${q.text} / 뜻: ${q.meaning}) - 학습자 답변 오디오:`,
      });
      parts.push(await takeToInlineAudioPart(take));
    } else {
      parts.push({
        text: `질문 ${idx} (${q.text} / 뜻: ${q.meaning}) - 모르겠어요로 넘김 (0점 처리)`,
      });
    }
  }

  let usedModel = "";
  const raw = await sendGeminiRequest({
    feature: "language",
    model: LEVEL_TEST_PRIMARY_MODEL,
    ignoreRecentModel: true,
    skipRememberModel: true,
    onResponseModel: (m) => {
      usedModel = m;
    },
    systemInstruction: LEVEL_TEST_SPEAKING_RUBRIC_PROMPT,
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          perQuestion: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                index: { type: "INTEGER" },
                sentence: { type: "INTEGER" },
                vocabulary: { type: "INTEGER" },
                grammar: { type: "INTEGER" },
                flow: { type: "INTEGER" },
              },
              required: ["index", "sentence", "vocabulary", "grammar", "flow"],
            },
          },
          pronunciationTips: {
            type: "ARRAY",
            maxItems: 2,
            items: { type: "STRING" },
          },
          strength: { type: "STRING" },
          nextFocus: { type: "STRING" },
        },
        required: ["perQuestion", "pronunciationTips", "strength", "nextFocus"],
      },
    },
    options,
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new GeminiError("malformed");
  }
  const obj = parsed as Record<string, unknown> | null;
  if (!obj || typeof obj !== "object" || !Array.isArray(obj.perQuestion)) {
    throw new GeminiError("malformed");
  }

  const perQuestion = new Map<number, TalkSubscores>();
  for (const item of obj.perQuestion) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const idx = rec.index;
    if (
      typeof idx !== "number" ||
      !Number.isInteger(idx) ||
      !byIndex.has(idx)
    )
      continue;
    const keys = ["sentence", "vocabulary", "grammar", "flow"] as const;
    const sub: Record<string, number> = {};
    let valid = true;
    for (const key of keys) {
      const val = rec[key];
      if (
        typeof val !== "number" ||
        !Number.isInteger(val) ||
        val < 0 ||
        val > 5
      ) {
        valid = false;
        break;
      }
      sub[key] = val;
    }
    if (valid) perQuestion.set(idx, sub as unknown as TalkSubscores);
  }

  for (const rec of recordings) {
    if (!perQuestion.has(rec.index)) {
      throw new GeminiError("malformed");
    }
  }

  const strength =
    typeof obj.strength === "string" ? obj.strength.trim() : "";
  const nextFocus =
    typeof obj.nextFocus === "string" ? obj.nextFocus.trim() : "";
  if (!strength || !nextFocus) throw new GeminiError("malformed");

  const pronunciationTips = Array.isArray(obj.pronunciationTips)
    ? obj.pronunciationTips
        .filter((t): t is string => typeof t === "string" && Boolean(t.trim()))
        .map((t) => t.trim())
        .slice(0, 2)
    : [];

  const { scores, speakingScore } = aggregateSpeakingScores(
    questions.length,
    perQuestion,
  );

  return {
    scores,
    speakingScore,
    pronunciationTips,
    strength,
    nextFocus,
    model: usedModel || LEVEL_TEST_PRIMARY_MODEL,
  };
}

export function buildLevelTestScoreRow(params: {
  callId: string;
  lang: TalkLang;
  date: string;
  durationSec: number;
  form: LevelTestFormNumber;
  recordedReadingCount: number;
  recordedSpeakingCount: number;
  readingScore: number;
  speakingScore: number;
  scores: TalkSubscores;
  strength: string;
  nextFocus: string;
  model: string;
}): TalkScore {
  const total = computeLevelTestTotal(
    params.readingScore,
    params.speakingScore,
  );
  return {
    ...base(),
    callId: params.callId,
    lang: params.lang,
    date: params.date,
    durationSec: Math.max(0, Math.round(params.durationSec)),
    metrics: {
      userTurns: params.recordedReadingCount + params.recordedSpeakingCount,
      ownTurns: params.recordedSpeakingCount,
      exampleTurns: 0,
      exampleRatio: 0,
      avgTurnLength: 0,
      lengthUnit: "words",
      uniqueWords: 0,
      responseMedianSec: null,
      responseEstimated: false,
    },
    scores: params.scores,
    total,
    exampleRatio: 0,
    strength: params.strength,
    nextFocus: params.nextFocus,
    model: params.model,
    rubricVersion: LEVEL_TEST_RUBRIC_VERSION,
    kind: "level-test",
    testForm: params.form,
    readingScore: params.readingScore,
    speakingScore: params.speakingScore,
    scoringModel: params.model,
    scoringRubricVersion: LEVEL_TEST_RUBRIC_VERSION,
  };
}
