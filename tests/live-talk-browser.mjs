import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";

// Free conversation keeps the server's own turn-taking and has no lesson tool.
function checkFreeSetup(setup) {
  assert.deepEqual(setup.generationConfig, { responseModalities: ["AUDIO"] });
  assert.deepEqual(setup.realtimeInputConfig, {
    automaticActivityDetection: { disabled: false },
    activityHandling: "START_OF_ACTIVITY_INTERRUPTS",
  });
  assert.equal(setup.tools, undefined);
}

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
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.copiedTalk = text;
        },
      },
    });
  });

  let tokenRequests = 0;
  let tokenStatus = 200;
  const key = "test-local-user-key";
  const token = "auth_tokens/test-ephemeral";
  const feedbackRequests = [];
  await page.route(
    "https://generativelanguage.googleapis.com/**",
    async (route) => {
      const url = new URL(route.request().url());
      assert.equal(route.request().headers()["x-goog-api-key"], key);
      if (url.pathname === "/v1beta/auth_tokens") {
        assert.deepEqual(route.request().postDataJSON(), { uses: 1 });
        tokenRequests++;
        return route.fulfill({
          status: tokenStatus,
          json: { name: token, error: key },
        });
      }
      assert(url.pathname.endsWith(":streamGenerateContent"));
      const body = route.request().postDataJSON();
      assert.equal(body.contents[0].parts.length, 1);
      feedbackRequests.push(JSON.parse(body.contents[0].parts[0].text));
      if (feedbackRequests.length <= 4)
        return route.fulfill({
          status: 429,
          json: { error: { status: "RESOURCE_EXHAUSTED" } },
        });
      const review =
        feedbackRequests.length === 5
          ? {
              corrections: [
                {
                  said: "水ください",
                  better: "お水をください。",
                  reading: "おみずをください。",
                  reason: "정중한 주문 표현이에요.",
                },
              ],
              translations: [
                { index: 0, ko: "물 주세요." },
                { index: 1, ko: "네, 여기 있습니다." },
              ],
            }
          : { corrections: [] };
      const payload = {
        candidates: [
          {
            finishReason: "STOP",
            content: { parts: [{ text: JSON.stringify(review) }] },
          },
        ],
      };
      return route.fulfill({
        contentType: "text/event-stream",
        body: "data: " + JSON.stringify(payload) + "\n\n",
      });
    },
  );

  let socket;
  let closed = 0;
  const setups = [];
  const chunks = [];
  const greetings = [];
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
        } else if (message.realtimeInput.text) {
          greetings.push(message.realtimeInput.text);
        } else {
          chunks.push(message.realtimeInput.audio);
        }
      });
    },
  );
  const button = (name) => page.getByRole("button", { name, exact: true });
  const counts = () =>
    page.evaluate(
      async () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open("mylife");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction(["langSessions", "recordings"]);
            const sessions = tx.objectStore("langSessions").getAllKeys();
            const recordings = tx.objectStore("recordings").getAllKeys();
            tx.oncomplete = () => {
              db.close();
              resolve([sessions.result, recordings.result]);
            };
          };
        }),
    );
  await page.goto(server.resolvedUrls.local[0]);
  await page.evaluate(async (key) => {
    await new Promise((resolve, reject) => {
      const open = indexedDB.open("mylife");
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(
          ["localSecrets", "langSessions", "recordings"],
          "readwrite",
        );
        tx.objectStore("localSecrets").put({ key: "geminiApiKey", value: key });
        tx.objectStore("langSessions").put({
          id: "old-session",
          date: "2026-01-01",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
          lang: "ja",
          mode: "roleplay",
          topic: "이전 식당 연습",
          durationSec: 1,
          model: "m",
          result: { summary: "예전 연습 결과" },
          messages: [],
          recordingId: "old-recording",
        });
        tx.objectStore("recordings").put({
          id: "old-recording",
          createdAt: "2026-01-01T00:00:00.000Z",
          kind: "language",
          durationSec: 1,
          mimeType: "audio/webm",
          blob: new Blob(["old"]),
          langSessionId: "old-session",
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      open.onerror = () => reject(open.error);
    });
  }, key);
  await page.reload();
  await button("언어").click();
  await page.getByText("지난 연습 1개 보기").click();
  await page.getByText(/이전 식당 연습/).click();
  await expect(page.getByText(/예전 연습 결과/)).toBeVisible();
  await button("실시간 회화").click();
  await expect(
    page.getByRole("heading", { name: "일본어 실시간 회화" }),
  ).toBeVisible();
  await button("언어 연습 전송에 동의").click();
  await button("자유 회화").click();
  await page.getByLabel("대화 주제").selectOption("restaurant");
  assert.equal(tokenRequests, 0);
  await button("통화 시작").click();
  await expect(page.getByText("듣는 중", { exact: true })).toBeVisible();
  await expect.poll(() => chunks.length).toBeGreaterThan(0);
  assert.equal(chunks[0].mimeType, "audio/pcm;rate=16000");
  assert.equal(Buffer.from(chunks[0].data, "base64").length, 640);
  assert.equal(
    await page.evaluate(() => window.liveConstraints.audio.echoCancellation),
    true,
  );
  assert.match(setups[0].systemInstruction.parts[0].text, /Japanese.*식당/);
  assert(greetings[0].includes("Greet"));
  assert.deepEqual(setups[0].inputAudioTranscription, {});
  assert.deepEqual(setups[0].outputAudioTranscription, {});
  assert.deepEqual(setups[0].generationConfig, { responseModalities: ["AUDIO"] });
  assert.equal(
    setups[0].realtimeInputConfig.automaticActivityDetection.silenceDurationMs,
    1500,
  );
  assert.equal(setups[0].tools, undefined);

  socket.send(
    JSON.stringify({
      serverContent: {
        inputTranscription: { text: "水ください" },
        outputTranscription: { text: "はい、どうぞ。" },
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
  await expect(page.getByText("水ください", { exact: true })).toBeVisible();
  await expect(page.getByText("말하는 중", { exact: true })).toBeVisible();
  socket.send(JSON.stringify({ serverContent: { interrupted: true } }));
  await expect(page.getByText("듣는 중", { exact: true })).toBeVisible();
  await button("통화 끝내기").click();
  await expect.poll(() => closed).toBe(1);
  await expect(page.getByRole("alert")).toContainText("HTTP 429");
  await expect(page.getByText("水ください", { exact: true })).toBeVisible();
  await button("교정 다시 시도").click();
  await expect(
    page.getByText("お水をください。", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("おみずをください。", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".talk-translation")).toHaveCount(2);
  await expect(page.locator(".talk-line").nth(0)).toContainText("물 주세요.");
  await expect(page.locator(".talk-line").nth(1)).toContainText(
    "네, 여기 있습니다.",
  );
  await button("통화 글과 교정 복사").click();
  const copiedJa = await page.evaluate(() => window.copiedTalk);
  assert.match(copiedJa, /お水をください/);
  assert(
    copiedJa.includes("나: 水ください\n물 주세요.") &&
      copiedJa.includes("AI: はい、どうぞ。\n네, 여기 있습니다."),
  );
  assert(
    await page.evaluate(() =>
      window.liveTracks.every((track) => track.readyState === "ended"),
    ),
  );

  await button("언어 화면으로").click();
  await button("영어").click();
  await button("실시간 회화").click();
  await expect(
    page.getByRole("heading", { name: "영어 실시간 회화" }),
  ).toBeVisible();
  await expect(page.getByText("水ください", { exact: true })).toHaveCount(0);
  await page.getByLabel("대화 주제").selectOption("en-daily-01");
  await button("통화 시작").click();
  await expect(page.getByText("듣는 중", { exact: true })).toBeVisible();
  assert.match(setups[1].systemInstruction.parts[0].text, /English.*morning/i);
  checkFreeSetup(setups[1]);
  await expect(button("자유 회화")).toHaveCount(0);
  socket.send(
    JSON.stringify({
      serverContent: { inputTranscription: { text: "I get up at seven." } },
    }),
  );
  await expect(
    page.getByText("I get up at seven.", { exact: true }),
  ).toBeVisible();
  await page.clock.setFixedTime(Date.now() + 14 * 60 * 1000 + 3000);
  await expect(
    page.getByText("통화 시간이 1분 이내로 남았어요."),
  ).toBeVisible();
  socket.close({ code: 1011, reason: "mock" });
  await expect(page.getByText(/연결이 종료됐습니다/)).toBeVisible();
  await expect(page.getByText("뚜렷하게 고칠 표현은 없었어요.")).toBeVisible();
  await expect(page.locator(".talk-translation")).toHaveCount(0);
  assert(
    feedbackRequests[5].some((line) => line.text === "I get up at seven."),
  );
  assert.deepEqual(await counts(), [["old-session"], ["old-recording"]]);

  tokenStatus = 403;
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
  console.log("Live conversation, corrections and retained history passed");
} finally {
  await browser.close();
  await new Promise((resolve, reject) =>
    server.httpServer.close((error) => (error ? reject(error) : resolve())),
  );
}
