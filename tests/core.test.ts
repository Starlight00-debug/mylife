import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import {
  base,
  MyLifeDB,
  names,
  v3Names,
  v3Schema,
  db,
  setSetting,
} from "../src/data";
import { oneRM, streak, summary, weekKey, weekly } from "../src/logic";
import { exportBackup, importBackup, parseBackup } from "../src/backup";
const opened: MyLifeDB[] = [];
function database() {
  const d = new MyLifeDB(`test-${crypto.randomUUID()}`);
  opened.push(d);
  return d;
}
afterEach(async () => {
  for (const d of opened.splice(0)) {
    d.close();
    await Dexie.delete(d.name);
    await Dexie.delete(`${d.name}-recovery`);
  }
});
describe("Epley 1RM", () => {
  it("calculates standard sets without rounding the stored result", () => {
    expect(oneRM(100, 10)).toBeCloseTo(133.333333);
    expect(oneRM(60, 5)).toBe(70);
  });
  it("rejects invalid and empty inputs", () => {
    for (const [w, r] of [
      [0, 10],
      [-2, 10],
      [20, 0],
      [NaN, 2],
      [20, Infinity],
    ])
      expect(oneRM(w, r)).toBe(0);
  });
});
describe("calendar statistics", () => {
  const rows = [
    { date: "2026-12-20", minutes: 10, deletedAt: null },
    { date: "2026-12-21", minutes: 20, deletedAt: null },
    { date: "2026-12-27", minutes: 30, deletedAt: null },
    { date: "2026-12-28", minutes: 99, deletedAt: "deleted" },
  ];
  it("groups across Sunday/Monday and ignores tombstones", () => {
    expect(weekly(rows, (r) => r.minutes)).toEqual({
      "2026-12-14": 10,
      "2026-12-21": 50,
    });
    expect(weekly(rows, (r) => r.minutes, 0)).toEqual({
      "2026-12-20": 30,
      "2026-12-27": 30,
    });
  });
  it("handles year boundaries and local dates", () => {
    expect(weekKey("2027-01-01")).toBe("2026-12-28");
    expect(weekKey("2027-01-03", 0)).toBe("2027-01-03");
  });
  it("summarizes gym/golf independently from piano and counts active streaks", () => {
    const p = (date: string) => ({
      ...base(),
      date,
      pieceIds: [],
      minutes: 20,
      bpm: 80,
      focus: "",
      rating: 3,
      memo: "",
    });
    expect(streak([p("2026-12-19"), p("2026-12-20")], "2026-12-21")).toBe(2);
    expect(
      summary(
        [
          {
            ...base(),
            date: "2026-12-21",
            startedAt: "",
            endedAt: "",
            memo: "",
          },
        ],
        [
          {
            ...base(),
            date: "2026-12-22",
            minutes: 30,
            place: "연습장",
            balls: [],
            memo: "",
          },
        ],
        [p("2026-12-21")],
        "2026-12-21",
      ),
    ).toEqual({ workouts: 2, piano: 20, activeToday: true });
  });
});
describe("JSON backup transactions", () => {
  async function fixture(d: MyLifeDB) {
    const exercise = {
      ...base(),
      name: "스쿼트",
      bodyPart: "하체",
      kind: "strength" as const,
      restSec: 90,
    };
    const session = {
      ...base(),
      date: "2026-12-21",
      startedAt: new Date().toISOString(),
      endedAt: "",
      memo: "운동",
    };
    const piece = {
      ...base(),
      title: "달빛",
      composer: "드뷔시",
      status: "연습 중",
      targetBpm: 80,
    };
    const problem = {
      ...base(),
      title: "슬라이스",
      category: "드라이버",
      symptom: "오른쪽으로",
      status: "open" as const,
      openedAt: "2026-12-21",
      solvedAt: null,
    };
    const solution = {
      ...base(),
      problemId: problem.id,
      content: "그립 확인",
      source: "레슨",
      effect: "good" as const,
    };
    const practice = {
      ...base(),
      date: "2026-12-21",
      place: "연습장",
      minutes: 45,
      balls: [{ club: "드라이버", count: 30 }],
      memo: "반복",
    };
    await d.records("exercises").add(exercise);
    await d.records("gymSessions").add(session);
    await d.records("gymSets").add({
      ...base(),
      sessionId: session.id,
      exerciseId: exercise.id,
      order: 0,
      weightKg: 60,
      reps: 5,
      done: true,
      durationMin: 0,
      distanceKm: 0,
    });
    await d.records("golfProblems").add(problem);
    await d.records("golfSolutions").add(solution);
    await d.records("golfPractices").add(practice);
    await d.records("golfPracticeItems").add({
      ...base(),
      practiceId: practice.id,
      problemId: problem.id,
      solutionId: solution.id,
      result: "better",
      memo: "방향 개선",
    });
    await d.records("pianoPieces").add(piece);
    const pianoPractice = {
      ...base(),
      date: "2026-12-21",
      pieceIds: [piece.id],
      minutes: 20,
      bpm: 72,
      focus: "1~8마디",
      rating: 4,
      memo: "집중",
    };
    await d.records("pianoPractices").add(pianoPractice);
    await d.records("aiFeedbacks").add({
      ...base(),
      date: "2026-12-21",
      pieceId: piece.id,
      practiceId: pianoPractice.id,
      targetBpm: 80,
      focus: "1~8마디",
      mediaKind: "audio",
      durationSec: 45,
      model: "gemini-helium",
      result: {
        summary: "차분한 템포로 안정적으로 시작했습니다.",
        strengths: ["페달이 깔끔했습니다."],
        improvements: [
          {
            startSec: 12,
            issue: "오른손 멜로디가 약간 급해집니다.",
            practiceTip: "메트로놈 70 BPM으로 나눠 연습해 보세요.",
            confidence: "medium",
          },
        ],
        nextPractice: "1~8마디를 천천히 3회 반복해 보세요.",
      },
      messages: [
        {
          id: crypto.randomUUID(),
          role: "user",
          text: "왼손 강약은 어땠나요?",
          createdAt: new Date().toISOString(),
        },
        {
          id: crypto.randomUUID(),
          role: "model",
          text: "전반적으로 고르게 들렸습니다.",
          createdAt: new Date().toISOString(),
        },
      ],
      recordingId: null,
    });
    await d.records("settings").add({ ...base(), key: "unit", value: "kg" });
    await d.records("exercises").add({
      ...exercise,
      ...base(),
      name: "삭제 종목",
      deletedAt: new Date().toISOString(),
    });
  }
  it("round trips every table, IDs, relations, Korean strings and soft deletions", async () => {
    const d = database();
    await fixture(d);
    const before = await exportBackup(d);
    await d.transaction("rw", d.tables, async () => {
      for (const n of names) await d.table(n).clear();
    });
    await importBackup(JSON.stringify(before), d);
    const after = await exportBackup(d);
    expect(after.tables).toEqual(before.tables);
    expect(Object.keys(after.tables)).not.toContain("golfRounds");
    expect(after.schemaVersion).toBe(7);
  });
  it.each([1, 2, 3, 4, 5, 6])(
    "imports version %i backup while ignoring removed data and related settings",
    async (version) => {
      const d = database();
      await fixture(d);
      const expected = await exportBackup(d);
      expected.tables.aiFeedbacks = [];
      const legacy = structuredClone(expected) as unknown as {
        schemaVersion: number;
        tables: Record<string, unknown>;
      };
      legacy.schemaVersion = version;
      if (version < 4) delete legacy.tables.meals;
      if (version < 5) delete legacy.tables.langCards;
      delete legacy.tables.aiFeedbacks;
      legacy.tables.deviceButtons = { obsolete: "ignored even when malformed" };
      legacy.tables.settings = [
        ...expected.tables.settings,
        { ...base(), key: "favoriteDeviceIds", value: '["obsolete"]' },
      ];
      await importBackup(JSON.stringify(legacy), d);
      const actual = await exportBackup(d);
      expect(actual.tables).toEqual(expected.tables);
      expect(actual.schemaVersion).toBe(7);
      expect(JSON.stringify(actual)).not.toMatch(
        /deviceButtons|favoriteDeviceIds/,
      );
      expect(parseBackup(JSON.stringify(legacy)).tables).not.toHaveProperty(
        "deviceButtons",
      );
    },
  );
  it("preserves all workout, golf and piano records from a populated v3 database", async () => {
    const source = database();
    await fixture(source);
    const expected = await exportBackup(source);
    const name = "test-" + crypto.randomUUID();
    const old = new Dexie(name);
    expected.tables.aiFeedbacks = [];
    old.version(3).stores(v3Schema);
    for (const n of v3Names) await old.table(n).bulkAdd(expected.tables[n]);
    old.close();
    const upgraded = new MyLifeDB(name);
    opened.push(upgraded);
    await upgraded.open();
    expect(upgraded.verno).toBe(7);
    expect((await exportBackup(upgraded)).tables).toEqual(expected.tables);
  });
  it("upgrades an installed v2 DB removing only the obsolete table and its preference", async () => {
    const source = database();
    await fixture(source);
    const expected = await exportBackup(source);
    expected.tables.aiFeedbacks = [];
    const name = "test-" + crypto.randomUUID(),
      old = new Dexie(name);
    old.version(2).stores({ ...v3Schema, deviceButtons: "id,deletedAt" });
    for (const n of v3Names) await old.table(n).bulkAdd(expected.tables[n]);
    await old
      .table("deviceButtons")
      .add({ ...base(), label: "legacy", shortcutName: "legacy" });
    await old
      .table("settings")
      .add({ ...base(), key: "favoriteDeviceIds", value: "[]" });
    old.close();
    const upgraded = new MyLifeDB(name);
    opened.push(upgraded);
    await upgraded.open();
    expect(upgraded.verno).toBe(7);
    expect(upgraded.tables.map((t) => t.name)).not.toContain("deviceButtons");
    expect((await exportBackup(upgraded)).tables).toEqual(expected.tables);
    expect(
      await upgraded
        .records("settings")
        .where("key")
        .equals("favoriteDeviceIds")
        .count(),
    ).toBe(0);
  });
  it("keeps a durable recovery snapshot before replacing records", async () => {
    const d = database();
    await fixture(d);
    const before = await exportBackup(d);
    const empty = structuredClone(before);
    for (const n of names) empty.tables[n] = [];
    await importBackup(JSON.stringify(empty), d);
    const recovery = new Dexie(`${d.name}-recovery`);
    recovery.version(1).stores({ snapshots: "++id,createdAt" });
    const snapshot = await recovery.table("snapshots").toCollection().last();
    recovery.close();
    expect(JSON.parse(snapshot.json).tables).toEqual(before.tables);
  });
  it("rejects corrupt input before writing and rolls back a failed import", async () => {
    const d = database();
    await fixture(d);
    const before = await exportBackup(d);
    await expect(importBackup("{bad json", d)).rejects.toThrow();
    const bad = structuredClone(before);
    bad.schemaVersion = 999;
    expect(() => parseBackup(JSON.stringify(bad))).toThrow();
    expect((await exportBackup(d)).tables).toEqual(before.tables);
    const duplicate = structuredClone(before);
    duplicate.tables.settings.push({ ...base(), key: "unit", value: "lb" });
    await expect(
      importBackup(JSON.stringify(duplicate), d),
    ).rejects.toBeDefined();
    expect((await exportBackup(d)).tables).toEqual(before.tables);
  });
  it("migrates v1 JSON without losing other records", async () => {
    const d = database();
    await fixture(d);
    const old = await exportBackup(d);
    old.schemaVersion = 1;
    const row = old.tables.exercises[0] as unknown as Record<string, unknown>;
    delete row.deletedAt;
    delete row.updatedAt;
    delete row.restSec;
    const migrated = parseBackup(JSON.stringify(old));
    expect(migrated.tables.exercises[0].restSec).toBe(90);
    expect(migrated.tables.exercises[0].deletedAt).toBeNull();
    expect(migrated.schemaVersion).toBe(7);
  });
});
describe("Dexie schema upgrades", () => {
  it("opens an actual v1 IndexedDB, adds golf problem stores, removes rounds and fills defaults", async () => {
    const name = `test-${crypto.randomUUID()}`,
      old = new Dexie(name);
    const oldSchema = {
      ...v3Schema,
      golfRounds: "id,deletedAt",
      deviceButtons: "id,deletedAt",
    };
    delete oldSchema.golfProblems;
    delete oldSchema.golfSolutions;
    delete oldSchema.golfPracticeItems;
    old.version(1).stores(oldSchema);
    const r = base();
    await old.table("exercises").add({
      id: r.id,
      createdAt: r.createdAt,
      name: "벤치프레스",
      bodyPart: "가슴",
      kind: "strength",
    });
    await old.table("golfRounds").add({ ...base(), totalScore: 80 });
    old.close();
    const upgraded = new MyLifeDB(name);
    opened.push(upgraded);
    await upgraded.open();
    expect(upgraded.verno).toBe(7);
    expect(await upgraded.records("exercises").get(r.id)).toMatchObject({
      restSec: 90,
      deletedAt: null,
      updatedAt: r.createdAt,
    });
    expect(upgraded.tables.map((t) => t.name)).not.toContain("golfRounds");
    expect(await upgraded.records("golfProblems").count()).toBe(0);
  });
});
it("serializes concurrent changes to a new setting key", async () => {
  const key = "race-" + crypto.randomUUID();
  await Promise.all([
    setSetting(key, "1"),
    setSetting(key, "2"),
    setSetting(key, "3"),
  ]);
  expect(await db.records("settings").where("key").equals(key).count()).toBe(1);
  expect(
    await db
      .records("settings")
      .where("key")
      .equals(key)
      .first()
      .then((r) => r?.value),
  ).toBe("3");
  await db.records("settings").where("key").equals(key).delete();
});
