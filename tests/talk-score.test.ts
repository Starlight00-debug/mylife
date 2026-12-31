import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it, vi } from "vitest";
import { grantAiConsent, saveGeminiApiKey } from "../src/ai";
import { exportBackup, importBackup, parseBackup } from "../src/backup";
import { base, MyLifeDB, v3Schema } from "../src/data";
import { requestLiveReview } from "../src/live-corrections";
import {
  buildGrowthSegments,
  classifyExampleTurns,
  computeTalkMetrics,
  computeTotalScore,
  isExampleReplyMatch,
  parseTalkEvaluation,
  saveTalkScoreOnce,
  scoreIneligibleReason,
  TALK_RUBRIC_VERSION,
  tokenizeTurn,
  type TalkScore,
} from "../src/talk-score";

const opened: Dexie[] = [];
function makeDb() {
  const d = new MyLifeDB("talk-score-" + crypto.randomUUID());
  opened.push(d);
  return d;
}
afterEach(async () => {
  for (const d of opened.splice(0)) await d.delete();
});

function sampleScoreRow(patch: Partial<TalkScore> = {}): TalkScore {
  return {
    ...base(),
    callId: crypto.randomUUID(),
    lang: "zh",
    date: "2026-12-31",
    durationSec: 120,
    metrics: {
      userTurns: 6,
      ownTurns: 5,
      exampleTurns: 1,
      exampleRatio: 17,
      avgTurnLength: 4.5,
      lengthUnit: "words",
      uniqueWords: 18,
      responseMedianSec: 2.3,
      responseEstimated: true,
    },
    scores: { sentence: 4, vocabulary: 3, grammar: 4, flow: 4 },
    total: 75,
    exampleRatio: 17,
    strength: "질문에 맞게 짧은 문장으로 이어 갔어요.",
    nextFocus: "이유를 붙이는 문장을 한 번 더 써 보세요.",
    model: "gemini-helium",
    rubricVersion: TALK_RUBRIC_VERSION,
    ...patch,
  };
}

describe("Talk score metrics, eligibility, example detection, and rubric", () => {
  it("computes metrics for en, ja, zh (Intl.Segmenter words & char fallback) and response median", () => {
    const en = computeTalkMetrics({
      lang: "en",
      transcript: [
        { speaker: "ai", text: "How was your morning?" },
        { speaker: "user", text: "I woke up early and drank coffee." },
        { speaker: "user", text: "Coffee was great." },
      ],
      responseDelaysSec: [3.2, 1.4, 2.0],
    });
    expect(en.userTurns).toBe(2);
    expect(en.lengthUnit).toBe("words");
    expect(en.avgTurnLength).toBe(5); // (7 + 3) / 2
    expect(en.uniqueWords).toBe(9); // "coffee" repeated
    expect(en.responseMedianSec).toBe(2);
    expect(en.responseEstimated).toBe(true);

    // Japanese & Chinese with Intl.Segmenter vs char fallback
    const zhWords = tokenizeTurn("zh", "请给我一杯冰水。", true);
    expect(zhWords.unit).toBe("words");
    expect(zhWords.tokens.length).toBeGreaterThan(0);

    const zhChars = tokenizeTurn("zh", "请给我一杯冰水。", false);
    expect(zhChars.unit).toBe("chars");
    expect(zhChars.tokens).toHaveLength(7);

    const jaFallback = computeTalkMetrics({
      lang: "ja",
      transcript: [{ speaker: "user", text: "お水をください。" }],
      useSegmenter: false,
    });
    expect(jaFallback.lengthUnit).toBe("chars");
    expect(jaFallback.avgTurnLength).toBe(7);
  });

  it("identifies example-read turns and enforces 5-turn and 3-own-turn eligibility", () => {
    expect(isExampleReplyMatch("谢谢", ["谢谢。", "请给我菜单。"])).toBe(true);
    expect(isExampleReplyMatch("我要一杯热茶。", ["谢谢。", "请给我菜单。"])).toBe(
      false,
    );

    const transcript = [
      { speaker: "ai" as const, text: "您好，请问几位？" },
      { speaker: "user" as const, text: "两位。" },
      { speaker: "ai" as const, text: "请看菜单。" },
      { speaker: "user" as const, text: "请给我菜单" },
      { speaker: "ai" as const, text: "您要喝什么？" },
      { speaker: "user" as const, text: "谢谢" },
      { speaker: "user" as const, text: "我要冰水。" },
      { speaker: "user" as const, text: "请不要放香菜。" },
    ];
    const shown = {
      0: ["两位。", "一位。"],
      2: ["请给我菜单。", "有推荐吗？"],
      4: ["谢谢。", "我要冰水。"],
    };
    const exampleIdx = classifyExampleTurns(transcript, shown);
    expect([...exampleIdx].sort()).toEqual([1, 3, 5, 6]);

    // 5 user turns, but 4 were read from examples -> ownTurns = 1 (< 3) -> ineligible!
    const tooManyExamples = computeTalkMetrics({
      lang: "zh",
      transcript,
      exampleTurnIndices: exampleIdx,
    });
    expect(tooManyExamples.userTurns).toBe(5);
    expect(tooManyExamples.exampleTurns).toBe(4);
    expect(tooManyExamples.ownTurns).toBe(1);
    expect(tooManyExamples.exampleRatio).toBe(80);
    expect(scoreIneligibleReason(tooManyExamples)).toMatch(/3번 미만/);

    // Short call (< 5 user turns) -> ineligible!
    const shortCall = computeTalkMetrics({
      lang: "en",
      transcript: [
        { speaker: "user", text: "Hello there." },
        { speaker: "user", text: "I am fine." },
      ],
    });
    expect(scoreIneligibleReason(shortCall)).toMatch(/5번 미만/);

    // 5 user turns with 3 own turns -> eligible!
    const eligible = computeTalkMetrics({
      lang: "zh",
      transcript,
      exampleTurnIndices: new Set([1, 3]),
    });
    expect(eligible.ownTurns).toBe(3);
    expect(scoreIneligibleReason(eligible)).toBeNull();
  });

  it("converts 4 subscores (0..5) to 100-point total and rejects invalid subscores without failing corrections", async () => {
    expect(
      computeTotalScore({ sentence: 4, vocabulary: 3, grammar: 4, flow: 5 }),
    ).toBe(80);
    expect(
      parseTalkEvaluation({
        scores: { sentence: 6, vocabulary: 3, grammar: 3, flow: 3 },
        strength: "good",
        nextFocus: "next",
      }),
    ).toBeNull();

    // Combined single post-call request carries evaluation + corrections + translations, and keeps corrections if evaluation is malformed
    const database = makeDb();
    await saveGeminiApiKey("mock-key", database);
    await grantAiConsent("language", database);

    const bodies: Record<string, unknown>[] = [];
    const fetchMalformedEval = vi.fn(
      async (_url: unknown, init?: RequestInit) => {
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
                        corrections: [
                          {
                            said: "我要水",
                            better: "请给我一杯冰水。",
                            reading: "qǐng gěi wǒ yì bēi bīng shuǐ.",
                            reason: "더 공손해요.",
                          },
                        ],
                        evaluation: {
                          scores: { sentence: 99 },
                          strength: "",
                          nextFocus: "",
                        },
                        translations: [{ index: 0, ko: "물 주세요." }],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        );
      },
    );

    const res = await requestLiveReview(
      "zh",
      [
        { speaker: "user", text: "我要水" },
        { speaker: "user", text: "谢谢" },
      ],
      { database, fetchFn: fetchMalformedEval },
      {
        includeEvaluation: true,
        exampleTurnIndices: new Set([1]),
      },
    );
    expect(fetchMalformedEval).toHaveBeenCalledOnce();
    const sentPayload = JSON.parse(
      (bodies[0].contents as { parts: { text: string }[] }[])[0].parts[0].text,
    );
    expect(sentPayload[1].readFromExample).toBe(true);
    expect(sentPayload[0].readFromExample).toBeUndefined();
    expect(
      (bodies[0].systemInstruction as { parts: { text: string }[] }).parts[0]
        .text,
    ).toContain("발음은 채점하지 않음");
    // Corrections and translations survive even when evaluation is malformed!
    expect(res.corrections).toHaveLength(1);
    expect(res.translations).toEqual({ 0: "물 주세요." });
    expect(res.evaluation).toBeNull();
  });

  it("prevents duplicate saves for the same callId and splits growth segments across rubricVersion", async () => {
    const d = makeDb();
    const row = sampleScoreRow({ callId: "call-unique-1" });
    const first = await saveTalkScoreOnce(row, d);
    const second = await saveTalkScoreOnce(
      sampleScoreRow({ callId: "call-unique-1", total: 95 }),
      d,
    );
    expect(first.saved).toBe(true);
    expect(second.saved).toBe(false);
    expect(await d.records("talkScores").count()).toBe(1);

    const segments = buildGrowthSegments([
      sampleScoreRow({ date: "2026-12-01", total: 50, rubricVersion: 1 }),
      sampleScoreRow({ date: "2026-12-02", total: 60, rubricVersion: 1 }),
      sampleScoreRow({ date: "2026-12-03", total: 70, rubricVersion: 1 }),
      sampleScoreRow({ date: "2026-12-04", total: 80, rubricVersion: 2 }),
      sampleScoreRow({ date: "2026-12-05", total: 90, rubricVersion: 2 }),
    ]);
    expect(segments).toHaveLength(2);
    expect(segments[0].rubricVersion).toBe(1);
    expect(segments[0].points.map((p) => p.rollingAvg)).toEqual([50, 55, 60]);
    expect(segments[1].rubricVersion).toBe(2);
    expect(segments[1].points.map((p) => p.rollingAvg)).toEqual([80, 85]);
  });
});

describe("DB v8 -> v9 upgrade and backup compatibility", () => {
  it("upgrades an actual v8 DB to v9 preserving all existing records, and restores v8 & v9 backups", async () => {
    const dbName = "upgrade-v8-v9-" + crypto.randomUUID();
    const v8 = new Dexie(dbName);
    v8.version(1).stores({ ...v3Schema, deviceButtons: "id,deletedAt", golfRounds: "id,deletedAt" });
    v8.version(2).stores({ ...v3Schema, deviceButtons: "id,deletedAt", golfRounds: null });
    v8.version(3).stores({ deviceButtons: null });
    v8.version(4).stores({ meals: "id,deletedAt" });
    v8.version(5).stores({ langCards: "id,deletedAt,dueDate,&[lang+kind+itemKey]" });
    v8.version(6).stores({ localSecrets: "key", mealPhotos: "id,createdAt" });
    v8.version(7).stores({ aiFeedbacks: "id,deletedAt", recordings: "id,createdAt" });
    v8.version(8).stores({ mealPhotos: null, langSessions: "id,deletedAt" });
    await v8.open();

    const exercise = {
      ...base(),
      name: "스쿼트",
      bodyPart: "하체",
      kind: "strength",
      restSec: 90,
    };
    const meal = {
      ...base(),
      date: "2026-12-30",
      time: "12:00",
      mealType: "점심",
      items: [{ name: "닭가슴살", amount: "1팩", kcal: 150, protein: 30 }],
      memo: "",
      source: "manual",
      photoId: null,
    };
    await v8.table("exercises").add(exercise);
    await v8.table("meals").add(meal);
    await v8.table("localSecrets").put({ key: "aiConsent:language", value: "true" });
    v8.close();

    const upgraded = new MyLifeDB(dbName);
    opened.push(upgraded);
    await upgraded.open();
    expect(upgraded.verno).toBe(9);
    expect((await upgraded.records("exercises").toArray())[0]?.name).toBe("스쿼트");
    expect((await upgraded.records("meals").toArray())[0]?.date).toBe("2026-12-30");
    expect(
      (await upgraded.localSecretsTable().get("aiConsent:language"))?.value,
    ).toBe("true");
    expect(await upgraded.records("talkScores").count()).toBe(0);

    // Add a talkScore and round-trip v9 backup
    const score = sampleScoreRow({ lang: "en", total: 85 });
    await saveTalkScoreOnce(score, upgraded);
    const v9Backup = await exportBackup(upgraded);
    expect(v9Backup.schemaVersion).toBe(9);
    expect(v9Backup.tables.talkScores).toHaveLength(1);
    const serialized = JSON.stringify(v9Backup);
    // Transcript/corrections/audio are never stored in talkScores
    expect(serialized).not.toContain("transcript");
    expect(serialized).not.toContain("recordings");

    // Old v8 backup without talkScores restores cleanly
    const legacyV8 = JSON.parse(serialized);
    legacyV8.schemaVersion = 8;
    delete legacyV8.tables.talkScores;
    const parsedV8 = parseBackup(JSON.stringify(legacyV8));
    expect(parsedV8.schemaVersion).toBe(9);
    expect(parsedV8.tables.talkScores).toEqual([]);

    const restoreTarget = makeDb();
    await importBackup(serialized, restoreTarget);
    expect((await restoreTarget.records("talkScores").toArray())[0]?.total).toBe(
      85,
    );
    await importBackup(JSON.stringify(legacyV8), restoreTarget);
    expect(await restoreTarget.records("talkScores").count()).toBe(0);
    expect((await restoreTarget.records("exercises").toArray())[0]?.name).toBe(
      "스쿼트",
    );
  });
});
