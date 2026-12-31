import "fake-indexeddb/auto";
import Dexie from "dexie";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  base,
  db,
  deleteLocalSecret,
  getLocalSecret,
  getPendingDraftRecording,
  getRecording,
  getUnanalyzedRecordings,
  localDate,
  markRecordingAnalyzed,
  MAX_RECORDINGS,
  MyLifeDB,
  QUOTA_EXCEEDED_USER_MESSAGE,
  RecordingQuotaError,
  saveRecording,
  setLocalSecret,
  v3Names,
  v3Schema,
  type AiFeedback,
} from "../src/data";
import { exportBackup, importBackup, parseBackup } from "../src/backup";
import {
  askPianoFollowUp,
  classifyHttpError,
  DEFAULT_GEMINI_MODEL,
  GEMINI_KEY_SECRET_KEY,
  GeminiError,
  INLINE_FALLBACK_MAX_BYTES,
  INLINE_MAX_BYTES,
  isAudioFormatRejection,
  PIANO_SYSTEM_INSTRUCTION,
  PIANO_UPLOAD_CONSENT_KEY,
  requestPianoFeedback,
  verifyGeminiApiKey,
} from "../src/gemini";
import {
  commitFeedbackSave,
  getPendingFeedbackSaveForRecording,
  listOrphanPendingFeedbackSaves,
  removePendingFeedbackSaveForRecording,
  replaceMemoryDraftPreservingPending,
  setPendingFeedbackSaveForRecording,
  type PendingFeedbackSaveMap,
} from "../src/PianoAiFeedback";
import {
  AUDIO_BITS_PER_SECOND,
  encodeMono16BitWav,
  enterRecordingAudioSession,
  getRecordingConstraints,
  needsWavConversion,
  prepareMediaForGemini,
  seekTargetForTimestamp,
  stripMimeParams,
  VIDEO_BITS_PER_SECOND,
} from "../src/piano-media";
import { defaults, MetroAudio } from "../src/metronome-audio";

const opened: MyLifeDB[] = [];
function makeDb() {
  const d = new MyLifeDB(`piano-ai-${crypto.randomUUID()}`);
  opened.push(d);
  return d;
}

// Runtime-constructed synthetic test key (never commit literal key shapes).
const syntheticApiKey = () =>
  ["AI", "za", "SySynthetic", "0123456789abcdef012345"].join("");

afterEach(async () => {
  vi.unstubAllGlobals();
  await deleteLocalSecret(PIANO_UPLOAD_CONSENT_KEY, db);
  for (const d of opened.splice(0)) {
    d.close();
    await Dexie.delete(d.name);
    await Dexie.delete(`${d.name}-recovery`);
  }
});

describe("D3: audio/video MIME handling, bitrates, audio/m4a direct send & WAV fallback", () => {
  it("keeps audio bitrate <= 128 kbps and 5-min video well under 60 MB, and maps audio/mp4 -> audio/m4a without upfront WAV", async () => {
    expect(AUDIO_BITS_PER_SECOND).toBeLessThanOrEqual(128_000);
    // 5 minutes (300s) at combined audio+video bitrate must stay comfortably under 60 MB
    const estimatedFiveMinBytes =
      ((VIDEO_BITS_PER_SECOND + AUDIO_BITS_PER_SECOND) / 8) * 300;
    expect(estimatedFiveMinBytes).toBeLessThan(60 * 1024 * 1024);

    expect(needsWavConversion("audio", "audio/mp4")).toBe(false);
    expect(needsWavConversion("audio", "audio/mp4;codecs=mp4a.40.2")).toBe(
      false,
    );
    expect(needsWavConversion("audio", "audio/webm;codecs=opus")).toBe(false);
    expect(needsWavConversion("audio", "audio/3gpp")).toBe(true);
    expect(needsWavConversion("video", "video/mp4;codecs=avc1.42E01E")).toBe(
      false,
    );
    expect(stripMimeParams("audio/webm; codecs=opus")).toBe("audio/webm");

    const mp4Blob = new Blob([new Uint8Array([0, 1, 2, 3])], {
      type: "audio/mp4",
    });
    const prepared = await prepareMediaForGemini(
      mp4Blob,
      "audio",
      "audio/mp4;codecs=mp4a.40.2",
    );
    expect(prepared.converted).toBe(false);
    expect(prepared.mimeType).toBe("audio/m4a");
    expect(prepared.canFallbackToWav).toBe(true);
    expect(prepared.blob).toBe(mp4Blob);
  });

  it("converts unknown audio MIME into a valid 16kHz mono 16-bit PCM WAV with RIFF/WAVE header", async () => {
    const sourceRate = 48000;
    const sourceFrames = 24000;
    const left = new Float32Array(sourceFrames);
    const right = new Float32Array(sourceFrames);
    for (let i = 0; i < sourceFrames; i++) {
      const s = Math.sin((2 * Math.PI * 440 * i) / sourceRate) * 0.5;
      left[i] = s;
      right[i] = s;
    }

    class FakeAudioContext {
      async decodeAudioData() {
        return {
          sampleRate: sourceRate,
          duration: sourceFrames / sourceRate,
          numberOfChannels: 2,
          length: sourceFrames,
          getChannelData: (ch: number) => (ch === 0 ? left : right),
        };
      }
      async close() {}
    }
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("OfflineAudioContext", undefined);

    const rawBlob = new Blob([new Uint8Array([0, 1, 2, 3])], {
      type: "audio/3gpp",
    });
    const prepared = await prepareMediaForGemini(
      rawBlob,
      "audio",
      "audio/3gpp",
    );
    expect(prepared.converted).toBe(true);
    expect(prepared.mimeType).toBe("audio/wav");

    const bytes = new Uint8Array(await prepared.blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const ascii = (start: number, len: number) =>
      String.fromCharCode(...bytes.slice(start, start + len));

    expect(ascii(0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
    expect(ascii(8, 4)).toBe("WAVE");
    expect(ascii(12, 4)).toBe("fmt ");
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1); // Mono
    expect(view.getUint32(24, true)).toBe(16000); // 16kHz
    expect(view.getUint32(28, true)).toBe(32000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    expect(ascii(36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(8000 * 2);
    expect(bytes.length).toBe(44 + 8000 * 2);
  });

  it("builds music recording constraints and valid timestamp seek targets", () => {
    expect(getRecordingConstraints("audio")).toEqual({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    });
    expect(getRecordingConstraints("video", "user")).toEqual({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: {
        facingMode: { ideal: "user" },
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
    });
    expect(seekTargetForTimestamp(12, 30)).toBe(10);
    expect(seekTargetForTimestamp(1.5, 30)).toBe(0);
    expect(seekTargetForTimestamp(0, 30)).toBe(0);
    expect(seekTargetForTimestamp(-0.5, 30)).toBeNull();
    expect(seekTargetForTimestamp(31, 30)).toBeNull();
    expect(seekTargetForTimestamp(5, 0)).toBeNull();
  });
});

describe("Gemini API client: D3 resumable/fallback/m4a-retry & R7/R9 error/cleanup rules", () => {
  beforeEach(async () => {
    await setLocalSecret(PIANO_UPLOAD_CONSENT_KEY, "true", db);
  });

  const sampleResult = {
    summary: "전체적으로 안정적인 템포입니다.",
    strengths: ["페달 정리가 깔끔합니다."],
    improvements: [
      {
        startSec: 14,
        issue: "오른손 프레이즈 끝이 조금 급해집니다.",
        practiceTip: "느린 템포로 두 마디씩 끊어 연습해 보세요.",
        reason: "반주가 먼저 나와 선율의 중심이 흔들립니다.",
        check: "같은 부분에서 양손 시작이 세 번 연속 겹치는지 들어 보세요.",
        confidence: "medium",
      },
    ],
    nextPractice: "12~16마디를 70 BPM으로 반복해 보세요.",
  };

  const sampleContext = {
    pieceTitle: "달빛",
    targetBpm: 80,
    focus: "12~16마디",
    mediaKind: "audio" as const,
    durationSec: 40,
  };

  const okCandidateResponse = (text: string) =>
    new Response(
      JSON.stringify({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

  it("sends audio/mp4 directly as audio/m4a in 1 request, and falls back to 16kHz WAV exactly once ONLY on format rejection", async () => {
    const key = syntheticApiKey();
    const mp4Blob = new Blob([new Uint8Array([1, 2, 3, 4])], {
      type: "audio/mp4",
    });

    // Case 1: direct audio/m4a accepted in 1 request
    const directFetch = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        expect(body.contents[0].parts[1].inlineData.mimeType).toBe("audio/m4a");
        return okCandidateResponse(JSON.stringify(sampleResult));
      },
    );
    const directRes = await requestPianoFeedback({
      apiKey: key,
      model: DEFAULT_GEMINI_MODEL,
      blob: mp4Blob,
      mimeType: "audio/mp4",
      context: sampleContext,
      options: { fetchFn: directFetch, isOnline: () => true },
    });
    expect(directRes).toEqual(sampleResult);
    expect(directFetch).toHaveBeenCalledTimes(1);

    // Case 2: format rejection triggers exactly ONE WAV retry with valid RIFF/WAVE header
    const left = new Float32Array(4800);
    class FakeAudioContext {
      async decodeAudioData() {
        return {
          sampleRate: 48000,
          duration: 0.1,
          numberOfChannels: 1,
          length: 4800,
          getChannelData: () => left,
        };
      }
      async close() {}
    }
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("OfflineAudioContext", undefined);

    const seenMimes: string[] = [];
    const retryFetch = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        const inline = body.contents[0].parts[1].inlineData;
        seenMimes.push(inline.mimeType);
        if (seenMimes.length === 1) {
          return new Response(
            JSON.stringify({
              error: { message: "Unsupported MIME type: audio/m4a" },
            }),
            { status: 400 },
          );
        }
        const raw = Uint8Array.from(atob(inline.data), (c) => c.charCodeAt(0));
        expect(String.fromCharCode(...raw.slice(0, 4))).toBe("RIFF");
        expect(String.fromCharCode(...raw.slice(8, 12))).toBe("WAVE");
        return okCandidateResponse(JSON.stringify(sampleResult));
      },
    );

    const retryRes = await requestPianoFeedback({
      apiKey: key,
      model: DEFAULT_GEMINI_MODEL,
      blob: mp4Blob,
      mimeType: "audio/mp4",
      context: sampleContext,
      options: { fetchFn: retryFetch, isOnline: () => true },
    });
    expect(retryRes).toEqual(sampleResult);
    expect(seenMimes).toEqual(["audio/m4a", "audio/wav"]);
    expect(retryFetch).toHaveBeenCalledTimes(2);

    // Case 3 (QA1 observation): Narrow isAudioFormatRejection — unrelated 400 mentioning "(format)" must NOT retry as WAV
    expect(
      isAudioFormatRejection(
        400,
        "Invalid value at 'generation_config.response_schema' (format): invalid",
      ),
    ).toBe(false);
    expect(
      isAudioFormatRejection(400, "Invalid JSON payload received (format)"),
    ).toBe(false);
    expect(
      isAudioFormatRejection(400, "Unsupported MIME type: audio/m4a"),
    ).toBe(true);
    expect(isAudioFormatRejection(415, "Unsupported Media Type")).toBe(true);

    const schemaErrFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: {
              message:
                "Invalid value at 'generation_config.response_schema' (format)",
            },
          }),
          { status: 400 },
        ),
    );
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: mp4Blob,
        mimeType: "audio/mp4",
        context: sampleContext,
        options: { fetchFn: schemaErrFetch, isOnline: () => true },
      }),
    ).rejects.toMatchObject({ code: "unknown" });
    expect(schemaErrFetch).toHaveBeenCalledTimes(1); // Zero auto-retry!
  });

  it("sends API key strictly in x-goog-api-key header, never in URL, and uses inlineData for <= 14 MB", async () => {
    const key = syntheticApiKey();
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchMock = vi.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(url), init });
        return okCandidateResponse(JSON.stringify(sampleResult));
      },
    );

    const wav = encodeMono16BitWav(new Float32Array(1600), 16000);
    const res = await requestPianoFeedback({
      apiKey: key,
      model: DEFAULT_GEMINI_MODEL,
      blob: wav,
      mimeType: "audio/wav",
      context: sampleContext,
      options: { fetchFn: fetchMock, isOnline: () => true },
    });

    expect(res).toEqual(sampleResult);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_GEMINI_MODEL}:streamGenerateContent?alt=sse`,
    );
    expect(calls[0].url).not.toContain(key);
    expect(calls[0].url).not.toContain("key=");
    expect(
      ((calls[0].init?.headers ?? {}) as Record<string, string>)[
        "x-goog-api-key"
      ],
    ).toBe(key);

    const payload = JSON.parse(String(calls[0].init?.body));
    expect(payload.systemInstruction.parts[0].text).toBe(
      PIANO_SYSTEM_INSTRUCTION,
    );
    expect(payload.generationConfig.responseMimeType).toBe("application/json");
    expect(payload.contents[0].parts[1].inlineData.mimeType).toBe("audio/wav");
  });

  it("accepts completely blank practice inputs without inventing piece details", async () => {
    const fetchFn = vi.fn(
      async (_url: URL | Request | string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        const prompt = body.contents[0].parts[0].text;
        for (const field of [
          "곡",
          "작곡가",
          "연습 구간",
          "이번 연주 속도",
          "목표 템포",
          "신경 쓴 점이나 질문",
        ]) {
          expect(prompt).toContain(`${field}: 미지정`);
        }
        expect(
          body.generationConfig.responseSchema.properties.improvements.maxItems,
        ).toBe(3);
        return okCandidateResponse(JSON.stringify(sampleResult));
      },
    );
    await expect(
      requestPianoFeedback({
        apiKey: syntheticApiKey(),
        model: DEFAULT_GEMINI_MODEL,
        blob: new Blob(["mock-audio"]),
        mimeType: "audio/wav",
        context: {
          ...sampleContext,
          pieceTitle: "",
          targetBpm: null,
          focus: "",
        },
        options: { fetchFn },
      }),
    ).resolves.toEqual(sampleResult);
  });

  it("D3: uses Files API resumable upload (> 14 MB), polls PROCESSING -> ACTIVE, calls generateContent, and DELETEs in finally", async () => {
    const key = syntheticApiKey();
    const largeBlob = new Blob([new Uint8Array(INLINE_MAX_BYTES + 1024)], {
      type: "audio/wav",
    });
    const calls: {
      url: string;
      method: string;
      headers: Record<string, string>;
    }[] = [];
    let pollCount = 0;

    const fetchMock = vi.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        const method = init?.method ?? "GET";
        const headers = (init?.headers ?? {}) as Record<string, string>;
        calls.push({ url: u, method, headers });

        if (
          u === "https://generativelanguage.googleapis.com/upload/v1beta/files"
        ) {
          expect(headers["X-Goog-Upload-Protocol"]).toBe("resumable");
          expect(headers["X-Goog-Upload-Command"]).toBe("start");
          expect(headers["X-Goog-Upload-Header-Content-Length"]).toBe(
            String(largeBlob.size),
          );
          expect(headers["X-Goog-Upload-Header-Content-Type"]).toBe(
            "audio/wav",
          );
          expect(headers["x-goog-api-key"]).toBe(key);
          return new Response(null, {
            status: 200,
            headers: {
              "x-goog-upload-url":
                "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=session-1",
            },
          });
        }
        if (u.includes("upload_id=session-1")) {
          expect(headers["X-Goog-Upload-Offset"]).toBe("0");
          expect(headers["X-Goog-Upload-Command"]).toBe("upload, finalize");
          return new Response(
            JSON.stringify({
              file: {
                name: "files/resumable-123",
                uri: "https://generativelanguage.googleapis.com/v1beta/files/resumable-123",
                mimeType: "audio/wav",
                state: "PROCESSING",
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (u.endsWith("/v1beta/files/resumable-123") && method === "GET") {
          pollCount++;
          return new Response(
            JSON.stringify({
              name: "files/resumable-123",
              uri: "https://generativelanguage.googleapis.com/v1beta/files/resumable-123",
              mimeType: "audio/wav",
              state: pollCount >= 2 ? "ACTIVE" : "PROCESSING",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (u.includes(":streamGenerateContent")) {
          const body = JSON.parse(String(init?.body));
          expect(body.contents[0].parts[1]).toEqual({
            fileData: {
              fileUri:
                "https://generativelanguage.googleapis.com/v1beta/files/resumable-123",
              mimeType: "audio/wav",
            },
          });
          return okCandidateResponse(JSON.stringify(sampleResult));
        }
        if (u.endsWith("/v1beta/files/resumable-123") && method === "DELETE") {
          expect(headers["x-goog-api-key"]).toBe(key);
          return new Response(null, { status: 200 });
        }
        throw new Error(`Unexpected request: ${method} ${u}`);
      },
    );

    const result = await requestPianoFeedback({
      apiKey: key,
      model: DEFAULT_GEMINI_MODEL,
      blob: largeBlob,
      mimeType: "audio/wav",
      context: sampleContext,
      options: { fetchFn: fetchMock, pollIntervalMs: 0, isOnline: () => true },
    });

    expect(result.summary).toBe(sampleResult.summary);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST https://generativelanguage.googleapis.com/upload/v1beta/files",
      "POST https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=session-1",
      "GET https://generativelanguage.googleapis.com/v1beta/files/resumable-123",
      "GET https://generativelanguage.googleapis.com/v1beta/files/resumable-123",
      `POST https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_GEMINI_MODEL}:streamGenerateContent?alt=sse`,
      "DELETE https://generativelanguage.googleapis.com/v1beta/files/resumable-123",
    ]);
    for (const c of calls) {
      expect(c.url).not.toContain(key);
    }
  });

  it.each(["server", "network"])(
    "materializes a saved recording without playback and retries a %s failure once",
    async (failure) => {
      const blob = new Blob(["locally saved audio"], { type: "audio/mp4" });
      const read = vi.spyOn(blob, "arrayBuffer");
      const retrieve = vi.fn(async () =>
        okCandidateResponse(JSON.stringify(sampleResult)),
      );
      if (failure === "server")
        retrieve.mockResolvedValueOnce(
          new Response("Unavailable", { status: 503 }),
        );
      else retrieve.mockRejectedValueOnce(new TypeError("Network unavailable"));
      const result = await requestPianoFeedback({
        apiKey: syntheticApiKey(),
        model: DEFAULT_GEMINI_MODEL,
        blob,
        mimeType: blob.type,
        context: sampleContext,
        options: { fetchFn: retrieve },
      });
      expect(result.summary).toBe(sampleResult.summary);
      expect(read).toHaveBeenCalledOnce();
      expect(retrieve).toHaveBeenCalledTimes(2);
    },
  );

  it("shows a sanitized final status and does not send an empty recording", async () => {
    const key = syntheticApiKey();
    const fetchFn = vi.fn(
      async (_url: string | URL | Request) =>
        new Response(
          JSON.stringify({ error: { status: "UNAVAILABLE", message: key } }),
          { status: 503 },
        ),
    );
    const params = {
      apiKey: key,
      model: DEFAULT_GEMINI_MODEL,
      mimeType: "audio/mp4",
      context: sampleContext,
      options: { fetchFn },
    };
    await expect(
      requestPianoFeedback({ ...params, blob: new Blob([]) }),
    ).rejects.toThrow("녹음 읽기");
    expect(fetchFn).not.toHaveBeenCalled();
    await expect(
      requestPianoFeedback({ ...params, blob: new Blob(["audio"]) }),
    ).rejects.toSatisfy((error: Error) => {
      expect(error.message).toContain("분석 요청 · HTTP 503 · UNAVAILABLE");
      expect(error.message).not.toContain(key);
      return true;
    });
    expect(fetchFn).toHaveBeenCalledTimes(4);
    expect(String(fetchFn.mock.calls[3]?.[0])).toContain(
      "gemini-3.5-flash-lite",
    );
  });

  it("D3: falls back to inlineData when x-goog-upload-url is unreadable and size <= 60 MB, and errors with size when > 60 MB", async () => {
    const key = syntheticApiKey();
    const midBlob = new Blob([new Uint8Array(INLINE_MAX_BYTES + 2048)], {
      type: "audio/wav",
    });

    const calls: string[] = [];
    const fallbackFetch = vi.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        calls.push(u);
        if (u.endsWith("/upload/v1beta/files")) {
          // Simulate browser unable to read x-goog-upload-url due to CORS header omission
          return new Response(null, { status: 200 });
        }
        if (u.includes(":streamGenerateContent")) {
          const body = JSON.parse(String(init?.body));
          expect(body.contents[0].parts[1].inlineData.mimeType).toBe(
            "audio/wav",
          );
          return okCandidateResponse(JSON.stringify(sampleResult));
        }
        throw new Error(`Unexpected: ${u}`);
      },
    );

    const res = await requestPianoFeedback({
      apiKey: key,
      model: DEFAULT_GEMINI_MODEL,
      blob: midBlob,
      mimeType: "audio/wav",
      context: sampleContext,
      options: { fetchFn: fallbackFetch, isOnline: () => true },
    });
    expect(res.summary).toBe(sampleResult.summary);
    expect(calls).toEqual([
      "https://generativelanguage.googleapis.com/upload/v1beta/files",
      `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_GEMINI_MODEL}:streamGenerateContent?alt=sse`,
    ]);

    // > 60 MB with missing x-goog-upload-url -> size error (never attempts inlineData)
    const hugeBlob = new Blob([new Uint8Array(INLINE_FALLBACK_MAX_BYTES + 1)], {
      type: "video/mp4",
    });
    const hugeFetch = vi.fn(async () => new Response(null, { status: 200 }));
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: hugeBlob,
        mimeType: "video/mp4",
        context: { ...sampleContext, mediaKind: "video" },
        options: { fetchFn: hugeFetch, isOnline: () => true },
      }),
    ).rejects.toMatchObject({ code: "size" });
    expect(hugeFetch).toHaveBeenCalledTimes(1);
  });

  it("Design Decision 4: NEVER falls back to inlineData on resumable start 500, upload 500, network error, or JSON parse failure", async () => {
    const key = syntheticApiKey();
    const midBlob = new Blob([new Uint8Array(INLINE_MAX_BYTES + 2048)], {
      type: "audio/wav",
    });

    // 1. Resumable start HTTP 500 -> NO inline fallback
    const start500 = vi.fn(
      async () => new Response("Internal error", { status: 500 }),
    );
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: midBlob,
        mimeType: "audio/wav",
        context: sampleContext,
        options: { fetchFn: start500, isOnline: () => true },
      }),
    ).rejects.toMatchObject({ code: "unknown" });
    expect(start500).toHaveBeenCalledTimes(4);

    // 2. Resumable upload HTTP 500 -> NO inline fallback
    const upload500 = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/upload/v1beta/files")) {
        return new Response(null, {
          status: 200,
          headers: {
            "x-goog-upload-url":
              "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=u500",
          },
        });
      }
      return new Response("Upload failed", { status: 500 });
    });
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: midBlob,
        mimeType: "audio/wav",
        context: sampleContext,
        options: { fetchFn: upload500, isOnline: () => true },
      }),
    ).rejects.toMatchObject({ code: "unknown" });
    expect(upload500).toHaveBeenCalledTimes(8); // four start + upload attempts, ZERO generateContent!

    // 3. Resumable network error -> NO inline fallback
    const netErr = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: midBlob,
        mimeType: "audio/wav",
        context: sampleContext,
        options: { fetchFn: netErr, isOnline: () => true },
      }),
    ).rejects.toMatchObject({ code: "unknown" });
    expect(netErr).toHaveBeenCalledTimes(4);

    // 4. Resumable upload JSON parse failure -> malformed, NO inline fallback
    const parseErr = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/upload/v1beta/files")) {
        return new Response(null, {
          status: 200,
          headers: {
            "x-goog-upload-url":
              "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=ubad",
          },
        });
      }
      return new Response("{not-json", { status: 200 });
    });
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: midBlob,
        mimeType: "audio/wav",
        context: sampleContext,
        options: { fetchFn: parseErr, isOnline: () => true },
      }),
    ).rejects.toMatchObject({ code: "malformed" });
    expect(parseErr).toHaveBeenCalledTimes(2);
  });

  it("R9: sends DELETE cleanup even when Files API returns FAILED or PROCESSING poll times out", async () => {
    const key = syntheticApiKey();
    const bigBlob = new Blob([new Uint8Array(INLINE_MAX_BYTES + 100)], {
      type: "audio/wav",
    });

    for (const terminalState of ["FAILED", "PROCESSING"] as const) {
      const methods: string[] = [];
      const fetchMock = vi.fn(
        async (url: string | URL | Request, init?: RequestInit) => {
          const u = String(url);
          const method = init?.method ?? "GET";
          methods.push(`${method} ${u}`);
          if (u.endsWith("/upload/v1beta/files")) {
            return new Response(null, {
              status: 200,
              headers: {
                "x-goog-upload-url":
                  "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=u1",
              },
            });
          }
          if (u.includes("upload_id=u1")) {
            return new Response(
              JSON.stringify({
                file: {
                  name: "files/cleanup-me",
                  uri: "https://generativelanguage.googleapis.com/v1beta/files/cleanup-me",
                  mimeType: "audio/wav",
                  state: "PROCESSING",
                },
              }),
              { status: 200 },
            );
          }
          if (u.endsWith("/v1beta/files/cleanup-me") && method === "GET") {
            return new Response(
              JSON.stringify({
                name: "files/cleanup-me",
                uri: "https://generativelanguage.googleapis.com/v1beta/files/cleanup-me",
                mimeType: "audio/wav",
                state: terminalState,
              }),
              { status: 200 },
            );
          }
          if (u.endsWith("/v1beta/files/cleanup-me") && method === "DELETE") {
            return new Response(null, { status: 200 });
          }
          throw new Error(`Unexpected: ${method} ${u}`);
        },
      );

      await expect(
        requestPianoFeedback({
          apiKey: key,
          model: DEFAULT_GEMINI_MODEL,
          blob: bigBlob,
          mimeType: "audio/wav",
          context: sampleContext,
          options: {
            fetchFn: fetchMock,
            pollIntervalMs: 0,
            maxPollAttempts: 2,
            isOnline: () => true,
          },
        }),
      ).rejects.toMatchObject({ code: "unknown" });

      expect(
        methods.some(
          (m) =>
            m ===
            "DELETE https://generativelanguage.googleapis.com/v1beta/files/cleanup-me",
        ),
      ).toBe(true);
    }
  });

  it("R7: classifies general 400 Invalid JSON payload as unknown (not size), 404 as model error, and all 6 core error types with zero key leakage", async () => {
    const key = syntheticApiKey();
    const tinyWav = encodeMono16BitWav(new Float32Array(160), 16000);

    // R7: General 400 with word "payload" must NOT be misclassified as size error
    const badJsonPayloadErr = classifyHttpError(
      400,
      '{"error":{"message":"Invalid JSON payload received. Unknown name foo"}}',
    );
    expect(badJsonPayloadErr.code).toBe("unknown");

    // R7: 404 missing model gives clear model-check guidance
    const modelNotFoundFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: {
              status: "NOT_FOUND",
              message: "models/bad-model not found",
            },
          }),
          { status: 404 },
        ),
    );
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: "bad-model",
        blob: tinyWav,
        mimeType: "audio/wav",
        context: sampleContext,
        options: { fetchFn: modelNotFoundFetch, isOnline: () => true },
      }),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(GeminiError);
      expect((err as GeminiError).code).toBe("model");
      expect((err as Error).message).toContain("모델");
      expect((err as Error).message).not.toContain(key);
      return true;
    });
    expect(modelNotFoundFetch).toHaveBeenCalledTimes(1);

    // 1. Offline
    const offlineFetch = vi.fn();
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: tinyWav,
        mimeType: "audio/wav",
        context: sampleContext,
        options: { fetchFn: offlineFetch, isOnline: () => false },
      }),
    ).rejects.toMatchObject({ code: "offline" });
    expect(offlineFetch).not.toHaveBeenCalled();

    // 2. Key error (403 echoing key)
    const keyErrFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { message: `Invalid key ${key}` } }),
          { status: 403 },
        ),
    );
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: tinyWav,
        mimeType: "audio/wav",
        context: sampleContext,
        options: { fetchFn: keyErrFetch, isOnline: () => true },
      }),
    ).rejects.toSatisfy((err: unknown) => {
      expect((err as GeminiError).code).toBe("key");
      expect((err as Error).message).not.toContain(key);
      return true;
    });
    expect(keyErrFetch).toHaveBeenCalledTimes(1);

    // 3. Quota exceeded (429)
    const quotaFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED" } }),
          { status: 429 },
        ),
    );
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: tinyWav,
        mimeType: "audio/wav",
        context: sampleContext,
        options: { fetchFn: quotaFetch, isOnline: () => true },
      }),
    ).rejects.toMatchObject({ code: "quota" });
    expect(quotaFetch).toHaveBeenCalledTimes(4);

    // 4. Size exceeded (413)
    const http413Fetch = vi.fn(
      async () =>
        new Response("Request payload size exceeds limit", { status: 413 }),
    );
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: tinyWav,
        mimeType: "audio/wav",
        context: sampleContext,
        options: { fetchFn: http413Fetch, isOnline: () => true },
      }),
    ).rejects.toMatchObject({ code: "size" });
    expect(http413Fetch).toHaveBeenCalledTimes(1);

    // 5. Blocked (SAFETY)
    const blockedFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }),
          { status: 200 },
        ),
    );
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: tinyWav,
        mimeType: "audio/wav",
        context: sampleContext,
        options: { fetchFn: blockedFetch, isOnline: () => true },
      }),
    ).rejects.toMatchObject({ code: "blocked" });

    // 6. Malformed JSON
    const brokenJsonFetch = vi.fn(async () => okCandidateResponse("{broken"));
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: tinyWav,
        mimeType: "audio/wav",
        context: sampleContext,
        options: { fetchFn: brokenJsonFetch, isOnline: () => true },
      }),
    ).rejects.toMatchObject({ code: "malformed" });
  });

  it("verifies API key via /v1beta/models and supports follow-up chat with/without media", async () => {
    const key = syntheticApiKey();
    const verifyFetch = vi.fn(
      async () => new Response(JSON.stringify({ models: [] }), { status: 200 }),
    );
    await expect(
      verifyGeminiApiKey(key, { fetchFn: verifyFetch, isOnline: () => true }),
    ).resolves.toEqual({ ok: true });

    const wav = encodeMono16BitWav(new Float32Array(320), 16000);
    const chatFetch = vi.fn(async () =>
      okCandidateResponse("왼손을 더 가볍게 눌러 보세요."),
    );

    const withMedia = await askPianoFollowUp({
      apiKey: key,
      model: "gemini-3.8-flash",
      context: sampleContext,
      initialResult: sampleResult as AiFeedback["result"],
      history: [],
      question: "왼손이 무거운가요?",
      recording: { blob: wav, mimeType: "audio/wav" },
      options: { fetchFn: chatFetch, isOnline: () => true },
    });
    expect(withMedia.sentWithMedia).toBe(true);
    expect(String(chatFetch.mock.calls[0][0])).toContain(
      "models/gemini-3.8-flash:streamGenerateContent",
    );

    const textOnly = await askPianoFollowUp({
      apiKey: key,
      model: "gemini-3.5-flash-lite",
      context: sampleContext,
      initialResult: sampleResult as AiFeedback["result"],
      history: [],
      question: "녹음 없이도 팁 줄 수 있나요?",
      recording: null,
      options: { fetchFn: chatFetch, isOnline: () => true },
    });
    expect(textOnly.sentWithMedia).toBe(false);
    expect(String(chatFetch.mock.calls[1][0])).toContain(
      "models/gemini-helium:streamGenerateContent",
    );
  });
});

describe("D2 & Security: draft persistence, prioritized 10-cap eviction, QuotaExceededError, migration", () => {
  it("excludes localSecrets and recordings (including pending drafts) from JSON export, and bypasses SW routing for Gemini", async () => {
    const d = makeDb();
    const key = syntheticApiKey();
    const uniqueRecordingMarker = "UNIQUE_RECORDING_BINARY_PAYLOAD_MARKER_999";
    await setLocalSecret(GEMINI_KEY_SECRET_KEY, key, d);

    await saveRecording(
      {
        id: "draft-rec-1",
        blob: new Blob([uniqueRecordingMarker], { type: "audio/webm" }),
        mimeType: "audio/webm",
        durationSec: 12,
        createdAt: new Date().toISOString(),
        draftMeta: {
          pieceId: null,
          targetBpm: 90,
          focus: "미분석 초안",
          mediaKind: "audio",
        },
      },
      d,
    );

    const restoredDraft = await getPendingDraftRecording(d);
    expect(restoredDraft?.id).toBe("draft-rec-1");
    expect(restoredDraft?.draftMeta?.focus).toBe("미분석 초안");

    const exported = await exportBackup(d);
    const serialized = JSON.stringify(exported);
    expect(Object.keys(exported.tables)).not.toContain("recordings");
    expect(Object.keys(exported.tables)).not.toContain("localSecrets");
    expect(serialized).not.toContain(key);
    expect(serialized).not.toContain(uniqueRecordingMarker);
    expect(serialized).not.toContain("미분석 초안");

    await markRecordingAnalyzed("draft-rec-1", d);
    expect(await getPendingDraftRecording(d)).toBeUndefined();

    await deleteLocalSecret(GEMINI_KEY_SECRET_KEY, d);
    expect(await getLocalSecret(GEMINI_KEY_SECRET_KEY, d)).toBe("");

    // Local date helper uses local calendar date (not UTC slice) for near-midnight recordings
    const nearMidnightLocal = new Date(2026, 11, 20, 23, 59, 30);
    expect(localDate(nearMidnightLocal)).toBe("2026-12-20");

    const viteCfg = readFileSync("vite.config.ts", "utf8");
    expect(viteCfg).not.toContain("generativelanguage");
    expect(viteCfg).not.toContain("runtimeCaching");
  });

  it("D2: prioritizes evicting oldest ANALYZED recordings before unanalyzed drafts when exceeding 10 recordings", async () => {
    const d = makeDb();
    // Create 10 recordings:
    // rec-0, rec-1: OLDEST, UNANALYZED drafts (created 10:00, 10:01)
    // rec-2..rec-9: ANALYZED recordings linked to aiFeedbacks (created 10:02..10:09)
    for (let i = 0; i < MAX_RECORDINGS; i++) {
      const ts = new Date(Date.UTC(2026, 11, 29, 10, i, 0)).toISOString();
      const recId = `rec-${i}`;
      const isUnanalyzed = i < 2;
      await saveRecording(
        {
          id: recId,
          blob: new Blob([`audio-${i}`], { type: "audio/webm" }),
          mimeType: "audio/webm",
          durationSec: 15,
          createdAt: ts,
          ...(isUnanalyzed
            ? {
                draftMeta: {
                  pieceId: null,
                  targetBpm: null,
                  focus: `draft-${i}`,
                  mediaKind: "audio" as const,
                },
              }
            : {}),
        },
        d,
      );
      if (!isUnanalyzed) {
        await d.records("aiFeedbacks").add({
          ...base(),
          date: "2026-12-29",
          pieceId: null,
          practiceId: null,
          targetBpm: null,
          focus: `analyzed-${i}`,
          mediaKind: "audio",
          durationSec: 15,
          model: DEFAULT_GEMINI_MODEL,
          result: {
            summary: `피드백 ${i}`,
            strengths: [],
            improvements: [],
            nextPractice: "",
          },
          messages: [],
          recordingId: recId,
        });
      }
    }

    // Add 11th recording (rec-10, unanalyzed) -> MUST evict rec-2 (oldest ANALYZED), NOT rec-0 (oldest unanalyzed)!
    await saveRecording(
      {
        id: "rec-10",
        blob: new Blob(["audio-10"], { type: "audio/webm" }),
        mimeType: "audio/webm",
        durationSec: 15,
        createdAt: new Date(Date.UTC(2026, 11, 29, 10, 10, 0)).toISOString(),
        draftMeta: {
          pieceId: null,
          targetBpm: null,
          focus: "draft-10",
          mediaKind: "audio",
        },
      },
      d,
    );

    expect(await d.recordingsTable().count()).toBe(MAX_RECORDINGS);
    expect(await getRecording("rec-0", d)).toBeDefined(); // Oldest unanalyzed preserved!
    expect(await getRecording("rec-1", d)).toBeDefined();
    expect(await getRecording("rec-2", d)).toBeUndefined(); // Oldest analyzed evicted first!
    expect(await getRecording("rec-3", d)).toBeDefined();
    expect(await d.records("aiFeedbacks").count()).toBe(8); // Feedback text remains intact!
  });

  it("D2: handles QuotaExceededError with exact Korean message without altering existing records", async () => {
    const d = makeDb();
    const existingFeedback: AiFeedback = {
      ...base(),
      date: "2026-12-29",
      pieceId: null,
      practiceId: null,
      targetBpm: 80,
      focus: "기존 피드백",
      mediaKind: "audio",
      durationSec: 20,
      model: DEFAULT_GEMINI_MODEL,
      result: {
        summary: "유지되어야 하는 피드백",
        strengths: [],
        improvements: [],
        nextPractice: "",
      },
      messages: [],
      recordingId: "existing-rec",
    };
    await d.records("aiFeedbacks").add(existingFeedback);
    await saveRecording(
      {
        id: "existing-rec",
        blob: new Blob(["ok"], { type: "audio/webm" }),
        mimeType: "audio/webm",
        durationSec: 20,
        createdAt: new Date().toISOString(),
      },
      d,
    );

    const quotaErr = Object.assign(new Error("Quota exceeded"), {
      name: "QuotaExceededError",
    });
    const spy = vi.spyOn(d, "transaction").mockRejectedValueOnce(quotaErr);

    await expect(
      saveRecording(
        {
          id: "too-big-rec",
          blob: new Blob(["overflow"], { type: "audio/webm" }),
          mimeType: "audio/webm",
          durationSec: 30,
          createdAt: new Date().toISOString(),
        },
        d,
      ),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(RecordingQuotaError);
      expect((err as Error).message).toContain(QUOTA_EXCEEDED_USER_MESSAGE);
      return true;
    });
    spy.mockRestore();

    expect(await d.records("aiFeedbacks").get(existingFeedback.id)).toEqual(
      existingFeedback,
    );
    expect(await getRecording("existing-rec", d)).toBeDefined();
  });

  it("upgrades an actual v3 DB to v8 preserving all data, and restores v3 backup without aiFeedbacks", async () => {
    const name = `v3-upgrade-${crypto.randomUUID()}`;
    const v3 = new Dexie(name);
    v3.version(3).stores(v3Schema);
    const piece = {
      ...base(),
      title: "녹턴",
      composer: "쇼팽",
      status: "연습 중",
      targetBpm: 72,
    };
    await v3.table("pianoPieces").add(piece);
    await v3.table("settings").add({ ...base(), key: "unit", value: "kg" });
    v3.close();

    const upgraded = new MyLifeDB(name);
    opened.push(upgraded);
    await upgraded.open();
    expect(upgraded.verno).toBe(9);
    expect(await upgraded.records("pianoPieces").get(piece.id)).toEqual(piece);

    const key = syntheticApiKey();
    await setLocalSecret(GEMINI_KEY_SECRET_KEY, key, upgraded);
    await saveRecording(
      {
        id: "keep-local-rec",
        blob: new Blob(["local-audio"], { type: "audio/wav" }),
        mimeType: "audio/wav",
        durationSec: 10,
        createdAt: new Date().toISOString(),
      },
      upgraded,
    );

    const v3Backup = {
      app: "mylife",
      schemaVersion: 3,
      exportedAt: new Date().toISOString(),
      tables: Object.fromEntries(v3Names.map((n) => [n, [] as unknown[]])),
    };
    v3Backup.tables.pianoPieces = [piece];
    expect(parseBackup(JSON.stringify(v3Backup)).tables.aiFeedbacks).toEqual(
      [],
    );
    await importBackup(JSON.stringify(v3Backup), upgraded);

    expect(await upgraded.records("pianoPieces").toArray()).toEqual([piece]);
    expect(await getLocalSecret(GEMINI_KEY_SECRET_KEY, upgraded)).toBe(key);
    expect(await getRecording("keep-local-rec", upgraded)).toBeDefined();
  });
});

describe("Metronome + recording audioSession handoff", () => {
  it("switches audioSession from playback to play-and-record during recording and restores playback afterwards", async () => {
    const resume = vi.fn(async () => {});
    const startedNodes = vi.fn();
    class FakeContext {
      state = "running";
      currentTime = 0;
      sampleRate = 48000;
      destination = {};
      onstatechange: (() => void) | null = null;
      resume = resume;
      close = async () => {};
      createBuffer(_channels: number, length: number, rate: number) {
        return { duration: length / rate, copyToChannel: () => {} };
      }
      createBufferSource() {
        return {
          buffer: null,
          onended: null,
          connect: () => {},
          disconnect: () => {},
          addEventListener: () => {},
          start: startedNodes,
          stop: () => {},
        };
      }
    }
    const session = { type: "auto" };
    vi.stubGlobal("AudioContext", FakeContext);
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal(
      "document",
      Object.assign(new EventTarget(), { visibilityState: "visible" }),
    );
    vi.stubGlobal("navigator", { audioSession: session });

    const metro = new MetroAudio(
      () => defaults,
      () => {},
      () => {},
    );
    expect(session.type).toBe("playback");
    metro.close();

    const restore = enterRecordingAudioSession();
    expect(session.type).toBe("play-and-record");
    restore();
    expect(session.type).toBe("playback");

    const metroAfter = new MetroAudio(
      () => defaults,
      () => {},
      () => {},
    );
    expect(session.type).toBe("playback");
    await metroAfter.start();
    expect(metroAfter.active).toBe(true);
    expect(startedNodes).toHaveBeenCalled();
    metroAfter.close();

    expect(db.name).toBe("mylife");
  });
});

describe("QA2 fixes: save-failure preservation, response_mime_type no-WAV-retry, device-only consent", () => {
  const sampleResult: AiFeedback["result"] = {
    summary: "차분한 템포로 연주했습니다.",
    strengths: ["박자가 안정적입니다."],
    improvements: [
      {
        startSec: 5,
        issue: "왼손이 약간 큽니다.",
        practiceTip: "왼손만 약하게 연습해 보세요.",
        confidence: "medium",
      },
    ],
    nextPractice: "1~8마디를 천천히 반복해 보세요.",
  };

  const sampleContext = {
    pieceTitle: "달빛",
    targetBpm: 80,
    focus: "1~8마디",
    mediaKind: "audio" as const,
    durationSec: 30,
  };

  it("QA2-1: keeps memory-only & persisted drafts unanalyzed on aiFeedbacks save failure, and allows retry-save without re-sending", async () => {
    expect(typeof commitFeedbackSave).toBe("function");

    // Case A: memory-only draft (persisted: false) when aiFeedbacks save fails then succeeds on retry
    const memoryFeedback: AiFeedback = {
      ...base(),
      date: "2026-12-30",
      pieceId: null,
      practiceId: null,
      targetBpm: 80,
      focus: "메모리 녹음",
      mediaKind: "audio",
      durationSec: 20,
      model: DEFAULT_GEMINI_MODEL,
      result: sampleResult,
      messages: [],
      recordingId: null,
    };
    const events: string[] = [];
    let releasedId: string | null = null;
    const quotaErr = Object.assign(new Error("QuotaExceededError"), {
      name: "QuotaExceededError",
    });

    await expect(
      commitFeedbackSave({
        feedback: memoryFeedback,
        draft: { id: "mem-draft-1", persisted: false },
        saveFeedback: async () => {
          events.push("save-fail");
          throw quotaErr;
        },
        markAnalyzed: async () => {
          events.push("mark");
        },
        releaseMemoryDraft: (id) => {
          events.push("release");
          releasedId = id;
        },
      }),
    ).rejects.toThrow("QuotaExceededError");

    // Temporary memory recording MUST NOT be released on save failure
    expect(releasedId).toBeNull();
    expect(events).toEqual(["save-fail"]);

    // Retry saving the ALREADY-RECEIVED feedback (0 AI re-sends) -> succeeds, THEN releases memory draft
    const savedRows: AiFeedback[] = [];
    await commitFeedbackSave({
      feedback: memoryFeedback,
      draft: { id: "mem-draft-1", persisted: false },
      saveFeedback: async (row) => {
        events.push("save-ok");
        savedRows.push(row);
      },
      markAnalyzed: async () => {
        events.push("mark");
      },
      releaseMemoryDraft: (id) => {
        events.push("release");
        releasedId = id;
      },
    });
    expect(savedRows).toEqual([memoryFeedback]);
    expect(releasedId).toBe("mem-draft-1");
    expect(events).toEqual(["save-fail", "save-ok", "release"]);

    // Case B: persisted draft (persisted: true) in real MyLifeDB stays in unanalyzed list on save failure
    const d = makeDb();
    await saveRecording(
      {
        id: "persisted-draft-1",
        blob: new Blob(["audio"], { type: "audio/wav" }),
        mimeType: "audio/wav",
        durationSec: 20,
        createdAt: new Date().toISOString(),
        draftMeta: {
          pieceId: null,
          targetBpm: 80,
          focus: "저장된 녹음",
          mediaKind: "audio",
        },
      },
      d,
    );
    const persistedFeedback: AiFeedback = {
      ...memoryFeedback,
      id: crypto.randomUUID(),
      recordingId: "persisted-draft-1",
    };

    await expect(
      commitFeedbackSave({
        feedback: persistedFeedback,
        draft: { id: "persisted-draft-1", persisted: true },
        saveFeedback: async () => {
          throw quotaErr;
        },
        markAnalyzed: (id) => markRecordingAnalyzed(id, d),
        releaseMemoryDraft: () => {},
      }),
    ).rejects.toThrow("QuotaExceededError");

    // Recording must STILL appear in unanalyzed list!
    expect((await getUnanalyzedRecordings(d)).map((r) => r.id)).toEqual([
      "persisted-draft-1",
    ]);

    // Retry save succeeds -> THEN marks analyzed and removes from unanalyzed list
    await commitFeedbackSave({
      feedback: persistedFeedback,
      draft: { id: "persisted-draft-1", persisted: true },
      saveFeedback: async (row) => {
        await d.records("aiFeedbacks").put(row);
      },
      markAnalyzed: (id) => markRecordingAnalyzed(id, d),
      releaseMemoryDraft: () => {},
    });
    expect(await getUnanalyzedRecordings(d)).toEqual([]);
    expect(await d.records("aiFeedbacks").get(persistedFeedback.id)).toEqual(
      persistedFeedback,
    );
  });

  it("QA2-2: never treats response_mime_type or generic output MIME errors as audio format rejection (no WAV retry)", async () => {
    expect(
      isAudioFormatRejection(
        400,
        "Invalid value at 'generation_config.response_mime_type': unsupported mime type",
      ),
    ).toBe(false);
    expect(
      isAudioFormatRejection(
        400,
        "JSON mode is not enabled: responseMimeType application/json is unsupported",
      ),
    ).toBe(false);
    expect(
      isAudioFormatRejection(400, "Unsupported MIME type: application/json"),
    ).toBe(false);
    expect(
      isAudioFormatRejection(400, "Unsupported MIME type: text/plain"),
    ).toBe(false);
    expect(isAudioFormatRejection(400, "Invalid MIME type")).toBe(false);
    expect(
      isAudioFormatRejection(400, "Unsupported MIME type: audio/m4a"),
    ).toBe(true);
    expect(
      isAudioFormatRejection(400, "Unsupported audio codec in input"),
    ).toBe(true);

    const key = syntheticApiKey();
    const mp4Blob = new Blob([new Uint8Array([1, 2, 3, 4])], {
      type: "audio/mp4",
    });
    const d = makeDb();
    await setLocalSecret("aiConsent:piano", "true", d);
    const responseMimeErrFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: {
              message:
                "Invalid value at 'generation_config.response_mime_type': unsupported mime type",
            },
          }),
          { status: 400 },
        ),
    );
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: mp4Blob,
        mimeType: "audio/mp4",
        context: sampleContext,
        options: {
          fetchFn: responseMimeErrFetch,
          isOnline: () => true,
          database: d,
        },
      }),
    ).rejects.toMatchObject({ code: "unknown" });
    expect(responseMimeErrFetch).toHaveBeenCalledTimes(1);
  });

  it("QA2-3: excludes upload consent from export/restore and enforces local consent on ALL send paths including follow-up chat", async () => {
    const d = makeDb();
    // Even if legacy settings row exists, exportBackup must NEVER include it
    await d.records("settings").add({
      ...base(),
      key: "geminiUploadConsent",
      value: "true",
    });
    await setLocalSecret("aiConsent:piano", "true", d);

    const exported = await exportBackup(d);
    expect(
      exported.tables.settings.some((s) => s.key === "geminiUploadConsent"),
    ).toBe(false);
    expect(JSON.stringify(exported)).not.toContain("geminiUploadConsent");
    expect(JSON.stringify(exported)).not.toContain("aiConsent:piano");

    // Restoring an old backup that HAS geminiUploadConsent must strip it and NOT grant consent on a fresh device
    const freshDevice = makeDb();
    const legacyBackup = structuredClone(exported);
    legacyBackup.tables.settings.push({
      ...base(),
      key: "geminiUploadConsent",
      value: "true",
    });
    const parsed = parseBackup(JSON.stringify(legacyBackup));
    expect(
      parsed.tables.settings.some((s) => s.key === "geminiUploadConsent"),
    ).toBe(false);
    await importBackup(JSON.stringify(legacyBackup), freshDevice);
    expect(
      await freshDevice
        .records("settings")
        .where("key")
        .equals("geminiUploadConsent")
        .count(),
    ).toBe(0);
    expect(await getLocalSecret("aiConsent:piano", freshDevice)).toBe("");

    // Without consent on freshDevice, BOTH requestPianoFeedback AND askPianoFollowUp must refuse with 0 fetch calls!
    const key = syntheticApiKey();
    const wav = encodeMono16BitWav(new Float32Array(160), 16000);
    const neverCalledFetch = vi.fn();

    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: wav,
        mimeType: "audio/wav",
        context: sampleContext,
        options: {
          fetchFn: neverCalledFetch,
          isOnline: () => true,
          database: freshDevice,
        },
      }),
    ).rejects.toMatchObject({ code: "consent" });

    await expect(
      askPianoFollowUp({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        context: sampleContext,
        initialResult: sampleResult,
        history: [],
        question: "후속 질문 테스트",
        recording: null,
        options: {
          fetchFn: neverCalledFetch,
          isOnline: () => true,
          database: freshDevice,
        },
      }),
    ).rejects.toMatchObject({ code: "consent" });

    expect(neverCalledFetch).not.toHaveBeenCalled();
  });

  it("QA2-recheck-1: keeps pending saves per recordingId across other saves and preserves unsaved feedback text when temp memory draft is replaced", async () => {
    const fbA: AiFeedback = {
      ...base(),
      date: "2026-12-30",
      pieceId: null,
      practiceId: null,
      targetBpm: 80,
      focus: "녹음 A",
      mediaKind: "audio",
      durationSec: 20,
      model: DEFAULT_GEMINI_MODEL,
      result: { ...sampleResult, summary: "녹음 A의 미저장 결과" },
      messages: [],
      recordingId: null,
    };
    const fbB: AiFeedback = {
      ...base(),
      date: "2026-12-30",
      pieceId: null,
      practiceId: null,
      targetBpm: 90,
      focus: "녹음 B",
      mediaKind: "audio",
      durationSec: 25,
      model: DEFAULT_GEMINI_MODEL,
      result: { ...sampleResult, summary: "녹음 B의 저장 성공 결과" },
      messages: [],
      recordingId: "rec-B",
    };

    const quotaErr = Object.assign(new Error("QuotaExceededError"), {
      name: "QuotaExceededError",
    });

    // 1. Temp recording A save fails -> stored under rec-A
    let pendingSaves: PendingFeedbackSaveMap = {};
    await expect(
      commitFeedbackSave({
        feedback: fbA,
        draft: { id: "rec-A", persisted: false },
        saveFeedback: async () => {
          throw quotaErr;
        },
        markAnalyzed: async () => {},
        releaseMemoryDraft: () => {},
      }),
    ).rejects.toThrow("QuotaExceededError");
    pendingSaves = setPendingFeedbackSaveForRecording(pendingSaves, {
      recordingId: "rec-A",
      feedback: fbA,
      persistedDraft: false,
    });

    // 2. Close A -> Recording B saves successfully -> ONLY rec-B is cleared; rec-A remains retry-savable
    const savedRows: AiFeedback[] = [];
    await commitFeedbackSave({
      feedback: fbB,
      draft: { id: "rec-B", persisted: true },
      saveFeedback: async (row) => {
        savedRows.push(row);
      },
      markAnalyzed: async () => {},
      releaseMemoryDraft: () => {},
    });
    pendingSaves = removePendingFeedbackSaveForRecording(pendingSaves, "rec-B");
    expect(
      getPendingFeedbackSaveForRecording(pendingSaves, "rec-A")?.feedback.result
        .summary,
    ).toBe("녹음 A의 미저장 결과");

    // 3. Temp memory recording A is replaced by new temp recording C (1-cap) -> A's unsaved feedback text MUST survive as orphan pending item!
    const recA = {
      id: "rec-A",
      blob: new Blob(["a"], { type: "audio/wav" }),
      mimeType: "audio/wav",
      durationSec: 20,
      createdAt: "2026-12-30T10:00:00.000Z",
    };
    const recC = {
      id: "rec-C",
      blob: new Blob(["c"], { type: "audio/wav" }),
      mimeType: "audio/wav",
      durationSec: 15,
      createdAt: "2026-12-30T10:05:00.000Z",
    };
    const replaced = replaceMemoryDraftPreservingPending({
      currentMemoryDraft: recA,
      nextMemoryDraft: recC,
      pendingSaves,
    });
    expect(replaced.memoryDraft.id).toBe("rec-C");
    expect(replaced.replacedPrevious).toBe(true);
    expect(replaced.preservedPreviousPending).toBe(true);
    pendingSaves = replaced.pendingSaves;

    expect(
      getPendingFeedbackSaveForRecording(pendingSaves, "rec-A")?.feedback.result
        .summary,
    ).toBe("녹음 A의 미저장 결과");
    const orphans = listOrphanPendingFeedbackSaves({
      pendingSaves,
      memoryDraftId: replaced.memoryDraft.id,
      unanalyzedRecordingIds: [],
    });
    expect(orphans.map((o) => o.recordingId)).toEqual(["rec-A"]);

    // 4. Retry-save A without re-calling Gemini -> succeeds and clears ONLY rec-A
    const pendingA = getPendingFeedbackSaveForRecording(pendingSaves, "rec-A")!;
    await commitFeedbackSave({
      feedback: pendingA.feedback,
      draft: { id: pendingA.recordingId, persisted: pendingA.persistedDraft },
      saveFeedback: async (row) => {
        savedRows.push(row);
      },
      markAnalyzed: async () => {},
      releaseMemoryDraft: () => {},
    });
    pendingSaves = removePendingFeedbackSaveForRecording(pendingSaves, "rec-A");
    expect(savedRows.map((r) => r.result.summary)).toEqual([
      "녹음 B의 저장 성공 결과",
      "녹음 A의 미저장 결과",
    ]);
    expect(
      getPendingFeedbackSaveForRecording(pendingSaves, "rec-A"),
    ).toBeNull();
  });

  it("rejects output audio errors without WAV fallback", () => {
    expect(
      isAudioFormatRejection(400, "Output audio format is not supported"),
    ).toBe(false);
  });
  it("QA2-recheck-2: narrows isAudioFormatRejection to explicit format/mime/container/codec rejections only (never Invalid audio duration)", async () => {
    // Non-format audio errors must NOT be classified as audio format rejections
    expect(isAudioFormatRejection(400, "Invalid audio duration")).toBe(false);
    expect(
      isAudioFormatRejection(400, "Unsupported audio duration: exceeds limit"),
    ).toBe(false);
    expect(isAudioFormatRejection(400, "Invalid audio length")).toBe(false);
    expect(isAudioFormatRejection(400, "Invalid audio size")).toBe(false);
    expect(isAudioFormatRejection(400, "Invalid audio input")).toBe(false);
    expect(isAudioFormatRejection(400, "Invalid duration for audio/m4a")).toBe(
      false,
    );
    expect(
      isAudioFormatRejection(400, "audio/m4a exceeds maximum duration"),
    ).toBe(false);
    expect(
      isAudioFormatRejection(
        400,
        "Invalid audio duration (expected format: seconds)",
      ),
    ).toBe(false);

    // Explicit audio input format/mime/container/codec rejections must remain true
    expect(
      isAudioFormatRejection(400, "Unsupported MIME type: audio/m4a"),
    ).toBe(true);
    expect(isAudioFormatRejection(400, "Invalid MIME type: audio/mp4")).toBe(
      true,
    );
    expect(
      isAudioFormatRejection(400, "MIME type audio/m4a is not supported"),
    ).toBe(true);
    expect(isAudioFormatRejection(400, "Invalid audio format")).toBe(true);
    expect(isAudioFormatRejection(400, "Audio format is not supported")).toBe(
      true,
    );
    expect(isAudioFormatRejection(400, "Unsupported audio container")).toBe(
      true,
    );
    expect(
      isAudioFormatRejection(400, "Unsupported audio codec in input"),
    ).toBe(true);
    expect(
      isAudioFormatRejection(400, "Audio codec mp4a is not supported"),
    ).toBe(true);
    expect(isAudioFormatRejection(415, "Unsupported Media Type")).toBe(true);
  });
  it.each([
    "Invalid audio duration",
    "Output audio format is not supported",
    "Unsupported response audio codec",
    "Unsupported output MIME type: audio/m4a",
  ])("does not resend audio for %s", async (message) => {
    const key = syntheticApiKey();
    const mp4Blob = new Blob([new Uint8Array([1, 2, 3, 4])], {
      type: "audio/mp4",
    });
    const d = makeDb();
    await setLocalSecret("aiConsent:piano", "true", d);
    const rejectedFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { message },
          }),
          { status: 400 },
        ),
    );
    await expect(
      requestPianoFeedback({
        apiKey: key,
        model: DEFAULT_GEMINI_MODEL,
        blob: mp4Blob,
        mimeType: "audio/mp4",
        context: sampleContext,
        options: {
          fetchFn: rejectedFetch,
          isOnline: () => true,
          database: d,
        },
      }),
    ).rejects.toMatchObject({ code: "unknown" });
    expect(rejectedFetch).toHaveBeenCalledTimes(1);
  });

  it("passes filled inputs and coaching details into follow-up chat and restores legacy & new backups", async () => {
    const key = syntheticApiKey();
    const d = makeDb();
    await setLocalSecret("aiConsent:piano", "true", d);
    let capturedBody: { contents: Array<{ parts: Array<{ text: string }> }> } | null = null;
    const followUpFetch = vi.fn(
      async (_url: URL | Request | string, init?: RequestInit) => {
        capturedBody = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  parts: [{ text: "왼손만 60 BPM에서 세 번 맞춰 보세요." }],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    );
    await askPianoFollowUp({
      apiKey: key,
      model: DEFAULT_GEMINI_MODEL,
      context: {
        pieceTitle: "달빛",
        composer: "드뷔시",
        section: "12~16마디",
        playedBpm: 72,
        targetBpm: 96,
        focus: "왼손 균형",
        mediaKind: "audio",
        durationSec: 20,
      },
      initialResult: {
        summary: "왼손 균형 점검",
        strengths: ["오른손 음색이 부드럽습니다."],
        improvements: [
          {
            startSec: 14,
            issue: "왼손 반주가 빠릅니다.",
            reason: "반주가 먼저 나와 선율의 중심이 흔들립니다.",
            practiceTip: "60 BPM에서 왼손만 3회 연습하세요.",
            check: "같은 부분에서 양손 시작이 세 번 연속 겹치는지 들어 보세요.",
            confidence: "medium",
          },
        ],
        nextPractice: "0~5분 왼손, 5~10분 양손 60 BPM.",
      },
      history: [],
      question: "어느 손부터 맞추면 좋을까요?",
      recording: null,
      options: { fetchFn: followUpFetch, isOnline: () => true, database: d },
    });
    expect(followUpFetch).toHaveBeenCalledOnce();
    const userContext = capturedBody!.contents[0].parts[0].text;
    const modelSummary = capturedBody!.contents[1].parts[0].text;
    expect(userContext).toContain("작곡가: 드뷔시");
    expect(userContext).toContain("연습 구간: 12~16마디");
    expect(userContext).toContain("이번 연주 속도: 72 BPM");
    expect(userContext).toContain("목표 템포: 96 BPM");
    expect(userContext).toContain("신경 쓴 점이나 질문: 왼손 균형");
    expect(modelSummary).toContain(
      "영향: 반주가 먼저 나와 선율의 중심이 흔들립니다.",
    );
    expect(modelSummary).toContain(
      "확인: 같은 부분에서 양손 시작이 세 번 연속 겹치는지 들어 보세요.",
    );

    // Legacy v7 backup without new optional coaching fields parses and restores cleanly
    const legacyBase = await exportBackup(d);
    const legacyJson = JSON.stringify({
      ...legacyBase,
      schemaVersion: 7,
      tables: {
        ...legacyBase.tables,
        aiFeedbacks: [
          {
            ...base(),
            date: "2026-01-02",
            pieceId: null,
            practiceId: null,
            targetBpm: 80,
            focus: "예전 메모",
            mediaKind: "audio",
            durationSec: 12,
            model: "gemini-helium",
            result: {
              summary: "예전 요약",
              strengths: ["예전 장점"],
              improvements: [
                {
                  startSec: 3,
                  issue: "예전 지적",
                  practiceTip: "천천히 연습",
                  confidence: "low",
                },
              ],
              nextPractice: "느리게 연습",
            },
            messages: [],
            recordingId: null,
          },
        ],
      },
    });
    parseBackup(legacyJson);
    await importBackup(legacyJson, d);
    expect((await d.records("aiFeedbacks").toArray())[0]?.result.summary).toBe(
      "예전 요약",
    );

    // New v8 backup with optional coaching fields round-trips cleanly
    await d.records("aiFeedbacks").add({
      ...base(),
      date: "2026-01-03",
      pieceId: null,
      practiceId: null,
      pieceTitle: "달빛",
      composer: "드뷔시",
      section: "12~16마디",
      playedBpm: 72,
      targetBpm: 96,
      focus: "왼손 균형",
      mediaKind: "audio",
      durationSec: 20,
      model: "gemini-3.8-flash",
      result: {
        summary: "새 요약",
        strengths: ["새 장점"],
        improvements: [
          {
            startSec: 5,
            issue: "새 지적",
            reason: "선율이 묻힘",
            practiceTip: "60 BPM 3회",
            check: "세 번 연속 균형 유지",
            confidence: "high",
          },
        ],
        nextPractice: "10분 계획",
      },
      messages: [],
      recordingId: null,
    });
    const exported = await exportBackup(d);
    const roundTripped = parseBackup(JSON.stringify(exported));
    const newRow = roundTripped.tables.aiFeedbacks.find(
      (r) => r.result.summary === "새 요약",
    );
    expect(newRow?.composer).toBe("드뷔시");
    expect(newRow?.section).toBe("12~16마디");
    expect(newRow?.playedBpm).toBe(72);
    expect(newRow?.result.improvements[0]?.reason).toBe("선율이 묻힘");
    expect(newRow?.result.improvements[0]?.check).toBe("세 번 연속 균형 유지");
  });
});
