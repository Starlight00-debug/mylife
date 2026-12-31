import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  grantAiConsent,
  parseLenientJsonObject,
  saveGeminiApiKey,
  sendGeminiRequest,
} from "../src/ai";
import { exportBackup, importBackup, parseBackup } from "../src/backup";
import { base, MyLifeDB } from "../src/data";
import { parseAiFeedbackResult } from "../src/gemini";
import { EN_EASY_TOPICS } from "../src/lang-data/en-topics";
import {
  parseLiveReviewPayload,
  parseLiveTurnHelpPayload,
  requestLiveReview,
  translateLiveLines,
} from "../src/live-corrections";
import { buildLiveSetup } from "../src/live-talk";
import { parseMealPhoto } from "../src/meal-photo";
import {
  parseTalkEvaluation,
  resolveEnDifficulty,
  saveTalkScoreOnce,
  TALK_EASY_EN_RUBRIC_PROMPT,
  TALK_RUBRIC_VERSION,
  type TalkScore,
} from "../src/talk-score";

const opened: Dexie[] = [];
function makeDb() {
  const d = new MyLifeDB("en-easy-" + crypto.randomUUID());
  opened.push(d);
  return d;
}
afterEach(async () => {
  for (const d of opened.splice(0)) await d.delete();
});

function sampleEnScore(patch: Partial<TalkScore> = {}): TalkScore {
  return {
    ...base(),
    callId: crypto.randomUUID(),
    lang: "en",
    date: "2026-12-31",
    durationSec: 120,
    metrics: {
      userTurns: 6,
      ownTurns: 5,
      exampleTurns: 1,
      exampleRatio: 17,
      avgTurnLength: 5,
      lengthUnit: "words",
      uniqueWords: 20,
      responseMedianSec: 2.1,
      responseEstimated: true,
    },
    scores: { sentence: 4, vocabulary: 4, grammar: 3, flow: 4 },
    total: 75,
    exampleRatio: 17,
    strength: "질문에 알맞게 답했어요.",
    nextFocus: "짧은 이유를 한마디 더 붙여 보세요.",
    model: "gemini-helium",
    rubricVersion: TALK_RUBRIC_VERSION,
    ...patch,
  };
}

describe("English high vs low (middle-school) live talk setup and topics", () => {
  it("keeps English high setup instruction identical to the existing prompt", () => {
    const casualHigh = buildLiveSetup("en", "", "high");
    expect(casualHigh.systemInstruction.parts[0].text).toBe(
      "You are a friendly conversation partner for a language learner. Speak only in English and keep each reply short. Do not correct the learner during this conversation. Ask one simple question at a time. Start a casual conversation.",
    );
    expect(casualHigh.realtimeInputConfig.automaticActivityDetection).toEqual({
      disabled: false,
    });

    const topic = "아침 루틴: Walk through what a typical morning looks like for you.";
    const topicHigh = buildLiveSetup("en", topic, "high");
    expect(topicHigh.systemInstruction.parts[0].text).toBe(
      `You are a friendly conversation partner for a language learner. Speak only in English and keep each reply short. Do not correct the learner during this conversation. Ask one simple question at a time. Act as the natural conversation partner for this scene or topic: ${topic}`,
    );
  });

  it("configures English low setup for middle-school level with easy topics and patient silence handling", () => {
    const lowSetup = buildLiveSetup("en", "", "low");
    const prompt = lowSetup.systemInstruction.parts[0].text;
    expect(prompt).toContain("middle-school");
    expect(prompt).toContain("Do you like pizza or chicken?");
    expect(prompt).toContain("Korean");
    expect(prompt).toContain("repeat");
    expect(prompt).toContain("food, school, hobbies, family, and weekends");
    expect(
      (
        lowSetup.realtimeInputConfig.automaticActivityDetection as {
          silenceDurationMs?: number;
        }
      ).silenceDurationMs,
    ).toBe(1500);

    expect(EN_EASY_TOPICS.map((t) => t.label)).toEqual([
      "음식",
      "학교",
      "취미",
      "가족",
      "주말",
    ]);
  });

  it("supports live translations/reply examples and middle-school rubric for English low while leaving high unchanged", async () => {
    const database = makeDb();
    await saveGeminiApiKey("mock-key", database);
    await grantAiConsent("language", database);

    // 1. Live translation + easy English reply examples
    const translateFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      translations: [
                        {
                          index: 0,
                          ko: "피자와 치킨 중 어떤 걸 좋아해요?",
                          replies: [
                            { text: "I like pizza.", meaning: "저는 피자를 좋아해요." },
                            { text: "I like chicken.", meaning: "저는 치킨을 좋아해요." },
                          ],
                        },
                        { index: 1, ko: "저는 피자를 좋아해요." },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const help = await translateLiveLines(
      "en",
      [
        { index: 0, speaker: "ai", text: "Do you like pizza or chicken?" },
        { index: 1, speaker: "user", text: "I like pizza." },
      ],
      { database, fetchFn: translateFetch },
    );
    expect(help[0]?.ko).toBe("피자와 치킨 중 어떤 걸 좋아해요?");
    expect(help[0]?.replies).toHaveLength(2);
    expect(help[1]?.ko).toBe("저는 피자를 좋아해요.");

    // 2. Post-call review: low uses middle-school rubric & translations, high keeps existing behavior
    const bodies: Record<string, unknown>[] = [];
    const reviewFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      corrections: [],
                      translations: [{ index: 0, ko: "피자와 치킨 중 어떤 걸 좋아해요?" }],
                      evaluation: {
                        scores: { sentence: 4, vocabulary: 4, grammar: 4, flow: 4 },
                        strength: "쉬운 문장으로 자신 있게 답했어요.",
                        nextFocus: "좋아하는 이유도 한마디 덧붙여 보세요.",
                      },
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const lowRes = await requestLiveReview(
      "en",
      [
        { speaker: "ai", text: "Do you like pizza or chicken?" },
        { speaker: "user", text: "I like pizza." },
      ],
      { database, fetchFn: reviewFetch },
      { includeEvaluation: true, difficulty: "low" },
    );
    expect(
      (bodies[0].systemInstruction as { parts: { text: string }[] }).parts[0]
        .text,
    ).toContain(TALK_EASY_EN_RUBRIC_PROMPT);
    expect(lowRes.translations[0]).toBe("피자와 치킨 중 어떤 걸 좋아해요?");
    expect(lowRes.evaluation?.total).toBe(80);

    const highRes = await requestLiveReview(
      "en",
      [
        { speaker: "ai", text: "How do you spend weekends?" },
        { speaker: "user", text: "I usually read books." },
      ],
      { database, fetchFn: reviewFetch },
      { includeEvaluation: true, difficulty: "high" },
    );
    expect(
      (bodies[1].systemInstruction as { parts: { text: string }[] }).parts[0]
        .text,
    ).not.toContain("중학생 수준");
    expect(highRes.translations).toEqual({});
  });
});

describe("Difficulty storage, legacy high fallback, DB v9, and backup round-trip", () => {
  it("treats scores without difficulty as high, keeps DB v9, and round-trips backups", async () => {
    const d = makeDb();
    await d.open();
    expect(d.verno).toBe(9);

    const legacyHigh = sampleEnScore({ total: 72 });
    delete legacyHigh.difficulty;
    const explicitLow = sampleEnScore({ total: 85, difficulty: "low" });
    const explicitHigh = sampleEnScore({ total: 78, difficulty: "high" });

    expect(resolveEnDifficulty(legacyHigh)).toBe("high");
    expect(resolveEnDifficulty(explicitHigh)).toBe("high");
    expect(resolveEnDifficulty(explicitLow)).toBe("low");

    await saveTalkScoreOnce(legacyHigh, d);
    await saveTalkScoreOnce(explicitLow, d);
    await saveTalkScoreOnce(explicitHigh, d);

    const backup = await exportBackup(d);
    expect(backup.schemaVersion).toBe(9);
    const json = JSON.stringify(backup);

    const target = makeDb();
    await importBackup(json, target);
    const restored = await target.records("talkScores").toArray();
    expect(restored.filter((r) => resolveEnDifficulty(r) === "high")).toHaveLength(2);
    expect(restored.filter((r) => resolveEnDifficulty(r) === "low")).toHaveLength(1);

    const bad = JSON.parse(json);
    bad.tables.talkScores[0].difficulty = "medium";
    expect(() => parseBackup(JSON.stringify(bad))).toThrow(/difficulty/);
  });
});

describe("Tolerant AI JSON parsing across talk score, meal photo, and piano feedback", () => {
  it("accepts code fences, surrounding prose, and missing optional fields without extra retries", async () => {
    expect(parseLenientJsonObject('Sure! Here it is:\n```json\n{"a": 1}\n```\nHope that helps!')).toEqual({
      a: 1,
    });
    expect(parseLenientJsonObject('결과입니다: {"ok": true} 감사합니다.')).toEqual({
      ok: true,
    });

    // 1. Talk review & score: code-fenced with prose, omitted corrections & omitted strength/nextFocus
    const fencedReview =
      '아래는 평가 결과입니다.\n```json\n{"evaluation":{"scores":{"sentence":4,"vocabulary":3,"grammar":4,"flow":5}}}\n```\n참고하세요!';
    const parsedReview = parseLiveReviewPayload(
      fencedReview,
      [{ speaker: "user", text: "I like pizza." }],
      "en",
      false,
      undefined,
      true,
    );
    expect(parsedReview.corrections).toEqual([]);
    expect(parsedReview.evaluation?.total).toBe(80);
    expect(parsedReview.evaluation?.strength.length).toBeGreaterThan(0);

    expect(
      parseTalkEvaluation({
        scores: { sentence: 3, vocabulary: 3, grammar: 3, flow: 3 },
      })?.total,
    ).toBe(60);

    const fencedTurnHelp =
      '번역 결과:\n```json\n{"translations":[{"index":0,"ko":"안녕?"}]}\n```';
    expect(
      parseLiveTurnHelpPayload(fencedTurnHelp, [
        { index: 0, speaker: "ai", text: "Hi?" },
      ])[0]?.ko,
    ).toBe("안녕?");

    // 2. Meal photo: code-fenced with prose & missing optional carbs/fat/confidence/amount/isFood
    const fencedMeal =
      '사진 분석 결과예요:\n```json\n{"items":[{"name":"닭가슴살 샐러드","kcal":320,"protein":32}]}\n```\n맛있게 드세요!';
    const parsedMeal = parseMealPhoto(fencedMeal);
    expect(parsedMeal).toHaveLength(1);
    expect(parsedMeal[0]).toMatchObject({
      name: "닭가슴살 샐러드",
      amount: "1인분",
      kcal: 320,
      protein: 32,
      confidence: "보통",
    });

    // 3. Piano feedback: surrounding prose + code fence + omitted optional strengths/reason/check/confidence/startSec
    const fencedPiano =
      '연주 분석입니다.\n```json\n{"summary":"오른손 멜로디가 또렷해요.","improvements":[{"issue":"왼손 반주가 다소 커요.","practiceTip":"왼손만 따로 p로 5번 연습해 보세요."}]}\n```\n화이팅!';
    const parsedPiano = parseAiFeedbackResult(fencedPiano);
    expect(parsedPiano.summary).toBe("오른손 멜로디가 또렷해요.");
    expect(parsedPiano.strengths).toEqual([]);
    expect(parsedPiano.improvements).toEqual([
      {
        startSec: 0,
        issue: "왼손 반주가 다소 커요.",
        practiceTip: "왼손만 따로 p로 5번 연습해 보세요.",
        confidence: "medium",
      },
    ]);

    // 4. Same-model retry count is NOT increased on failure (each model tried at most once)
    const d = makeDb();
    await saveGeminiApiKey("mock-key", d);
    await grantAiConsent("language", d);
    const seenModels: string[] = [];
    const failFetch = vi.fn(async (url: unknown) => {
      const m = String(url).match(/\/models\/([^:]+):/)?.[1] ?? "";
      seenModels.push(m);
      return new Response(JSON.stringify({ error: { status: "UNAVAILABLE" } }), {
        status: 503,
      });
    });
    await expect(
      sendGeminiRequest({
        feature: "language",
        contents: [{ role: "user", parts: [{ text: "hi" }] }],
        options: { database: d, fetchFn: failFetch },
      }),
    ).rejects.toThrow();
    expect(new Set(seenModels).size).toBe(seenModels.length);
  });
});
