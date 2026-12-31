import Dexie, { type Table } from "dexie";
import type { LangCard } from "./language-cards";
import type { LangDraft, LangSession } from "./language-sessions";
import type { TalkScore } from "./talk-score";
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
  // Photos are never kept. The field stays null for older backups and records.
  photoId: null;
}
export interface Setting extends Base {
  key: string;
  value: string;
}
export type ConfidenceLevel = "high" | "medium" | "low";
export interface AiImprovement {
  startSec: number;
  issue: string;
  practiceTip: string;
  reason?: string;
  check?: string;
  confidence: ConfidenceLevel;
}
export interface AiFeedbackResult {
  summary: string;
  strengths: string[];
  improvements: AiImprovement[];
  nextPractice: string;
}
export interface AiChatMessage {
  id: string;
  role: "user" | "model";
  text: string;
  createdAt: string;
  sentWithMedia?: boolean;
}
export interface AiFeedback extends Base {
  date: string;
  pieceId: string | null;
  practiceId: string | null;
  targetBpm: number | null;
  pieceTitle?: string;
  composer?: string;
  section?: string;
  playedBpm?: number;
  focus: string;
  mediaKind: "audio" | "video";
  durationSec: number;
  model: string;
  result: AiFeedbackResult;
  messages: AiChatMessage[];
  recordingId: string | null;
}
export interface RecordingDraftMeta {
  pieceId: string | null;
  targetBpm: number | null;
  section?: string;
  playedBpm?: number;
  focus: string;
  mediaKind: "audio" | "video";
}
export interface Recording {
  id: string;
  blob: Blob;
  mimeType: string;
  durationSec: number;
  createdAt: string;
  draftMeta?: RecordingDraftMeta;
  // Recordings made before language practice existed have no kind: piano.
  kind?: "piano" | "language";
  langDraft?: LangDraft;
}
export const isLanguageRecording = (r: Recording) => r.kind === "language";
export interface LocalSecret {
  key: string;
  value: string;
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
  aiFeedbacks: AiFeedback;
  langSessions: LangSession;
  talkScores: TalkScore;
}
export const v3Names = [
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
export const names = [
  ...v3Names,
  "meals",
  "langCards",
  "aiFeedbacks",
  "langSessions",
  "talkScores",
] as const;
export type Name = (typeof names)[number];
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
export const v3Schema = Object.fromEntries(
  v3Names.map((n) => [n, n === "settings" ? "id,&key" : "id,deletedAt"]),
);
export const schema = v3Schema;
// Retain released schema definitions so existing installations upgrade safely.
const legacySchema = { ...v3Schema, deviceButtons: "id,deletedAt" };
export class MyLifeDB extends Dexie {
  constructor(name = "mylife") {
    super(name);
    this.version(1).stores({ ...legacySchema, golfRounds: "id,deletedAt" });
    this.version(2)
      .stores({ ...legacySchema, golfRounds: null })
      .upgrade(async (tx) => {
        for (const name of [...v3Names, "deviceButtons"])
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
    this.version(7).stores({
      aiFeedbacks: "id,deletedAt",
      recordings: "id,createdAt",
    });
    // Meal photos are no longer kept; the meals themselves stay as they are.
    this.version(8)
      .stores({ mealPhotos: null, langSessions: "id,deletedAt" })
      .upgrade(async (tx) => {
        await tx
          .table("meals")
          .toCollection()
          .modify((meal) => {
            meal.photoId = null;
          });
      });
    this.version(9).stores({ talkScores: "id,deletedAt,lang,date,&callId" });
  }
  localSecretsTable(): Table<LocalSecret, string> {
    return this.table("localSecrets");
  }
  records<N extends Name>(n: N): Table<Records[N], string> {
    return this.table(n);
  }
  recordingsTable(): Table<Recording, string> {
    return this.table("recordings");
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
export const MAX_RECORDINGS = 10;
export const QUOTA_EXCEEDED_USER_MESSAGE = "이 녹음은 앱을 닫으면 사라져요";
export class RecordingQuotaError extends Error {
  constructor() {
    super(
      `${QUOTA_EXCEEDED_USER_MESSAGE} 기기 저장 공간이 부족해 기존 기록은 그대로 두고 메모리에만 임시 보관합니다.`,
    );
    this.name = "RecordingQuotaError";
  }
}
export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: unknown; code?: unknown; inner?: unknown };
  if (e.name === "QuotaExceededError" || e.code === 22) return true;
  if (e.inner && e.inner !== err) return isQuotaExceededError(e.inner);
  return false;
}
export async function saveRecording(
  recording: Recording,
  database: MyLifeDB = db,
): Promise<Recording> {
  try {
    await database.transaction(
      "rw",
      [database.recordingsTable(), database.records("aiFeedbacks")],
      async () => {
        await database.recordingsTable().put(recording);
        // Piano and language recordings are counted separately.
        const all = (
          await database.recordingsTable().orderBy("createdAt").toArray()
        ).filter(
          (r) => isLanguageRecording(r) === isLanguageRecording(recording),
        );
        if (all.length > MAX_RECORDINGS) {
          const excess = all.length - MAX_RECORDINGS;
          const feedbacks = await database.records("aiFeedbacks").toArray();
          const analyzedIds = new Set(
            feedbacks
              .filter((f) => !f.deletedAt && f.recordingId)
              .map((f) => f.recordingId as string),
          );
          const candidates = all.filter((r) => r.id !== recording.id);
          // Delete oldest analyzed recordings first, then oldest unanalyzed drafts if still over cap.
          const isAnalyzed = (r: Recording) =>
            isLanguageRecording(r) ? !r.langDraft : analyzedIds.has(r.id);
          const analyzedOldest = candidates.filter(isAnalyzed);
          const unanalyzedOldest = candidates.filter((r) => !isAnalyzed(r));
          const toDelete = [...analyzedOldest, ...unanalyzedOldest]
            .slice(0, excess)
            .map((r) => r.id);
          if (toDelete.length)
            await database.recordingsTable().bulkDelete(toDelete);
        }
      },
    );
    if (database === db) refresh();
    return recording;
  } catch (err) {
    if (isQuotaExceededError(err)) throw new RecordingQuotaError();
    throw err;
  }
}
export async function getUnanalyzedRecordings(
  database: MyLifeDB = db,
): Promise<Recording[]> {
  const [recordings, feedbacks] = await Promise.all([
    database.recordingsTable().orderBy("createdAt").reverse().toArray(),
    database.records("aiFeedbacks").toArray(),
  ]);
  const linkedIds = new Set(
    feedbacks
      .filter((f) => Boolean(f.recordingId))
      .map((f) => f.recordingId as string),
  );
  return recordings.filter(
    (r) =>
      !isLanguageRecording(r) && Boolean(r.draftMeta) && !linkedIds.has(r.id),
  );
}
export async function getPendingDraftRecording(
  database: MyLifeDB = db,
): Promise<Recording | undefined> {
  return (await getUnanalyzedRecordings(database))[0];
}
export function useUnanalyzedRecordings(): Recording[] {
  const [rows, setRows] = useState<Recording[]>([]);
  useEffect(() => {
    let mounted = true;
    const load = () => {
      void getUnanalyzedRecordings()
        .then((list) => {
          if (mounted) setRows(list);
        })
        .catch(() => {});
    };
    listeners.add(load);
    load();
    return () => {
      mounted = false;
      listeners.delete(load);
    };
  }, []);
  return rows;
}
export async function getLanguageDrafts(
  database: MyLifeDB = db,
): Promise<Recording[]> {
  return (
    await database.recordingsTable().orderBy("createdAt").reverse().toArray()
  ).filter((r) => isLanguageRecording(r) && r.langDraft);
}
export function useLanguageDrafts(): Recording[] {
  const [rows, setRows] = useState<Recording[]>([]);
  useEffect(() => {
    let mounted = true;
    const load = () => {
      void getLanguageDrafts()
        .then((list) => {
          if (mounted) setRows(list);
        })
        .catch(() => {});
    };
    listeners.add(load);
    load();
    return () => {
      mounted = false;
      listeners.delete(load);
    };
  }, []);
  return rows;
}
export async function markRecordingAnalyzed(
  id: string,
  database: MyLifeDB = db,
): Promise<void> {
  const existing = await database.recordingsTable().get(id);
  if (!existing || !existing.draftMeta) return;
  const { draftMeta: _removed, ...rest } = existing;
  void _removed;
  await database.recordingsTable().put(rest);
  if (database === db) refresh();
}
export async function getRecording(
  id: string,
  database: MyLifeDB = db,
): Promise<Recording | undefined> {
  return database.recordingsTable().get(id);
}
export async function deleteRecording(
  id: string,
  database: MyLifeDB = db,
): Promise<void> {
  await database.recordingsTable().delete(id);
  if (database === db) refresh();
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
