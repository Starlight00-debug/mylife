import Dexie, { type Table } from "dexie";
import type { LangCard } from "./language-cards";
import { useEffect, useState } from "react";
export interface Base {
  id: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}
export interface Exercise extends Base {
  name: string;
  bodyPart: string;
  kind: "strength" | "cardio";
  restSec: number;
}
export interface Session extends Base {
  date: string;
  startedAt: string;
  endedAt: string;
  memo: string;
}
export interface GymSet extends Base {
  sessionId: string;
  exerciseId: string;
  order: number;
  weightKg: number;
  reps: number;
  done: boolean;
  durationMin: number;
  distanceKm: number;
  // Optional cardio inputs; absent on strength sets and older records.
  inclinePct?: number;
  speedKmh?: number;
  calories?: number;
}
export interface GolfPractice extends Base {
  date: string;
  place: string;
  minutes: number;
  balls: { club: string; count: number }[];
  memo: string;
}
export interface GolfProblem extends Base {
  title: string;
  category: string;
  symptom: string;
  status: "open" | "solved" | "hold";
  openedAt: string;
  solvedAt: string | null;
}
export interface GolfSolution extends Base {
  problemId: string;
  content: string;
  source: string;
  effect: "good" | "unknown" | "bad";
}
export interface GolfItem extends Base {
  practiceId: string;
  problemId: string;
  solutionId: string;
  result: "better" | "same" | "worse";
  memo: string;
}
export interface Piece extends Base {
  title: string;
  composer: string;
  status: string;
  targetBpm: number;
}
export interface Practice extends Base {
  date: string;
  pieceIds: string[];
  minutes: number;
  bpm: number;
  focus: string;
  rating: number;
  memo: string;
}
export type MealType = "아침" | "점심" | "저녁" | "간식";
export interface MealItem {
  name: string;
  amount: string;
  kcal: number;
  protein: number;
  carbs?: number;
  fat?: number;
  confidence?: string;
}
export interface Meal extends Base {
  date: string;
  time: string;
  mealType: MealType;
  items: MealItem[];
  memo: string;
  source: "photo" | "manual";
  photoId: string | null;
}
export interface Setting extends Base {
  key: string;
  value: string;
}
export interface LocalSecret {
  key: string;
  value: string;
}
export interface MealPhoto {
  id: string;
  blob: Blob;
  createdAt: number;
}
export interface Records {
  langCards: LangCard;
  exercises: Exercise;
  gymSessions: Session;
  gymSets: GymSet;
  golfPractices: GolfPractice;
  golfProblems: GolfProblem;
  golfSolutions: GolfSolution;
  golfPracticeItems: GolfItem;
  pianoPieces: Piece;
  pianoPractices: Practice;
  meals: Meal;
  settings: Setting;
}
const names = [
  "exercises",
  "gymSessions",
  "gymSets",
  "golfPractices",
  "golfProblems",
  "golfSolutions",
  "golfPracticeItems",
  "pianoPieces",
  "pianoPractices",
  "settings",
] as const;
const currentNames = [...names, "meals", "langCards"] as const;
export { currentNames as names };
export type Name = (typeof currentNames)[number];
export const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today = () => localDate(new Date());
export function base(): Base {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}
export const schema = Object.fromEntries(
  names.map((n) => [n, n === "settings" ? "id,&key" : "id,deletedAt"]),
);
// Retain released schema definitions so existing installations upgrade safely.
const legacySchema = { ...schema, deviceButtons: "id,deletedAt" };
export class MyLifeDB extends Dexie {
  constructor(name = "mylife") {
    super(name);
    this.version(1).stores({ ...legacySchema, golfRounds: "id,deletedAt" });
    this.version(2)
      .stores({ ...legacySchema, golfRounds: null })
      .upgrade(async (tx) => {
        for (const name of [...names, "deviceButtons"])
          await tx
            .table(name)
            .toCollection()
            .modify((r) => {
              r.deletedAt ??= null;
              r.updatedAt ??= r.createdAt;
              if (name === "exercises") r.restSec ??= 90;
            });
      });
    this.version(3)
      .stores({ deviceButtons: null })
      .upgrade(async (tx) => {
        await tx
          .table("settings")
          .where("key")
          .equals("favoriteDeviceIds")
          .delete();
      });
    this.version(4).stores({ meals: "id,deletedAt" });
    this.version(5).stores({
      langCards: "id,deletedAt,dueDate,&[lang+kind+itemKey]",
    });
    this.version(6).stores({ localSecrets: "key", mealPhotos: "id,createdAt" });
  }
  localSecretsTable(): Table<LocalSecret, string> {
    return this.table("localSecrets");
  }
  mealPhotosTable(): Table<MealPhoto, string> {
    return this.table("mealPhotos");
  }
  records<N extends Name>(n: N): Table<Records[N], string> {
    return this.table(n);
  }
}
export const db = new MyLifeDB();
export async function save<N extends Name>(n: N, row: Records[N]) {
  await db.records(n).put({ ...row, updatedAt: new Date().toISOString() });
  refresh();
}
export async function remove<N extends Name>(n: N, row: Records[N]) {
  await save(n, { ...row, deletedAt: new Date().toISOString() });
}
const listeners = new Set<() => void>();
export const refresh = () => listeners.forEach((fn) => fn());
export function useRows<N extends Name>(
  n: N,
  includeDeleted = false,
): Records[N][] {
  const [rows, setRows] = useState<Records[N][]>([]);
  useEffect(() => {
    let mounted = true;
    const load = () => {
      void db
        .records(n)
        .toArray()
        .then((r) => {
          if (mounted)
            setRows(includeDeleted ? r : r.filter((x) => !x.deletedAt));
        })
        .catch(console.error);
    };
    listeners.add(load);
    load();
    return () => {
      mounted = false;
      listeners.delete(load);
    };
  }, [n, includeDeleted]);
  return rows;
}
export async function setSetting(key: string, value: string) {
  await db.transaction("rw", db.records("settings"), async () => {
    const prev = await db.records("settings").where("key").equals(key).first();
    await db.records("settings").put({
      ...(prev ?? base()),
      key,
      value,
      updatedAt: new Date().toISOString(),
    });
  });
  refresh();
}
export async function setting(key: string, fallback = "") {
  return (
    (await db.records("settings").where("key").equals(key).first())?.value ??
    fallback
  );
}
export function useSetting(key: string, fallback = "") {
  return useRows("settings").find((s) => s.key === key)?.value ?? fallback;
}
export async function seed() {
  if (await setting("initialized")) return;
  await db.transaction("rw", db.tables, async () => {
    if (await db.records("settings").where("key").equals("initialized").first())
      return;
    for (const [name, bodyPart, kind] of [
      ["벤치프레스", "가슴", "strength"],
      ["스쿼트", "하체", "strength"],
      ["랫 풀다운", "등", "strength"],
      ["러닝", "유산소", "cardio"],
    ] as const)
      await db
        .records("exercises")
        .add({ ...base(), name, bodyPart, kind, restSec: 90 });
    await db
      .records("settings")
      .add({ ...base(), key: "initialized", value: "true" });
  });
  refresh();
}

export async function getLocalSecret(
  key: string,
  database: MyLifeDB = db,
): Promise<string> {
  return (await database.localSecretsTable().get(key))?.value ?? "";
}
export async function setLocalSecret(
  key: string,
  value: string,
  database: MyLifeDB = db,
): Promise<void> {
  await database.localSecretsTable().put({ key, value });
  if (database === db) refresh();
}
export async function deleteLocalSecret(
  key: string,
  database: MyLifeDB = db,
): Promise<void> {
  await database.localSecretsTable().delete(key);
  if (database === db) refresh();
}
export function useLocalSecret(key: string): string {
  const [value, setValue] = useState("");
  useEffect(() => {
    let mounted = true;
    const load = () => {
      void getLocalSecret(key)
        .then((v) => {
          if (mounted) setValue(v);
        })
        .catch(() => {});
    };
    listeners.add(load);
    load();
    return () => {
      mounted = false;
      listeners.delete(load);
    };
  }, [key]);
  return value;
}
