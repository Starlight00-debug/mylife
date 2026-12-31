import Dexie from "dexie";
import {
  db,
  names,
  type Name,
  type Records,
  type MyLifeDB,
  refresh,
} from "./data";
import { validateCard } from "./language-cards";
import { validateLangSession } from "./language-sessions";
import { validateMealRow } from "./meals-logic";
import { validateTalkScore } from "./talk-score";
export const schemaVersion = 9;
const isDeviceOnlySettingKey = (key: unknown): boolean =>
  key === "favoriteDeviceIds" ||
  key === "geminiApiKey" ||
  key === "geminiUploadConsent" ||
  (typeof key === "string" &&
    (key.startsWith("geminiUploadConsent") || key.startsWith("aiConsent:")));
export interface Backup {
  app: "mylife";
  schemaVersion: number;
  exportedAt: string;
  tables: { [N in Name]: Records[N][] };
}
export async function exportBackup(database: MyLifeDB = db): Promise<Backup> {
  const backedUpTables = names.map((n) => database.table(n));
  return database.transaction("r", backedUpTables, async () => ({
    app: "mylife",
    schemaVersion,
    exportedAt: new Date().toISOString(),
    tables: Object.fromEntries(
      await Promise.all(
        names.map(async (n) => [
          n,
          (await database.table(n).toArray()).filter(
            (row) => n !== "settings" || !isDeviceOnlySettingKey(row.key),
          ),
        ]),
      ),
    ) as Backup["tables"],
  }));
}
// Optional fields: absent in older backups, validated only when present.
const optionalNumbers: Partial<Record<Name, string[]>> = {
  gymSets: ["inclinePct", "speedKmh", "calories"],
};
const required: Record<
  Name,
  Record<string, "string" | "number" | "boolean" | "object">
> = {
  exercises: {
    name: "string",
    bodyPart: "string",
    kind: "string",
    restSec: "number",
  },
  gymSessions: {
    date: "string",
    startedAt: "string",
    endedAt: "string",
    memo: "string",
  },
  gymSets: {
    sessionId: "string",
    exerciseId: "string",
    order: "number",
    weightKg: "number",
    reps: "number",
    done: "boolean",
    durationMin: "number",
    distanceKm: "number",
  },
  golfPractices: {
    date: "string",
    place: "string",
    minutes: "number",
    balls: "object",
    memo: "string",
  },
  golfProblems: {
    title: "string",
    category: "string",
    symptom: "string",
    status: "string",
    openedAt: "string",
  },
  golfSolutions: {
    problemId: "string",
    content: "string",
    source: "string",
    effect: "string",
  },
  golfPracticeItems: {
    practiceId: "string",
    problemId: "string",
    solutionId: "string",
    result: "string",
    memo: "string",
  },
  pianoPieces: {
    title: "string",
    composer: "string",
    status: "string",
    targetBpm: "number",
  },
  pianoPractices: {
    date: "string",
    pieceIds: "object",
    minutes: "number",
    bpm: "number",
    focus: "string",
    rating: "number",
    memo: "string",
  },
  meals: {
    date: "string",
    time: "string",
    mealType: "string",
    items: "object",
    memo: "string",
    source: "string",
  },
  settings: { key: "string", value: "string" },
  langCards: {
    lang: "string",
    kind: "string",
    itemKey: "string",
    text: "string",
    reading: "string",
    koreanReading: "string",
    meaning: "string",
    step: "number",
    dueDate: "string",
  },
  langSessions: {
    date: "string",
    lang: "string",
    mode: "string",
    topic: "string",
    durationSec: "number",
    model: "string",
    messages: "object",
  },
  aiFeedbacks: {
    date: "string",
    focus: "string",
    mediaKind: "string",
    durationSec: "number",
    model: "string",
    result: "object",
    messages: "object",
  },
  talkScores: {
    callId: "string",
    lang: "string",
    date: "string",
    durationSec: "number",
    metrics: "object",
    scores: "object",
    total: "number",
    exampleRatio: "number",
    strength: "string",
    nextFocus: "string",
    model: "string",
    rubricVersion: "number",
  },
};
export function parseBackup(text: string): Backup {
  const b = JSON.parse(text);
  if (
    !b ||
    b.app !== "mylife" ||
    ![1, 2, 3, 4, 5, 6, 7, 8, 9].includes(b.schemaVersion) ||
    !b.tables ||
    !Number.isFinite(Date.parse(b.exportedAt))
  )
    throw new Error("지원하지 않는 mylife 백업입니다.");
  if (b.schemaVersion < 5) b.tables.langCards ??= [];
  if (b.schemaVersion === 1) {
    for (const n of ["golfProblems", "golfSolutions", "golfPracticeItems"])
      b.tables[n] ??= [];
    delete b.tables.golfRounds;
  }
  if (b.schemaVersion < 4) b.tables.meals ??= [];
  if (b.schemaVersion < 7) b.tables.aiFeedbacks ??= [];
  if (b.schemaVersion < 8) b.tables.langSessions ??= [];
  if (b.schemaVersion < 9) b.tables.talkScores ??= [];
  // Obsolete or device-only tables are deliberately ignored.
  delete b.tables.deviceButtons;
  delete b.tables.recordings;
  delete b.tables.localSecrets;
  delete b.tables.mealPhotos;
  if (Array.isArray(b.tables.settings))
    b.tables.settings = b.tables.settings.filter(
      (row: { key?: unknown } | null) => !isDeviceOnlySettingKey(row?.key),
    );
  for (const name of names) {
    if (!Array.isArray(b.tables[name]))
      throw new Error(`${name} 테이블이 없습니다.`);
    const ids = new Set();
    for (const row of b.tables[name]) {
      if (
        !row ||
        typeof row.id !== "string" ||
        !row.id ||
        ids.has(row.id) ||
        typeof row.createdAt !== "string" ||
        !Number.isFinite(Date.parse(row.createdAt))
      )
        throw new Error(`${name}: 잘못된 레코드입니다.`);
      ids.add(row.id);
      if (name === "langCards") validateCard(row);
      if (b.schemaVersion === 1) {
        row.deletedAt ??= null;
        row.updatedAt ??= row.createdAt;
        if (name === "exercises") row.restSec ??= 90;
      }
      if (
        typeof row.updatedAt !== "string" ||
        !Number.isFinite(Date.parse(row.updatedAt)) ||
        !(row.deletedAt === null || typeof row.deletedAt === "string")
      )
        throw new Error("잘못된 변경 정보입니다.");
      for (const [field, type] of Object.entries(required[name]))
        if (
          typeof row[field] !== type ||
          (type === "number" &&
            (!Number.isFinite(row[field]) || row[field] < 0))
        )
          throw new Error(`${name}: ${field} 값이 올바르지 않습니다.`);
      for (const field of optionalNumbers[name] ?? [])
        if (
          row[field] !== undefined &&
          (!Number.isFinite(row[field]) || row[field] < 0)
        )
          throw new Error(`${name}: ${field} 값이 올바르지 않습니다.`);
      const enums: Partial<Record<Name, Record<string, string[]>>> = {
        exercises: { kind: ["strength", "cardio"] },
        golfProblems: { status: ["open", "solved", "hold"] },
        golfSolutions: { effect: ["good", "unknown", "bad"] },
        golfPracticeItems: { result: ["better", "same", "worse"] },
        pianoPieces: { status: ["연습 중", "완성", "보류"] },
        meals: {
          mealType: ["아침", "점심", "저녁", "간식"],
          source: ["photo", "manual"],
        },
        aiFeedbacks: { mediaKind: ["audio", "video"] },
      };
      for (const [field, values] of Object.entries(enums[name] ?? {}))
        if (!values.includes(row[field]))
          throw new Error(`${name}: ${field} 선택이 올바르지 않습니다.`);
      if (
        name === "pianoPractices" &&
        (!Number.isInteger(row.rating) || row.rating < 1 || row.rating > 5)
      )
        throw new Error("만족도는 1~5여야 합니다.");
      if (
        "date" in row &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
          !Number.isFinite(Date.parse(row.date)) ||
          new Date(`${row.date}T12:00:00Z`).toISOString().slice(0, 10) !==
            row.date)
      )
        throw new Error("기록 날짜가 올바르지 않습니다.");
      if (
        name === "pianoPractices" &&
        (!Array.isArray(row.pieceIds) ||
          row.pieceIds.some((p: unknown) => typeof p !== "string"))
      )
        throw new Error("잘못된 곡 목록입니다.");
      if (
        name === "golfPractices" &&
        (!Array.isArray(row.balls) ||
          row.balls.some(
            (p: { club: unknown; count: unknown }) =>
              !p ||
              typeof p.club !== "string" ||
              typeof p.count !== "number" ||
              !Number.isFinite(p.count) ||
              p.count < 0,
          ))
      )
        throw new Error("잘못된 클럽 목록입니다.");
      if (name === "meals") validateMealRow(row);
      if (name === "langSessions") validateLangSession(row);
      if (name === "talkScores") validateTalkScore(row);
      if (name === "aiFeedbacks") {
        if (
          !(row.pieceId === null || typeof row.pieceId === "string") ||
          !(row.practiceId === null || typeof row.practiceId === "string") ||
          !(row.recordingId === null || typeof row.recordingId === "string") ||
          [row.pieceTitle, row.composer, row.section].some(
            (value) => value !== undefined && typeof value !== "string",
          ) ||
          (row.playedBpm !== undefined &&
            (typeof row.playedBpm !== "number" ||
              !Number.isFinite(row.playedBpm) ||
              row.playedBpm <= 0)) ||
          !(
            row.targetBpm === null ||
            (typeof row.targetBpm === "number" &&
              Number.isFinite(row.targetBpm) &&
              row.targetBpm >= 0)
          )
        )
          throw new Error("aiFeedbacks: 선택 항목 값이 올바르지 않습니다.");
        const res = row.result;
        if (
          !res ||
          typeof res !== "object" ||
          typeof res.summary !== "string" ||
          typeof res.nextPractice !== "string" ||
          !Array.isArray(res.strengths) ||
          res.strengths.some((s: unknown) => typeof s !== "string") ||
          !Array.isArray(res.improvements) ||
          res.improvements.some(
            (item: Record<string, unknown> | null) =>
              !item ||
              typeof item !== "object" ||
              typeof item.startSec !== "number" ||
              !Number.isFinite(item.startSec) ||
              typeof item.issue !== "string" ||
              typeof item.practiceTip !== "string" ||
              (item.reason !== undefined && typeof item.reason !== "string") ||
              (item.check !== undefined && typeof item.check !== "string") ||
              !["high", "medium", "low"].includes(String(item.confidence)),
          )
        )
          throw new Error("aiFeedbacks: 지적 결과 형식이 올바르지 않습니다.");
        if (
          !Array.isArray(row.messages) ||
          row.messages.some(
            (m: Record<string, unknown> | null) =>
              !m ||
              typeof m !== "object" ||
              typeof m.id !== "string" ||
              !["user", "model"].includes(String(m.role)) ||
              typeof m.text !== "string" ||
              typeof m.createdAt !== "string" ||
              !Number.isFinite(Date.parse(m.createdAt)),
          )
        )
          throw new Error("aiFeedbacks: 대화 기록 형식이 올바르지 않습니다.");
      }
    }
  }
  const tables = b.tables as Backup["tables"];
  const exists = (table: Name, id: string) =>
    tables[table].some((r) => r.id === id);
  for (const s of tables.gymSets)
    if (
      !exists("gymSessions", s.sessionId) ||
      !exists("exercises", s.exerciseId)
    )
      throw new Error("헬스 세트 연결이 올바르지 않습니다.");
  for (const s of tables.golfSolutions)
    if (!exists("golfProblems", s.problemId))
      throw new Error("골프 해결책 연결이 올바르지 않습니다.");
  for (const i of tables.golfPracticeItems)
    if (
      !exists("golfPractices", i.practiceId) ||
      !exists("golfProblems", i.problemId) ||
      (i.solutionId &&
        !tables.golfSolutions.some(
          (s) => s.id === i.solutionId && s.problemId === i.problemId,
        ))
    )
      throw new Error("골프 연습 연결이 올바르지 않습니다.");
  for (const p of tables.pianoPractices)
    if (p.pieceIds.some((id) => !exists("pianoPieces", id)))
      throw new Error("피아노 곡 연결이 올바르지 않습니다.");
  for (const f of tables.aiFeedbacks) {
    if (f.pieceId && !exists("pianoPieces", f.pieceId))
      throw new Error("AI 피드백 곡 연결이 올바르지 않습니다.");
    if (f.practiceId && !exists("pianoPractices", f.practiceId))
      throw new Error("AI 피드백 연습 기록 연결이 올바르지 않습니다.");
  }
  b.schemaVersion = schemaVersion;
  b.tables = Object.fromEntries(names.map((name) => [name, b.tables[name]]));
  return b;
}
export async function importBackup(text: string, database: MyLifeDB = db) {
  const backup = parseBackup(text),
    safety = await exportBackup(database);
  const recovery = new Dexie(`${database.name}-recovery`);
  recovery.version(1).stores({ snapshots: "++id,createdAt" });
  try {
    await recovery.table("snapshots").add({
      createdAt: new Date().toISOString(),
      json: JSON.stringify(safety),
    });
  } finally {
    recovery.close();
  }
  const backedUpTables = names.map((n) => database.table(n));
  await database.transaction("rw", backedUpTables, async () => {
    for (const name of names) {
      await database.table(name).clear();
      await database.table(name).bulkAdd(backup.tables[name]);
    }
  });
  refresh();
  if (
    typeof window !== "undefined" &&
    typeof window.dispatchEvent === "function"
  )
    window.dispatchEvent(new Event("mylife-restored"));
}
export function download(text: string, filename: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
