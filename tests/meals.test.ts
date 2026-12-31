import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import {
  base,
  MyLifeDB,
  type Meal,
  type MealItem,
  type Session,
} from "../src/data";
import { exportBackup, importBackup, parseBackup } from "../src/backup";
import {
  dayMealTotals,
  defaultMealType,
  formatHomeMealLine,
  groupMealsByType,
  mealTotals,
  mealTrend,
  msUntilNextMidnight,
  newMealDraftDefaults,
  nextCustomDate,
  parseMealGoal,
  recentMenuItems,
  resolveSelectedDate,
  todayCardioCalories,
  type GymSetWithCalories,
} from "../src/meals-logic";

const opened: MyLifeDB[] = [];
function openTestDb(name = `test-meals-${crypto.randomUUID()}`) {
  const d = new MyLifeDB(name);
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

const legacyV3Stores = {
  exercises: "id,deletedAt",
  gymSessions: "id,deletedAt",
  gymSets: "id,deletedAt",
  golfPractices: "id,deletedAt",
  golfProblems: "id,deletedAt",
  golfSolutions: "id,deletedAt",
  golfPracticeItems: "id,deletedAt",
  pianoPieces: "id,deletedAt",
  pianoPractices: "id,deletedAt",
  settings: "id,&key",
};

function makeMeal(overrides: Partial<Meal> = {}): Meal {
  return {
    ...base(),
    date: "2026-12-31",
    time: "12:15",
    mealType: "점심",
    items: [
      {
        name: "현미밥",
        amount: "1공기",
        kcal: 300,
        protein: 6,
        carbs: 65,
        fat: 2,
      },
      {
        name: "닭가슴살",
        amount: "150g",
        kcal: 220,
        protein: 40,
        carbs: 0,
        fat: 4,
      },
    ],
    memo: "",
    source: "manual",
    photoId: null,
    ...overrides,
  };
}

describe("meal time and grouping logic", () => {
  it("auto-selects meal type by time of day", () => {
    expect(defaultMealType(new Date("2026-12-31T07:30:00"))).toBe("아침");
    expect(defaultMealType(new Date("2026-12-31T10:29:00"))).toBe("아침");
    expect(defaultMealType(new Date("2026-12-31T10:30:00"))).toBe("점심");
    expect(defaultMealType(new Date("2026-12-31T14:59:00"))).toBe("점심");
    expect(defaultMealType(new Date("2026-12-31T15:30:00"))).toBe("간식");
    expect(defaultMealType(new Date("2026-12-31T18:00:00"))).toBe("저녁");
    expect(defaultMealType(new Date("2026-12-31T21:59:00"))).toBe("저녁");
    expect(defaultMealType(new Date("2026-12-31T23:10:00"))).toBe("간식");
    expect(defaultMealType(new Date("2026-12-31T03:00:00"))).toBe("간식");
  });

  it("sums meal totals, daily totals and groups by mealType in canonical order", () => {
    const dinner = makeMeal({
      time: "19:00",
      mealType: "저녁",
      items: [{ name: "연어덮밥", amount: "1그릇", kcal: 640, protein: 34.5 }],
    });
    const breakfast = makeMeal({
      time: "08:00",
      mealType: "아침",
      items: [{ name: "그릭요거트", amount: "1컵", kcal: 180, protein: 15.2 }],
    });
    const deleted = makeMeal({
      time: "13:00",
      mealType: "점심",
      deletedAt: new Date().toISOString(),
    });
    const otherDay = makeMeal({ date: "2026-12-30", mealType: "점심" });

    expect(mealTotals(dinner.items)).toEqual({
      kcal: 640,
      protein: 34.5,
      carbs: 0,
      fat: 0,
    });
    expect(
      dayMealTotals([dinner, breakfast, deleted, otherDay], "2026-12-31"),
    ).toEqual({
      kcal: 820,
      protein: 49.7,
      carbs: 0,
      fat: 0,
      count: 2,
    });

    const groups = groupMealsByType(
      [dinner, breakfast, deleted, otherDay],
      "2026-12-31",
    );
    expect(groups.map((g) => g.mealType)).toEqual(["아침", "저녁"]);
    expect(groups[0].totals.kcal).toBe(180);
    expect(groups[1].totals.protein).toBe(34.5);
  });

  it("deduplicates recent menu items newest-first while preserving distinct amounts", () => {
    const older = makeMeal({
      date: "2026-12-29",
      time: "12:00",
      items: [
        { name: "현미밥", amount: "1공기", kcal: 280, protein: 5 },
        { name: "현미밥", amount: "반 공기", kcal: 150, protein: 3 },
      ],
    });
    const newer = makeMeal({
      date: "2026-12-31",
      time: "12:30",
      items: [
        { name: " 현미밥 ", amount: "1공기", kcal: 310, protein: 6.5 },
        { name: "계란", amount: "2개", kcal: 140, protein: 12 },
      ],
    });
    const deleted = makeMeal({
      date: "2026-12-31",
      time: "20:00",
      deletedAt: new Date().toISOString(),
      items: [{ name: "삭제음식", amount: "1개", kcal: 999, protein: 99 }],
    });

    const recent = recentMenuItems([older, newer, deleted]);
    expect(recent.map((i) => `${i.name}:${i.amount}:${i.kcal}`)).toEqual([
      "현미밥:1공기:310",
      "계란:2개:140",
      "현미밥:반 공기:150",
    ]);
  });

  it("parses optional meal goals and hides unset/zero values", () => {
    expect(parseMealGoal("")).toBeNull();
    expect(parseMealGoal("   ")).toBeNull();
    expect(parseMealGoal("0")).toBeNull();
    expect(parseMealGoal("-10")).toBeNull();
    expect(parseMealGoal("2000")).toBe(2000);
    expect(parseMealGoal("125.5")).toBe(125.5);
  });

  it("computes 7-day and 30-day trends ignoring soft-deleted entries", () => {
    const meals = [
      makeMeal({
        date: "2026-12-31",
        items: [{ name: "A", amount: "", kcal: 1800, protein: 100 }],
      }),
      makeMeal({
        date: "2026-12-26",
        items: [{ name: "B", amount: "", kcal: 1400, protein: 80 }],
      }),
      makeMeal({
        date: "2026-12-10",
        items: [{ name: "C", amount: "", kcal: 2000, protein: 90 }],
      }),
      makeMeal({
        date: "2026-12-30",
        deletedAt: new Date().toISOString(),
        items: [{ name: "D", amount: "", kcal: 5000, protein: 500 }],
      }),
    ];

    const t7 = mealTrend(meals, "2026-12-31", 7);
    expect(t7.points).toHaveLength(7);
    expect(t7.points[0].date).toBe("2026-12-25");
    expect(t7.points[6].date).toBe("2026-12-31");
    expect(t7.recordedDays).toBe(2);
    expect(t7.avgKcal).toBe(1600);
    expect(t7.avgProtein).toBe(90);

    const t30 = mealTrend(meals, "2026-12-31", 30);
    expect(t30.points).toHaveLength(30);
    expect(t30.recordedDays).toBe(3);
    expect(t30.avgKcal).toBe(1733);
    expect(t30.avgProtein).toBe(90);
  });

  it("formats the home one-line summary with approximate label", () => {
    expect(formatHomeMealLine([], "2026-12-31")).toEqual({
      text: "오늘 식단 · 아직 기록이 없어요",
      action: "기록하기 →",
      hasMeals: false,
    });
    const line = formatHomeMealLine([makeMeal()], "2026-12-31");
    expect(line.hasMeals).toBe(true);
    expect(line.text).toContain("520 kcal");
    expect(line.text).toContain("단백질 46g");
    expect(line.text).toContain("어림값");
  });

  it("tracks midnight rollover for today view and new drafts while preserving custom dates", () => {
    expect(resolveSelectedDate(null, "2027-01-01")).toBe("2027-01-01");
    expect(resolveSelectedDate("2026-12-30", "2027-01-01")).toBe("2026-12-30");
    expect(nextCustomDate("2027-01-01", "2027-01-01")).toBeNull();
    expect(nextCustomDate("2026-12-30", "2027-01-01")).toBe("2026-12-30");

    expect(
      newMealDraftDefaults(null, new Date("2027-01-01T12:30:00")),
    ).toEqual({
      date: "2027-01-01",
      time: "12:30",
      mealType: "점심",
    });
    expect(
      newMealDraftDefaults("2026-12-30", new Date("2027-01-01T18:15:00")),
    ).toEqual({
      date: "2026-12-30",
      time: "18:15",
      mealType: "저녁",
    });
    expect(msUntilNextMidnight(new Date("2026-12-31T23:59:00"))).toBe(60050);
  });
});

describe("cardio calories linkage (optional gymSets.calories)", () => {
  const sessionToday: Session = {
    ...base(),
    date: "2026-12-31",
    startedAt: "2026-12-31T08:00:00Z",
    endedAt: "2026-12-31T08:30:00Z",
    memo: "",
  };
  const sessionYesterday: Session = {
    ...base(),
    date: "2026-12-30",
    startedAt: "2026-12-30T08:00:00Z",
    endedAt: "2026-12-30T08:30:00Z",
    memo: "",
  };
  const makeSet = (
    overrides: Partial<GymSetWithCalories> = {},
  ): GymSetWithCalories => ({
    ...base(),
    sessionId: sessionToday.id,
    exerciseId: "cardio-1",
    order: 0,
    weightKg: 0,
    reps: 0,
    done: true,
    durationMin: 30,
    distanceKm: 4.2,
    ...overrides,
  });

  it("returns null (hidden) when gymSets have no calories field or only unfinished sets", () => {
    expect(todayCardioCalories([], [], "2026-12-31")).toBeNull();
    expect(
      todayCardioCalories([sessionToday], [makeSet()], "2026-12-31"),
    ).toBeNull();
    expect(
      todayCardioCalories(
        [sessionToday],
        [makeSet({ done: false, calories: 280 })],
        "2026-12-31",
      ),
    ).toBeNull();
  });

  it("sums only completed sets on the target date that have calories", () => {
    const sets: GymSetWithCalories[] = [
      makeSet({ done: true, calories: 280 }),
      makeSet({ done: true, calories: 120 }),
      makeSet({ done: false, calories: 500 }),
      makeSet({
        done: true,
        deletedAt: new Date().toISOString(),
        calories: 90,
      }),
      makeSet({ sessionId: sessionYesterday.id, done: true, calories: 400 }),
    ];
    expect(
      todayCardioCalories([sessionToday, sessionYesterday], sets, "2026-12-31"),
    ).toBe(400);
  });

  it("shows explicit 0 when a completed set explicitly stored calories: 0", () => {
    expect(
      todayCardioCalories(
        [sessionToday],
        [makeSet({ done: true, calories: 0 })],
        "2026-12-31",
      ),
    ).toBe(0);
  });
});

describe("Dexie DB v5 upgrade and legacy database preservation", () => {
  it("upgrades an actual v3 IndexedDB without meals store to v5 and preserves existing records", async () => {
    const name = `test-v3-${crypto.randomUUID()}`;
    const v3 = new Dexie(name);
    v3.version(3).stores(legacyV3Stores);
    const ex = {
      ...base(),
      name: "벤치프레스",
      bodyPart: "가슴",
      kind: "strength" as const,
      restSec: 90,
    };
    const piece = {
      ...base(),
      title: "녹턴",
      composer: "쇼팽",
      status: "연습 중",
      targetBpm: 72,
    };
    await v3.table("exercises").add(ex);
    await v3.table("pianoPieces").add(piece);
    await v3.table("settings").add({ ...base(), key: "unit", value: "kg" });
    v3.close();

    const upgraded = openTestDb(name);
    await upgraded.open();
    expect(upgraded.verno).toBe(5);
    expect(upgraded.tables.map((t) => t.name)).toContain("meals");
    expect(await upgraded.records("exercises").get(ex.id)).toEqual(ex);
    expect(await upgraded.records("pianoPieces").get(piece.id)).toEqual(piece);

    const meal = makeMeal();
    await upgraded.records("meals").add(meal);
    expect(await upgraded.records("meals").get(meal.id)).toEqual(meal);
  });

  it("upgrades an actual v1 IndexedDB without golfProblems or meals directly to v5", async () => {
    const name = `test-v1-${crypto.randomUUID()}`;
    const v1 = new Dexie(name);
    const v1Stores: Record<string, string> = {
      ...legacyV3Stores,
      golfRounds: "id,deletedAt",
      deviceButtons: "id,deletedAt",
    };
    delete v1Stores.golfProblems;
    delete v1Stores.golfSolutions;
    delete v1Stores.golfPracticeItems;
    v1.version(1).stores(v1Stores);
    const stamp = "2026-12-20T09:00:00.000Z";
    const id = crypto.randomUUID();
    await v1.table("exercises").add({
      id,
      createdAt: stamp,
      name: "스쿼트",
      bodyPart: "하체",
      kind: "strength",
    });
    await v1.table("golfRounds").add({ ...base(), totalScore: 88 });
    await v1.table("deviceButtons").add({ ...base(), label: "TV" });
    v1.close();

    const upgraded = openTestDb(name);
    await upgraded.open();
    expect(upgraded.verno).toBe(5);
    expect(upgraded.tables.map((t) => t.name)).toContain("meals");
    expect(upgraded.tables.map((t) => t.name)).not.toContain("golfRounds");
    expect(upgraded.tables.map((t) => t.name)).not.toContain("deviceButtons");
    expect(await upgraded.records("exercises").get(id)).toMatchObject({
      name: "스쿼트",
      restSec: 90,
      deletedAt: null,
      updatedAt: stamp,
    });
  });

  it("upgrades an actual v2 IndexedDB without meals directly to v5", async () => {
    const name = `test-v2-${crypto.randomUUID()}`;
    const v2 = new Dexie(name);
    v2.version(2).stores({ ...legacyV3Stores, deviceButtons: "id,deletedAt" });
    const session: Session = {
      ...base(),
      date: "2026-12-21",
      startedAt: "2026-12-21T08:00:00.000Z",
      endedAt: "2026-12-21T09:00:00.000Z",
      memo: "v2 기록",
    };
    await v2.table("gymSessions").add(session);
    await v2
      .table("settings")
      .add({ ...base(), key: "favoriteDeviceIds", value: '["1"]' });
    v2.close();

    const upgraded = openTestDb(name);
    await upgraded.open();
    expect(upgraded.verno).toBe(5);
    expect(await upgraded.records("gymSessions").get(session.id)).toEqual(
      session,
    );
    expect(
      await upgraded
        .records("settings")
        .where("key")
        .equals("favoriteDeviceIds")
        .count(),
    ).toBe(0);
    expect(await upgraded.records("meals").count()).toBe(0);
  });

  it("supports CRUD of meals including adding, editing and deleting food items", async () => {
    const d = openTestDb();
    const created = makeMeal();
    await d.records("meals").put(created);

    const addedItem: MealItem = {
      name: "김치",
      amount: "1접시",
      kcal: 30,
      protein: 1.5,
      carbs: 5,
      fat: 0.5,
    };
    const edited: Meal = {
      ...created,
      mealType: "저녁",
      items: [created.items[0], addedItem],
      memo: "항목 수정",
      updatedAt: new Date().toISOString(),
    };
    await d.records("meals").put(edited);
    const loaded = await d.records("meals").get(created.id);
    expect(loaded?.mealType).toBe("저녁");
    expect(loaded?.items).toHaveLength(2);
    expect(loaded?.items[1].name).toBe("김치");

    await d
      .records("meals")
      .put({ ...edited, deletedAt: new Date().toISOString() });
    expect(
      (await d.records("meals").get(created.id))?.deletedAt,
    ).not.toBeNull();
  });
});

describe("meals backup and legacy JSON restoration", () => {
  it.each([1, 2, 3])(
    "restores legacy v%i backup JSON without meals table while preserving existing records",
    async (version) => {
      const d = openTestDb();
      const ex = {
        ...base(),
        name: "러닝",
        bodyPart: "유산소",
        kind: "cardio" as const,
        restSec: 90,
      };
      const legacyJson = JSON.stringify({
        app: "mylife",
        schemaVersion: version,
        exportedAt: "2026-12-28T10:00:00.000Z",
        tables: {
          exercises: [ex],
          gymSessions: [],
          gymSets: [],
          golfPractices: [],
          golfProblems: [],
          golfSolutions: [],
          golfPracticeItems: [],
          pianoPieces: [],
          pianoPractices: [],
          settings: [{ ...base(), key: "unit", value: "kg" }],
        },
      });

      const parsed = parseBackup(legacyJson);
      expect(parsed.schemaVersion).toBe(5);
      expect(parsed.tables.meals).toEqual([]);

      await importBackup(legacyJson, d);
      expect(await d.records("exercises").toArray()).toEqual([ex]);
      expect(await d.records("meals").toArray()).toEqual([]);
    },
  );

  it("round-trips meals and optional gymSets.calories in v5 backup", async () => {
    const d = openTestDb();
    const ex = {
      ...base(),
      name: "러닝",
      bodyPart: "유산소",
      kind: "cardio" as const,
      restSec: 90,
    };
    const session: Session = {
      ...base(),
      date: "2026-12-31",
      startedAt: "2026-12-31T08:00:00.000Z",
      endedAt: "2026-12-31T08:30:00.000Z",
      memo: "",
    };
    const cardioSet: GymSetWithCalories = {
      ...base(),
      sessionId: session.id,
      exerciseId: ex.id,
      order: 0,
      weightKg: 0,
      reps: 0,
      done: true,
      durationMin: 30,
      distanceKm: 4.2,
      calories: 280,
    };
    const meal = makeMeal({ memo: "밥 반 공기만 먹음" });
    await d.records("exercises").add(ex);
    await d.records("gymSessions").add(session);
    await d.records("gymSets").add(cardioSet);
    await d.records("meals").add(meal);
    await d
      .records("settings")
      .add({ ...base(), key: "mealGoalKcal", value: "2000" });

    const exported = await exportBackup(d);
    expect(exported.schemaVersion).toBe(5);
    expect(exported.tables.meals).toEqual([meal]);

    const restoredDb = openTestDb();
    await importBackup(JSON.stringify(exported), restoredDb);
    const reExported = await exportBackup(restoredDb);
    expect(reExported.tables).toEqual(exported.tables);
    expect(
      todayCardioCalories(
        await restoredDb.records("gymSessions").toArray(),
        (await restoredDb.records("gymSets").toArray()) as GymSetWithCalories[],
        "2026-12-31",
      ),
    ).toBe(280);
  });

  it("rejects malformed meals rows and v5 backups missing meals table", async () => {
    const d = openTestDb();
    const valid = await exportBackup(d);

    const missingMeals = structuredClone(valid) as unknown as {
      tables: Record<string, unknown>;
    };
    delete missingMeals.tables.meals;
    expect(() => parseBackup(JSON.stringify(missingMeals))).toThrow(
      /meals 테이블이 없습니다/,
    );

    const badMealType = structuredClone(valid);
    badMealType.tables.meals.push(
      makeMeal({ mealType: "야식" as Meal["mealType"] }),
    );
    expect(() => parseBackup(JSON.stringify(badMealType))).toThrow(/mealType/);

    const badTime = structuredClone(valid);
    badTime.tables.meals.push(makeMeal({ time: "25:99" }));
    expect(() => parseBackup(JSON.stringify(badTime))).toThrow(/시간 형식/);

    const badItem = structuredClone(valid);
    badItem.tables.meals.push(
      makeMeal({ items: [{ name: "밥", amount: "1", kcal: -5, protein: 2 }] }),
    );
    expect(() => parseBackup(JSON.stringify(badItem))).toThrow(/음식 항목/);
  });

  it("rejects empty items, whitespace-only food names, and negative kcal before modifying existing data", async () => {
    const d = openTestDb();
    const existingMeal = makeMeal({ memo: "기존 식단" });
    await d.records("meals").add(existingMeal);
    const before = await exportBackup(d);

    const emptyItems = structuredClone(before);
    emptyItems.tables.meals.push(makeMeal({ items: [] }));
    expect(() => parseBackup(JSON.stringify(emptyItems))).toThrow(/음식 목록/);
    await expect(importBackup(JSON.stringify(emptyItems), d)).rejects.toThrow(
      /음식 목록/,
    );
    expect((await exportBackup(d)).tables).toEqual(before.tables);

    for (const blankName of ["", "   ", "\t\n"]) {
      const blankFood = structuredClone(before);
      blankFood.tables.meals.push(
        makeMeal({
          items: [{ name: blankName, amount: "1개", kcal: 100, protein: 5 }],
        }),
      );
      expect(() => parseBackup(JSON.stringify(blankFood))).toThrow(/음식 항목/);
      await expect(importBackup(JSON.stringify(blankFood), d)).rejects.toThrow(
        /음식 항목/,
      );
      expect((await exportBackup(d)).tables).toEqual(before.tables);
    }

    const negativeDecimal = structuredClone(before);
    negativeDecimal.tables.meals.push(
      makeMeal({
        items: [{ name: "사과", amount: "1개", kcal: -0.5, protein: 0 }],
      }),
    );
    expect(() => parseBackup(JSON.stringify(negativeDecimal))).toThrow(
      /음식 항목/,
    );
    await expect(
      importBackup(JSON.stringify(negativeDecimal), d),
    ).rejects.toThrow(/음식 항목/);
    expect((await exportBackup(d)).tables).toEqual(before.tables);
  });

  it("truncates fractional kcal to integer when restoring backup", async () => {
    const d = openTestDb();
    const empty = await exportBackup(d);
    const meal = makeMeal({
      items: [
        { name: "오트밀", amount: "1그릇", kcal: 280.5, protein: 10.5 },
        { name: "바나나", amount: "1개", kcal: 105.9, protein: 1.3 },
        { name: "아메리카노", amount: "1잔", kcal: 0.8, protein: 0 },
      ],
    });
    const backup = structuredClone(empty);
    backup.tables.meals.push(meal);

    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed.tables.meals[0].items.map((item) => item.kcal)).toEqual([
      280, 105, 0,
    ]);

    await importBackup(JSON.stringify(backup), d);
    const restored = await d.records("meals").get(meal.id);
    expect(restored?.items.map((item) => item.kcal)).toEqual([280, 105, 0]);
    expect(restored?.items[0].protein).toBe(10.5);
  });
});
