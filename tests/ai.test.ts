import "fake-indexeddb/auto";
import Dexie from "dexie";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AI_CONSENT_SECRET_KEYS,
  AI_FEATURES,
  classifyHttpError,
  clearGeminiApiKey,
  DEFAULT_GEMINI_MODEL,
  extractGeminiResponseText,
  GeminiError,
  getGeminiApiKey,
  getGeminiModel,
  getGeminiRequestProgress,
  subscribeToGeminiRetry,
  grantAiConsent,
  hasAiConsent,
  normalizeGeminiModel,
  revokeAiConsent,
  saveGeminiApiKey,
  sendGeminiRequest,
  setGeminiModel,
  verifyGeminiApiKey,
} from "../src/ai";
import { exportBackup, importBackup } from "../src/backup";
import { base, MyLifeDB } from "../src/data";

const opened: MyLifeDB[] = [];
function makeDb() {
  const d = new MyLifeDB(`shared-ai-${crypto.randomUUID()}`);
  opened.push(d);
  return d;
}

const syntheticApiKey = () =>
  ["AI", "za", "SySharedAi", "0123456789abcdef012345"].join("");

afterEach(async () => {
  vi.unstubAllGlobals();
  for (const d of opened.splice(0)) {
    d.close();
    await Dexie.delete(d.name);
    await Dexie.delete(`${d.name}-recovery`);
  }
});

describe("Shared AI module (src/ai.ts): feature-independent key, model, consent & transport", () => {
  it("has zero dependency on piano-specific modules", () => {
    const source = readFileSync("src/ai.ts", "utf8");
    expect(source).not.toMatch(
      /piano-media|PianoAiFeedback|\bPIANO_SYSTEM_INSTRUCTION\b/,
    );
    expect(AI_FEATURES).toEqual(["piano", "meal", "language"]);
  });

  it("stores consent separately per feature (piano / meal / language) and excludes all consent from backup/restore", async () => {
    const d = makeDb();

    // Initially none consented
    for (const feature of AI_FEATURES) {
      expect(await hasAiConsent(feature, d)).toBe(false);
    }

    // Granting piano must NOT grant meal or language
    await grantAiConsent("piano", d);
    expect(await hasAiConsent("piano", d)).toBe(true);
    expect(await hasAiConsent("meal", d)).toBe(false);
    expect(await hasAiConsent("language", d)).toBe(false);

    // Granting meal must NOT grant language; revoking piano must keep meal
    await grantAiConsent("meal", d);
    await revokeAiConsent("piano", d);
    expect(await hasAiConsent("piano", d)).toBe(false);
    expect(await hasAiConsent("meal", d)).toBe(true);
    expect(await hasAiConsent("language", d)).toBe(false);

    // Granting language is independent
    await grantAiConsent("language", d);
    expect(await hasAiConsent("language", d)).toBe(true);

    // Backup must NEVER contain any feature consent key
    const exported = await exportBackup(d);
    const json = JSON.stringify(exported);
    for (const key of Object.values(AI_CONSENT_SECRET_KEYS)) {
      expect(json).not.toContain(key);
    }

    // Restoring a backup containing spoofed consent rows in settings must NOT grant consent on a new device
    const spoofed = structuredClone(exported);
    for (const key of Object.values(AI_CONSENT_SECRET_KEYS)) {
      spoofed.tables.settings.push({ ...base(), key, value: "true" });
    }
    const fresh = makeDb();
    await importBackup(JSON.stringify(spoofed), fresh);
    for (const feature of AI_FEATURES) {
      expect(await hasAiConsent(feature, fresh)).toBe(false);
    }
    expect(
      (await fresh.records("settings").toArray()).some((s) =>
        s.key.startsWith("aiConsent:"),
      ),
    ).toBe(false);
  });

  it("blocks sendGeminiRequest with zero fetch calls whenever that specific feature lacks consent", async () => {
    const d = makeDb();
    const key = syntheticApiKey();
    await saveGeminiApiKey(key, d);
    // Consent ONLY piano
    await grantAiConsent("piano", d);

    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            candidates: [
              { finishReason: "STOP", content: { parts: [{ text: "ok" }] } },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );

    // meal and language MUST be blocked even though piano is consented
    for (const unconsentedFeature of ["meal", "language"] as const) {
      await expect(
        sendGeminiRequest({
          feature: unconsentedFeature,
          contents: [{ role: "user", parts: [{ text: "hello" }] }],
          options: { fetchFn: fetchMock, isOnline: () => true, database: d },
        }),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(GeminiError);
        expect((err as GeminiError).code).toBe("consent");
        return true;
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();

    // After granting meal consent, meal succeeds while language stays blocked
    await grantAiConsent("meal", d);
    const mealReply = await sendGeminiRequest({
      feature: "meal",
      contents: [{ role: "user", parts: [{ text: "밥 사진 분석" }] }],
      media: {
        blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff])], {
          type: "image/jpeg",
        }),
        mimeType: "image/jpeg",
      },
      options: { fetchFn: fetchMock, isOnline: () => true, database: d },
    });
    expect(mealReply).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [reqUrl, reqInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(reqUrl).toContain(
      `models/${DEFAULT_GEMINI_MODEL}:streamGenerateContent`,
    );
    expect(reqUrl).not.toContain(key);
    expect(
      ((reqInit.headers ?? {}) as Record<string, string>)["x-goog-api-key"],
    ).toBe(key);
    const body = JSON.parse(String(reqInit.body));
    expect(body.contents[0].parts[1].inlineData.mimeType).toBe("image/jpeg");

    // language is still blocked
    await expect(
      sendGeminiRequest({
        feature: "language",
        contents: [{ role: "user", parts: [{ text: "speech" }] }],
        options: { fetchFn: fetchMock, isOnline: () => true, database: d },
      }),
    ).rejects.toMatchObject({ code: "consent" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("manages API key storage, model selection, key verification, and error classification", async () => {
    const d = makeDb();
    const key = syntheticApiKey();

    expect(await getGeminiApiKey(d)).toBe("");
    await saveGeminiApiKey(`  ${key}  `, d);
    expect(await getGeminiApiKey(d)).toBe(key);

    expect(await getGeminiModel(d)).toBe(DEFAULT_GEMINI_MODEL);
    await setGeminiModel("models/gemini-3.8-flash", d);
    expect(await getGeminiModel(d)).toBe("gemini-3.8-flash");
    expect(normalizeGeminiModel("   ")).toBe(DEFAULT_GEMINI_MODEL);

    const verifyFetch = vi.fn(
      async () => new Response(JSON.stringify({ models: [] }), { status: 200 }),
    );
    await expect(
      verifyGeminiApiKey(key, { fetchFn: verifyFetch, isOnline: () => true }),
    ).resolves.toEqual({ ok: true });

    await clearGeminiApiKey(d);
    expect(await getGeminiApiKey(d)).toBe("");

    expect(classifyHttpError(403, "API_KEY_INVALID").code).toBe("key");
    expect(classifyHttpError(404, "model not found").code).toBe("model");
    expect(classifyHttpError(429, "RESOURCE_EXHAUSTED").code).toBe("quota");
    expect(classifyHttpError(413, "payload size exceeds").code).toBe("size");
    expect(
      extractGeminiResponseText({
        candidates: [
          { finishReason: "STOP", content: { parts: [{ text: "hi" }] } },
        ],
      }),
    ).toBe("hi");
    expect(() =>
      extractGeminiResponseText({ promptFeedback: { blockReason: "SAFETY" } }),
    ).toThrow(GeminiError);
  });
});

function streamed(events: object[], truncate = false) {
  const frames = events
    .map((event) => "data: " + JSON.stringify(event) + "\r\n\r\n")
    .join("");
  const bytes = new TextEncoder().encode(frames);
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        // Split every byte to exercise event and multibyte text boundaries.
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        if (truncate) controller.error(new TypeError("synthetic interruption"));
        else controller.close();
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}
const part = (text: string, finishReason?: string) => ({
  candidates: [{ finishReason, content: { parts: [{ text }] } }],
});

describe("Gemini streaming transport", () => {
  async function setup(fetchFn: typeof fetch, attemptTimeoutMs = 45000) {
    const database = makeDb();
    await grantAiConsent("meal", database);
    return {
      feature: "meal" as const,
      apiKey: syntheticApiKey(),
      contents: [{ role: "user" as const, parts: [{ text: "사진 분석" }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: { type: "OBJECT" },
      },
      options: { database, fetchFn, attemptTimeoutMs },
    };
  }

  it("collects structured JSON across split SSE chunks", async () => {
    const fetchFn = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        streamed([part('{"text":"'), part('한글"}', "STOP")]),
    );
    const params = await setup(fetchFn);
    expect(JSON.parse(await sendGeminiRequest(params))).toEqual({
      text: "한글",
    });
    const [url, init] = fetchFn.mock.calls[0];
    expect(String(url)).toContain(":streamGenerateContent?alt=sse");
    expect(JSON.parse(String(init?.body)).generationConfig).toMatchObject({
      responseMimeType: "application/json",
      thinkingConfig: { thinkingLevel: "LOW" },
    });
  });

  it("moves immediately to the next model after a fetch failure", async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request) => {
      if (!String(url).includes("gemini-3.8-flash"))
        throw new TypeError("synthetic error");
      return streamed([part("{}", "STOP")]);
    });
    expect(await sendGeminiRequest(await setup(fetchFn))).toBe("{}");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("times out an unresponsive fetch and reports all attempts without raw messages", async () => {
    const fetchFn = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason),
            { once: true },
          ),
        ),
    );
    await expect(sendGeminiRequest(await setup(fetchFn, 12))).rejects.toThrow(
      /응답 제한 시간[^\n]*4회.*TimeoutError/,
    );
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it.each([false, true])(
    "retries a truncated stream (read error: %s) without saving partial text",
    async (readError) => {
      const fetchFn = vi.fn(async () =>
        streamed([part('{"ok":true}', "STOP")]),
      );
      fetchFn.mockResolvedValueOnce(streamed([part('{"partial":')], readError));
      expect(await sendGeminiRequest(await setup(fetchFn))).toBe('{"ok":true}');
      expect(fetchFn).toHaveBeenCalledTimes(2);
    },
  );

  it("stops retrying and reports backgrounding distinctly", async () => {
    const fakeDocument = Object.assign(new EventTarget(), {
      visibilityState: "visible",
    });
    vi.stubGlobal("document", fakeDocument);
    const fetchFn = vi.fn(async () => {
      fakeDocument.visibilityState = "hidden";
      fakeDocument.dispatchEvent(new Event("visibilitychange"));
      return streamed([part("{}", "STOP")]);
    });
    await expect(sendGeminiRequest(await setup(fetchFn))).rejects.toThrow(
      /앱 전환.*1회.*AbortError/,
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

it("uploads small audio once on the last no-response retry and sends only its file reference", async () => {
  const database = makeDb();
  await grantAiConsent("piano", database);
  let inlineCalls = 0;
  let uploadCalls = 0;
  let cleanupCalls = 0;
  const requests: string[] = [];
  const fetchFn = vi.fn(
    async (input: URL | Request | string, init?: RequestInit) => {
      const url = String(input);
      requests.push(url);
      if (init?.method === "DELETE") {
        cleanupCalls++;
        return new Response(null);
      }
      if (url.endsWith("/upload/v1beta/files")) {
        expect(
          new Headers(init?.headers).get("x-goog-upload-header-content-type"),
        ).toBe("audio/m4a");
        return new Response(null, {
          headers: {
            "x-goog-upload-url":
              "https://generativelanguage.googleapis.com/upload/mock-session",
          },
        });
      }
      if (url.endsWith("/upload/mock-session")) {
        uploadCalls++;
        expect(init?.body).toBeInstanceOf(Blob);
        return Response.json({
          file: {
            uri: "https://generativelanguage.googleapis.com/v1beta/files/mock-audio",
            name: "files/mock-audio",
            mimeType: "audio/m4a",
            state: "ACTIVE",
          },
        });
      }
      const media = JSON.parse(String(init?.body)).contents[0].parts[1];
      if (media.inlineData) {
        inlineCalls++;
        throw new TypeError("synthetic fetch failure");
      }
      expect(media).toEqual({
        fileData: {
          fileUri:
            "https://generativelanguage.googleapis.com/v1beta/files/mock-audio",
          mimeType: "audio/m4a",
        },
      });
      return streamed([part("{}", "STOP")]);
    },
  );
  await expect(
    sendGeminiRequest({
      feature: "piano",
      apiKey: syntheticApiKey(),
      contents: [{ role: "user", parts: [{ text: "피아노 피드백" }] }],
      media: {
        blob: new Blob(["mock"], { type: "audio/m4a" }),
        mimeType: "audio/m4a",
      },
      options: { database, fetchFn },
    }),
  ).resolves.toBe("{}");
  expect(inlineCalls).toBe(3);
  expect(uploadCalls).toBe(1);
  expect(cleanupCalls).toBe(1);
  expect(requests.at(-2)).toMatch(
    /gemini-3.5-flash-lite:streamGenerateContent/,
  );
});

describe("Gemini model rotation", () => {
  async function prepare(fetchFn: typeof fetch) {
    const database = makeDb();
    await grantAiConsent("meal", database);
    return {
      feature: "meal" as const,
      apiKey: syntheticApiKey(),
      contents: [{ role: "user" as const, parts: [{ text: "sample" }] }],
      options: { database, fetchFn },
    };
  }

  it("switches on 503, remembers the successful model, and expires the hint after one day", async () => {
    const memory = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (name: string) => memory.get(name),
      setItem: (name: string, value: string) => memory.set(name, value),
    });
    const fetchFn = vi.fn(async (_url: URL | Request | string) =>
      streamed([part("{}", "STOP")]),
    );
    fetchFn.mockResolvedValueOnce(
      Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 }),
    );
    const params = await prepare(fetchFn);
    await expect(sendGeminiRequest(params)).resolves.toBe("{}");
    expect(
      fetchFn.mock.calls.map(
        ([url]) => String(url).split("/").at(-1)?.split(":")[0],
      ),
    ).toEqual(["gemini-helium", "gemini-3.8-flash"]);
    await sendGeminiRequest(params);
    expect(String(fetchFn.mock.calls[2][0])).toContain("gemini-3.8-flash");
    for (const [name, value] of memory) {
      memory.set(
        name,
        JSON.stringify({ ...JSON.parse(value), time: Date.now() - 86400001 }),
      );
    }
    await sendGeminiRequest(params);
    expect(String(fetchFn.mock.calls[3][0])).toContain("gemini-helium");
  });

  it("keeps a slow but active stream open beyond the first byte deadline", async () => {
    const encode = new TextEncoder();
    const frame = (data: object) =>
      encode.encode("data: " + JSON.stringify(data) + "\n\n");
    const fetchFn = vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(frame(part("{")));
              setTimeout(() => controller.enqueue(frame(part('"a":'))), 35);
              setTimeout(() => controller.enqueue(frame(part("1"))), 70);
              setTimeout(() => {
                controller.enqueue(frame(part("}", "STOP")));
                controller.close();
              }, 110);
            },
          }),
          { headers: { "Content-Type": "text/event-stream" } },
        ),
    );
    const params = await prepare(fetchFn);
    await expect(
      sendGeminiRequest({
        ...params,
        options: {
          ...params.options,
          attemptTimeoutMs: 45,
          idleTimeoutMs: 150,
        },
      }),
    ).resolves.toBe('{"a":1}');
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it("allows cancelling the visible attempt without contacting another model", async () => {
    const fetchFn = vi.fn(
      async (_url: URL | Request | string, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason),
            { once: true },
          ),
        ),
    );
    const params = await prepare(fetchFn);
    let lastAttempt = 0;
    const unsubscribe = subscribeToGeminiRetry(() => {
      const attempt = getGeminiRequestProgress()[0];
      if (attempt) {
        lastAttempt = attempt.attempt;
        setTimeout(attempt.cancel, 30);
      }
    });
    try {
      await expect(sendGeminiRequest(params)).rejects.toMatchObject({
        code: "cancelled",
      });
      expect(lastAttempt).toBe(1);
      expect(fetchFn).toHaveBeenCalledOnce();
      expect(getGeminiRequestProgress()).toEqual([]);
    } finally {
      unsubscribe();
    }
  });

  it("retains an uploaded file across model changes and deletes it after the final model finishes", async () => {
    let uploads = 0;
    let creates = 0;
    let deletes = 0;
    const fetchFn = vi.fn(
      async (input: URL | Request | string, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "DELETE") {
          deletes++;
          return new Response(null);
        }
        if (url.endsWith("/upload/v1beta/files")) {
          creates++;
          return new Response(null, {
            headers: {
              "x-goog-upload-url":
                "https://generativelanguage.googleapis.com/upload/mock",
            },
          });
        }
        if (url.endsWith("/upload/mock")) {
          uploads++;
          return Response.json({
            file: {
              name: "files/mock",
              uri: "https://generativelanguage.googleapis.com/v1beta/files/mock",
              state: "ACTIVE",
            },
          });
        }
        expect(
          JSON.parse(String(init?.body)).contents[0].parts[1].fileData.fileUri,
        ).toMatch(/files\/mock$/);
        if (url.includes("gemini-helium"))
          return new Response("overloaded", { status: 503 });
        return streamed([part("{}", "STOP")]);
      },
    );
    const params = await prepare(fetchFn);
    expect(
      await sendGeminiRequest({
        ...params,
        media: {
          blob: new Blob([new Uint8Array(14 * 1024 * 1024 + 1)]),
          mimeType: "audio/wav",
        },
      }),
    ).toBe("{}");
    expect({ uploads, creates, deletes }).toEqual({
      uploads: 1,
      creates: 1,
      deletes: 1,
    });
  });
});

it("moves to the next model on 429 and skips a daily-limited model until Pacific midnight", async () => {
  const memory = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => memory.get(name),
    setItem: (name: string, value: string) => memory.set(name, value),
  });
  const database = makeDb();
  await grantAiConsent("meal", database);
  const models: string[] = [];
  const fetchFn = vi.fn(async (input: URL | Request | string) => {
    const model = String(input).split("/").at(-1)?.split(":")[0] ?? "";
    models.push(model);
    if (models.length === 1)
      return Response.json(
        {
          error: {
            status: "RESOURCE_EXHAUSTED",
            details: [
              {
                "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                violations: [
                  {
                    quotaId:
                      "GenerateRequestsPerDayPerProjectPerModel-FreeTier",
                  },
                ],
              },
              {
                "@type": "type.googleapis.com/google.rpc.RetryInfo",
                retryDelay: "18s",
              },
            ],
          },
        },
        { status: 429 },
      );
    return streamed([part("{}", "STOP")]);
  });
  const params = {
    feature: "meal" as const,
    apiKey: syntheticApiKey(),
    contents: [{ role: "user" as const, parts: [{ text: "sample" }] }],
    options: { database, fetchFn },
  };
  await expect(sendGeminiRequest(params)).resolves.toBe("{}");
  expect(models).toEqual(["gemini-helium", "gemini-3.8-flash"]);
  const cached = JSON.parse(memory.get("mylife.gemini.quota") ?? "{}");
  expect(cached["gemini-helium"].kind).toBe("day");
  expect(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/Los_Angeles",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(cached["gemini-helium"].until),
  ).toBe("00:00");
  memory.delete("mylife.gemini.recent-model");
  await sendGeminiRequest(params);
  expect(models.at(-1)).toBe("gemini-3.8-flash");
  cached["gemini-helium"].until = Date.now() - 1;
  memory.set("mylife.gemini.quota", JSON.stringify(cached));
  memory.delete("mylife.gemini.recent-model");
  await sendGeminiRequest(params);
  expect(models.at(-1)).toBe("gemini-helium");
});

it("uses RetryInfo for a minute quota without exposing upstream error text", async () => {
  const database = makeDb();
  await grantAiConsent("meal", database);
  const key = syntheticApiKey();
  const fetchFn = vi.fn(async () =>
    Response.json(
      {
        error: {
          message: key,
          status: "RESOURCE_EXHAUSTED",
          details: [
            {
              "@type": "type.googleapis.com/google.rpc.QuotaFailure",
              violations: [
                {
                  quotaMetric: "generate_content_free_tier_requests_per_minute",
                },
              ],
            },
            {
              "@type": "type.googleapis.com/google.rpc.RetryInfo",
              retryDelay: "23.5s",
            },
          ],
        },
      },
      { status: 429 },
    ),
  );
  await expect(
    sendGeminiRequest({
      feature: "meal",
      apiKey: key,
      contents: [{ role: "user", parts: [{ text: "sample" }] }],
      options: { database, fetchFn },
    }),
  ).rejects.toSatisfy((error: Error) => {
    expect(error.message).toContain("무료 사용 한도");
    expect(error.message).toContain("gemini-helium 분당 한도");
    expect(error.message).toContain("부터 다시 시도");
    expect(error.message).not.toContain(key);
    return true;
  });
  expect(fetchFn).toHaveBeenCalledTimes(4);
});

it("keeps Flash-Lite last for piano even when selected or remembered and reports the answering model", async () => {
  const lite = "gemini-3.5-flash-lite";
  const memory = new Map([
    [
      "mylife.gemini.piano-recent-model",
      JSON.stringify({
        configured: lite,
        model: lite,
        time: Date.now(),
      }),
    ],
  ]);
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => memory.get(name),
    setItem: (name: string, value: string) => memory.set(name, value),
  });
  const database = makeDb();
  await grantAiConsent("piano", database);
  const models: string[] = [];
  const answered = vi.fn();
  const fetchFn = vi.fn(async (input: URL | Request | string) => {
    const model = String(input).split("/").at(-1)?.split(":")[0] ?? "";
    models.push(model);
    return model === lite
      ? streamed([part("ok", "STOP")])
      : new Response("busy", { status: 503 });
  });
  expect(
    await sendGeminiRequest({
      feature: "piano",
      model: lite,
      apiKey: syntheticApiKey(),
      contents: [{ role: "user", parts: [{ text: "sample" }] }],
      onResponseModel: answered,
      options: { database, fetchFn },
    }),
  ).toBe("ok");
  expect(models).toEqual([
    "gemini-helium",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    lite,
  ]);
  expect(answered).toHaveBeenCalledExactlyOnceWith(lite);
});

it("keeps a piano response that takes over 20 seconds to start", async () => {
  const database = makeDb();
  await grantAiConsent("piano", database);
  const started = Promise.withResolvers<void>();
  const fetchFn = vi.fn(
    async (_url: URL | Request | string, init?: RequestInit) => {
      expect(
        JSON.parse(String(init?.body)).generationConfig.thinkingConfig
          .thinkingLevel,
      ).toBe("MEDIUM");
      started.resolve();
      await new Promise((resolve) => setTimeout(resolve, 25000));
      return streamed([part("ok", "STOP")]);
    },
  );
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const work = sendGeminiRequest({
      feature: "piano",
      apiKey: syntheticApiKey(),
      contents: [{ role: "user", parts: [{ text: "sample" }] }],
      options: { database, fetchFn },
    });
    await started.promise;
    await vi.advanceTimersByTimeAsync(25000);
    expect(await work).toBe("ok");
    expect(fetchFn).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
