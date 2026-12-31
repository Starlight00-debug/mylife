import type { GymSet } from "./data";

// Design 3.8. durationMin/distanceKm are required numbers, so 0 there means
// "not entered". The optional fields are simply absent when left blank.

// km from speed (km/h) and minutes, two decimals; 0 until both exist.
export const autoDistance = (speedKmh?: number, durationMin?: number) =>
  speedKmh && durationMin
    ? // toPrecision drops float noise so 16.499999999999996 rounds up.
      Math.round(
        Number(((speedKmh * durationMin * 100) / 60).toPrecision(12)),
      ) / 100
    : 0;

// A reopened distance that differs from the calculation was typed by hand.
export const isManualDistance = (row: GymSet) =>
  row.distanceKm > 0 &&
  row.distanceKm !== autoDistance(row.speedKmh, row.durationMin);

export function editCardio(
  row: GymSet,
  patch: Partial<GymSet>,
  manual: boolean,
): GymSet {
  const next = { ...row, ...patch };
  if (!manual && ("speedKmh" in patch || "durationMin" in patch))
    next.distanceKm = autoDistance(next.speedKmh, next.durationMin);
  return next;
}

// Fills a blank automatic distance, e.g. after the field was cleared.
export const fillDistance = (row: GymSet, manual: boolean): GymSet =>
  manual || row.distanceKm
    ? row
    : { ...row, distanceKm: autoDistance(row.speedKmh, row.durationMin) };

// "Load previous": incline, speed and time only; distance is derived again.
export function reuseCardio(row: GymSet): GymSet {
  const next = {
    ...row,
    distanceKm: autoDistance(row.speedKmh, row.durationMin),
  };
  delete next.calories;
  return next;
}

export const completedCardioNeedsValue = (row: GymSet) =>
  row.done && !row.durationMin && !row.distanceKm && !row.calories;

export function cardioDescription(row: GymSet) {
  return [
    row.durationMin ? `${row.durationMin}분` : "",
    row.distanceKm ? `${row.distanceKm}km` : "",
    row.calories !== undefined ? `${row.calories}kcal` : "",
    row.inclinePct !== undefined ? `경사 ${row.inclinePct}%` : "",
    row.speedKmh !== undefined ? `${row.speedKmh}km/h` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export const cardioMetrics = {
  distanceKm: "거리 (km)",
  durationMin: "시간 (분)",
  calories: "칼로리 (kcal)",
} as const;
export type CardioMetric = keyof typeof cardioMetrics;

// Sum of completed lines only; float noise is rounded to two decimals.
export const cardioTotal = (rows: GymSet[], metric: CardioMetric) =>
  Math.round(
    rows.filter((r) => r.done).reduce((n, r) => n + (r[metric] ?? 0), 0) * 100,
  ) / 100;

export const cardioTotalDescription = (rows: GymSet[]) =>
  [
    [cardioTotal(rows, "durationMin"), "분"],
    [cardioTotal(rows, "distanceKm"), "km"],
    [cardioTotal(rows, "calories"), "kcal"],
  ]
    .filter(([value]) => value)
    .map(([value, unit]) => `${value}${unit}`)
    .join(" · ");
