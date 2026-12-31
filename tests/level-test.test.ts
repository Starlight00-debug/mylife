import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it, vi } from "vitest";
import { grantAiConsent, saveGeminiApiKey } from "../src/ai";
import { exportBackup, importBackup, parseBackup } from "../src/backup";
import { base, MyLifeDB } from "../src/data";
import {
  getLevelTestForm,
  LEVEL_TEST_FORMS,
} from "../src/lang-data/level-tests";
import {
  addDaysToIsoDate,
  aggregateSpeakingScores,
  buildLevelTestScoreRow,
  computeLevelTestTotal,
  computeReadingDeliveryResults,
  isDifferentLevelTestModel,
  LEVEL_TEST_PRIMARY_MODEL,
  pickNextLevelTestForm,
  requestReadingTranscriptions,
  requestSpeakingEvaluation,
  resolveLevelTestModel,
  scoreReadingDelivery,
} from "../src/level-test";
import {
  isFreeTalkScore,
  isLevelTestScore,
  saveTalkScoreOnce,
  TALK_RUBRIC_VERSION,
  type TalkScore,
} from "../src/talk-score";
import type { VoiceTake } from "../src/voice-recorder";

const opened: Dexie[] = [];
function makeDb() {
  const d = new MyLifeDB("level-test-" + crypto.randomUUID());
  opened.push(d);
  return d;
}
const storageMap = new Map<string, string>();
const mockStorage = {
  getItem: (k: string) => storageMap.get(k) ?? null,
  setItem: (k: string, v: string) => {
    storageMap.set(k, String(v));
  },
  removeItem: (k: string) => {
    storageMap.delete(k);
  },
  clear: () => {
    storageMap.clear();
  },
};

afterEach(async () => {
  for (const d of opened.splice(0)) await d.delete();
  storageMap.clear();
  vi.unstubAllGlobals();
});

function fakeTake(tag = "audio", durationSec = 3.2): VoiceTake {
  return {
    blob: new Blob([`fake-webm-${tag}`], { type: "audio/webm" }),
    mimeType: "audio/webm",
    durationSec,
    createdAt: "2026-12-31T10:00:00.000Z",
  };
}

function sampleFreeTalkRow(patch: Partial<TalkScore> = {}): TalkScore {
  return {
    ...base(),
    callId: crypto.randomUUID(),
    lang: "ja",
    date: "2026-12-20",
    durationSec: 110,
    metrics: {
      userTurns: 6,
      ownTurns: 5,
      exampleTurns: 1,
      exampleRatio: 17,
      avgTurnLength: 4,
      lengthUnit: "words",
      uniqueWords: 14,
      responseMedianSec: 2.1,
      responseEstimated: true,
    },
    scores: { sentence: 3, vocabulary: 3, grammar: 3, flow: 4 },
    total: 65,
    exampleRatio: 17,
    strength: "자연스럽게 대화를 이어 갔어요.",
    nextFocus: "짧은 이유를 붙여 보세요.",
    model: "gemini-helium",
    rubricVersion: TALK_RUBRIC_VERSION,
    ...patch,
  };
}

describe("Level test forms and rotation", () => {
  it("provides 3 fixed forms per language with 5 reading (lv 1-5) and 4 speaking (lv 1-4) items", () => {
    const ids = new Set<string>();
    for (const lang of ["en", "ja", "zh"] as const) {
      const forms = LEVEL_TEST_FORMS[lang];
      expect(forms).toHaveLength(3);
      for (let f = 0; f < 3; f++) {
        const form = forms[f];
        expect(form.form).toBe(f + 1);
        expect(form.reading).toHaveLength(5);
        expect(form.speaking).toHaveLength(4);
        expect(form.reading.map((r) => r.level)).toEqual([1, 2, 3, 4, 5]);
        expect(form.speaking.map((s) => s.level)).toEqual([1, 2, 3, 4]);
        for (const item of [...form.reading, ...form.speaking]) {
          expect(ids.has(item.id)).toBe(false);
          ids.add(item.id);
          expect(item.text.trim().length).toBeGreaterThan(0);
          expect(item.meaning.trim().length).toBeGreaterThan(0);
          if (lang === "ja" || lang === "zh") {
            expect(item.reading.trim().length).toBeGreaterThan(0);
            expect(item.koreanReading.trim().length).toBeGreaterThan(0);
          }
          if (lang === "zh") {
            const hanziCount = (item.text.match(/[\u4e00-\u9fff]/g) ?? []).length;
            const syllables = item.reading
              .replace(/[.,?!，。？！]/g, " ")
              .trim()
              .split(/\s+/)
              .filter(Boolean);
            expect(syllables.length).toBe(hanziCount);
          }
        }
      }
    }
  });

  it("rotates forms 1 -> 2 -> 3 -> 1 per language while ignoring free-talk rows", () => {
    const freeTalk = sampleFreeTalkRow({ lang: "zh" });
    expect(pickNextLevelTestForm("zh", [freeTalk])).toBe(1);

    const t1 = buildLevelTestScoreRow({
      callId: "lt-1",
      lang: "zh",
      date: "2026-12-01",
      durationSec: 150,
      form: 1,
      recordedReadingCount: 5,
      recordedSpeakingCount: 4,
      readingScore: 80,
      speakingScore: 70,
      scores: { sentence: 3, vocabulary: 4, grammar: 3, flow: 4 },
      strength: "좋아요",
      nextFocus: "계속해요",
      model: LEVEL_TEST_PRIMARY_MODEL,
    });
    expect(pickNextLevelTestForm("zh", [freeTalk, t1])).toBe(2);
    expect(pickNextLevelTestForm("en", [freeTalk, t1])).toBe(1);

    const t2 = { ...t1, id: "id-2", callId: "lt-2", date: "2026-12-15", testForm: 2 as const };
    expect(pickNextLevelTestForm("zh", [t1, t2])).toBe(3);

    const t3 = { ...t1, id: "id-3", callId: "lt-3", date: "2026-12-29", testForm: 3 as const };
    expect(pickNextLevelTestForm("zh", [t1, t2, t3])).toBe(1);

    expect(addDaysToIsoDate("2026-12-31", 14)).toBe("2027-01-14");
  });
});

describe("Reading delivery scoring (intelligibility 0..100)", () => {
  it("ignores punctuation, whitespace, Japanese kanji/kana, and number notation differences", () => {
    const jaWater = getLevelTestForm("ja", 1).reading[1]; // 水を二杯ください。
    expect(scoreReadingDelivery("ja", jaWater, "みずを にはい ください")).toBe(100);
    expect(scoreReadingDelivery("ja", jaWater, "水を2杯ください")).toBe(100);
    expect(scoreReadingDelivery("ja", jaWater, "みずを2はいください！")).toBe(100);
    expect(
      scoreReadingDelivery("ja", jaWater, {
        transcript: "水を二杯ください",
        hiragana: "みずをにはいください",
      }),
    ).toBe(100);

    const jaStation = getLevelTestForm("ja", 1).reading[2]; // 駅まで歩いて十分くらいです。
    expect(
      scoreReadingDelivery("ja", jaStation, "駅まで歩いて10分くらいです"),
    ).toBe(100);
    expect(
      scoreReadingDelivery("ja", jaStation, "えきまであるいてじゅっぷんくらいです"),
    ).toBe(100);

    const zhWater = getLevelTestForm("zh", 1).reading[1]; // 请给我两杯冰水。
    expect(scoreReadingDelivery("zh", zhWater, "请给我 2杯 冰水")).toBe(100);
    expect(scoreReadingDelivery("zh", zhWater, "请给我两杯冰水!")).toBe(100);

    const zhTen = getLevelTestForm("zh", 1).reading[4]; // ...十分钟
    expect(
      scoreReadingDelivery(
        "zh",
        zhTen,
        "虽然中文有点难但是我每天都练习10分钟",
      ),
    ).toBe(100);

    const enCoffee = getLevelTestForm("en", 1).reading[1]; // Could I have two cups of iced coffee?
    expect(
      scoreReadingDelivery("en", enCoffee, "could i have 2 cups of iced coffee"),
    ).toBe(100);

    // Unrelated or empty scores low / 0
    expect(scoreReadingDelivery("ja", jaWater, "")).toBe(0);
    expect(scoreReadingDelivery("en", enCoffee, "hello world")).toBeLessThan(35);

    const form = getLevelTestForm("ja", 1);
    const { readingScore, results } = computeReadingDeliveryResults(
      "ja",
      form.reading,
      {
        1: { transcript: "おはようございます" },
        2: { transcript: "水を2杯ください" },
        3: { transcript: "駅まで歩いて10分くらいです" },
      },
      new Set([1, 2, 3]),
    );
    // 3 perfect (100 each) + 2 skipped (0 each) => average 60
    expect(readingScore).toBe(60);
    expect(results[3].skipped).toBe(true);
    expect(results[3].score).toBe(0);
  });
});

describe("Two-request Gemini scoring, zero answer leakage, fixed primary model, and skipped items", () => {
  it("never includes reference reading sentences in Request 1 and ignores recent model memory", async () => {
    const database = makeDb();
    await saveGeminiApiKey("mock-key", database);
    await grantAiConsent("language", database);
    vi.stubGlobal("localStorage", mockStorage);
    // Seed a different recent model in localStorage to prove level tests ignore it.
    mockStorage.setItem(
      "mylife.gemini.recent-model",
      JSON.stringify({
        configured: LEVEL_TEST_PRIMARY_MODEL,
        model: "gemini-3.6-flash",
        time: Date.now(),
      }),
    );

    const calledUrls: string[] = [];
    const sentBodies: string[] = [];
    const fetchFn = vi.fn(async (url: unknown, init?: RequestInit) => {
      calledUrls.push(String(url));
      sentBodies.push(String(init?.body ?? ""));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      items: [
                        { index: 1, transcript: "おはようございます", hiragana: "おはようございます" },
                        { index: 2, transcript: "水を2杯ください", hiragana: "みずをにはいください" },
                        { index: 3, transcript: "駅まで歩いて10分くらいです", hiragana: "えきまであるいてじゅっぷんくらいです" },
                        { index: 4, transcript: "明日の朝8時にホテルを出る予定です", hiragana: "あしたのあさはちじにほてるをでるよていです" },
                        { index: 5, transcript: "日本語はまだ難しいですが毎日少しずつ練習しています", hiragana: "にほんごはまだむずかしいですがまいにちすこしずつれんしゅうしています" },
                      ],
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

    const form = getLevelTestForm("ja", 1);
    const recordings = form.reading.map((_, i) => ({
      index: i + 1,
      take: fakeTake(`ja-r-${i + 1}`),
    }));
    const res = await requestReadingTranscriptions("ja", recordings, {
      database,
      fetchFn,
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(calledUrls[0]).toContain(`/models/${LEVEL_TEST_PRIMARY_MODEL}:`);
    // Reference text, reading, koreanReading, and meaning MUST NOT appear anywhere in Request 1!
    const rawBody = sentBodies[0];
    for (const item of form.reading) {
      expect(rawBody).not.toContain(item.text);
      expect(rawBody).not.toContain(item.reading);
      expect(rawBody).not.toContain(item.koreanReading);
      expect(rawBody).not.toContain(item.meaning);
    }
    expect(res.model).toBe(LEVEL_TEST_PRIMARY_MODEL);
    // Recent model memory remains untouched
    expect(
      JSON.parse(mockStorage.getItem("mylife.gemini.recent-model")!).model,
    ).toBe("gemini-3.6-flash");
  });

  it("scores skipped speaking questions as 0, caps tips at 2, and flags fallback models", async () => {
    const database = makeDb();
    await saveGeminiApiKey("mock-key", database);
    await grantAiConsent("language", database);

    // First attempt (primary model) fails with 503 -> falls back to gemini-3.8-flash
    const urls: string[] = [];
    const fetchFn = vi.fn(async (url: unknown) => {
      const s = String(url);
      urls.push(s);
      if (s.includes(`/models/${LEVEL_TEST_PRIMARY_MODEL}:`)) {
        return new Response(
          JSON.stringify({ error: { status: "UNAVAILABLE" } }),
          { status: 503 },
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      perQuestion: [
                        { index: 1, sentence: 4, vocabulary: 4, grammar: 4, flow: 4 },
                        { index: 2, sentence: 4, vocabulary: 4, grammar: 4, flow: 4 },
                      ],
                      pronunciationTips: [
                        "r 발음을 조금 더 또렷하게 해 보세요.",
                        "끝 음절을 너무 빨리 자르지 마세요.",
                        "세 번째 조언은 2개 제한으로 잘려야 합니다.",
                      ],
                      strength: "질문 의도에 맞게 차분히 답했어요.",
                      nextFocus: "이유를 한 문장 더 붙여 보세요.",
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

    const form = getLevelTestForm("en", 1);
    // Only Q1 and Q2 answered; Q3 and Q4 skipped!
    const res = await requestSpeakingEvaluation(
      "en",
      form.speaking,
      [
        { index: 1, take: fakeTake("s1") },
        { index: 2, take: fakeTake("s2") },
      ],
      { database, fetchFn },
    );

    expect(urls[0]).toContain(`/models/${LEVEL_TEST_PRIMARY_MODEL}:`);
    expect(urls[1]).toContain("/models/gemini-3.8-flash:");
    // 2 questions scored 16/20 each + 2 skipped (0/20 each) => 32 / 80 = 40%
    expect(res.speakingScore).toBe(40);
    expect(res.scores).toEqual({
      sentence: 2,
      vocabulary: 2,
      grammar: 2,
      flow: 2,
    });
    expect(res.pronunciationTips).toHaveLength(2);
    expect(res.model).toBe("gemini-3.8-flash");

    const resolved = resolveLevelTestModel(LEVEL_TEST_PRIMARY_MODEL, res.model);
    expect(resolved.differentModel).toBe(true);
    expect(isDifferentLevelTestModel({ model: resolved.model, scoringModel: resolved.model })).toBe(true);

    // Skipping all 4 speaking questions makes 0 API calls and yields 0
    const noCallFetch = vi.fn();
    const allSkipped = await requestSpeakingEvaluation("zh", getLevelTestForm("zh", 1).speaking, [], {
      database,
      fetchFn: noCallFetch,
    });
    expect(noCallFetch).not.toHaveBeenCalled();
    expect(allSkipped.speakingScore).toBe(0);
    expect(aggregateSpeakingScores(4, new Map()).speakingScore).toBe(0);
    expect(computeLevelTestTotal(80, 40)).toBe(60);
  });
});

describe("Storage separation, duplicate prevention, DB v9, and backup compatibility", () => {
  it("keeps DB at v9, separates level tests from free talk, prevents duplicates, and supports v8/v9 backups", async () => {
    const d = makeDb();
    await d.open();
    expect(d.verno).toBe(9);

    const freeRow = sampleFreeTalkRow({ lang: "zh", total: 72 });
    const levelRow = buildLevelTestScoreRow({
      callId: "level-test-unique-1",
      lang: "zh",
      date: "2026-12-31",
      durationSec: 175,
      form: 2,
      recordedReadingCount: 5,
      recordedSpeakingCount: 3,
      readingScore: 86,
      speakingScore: 64,
      scores: { sentence: 3, vocabulary: 3, grammar: 3, flow: 4 },
      strength: "발음이 또렷해요.",
      nextFocus: "답을 한 문장 더 이어 보세요.",
      model: "gemini-3.8-flash",
    });

    await saveTalkScoreOnce(freeRow, d);
    const first = await saveTalkScoreOnce(levelRow, d);
    const dup = await saveTalkScoreOnce({ ...levelRow, id: crypto.randomUUID(), total: 99 }, d);
    expect(first.saved).toBe(true);
    expect(dup.saved).toBe(false);

    const stored = await d.records("talkScores").toArray();
    expect(stored).toHaveLength(2);
    expect(stored.filter(isFreeTalkScore)).toHaveLength(1);
    expect(stored.filter(isLevelTestScore)).toHaveLength(1);

    // Export v9 backup and verify round-trip
    const backup = await exportBackup(d);
    expect(backup.schemaVersion).toBe(9);
    const json = JSON.stringify(backup);
    expect(json).not.toContain("fake-webm");
    expect(json).not.toContain("recordings");

    const target = makeDb();
    await importBackup(json, target);
    const restored = await target.records("talkScores").toArray();
    expect(restored).toHaveLength(2);
    const restoredLevel = restored.find(isLevelTestScore);
    expect(restoredLevel?.testForm).toBe(2);
    expect(restoredLevel?.readingScore).toBe(86);
    expect(restoredLevel?.speakingScore).toBe(64);
    expect(restoredLevel?.scoringModel).toBe("gemini-3.8-flash");
    expect(restoredLevel?.scoringRubricVersion).toBe(1);

    // Legacy v9 backup (free-talk row without kind/testForm) restores cleanly
    const legacyV9 = JSON.parse(json);
    legacyV9.tables.talkScores = [freeRow];
    await importBackup(JSON.stringify(legacyV9), target);
    expect((await target.records("talkScores").toArray()).filter(isFreeTalkScore)).toHaveLength(1);

    // Legacy v8 backup (no talkScores table) restores cleanly
    const legacyV8 = JSON.parse(json);
    legacyV8.schemaVersion = 8;
    delete legacyV8.tables.talkScores;
    await importBackup(JSON.stringify(legacyV8), target);
    expect(await target.records("talkScores").count()).toBe(0);

    // Invalid level test optional field rejected by parseBackup
    const invalidForm = JSON.parse(json);
    const badRow = invalidForm.tables.talkScores.find((r: TalkScore) => r.kind === "level-test");
    badRow.testForm = 4;
    expect(() => parseBackup(JSON.stringify(invalidForm))).toThrow(/testForm/);
  });
});
