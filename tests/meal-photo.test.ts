import "fake-indexeddb/auto";
import Dexie from "dexie";
import { it, expect, vi } from "vitest";
import { schema, MyLifeDB, base } from "../src/data";
import { exportBackup, parseBackup } from "../src/backup";
import { grantAiConsent, saveGeminiApiKey, sendGeminiRequest } from "../src/ai";
import { parseMealPhoto } from "../src/meal-photo";

const item = {
  name: "밥",
  amount: "반 공기",
  kcal: 150,
  protein: 3,
  carbs: 30,
  fat: 1,
  confidence: "보통",
};
it("validates all estimates and non-food responses", () => {
  const parse = (patch: object) =>
    parseMealPhoto(
      JSON.stringify({ isFood: true, items: [{ ...item, ...patch }] }),
    );
  expect(parse({})).toEqual([item]);
  expect(parse({ kcal: 150.9 })[0].kcal).toBe(151);
  for (const patch of [
    { protein: -1 },
    { kcal: "100" },
    { fat: Infinity },
    { carbs: 2001 },
    { confidence: "?" },
    { name: "" },
  ])
    expect(() => parse(patch)).toThrow();
  expect(() => parseMealPhoto("{")).toThrow();
  expect(parseMealPhoto('{"isFood":false,"items":[]}')).toEqual([]);
});
it("upgrades a populated v7 database, removing only the meal photos", async () => {
  const name = crypto.randomUUID();
  const old = new Dexie(name);
  old.version(7).stores({
    ...schema,
    meals: "id,deletedAt",
    langCards: "id,deletedAt,dueDate,&[lang+kind+itemKey]",
    localSecrets: "key",
    mealPhotos: "id,createdAt",
    aiFeedbacks: "id,deletedAt",
    recordings: "id,createdAt",
  });
  await old.open();
  const rows = new Map<string, Record<string, unknown>[]>();
  for (const table of old.tables) {
    if (table.name === "mealPhotos") {
      await table.add({ id: "photo", createdAt: 1, blob: new Blob(["food"]) });
      continue;
    }
    const records: Record<string, unknown>[] =
      table.name === "localSecrets"
        ? [
            { key: "geminiApiKey", value: "local-key" },
            { key: "aiConsent:meal", value: "true" },
            { key: "aiConsent:piano", value: "true" },
          ]
        : table.name === "recordings"
          ? [
              {
                id: "piano-recording",
                createdAt: "2026-12-30T01:00:00.000Z",
                blob: new Blob(["piano sound"], { type: "audio/mp4" }),
                mimeType: "audio/mp4",
                durationSec: 12,
              },
            ]
          : [
              { ...base(), key: "first", value: table.name },
              {
                ...base(),
                key: "second",
                deletedAt: new Date().toISOString(),
              },
            ];
    if (table.name === "meals")
      records.forEach((row) =>
        Object.assign(row, { items: [item], source: "photo", photoId: "photo" }),
      );
    await table.bulkAdd(records);
    rows.set(table.name, await table.toArray());
  }
  old.close();
  const database = new MyLifeDB(name);
  try {
    await database.open();
    expect(database.verno).toBe(8);
    expect(database.tables.map((t) => t.name)).not.toContain("mealPhotos");
    expect([...database.backendDB().objectStoreNames]).not.toContain(
      "mealPhotos",
    );
    for (const [table, records] of rows)
      expect(await database.table(table).toArray()).toEqual(
        table === "meals"
          ? records.map((row) => ({ ...row, photoId: null }))
          : records,
      );
    const recording = await database.recordingsTable().get("piano-recording");
    expect(await recording?.blob.text()).toBe("piano sound");
  } finally {
    await database.delete();
  }
});
it("restores a meal from an older backup without its photo link", async () => {
  const database = new MyLifeDB(crypto.randomUUID());
  try {
    const backup = JSON.parse(JSON.stringify(await exportBackup(database)));
    backup.schemaVersion = 7;
    const meal = {
      ...base(),
      date: "2026-12-31",
      time: "12:00",
      mealType: "점심",
      source: "photo",
      memo: "",
      photoId: "gone",
      items: [item],
    };
    backup.tables.meals = [meal];
    expect(parseBackup(JSON.stringify(backup)).tables.meals).toEqual([
      { ...meal, photoId: null },
    ]);
  } finally {
    await database.delete();
  }
});
it("isolates consent, tries each model at most once, excludes local data", async () => {
  const database = new MyLifeDB(crypto.randomUUID());
  try {
    const fetchFn = vi.fn(async () => new Response("", { status: 429 }));
    const request = () =>
      sendGeminiRequest({
        feature: "meal",
        contents: [],
        options: { database, fetchFn },
      });
    await saveGeminiApiKey("mock-key", database);
    await grantAiConsent("piano", database);
    await expect(request()).rejects.toMatchObject({ code: "consent" });
    expect(fetchFn).not.toHaveBeenCalled();
    await grantAiConsent("meal", database);
    await expect(request()).rejects.toMatchObject({ code: "quota" });
    expect(fetchFn).toHaveBeenCalledTimes(4);
    const blob = new Blob(["local"]);
    await database.recordingsTable().add({
      id: "private-recording",
      blob,
      mimeType: "audio/mp4",
      durationSec: 2,
      createdAt: new Date().toISOString(),
    });
    const backup = JSON.stringify(await exportBackup(database));
    expect(backup).not.toMatch(
      /mock-key|aiConsent|mealPhotos|localSecrets|recordings|private-recording/,
    );
  } finally {
    await database.delete();
  }
});
