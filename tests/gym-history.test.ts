import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import {
  base,
  localDate,
  MyLifeDB,
  schema,
  type Exercise,
  type GymSet,
  type Session,
} from "../src/data";
import { exportBackup, importBackup } from "../src/backup";
import {
  groupByPart,
  sameExerciseName,
  sessionExercises,
  setDescription,
  sortedSessions,
  todayWorkout,
} from "../src/gym-history";
const ex = (id: string, bodyPart: string): Exercise => ({
  ...base(),
  id,
  name: ` ${id} `,
  bodyPart,
  kind: "strength",
  restSec: 90,
});
const session = (id: string, date: string, startedAt: string): Session => ({
  ...base(),
  id,
  date,
  startedAt,
  endedAt: "",
  memo: "旧 기록",
});
const set = (exerciseId: string, sessionId = "s"): GymSet => ({
  ...base(),
  exerciseId,
  sessionId,
  order: 0,
  weightKg: 60,
  reps: 10,
  done: false,
  durationMin: 20,
  distanceKm: 2.5,
});
describe("gym display without rewriting saved records", () => {
  it("groups trimmed current parts in the specified order with blank/unknown parts last", () => {
    const rows = [
      ex("unknown", "미등록"),
      ex("blank", "  "),
      ex("run", "유산소"),
      ex("leg", "하체"),
      ex("back", " 등 "),
      ex("chest", "가슴"),
    ];
    expect(groupByPart(rows, (e) => e.bodyPart).map(([part]) => part)).toEqual([
      "가슴",
      "등",
      "하체",
      "유산소",
      "미등록",
      "기타",
    ]);
    expect(rows[4].bodyPart).toBe(" 등 ");
    expect(sameExerciseName(" 벤치프레스 ", "벤치프레스")).toBe(true);
    expect(sameExerciseName("벤치 프레스", "벤치프레스")).toBe(false);
  });
  it("keeps deleted names and orphan sets, and regroups history after a current body-part edit", () => {
    const exercise = { ...ex("old", "가슴"), deletedAt: "2026-01-01" };
    const sets = [set("old"), set("missing")];
    const before = structuredClone(sets);
    expect(sessionExercises(sets, [exercise])[0][1][0].exercise?.name).toBe(
      " old ",
    );
    exercise.bodyPart = "팔";
    const groups = sessionExercises(sets, [exercise]);
    expect(groups.map(([part]) => part)).toEqual(["팔", "기타"]);
    expect(groups[1][1][0].sets).toEqual([sets[1]]);
    expect(sets).toEqual(before);
    expect(setDescription(sets[0], "strength", 1, "kg")).toBe(
      "60kg × 10회 · 미완료",
    );
    expect(setDescription({ ...sets[0], done: true }, "cardio", 1, "kg")).toBe(
      "20분 · 2.5km",
    );
  });
  it("puts all local-today sessions first, newest first, and gives today's gym priority over golf", () => {
    const date = localDate(new Date(2026, 11, 29, 0, 5));
    expect(date).toBe("2026-12-29");
    const rows = [
      session("old", "2026-12-28", "2026-12-28T12:00:00Z"),
      session("am", date, "2026-12-28T15:05:00Z"),
      session("pm", date, "2026-12-29T04:00:00Z"),
    ];
    expect(sortedSessions(rows, date).map((s) => s.id)).toEqual([
      "pm",
      "am",
      "old",
    ]);
    expect(todayWorkout(rows, rows, date)).toBe("오늘 헬스");
    expect(todayWorkout([], rows, date)).toBe("오늘 골프");
    expect(todayWorkout([], [], date)).toBe("");
  });
  it("opens an old v1 DB and v1 backup with deleted exercise relations intact, retaining v3 backup shape", async () => {
    const name = `layout22-${crypto.randomUUID()}`;
    const old = new Dexie(name);
    old.version(1).stores({ ...schema, deviceButtons: "id" });
    const exercise = { ...ex("old", " 腕 "), deletedAt: "2026-01-01" };
    const saved = session("s", "2026-12-29", "2026-12-29T01:00:00Z");
    await old.table("exercises").put(exercise);
    await old.table("gymSessions").put(saved);
    await old.table("gymSets").put(set("old"));
    old.close();
    const db = new MyLifeDB(name);
    try {
      const before = await exportBackup(db);
      expect(db.verno).toBe(9);
      const legacy = { ...before, schemaVersion: 1 };
      await importBackup(JSON.stringify(legacy), db);
      const after = await exportBackup(db);
      expect(after.tables).toEqual(before.tables);
      expect(after.tables.exercises[0]).toEqual(exercise);
      expect(after.schemaVersion).toBe(9);
    } finally {
      db.close();
      await Dexie.delete(name);
      await Dexie.delete(`${name}-recovery`);
    }
  });
});
