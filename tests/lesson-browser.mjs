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
  let generated = 0;
  await page.route("https://generativelanguage.googleapis.com/**", (route) => {
    if (route.request().url().endsWith("/auth_tokens"))
      return route.fulfill({ json: { name: "auth_tokens/test" } });
    generated++;
    return route.abort();
  });
  let socket;
  let audio = 0;
  let ended = 0;
  let setup;
  const texts = [];
  const answers = [];
  await page.routeWebSocket(/BidiGenerateContentConstrained\?/, (route) => {
    socket = route;
    route.onMessage((value) => {
      const message = JSON.parse(String(value));
      if (message.setup) {
        setup = message.setup;
        route.send(JSON.stringify({ setupComplete: {} }));
      } else if (message.clientContent) {
        assert.equal(message.clientContent.turnComplete, true);
        assert.equal(message.clientContent.turns[0].role, "user");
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
  await button("실시간 회화").click();
  await button("언어 연습 전송에 동의").click();
  assert.equal(await button("수업").getAttribute("aria-pressed"), "true");
  await page.getByLabel("배울 상황").selectOption("restaurant");
  await button("수업 시작").click();

  // The opening names the first sentence and the learner is not sent yet.
  await expect(now).toContainText("2人です。");
  await expect(now).toContainText("후타리데스.");
  await expect(now).toContainText("2명입니다.");
  await expect.poll(() => texts.length).toBe(1);
  assert(texts[0].includes("2人です。") && !texts[0].includes("メニュー"));
  assert.equal(setup.generationConfig.speechConfig.languageCode, "ko-KR");
  assert.equal(
    setup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs,
    1500,
  );
  assert.equal(setup.tools[0].functionDeclarations[0].behavior, "BLOCKING");
  assert.match(setup.systemInstruction.parts[0].text, /반드시 한국어/);

  // Uneven chunks play back to back, and the microphone stays shut between
  // and after them until the teacher has really finished.
  for (const wait of [0, 150, 250, 100]) {
    await page.waitForTimeout(wait);
    speak(0.2, wait ? "" : "식당이에요. 따라 해 보세요.");
  }
  await expect(speaking).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(speaking).toBeVisible();
  assert.equal(audio, 0);
  const starts = await page.evaluate(() => window.starts);
  assert.equal(starts.length, 4);
  assert(starts[0].when - starts[0].now > 0.3);
  for (let i = 1; i < starts.length; i++)
    assert(
      Math.abs(starts[i].when - starts[i - 1].when - starts[i - 1].duration) <
        1e-6,
    );
  done();
  await expect(listening).toBeVisible();
  await expect.poll(() => audio).toBeGreaterThan(5);

  // Speaking again shuts the microphone and says so to the server.
  speak(0.5, "좋아요!");
  await expect(speaking).toBeVisible();
  await expect.poll(() => ended).toBe(1);
  const heard = audio;
  // The verdict arrives while praise is still playing: the screen waits.
  send({
    toolCall: {
      functionCalls: [{ id: "a", name: "next_step", args: { result: "good" } }],
    },
  });
  await page.waitForTimeout(200);
  await expect(now).toContainText("2人です。");
  assert.equal(answers.length, 0);
  await expect(now).toContainText("韓国語のメニューはありますか？");
  await expect.poll(() => answers.length).toBe(1);
  assert.equal(answers[0].id, "a");
  assert.equal(answers[0].name, "next_step");
  assert(answers[0].response.result.includes("韓国語のメニュー"));
  assert.equal(audio, heard);

  // Buttons cut in, keep the sentence, and drop the interrupted reply.
  speak(5, "이번에는");
  await expect(page.getByText(/이번에는/)).toHaveCount(1);
  await button("천천히 듣기").click();
  await expect.poll(() => texts.length).toBe(2);
  assert.match(texts[1], /천천히/);
  const before = await page.evaluate(() => window.starts.length);
  speak(5, "버릴 말");
  send({ serverContent: { interrupted: true } });
  send({ serverContent: { turnComplete: true } });
  speak(0.2, "천천히 할게요.");
  await expect(page.getByText(/천천히 할게요/)).toHaveCount(1);
  await expect(page.getByText(/버릴 말/)).toHaveCount(0);
  assert.equal(await page.evaluate(() => window.starts.length), before + 1);
  await expect(now).toContainText("韓国語のメニュー");
  done();
  await expect(listening).toBeVisible();
  await button("다시 듣기").click();
  await expect.poll(() => texts.length).toBe(3);
  assert.match(texts[2], /다시 듣기/);
  speak(0.2);
  done();
  await expect(listening).toBeVisible();

  // Next moves the screen and the teacher together.
  await button("다음 문장").click();
  await expect(now).toContainText("おすすめは何ですか？");
  await expect.poll(() => texts.length).toBe(4);
  assert(texts[3].includes("おすすめは何ですか？"));
  // A tap while a verdict waits moves one step, not two.
  speak(5);
  send({
    toolCall: {
      functionCalls: [{ id: "b", name: "next_step", args: { result: "good" } }],
    },
  });
  await page.waitForTimeout(100);
  await button("다음 문장").click();
  await expect(now).toContainText("식당 상황극");
  await expect(now.getByText("2人です。")).toBeVisible();
  await expect.poll(() => answers.length).toBe(2);
  assert.match(answers[1].response.result, /상황극/);
  assert.equal(texts.length, 4);
  await button("상황극 마치기").click();
  await expect(now).toContainText("これを1つください。");

  // A dropped call still reviews what was met, without any other request.
  socket.close({ code: 1011, reason: "mock" });
  await expect(page.getByText(/연결이 종료됐습니다/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "배운 문장" })).toBeVisible();
  const review = await page.locator(".lang-item").allInnerTexts();
  assert.deepEqual(
    review.map((text) => text.includes("다시 연습해요")),
    [false, true, false, true],
  );
  assert(review[0].includes("후타리데스.") && review[0].includes("2명입니다."));
  assert.equal(generated, 0);

  // Finishing the last step says goodbye and hangs up by itself.
  await button("수업 시작").click();
  await expect(now).toContainText("2人です。");
  await expect.poll(() => texts.length).toBe(6);
  for (let step = 0; step < 12; step++)
    await page
      .getByRole("button", { name: /^(다음 문장|상황극 마치기)$/ })
      .click();
  await expect.poll(() => texts.at(-1)).toMatch(/수업이 끝났습니다/);
  speak(0.2, "수고했어요.");
  done();
  await expect(page.getByText("수업을 모두 마쳤어요.")).toBeVisible();
  await expect(page.locator(".lang-item")).toHaveCount(9);
  assert.equal(generated, 0);
  assert.deepEqual(errors, []);
  console.log("Japanese lesson passed");
} finally {
  await browser.close();
  await new Promise((resolve, reject) =>
    server.httpServer.close((error) => (error ? reject(error) : resolve())),
  );
}
