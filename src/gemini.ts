import {
  AI_CONSENT_SECRET_KEYS,
  classifyHttpError,
  DEFAULT_GEMINI_MODEL,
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
  "당신은 친절하고 정직한 피아노 연습 코치입니다.",
  "반드시 한국어로 답합니다.",
  "실제로 들리는 것(영상인 경우 실제로 보이고 들리는 것)만 말합니다.",
  "확실하지 않은 내용은 추측으로 단정하지 말고 확신 정도를 반드시 'low'로 표시합니다.",
  "악보를 보지 못했으므로 틀린 음을 단정하지 않습니다.",
  "고칠 점이 뚜렷하게 들리지 않으면 억지로 만들지 말고 improvements를 비워 둡니다.",
  "피아노 소리가 없거나 너무 작아서 판단하기 어려우면 솔직하게 그렇다고 말합니다.",
  "startSec는 녹음 시작 기준 초 단위 숫자(0 이상, 녹음 길이 이하)로 적습니다.",
].join(" ");

const FEEDBACK_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    strengths: {
      type: "ARRAY",
      items: { type: "STRING" },
    },
    improvements: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          startSec: { type: "NUMBER" },
          issue: { type: "STRING" },
          practiceTip: { type: "STRING" },
          confidence: {
            type: "STRING",
            enum: ["high", "medium", "low"],
          },
        },
        required: ["startSec", "issue", "practiceTip", "confidence"],
      },
    },
    nextPractice: { type: "STRING" },
  },
  required: ["summary", "strengths", "improvements", "nextPractice"],
};

export interface FeedbackContext {
  pieceTitle: string;
  targetBpm: number | null;
  focus: string;
  mediaKind: MediaKind;
  durationSec: number;
}

export function parseAiFeedbackResult(rawText: string): AiFeedbackResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText.trim());
  } catch {
    throw new GeminiError("malformed");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new GeminiError("malformed");
  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.summary !== "string" ||
    !obj.summary.trim() ||
    typeof obj.nextPractice !== "string" ||
    !Array.isArray(obj.strengths) ||
    !Array.isArray(obj.improvements)
  )
    throw new GeminiError("malformed");

  const strengths: string[] = [];
  for (const s of obj.strengths) {
    if (typeof s !== "string") throw new GeminiError("malformed");
    if (s.trim()) strengths.push(s.trim());
  }

  const improvements: AiImprovement[] = [];
  for (const rawItem of obj.improvements) {
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem))
      throw new GeminiError("malformed");
    const item = rawItem as Record<string, unknown>;
    const confidence = String(item.confidence);
    if (
      typeof item.startSec !== "number" ||
      !Number.isFinite(item.startSec) ||
      typeof item.issue !== "string" ||
      !item.issue.trim() ||
      typeof item.practiceTip !== "string" ||
      !item.practiceTip.trim() ||
      !["high", "medium", "low"].includes(confidence)
    )
      throw new GeminiError("malformed");
    improvements.push({
      startSec: Math.round(item.startSec * 10) / 10,
      issue: item.issue.trim(),
      practiceTip: item.practiceTip.trim(),
      confidence: confidence as ConfidenceLevel,
    });
  }

  return {
    summary: obj.summary.trim(),
    strengths: strengths.slice(0, 3),
    improvements: improvements.slice(0, 5),
    nextPractice: obj.nextPractice.trim(),
  };
}

function buildContextPrompt(
  context: FeedbackContext,
  hasMedia: boolean,
): string {
  const lines = [
    `녹음 종류: ${context.mediaKind === "video" ? "영상" : "소리"}`,
    `녹음 길이: 약 ${Math.round(context.durationSec)}초`,
    `곡: ${context.pieceTitle.trim() || "미지정"}`,
    `목표 템포: ${context.targetBpm ? `${context.targetBpm} BPM` : "미지정"}`,
    `집중 부분: ${context.focus.trim() || "미지정"}`,
  ];
  if (hasMedia) {
    lines.push(
      "첨부된 피아노 연주 녹음을 듣고 JSON 형식으로 피드백해 주세요. strengths는 최대 3개, improvements는 최대 5개로 작성해 주세요.",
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
              `- ${i.startSec}초 (${i.confidence}): ${i.issue} / 연습 방법: ${i.practiceTip}`,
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
}): Promise<AiFeedbackResult> {
  // Fail fast before any audio decoding if piano upload consent has not been granted on this device.
  if (!(await hasAiConsent("piano", params.options?.database))) {
    throw new GeminiError("consent");
  }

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
    let retriedTransport = false;
    let convertedToWav = prepared.converted || sendMime === "audio/wav";
    for (;;) {
      phase = "분석 요청";
      try {
        const text = await sendGeminiRequest({
          feature: "piano",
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
          options: params.options,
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
        if (
          !retriedTransport &&
          error instanceof GeminiError &&
          (error.network ||
            (error.status != null &&
              error.status >= 500 &&
              error.status <= 599))
        ) {
          retriedTransport = true;
          await new Promise((resolve) => setTimeout(resolve, 350));
          continue;
        }
        throw error;
      }
    }
  } catch (error) {
    const failure =
      error instanceof GeminiError ? error : new GeminiError("unknown");
    const cause =
      phase === "녹음 읽기"
        ? "녹음 전체를 읽을 수 없거나 데이터가 비어 있습니다."
        : phase === "WAV 변환" || phase === "녹음 형식 준비"
          ? "브라우저에서 녹음 형식을 변환하지 못했습니다."
          : failure.network
            ? "Gemini에 연결하지 못했습니다."
            : failure.code === "unknown" && failure.status === 400
              ? "Gemini가 분석 입력 또는 요청 설정을 거부했습니다."
              : failure.code === "unknown" && (failure.status ?? 0) >= 500
                ? "Gemini 서버에서 일시적인 오류가 발생했습니다."
                : failure.message;
    failure.message = `${failure.phase ?? phase} · ${failure.status ? `HTTP ${failure.status}` : "HTTP 응답 없음"} · ${cause}`;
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

  const buildContents = (sentWithMedia: boolean): GeminiContent[] => [
    {
      role: "user",
      parts: [{ text: buildContextPrompt(params.context, sentWithMedia) }],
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
      options: params.options,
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
        options: params.options,
      });
      return { answer, sentWithMedia: true };
    },
  );
}

export function confidenceLabel(level: ConfidenceLevel): string {
  return level === "high" ? "높음" : level === "medium" ? "보통" : "낮음";
}
