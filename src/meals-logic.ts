import {
  localDate,
  type GymSet,
  type Meal,
  type MealItem,
  type MealType,
  type Session,
} from "./data";

export const MEAL_TYPES: readonly MealType[] = ["아침", "점심", "저녁", "간식"];

export type GymSetWithCalories = GymSet & { calories?: number };

export interface NutritionTotals {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface MealGroup {
  mealType: MealType;
  meals: Meal[];
  totals: NutritionTotals;
}

export interface MealTrendPoint {
  date: string;
  label: string;
  kcal: number;
  protein: number;
  hasRecords: boolean;
}

export interface MealTrendSummary {
  days: 7 | 30;
  points: MealTrendPoint[];
  recordedDays: number;
  avgKcal: number;
  avgProtein: number;
  totalKcal: number;
  totalProtein: number;
}

export const roundKcal = (n: number) =>
  Number.isFinite(n) && n > 0 ? Math.round(n) : 0;

export const roundMacro = (n: number) =>
  Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : 0;

export function formatNumber(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return rounded.toLocaleString("ko-KR", { maximumFractionDigits: 1 });
}

export function localTime(date: Date = new Date()): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function resolveSelectedDate(
  customDate: string | null,
  currentToday: string,
): string {
  return customDate ?? currentToday;
}

export function nextCustomDate(
  chosenDate: string,
  currentToday: string,
): string | null {
  return chosenDate === currentToday ? null : chosenDate;
}

export function newMealDraftDefaults(
  customDate: string | null,
  now: Date = new Date(),
): { date: string; time: string; mealType: MealType } {
  const currentToday = localDate(now);
  return {
    date: resolveSelectedDate(customDate, currentToday),
    time: localTime(now),
    mealType: defaultMealType(now),
  };
}

export function msUntilNextMidnight(now: Date = new Date()): number {
  const next = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    50,
  );
  return Math.max(1000, next.getTime() - now.getTime());
}

export function defaultMealType(date: Date = new Date()): MealType {
  const minutes = date.getHours() * 60 + date.getMinutes();
  if (minutes >= 5 * 60 && minutes < 10 * 60 + 30) return "아침";
  if (minutes >= 10 * 60 + 30 && minutes < 15 * 60) return "점심";
  if (minutes >= 17 * 60 && minutes < 22 * 60) return "저녁";
  return "간식";
}

export function emptyMealItem(): MealItem {
  return {
    name: "",
    amount: "",
    kcal: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
  };
}

export function mealTotals(items: readonly MealItem[]): NutritionTotals {
  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  for (const item of items) {
    kcal += Number.isFinite(item.kcal) && item.kcal > 0 ? item.kcal : 0;
    protein +=
      Number.isFinite(item.protein) && item.protein > 0 ? item.protein : 0;
    carbs +=
      typeof item.carbs === "number" &&
      Number.isFinite(item.carbs) &&
      item.carbs > 0
        ? item.carbs
        : 0;
    fat +=
      typeof item.fat === "number" && Number.isFinite(item.fat) && item.fat > 0
        ? item.fat
        : 0;
  }
  return {
    kcal: roundKcal(kcal),
    protein: roundMacro(protein),
    carbs: roundMacro(carbs),
    fat: roundMacro(fat),
  };
}

export function dayMealTotals(
  meals: readonly Meal[],
  date: string,
): NutritionTotals & { count: number } {
  const active = meals.filter((m) => !m.deletedAt && m.date === date);
  const items = active.flatMap((m) => m.items);
  return {
    ...mealTotals(items),
    count: active.length,
  };
}

export function groupMealsByType(
  meals: readonly Meal[],
  date: string,
): MealGroup[] {
  const active = meals.filter((m) => !m.deletedAt && m.date === date);
  return MEAL_TYPES.map((mealType) => {
    const entries = active
      .filter((m) => m.mealType === mealType)
      .sort(
        (a, b) =>
          a.time.localeCompare(b.time) ||
          a.createdAt.localeCompare(b.createdAt),
      );
    return {
      mealType,
      meals: entries,
      totals: mealTotals(entries.flatMap((m) => m.items)),
    };
  }).filter((g) => g.meals.length > 0);
}

export function recentMenuItems(
  meals: readonly Meal[],
  limit = 12,
): MealItem[] {
  const sorted = meals
    .filter((m) => !m.deletedAt)
    .slice()
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.time.localeCompare(a.time) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
  const seen = new Set<string>();
  const result: MealItem[] = [];
  for (const meal of sorted) {
    for (const item of meal.items) {
      const name = item.name.trim();
      if (!name) continue;
      const amount = item.amount.trim();
      const key = `${name.toLowerCase()}::${amount.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        name,
        amount,
        kcal: roundKcal(item.kcal),
        protein: roundMacro(item.protein),
        carbs: roundMacro(item.carbs ?? 0),
        fat: roundMacro(item.fat ?? 0),
      });
      if (result.length >= limit) return result;
    }
  }
  return result;
}

export function todayCardioCalories(
  sessions: readonly Session[],
  sets: readonly GymSetWithCalories[],
  date: string,
): number | null {
  const sessionIds = new Set(
    sessions.filter((s) => !s.deletedAt && s.date === date).map((s) => s.id),
  );
  if (sessionIds.size === 0) return null;
  let hasCalories = false;
  let sum = 0;
  for (const set of sets) {
    if (set.deletedAt || !set.done || !sessionIds.has(set.sessionId)) continue;
    if (
      typeof set.calories === "number" &&
      Number.isFinite(set.calories) &&
      set.calories >= 0
    ) {
      hasCalories = true;
      sum += set.calories;
    }
  }
  return hasCalories ? Math.round(sum) : null;
}

export function parseMealGoal(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 10) / 10;
}

export function shiftDate(date: string, deltaDays: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return localDate(d);
}

export function mealTrend(
  meals: readonly Meal[],
  endDate: string,
  days: 7 | 30,
): MealTrendSummary {
  const byDate = new Map<string, NutritionTotals>();
  for (const meal of meals) {
    if (meal.deletedAt) continue;
    const prev = byDate.get(meal.date) ?? {
      kcal: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
    };
    const t = mealTotals(meal.items);
    byDate.set(meal.date, {
      kcal: prev.kcal + t.kcal,
      protein: roundMacro(prev.protein + t.protein),
      carbs: roundMacro(prev.carbs + t.carbs),
      fat: roundMacro(prev.fat + t.fat),
    });
  }
  const points: MealTrendPoint[] = [];
  let recordedDays = 0;
  let totalKcal = 0;
  let totalProtein = 0;
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = shiftDate(endDate, -offset);
    const entry = byDate.get(date);
    const hasRecords = entry !== undefined;
    const kcal = entry ? roundKcal(entry.kcal) : 0;
    const protein = entry ? roundMacro(entry.protein) : 0;
    if (hasRecords) {
      recordedDays++;
      totalKcal += kcal;
      totalProtein += protein;
    }
    points.push({
      date,
      label: `${date.slice(5, 7)}/${date.slice(8, 10)}`,
      kcal,
      protein,
      hasRecords,
    });
  }
  return {
    days,
    points,
    recordedDays,
    avgKcal: recordedDays ? Math.round(totalKcal / recordedDays) : 0,
    avgProtein: recordedDays
      ? Math.round((totalProtein / recordedDays) * 10) / 10
      : 0,
    totalKcal,
    totalProtein: roundMacro(totalProtein),
  };
}

export function formatHomeMealLine(
  meals: readonly Meal[],
  date: string,
): { text: string; action: string; hasMeals: boolean } {
  const totals = dayMealTotals(meals, date);
  if (totals.count === 0) {
    return {
      text: "오늘 식단 · 아직 기록이 없어요",
      action: "기록하기 →",
      hasMeals: false,
    };
  }
  return {
    text: `오늘 식단 · ${formatNumber(totals.kcal)} kcal · 단백질 ${formatNumber(totals.protein)}g (어림값)`,
    action: "보기 →",
    hasMeals: true,
  };
}

const isNonNegativeNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

export function validateMealRow(row: Record<string, unknown>): void {
  if (
    typeof row.time !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.time)
  )
    throw new Error("meals: 시간 형식이 올바르지 않습니다.");
  if (row.photoId != null && typeof row.photoId !== "string")
    throw new Error("meals: photoId 값이 올바르지 않습니다.");
  // Older backups may point at photos that are no longer kept.
  row.photoId = null;
  if (!Array.isArray(row.items) || row.items.length === 0)
    throw new Error("meals: 음식 목록이 올바르지 않습니다.");
  for (const item of row.items as Record<string, unknown>[]) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.name !== "string" ||
      item.name.trim().length === 0 ||
      typeof item.amount !== "string" ||
      !isNonNegativeNumber(item.kcal) ||
      !isNonNegativeNumber(item.protein) ||
      (item.carbs !== undefined && !isNonNegativeNumber(item.carbs)) ||
      (item.fat !== undefined && !isNonNegativeNumber(item.fat)) ||
      (item.confidence !== undefined && typeof item.confidence !== "string")
    )
      throw new Error("meals: 음식 항목 값이 올바르지 않습니다.");
    item.kcal = Math.trunc(item.kcal) || 0;
  }
}
