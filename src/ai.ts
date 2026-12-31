import {
  IncompleteGeminiStream,
  InvalidGeminiStream,
  readGeminiStream,
} from "./gemini-stream";
import {
  base,
  db,
  deleteLocalSecret,
  getLocalSecret,
  setLocalSecret,
  setSetting,
  useLocalSecret,
  useSetting,
  type MyLifeDB,
} from "./data";

export type AiFeature = "piano" | "meal" | "language";

export const AI_FEATURES: readonly AiFeature[] = [
  "piano",
  "meal",
  "language",
] as const;

export const AI_CONSENT_SECRET_KEYS: Record<AiFeature, string> = {
  piano: "aiConsent:piano",
  meal: "aiConsent:meal",
  language: "aiConsent:language",
};

export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com";
export const GEMINI_KEY_SECRET_KEY = "geminiApiKey";
export const GEMINI_KEY_PAGE_URL = "https://aistudio.google.com/apikey";
export const GEMINI_MODEL_SETTING_KEY = "geminiModel";
export const DEFAULT_GEMINI_MODEL = "gemini-helium";
export const GEMINI_MODEL_PRESETS = [
  { id: "gemini-helium", label: "gemini-helium (기본 · 안정)" },
  { id: "gemini-3.8-flash", label: "gemini-3.8-flash" },
  { id: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite" },
] as const;

export const INLINE_MAX_BYTES = 14 * 1024 * 1024;
export const INLINE_FALLBACK_MAX_BYTES = 60 * 1024 * 1024;

export type GeminiErrorCode =
  | "consent"
  | "offline"
  | "key"
  | "model"
  | "quota"
  | "size"
  | "blocked"
  | "malformed"
  | "unknown";

export const GEMINI_ERROR_MESSAGES: Record<GeminiErrorCode, string> = {
  consent:
    "전송 동의가 필요합니다. 이 기기에서 먼저 동의한 뒤 다시 시도해 주세요.",
  offline: "오프라인 상태입니다. 인터넷에 연결한 뒤 다시 시도해 주세요.",
  key: "Gemini API 키가 없거나 올바르지 않습니다. 설정에서 API 키를 확인한 뒤 다시 시도해 주세요.",
  model:
    "선택한 Gemini 모델을 찾을 수 없습니다. 설정에서 모델 ID를 확인한 뒤 다시 시도해 주세요.",
  quota:
    "Gemini 무료 사용 한도를 초과했습니다. 잠시 후 다시 시도하거나 설정에서 다른 모델을 선택해 주세요.",
  size: "파일 용량이 전송 한도를 초과했습니다. 더 작은 파일로 다시 시도해 주세요.",
  blocked:
    "안전 정책 또는 콘텐츠 제한으로 답변이 거부되었습니다. 다른 내용으로 시도해 주세요.",
  malformed: "AI 응답 형식이 깨져 읽을 수 없었습니다. 다시 시도해 주세요.",
  unknown: "Gemini 요청 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
};

export class GeminiError extends Error {
  code: GeminiErrorCode;
  status?: number;
  phase?: string;
  network = false;
  googleCode?: string;
  browserError?: string;
  attemptSummary?: string;
  constructor(code: GeminiErrorCode, status?: number) {
    super(GEMINI_ERROR_MESSAGES[code]);
    this.name = "GeminiError";
    this.code = code;
    this.status = status;
  }
}

export class GeminiFormatRejectedError extends Error {
  phase: string;
  status: number;
  bodyText: string;
  constructor(status: number, bodyText: string, phase = "분석 요청") {
    super("Format rejected");
    this.name = "GeminiFormatRejectedError";
    this.status = status;
    this.bodyText = bodyText;
    this.phase = phase;
  }
}

export type GeminiMediaPart =
  | { inlineData: { mimeType: string; data: string } }
  | { fileData: { fileUri: string; mimeType: string } };

export type GeminiContentPart = { text: string } | GeminiMediaPart;

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiContentPart[];
}

export interface GeminiClientOptions {
  fetchFn?: typeof fetch;
  pollIntervalMs?: number;
  attemptTimeoutMs?: number;
  signal?: AbortSignal;
  preferFiles?: boolean;
  maxPollAttempts?: number;
  isOnline?: () => boolean;
  database?: MyLifeDB;
}

export interface GeminiMediaAttachment {
  blob: Blob;
  mimeType: string;
  displayNamePrefix?: string;
  attachToContentIndex?: number;
  detectAudioFormatRejection?: boolean;
}

export interface GeminiRequestParams {
  feature: AiFeature;
  apiKey?: string;
  model?: string;
  systemInstruction?: string;
  contents: GeminiContent[];
  generationConfig?: Record<string, unknown>;
  media?: GeminiMediaAttachment | null;
  options?: GeminiClientOptions;
}

interface UploadedFile {
  name: string;
  uri: string;
  mimeType: string;
  state?: string;
}

// Per-feature device-only consent (stored in localSecrets, never backed up or restored)
export function getAiConsentKey(feature: AiFeature): string {
  return AI_CONSENT_SECRET_KEYS[feature];
}

export async function hasAiConsent(
  feature: AiFeature,
  database: MyLifeDB = db,
): Promise<boolean> {
  return (await getLocalSecret(getAiConsentKey(feature), database)) === "true";
}

export async function grantAiConsent(
  feature: AiFeature,
  database: MyLifeDB = db,
): Promise<void> {
  await setLocalSecret(getAiConsentKey(feature), "true", database);
}

export async function revokeAiConsent(
  feature: AiFeature,
  database: MyLifeDB = db,
): Promise<void> {
  await deleteLocalSecret(getAiConsentKey(feature), database);
}

export function useAiConsent(feature: AiFeature): boolean {
  return useLocalSecret(getAiConsentKey(feature)) === "true";
}

// Device-only Gemini API key storage
export async function getGeminiApiKey(
  database: MyLifeDB = db,
): Promise<string> {
  return getLocalSecret(GEMINI_KEY_SECRET_KEY, database);
}

export async function saveGeminiApiKey(
  apiKey: string,
  database: MyLifeDB = db,
): Promise<void> {
  await setLocalSecret(GEMINI_KEY_SECRET_KEY, apiKey.trim(), database);
}

export async function clearGeminiApiKey(
  database: MyLifeDB = db,
): Promise<void> {
  await deleteLocalSecret(GEMINI_KEY_SECRET_KEY, database);
}

export function useGeminiApiKey(): string {
  return useLocalSecret(GEMINI_KEY_SECRET_KEY);
}

// Shared model selection
export function normalizeGeminiModel(model: string): string {
  const cleaned = model.trim().replace(/^models\//, "");
  return cleaned || DEFAULT_GEMINI_MODEL;
}

export async function getGeminiModel(database: MyLifeDB = db): Promise<string> {
  const row = await database
    .records("settings")
    .where("key")
    .equals(GEMINI_MODEL_SETTING_KEY)
    .first();
  return normalizeGeminiModel(row?.value ?? DEFAULT_GEMINI_MODEL);
}

export async function setGeminiModel(
  model: string,
  database: MyLifeDB = db,
): Promise<void> {
  const normalized = normalizeGeminiModel(model);
  if (database === db) {
    await setSetting(GEMINI_MODEL_SETTING_KEY, normalized);
    return;
  }
  await database.transaction("rw", database.records("settings"), async () => {
    const prev = await database
      .records("settings")
      .where("key")
      .equals(GEMINI_MODEL_SETTING_KEY)
      .first();
    await database.records("settings").put({
      ...(prev ?? base()),
      key: GEMINI_MODEL_SETTING_KEY,
      value: normalized,
      updatedAt: new Date().toISOString(),
    });
  });
}

export function useGeminiModel(): string {
  return useSetting(GEMINI_MODEL_SETTING_KEY, DEFAULT_GEMINI_MODEL);
}

function isOnlineNow(options?: GeminiClientOptions): boolean {
  return options?.isOnline
    ? options.isOnline()
    : typeof navigator === "undefined"
      ? true
      : navigator.onLine !== false;
}

function checkOnline(options?: GeminiClientOptions) {
  if (!isOnlineNow(options)) throw new GeminiError("offline");
}

function requireApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) throw new GeminiError("key");
  return trimmed;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

const GOOGLE_ERROR_CODES = new Set([
  "CANCELLED",
  "UNKNOWN",
  "INVALID_ARGUMENT",
  "DEADLINE_EXCEEDED",
  "NOT_FOUND",
  "ALREADY_EXISTS",
  "PERMISSION_DENIED",
  "RESOURCE_EXHAUSTED",
  "FAILED_PRECONDITION",
  "ABORTED",
  "OUT_OF_RANGE",
  "UNIMPLEMENTED",
  "INTERNAL",
  "UNAVAILABLE",
  "DATA_LOSS",
  "UNAUTHENTICATED",
]);

function readGoogleErrorCode(body: string): string | undefined {
  try {
    const status: unknown = JSON.parse(body)?.error?.status;
    return typeof status === "string" && GOOGLE_ERROR_CODES.has(status)
      ? status
      : undefined;
  } catch {
    return undefined;
  }
}

export function classifyHttpError(
  status: number,
  bodyText: string,
  phase?: string,
): GeminiError {
  const create = (code: GeminiErrorCode) => {
    const error = Object.assign(new GeminiError(code, status), {
      phase,
      googleCode: readGoogleErrorCode(bodyText),
    });
    return error;
  };
  const lower = bodyText.toLowerCase();
  if (
    status === 401 ||
    status === 403 ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("invalid api key") ||
    lower.includes("permission_denied")
  )
    return create("key");
  if (
    status === 404 ||
    (lower.includes("not_found") && lower.includes("model"))
  )
    return create("model");
  if (
    status === 429 ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota")
  )
    return create("quota");
  if (
    status === 413 ||
    lower.includes("request payload size exceeds") ||
    lower.includes("payload size exceeds") ||
    lower.includes("request entity too large") ||
    lower.includes("file is too large") ||
    (status === 400 &&
      /(?:image|payload|request|file).{0,24}(?:too (?:large|big)|size limit|exceeds.{0,14}limit)/i.test(
        bodyText,
      ))
  )
    return create("size");
  return create("unknown");
}

const AUDIO_FORMAT_NOUN_PATTERN =
  "(?:mime(?:\\s*type)?|media\\s*type|content[\\s-]*type|format|container|codec)";
const AUDIO_FORMAT_REJECTION_WORD_PATTERN =
  "(?:unsupported|not\\s+supported|invalid|unrecognized|unknown|rejected)";

const DIRECT_AUDIO_FORMAT_REJECTION_PATTERNS = [
  new RegExp(
    `\\b${AUDIO_FORMAT_REJECTION_WORD_PATTERN}\\s+(?:input\\s+)?audio\\s+${AUDIO_FORMAT_NOUN_PATTERN}\\b`,
  ),
  new RegExp(
    `\\baudio\\s+${AUDIO_FORMAT_NOUN_PATTERN}\\b[^.\\n]{0,32}\\b${AUDIO_FORMAT_REJECTION_WORD_PATTERN}\\b`,
  ),
  new RegExp(
    `\\b${AUDIO_FORMAT_REJECTION_WORD_PATTERN}\\s+(?:input\\s+)?${AUDIO_FORMAT_NOUN_PATTERN}\\b[^.\\n]{0,24}\\b(?:for|in|of)\\s+(?:the\\s+)?audio\\b`,
  ),
];

const EXPLICIT_FORMAT_REJECTION_PATTERNS = [
  new RegExp(
    `\\b${AUDIO_FORMAT_REJECTION_WORD_PATTERN}\\s+(?:input\\s+)?(?:audio(?:\\/[a-z0-9.+-]+)?\\s+)?${AUDIO_FORMAT_NOUN_PATTERN}\\b`,
  ),
  new RegExp(
    `\\b${AUDIO_FORMAT_NOUN_PATTERN}\\b[^.\\n]{0,32}\\b${AUDIO_FORMAT_REJECTION_WORD_PATTERN}\\b`,
  ),
];

export function isAudioFormatRejection(
  status: number,
  bodyText: string,
): boolean {
  const lower = bodyText.toLowerCase();
  if (
    /(?:^|[^a-z])(?:output|response)[\s_-]*(?:audio|mime|format|codec|container|media)|\b(?:for|in|of) (?:the )?output\b/.test(
      lower,
    ) ||
    lower.includes("response_mime_type") ||
    lower.includes("responsemimetype") ||
    lower.includes("response_schema") ||
    lower.includes("responseschema") ||
    lower.includes("generation_config") ||
    lower.includes("generationconfig") ||
    lower.includes("application/json") ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key") ||
    lower.includes("request payload size exceeds") ||
    lower.includes("payload size exceeds") ||
    lower.includes("invalid json payload")
  )
    return false;
  if (status === 415) return true;
  if (status !== 400) return false;
  if (
    /\b(?:could not|cannot|unable to|failed to)\s+(?:decode|read|parse|process)\b[^.\n]{0,40}\b(?:audio|input media)\b|\b(?:audio|input media)\b[^.\n]{0,40}\b(?:decoding failed|could not be decoded)\b/.test(
      lower,
    )
  )
    return true;
  const mentionsAudioMime = /\baudio\/[a-z0-9.+-]+/.test(lower);
  if (
    mentionsAudioMime &&
    EXPLICIT_FORMAT_REJECTION_PATTERNS.some((pattern) => pattern.test(lower))
  )
    return true;
  return DIRECT_AUDIO_FORMAT_REJECTION_PATTERNS.some((pattern) =>
    pattern.test(lower),
  );
}

const BROWSER_ERRORS = new Set([
  "TypeError",
  "AbortError",
  "NetworkError",
  "TimeoutError",
  "NotReadableError",
  "SecurityError",
]);
function safeBrowserError(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  return BROWSER_ERRORS.has(name) ? name : undefined;
}

async function safeFetch(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  options?: GeminiClientOptions,
  phase = "연결",
): Promise<Response> {
  checkOnline(options);
  options?.signal?.throwIfAborted();
  try {
    return await fetchFn(url, {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal: options?.signal,
    });
  } catch (error) {
    const online = isOnlineNow(options);
    throw Object.assign(new GeminiError(online ? "unknown" : "offline"), {
      phase,
      network: online,
      browserError: safeBrowserError(error),
    });
  }
}

async function deleteUploadedFileBestEffort(
  fileName: string,
  apiKey: string,
  fetchFn: typeof fetch,
): Promise<void> {
  try {
    await fetchFn(`${GEMINI_API_BASE}/v1beta/${fileName}`, {
      method: "DELETE",
      headers: { "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    /* Best-effort cleanup: ignore deletion failures. */
  }
}

async function uploadMediaViaResumableFilesApi(
  media: GeminiMediaAttachment,
  displayNamePrefix: string,
  apiKey: string,
  fetchFn: typeof fetch,
  onUploadedFileName: (name: string) => void,
  options?: GeminiClientOptions,
): Promise<
  { fallbackInline: true } | { fallbackInline: false; file: UploadedFile }
> {
  const startRes = await safeFetch(
    fetchFn,
    `${GEMINI_API_BASE}/upload/v1beta/files`,
    {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(media.blob.size),
        "X-Goog-Upload-Header-Content-Type": media.mimeType,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        file: { display_name: `${displayNamePrefix}-${Date.now()}` },
      }),
    },
    options,
    "업로드 시작",
  );

  if (!startRes.ok) {
    const errText = await startRes.text().catch(() => "");
    if (
      media.detectAudioFormatRejection &&
      isAudioFormatRejection(startRes.status, errText)
    )
      throw new GeminiFormatRejectedError(
        startRes.status,
        errText,
        "업로드 시작",
      );
    throw classifyHttpError(startRes.status, errText, "업로드 시작");
  }

  // Only fall back to inlineData when resumable start succeeded (2xx) but x-goog-upload-url is unreadable.
  const uploadUrl = startRes.headers.get("x-goog-upload-url");
  if (!uploadUrl) return { fallbackInline: true };

  const uploadRes = await safeFetch(
    fetchFn,
    uploadUrl,
    {
      method: "POST",
      headers: {
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize",
        "Content-Type": media.mimeType,
      },
      body: media.blob,
    },
    options,
    "파일 업로드",
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => "");
    if (
      media.detectAudioFormatRejection &&
      isAudioFormatRejection(uploadRes.status, errText)
    )
      throw new GeminiFormatRejectedError(
        uploadRes.status,
        errText,
        "파일 업로드",
      );
    throw classifyHttpError(uploadRes.status, errText, "파일 업로드");
  }

  let file: UploadedFile | undefined;
  try {
    const parsed = (await uploadRes.json()) as
      UploadedFile | { file?: UploadedFile };
    file =
      "file" in parsed && parsed.file ? parsed.file : (parsed as UploadedFile);
  } catch {
    throw new GeminiError("malformed");
  }
  if (!file?.name || !file?.uri) throw new GeminiError("malformed");

  // Register file name immediately so DELETE runs in finally even on FAILED or poll timeout.
  onUploadedFileName(file.name);

  const pollInterval = options?.pollIntervalMs ?? 1500;
  const maxAttempts = options?.maxPollAttempts ?? 20;
  let attempts = 0;
  while (file.state === "PROCESSING" && attempts < maxAttempts) {
    if (pollInterval > 0)
      await new Promise((resolve) => setTimeout(resolve, pollInterval));
    attempts++;
    const statusRes = await safeFetch(
      fetchFn,
      `${GEMINI_API_BASE}/v1beta/${file.name}`,
      {
        method: "GET",
        headers: { "x-goog-api-key": apiKey },
      },
      options,
      "파일 처리 확인",
    );
    if (!statusRes.ok) {
      const errText = await statusRes.text().catch(() => "");
      throw classifyHttpError(statusRes.status, errText, "파일 처리 확인");
    }
    try {
      const parsed = (await statusRes.json()) as
        UploadedFile | { file?: UploadedFile };
      file =
        "file" in parsed && parsed.file
          ? parsed.file
          : (parsed as UploadedFile);
    } catch {
      throw new GeminiError("malformed");
    }
  }
  if (file.state === "FAILED" || file.state === "PROCESSING")
    throw Object.assign(new GeminiError("unknown"), {
      phase: "파일 처리 확인",
      message:
        file.state === "FAILED"
          ? "Gemini에서 파일을 처리하지 못했습니다."
          : "파일 처리 대기 시간이 초과되었습니다.",
    });
  return { fallbackInline: false, file };
}

async function buildMediaPart(
  media: GeminiMediaAttachment,
  displayNamePrefix: string,
  apiKey: string,
  fetchFn: typeof fetch,
  onUploadedFileName: (name: string) => void,
  options?: GeminiClientOptions,
): Promise<GeminiMediaPart> {
  if (!options?.preferFiles && media.blob.size <= INLINE_MAX_BYTES) {
    const data = await blobToBase64(media.blob);
    return { inlineData: { mimeType: media.mimeType, data } };
  }
  const uploaded = await uploadMediaViaResumableFilesApi(
    media,
    displayNamePrefix,
    apiKey,
    fetchFn,
    onUploadedFileName,
    options,
  );
  if (uploaded.fallbackInline) {
    if (options?.preferFiles) {
      throw Object.assign(new GeminiError("unknown"), {
        phase: "업로드 시작",
        message: "브라우저에서 Files API 업로드 주소를 읽지 못했습니다.",
      });
    }
    if (media.blob.size > INLINE_FALLBACK_MAX_BYTES)
      throw new GeminiError("size");
    const data = await blobToBase64(media.blob);
    return { inlineData: { mimeType: media.mimeType, data } };
  }
  return {
    fileData: {
      fileUri: uploaded.file.uri,
      mimeType: uploaded.file.mimeType || media.mimeType,
    },
  };
}

const BLOCKED_REASONS = new Set([
  "SAFETY",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "RECITATION",
  "SPII",
  "OTHER",
]);

export function extractGeminiResponseText(payload: unknown): string {
  if (!payload || typeof payload !== "object")
    throw new GeminiError("malformed");
  const data = payload as {
    promptFeedback?: { blockReason?: string };
    candidates?: {
      finishReason?: string;
      content?: { parts?: { text?: string }[] };
    }[];
  };
  if (data.promptFeedback?.blockReason) throw new GeminiError("blocked");
  const candidate = data.candidates?.[0];
  if (!candidate) throw new GeminiError("malformed");
  if (
    candidate.finishReason &&
    BLOCKED_REASONS.has(candidate.finishReason.toUpperCase())
  )
    throw new GeminiError("blocked");
  if (!Array.isArray(candidate.content?.parts))
    throw new GeminiError("malformed");
  const text = candidate.content.parts
    .map((p) => (typeof p?.text === "string" ? p.text : ""))
    .join("")
    .trim();
  if (!text) throw new GeminiError("malformed");
  return text;
}

export async function verifyGeminiApiKey(
  apiKey: string,
  options?: GeminiClientOptions,
): Promise<{ ok: true }> {
  const key = requireApiKey(apiKey);
  const fetchFn = options?.fetchFn ?? fetch;
  const res = await safeFetch(
    fetchFn,
    `${GEMINI_API_BASE}/v1beta/models?pageSize=1`,
    {
      method: "GET",
      headers: { "x-goog-api-key": key },
    },
    options,
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw classifyHttpError(res.status, errText);
  }
  return { ok: true };
}

async function sendGeminiRequestOnce(
  params: GeminiRequestParams,
): Promise<string> {
  const database = params.options?.database ?? db;
  // Mandatory per-feature device-only consent guard: never send without explicit consent for this feature.
  if (!(await hasAiConsent(params.feature, database))) {
    throw new GeminiError("consent");
  }
  const rawKey =
    params.apiKey !== undefined
      ? params.apiKey
      : await getGeminiApiKey(database);
  const key = requireApiKey(rawKey);
  const model = normalizeGeminiModel(
    params.model ?? (await getGeminiModel(database)),
  );
  const fetchFn = params.options?.fetchFn ?? fetch;
  checkOnline(params.options);

  let uploadedFileName: string | null = null;
  try {
    let contents: GeminiContent[] = params.contents.map((c) => ({
      role: c.role,
      parts: [...c.parts],
    }));

    if (params.media) {
      const mediaPart = await buildMediaPart(
        params.media,
        params.media.displayNamePrefix ?? params.feature,
        key,
        fetchFn,
        (name) => {
          uploadedFileName = name;
        },
        params.options,
      );
      const targetIndex = params.media.attachToContentIndex ?? 0;
      if (!contents[targetIndex]) {
        contents = [{ role: "user", parts: [mediaPart] }, ...contents];
      } else {
        contents[targetIndex] = {
          ...contents[targetIndex],
          parts: [...contents[targetIndex].parts, mediaPart],
        };
      }
    }

    const requestBody: Record<string, unknown> = { contents };
    if (params.systemInstruction) {
      requestBody.systemInstruction = {
        parts: [{ text: params.systemInstruction }],
      };
    }
    const knownThinkingModel =
      model === DEFAULT_GEMINI_MODEL || model === "gemini-3.8-flash";
    if (params.generationConfig || knownThinkingModel) {
      requestBody.generationConfig = {
        ...(knownThinkingModel
          ? {
              thinkingConfig: {
                thinkingLevel: params.feature === "piano" ? "MEDIUM" : "LOW",
              },
            }
          : {}),
        ...params.generationConfig,
      };
    }

    const res = await safeFetch(
      fetchFn,
      `${GEMINI_API_BASE}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      },
      params.options,
      "분석 요청",
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      if (
        params.media?.detectAudioFormatRejection &&
        isAudioFormatRejection(res.status, errText)
      )
        throw new GeminiFormatRejectedError(res.status, errText, "분석 요청");
      throw classifyHttpError(res.status, errText, "분석 요청");
    }
    if (!res.headers.get("content-type")?.includes("text/event-stream")) {
      // Some HTTP intermediaries deliver a single GenerateContentResponse.
      try {
        return extractGeminiResponseText(await res.json());
      } catch (error) {
        if (error instanceof GeminiError) throw error;
        throw new GeminiError("malformed");
      }
    }
    let text = "";
    try {
      if (!res.body) throw new IncompleteGeminiStream();
      await readGeminiStream(res.body, (chunk) => {
        const candidate = chunk.candidates?.[0];
        if (
          chunk.promptFeedback?.blockReason ||
          (candidate?.finishReason &&
            BLOCKED_REASONS.has(candidate.finishReason))
        ) {
          throw new GeminiError("blocked");
        }
        if (candidate?.finishReason === "MAX_TOKENS")
          throw new GeminiError("malformed");
        for (const part of candidate?.content?.parts ?? []) {
          if (!part.thought && typeof part.text === "string") text += part.text;
        }
      });
      if (!text.trim()) throw new GeminiError("malformed");
      return text.trim();
    } catch (error) {
      if (error instanceof GeminiError) throw error;
      const phase = "응답 스트림";
      if (error instanceof InvalidGeminiStream)
        throw Object.assign(new GeminiError("malformed", res.status), {
          phase,
        });
      throw Object.assign(new GeminiError("unknown", res.status), {
        phase,
        network: true,
        browserError: safeBrowserError(error) ?? "IncompleteStream",
      });
    }
  } finally {
    if (uploadedFileName)
      await deleteUploadedFileBestEffort(uploadedFileName, key, fetchFn);
  }
}

const retrySubscribers = new Set<() => void>();
let activeRetries = 0;
export function subscribeToGeminiRetry(callback: () => void) {
  retrySubscribers.add(callback);
  return () => {
    retrySubscribers.delete(callback);
  };
}
export function isGeminiRetrying() {
  return activeRetries > 0;
}
function updateRetries(change: number) {
  activeRetries += change;
  retrySubscribers.forEach((callback) => callback());
}

export function describeGeminiFailure(error: GeminiError, phase = "분석 요청") {
  const cause =
    error.phase === "앱 전환" || error.browserError === "TimeoutError"
      ? error.message
      : error.network
        ? "Gemini에 연결하지 못했습니다."
        : error.code === "unknown" && error.status === 400
          ? "Gemini가 입력 또는 요청 설정을 거부했습니다."
          : error.code === "unknown" && (error.status ?? 0) >= 500
            ? "Gemini 서버에서 일시적인 오류가 발생했습니다."
            : error.message;
  return [
    error.phase ?? phase,
    error.status ? `HTTP ${error.status}` : "HTTP 응답 없음",
    error.googleCode,
    cause,
    error.attemptSummary,
  ]
    .filter(Boolean)
    .join(" · ");
}

export async function sendGeminiRequest(
  params: GeminiRequestParams,
): Promise<string> {
  const model = normalizeGeminiModel(
    params.model ?? (await getGeminiModel(params.options?.database ?? db)),
  );
  const attempts: string[] = [];
  let retrying = false;
  let currentModel = model;
  let preferFiles = false;
  let interrupt: (() => void) | undefined;
  let backgrounded = false;
  function onHidden() {
    backgrounded = true;
    interrupt?.();
  }
  function onVisibility() {
    if (document.visibilityState === "hidden") onHidden();
  }
  if (typeof document !== "undefined")
    document.addEventListener("visibilitychange", onVisibility);
  if (typeof window !== "undefined")
    window.addEventListener("pagehide", onHidden);
  const backgroundFailure = () =>
    Object.assign(new GeminiError("offline"), {
      phase: "앱 전환",
      browserError: "AbortError",
      message: "앱이 백그라운드로 이동해 요청을 중지했습니다.",
    });
  try {
    for (let attempt = 0; ; attempt++) {
      const started = performance.now();
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        if (backgrounded) throw backgroundFailure();
        const cancelled = new Promise<never>((_, reject) => {
          interrupt = () => {
            reject(backgroundFailure());
            controller.abort();
          };
          timer = setTimeout(() => {
            reject(
              Object.assign(new GeminiError("unknown"), {
                phase: "응답 대기",
                network: true,
                browserError: "TimeoutError",
                message: "Gemini 응답 제한 시간이 지났습니다.",
              }),
            );
            controller.abort();
          }, params.options?.attemptTimeoutMs ?? 45000);
        });
        return await Promise.race([
          sendGeminiRequestOnce({
            ...params,
            model: currentModel,
            options: {
              ...params.options,
              signal: controller.signal,
              preferFiles,
            },
          }),
          cancelled,
        ]);
      } catch (error) {
        if (!(error instanceof GeminiError)) throw error;
        attempts.push(
          `${((performance.now() - started) / 1000).toFixed(1)}초${error.browserError ? ` ${error.browserError}` : error.status ? ` HTTP ${error.status}` : ""}`,
        );
        const transient =
          error.network ||
          ((error.status ?? 0) >= 500 && (error.status ?? 0) < 600);
        const alternateEligible =
          error.network ||
          error.status === 503 ||
          error.googleCode === "UNAVAILABLE";
        if (!backgrounded && transient && attempt < 2) {
          if (!retrying) updateRetries(1);
          retrying = true;
          await new Promise((resolve) =>
            setTimeout(resolve, 350 * 2 ** attempt),
          );
          continue;
        }
        if (!backgrounded && alternateEligible && attempt === 2) {
          preferFiles = error.network
            ? Boolean(
                params.media?.mimeType.startsWith("audio/") &&
                params.media.blob.size <= INLINE_MAX_BYTES,
              )
            : false;

          currentModel =
            model === "gemini-3.8-flash"
              ? DEFAULT_GEMINI_MODEL
              : "gemini-3.8-flash";
          continue;
        }
        const failure =
          backgrounded && error.phase !== "앱 전환"
            ? backgroundFailure()
            : error;
        failure.attemptSummary = `${attempts.length}회 (${attempts.join(", ")})`;
        failure.message = describeGeminiFailure(failure);
        throw failure;
      } finally {
        clearTimeout(timer);
        interrupt = undefined;
      }
    }
  } finally {
    if (typeof document !== "undefined")
      document.removeEventListener("visibilitychange", onVisibility);
    if (typeof window !== "undefined")
      window.removeEventListener("pagehide", onHidden);
    if (retrying) updateRetries(-1);
  }
}
