import {
  GeminiError,
  hasAiConsent,
  sendGeminiRequest,
  type GeminiClientOptions,
  type GeminiContent,
} from "./ai";
import { runWithOptionalWavFallback } from "./gemini";
import type { JaSpeechEntry } from "./lang-data/types";
import {
  answeredTurns,
  MAX_TURNS,
  type LangSession,
  type RepeatResult,
  type SpeakingResult,
} from "./language-sessions";

export interface VoiceClip {
  blob: Blob;
  mimeType: string;
}
export type Answer = VoiceClip | { text: string };

// A message that can be shown as it is, such as words the AI could not make out.
export class LanguageError extends Error {}

const RULES = [
  "실제로 들리거나 적힌 말만 다룹니다. 지어내거나 추측해서 채우지 않습니다.",
  "말소리가 없거나 너무 작거나 알아들을 수 없으면 understood=false로 하고 reason에 이유를 한국어로 짧게 적고 나머지는 빈 값으로 둡니다. 알아들었으면 reason은 빈 글입니다.",
  "틀리지 않은 것을 억지로 고치지 않습니다.",
  "설명은 모두 쉬운 한국어로 짧게 씁니다.",
].join(" ");
const JA_READING =
  "일본어는 です·ます 말투로 쓰고 reading은 히라가나로만, koreanReading은 한글 발음으로(예: ありがとう=아리가토, 切符=킷푸), meaning은 한국어 뜻으로 적습니다.";

const text = { type: "STRING" };
const object = (
  properties: Record<string, unknown>,
  required = Object.keys(properties),
) => ({ type: "OBJECT", properties, required });
const list = (items: unknown) => ({ type: "ARRAY", items });
const entry = object({
  text,
  reading: text,
  koreanReading: text,
  meaning: text,
});

type Json = Record<string, unknown>;
function record(value: unknown): Json {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new GeminiError("malformed");
  return value as Json;
}
function str(row: Json, key: string, optional = false): string {
  const value = row[key];
  if (typeof value !== "string" || (!optional && !value.trim()))
    throw new GeminiError("malformed");
  return value.trim();
}
function rows(row: Json, key: string): Json[] {
  const value = row[key];
  if (!Array.isArray(value)) throw new GeminiError("malformed");
  return value.map(record);
}
function choice<T extends string>(row: Json, key: string, values: T[]): T {
  if (!values.includes(row[key] as T)) throw new GeminiError("malformed");
  return row[key] as T;
}
const speech = (row: Json): JaSpeechEntry => ({
  text: str(row, "text"),
  reading: str(row, "reading"),
  koreanReading: str(row, "koreanReading"),
  meaning: str(row, "meaning"),
});

async function ask(params: {
  system: string;
  contents: GeminiContent[];
  properties: Record<string, unknown>;
  clip?: VoiceClip;
  model: string;
  options?: GeminiClientOptions;
}): Promise<Json> {
  // Checked before any audio decoding as well as in sendGeminiRequest.
  if (!(await hasAiConsent("language", params.options?.database)))
    throw new GeminiError("consent");
  const attemptedModels = new Set<string>();
  const send = async (blob?: Blob, mimeType = "") => {
    const answer = await sendGeminiRequest({
      feature: "language",
      model: params.model,
      systemInstruction: params.system + " " + RULES,
      contents: params.contents,
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: object(params.properties),
      },
      media: blob && {
        blob,
        mimeType,
        displayNamePrefix: "language",
        attachToContentIndex: params.contents.length - 1,
        detectAudioFormatRejection: true,
      },
      options: { ...params.options, attemptedModels },
    });
    let parsed: unknown;
    try {
      parsed = JSON.parse(answer);
    } catch {
      throw new GeminiError("malformed");
    }
    const row = record(parsed);
    if (typeof row.understood !== "boolean") throw new GeminiError("malformed");
    if (!row.understood)
      throw new LanguageError(
        "무슨 말인지 알아듣지 못했어요. " +
          ((typeof row.reason === "string" && row.reason.trim()) ||
            "조금 더 크고 또렷하게 다시 말해 주세요."),
      );
    return row;
  };
  return params.clip
    ? runWithOptionalWavFallback(
        params.clip.blob,
        "audio",
        params.clip.mimeType,
        send,
      )
    : send();
}
const user = (content: string): GeminiContent => ({
  role: "user",
  parts: [{ text: content }],
});

export async function requestRepeat(params: {
  target: JaSpeechEntry;
  clip: VoiceClip;
  model: string;
  options?: GeminiClientOptions;
}): Promise<RepeatResult> {
  const { target } = params;
  const row = await ask({
    ...params,
    system:
      "당신은 일본 여행을 준비하는 한국인 초보자의 일본어 발음을 봐 주는 친절한 선생님입니다. 점수나 등급은 매기지 않습니다. 목표 문장에 끌려가지 말고 먼저 실제로 들린 대로 heard에 적습니다. delivered는 일본 사람에게 뜻이 전달되면 yes, 일부만 전달되면 partly, 전달되지 않으면 no입니다. awkward는 뜻이 전달되는 데 걸리는 소리만 최대 2개이고 없으면 비웁니다. sound에는 어색한 소리를 한글 발음으로, tip에는 고치는 방법을 적습니다. nextTry는 다음에 한 번 해볼 점 하나입니다.",
    contents: [
      user(
        `목표 문장: ${target.text}\n읽기: ${target.reading} (${target.koreanReading})\n뜻: ${target.meaning}\n첨부한 녹음은 제가 따라 말한 것입니다.`,
      ),
    ],
    properties: {
      understood: { type: "BOOLEAN" },
      reason: text,
      heard: text,
      delivered: { type: "STRING", enum: ["yes", "partly", "no"] },
      summary: text,
      awkward: list(object({ sound: text, tip: text })),
      nextTry: text,
    },
  });
  return {
    target,
    heard: str(row, "heard"),
    delivered: choice(row, "delivered", ["yes", "partly", "no"]),
    summary: str(row, "summary"),
    awkward: rows(row, "awkward")
      .slice(0, 2)
      .map((a) => ({ sound: str(a, "sound"), tip: str(a, "tip") })),
    nextTry: str(row, "nextTry"),
  };
}

export async function requestSpeaking(params: {
  topic: string;
  prompt: string;
  clip: VoiceClip;
  model: string;
  options?: GeminiClientOptions;
}): Promise<SpeakingResult> {
  const row = await ask({
    ...params,
    system:
      "당신은 한국인의 일상 영어 회화를 돕는 친절한 코치입니다. summary는 한 줄 총평, strengths는 실제로 말한 표현 가운데 잘한 것 최대 2개입니다. corrections는 고칠 문장 최대 5개로, said는 들린 그대로의 영어, better는 자연스러운 미국 영어, meaning은 better의 한국어 뜻, reason은 짧은 이유, confidence는 잘 들렸고 확실하면 high, 아니면 medium이나 low입니다. phrases는 이 주제에서 바로 쓸 영어 표현 3개와 한국어 뜻입니다.",
    contents: [
      user(
        `주제: ${params.topic}\n질문: ${params.prompt}\n첨부한 녹음은 제가 영어로 말한 것입니다.`,
      ),
    ],
    properties: {
      understood: { type: "BOOLEAN" },
      reason: text,
      summary: text,
      strengths: list(text),
      corrections: list(
        object({
          said: text,
          better: text,
          meaning: text,
          reason: text,
          confidence: { type: "STRING", enum: ["high", "medium", "low"] },
        }),
      ),
      phrases: list(object({ text, meaning: text })),
    },
  });
  if (
    !Array.isArray(row.strengths) ||
    row.strengths.some((s) => typeof s !== "string")
  )
    throw new GeminiError("malformed");
  return {
    summary: str(row, "summary"),
    strengths: row.strengths.filter((s) => s.trim()).slice(0, 2),
    corrections: rows(row, "corrections")
      .map((c) => ({
        said: str(c, "said"),
        better: str(c, "better"),
        meaning: str(c, "meaning"),
        reason: str(c, "reason"),
        confidence: choice(c, "confidence", ["high", "medium", "low"]),
      }))
      // A "correction" that changes nothing is not a correction.
      .filter((c) => c.said.toLowerCase() !== c.better.toLowerCase())
      .slice(0, 5),
    phrases: rows(row, "phrases")
      .slice(0, 3)
      .map((p) => ({ text: str(p, "text"), meaning: str(p, "meaning") })),
  };
}

export interface TalkTurn {
  heard: string;
  // Absent after the last answer, when closing is set instead.
  reply?: { text: string; meaning: string } & Partial<JaSpeechEntry>;
  hints?: JaSpeechEntry[];
  closing?: string;
}
export async function requestTalkTurn(params: {
  session: Pick<LangSession, "lang" | "topic" | "prompt" | "messages">;
  answer?: Answer;
  model: string;
  options?: GeminiClientOptions;
}): Promise<TalkTurn> {
  const { session, answer } = params;
  const ja = session.lang === "ja";
  const last =
    !!answer && answeredTurns(session as LangSession) + 1 >= MAX_TURNS;
  const clip = answer && "blob" in answer ? answer : undefined;
  const contents = [
    user(
      ja
        ? `상황: ${session.topic} (${session.prompt ?? ""}). 저는 손님(여행자)입니다. 먼저 말을 걸어 주세요.`
        : `주제: ${session.topic}\n${session.prompt ?? ""}\n이 주제로 첫 질문을 해 주세요.`,
    ),
    ...session.messages.map((m): GeminiContent => ({
      role: m.role,
      parts: [{ text: m.text }],
    })),
  ];
  if (answer)
    contents.push(
      user("text" in answer ? answer.text : "첨부한 녹음이 제 대답입니다."),
    );
  const row = await ask({
    system:
      (ja
        ? `당신은 일본 현지의 점원이나 직원 역할입니다. 손님은 일본어 초보 한국인 여행자입니다. reply에는 한 번에 짧고 쉬운 일본어 한 문장만 말합니다. hints에는 손님이 그 말에 바로 쓸 수 있는 짧은 대답 2개를 적습니다. ${JA_READING}`
        : "당신은 한국인과 영어로 이야기하는 친근한 대화 상대입니다. reply에는 앞의 대답과 이어지는 짧고 쉬운 영어 질문 하나만 적고 meaning에 한국어 뜻을 적습니다.") +
      " heard에는 상대가 방금 한 말을 들리거나 적힌 그대로 적습니다." +
      (last
        ? " 이번이 마지막 대답입니다. 더 묻지 말고 closing에 대화가 어땠는지 한국어 한두 문장으로 적습니다."
        : ""),
    contents,
    clip,
    properties: {
      understood: { type: "BOOLEAN" },
      reason: text,
      heard: text,
      ...(last
        ? { closing: text }
        : {
            reply: ja ? entry : object({ text, meaning: text }),
            ...(ja ? { hints: list(entry) } : {}),
          }),
    },
    model: params.model,
    options: params.options,
  }).catch((e) => {
    // There is nothing to hear before the first line.
    if (e instanceof LanguageError && !answer)
      throw new GeminiError("malformed");
    throw e;
  });
  const heard =
    answer && "text" in answer ? answer.text : answer ? str(row, "heard") : "";
  if (last) return { heard, closing: str(row, "closing") };
  const reply = record(row.reply);
  return {
    heard,
    reply: ja
      ? speech(reply)
      : { text: str(reply, "text"), meaning: str(reply, "meaning") },
    ...(ja ? { hints: rows(row, "hints").slice(0, 2).map(speech) } : {}),
  };
}
