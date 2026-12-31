import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";

const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const browser = await chromium.launch({
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    permissions: ["microphone"],
    serviceWorkers: "block",
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.liveTracks = [];
    const original = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      window.liveConstraints = constraints;
      const stream = await original(constraints);
      window.liveTracks.push(...stream.getTracks());
      return stream;
    };
  });
  let tokenRequests = 0;
  let tokenStatus = 200;
  const key = "test-local-user-key";
  const token = "auth_tokens/test-ephemeral";
  await page.route(
    "https://generativelanguage.googleapis.com/**",
    async (route) => {
      assert.equal(
        new URL(route.request().url()).pathname,
        "/v1beta/auth_tokens",
      );
      assert.equal(route.request().headers()["x-goog-api-key"], key);
      assert.deepEqual(route.request().postDataJSON(), { uses: 1 });
      tokenRequests++;
      await route.fulfill({
        status: tokenStatus,
        json: { name: token, error: key },
      });
    },
  );
  let socket;
  let closed = 0;
  const setups = [];
  const chunks = [];
  await page.routeWebSocket(
    /\/ws\/.*BidiGenerateContentConstrained\?/,
    (route) => {
      socket = route;
      assert.equal(
        new URL(route.url()).searchParams.get("access_token"),
        token,
      );
      assert(!route.url().includes(key));
      route.onClose(() => closed++);
      route.onMessage((value) => {
        const message = JSON.parse(String(value));
        if (message.setup) {
          setups.push(message.setup);
          route.send(JSON.stringify({ setupComplete: {} }));
        } else {
          chunks.push(message.realtimeInput.audio);
        }
      });
    },
  );
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(server.resolvedUrls.local[0]);
  // Seed the same local-only setting that the existing Gemini settings screen uses.
  await page.evaluate(async (key) => {
    await new Promise((resolve, reject) => {
      const open = indexedDB.open("mylife");
      open.onsuccess = () => {
        const db = open.result;
        const transaction = db.transaction("localSecrets", "readwrite");
        transaction
          .objectStore("localSecrets")
          .put({ key: "geminiApiKey", value: key });
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onerror = () => reject(transaction.error);
      };
      open.onerror = () => reject(open.error);
    });
  }, key);
  await button("언어").click();
  await button("실시간 회화 시험").click();
  assert.equal(tokenRequests, 0);
  await button("일본어").click();
  await button("통화 시작").click();
  await expect(page.getByText("듣는 중", { exact: true })).toBeVisible();
  await expect.poll(() => chunks.length).toBeGreaterThan(0);
  assert.equal(chunks[0].mimeType, "audio/pcm;rate=16000");
  assert.equal(Buffer.from(chunks[0].data, "base64").length, 640);
  assert.equal(
    await page.evaluate(() => window.liveConstraints.audio.echoCancellation),
    true,
  );
  assert.equal(setups[0].model, "models/gemini-live-1");
  assert.match(setups[0].systemInstruction.parts[0].text, /Japanese/);
  assert.deepEqual(setups[0].inputAudioTranscription, {});
  assert.deepEqual(setups[0].outputAudioTranscription, {});
  assert.equal(
    setups[0].realtimeInputConfig.activityHandling,
    "START_OF_ACTIVITY_INTERRUPTS",
  );

  socket.send(
    JSON.stringify({
      serverContent: {
        inputTranscription: { text: "こんにちは" },
        outputTranscription: { text: "はじめまして" },
        modelTurn: {
          parts: [
            {
              inlineData: {
                mimeType: "audio/pcm;rate=24000",
                data: Buffer.alloc(24000 * 2 * 2).toString("base64"),
              },
            },
          ],
        },
      },
    }),
  );
  await expect(page.getByText("こんにちは")).toBeVisible();
  await expect(page.getByText("はじめまして")).toBeVisible();
  await expect(page.getByText("말하는 중", { exact: true })).toBeVisible();
  socket.send(JSON.stringify({ serverContent: { interrupted: true } }));
  await expect(page.getByText("듣는 중", { exact: true })).toBeVisible();
  await button("통화 끝내기").click();
  await expect.poll(() => closed).toBe(1);
  assert(
    await page.evaluate(() =>
      window.liveTracks.every((track) => track.readyState === "ended"),
    ),
  );

  await button("영어").click();
  await button("통화 시작").click();
  await expect(page.getByText("듣는 중", { exact: true })).toBeVisible();
  assert.match(setups[1].systemInstruction.parts[0].text, /English/);
  await button("언어 화면으로").click();
  await expect.poll(() => closed).toBe(2);
  assert(
    await page.evaluate(() =>
      window.liveTracks.every((track) => track.readyState === "ended"),
    ),
  );

  tokenStatus = 403;
  await button("실시간 회화 시험").click();
  await button("통화 시작").click();
  await expect(page.getByRole("alert")).toContainText("임시 토큰 · HTTP 403");
  assert(!(await page.getByRole("alert").textContent()).includes(key));
  assert.equal(setups.length, 2);
  assert(
    await page.evaluate(() =>
      window.liveTracks.every((track) => track.readyState === "ended"),
    ),
  );
  assert.deepEqual(errors, []);
  console.log("Live Talk Chromium mock passed");
} finally {
  await browser.close();
  await new Promise((resolve, reject) =>
    server.httpServer.close((error) => (error ? reject(error) : resolve())),
  );
}
