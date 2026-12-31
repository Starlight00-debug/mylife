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
import { validateMealRow } from "./meals-logic";
export const schemaVersion = 5;
export interface Backup {
  app: "mylife";
  schemaVersion: number;
  exportedAt: string;
  tables: { [N in Name]: Records[N][] };
}
export async function exportBackup(database: MyLifeDB = db): Promise<Backup> {
  return database.transaction("r", database.tables, async () => ({
    app: "mylife",
    schemaVersion,
    exportedAt: new Date().toISOString(),
    tables: Object.fromEntries(
      await Promise.all(
        names.map(async (n) => [
          n,
          (await database.table(n).toArray()).filter(
            (row) => n !== "settings" || row.key !== "favoriteDeviceIds",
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
};
export function parseBackup(text: string): Backup {
  const b = JSON.parse(text);
  if (
    !b ||
    b.app !== "mylife" ||
    ![1, 2, 3, 4, 5].includes(b.schemaVersion) ||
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
  // Obsolete data is deliberately ignored even when an old field is malformed.
  delete b.tables.deviceButtons;
  if (Array.isArray(b.tables.settings))
    b.tables.settings = b.tables.settings.filter(
      (row: { key?: unknown } | null) => row?.key !== "favoriteDeviceIds",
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
  await database.transaction("rw", database.tables, async () => {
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
