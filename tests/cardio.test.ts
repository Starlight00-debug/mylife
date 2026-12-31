import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { base, MyLifeDB, type GymSet } from "../src/data";
import { exportBackup, importBackup, parseBackup } from "../src/backup";
import {
  autoDistance,
  cardioDescription,
  cardioTotal,
  cardioTotalDescription,
  completedCardioNeedsValue,
  editCardio,
  fillDistance,
  isManualDistance,
  reuseCardio,
} from "../src/cardio";

const line = (patch: Partial<GymSet>): GymSet => ({
  ...base(),
  sessionId: "s",
  exerciseId: "run",
  order: 0,
  weightKg: 0,
  reps: 0,
  done: false,
  durationMin: 0,
  distanceKm: 0,
  ...patch,
});

async function withSet(
  extra: Partial<GymSet>,
  run: (db: MyLifeDB) => Promise<void>,
) {
  const name = `cardio-${crypto.randomUUID()}`;
  const db = new MyLifeDB(name);
  try {
    const exercise = {
      ...base(),
      name: "러닝",
      bodyPart: "유산소",
      kind: "cardio" as const,
      restSec: 90,
    };
    const session = {
      ...base(),
      date: "2026-12-29",
      startedAt: "",
      endedAt: "",
      memo: "",
    };
    await db.records("exercises").put(exercise);
    await db.records("gymSessions").put(session);
    await db.records("gymSets").put({
      ...base(),
      sessionId: session.id,
      exerciseId: exercise.id,
      order: 0,
      weightKg: 0,
      reps: 0,
      done: true,
      durationMin: 30,
      distanceKm: 4.2,
      ...extra,
    });
    await run(db);
  } finally {
    db.close();
    await Dexie.delete(name);
    await Dexie.delete(`${name}-recovery`);
  }
}

describe("cardio fields", () => {
  it("calculates distance to two decimals only when speed and time exist", () => {
    expect(autoDistance(8.4, 30)).toBe(4.2);
    expect(autoDistance(10, 20)).toBe(3.33);
    expect(autoDistance(undefined, 30)).toBe(0);
    expect(autoDistance(8, 0)).toBe(0);
  });
  it.each([
    [3.3, 3, 0.17],
    [0.3, 3, 0.02],
    [8.1, 1, 0.14],
    [0.29, 1, 0],
  ])("rounds %f km/h for %f min to %f km", (speed, minutes, km) => {
    expect(autoDistance(speed, minutes)).toBe(km);
    const row = line({ speedKmh: speed, durationMin: minutes });
    expect(editCardio(row, { durationMin: minutes }, false).distanceKm).toBe(
      km,
    );
    expect(isManualDistance({ ...row, distanceKm: km })).toBe(false);
  });
  it("recalculates until edited by hand, and again after clearing", () => {
    const auto = editCardio(line({ speedKmh: 8 }), { durationMin: 30 }, false);
    expect(auto.distanceKm).toBe(4);
    expect(editCardio(auto, { speedKmh: 10 }, false).distanceKm).toBe(5);
    expect(editCardio(auto, { speedKmh: undefined }, false).distanceKm).toBe(0);
    const typed = { ...auto, distanceKm: 4.3 };
    expect(editCardio(typed, { speedKmh: 10 }, true).distanceKm).toBe(4.3);
    expect(fillDistance({ ...typed, distanceKm: 0 }, false).distanceKm).toBe(4);
  });
  it("protects a reopened distance only when it differs from the calculation", () => {
    const row = line({ speedKmh: 8, durationMin: 30 });
    expect(isManualDistance({ ...row, distanceKm: 4 })).toBe(false);
    expect(isManualDistance({ ...row, distanceKm: 0 })).toBe(false);
    expect(isManualDistance({ ...row, distanceKm: 4.1 })).toBe(true);
    // Older records have no speed, so their distance is kept.
    expect(isManualDistance(line({ durationMin: 30, distanceKm: 4 }))).toBe(
      true,
    );
  });
  it("loads previous incline, speed and time without calories", () => {
    const next = reuseCardio(
      line({
        inclinePct: 1,
        speedKmh: 8,
        durationMin: 30,
        distanceKm: 9,
        calories: 280,
      }),
    );
    expect(next).toMatchObject({
      inclinePct: 1,
      speedKmh: 8,
      durationMin: 30,
      distanceKm: 4,
    });
    expect(next).not.toHaveProperty("calories");
  });
  it("requires time, distance or calories only on completed lines", () => {
    const empty = line({ done: true, speedKmh: 8, inclinePct: 1, calories: 0 });
    expect(completedCardioNeedsValue(empty)).toBe(true);
    expect(completedCardioNeedsValue({ ...empty, done: false })).toBe(false);
    for (const patch of [
      { durationMin: 1 },
      { distanceKm: 0.1 },
      { calories: 1 },
    ])
      expect(completedCardioNeedsValue({ ...empty, ...patch })).toBe(false);
  });
  it("describes only entered values and totals only completed lines", () => {
    const full = line({
      done: true,
      durationMin: 30,
      distanceKm: 4.2,
      calories: 280,
      inclinePct: 1,
      speedKmh: 8.4,
    });
    expect(cardioDescription(full)).toBe(
      "30분 · 4.2km · 280kcal · 경사 1% · 8.4km/h",
    );
    expect(cardioDescription(line({ inclinePct: 0 }))).toBe("경사 0%");
    const rows = [
      full,
      line({ done: true, durationMin: 10, distanceKm: 0.1 }),
      line({ done: false, durationMin: 99, distanceKm: 9, calories: 999 }),
    ];
    expect(cardioTotal(rows, "distanceKm")).toBe(4.3);
    expect(cardioTotalDescription(rows)).toBe("40분 · 4.3km · 280kcal");
    expect(cardioTotalDescription([rows[2]])).toBe("");
  });
  it("keeps the new fields after reopening and backup restore", () =>
    withSet({ inclinePct: 1.5, speedKmh: 8.4, calories: 280 }, async (db) => {
      db.close();
      await db.open();
      expect(db.verno).toBe(8);
      const before = await exportBackup(db);
      await db.records("gymSets").clear();
      await importBackup(JSON.stringify(before), db);
      const after = await exportBackup(db);
      expect(after.tables.gymSets).toEqual(before.tables.gymSets);
      expect(after.tables.gymSets[0]).toMatchObject({
        inclinePct: 1.5,
        speedKmh: 8.4,
        calories: 280,
      });
    }));
  it.each([1, 2, 3])(
    "restores a version %i backup without the new fields unchanged",
    (version) =>
      withSet({}, async (db) => {
        const before = await exportBackup(db);
        await importBackup(
          JSON.stringify({ ...before, schemaVersion: version }),
          db,
        );
        const [row] = (await exportBackup(db)).tables.gymSets;
        expect(row).toEqual(before.tables.gymSets[0]);
        expect(row).not.toHaveProperty("calories");
      }),
  );
  it.each(["inclinePct", "speedKmh", "calories"])(
    "rejects an invalid %s",
    (field) =>
      withSet({}, async (db) => {
        const backup = await exportBackup(db);
        for (const value of [-1, "3", null]) {
          Object.assign(backup.tables.gymSets[0], { [field]: value });
          expect(() => parseBackup(JSON.stringify(backup))).toThrow(field);
        }
      }),
  );
});
