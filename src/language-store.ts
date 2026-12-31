import { useSyncExternalStore } from "react";
import { GeminiError, getGeminiModel } from "./ai";
import {
  base,
  db,
  deleteRecording,
  localDate,
  saveRecording,
  today,
  type Recording,
} from "./data";
import {
  requestRepeat,
  requestSpeaking,
  requestTalkTurn,
  LanguageError,
  type Answer,
} from "./language-ai";
import {
  answeredTurns,
  MAX_TURNS,
  saveLangSession,
  type LangDraft,
  type LangSession,
} from "./language-sessions";
import type { VoiceTake } from "./voice-recorder";

/**
 * Requests and anything not yet stored live outside React, so moving to another
 * tab neither loses a paid-for answer nor lets the same take be sent twice.
 */
interface Unsaved {
  session: LangSession;
  recordingId: string | null;
}
interface State {
  // What is being sent now: a recording id, a session id or "start".
  busy: string | null;
  errors: Record<string, string>;
  // Takes the device had no room for.
  memory: Recording[];
  // Answers that arrived but could not be stored.
  unsaved: Unsaved[];
  // The talk open on each screen.
  open: { roleplay?: string; conversation?: string };
}
let state: State = {
  busy: null,
  errors: {},
  memory: [],
  unsaved: [],
  open: {},
};
const listeners = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const useLanguageStore = () =>
  useSyncExternalStore(subscribe, () => state);
export function openTalk(mode: "roleplay" | "conversation", id?: string) {
  set({ open: { ...state.open, [mode]: id } });
}
const setError = (key: string, message: string) =>
  set({ errors: { ...state.errors, [key]: message } });

export async function keepTake(take: VoiceTake, langDraft: LangDraft) {
  const recording: Recording = {
    ...take,
    id: crypto.randomUUID(),
    kind: "language",
    langDraft,
  };
  await keepRecording(recording);
}
export async function keepRecording(recording: Recording) {
  const others = state.memory.filter((r) => r.id !== recording.id);
  try {
    await saveRecording(recording);
    set({ memory: others });
  } catch {
    set({ memory: [recording, ...others] });
  }
}
export async function dropRecording(id: string) {
  await deleteRecording(id);
  set({
    memory: state.memory.filter((r) => r.id !== id),
    unsaved: state.unsaved.filter((u) => u.recordingId !== id),
    errors: { ...state.errors, [id]: "" },
  });
}

const SAVE_FAILED =
  "결과는 받았지만 기기에 저장하지 못했어요. 녹음을 다시 보내지 않고 ‘결과 다시 저장’으로 저장할 수 있어요.";
export async function storeResult(entry: Unsaved) {
  const { session, recordingId } = entry;
  const key = recordingId ?? session.id;
  const others = state.unsaved.filter((u) => u.session.id !== session.id);
  try {
    await saveLangSession(session, recordingId);
    set({
      unsaved: others,
      memory: state.memory.filter((r) => r.id !== recordingId),
      errors: { ...state.errors, [key]: "" },
    });
  } catch {
    set({ unsaved: [...others, entry] });
    setError(key, SAVE_FAILED);
  }
}

// One request at a time; the lock is taken before anything is awaited.
async function exclusive(
  key: string,
  work: () => Promise<Unsaved>,
): Promise<string | undefined> {
  if (state.busy) return;
  set({ busy: key, errors: { ...state.errors, [key]: "" } });
  try {
    const entry = await work();
    await storeResult(entry);
    return entry.session.id;
  } catch (e) {
    setError(
      key,
      e instanceof GeminiError || e instanceof LanguageError
        ? e.message
        : "보내지 못했어요. 다시 시도해 주세요.",
    );
  } finally {
    set({ busy: null });
  }
}

async function nextTurn(
  sessionId: string,
  answer: Answer,
  recording?: Recording,
): Promise<LangSession> {
  const session = await db.records("langSessions").get(sessionId);
  if (!session || session.deletedAt || answeredTurns(session) >= MAX_TURNS)
    throw new LanguageError("이미 끝났거나 지운 대화입니다.");
  const model = await getGeminiModel();
  const turn = await requestTalkTurn({ session, answer, model });
  const createdAt = new Date().toISOString();
  return {
    ...session,
    model,
    durationSec: session.durationSec + (recording?.durationSec ?? 0),
    result: turn.closing ? { summary: turn.closing } : null,
    messages: [
      ...session.messages,
      {
        id: crypto.randomUUID(),
        role: "user",
        text: turn.heard,
        createdAt,
        ...(recording && !isInMemory(recording)
          ? { recordingId: recording.id }
          : {}),
      },
      ...(turn.reply
        ? [
            {
              ...turn.reply,
              id: crypto.randomUUID(),
              role: "model" as const,
              createdAt,
              ...(turn.hints ? { hints: turn.hints } : {}),
            },
          ]
        : []),
    ],
  };
}
export const isInMemory = (recording: Recording) =>
  state.memory.some((r) => r.id === recording.id);

export function sendRecording(recording: Recording) {
  return exclusive(recording.id, async () => {
    const draft = recording.langDraft!;
    const recordingId = recording.id;
    if (draft.sessionId)
      return {
        session: await nextTurn(draft.sessionId, recording, recording),
        recordingId,
      };
    const model = await getGeminiModel();
    const result =
      draft.mode === "repeat"
        ? await requestRepeat({ target: draft.target!, clip: recording, model })
        : await requestSpeaking({
            topic: draft.topic,
            prompt: draft.prompt ?? "",
            clip: recording,
            model,
          });
    return {
      recordingId,
      session: {
        ...base(),
        date: localDate(new Date(recording.createdAt)),
        lang: draft.lang,
        mode: draft.mode,
        topic: draft.topic,
        durationSec: recording.durationSec,
        model,
        result,
        messages: [],
        recordingId: isInMemory(recording) ? null : recordingId,
      },
    };
  });
}
export function sendText(sessionId: string, text: string) {
  return exclusive(sessionId, async () => ({
    session: await nextTurn(sessionId, { text }),
    recordingId: null,
  }));
}
export async function startTalk(
  talk: Pick<LangSession, "lang" | "topic" | "prompt"> & {
    mode: "roleplay" | "conversation";
  },
) {
  const id = await exclusive("start", async () => {
    const model = await getGeminiModel();
    const { reply, hints } = await requestTalkTurn({
      session: { ...talk, messages: [] },
      model,
    });
    const created = base();
    return {
      recordingId: null,
      session: {
        ...created,
        ...talk,
        date: today(),
        durationSec: 0,
        model,
        result: null,
        recordingId: null,
        messages: [
          {
            ...reply!,
            id: crypto.randomUUID(),
            role: "model",
            createdAt: created.createdAt,
            ...(hints ? { hints } : {}),
          },
        ],
      },
    };
  });
  if (id) openTalk(talk.mode, id);
}
