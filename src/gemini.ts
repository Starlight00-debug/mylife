import {
  AI_CONSENT_SECRET_KEYS,
  classifyHttpError,
  DEFAULT_GEMINI_MODEL,
  describeGeminiFailure,
  GEMINI_API_BASE,
  GEMINI_ERROR_MESSAGES,
  GEMINI_KEY_PAGE_URL,
  GEMINI_KEY_SECRET_KEY,
  GEMINI_MODEL_PRESETS,
  GeminiError,
  GeminiFormatRejectedError,
  hasAiConsent,
  INLINE_FALLBACK_MAX_BYTES,
  INLINE_MAX_BYTES,
  isAudioFormatRejection,
  parseLenientJsonObject,
  sendGeminiRequest,
  verifyGeminiApiKey,
  type GeminiClientOptions,
  type GeminiContent,
  type GeminiErrorCode,
} from "./ai";
import type {
  AiChatMessage,
  AiFeedbackResult,
  AiImprovement,
  ConfidenceLevel,
} from "./data";
import {
  convertAudioBlobToWav16kMono,
  prepareMediaForGemini,
  type MediaKind,
} from "./piano-media";

export {
  classifyHttpError,
  DEFAULT_GEMINI_MODEL,
  GEMINI_API_BASE,
  GEMINI_ERROR_MESSAGES,
  GEMINI_KEY_PAGE_URL,
  GEMINI_KEY_SECRET_KEY,
  GEMINI_MODEL_PRESETS,
  GeminiError,
  INLINE_FALLBACK_MAX_BYTES,
  INLINE_MAX_BYTES,
  isAudioFormatRejection,
  verifyGeminiApiKey,
  type GeminiClientOptions,
  type GeminiErrorCode,
};

export const PIANO_UPLOAD_CONSENT_KEY = AI_CONSENT_SECRET_KEYS.piano;

export const PIANO_SYSTEM_INSTRUCTION = [
  "당신은 피아노 전공자를 지도하는 선생입니다. 쉬운 한국어로, 바로 악기에서 따라 할 수 있게 말합니다.",
  "녹음에서 확인되는 타건, 소리의 균형, 리듬, 음 연결이나 페달 변화처럼 구체적으로 들리는 근거만 말합니다. 영상도 실제로 보이는 범위만 씁니다.",
  "잘한 점은 이 녹음에서 확인되는 한 가지, 고칠 점은 영향이 큰 순서로 최대 세 가지입니다. 확인할 근거가 없으면 빈 목록을 씁니다.",
  "고칠 점마다 녹음 시작 기준 초(0 이상, 녹음 길이 이하), 들린 현상, 연주에 미치는 영향, 구체적인 연습 순서, 좋아졌는지 확인할 방법을 적습니다.",
  "연습 방법은 상황에 맞게 어느 손을 먼저 할지, 어떤 리듬으로 바꿀지, 몇 BPM부터 몇 번 반복할지 포함합니다. 제안 속도와 실제로 들은 속도를 구분합니다.",
  "박자를 일정하게, 감정을 담아처럼 어떤 연주에도 붙일 수 있는 말만으로는 지적하지 않습니다. 들리지 않은 현상이나 원인은 지어내지 않습니다.",
  "확실치 않은 관찰은 한계를 직접 말하고 confidence를 low로 표시합니다. 마디 번호나 음 이름은 학습자가 알려 줬거나 확실할 때만 씁니다.",
  "마지막에 각 단계의 시간을 합해 10분인 짧은 연습 계획을 씁니다. 충분히 들리지 않으면 다시 녹음해 확인하는 계획을 제안합니다.",
].join(" ");

const FEEDBACK_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    strengths: {
      type: "ARRAY",
      maxItems: 1,
      items: { type: "STRING" },
    },
    improvements: {
      type: "ARRAY",
      maxItems: 3,
      items: {
        type: "OBJECT",
        properties: {
          startSec: { type: "NUMBER" },
          issue: { type: "STRING" },
          practiceTip: { type: "STRING" },
          reason: { type: "STRING" },
          check: { type: "STRING" },
          confidence: {
            type: "STRING",
            enum: ["high", "medium", "low"],
          },
        },
        required: [
          "startSec",
          "issue",
          "reason",
          "practiceTip",
          "check",
          "confidence",
        ],
      },
    },
    nextPractice: { type: "STRING" },
  },
  required: ["summary", "strengths", "improvements", "nextPractice"],
};

export interface FeedbackContext {
  pieceTitle: string;
  composer?: string;
  section?: string;
  playedBpm?: number;
  targetBpm: number | null;
  focus: string;
  mediaKind: MediaKind;
  durationSec: number;
}

export function parseAiFeedbackResult(rawText: string): AiFeedbackResult {
  const obj = parseLenientJsonObject(rawText);
  if (!obj) throw new GeminiError("malformed");
  if (typeof obj.summary !== "string" || !obj.summary.trim())
    throw new GeminiError("malformed");
  if (
    obj.nextPractice !== undefined &&
    typeof obj.nextPractice !== "string"
  )
    throw new GeminiError("malformed");
  if (obj.strengths !== undefined && !Array.isArray(obj.strengths))
    throw new GeminiError("malformed");
  if (obj.improvements !== undefined && !Array.isArray(obj.improvements))
    throw new GeminiError("malformed");

  const strengths: string[] = [];
  for (const s of (obj.strengths as unknown[] | undefined) ?? []) {
    if (typeof s !== "string") throw new GeminiError("malformed");
    if (s.trim()) strengths.push(s.trim());
  }

  const improvements: AiImprovement[] = [];
  for (const rawItem of (obj.improvements as unknown[] | undefined) ?? []) {
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem))
      throw new GeminiError("malformed");
    const item = rawItem as Record<string, unknown>;
    const startSec =
      item.startSec === undefined ? 0 : item.startSec;
    const confidence =
      item.confidence === undefined ? "medium" : String(item.confidence);
    if (
      typeof startSec !== "number" ||
      !Number.isFinite(startSec) ||
      startSec < 0 ||
      typeof item.issue !== "string" ||
      !item.issue.trim() ||
      typeof item.practiceTip !== "string" ||
      !item.practiceTip.trim() ||
      (item.reason !== undefined && typeof item.reason !== "string") ||
      (item.check !== undefined && typeof item.check !== "string") ||
      !["high", "medium", "low"].includes(confidence)
    )
      throw new GeminiError("malformed");
    const reason =
      typeof item.reason === "string" && item.reason.trim()
        ? item.reason.trim()
        : undefined;
    const check =
      typeof item.check === "string" && item.check.trim()
        ? item.check.trim()
        : undefined;
    improvements.push({
      startSec: Math.round(startSec * 10) / 10,
      issue: item.issue.trim(),
      practiceTip: item.practiceTip.trim(),
      ...(reason ? { reason } : {}),
      ...(check ? { check } : {}),
      confidence: confidence as ConfidenceLevel,
    });
  }

  return {
    summary: obj.summary.trim(),
    strengths: strengths.slice(0, 1),
    improvements: improvements.slice(0, 3),
    nextPractice:
      typeof obj.nextPractice === "string" ? obj.nextPractice.trim() : "",
  };
}

function buildContextPrompt(
  context: FeedbackContext,
  hasMedia: boolean,
  followUp = false,
): string {
  const lines = [
    `녹음 종류: ${context.mediaKind === "video" ? "영상" : "소리"}`,
    `녹음 길이: 약 ${Math.round(context.durationSec)}초`,
    `곡: ${context.pieceTitle.trim() || "미지정"}`,
    `작곡가: ${context.composer?.trim() || "미지정"}`,
    `연습 구간: ${context.section?.trim() || "미지정"}`,
    `이번 연주 속도: ${context.playedBpm ? `${context.playedBpm} BPM` : "미지정"}`,
    `목표 템포: ${context.targetBpm ? `${context.targetBpm} BPM` : "미지정"}`,
    `신경 쓴 점이나 질문: ${context.focus.trim() || "미지정"}`,
  ];
  if (followUp && hasMedia) {
    lines.push(
      "첨부 녹음과 기존 지적을 참고해 마지막 질문에 직접 답해 주세요. 새로운 전체 지적 목록은 만들지 마세요.",
    );
  } else if (hasMedia) {
    lines.push(
      "첨부된 연주를 듣고 지정 JSON으로 답해 주세요. strengths는 최대 1개, improvements는 최대 3개입니다. reason은 왜 문제인지, check는 좋아졌는지 확인하는 기준입니다. nextPractice에 다음 10분 계획을 씁니다.",
    );
  } else {
    lines.push(
      "원본 녹음은 기기에서 삭제되어 첨부되지 않았습니다. 아래 기존 피드백과 대화 맥락만으로 답해 주세요.",
    );
  }
  return lines.join("\n");
}

function summarizeFeedbackForChat(result: AiFeedbackResult): string {
  const lines = [`총평: ${result.summary}`];
  if (result.strengths.length)
    lines.push(`잘된 점: ${result.strengths.join(" / ")}`);
  if (result.improvements.length) {
    lines.push(
      "고칠 점:\n" +
        result.improvements
          .map(
            (i) =>
              `- ${i.startSec}초 (${i.confidence}): ${i.issue}${i.reason ? ` / 영향: ${i.reason}` : ""} / 연습 방법: ${i.practiceTip}${i.check ? ` / 확인: ${i.check}` : ""}`,
          )
          .join("\n"),
    );
  }
  if (result.nextPractice) lines.push(`다음 연습 제안: ${result.nextPractice}`);
  return lines.join("\n");
}

export async function runWithOptionalWavFallback<T>(
  blob: Blob,
  kind: MediaKind,
  mimeType: string,
  execute: (currentBlob: Blob, currentMime: string) => Promise<T>,
): Promise<T> {
  const prepared = await prepareMediaForGemini(blob, kind, mimeType);
  try {
    return await execute(prepared.blob, prepared.mimeType);
  } catch (err) {
    if (err instanceof GeminiFormatRejectedError) {
      if (!prepared.canFallbackToWav)
        throw classifyHttpError(err.status, err.bodyText);
      const wavBlob = await convertAudioBlobToWav16kMono(blob);
      try {
        return await execute(wavBlob, "audio/wav");
      } catch (retryErr) {
        if (retryErr instanceof GeminiFormatRejectedError)
          throw classifyHttpError(retryErr.status, retryErr.bodyText);
        throw retryErr;
      }
    }
    throw err;
  }
}

export async function requestPianoFeedback(params: {
  apiKey: string;
  model: string;
  blob: Blob;
  mimeType: string;
  context: FeedbackContext;
  options?: GeminiClientOptions;
  onResponseModel?: (model: string) => void;
}): Promise<AiFeedbackResult> {
  // Fail fast before any audio decoding if piano upload consent has not been granted on this device.
  if (!(await hasAiConsent("piano", params.options?.database))) {
    throw new GeminiError("consent");
  }

  const attemptedModels = new Set<string>();
  let phase = "녹음 읽기";
  try {
    const bytes = await params.blob.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength !== params.blob.size) {
      throw new GeminiError("malformed");
    }
    const readableBlob = new Blob([bytes], { type: params.mimeType });
    phase = "녹음 형식 준비";
    const prepared = await prepareMediaForGemini(
      readableBlob,
      params.context.mediaKind,
      params.mimeType,
    );
    let { blob: sendBlob, mimeType: sendMime } = prepared;
    let convertedToWav = prepared.converted || sendMime === "audio/wav";
    for (;;) {
      phase = "분석 요청";
      try {
        const text = await sendGeminiRequest({
          feature: "piano",
          onResponseModel: params.onResponseModel,
          apiKey: params.apiKey,
          model: params.model,
          systemInstruction: PIANO_SYSTEM_INSTRUCTION,
          contents: [
            {
              role: "user",
              parts: [{ text: buildContextPrompt(params.context, true) }],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: FEEDBACK_RESPONSE_SCHEMA,
          },
          media: {
            blob: sendBlob,
            mimeType: sendMime,
            displayNamePrefix: "piano",
            attachToContentIndex: 0,
            detectAudioFormatRejection: true,
          },
          options: { ...params.options, attemptedModels },
        });
        phase = "응답 확인";
        return parseAiFeedbackResult(text);
      } catch (error) {
        if (error instanceof GeminiFormatRejectedError) {
          if (params.context.mediaKind !== "audio" || convertedToWav) {
            throw classifyHttpError(error.status, error.bodyText, error.phase);
          }
          phase = "WAV 변환";
          sendBlob = await convertAudioBlobToWav16kMono(readableBlob);
          sendMime = "audio/wav";
          convertedToWav = true;
          continue;
        }
        throw error;
      }
    }
  } catch (error) {
    const failure =
      error instanceof GeminiError ? error : new GeminiError("unknown");
    if (phase === "녹음 읽기") {
      failure.message = "녹음 전체를 읽을 수 없거나 데이터가 비어 있습니다.";
    } else if (phase === "WAV 변환" || phase === "녹음 형식 준비") {
      failure.message = "브라우저에서 녹음 형식을 변환하지 못했습니다.";
    }
    if (!failure.status && !failure.network && !failure.phase) {
      failure.message = describeGeminiFailure(failure, phase);
    }
    throw failure;
  }
}

export async function askPianoFollowUp(params: {
  apiKey: string;
  model: string;
  context: FeedbackContext;
  initialResult: AiFeedbackResult;
  history: AiChatMessage[];
  question: string;
  recording?: { blob: Blob; mimeType: string } | null;
  options?: GeminiClientOptions;
}): Promise<{ answer: string; sentWithMedia: boolean }> {
  if (!(await hasAiConsent("piano", params.options?.database))) {
    throw new GeminiError("consent");
  }

  const attemptedModels = new Set<string>();
  const buildContents = (sentWithMedia: boolean): GeminiContent[] => [
    {
      role: "user",
      parts: [
        { text: buildContextPrompt(params.context, sentWithMedia, true) },
      ],
    },
    {
      role: "model",
      parts: [{ text: summarizeFeedbackForChat(params.initialResult) }],
    },
    ...params.history.map((m) => ({
      role: m.role,
      parts: [{ text: m.text }],
    })),
    { role: "user", parts: [{ text: params.question.trim() }] },
  ];

  if (!params.recording) {
    const answer = await sendGeminiRequest({
      feature: "piano",
      apiKey: params.apiKey,
      model: params.model,
      systemInstruction: PIANO_SYSTEM_INSTRUCTION,
      contents: buildContents(false),
      options: { ...params.options, attemptedModels },
    });
    return { answer, sentWithMedia: false };
  }

  return runWithOptionalWavFallback(
    params.recording.blob,
    params.context.mediaKind,
    params.recording.mimeType,
    async (sendBlob, sendMime) => {
      const answer = await sendGeminiRequest({
        feature: "piano",
        apiKey: params.apiKey,
        model: params.model,
        systemInstruction: PIANO_SYSTEM_INSTRUCTION,
        contents: buildContents(true),
        media: {
          blob: sendBlob,
          mimeType: sendMime,
          displayNamePrefix: "piano",
          attachToContentIndex: 0,
          detectAudioFormatRejection: true,
        },
        options: { ...params.options, attemptedModels },
      });
      return { answer, sentWithMedia: true };
    },
  );
}

export function confidenceLabel(level: ConfidenceLevel): string {
  return level === "high" ? "높음" : level === "medium" ? "보통" : "낮음";
}
