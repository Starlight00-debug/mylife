import type { Exercise, GymSet, Session } from "./data";
import { cardioDescription } from "./cardio";

export const bodyParts = ["가슴", "등", "하체", "어깨", "팔", "코어", "유산소"];
export const sameExerciseName = (a: string, b: string) => a.trim() === b.trim();
export const partLabel = (part: string) => part.trim() || "기타";
export function groupByPart<T>(rows: T[], part: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = partLabel(part(row));
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const rank = (key: string) => {
    const i = bodyParts.indexOf(key);
    return i < 0 ? bodyParts.length : i;
  };
  return [...groups].sort(([a], [b]) => rank(a) - rank(b));
}
export function sortedSessions(rows: Session[], localToday: string) {
  return rows
    .filter((s) => !s.deletedAt)
    .toSorted(
      (a, b) =>
        Number(b.date === localToday) - Number(a.date === localToday) ||
        b.date.localeCompare(a.date) ||
        (b.startedAt || b.createdAt).localeCompare(
          a.startedAt || a.createdAt,
        ) ||
        b.createdAt.localeCompare(a.createdAt) ||
        b.id.localeCompare(a.id),
    );
}
export function sessionExercises(sets: GymSet[], exercises: Exercise[]) {
  const ids = [...new Set(sets.map((s) => s.exerciseId))];
  return groupByPart(
    ids.map((id) => ({
      id,
      exercise: exercises.find((e) => e.id === id),
      sets: sets
        .filter((s) => s.exerciseId === id)
        .toSorted((a, b) => a.order - b.order),
    })),
    (row) => row.exercise?.bodyPart ?? "",
  );
}
export function setDescription(
  row: GymSet,
  kind: Exercise["kind"],
  factor: number,
  unit: string,
) {
  const value =
    kind === "cardio"
      ? cardioDescription(row) || "입력한 값 없음"
      : `${Number((row.weightKg * factor).toFixed(2))}${unit} × ${row.reps}회`;
  return `${value}${row.done ? "" : " · 미완료"}`;
}
export function todayWorkout(
  gym: { date: string; deletedAt: string | null }[],
  golf: { date: string; deletedAt: string | null }[],
  date: string,
) {
  const has = (rows: typeof gym) =>
    rows.some((s) => !s.deletedAt && s.date === date);
  return has(gym) ? "오늘 헬스" : has(golf) ? "오늘 골프" : "";
}
