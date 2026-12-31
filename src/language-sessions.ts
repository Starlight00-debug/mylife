import {
  db,
  refresh,
  type Base,
  type ConfidenceLevel,
  type MyLifeDB,
} from "./data";
import type { JaSpeechEntry } from "./lang-data/types";

export type LangMode = "repeat" | "roleplay" | "speaking" | "conversation";
export const MAX_TURNS = 6;

// What a language recording was made for, kept until the AI has answered it.
export interface LangDraft {
  lang: "ja" | "en";
  mode: LangMode;
  topic: string;
  prompt?: string;
  target?: JaSpeechEntry;
  sessionId?: string;
}
export interface RepeatResult {
  target: JaSpeechEntry;
  heard: string;
  delivered: "yes" | "partly" | "no";
  summary: string;
  awkward: { sound: string; tip: string }[];
  nextTry: string;
}
export interface SpeakingResult {
  summary: string;
  strengths: string[];
  corrections: {
    said: string;
    better: string;
    meaning: string;
    reason: string;
    confidence: ConfidenceLevel;
  }[];
  phrases: { text: string; meaning: string }[];
}
export interface TalkResult {
  summary: string;
}
export interface LangMessage {
  id: string;
  role: "user" | "model";
  text: string;
  createdAt: string;
  reading?: string;
  koreanReading?: string;
  meaning?: string;
  hints?: JaSpeechEntry[];
  recordingId?: string;
}
export interface LangSession extends Base {
  date: string;
  lang: "ja" | "en";
  mode: LangMode;
  topic: string;
  prompt?: string;
  durationSec: number;
  model: string;
  // Talks have no result until all turns are finished.
  result: RepeatResult | SpeakingResult | TalkResult | null;
  messages: LangMessage[];
  recordingId: string | null;
}

export const answeredTurns = (session: LangSession) =>
  session.messages.filter((m) => m.role === "user").length;

const isText = (value: unknown): value is string => typeof value === "string";
const isEntry = (value: unknown) => {
  const entry = value as JaSpeechEntry | null;
  return (
    !!entry &&
    [entry.text, entry.reading, entry.koreanReading, entry.meaning].every(
      isText,
    )
  );
};
const isList = (value: unknown, check: (item: never) => boolean) =>
  Array.isArray(value) && value.every((item) => !!item && check(item as never));

export function validateLangSession(row: LangSession) {
  const talk = row.mode === "roleplay" || row.mode === "conversation";
  const result = row.result as (RepeatResult & SpeakingResult) | null;
  if (
    !["ja", "en"].includes(row.lang) ||
    !["repeat", "roleplay", "speaking", "conversation"].includes(row.mode) ||
    !(row.recordingId === null || isText(row.recordingId)) ||
    !(row.prompt === undefined || isText(row.prompt)) ||
    !(result ? isText(result.summary) : talk) ||
    (row.mode === "repeat" &&
      (!isEntry(result!.target) ||
        !isText(result!.heard) ||
        !["yes", "partly", "no"].includes(result!.delivered) ||
        !isText(result!.nextTry) ||
        !isList(
          result!.awkward,
          (a: RepeatResult["awkward"][number]) =>
            isText(a.sound) && isText(a.tip),
        ))) ||
    (row.mode === "speaking" &&
      (!isList(result!.strengths, isText) ||
        !isList(
          result!.corrections,
          (c: SpeakingResult["corrections"][number]) =>
            isText(c.said) &&
            isText(c.better) &&
            isText(c.meaning) &&
            isText(c.reason) &&
            ["high", "medium", "low"].includes(c.confidence),
        ) ||
        !isList(
          result!.phrases,
          (p: SpeakingResult["phrases"][number]) =>
            isText(p.text) && isText(p.meaning),
        ))) ||
    !isList(
      row.messages,
      (m: LangMessage) =>
        isText(m.id) &&
        ["user", "model"].includes(m.role) &&
        isText(m.text) &&
        Number.isFinite(Date.parse(m.createdAt)) &&
        [m.reading, m.koreanReading, m.meaning, m.recordingId].every(
          (v) => v === undefined || isText(v),
        ) &&
        (m.hints === undefined || isList(m.hints, isEntry)),
    )
  )
    throw new Error("langSessions: 언어 연습 기록 형식이 올바르지 않습니다.");
}

// The result and the "already answered" mark on its recording change together.
export async function saveLangSession(
  session: LangSession,
  recordingId: string | null = null,
  database: MyLifeDB = db,
) {
  const sessions = database.records("langSessions"),
    recordings = database.recordingsTable();
  await database.transaction("rw", sessions, recordings, async () => {
    await sessions.put({ ...session, updatedAt: new Date().toISOString() });
    const recording = recordingId && (await recordings.get(recordingId));
    if (recording) {
      delete recording.langDraft;
      await recordings.put(recording);
    }
  });
  if (database === db) refresh();
}
