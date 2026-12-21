import {
  localDate,
  type Practice,
  type GolfPractice,
  type Session,
} from "./data";
export function oneRM(weight: number, reps: number) {
  return weight > 0 &&
    reps > 0 &&
    Number.isFinite(weight) &&
    Number.isFinite(reps)
    ? weight * (1 + reps / 30)
    : 0;
}
export function weekKey(date: string, start = 1) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() - start + 7) % 7));
  return localDate(d);
}
export function weekly<T extends { date: string; deletedAt: string | null }>(
  rows: T[],
  amount: (r: T) => number,
  start = 1,
) {
  const result: Record<string, number> = {};
  for (const row of rows)
    if (!row.deletedAt) {
      const key = weekKey(row.date, start);
      result[key] = (result[key] ?? 0) + amount(row);
    }
  return result;
}
export function summary(
  sessions: Session[],
  golf: GolfPractice[],
  piano: Practice[],
  date: string,
  start = 1,
) {
  const key = weekKey(date, start);
  return {
    workouts:
      (weekly(sessions, () => 1, start)[key] ?? 0) +
      (weekly(golf, () => 1, start)[key] ?? 0),
    piano: weekly(piano, (r) => r.minutes, start)[key] ?? 0,
    activeToday: [...sessions, ...golf].some(
      (r) => !r.deletedAt && r.date === date,
    ),
  };
}
export function streak(rows: Practice[], date: string) {
  const dates = new Set(
    rows.filter((r) => !r.deletedAt && r.minutes > 0).map((r) => r.date),
  );
  const d = new Date(`${date}T12:00:00`);
  if (!dates.has(localDate(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (dates.has(localDate(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
export function shortcutUrl(name: string, url: string) {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&x-success=${encodeURIComponent(url)}`;
}
