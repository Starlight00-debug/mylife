import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { grantAiConsent, saveGeminiApiKey } from "../src/ai";
import { exportBackup, importBackup, parseBackup } from "../src/backup";
import { base, MyLifeDB } from "../src/data";
import { EN_TOPICS } from "../src/lang-data/en-topics";
import { JA_PHRASES } from "../src/lang-data/ja-phrases";
import { ZH_PHRASE_CATEGORIES, ZH_PHRASES } from "../src/lang-data/zh-phrases";
import {
  LIVE_TRANSLATE_MODEL,
  parseLiveReviewPayload,
  parseLiveTurnHelpPayload,
  requestLiveCorrections,
  requestLiveReview,
  translateLiveLines,
} from "../src/live-corrections";
import {
  advanceLesson,
  lessonGuide,
  lessonInstruction,
  lessonRepeat,
  lessonSlow,
  lessonStep,
  lessonSummary,
  startLesson,
} from "../src/live-lesson";

const opened: MyLifeDB[] = [];
function makeDb() {
  const d = new MyLifeDB("zh-lesson-" + crypto.randomUUID());
  opened.push(d);
  return d;
}
afterEach(async () => {
  for (const d of opened.splice(0)) await d.delete();
});

const HANZI_RE = /[\u4E00-\u9FFF]/g;
const PURE_ZH_TEXT_RE = /^[\u4E00-\u9FFF，。？！]+$/;
const TONE_MARKS_RE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/;
const TONE_4_RE = /[àèìòùǜ]/;
const TONE_123_RE = /[āáǎēéěīíǐōóǒūúǔǖǘǚ]/;
const TONE_3_RE = /[ǎěǐǒǔǚ]/;
const PINYIN_CHARS_RE = /^[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü\s,.?!]+$/;

function stripTone(syllable: string): string {
  return syllable
    .replace(/[āáǎà]/g, "a")
    .replace(/[ēéěè]/g, "e")
    .replace(/[īíǐì]/g, "i")
    .replace(/[ōóǒò]/g, "o")
    .replace(/[ūúǔù]/g, "u")
    .replace(/[ǖǘǚǜ]/g, "ü");
}

function pinyinSyllables(reading: string): string[] {
  return reading
    .replace(/[,.?!]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

// Independent Hangul transcription following the unified rule in zh-phrases.ts.
const SYLLABLE_HANGUL: Record<string, string> = {
  // Zero initial / y / w
  yi: "이",
  ya: "야",
  ye: "예",
  yao: "야오",
  you: "여우",
  yan: "옌",
  yin: "인",
  yang: "양",
  ying: "잉",
  yong: "융",
  yu: "위",
  yue: "위에",
  yuan: "위안",
  yun: "윈",
  wu: "우",
  wa: "와",
  wo: "워",
  wai: "와이",
  wei: "웨이",
  wan: "완",
  wen: "원",
  wang: "왕",
  // b / p / m / f
  ba: "바",
  ban: "반",
  bang: "방",
  bei: "베이",
  bian: "비엔",
  bie: "비에",
  bing: "빙",
  bu: "부",
  pian: "피엔",
  piao: "퍄오",
  ma: "마",
  mai: "마이",
  man: "만",
  mao: "마오",
  me: "머",
  mei: "메이",
  men: "먼",
  mi: "미",
  fang: "팡",
  fei: "페이",
  fu: "푸",
  // d / t / n / l
  da: "다",
  dai: "다이",
  dan: "단",
  dao: "다오",
  de: "더",
  deng: "덩",
  di: "디",
  dian: "디엔",
  ding: "딩",
  dong: "둥",
  dui: "두이",
  duo: "둬",
  tai: "타이",
  tang: "탕",
  ti: "티",
  tian: "티엔",
  tiao: "탸오",
  tie: "티에",
  ting: "팅",
  tu: "투",
  tui: "투이",
  na: "나",
  ni: "니",
  la: "라",
  lai: "라이",
  le: "러",
  li: "리",
  liang: "량",
  lu: "루",
  lü: "뤼",
  // g / k / h
  gai: "가이",
  gao: "가오",
  ge: "거",
  gei: "게이",
  guan: "관",
  gui: "구이",
  guo: "궈",
  ka: "카",
  kai: "카이",
  kan: "칸",
  kao: "카오",
  ke: "커",
  kou: "커우",
  kuan: "콴",
  hai: "하이",
  han: "한",
  hao: "하오",
  hen: "헌",
  hu: "후",
  huan: "환",
  hui: "후이",
  // j / q / x
  ji: "지",
  jia: "자",
  jian: "지엔",
  jiao: "자오",
  jin: "진",
  jiu: "지우",
  qi: "치",
  qian: "치엔",
  qing: "칭",
  qu: "취",
  xi: "시",
  xia: "샤",
  xian: "시엔",
  xiang: "샹",
  xie: "시에",
  xing: "싱",
  xu: "쉬",
  // zh / ch / sh / r
  zhan: "잔",
  zhang: "장",
  zhao: "자오",
  zhe: "저",
  zhi: "즈",
  zhong: "중",
  zhu: "주",
  chang: "창",
  che: "처",
  chi: "츠",
  chu: "추",
  chuang: "촹",
  shao: "사오",
  shen: "선",
  shi: "스",
  shou: "서우",
  shu: "수",
  shui: "수이",
  shuo: "숴",
  ren: "런",
  ru: "루",
  // z / c / s
  zai: "자이",
  zao: "자오",
  zen: "전",
  zi: "즈",
  zou: "저우",
  zuo: "줘",
  cai: "차이",
  can: "찬",
  cun: "춘",
  san: "산",
  sao: "사오",
  se: "서",
  si: "스",
  su: "수",
};

function pinyinToHangul(reading: string): string {
  return reading
    .split(/([,.?!]+)/)
    .map((part) => {
      if (!part || /^[,.?!]+$/.test(part)) return part;
      return part
        .split(" ")
        .map((token) => {
          if (!token) return "";
          const bare = stripTone(token);
          const mapped = SYLLABLE_HANGUL[bare];
          if (!mapped)
            throw new Error(`Unmapped pinyin syllable: ${token} (${bare})`);
          return mapped;
        })
        .join(" ");
    })
    .join("");
}

describe("Chinese travel phrases dataset (zh-phrases)", () => {
  it("contains ~70 phrases (72) across 8 categories with unique IDs and unique sentences", () => {
    expect(ZH_PHRASE_CATEGORIES).toHaveLength(8);
    expect(ZH_PHRASES.length).toBeGreaterThanOrEqual(65);
    expect(ZH_PHRASES.length).toBeLessThanOrEqual(75);
    expect(ZH_PHRASES).toHaveLength(72);

    for (const cat of ZH_PHRASE_CATEGORIES) {
      expect(
        ZH_PHRASES.filter((p) => p.category === cat.id).length,
      ).toBe(9);
    }

    const allIds = [
      ...ZH_PHRASES.map((p) => p.id),
      ...JA_PHRASES.map((p) => p.id),
      ...EN_TOPICS.map((t) => t.id),
    ];
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(new Set(ZH_PHRASES.map((p) => p.text)).size).toBe(ZH_PHRASES.length);
  });

  it("validates non-empty fields, pure Simplified Hanzi, 1:1 pinyin syllable count, tone marks, and unified Hangul", () => {
    const validCategories = new Set<string>(
      ZH_PHRASE_CATEGORIES.map((c) => c.id),
    );
    for (const phrase of ZH_PHRASES) {
      expect(validCategories.has(phrase.category), phrase.id).toBe(true);
      for (const field of [
        phrase.text,
        phrase.reading,
        phrase.koreanReading,
        phrase.meaning,
      ]) {
        expect(field.trim(), phrase.id).not.toBe("");
        expect(field, phrase.id).toBe(field.trim());
        expect(field, phrase.id).not.toMatch(/\s{2,}/);
      }

      expect(PURE_ZH_TEXT_RE.test(phrase.text), `${phrase.id} text`).toBe(true);
      expect(
        PINYIN_CHARS_RE.test(phrase.reading),
        `${phrase.id} pinyin chars`,
      ).toBe(true);
      expect(
        TONE_MARKS_RE.test(phrase.reading),
        `${phrase.id} has tone mark`,
      ).toBe(true);

      const hanzi = phrase.text.match(HANZI_RE) ?? [];
      const syllables = pinyinSyllables(phrase.reading);
      const hangulWords = pinyinSyllables(phrase.koreanReading);
      expect(
        syllables.length,
        `${phrase.id}: hanzi(${hanzi.length}) vs pinyin(${syllables.length})`,
      ).toBe(hanzi.length);
      expect(
        hangulWords.length,
        `${phrase.id}: hanzi(${hanzi.length}) vs hangul(${hangulWords.length})`,
      ).toBe(hanzi.length);

      // Independent Hangul rule check
      expect(
        phrase.koreanReading,
        `${phrase.id} (${phrase.reading})`,
      ).toBe(pinyinToHangul(phrase.reading));
    }
  });

  it("applies 不/一 tone sandhi consistently and preserves original 3rd tone in 3+3 pairs", () => {
    const potentialBu = new Set(["对不起", "打不开", "听不懂"]);
    for (const phrase of ZH_PHRASES) {
      const hanzi = phrase.text.match(HANZI_RE) ?? [];
      const syllables = pinyinSyllables(phrase.reading);

      for (let i = 0; i < hanzi.length; i++) {
        const ch = hanzi[i];
        const syl = syllables[i];
        const nextSyl = syllables[i + 1];

        if (ch === "不" && nextSyl) {
          const isPotential = [...potentialBu].some((expr) =>
            phrase.text.includes(expr),
          );
          if (isPotential) {
            expect(syl, `${phrase.id} potential 不`).toBe("bu");
          } else if (TONE_4_RE.test(nextSyl)) {
            expect(syl, `${phrase.id} 不 before 4th ${nextSyl}`).toBe("bú");
          } else {
            expect(syl, `${phrase.id} 不 before non-4th ${nextSyl}`).toBe("bù");
          }
        }

        if (ch === "一" && nextSyl) {
          if (TONE_4_RE.test(nextSyl)) {
            expect(syl, `${phrase.id} 一 before 4th ${nextSyl}`).toBe("yí");
          } else if (TONE_123_RE.test(nextSyl)) {
            expect(syl, `${phrase.id} 一 before 1/2/3 ${nextSyl}`).toBe("yì");
          }
        }

        // Polyphonic checks
        if (ch === "了") expect(syl, phrase.id).toBe("le");
        if (ch === "还") expect(syl, phrase.id).toBe("hái");
        if (ch === "行") expect(syl, phrase.id).toBe("xíng");
        if (ch === "长") expect(syl, phrase.id).toBe("cháng");
        if (ch === "间") expect(syl, phrase.id).toBe("jiān");
      }

      // Check 3rd-tone pairs keep original 3rd tone (not sandhi 2nd)
      for (const pair of ["你好", "可以", "洗手", "哪里", "请给", "很好", "请买", "几点", "晚点", "扫码"]) {
        const idx = phrase.text.indexOf(pair);
        if (idx !== -1) {
          const before = (phrase.text.slice(0, idx).match(HANZI_RE) ?? []).length;
          expect(TONE_3_RE.test(syllables[before]), `${phrase.id} ${pair}[0]`).toBe(true);
          expect(TONE_3_RE.test(syllables[before + 1]), `${phrase.id} ${pair}[1]`).toBe(true);
        }
      }
    }
  });
});

describe("Shared live lesson for Chinese", () => {
  it("teaches every phrase of each Chinese category once with a roleplay scene after each three", () => {
    for (const { id } of ZH_PHRASE_CATEGORIES) {
      const { steps, lang } = startLesson(id, "zh");
      expect(lang).toBe("zh");
      const taught = steps.flatMap((s) => (s.kind === "teach" ? [s.phrase] : []));
      expect(taught).toEqual(ZH_PHRASES.filter((p) => p.category === id));
      let learned: unknown[] = [];
      for (const step of steps) {
        if (step.kind === "teach") learned.push(step.phrase);
        else {
          expect(step.phrases).toEqual(learned);
          learned = [];
        }
      }
      expect(learned).toEqual([]);
    }
  });

  it("guides the teacher with only the current Chinese sentence and uses tone-coaching rules", () => {
    let lesson = startLesson("restaurant", "zh");
    while (lessonStep(lesson)) {
      const step = lessonStep(lesson)!;
      const shown = step.kind === "teach" ? [step.phrase] : step.phrases;
      const guide = lessonGuide(lesson);
      for (const phrase of ZH_PHRASES) {
        expect(guide.includes(`「${phrase.text}」`)).toBe(shown.includes(phrase));
      }
      lesson = advanceLesson(lesson, "good");
    }
    expect(lessonGuide(lesson)).toContain("수업이 끝났습니다");
    expect(lessonSummary(lesson)).toHaveLength(9);

    const inst = lessonInstruction("zh");
    expect(inst).toContain("반드시 한국어");
    expect(inst).toContain("성조");
    expect(inst).toContain("확실히 들리지 않으면 맞았다고 단정하지");
    expect(inst).toContain("세 번 해도 어려우면");
    expect(inst).toContain("배우지 않은 중국어 질문");
    expect(lessonRepeat("zh")).toContain("성조");
    expect(lessonSlow("zh")).toContain("성조");
  });

  it("requests Chinese free-conversation corrections with pinyin and Korean reasons without DB writes", async () => {
    const database = makeDb();
    await saveGeminiApiKey("mock-key", database);
    await grantAiConsent("language", database);
    const bodies: { systemInstruction: { parts: { text: string }[] } }[] = [];
    const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      corrections: [
                        {
                          said: "我要水",
                          better: "请给我一杯冰水。",
                          reading: "qǐng gěi wǒ yì bēi bīng shuǐ.",
                          reason: "부탁할 때는 请给我를 붙이면 자연스러워요.",
                        },
                        {
                          said: "我要水",
                          better: "给我水。",
                          reading: "",
                          reason: "병음 누락 항목은 버려야 합니다.",
                        },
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
    const rows = await requestLiveCorrections(
      "zh",
      [
        { speaker: "user", text: "我要水" },
        { speaker: "ai", text: "好的，请稍等。" },
      ],
      { database, fetchFn },
    );
    expect(bodies[0].systemInstruction.parts[0].text).toContain("병음");
    expect(rows).toEqual([
      {
        said: "我要水",
        better: "请给我一杯冰水。",
        reading: "qǐng gěi wǒ yì bēi bīng shuǐ.",
        reason: "부탁할 때는 请给我를 붙이면 자연스러워요.",
      },
    ]);
    expect(await database.records("langSessions").count()).toBe(0);
    expect(await database.recordingsTable().count()).toBe(0);
  });

  it("keeps DB v8 and backup format completely unchanged when language setting is zh", async () => {
    const d = makeDb();
    await d.records("settings").add({ ...base(), key: "language", value: "zh" });
    const exported = await exportBackup(d);
    expect(exported.schemaVersion).toBe(9);
    const text = JSON.stringify(exported);
    const parsed = parseBackup(text);
    expect(parsed.schemaVersion).toBe(9);
    const target = makeDb();
    await importBackup(text, target);
    const settings = await target.records("settings").toArray();
    expect(settings.find((s) => s.key === "language")?.value).toBe("zh");
  });

  it("returns indexed per-line translations alongside corrections in a single request for zh and ja, and keeps en unchanged", async () => {
    const database = makeDb();
    await saveGeminiApiKey("mock-key", database);
    await grantAiConsent("language", database);

    // 1. Chinese single request: both ai & user lines translated by index (even out of order)
    const zhBodies: Record<string, unknown>[] = [];
    const zhFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      zhBodies.push(JSON.parse(String(init?.body)));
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
                          reason: "더 공손한 표현이에요.",
                        },
                      ],
                      translations: [
                        { index: 1, ko: "네, 잠시만 기다려 주세요." },
                        { index: 0, ko: "물 주세요." },
                        { index: 99, ko: "범위 밖 무시" },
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
    const zhReview = await requestLiveReview(
      "zh",
      [
        { speaker: "user", text: "我要水" },
        { speaker: "ai", text: "好的，请稍等。" },
      ],
      { database, fetchFn: zhFetch },
    );
    expect(zhFetch).toHaveBeenCalledOnce();
    expect(
      JSON.parse(
        (
          zhBodies[0].contents as { parts: { text: string }[] }[]
        )[0].parts[0].text,
      ),
    ).toEqual([
      { index: 0, speaker: "user", text: "我要水" },
      { index: 1, speaker: "ai", text: "好的，请稍等。" },
    ]);
    expect(zhReview.translations).toEqual({
      0: "물 주세요.",
      1: "네, 잠시만 기다려 주세요.",
    });
    expect(zhReview.corrections).toHaveLength(1);

    // 2. Japanese truncated MAX_TOKENS SSE response preserves corrections and received translations
    const truncatedJson =
      '{"corrections":[{"said":"水ください","better":"お水をください。","reading":"おみずをください。","reason":"정중한 표현이에요."}],"translations":[{"index":0,"ko":"물 주세요."},{"index":1,"ko":"네, 여기 있습';
    const jaFetch = vi.fn(
      async () =>
        new Response(
          `data: ${JSON.stringify({
            candidates: [
              {
                finishReason: "MAX_TOKENS",
                content: { parts: [{ text: truncatedJson }] },
              },
            ],
          })}\n\n`,
          { status: 200, headers: { "Content-Type": "text/event-stream" } },
        ),
    );
    const jaReview = await requestLiveReview(
      "ja",
      [
        { speaker: "user", text: "水ください" },
        { speaker: "ai", text: "はい、どうぞ。" },
        { speaker: "user", text: "ありがとう" },
      ],
      { database, fetchFn: jaFetch },
    );
    expect(jaFetch).toHaveBeenCalledOnce();
    expect(jaReview.corrections).toHaveLength(1);
    expect(jaReview.translations).toEqual({ 0: "물 주세요." });

    // 3. Broken/missing translations never fail valid corrections
    const noTrans = parseLiveReviewPayload(
      JSON.stringify({
        corrections: [
          {
            said: "水ください",
            better: "お水をください。",
            reading: "おみずをください。",
            reason: "정중해요.",
          },
        ],
        translations: "invalid",
      }),
      [{ speaker: "user", text: "水ください" }],
      "ja",
      true,
    );
    expect(noTrans.corrections).toHaveLength(1);
    expect(noTrans.translations).toEqual({});

    // 4. English keeps original schema without translations and skips AI-only talk
    const enBodies: Record<string, unknown>[] = [];
    const enFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      enBodies.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ text: JSON.stringify({ corrections: [] }) }] },
            },
          ],
        }),
        { status: 200 },
      );
    });
    expect(
      await requestLiveReview("en", [{ speaker: "ai", text: "Hi!" }], {
        database,
        fetchFn: enFetch,
      }),
    ).toMatchObject({ corrections: [], translations: {}, evaluation: null });
    expect(enFetch).not.toHaveBeenCalled();

    const enReview = await requestLiveReview(
      "en",
      [{ speaker: "user", text: "I go yesterday." }],
      { database, fetchFn: enFetch },
    );
    expect(enReview).toMatchObject({
      corrections: [],
      translations: {},
      evaluation: null,
    });
    expect(
      Object.keys(
        (
          enBodies[0].generationConfig as {
            responseSchema: { properties: Record<string, unknown> };
          }
        ).responseSchema.properties,
      ),
    ).toEqual(["corrections"]);
  });

  it("uses only Flash-Lite with MINIMAL thinking for live turn translation, preserves recent-model memory, and fills only missing lines post-call", async () => {
    const database = makeDb();
    await saveGeminiApiKey("mock-key", database);
    await grantAiConsent("language", database);

    const existingRecent = JSON.stringify({
      configured: "gemini-helium",
      model: "gemini-helium",
      time: Date.now(),
    });
    const memory = new Map([["mylife.gemini.recent-model", existingRecent]]);
    vi.stubGlobal("localStorage", {
      getItem: (name: string) => memory.get(name) ?? null,
      setItem: (name: string, value: string) => memory.set(name, value),
    });

    try {
      const seenUrls: string[] = [];
      const seenBodies: Record<string, unknown>[] = [];
      const liveFetch = vi.fn(
        async (url: URL | Request | string, init?: RequestInit) => {
          seenUrls.push(String(url));
          seenBodies.push(JSON.parse(String(init?.body)));
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  finishReason: "STOP",
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          translations: [
                            { index: 0, ko: "물 주세요.", reading: "무시되어야 함" },
                            {
                              index: 1,
                              reading: "hǎo de, qǐng shāo děng.",
                              koreanReading: "하오 더, 칭 사오 덩.",
                              ko: "네, 잠시만요.",
                              replies: [
                                {
                                  text: "谢谢。",
                                  koreanReading: "시에 시에.",
                                  meaning: "감사합니다.",
                                },
                                {
                                  text: "请问洗手间在哪里？",
                                  koreanReading: "칭 원 시 서우 지엔 자이 나 리?",
                                  meaning: "화장실이 어디인가요?",
                                },
                              ],
                            },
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
        },
      );
      const batchResult = await translateLiveLines(
        "zh",
        [
          { index: 0, speaker: "user", text: "我要水" },
          { index: 1, speaker: "ai", text: "好的，请稍等。" },
        ],
        { database, fetchFn: liveFetch },
      );
      expect(liveFetch).toHaveBeenCalledOnce();
      expect(seenUrls[0]).toContain(`models/${LIVE_TRANSLATE_MODEL}:`);
      const genCfg = seenBodies[0].generationConfig as {
        thinkingConfig: { thinkingLevel: string };
        maxOutputTokens: number;
      };
      expect(genCfg.thinkingConfig.thinkingLevel).toBe("MINIMAL");
      expect(genCfg.maxOutputTokens).toBeLessThanOrEqual(512);
      // User line keeps ko only; AI line gets reading, koreanReading, ko, and 2 distinct replies
      expect(batchResult).toEqual({
        0: { ko: "물 주세요." },
        1: {
          reading: "hǎo de, qǐng shāo děng.",
          koreanReading: "하오 더, 칭 사오 덩.",
          ko: "네, 잠시만요.",
          replies: [
            {
              text: "谢谢。",
              koreanReading: "시에 시에.",
              meaning: "감사합니다.",
            },
            {
              text: "请问洗手间在哪里？",
              koreanReading: "칭 원 시 서우 지엔 자이 나 리?",
              meaning: "화장실이 어디인가요?",
            },
          ],
        },
      });
      // Partial / malformed live turn help shows whatever valid fields arrived
      expect(
        parseLiveTurnHelpPayload(
          JSON.stringify({
            translations: [
              {
                index: 1,
                ko: "네, 알겠습니다.",
                replies: [
                  { text: "はい。", meaning: "네." },
                  { text: "", meaning: "빈 원문 무시" },
                  { text: "いいえ。", koreanReading: "이이에.", meaning: "네." },
                ],
              },
            ],
          }),
          [{ index: 1, speaker: "ai", text: "分かりました。" }],
        ),
      ).toEqual({
        1: {
          ko: "네, 알겠습니다.",
          replies: [{ text: "はい。", meaning: "네." }],
        },
      });
      // Recent model memory must remain untouched!
      expect(memory.get("mylife.gemini.recent-model")).toBe(existingRecent);

      // 429 on Flash-Lite fails fast without touching helium/3.8-flash/3.6-flash
      const rateLimitFetch = vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED" } }),
            { status: 429 },
          ),
      );
      await expect(
        translateLiveLines(
          "ja",
          [{ index: 2, speaker: "user", text: "ありがとう" }],
          { database, fetchFn: rateLimitFetch },
        ),
      ).rejects.toMatchObject({ code: "quota", status: 429 });
      expect(rateLimitFetch).toHaveBeenCalledOnce();

      // Post-call review skips already translated lines (0, 1) and requests only missing index 2
      const reviewBodies: Record<string, unknown>[] = [];
      const reviewFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
        reviewBodies.push(JSON.parse(String(init?.body)));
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
                        translations: [
                          { index: 0, ko: "덮어쓰면 안 됨" },
                          { index: 2, ko: "감사합니다." },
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
      const partialFill = await requestLiveReview(
        "zh",
        [
          { speaker: "user", text: "我要水" },
          { speaker: "ai", text: "好的，请稍等。" },
          { speaker: "user", text: "谢谢" },
        ],
        { database, fetchFn: reviewFetch },
        new Set([0, 1]),
      );
      expect(
        (reviewBodies[0].systemInstruction as { parts: { text: string }[] })
          .parts[0].text,
      ).toContain("index(2)");
      expect(partialFill.translations).toEqual({ 2: "감사합니다." });

      // When all lines are already translated, post-call review omits translations schema
      const corrOnlyBodies: Record<string, unknown>[] = [];
      const corrOnlyFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
        corrOnlyBodies.push(JSON.parse(String(init?.body)));
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  parts: [{ text: JSON.stringify({ corrections: [] }) }],
                },
              },
            ],
          }),
          { status: 200 },
        );
      });
      const allDone = await requestLiveReview(
        "zh",
        [
          { speaker: "user", text: "我要水" },
          { speaker: "ai", text: "好的。" },
        ],
        { database, fetchFn: corrOnlyFetch },
        new Set([0, 1]),
      );
      expect(allDone.translations).toEqual({});
      expect(
        Object.keys(
          (
            corrOnlyBodies[0].generationConfig as {
              responseSchema: { properties: Record<string, unknown> };
            }
          ).responseSchema.properties,
        ),
      ).toEqual(["corrections"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
