import "fake-indexeddb/auto";
import Dexie from "dexie";
import { it, expect, vi } from "vitest";
import { schema, MyLifeDB, base, type Meal } from "../src/data";
import { exportBackup, importBackup } from "../src/backup";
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
it.each([5, 6])(
  "upgrades a populated v%i database without losing any rows",
  async (version) => {
    const name = crypto.randomUUID();
    const old = new Dexie(name);
    old.version(version).stores({
      ...schema,
      ...(version === 6
        ? { localSecrets: "key", mealPhotos: "id,createdAt" }
        : {}),
      meals: "id,deletedAt",
      langCards: "id,deletedAt,dueDate,&[lang+kind+itemKey]",
    });
    await old.open();
    const rows = new Map();
    for (const table of old.tables) {
      const records =
        table.name === "mealPhotos"
          ? [{ id: "photo", createdAt: 123, blob: new Blob(["photo bytes"]) }]
          : table.name === "localSecrets"
            ? [
                { key: "geminiApiKey", value: "local-key" },
                { key: "aiConsent:meal", value: "true" },
              ]
            : [
                { ...base(), key: "first", value: table.name },
                {
                  ...base(),
                  key: "second",
                  deletedAt: new Date().toISOString(),
                },
              ];
      await table.bulkAdd(records);
      rows.set(table.name, await table.toArray());
    }
    old.close();
    const database = new MyLifeDB(name);
    try {
      await database.open();
      expect(database.verno).toBe(7);
      expect(database.tables.map((t) => t.name).sort()).toEqual(
        [
          ...rows.keys(),
          ...(version === 5 ? ["mealPhotos", "localSecrets"] : []),
          "recordings",
          "aiFeedbacks",
        ].sort(),
      );
      if (version === 6)
        expect(
          await (await database.mealPhotosTable().get("photo"))?.blob.text(),
        ).toBe("photo bytes");
      for (const [name, records] of rows)
        expect(await database.table(name).toArray()).toEqual(records);
    } finally {
      await database.delete();
    }
  },
);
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
    await database
      .records("meals")
      .bulkAdd(
        Array.from({ length: 60 }, (_, i) => ({
          ...meal,
          ...base(),
          photoId: String(i),
        })),
      );
    await savePhotoMeal(meal, blob, database);
    expect(await photos.count()).toBe(60);
    expect(await photos.get("0")).toBeUndefined();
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
    await photos.clear();
    expect(await database.records("meals").get(meal.id)).toMatchObject({
      items: [item],
    });
  } finally {
    await database.delete();
  }
});

it("keeps a photo whose meal comes back with a later backup restore", async () => {
  const database = new MyLifeDB(crypto.randomUUID());
  try {
    const photoMeal = (): Meal => ({
      ...base(),
      date: "2026-12-31",
      time: "12:00",
      mealType: "점심",
      source: "photo",
      memo: "",
      photoId: null,
      items: [item],
    });
    const blob = new Blob(["food"]);
    const photos = database.mealPhotosTable();
    const withoutMeal = JSON.stringify(await exportBackup(database));
    const first = photoMeal();
    await savePhotoMeal(first, blob, database);
    const withMeal = JSON.stringify(await exportBackup(database));
    await importBackup(withoutMeal, database);
    await savePhotoMeal(photoMeal(), blob, database);
    await importBackup(withMeal, database);
    const restored = await database.records("meals").get(first.id);
    expect(restored?.photoId).toBeTruthy();
    expect(await photos.get(restored!.photoId!)).toBeDefined();
  } finally {
    await database.delete();
  }
});
