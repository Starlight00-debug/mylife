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
    window.starts = [];
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.copiedZhTalk = text;
        },
      },
    });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when = 0) {
      window.starts.push({
        when,
        now: this.context.currentTime,
        duration: this.buffer.duration,
      });
      return start.call(this, when);
    };
  });

  let correctionCalls = 0;
  await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/v1beta/auth_tokens")
      return route.fulfill({ json: { name: "auth_tokens/test-zh" } });
    correctionCalls++;
    // Fail the first attempt (across all 4 fallback models) to verify retry preserves transcript.
    if (correctionCalls <= 4) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      return route.fulfill({
        status: 429,
        json: { error: { status: "RESOURCE_EXHAUSTED" } },
      });
    }
    const payload = {
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [
              {
                text: JSON.stringify({
                  corrections: [
                    {
                      said: "我要水",
                      better: "请给我一杯冰水。",
                      reading: "qǐng gěi wǒ yì bēi bīng shuǐ.",
                      reason: "请给我를 쓰면 더 공손한 부탁이 됩니다.",
                    },
                  ],
                  // Deliberately omit index 2 to verify partial translation still shows received items & corrections.
                  translations: [
                    { index: 0, ko: "물 주세요." },
                    { index: 1, ko: "네, 잠시만 기다려 주세요." },
                  ],
                }),
              },
            ],
          },
        },
      ],
    };
    return route.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify(payload) + "\n\n",
    });
  });

  let socket;
  let audio = 0;
  let ended = 0;
  const setups = [];
  const texts = [];
  const answers = [];
  await page.routeWebSocket(/BidiGenerateContentConstrained\?/, (route) => {
    socket = route;
    route.onMessage((value) => {
      const message = JSON.parse(String(value));
      if (message.setup) {
        setups.push(message.setup);
        route.send(JSON.stringify({ setupComplete: {} }));
      } else if (message.clientContent) {
        texts.push(message.clientContent.turns[0].parts[0].text);
      } else if (message.toolResponse) {
        answers.push(message.toolResponse.functionResponses[0]);
      } else if (message.realtimeInput.text) {
        texts.push(message.realtimeInput.text);
      } else if (message.realtimeInput.audioStreamEnd) ended++;
      else audio++;
    });
  });
  const send = (message) => socket.send(JSON.stringify(message));
  const speak = (seconds, text) =>
    send({
      serverContent: {
        ...(text && { outputTranscription: { text } }),
        modelTurn: {
          parts: [
            {
              inlineData: {
                mimeType: "audio/pcm;rate=24000",
                data: Buffer.alloc(24000 * 2 * seconds).toString("base64"),
              },
            },
          ],
        },
      },
    });
  const done = () => {
    send({ serverContent: { generationComplete: true } });
    send({ serverContent: { turnComplete: true } });
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  const now = page.getByRole("region", { name: "지금 문장" });
  const listening = page.getByText("듣는 중", { exact: true });
  const speaking = page.getByText("말하는 중", { exact: true });

  await page.goto(server.resolvedUrls.local[0]);
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open("mylife");
        open.onsuccess = () => {
          const tx = open.result.transaction("localSecrets", "readwrite");
          tx.objectStore("localSecrets").put({
            key: "geminiApiKey",
            value: "test-key",
          });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  await button("언어").click();
  await button("중국어").click();
  await expect(
    page.getByRole("heading", { name: "중국어 실시간 회화" }),
  ).toBeVisible();
  assert.equal(await button("수업").getAttribute("aria-pressed"), "true");
  await expect(button("여행 문장")).toHaveCount(0);
  await expect(button("카드")).toHaveCount(0);
  await button("언어 연습 전송에 동의").click();
  await page.getByLabel("배울 상황").selectOption("restaurant");
  await button("수업 시작").click();

  // Simplified Chinese, tone-marked Pinyin, Hangul, and Korean meaning all shown.
  await expect(now).toContainText("两位。");
  await expect(now).toContainText("liǎng wèi.");
  await expect(now).toContainText("량 웨이.");
  await expect(now).toContainText("두 명입니다.");
  await expect.poll(() => texts.length).toBe(1);
  assert(texts[0].includes("两位。") && texts[0].includes("liǎng wèi."));
  assert.equal(setups[0].generationConfig.speechConfig.languageCode, "ko-KR");
  assert.equal(
    setups[0].realtimeInputConfig.automaticActivityDetection.silenceDurationMs,
    1500,
  );
  assert.match(setups[0].systemInstruction.parts[0].text, /성조/);

  // No horizontal overflow on 390x844
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );

  // Mic stays muted while teacher speaks and chunks play sequentially.
  speak(0.2, "식당에서 두 명이라고 말할 때예요.");
  speak(0.2);
  await expect(speaking).toBeVisible();
  assert.equal(audio, 0);
  done();
  await expect(listening).toBeVisible();
  await expect.poll(() => audio).toBeGreaterThan(3);

  // Repeat, slow, next sentence, and roleplay buttons work.
  await button("다시 듣기").click();
  await expect.poll(() => ended).toBe(1);
  await expect.poll(() => texts.length).toBe(2);
  assert.match(texts[1], /다시 듣기.*중국어/);
  speak(0.2);
  done();
  await expect(listening).toBeVisible();

  await button("천천히 듣기").click();
  await expect.poll(() => texts.length).toBe(3);
  assert.match(texts[2], /천천히.*성조/);
  speak(0.2);
  done();
  await expect(listening).toBeVisible();

  // Advance through first 3 sentences -> roleplay -> finish
  await button("다음 문장").click();
  await expect(now).toContainText("请给我菜单。");
  await expect(now).toContainText("qǐng gěi wǒ cài dān.");
  await button("다음 문장").click();
  await expect(now).toContainText("有韩语菜单吗？");
  await button("다음 문장").click();
  await expect(now).toContainText("식당 상황극");
  await button("수업 끝내기").click();
  await expect(page.getByRole("heading", { name: "배운 문장" })).toBeVisible();
  await expect(page.locator(".lang-item")).toHaveCount(3);
  const reviewText = await page.locator(".lang-item").first().innerText();
  assert(
    reviewText.includes("两位。") &&
      reviewText.includes("liǎng wèi.") &&
      reviewText.includes("량 웨이.") &&
      reviewText.includes("두 명입니다."),
  );
  assert.equal(correctionCalls, 0);

  // Free conversation in Mandarin Chinese with post-call pinyin + Korean corrections.
  await button("자유 회화").click();
  await page.getByLabel("대화 주제").selectOption("restaurant");
  await button("통화 시작").click();
  await expect(listening).toBeVisible();
  assert.equal(setups[1].generationConfig.speechConfig.languageCode, "cmn-CN");
  assert.match(setups[1].systemInstruction.parts[0].text, /Mandarin Chinese/);
  send({
    serverContent: {
      inputTranscription: { text: "我要水" },
      outputTranscription: { text: "好的，请稍等。" },
      turnComplete: true,
    },
  });
  send({
    serverContent: {
      inputTranscription: { text: "谢谢" },
      turnComplete: true,
    },
  });
  await expect(page.getByText("我要水", { exact: true })).toBeVisible();
  await expect(page.getByText("谢谢", { exact: true })).toBeVisible();
  // No translation during active call
  await expect(page.locator(".talk-translation")).toHaveCount(0);
  await button("통화 끝내기").click();
  await expect(
    page.getByText("번역과 교정을 만들고 있어요…", { exact: true }),
  ).toBeVisible();
  // After failure, transcript remains visible and retry button fetches both translations & corrections.
  await expect(page.getByRole("alert")).toContainText("HTTP 429");
  await expect(page.getByText("我要水", { exact: true })).toBeVisible();
  await expect(page.getByText("好的，请稍等。", { exact: true })).toBeVisible();
  await button("교정 다시 시도").click();
  await expect(page.getByText("请给我一杯冰水。", { exact: true })).toBeVisible();
  await expect(
    page.getByText("qǐng gěi wǒ yì bēi bīng shuǐ.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("请给我를 쓰면 더 공손한 부탁이 됩니다.", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".talk-translation")).toHaveCount(2);
  await expect(page.locator(".talk-line").nth(0)).toContainText("물 주세요.");
  await expect(page.locator(".talk-line").nth(1)).toContainText(
    "네, 잠시만 기다려 주세요.",
  );
  await expect(page.locator(".talk-line").nth(2)).toContainText("谢谢");
  await button("통화 글과 교정 복사").click();
  const copiedZh = await page.evaluate(() => window.copiedZhTalk);
  assert(
    copiedZh.includes("나: 我要水\n물 주세요.") &&
      copiedZh.includes("AI: 好的，请稍等。\n네, 잠시만 기다려 주세요.") &&
      copiedZh.includes("请给我一杯冰水。"),
  );
  assert.equal(correctionCalls, 5);

  // Verify zero DB records written for Chinese lessons or free talk
  const dbCounts = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("mylife");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(["langSessions", "recordings"]);
          const s = tx.objectStore("langSessions").count();
          const r = tx.objectStore("recordings").count();
          tx.oncomplete = () => {
            db.close();
            resolve([s.result, r.result]);
          };
        };
      }),
  );
  assert.deepEqual(dbCounts, [0, 0]);
  assert.deepEqual(errors, []);
  console.log("Chinese lesson and free conversation passed");
} finally {
  await browser.close();
  await new Promise((resolve, reject) =>
    server.httpServer.close((error) => (error ? reject(error) : resolve())),
  );
}
