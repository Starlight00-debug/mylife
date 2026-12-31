import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import {
  base,
  getLanguageDrafts,
  getUnanalyzedRecordings,
  MyLifeDB,
  saveRecording,
  type Recording,
} from "../src/data";
import { exportBackup, importBackup, parseBackup } from "../src/backup";
import { grantAiConsent, saveGeminiApiKey } from "../src/ai";
import {
  requestRepeat,
  requestSpeaking,
  requestTalkTurn,
} from "../src/language-ai";
import {
  saveLangSession,
  type LangMessage,
  type LangSession,
} from "../src/language-sessions";

const opened: MyLifeDB[] = [];
function makeDb() {
  const d = new MyLifeDB("speaking-" + crypto.randomUUID());
  opened.push(d);
  return d;
}
afterEach(async () => {
  for (const d of opened.splice(0)) await d.delete();
});
const line = {
  text: "いらっしゃいませ。",
  reading: "いらっしゃいませ。",
  koreanReading: "이랏샤이마세",
  meaning: "어서 오세요.",
};
const clip = { blob: new Blob(["voice"]), mimeType: "audio/webm" };
const message = (role: "user" | "model"): LangMessage => ({
  id: crypto.randomUUID(),
  role,
  text: "x",
  createdAt: new Date().toISOString(),
});
const talk = (patch: Partial<LangSession> = {}): LangSession => ({
  ...base(),
  date: "2026-12-31",
  lang: "ja",
  mode: "roleplay",
  topic: "식당",
  durationSec: 3,
  model: "m",
  result: null,
  messages: [
    { ...message("model"), ...line, hints: [line, line] },
    { ...message("user"), recordingId: "r" },
  ],
  recordingId: null,
  ...patch,
});
const take = (id: string, minute: number, patch = {}): Recording => ({
  id,
  blob: new Blob([id]),
  mimeType: "audio/webm",
  durationSec: 2,
  createdAt: new Date(2026, 11, 1, 1, minute).toISOString(),
  ...patch,
});
async function aiDb(answer: object, status = 200) {
  const database = makeDb();
  await saveGeminiApiKey("mock-key", database);
  await grantAiConsent("language", database);
  const bodies: {
    contents: { role: string; parts: Record<string, unknown>[] }[];
    generationConfig: { responseSchema: { properties: object } };
  }[] = [];
  const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return new Response(
      JSON.stringify({
        candidates: [
          { content: { parts: [{ text: JSON.stringify(answer) }] } },
        ],
      }),
      { status },
    );
  });
  return { bodies, fetchFn, options: { database, fetchFn } };
}

it("counts piano and language recordings separately", async () => {
  const d = makeDb();
  // No kind at all, like every recording made before v8.
  for (let i = 0; i < 10; i++) await saveRecording(take("piano" + i, i), d);
  const langDraft = { lang: "en", mode: "speaking", topic: "t" } as const;
  for (let i = 0; i < 12; i++)
    await saveRecording(
      take("voice" + i, 20 + i, { kind: "language", langDraft }),
      d,
    );
  const ids = (await d.recordingsTable().toArray()).map((r) => r.id);
  expect(ids.filter((id) => id.startsWith("piano"))).toHaveLength(10);
  expect(ids.filter((id) => id.startsWith("voice"))).toHaveLength(10);
  expect(ids).not.toContain("voice0");
  expect(await getUnanalyzedRecordings(d)).toEqual([]);
  expect(await getLanguageDrafts(d)).toHaveLength(10);

  await saveLangSession(talk(), "voice11", d);
  expect(await getLanguageDrafts(d)).toHaveLength(9);
  expect(await d.recordingsTable().get("voice11")).toBeDefined();
  await saveRecording(take("piano-new", 50), d);
  expect(await d.recordingsTable().count()).toBe(20);
});

it("round trips sessions in a v8 backup without keys, consent or recordings", async () => {
  const { options } = await aiDb({});
  const d = options.database;
  await saveRecording(take("secret-take", 1, { kind: "language" }), d);
  const sessions = [
    talk(),
    talk({
      mode: "repeat",
      messages: [],
      result: {
        target: line,
        heard: "いらっしゃい",
        delivered: "partly",
        summary: "s",
        awkward: [{ sound: "샤", tip: "t" }],
        nextTry: "n",
      },
    }),
    talk({
      lang: "en",
      mode: "speaking",
      messages: [],
      result: {
        summary: "s",
        strengths: ["good"],
        corrections: [
          {
            said: "a",
            better: "b",
            meaning: "m",
            reason: "r",
            confidence: "low",
          },
        ],
        phrases: [{ text: "p", meaning: "m" }],
      },
    }),
  ];
  await d.records("langSessions").bulkAdd(sessions);
  const text = JSON.stringify(await exportBackup(d));
  expect(text).not.toMatch(
    /mock-key|geminiApiKey|aiConsent|localSecrets|"recordings"|secret-take/,
  );
  const other = makeDb();
  await importBackup(text, other);
  expect((await exportBackup(other)).tables).toEqual(JSON.parse(text).tables);

  const old = JSON.parse(text);
  old.schemaVersion = 7;
  delete old.tables.langSessions;
  expect(parseBackup(JSON.stringify(old)).tables.langSessions).toEqual([]);
  const bad = JSON.parse(text);
  bad.tables.langSessions[0].messages = [{}];
  expect(() => parseBackup(JSON.stringify(bad))).toThrow(/langSessions/);
});

it("limits results, drops empty corrections and never sends without consent", async () => {
  const correction = (said: string, better: string) => ({
    said,
    better,
    meaning: "뜻",
    reason: "이유",
    confidence: "high",
  });
  const { options, bodies } = await aiDb({
    understood: true,
    reason: "",
    summary: "좋아요",
    strengths: ["a", "b", "c"],
    corrections: [
      correction("Same.", "same."),
      ...Array.from({ length: 6 }, (_, i) => correction("x" + i, "y" + i)),
    ],
    phrases: Array.from({ length: 4 }, (_, i) => ({
      text: "p" + i,
      meaning: "m",
    })),
  });
  const params = { topic: "t", prompt: "p", clip, model: "m", options };
  const result = await requestSpeaking(params);
  expect(result.strengths).toHaveLength(2);
  expect(result.corrections.map((c) => c.said)).toEqual([
    "x0",
    "x1",
    "x2",
    "x3",
    "x4",
  ]);
  expect(result.phrases).toHaveLength(3);
  expect(bodies[0].contents[0].parts[1]).toHaveProperty("inlineData");

  const fetchFn = vi.fn();
  await expect(
    requestSpeaking({ ...params, options: { database: makeDb(), fetchFn } }),
  ).rejects.toMatchObject({ code: "consent" });
  expect(fetchFn).not.toHaveBeenCalled();
});

it("says so when the words could not be made out, and tries another model when quota is exhausted", async () => {
  const unheard = await aiDb({ understood: false, reason: "소리가 작아요." });
  await expect(
    requestRepeat({ target: line, clip, model: "m", options: unheard.options }),
  ).rejects.toThrow("무슨 말인지 알아듣지 못했어요. 소리가 작아요.");
  const limited = await aiDb({}, 429);
  await expect(
    requestRepeat({ target: line, clip, model: "m", options: limited.options }),
  ).rejects.toMatchObject({ code: "quota" });
  expect(limited.fetchFn).toHaveBeenCalledTimes(5);
});

it("asks for the next line until the sixth answer closes the talk", async () => {
  const next = await aiDb({
    understood: true,
    reason: "",
    heard: "みず",
    reply: line,
    hints: [line, line, line],
  });
  const session = talk();
  const turn = await requestTalkTurn({
    session,
    answer: clip,
    model: "m",
    options: next.options,
  });
  expect(turn).toEqual({ heard: "みず", reply: line, hints: [line, line] });
  const { contents } = next.bodies[0];
  expect(contents.map((c) => c.role)).toEqual([
    "user",
    "model",
    "user",
    "user",
  ]);
  expect(contents[3].parts[1]).toHaveProperty("inlineData");

  const end = await aiDb({
    understood: true,
    reason: "",
    heard: "",
    closing: "잘했어요.",
  });
  const last = await requestTalkTurn({
    session: talk({
      messages: Array.from({ length: 5 }, () => message("user")),
    }),
    answer: { text: "ありがとう" },
    model: "m",
    options: end.options,
  });
  expect(last).toEqual({ heard: "ありがとう", closing: "잘했어요." });
  expect(
    end.bodies[0].generationConfig.responseSchema.properties,
  ).not.toHaveProperty("reply");
});
