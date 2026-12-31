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
import { requestLiveCorrections } from "../src/live-corrections";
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

it("requests at most five authentic corrections from the transcript, without audio or storage", async () => {
  const transcript = [
    { speaker: "user" as const, text: "a b c d e f g" },
    { speaker: "ai" as const, text: "h" },
  ];
  const { options, bodies } = await aiDb({
    corrections: Array.from("abcdefg", (said) => ({
      said,
      better: said + "!",
      reason: "설명",
      reading: "よみ",
    })),
  });
  const rows = await requestLiveCorrections("ja", transcript, options);
  expect(rows).toHaveLength(5);
  expect(rows[0]).toEqual({
    said: "a",
    better: "a!",
    reason: "설명",
    reading: "よみ",
  });
  expect(bodies[0].contents[0].parts).toEqual([
    { text: JSON.stringify(transcript) },
  ]);
  expect(await options.database.records("langSessions").count()).toBe(0);
  expect(await options.database.recordingsTable().count()).toBe(0);
});

it("does not send an empty conversation or send without consent", async () => {
  const fetchFn = vi.fn();
  const options = { database: makeDb(), fetchFn };
  expect(
    await requestLiveCorrections(
      "en",
      [{ speaker: "ai", text: "Hello" }],
      options,
    ),
  ).toEqual([]);
  await expect(
    requestLiveCorrections("en", [{ speaker: "user", text: "hello" }], options),
  ).rejects.toMatchObject({ code: "consent" });
  expect(fetchFn).not.toHaveBeenCalled();
});
