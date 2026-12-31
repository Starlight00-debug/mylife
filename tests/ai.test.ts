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
    expect(source).not.toMatch(/piano-media|PianoAiFeedback|\bPIANO_SYSTEM_INSTRUCTION\b/);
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

    const [reqUrl, reqInit] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(reqUrl).toContain(`models/${DEFAULT_GEMINI_MODEL}:generateContent`);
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
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: "hi" }] } }],
      }),
    ).toBe("hi");
    expect(() =>
      extractGeminiResponseText({ promptFeedback: { blockReason: "SAFETY" } }),
    ).toThrow(GeminiError);
  });
});
