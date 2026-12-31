import { db, refresh, type Base, type MyLifeDB } from "./data";
import type { LiveLine } from "./live-corrections";

export const TALK_RUBRIC_VERSION = 1;
export const MIN_USER_TURNS = 5;
export const MIN_OWN_TURNS = 3;

export type TalkLang = "ja" | "zh" | "en";
export type TalkLengthUnit = "words" | "chars";
export type EnTalkDifficulty = "high" | "low";
export const EN_TALK_DIFFICULTY_SETTING_KEY = "enTalkDifficulty";

export function resolveEnDifficulty(
  row: Pick<TalkScore, "difficulty">,
): EnTalkDifficulty {
  return row.difficulty === "low" ? "low" : "high";
}

export interface TalkMetrics {
  userTurns: number;
  ownTurns: number;
  exampleTurns: number;
  /** 0..100 integer percentage */
  exampleRatio: number;
  /** Average tokens per user turn, rounded to 1 decimal */
  avgTurnLength: number;
  lengthUnit: TalkLengthUnit;
  uniqueWords: number;
  /** Median response delay in seconds (AI turn end -> next user turn start) */
  responseMedianSec: number | null;
  responseEstimated: boolean;
}

export interface TalkSubscores {
  sentence: number;
  vocabulary: number;
  grammar: number;
  flow: number;
}

export interface TalkEvaluation {
  scores: TalkSubscores;
  total: number;
  strength: string;
  nextFocus: string;
}

export type TalkScoreKind = "talk" | "level-test";

export interface TalkScore extends Base {
  callId: string;
  lang: TalkLang;
  date: string;
  durationSec: number;
  metrics: TalkMetrics;
  scores: TalkSubscores;
  total: number;
  exampleRatio: number;
  strength: string;
  nextFocus: string;
  model: string;
  rubricVersion: number;
  // Optional fields for level tests (absent on free-talk rows and older backups).
  kind?: TalkScoreKind;
  testForm?: 1 | 2 | 3;
  readingScore?: number;
  speakingScore?: number;
  scoringModel?: string;
  scoringRubricVersion?: number;
  // Optional difficulty for English free talk (absent on older records -> treated as "high").
  difficulty?: EnTalkDifficulty;
}

export function isLevelTestScore(row: Pick<TalkScore, "kind">): boolean {
  return row.kind === "level-test";
}

export function isFreeTalkScore(row: Pick<TalkScore, "kind">): boolean {
  return row.kind !== "level-test";
}

export const TALK_RUBRIC_PROMPT = [
  "채점 기준 (v1, 각 항목 0~5 정수, 글만 보고 평가하며 발음은 채점하지 않음, 음성 인식 오탈자·동음이의어·띄어쓰기는 감점 금지):",
  "- sentence(문장 만들기): 0=단어 나열 불가, 1=단어 1~2개, 2=아주 짧은 고정 표현, 3=기본 단문 구성, 4=자연스러운 문장 연결, 5=다양한 문장 구조 자유 구사",
  "- vocabulary(어휘): 0=관련 어휘 거의 없음, 1=극소수 기초 단어, 2=제한적 반복 어휘, 3=주제에 맞는 기본 어휘, 4=상황에 맞는 적절한 어휘, 5=풍부하고 정확한 어휘 선택",
  "- grammar(문법 정확성): 0=의미 파악 불가, 1=문법 오류로 이해 어려움, 2=잦은 오류지만 뜻 짐작 가능, 3=기본 문법 대체로 맞음, 4=가벼운 실수만 있음, 5=대체로 정확하고 자연스러움",
  "- flow(대화 이어가기): 0=응답 불가, 1=단답으로 끊김, 2=질문에 겨우 답함, 3=대화가 끊기지 않고 이어짐, 4=적절한 반응과 추가 말 이어감, 5=자연스럽게 대화를 주도하며 이어감",
  "readFromExample이 true인 줄은 화면 답 예시를 읽은 말이므로 스스로 한 말 위주로 채점하세요.",
  "strength에는 잘한 점 1개, nextFocus에는 다음에 해 볼 것 1개를 짧은 한국어 한 문장으로 적으세요.",
].join(" ");

export const TALK_EASY_EN_RUBRIC_PROMPT = [
  "채점 기준 (v1, 중학생 수준 쉬운 영어 회화 기준, 각 항목 0~5 정수, 글만 보고 평가하며 발음은 채점하지 않음, 음성 인식 오탈자·띄어쓰기는 감점 금지):",
  "- sentence(문장 만들기): 0=응답 불가, 1=영어 단어 1~2개만 말함, 2=아주 짧은 고정 표현, 3=중학교 기본 단어로 짧은 한 문장을 만듦, 4=짧은 문장을 자연스럽게 이어 말함, 5=중학생 수준 회화 문장을 막힘없이 구사함",
  "- vocabulary(어휘): 0=영어 어휘 거의 없음, 1=극소수 기초 단어, 2=같은 단어 반복, 3=쉬운 일상 주제에 맞는 중학교 기본 단어 사용, 4=상황에 맞는 적절한 기초 어휘, 5=풍부하고 정확한 기초 어휘 선택",
  "- grammar(문법 정확성): 0=뜻 파악 불가, 1=문법 오류로 이해 어려움, 2=오류가 잦지만 뜻 짐작 가능, 3=기초 어순과 시제가 대체로 맞음, 4=가벼운 실수만 있음, 5=중학생 수준 기초 문법이 정확함",
  "- flow(대화 이어가기): 0=응답 불가, 1=단답으로 끊김, 2=도움을 받아 겨우 답함, 3=쉬운 질문에 알맞게 답하며 대화를 이어 감, 4=자연스럽게 답하고 한마디 더 덧붙임, 5=자신 있게 대화를 이어 감",
  "readFromExample이 true인 줄은 화면 답 예시를 읽은 말이므로 스스로 한 말 위주로 채점하세요.",
  "strength에는 잘한 점 1개, nextFocus에는 다음에 해 볼 것 1개를 중학생도 쉽게 이해할 수 있는 친절하고 쉬운 한국어 한 문장으로 적으세요.",
].join(" ");

export function computeTotalScore(scores: TalkSubscores): number {
  const sum =
    scores.sentence + scores.vocabulary + scores.grammar + scores.flow;
  return Math.round((sum / 20) * 100);
}

export function normalizeSpeechForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "")
    .trim();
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

export function isExampleReplyMatch(
  userText: string,
  shownExamples: readonly string[],
): boolean {
  const normUser = normalizeSpeechForMatch(userText);
  if (!normUser) return false;
  for (const example of shownExamples) {
    const normEx = normalizeSpeechForMatch(example);
    if (!normEx) continue;
    if (normUser === normEx) return true;
    const maxLen = Math.max(normUser.length, normEx.length);
    if (maxLen >= 2) {
      const dist = levenshtein(normUser, normEx);
      if (1 - dist / maxLen >= 0.85) return true;
    }
  }
  return false;
}

export function tokenizeTurn(
  lang: TalkLang,
  text: string,
  useSegmenter = true,
): { tokens: string[]; unit: TalkLengthUnit } {
  const trimmed = text.trim();
  if (!trimmed) return { tokens: [], unit: "words" };
  if (lang === "en") {
    const matches = trimmed.toLowerCase().match(/[a-z0-9]+(?:'[a-z0-9]+)*/g);
    return { tokens: matches ?? [], unit: "words" };
  }
  if (
    useSegmenter &&
    typeof Intl !== "undefined" &&
    typeof Intl.Segmenter === "function"
  ) {
    const seg = new Intl.Segmenter(lang, { granularity: "word" });
    const tokens: string[] = [];
    for (const part of seg.segment(trimmed)) {
      if (part.isWordLike) tokens.push(part.segment.toLowerCase());
    }
    return { tokens, unit: "words" };
  }
  const chars = [...trimmed.replace(/[\s\p{P}\p{S}]+/gu, "")];
  return { tokens: chars, unit: "chars" };
}

export function medianNumber(values: readonly number[]): number | null {
  const valid = values
    .filter((v) => Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);
  if (!valid.length) return null;
  const mid = Math.floor(valid.length / 2);
  const raw =
    valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
  return Math.round(raw * 10) / 10;
}

export function classifyExampleTurns(
  transcript: readonly LiveLine[],
  shownExamplesByAiIndex: Readonly<Record<number, readonly string[]>>,
): Set<number> {
  const exampleIndices = new Set<number>();
  let recentExamples: readonly string[] = [];
  for (let i = 0; i < transcript.length; i++) {
    const line = transcript[i];
    if (line.speaker === "ai") {
      if (shownExamplesByAiIndex[i]?.length) {
        recentExamples = shownExamplesByAiIndex[i];
      }
    } else if (
      line.text.trim() &&
      recentExamples.length &&
      isExampleReplyMatch(line.text, recentExamples)
    ) {
      exampleIndices.add(i);
    }
  }
  return exampleIndices;
}

export function computeTalkMetrics(params: {
  lang: TalkLang;
  transcript: readonly LiveLine[];
  exampleTurnIndices?: ReadonlySet<number>;
  responseDelaysSec?: readonly number[];
  useSegmenter?: boolean;
}): TalkMetrics {
  const {
    lang,
    transcript,
    exampleTurnIndices = new Set<number>(),
    responseDelaysSec = [],
    useSegmenter = true,
  } = params;

  let userTurns = 0;
  let exampleTurns = 0;
  let totalTokens = 0;
  let lengthUnit: TalkLengthUnit =
    lang === "en" ||
    (useSegmenter &&
      typeof Intl !== "undefined" &&
      typeof Intl.Segmenter === "function")
      ? "words"
      : "chars";
  const unique = new Set<string>();

  for (let i = 0; i < transcript.length; i++) {
    const line = transcript[i];
    if (line.speaker !== "user" || !line.text.trim()) continue;
    userTurns++;
    if (exampleTurnIndices.has(i)) exampleTurns++;
    const { tokens, unit } = tokenizeTurn(lang, line.text, useSegmenter);
    lengthUnit = unit;
    totalTokens += tokens.length;
    for (const token of tokens) unique.add(token);
  }

  const ownTurns = Math.max(0, userTurns - exampleTurns);
  const exampleRatio =
    userTurns > 0 ? Math.round((exampleTurns / userTurns) * 100) : 0;
  const avgTurnLength =
    userTurns > 0 ? Math.round((totalTokens / userTurns) * 10) / 10 : 0;

  return {
    userTurns,
    ownTurns,
    exampleTurns,
    exampleRatio,
    avgTurnLength,
    lengthUnit,
    uniqueWords: unique.size,
    responseMedianSec: medianNumber(responseDelaysSec),
    responseEstimated: true,
  };
}

export function scoreIneligibleReason(metrics: TalkMetrics): string | null {
  if (metrics.userTurns < MIN_USER_TURNS) {
    return `내가 말한 횟수가 ${MIN_USER_TURNS}번 미만(${metrics.userTurns}번)이라 점수를 매기지 않았어요.`;
  }
  if (metrics.ownTurns < MIN_OWN_TURNS) {
    return `예시를 읽지 않고 스스로 한 말이 ${MIN_OWN_TURNS}번 미만(${metrics.ownTurns}번)이라 점수를 매기지 않았어요.`;
  }
  return null;
}

export function parseTalkEvaluation(raw: unknown): TalkEvaluation | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const sub = obj.scores as Record<string, unknown> | null | undefined;
  if (!sub || typeof sub !== "object" || Array.isArray(sub)) return null;

  const keys = ["sentence", "vocabulary", "grammar", "flow"] as const;
  const scores: Record<string, number> = {};
  for (const key of keys) {
    const val = sub[key];
    if (typeof val !== "number" || !Number.isInteger(val) || val < 0 || val > 5)
      return null;
    scores[key] = val;
  }
  const strength =
    typeof obj.strength === "string" && obj.strength.trim()
      ? obj.strength.trim()
      : "끝까지 대화를 이어 갔어요.";
  const nextFocus =
    typeof obj.nextFocus === "string" && obj.nextFocus.trim()
      ? obj.nextFocus.trim()
      : "다음에도 짧은 문장으로 편하게 이어 말해 보세요.";

  const typed = scores as unknown as TalkSubscores;
  return {
    scores: typed,
    total: computeTotalScore(typed),
    strength,
    nextFocus,
  };
}

/** Saves a TalkScore once per callId; retries with the same callId never duplicate. */
export async function saveTalkScoreOnce(
  row: TalkScore,
  database: MyLifeDB = db,
): Promise<{ saved: boolean; row: TalkScore }> {
  const result = await database.transaction(
    "rw",
    database.records("talkScores"),
    async () => {
      const existing = await database
        .records("talkScores")
        .where("callId")
        .equals(row.callId)
        .first();
      if (existing) return { saved: false, row: existing };
      await database.records("talkScores").add(row);
      return { saved: true, row };
    },
  );
  if (result.saved && database === db) refresh();
  return result;
}

export function validateTalkScore(row: Record<string, unknown>) {
  if (typeof row.callId !== "string" || !row.callId)
    throw new Error("talkScores: callId 값이 올바르지 않습니다.");
  if (!["ja", "zh", "en"].includes(String(row.lang)))
    throw new Error("talkScores: lang 선택이 올바르지 않습니다.");
  if (
    typeof row.total !== "number" ||
    !Number.isFinite(row.total) ||
    row.total < 0 ||
    row.total > 100
  )
    throw new Error("talkScores: total 값이 올바르지 않습니다.");
  if (
    typeof row.exampleRatio !== "number" ||
    !Number.isFinite(row.exampleRatio) ||
    row.exampleRatio < 0 ||
    row.exampleRatio > 100
  )
    throw new Error("talkScores: exampleRatio 값이 올바르지 않습니다.");
  if (
    typeof row.rubricVersion !== "number" ||
    !Number.isInteger(row.rubricVersion) ||
    row.rubricVersion < 1
  )
    throw new Error("talkScores: rubricVersion 값이 올바르지 않습니다.");

  const m = row.metrics as Record<string, unknown> | null;
  if (
    !m ||
    typeof m !== "object" ||
    Array.isArray(m) ||
    !["words", "chars"].includes(String(m.lengthUnit)) ||
    typeof m.responseEstimated !== "boolean" ||
    !(
      m.responseMedianSec === null ||
      (typeof m.responseMedianSec === "number" &&
        Number.isFinite(m.responseMedianSec) &&
        m.responseMedianSec >= 0)
    )
  )
    throw new Error("talkScores: metrics 형식이 올바르지 않습니다.");
  for (const field of [
    "userTurns",
    "ownTurns",
    "exampleTurns",
    "exampleRatio",
    "avgTurnLength",
    "uniqueWords",
  ]) {
    const val = m[field];
    if (typeof val !== "number" || !Number.isFinite(val) || val < 0)
      throw new Error(`talkScores: metrics.${field} 값이 올바르지 않습니다.`);
  }

  const s = row.scores as Record<string, unknown> | null;
  if (!s || typeof s !== "object" || Array.isArray(s))
    throw new Error("talkScores: scores 형식이 올바르지 않습니다.");
  for (const key of ["sentence", "vocabulary", "grammar", "flow"]) {
    const val = s[key];
    if (typeof val !== "number" || !Number.isInteger(val) || val < 0 || val > 5)
      throw new Error(`talkScores: scores.${key} 값이 올바르지 않습니다.`);
  }

  if (
    row.kind !== undefined &&
    row.kind !== "talk" &&
    row.kind !== "level-test"
  )
    throw new Error("talkScores: kind 값이 올바르지 않습니다.");
  if (
    row.testForm !== undefined &&
    (typeof row.testForm !== "number" ||
      !Number.isInteger(row.testForm) ||
      row.testForm < 1 ||
      row.testForm > 3)
  )
    throw new Error("talkScores: testForm 값이 올바르지 않습니다.");
  for (const field of ["readingScore", "speakingScore"]) {
    const val = row[field];
    if (
      val !== undefined &&
      (typeof val !== "number" || !Number.isFinite(val) || val < 0 || val > 100)
    )
      throw new Error(`talkScores: ${field} 값이 올바르지 않습니다.`);
  }
  if (
    row.scoringModel !== undefined &&
    (typeof row.scoringModel !== "string" || !row.scoringModel.trim())
  )
    throw new Error("talkScores: scoringModel 값이 올바르지 않습니다.");
  if (
    row.scoringRubricVersion !== undefined &&
    (typeof row.scoringRubricVersion !== "number" ||
      !Number.isInteger(row.scoringRubricVersion) ||
      row.scoringRubricVersion < 1)
  )
    throw new Error("talkScores: scoringRubricVersion 값이 올바르지 않습니다.");
  if (
    row.difficulty !== undefined &&
    row.difficulty !== "high" &&
    row.difficulty !== "low"
  )
    throw new Error("talkScores: difficulty 값이 올바르지 않습니다.");
  if (row.kind === "level-test") {
    if (
      row.testForm === undefined ||
      row.readingScore === undefined ||
      row.speakingScore === undefined
    )
      throw new Error("talkScores: 레벨 테스트 필수 항목이 누락되었습니다.");
  }
}

export interface ChartSegment {
  rubricVersion: number;
  points: Array<{
    id: string;
    index: number;
    score: number;
    rollingAvg: number;
    date: string;
  }>;
}

/** Splits scores into contiguous segments by rubricVersion and computes 5-session rolling averages within each segment. */
export function buildGrowthSegments(
  scores: readonly TalkScore[],
): ChartSegment[] {
  const ordered = [...scores].sort((a, b) =>
    a.date === b.date
      ? a.createdAt.localeCompare(b.createdAt)
      : a.date.localeCompare(b.date),
  );
  const segments: ChartSegment[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const item = ordered[i];
    const current = segments.at(-1);
    if (!current || current.rubricVersion !== item.rubricVersion) {
      segments.push({ rubricVersion: item.rubricVersion, points: [] });
    }
    const seg = segments.at(-1)!;
    const recent = [...seg.points.slice(-4).map((p) => p.score), item.total];
    const rollingAvg =
      Math.round(
        (recent.reduce((sum, v) => sum + v, 0) / recent.length) * 10,
      ) / 10;
    seg.points.push({
      id: item.id,
      index: i,
      score: item.total,
      rollingAvg,
      date: item.date,
    });
  }
  return segments;
}
