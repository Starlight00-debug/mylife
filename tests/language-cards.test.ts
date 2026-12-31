import "fake-indexeddb/auto";
import Dexie from "dexie";
import { expect, it } from "vitest";
import { base, db, MyLifeDB, schema, today } from "../src/data";
import { exportBackup, importBackup, parseBackup } from "../src/backup";
import {
  decks,
  grade,
  progress,
  reviewQueue,
  schedule,
  substitute,
} from "../src/language-cards";
import { JA_PHRASES } from "../src/lang-data/ja-phrases";

it("replaces the four fields together", () => {
  const p = JA_PHRASES.find((p) => p.id === "restaurant-01")!;
  expect(substitute(p, { [p.slots![0].key]: "4" })).toEqual({
    text: "4人です。",
    reading: "よにんです。",
    koreanReading: "요닌데스.",
    meaning: "4명입니다.",
  });
});

it("schedules local calendar days, caps at a month and resets after a miss", () => {
  const day = "2026-12-31";
  expect(
    [0, 1, 2, 3, 4, 5].map((step) => schedule(step, true, day).dueDate),
  ).toEqual(["01", "03", "07", "14", "30", "30"].map((d) => "2027-01-" + d));
  expect(schedule(5, false, day)).toEqual({ step: 0, dueDate: "2027-01-01" });
  expect(schedule(0, true, "2028-02-28").dueDate).toBe("2028-02-29");
});
it("counts due and overdue cards and unlocks katakana only after 46 hiragana", () => {
  const day = today();
  const rows = decks.히라가나.map((item) => ({
    ...item,
    ...base(),
    step: 1,
    dueDate: day,
  }));
  expect(progress(rows.slice(1), day).unlocked).toBe(false);
  expect(progress(rows, day).unlocked).toBe(true);
  expect(progress(rows.slice(0, 5), day).learned).toBe(5);
  expect(
    reviewQueue(
      [
        { ...rows[0], deletedAt: day },
        rows[1],
        { ...rows[2], dueDate: "2000-01-01" },
        { ...rows[3], dueDate: "2999-12-31" },
      ],
      day,
    ).map((c) => c.id),
  ).toEqual([rows[2].id, rows[1].id]);
});
it("does not advance a card twice for concurrent taps", async () => {
  try {
    const item = decks.단어[0];
    await Promise.all([grade(item, true), grade(item, true)]);
    expect(await db.records("langCards").toArray()).toMatchObject([
      { step: 1, itemKey: item.itemKey },
    ]);
  } finally {
    await db.delete();
  }
});
it("upgrades a populated v3 database and round trips cards without changing prior records", async () => {
  const name = "lang-" + crypto.randomUUID();
  const old = new Dexie(name);
  old.version(3).stores(schema);
  const setting = { ...base(), key: "week", value: "1" };
  await old.table("settings").add(setting);
  old.close();
  const current = new MyLifeDB(name);
  try {
    await current.open();
    expect(current.verno).toBe(9);
    expect(current.tables.map((t) => t.name).sort()).toEqual(
      [
        ...Object.keys(schema),
        "aiFeedbacks",
        "langSessions",
        "recordings",
        "meals",
        "langCards",
        "localSecrets",
        "talkScores",
      ].sort(),
    );
    const card = {
      ...base(),
      ...decks.히라가나[0],
      step: 1,
      dueDate: "2027-01-01",
    };
    await current.records("langCards").add(card);
    const backup = await exportBackup(current);
    await current.records("langCards").clear();
    await importBackup(JSON.stringify(backup), current);
    expect(await current.records("settings").toArray()).toEqual([setting]);
    expect(await current.records("langCards").toArray()).toEqual([card]);
    for (const invalid of [
      { step: 6 },
      { step: 0.5 },
      { dueDate: "2027-02-29" },
      { kind: "bad" },
    ]) {
      backup.tables.langCards = [Object.assign({ ...card }, invalid)];
      expect(() => parseBackup(JSON.stringify(backup))).toThrow();
    }
  } finally {
    await current.delete();
    await Dexie.delete(name + "-recovery");
  }
});
