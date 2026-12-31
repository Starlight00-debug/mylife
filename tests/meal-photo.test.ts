import "fake-indexeddb/auto";
import Dexie from "dexie";
import { it, expect, vi } from "vitest";
import { schema, MyLifeDB, base, type Meal } from "../src/data";
import { exportBackup } from "../src/backup";
import { grantAiConsent, saveGeminiApiKey, sendGeminiRequest } from "../src/ai";
import { parseMealPhoto, savePhotoMeal } from "../src/meal-photo";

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
it("opens an actual v5 database with rows in every store and preserves every row", async () => {
  const name = crypto.randomUUID();
  const old = new Dexie(name);
  old
    .version(5)
    .stores({
      ...schema,
      meals: "id,deletedAt",
      langCards: "id,deletedAt,dueDate,&[lang+kind+itemKey]",
    });
  await old.open();
  const rows = new Map();
  for (const table of old.tables) {
    const records = [
      { ...base(), key: "first", value: table.name },
      { ...base(), key: "second", deletedAt: new Date().toISOString() },
    ];
    await table.bulkAdd(records);
    rows.set(table.name, await table.toArray());
  }
  old.close();
  const database = new MyLifeDB(name);
  try {
    await database.open();
    expect(database.verno).toBe(6);
    expect(database.tables.map((t) => t.name).sort()).toEqual(
      [...rows.keys(), "mealPhotos", "localSecrets"].sort(),
    );
    for (const [name, records] of rows)
      expect(await database.table(name).toArray()).toEqual(records);
  } finally {
    await database.delete();
  }
});
it("isolates consent, sends only once, excludes local data and retains meals", async () => {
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
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const photos = database.mealPhotosTable();
    const blob = new Blob(["local"]);
    await photos.bulkAdd(
      Array.from({ length: 60 }, (_, i) => ({
        id: String(i),
        createdAt: i,
        blob,
      })),
    );
    const meal: Meal = {
      ...base(),
      date: "2026-12-31",
      time: "12:00",
      mealType: "점심",
      source: "photo",
      memo: "",
      photoId: null,
      items: [item],
    };
    await savePhotoMeal(meal, blob, database);
    expect(await photos.count()).toBe(60);
    expect(await photos.get("0")).toBeUndefined();
    const backup = JSON.stringify(await exportBackup(database));
    expect(backup).not.toMatch(/mock-key|aiConsent|mealPhotos|localSecrets/);
    await photos.clear();
    expect(await database.records("meals").get(meal.id)).toMatchObject({
      items: [item],
    });
  } finally {
    await database.delete();
  }
});
