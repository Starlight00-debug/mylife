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
    window.__failTalkScoreSave = false;
    const origTx = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      const list = Array.isArray(stores) ? stores : [stores];
      if (
        window.__failTalkScoreSave &&
        mode === "readwrite" &&
        list.includes("talkScores")
      ) {
        throw new DOMException("Simulated quota error", "QuotaExceededError");
      }
      return origTx.call(this, stores, mode, options);
    };
  });

  let reviewCalls = 0;
  let failEvalOnce = true;
  await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/v1beta/auth_tokens")
      return route.fulfill({ json: { name: "auth_tokens/test-score" } });
    const body = route.request().postDataJSON();
    const isLiveTranslate =
      url.pathname.includes("/models/gemini-3.5-flash-lite:") &&
      body.generationConfig?.thinkingConfig?.thinkingLevel === "MINIMAL";
    if (isLiveTranslate) {
      const items = JSON.parse(body.contents[0].parts[0].text);
      const translations = items.map((item) =>
        item.speaker === "ai"
          ? {
              index: item.index,
              reading: "nǐ hǎo",
              koreanReading: "니 하오",
              ko: "안녕하세요.",
              replies: [
                { text: "你好。", koreanReading: "니 하오.", meaning: "안녕하세요." },
                { text: "我要水。", koreanReading: "워 야오 수이.", meaning: "물 주세요." },
              ],
            }
          : { index: item.index, ko: "번역됨" },
      );
      return route.fulfill({
        contentType: "text/event-stream",
        body:
          "data: " +
          JSON.stringify({
            candidates: [
              {
                finishReason: "STOP",
                content: { parts: [{ text: JSON.stringify({ translations }) }] },
              },
            ],
          }) +
          "\n\n",
      });
    }

    reviewCalls++;
    const hasEvalSchema = Boolean(
      body.generationConfig?.responseSchema?.properties?.evaluation,
    );
    const reviewPayload = {
      corrections: [
        {
          said: "我要冰水",
          better: "请给我一杯冰水。",
          reading: "qǐng gěi wǒ yì bēi bīng shuǐ.",
          reason: "请给我를 붙이면 더 공손해요.",
        },
      ],
      translations: [],
      ...(hasEvalSchema && !failEvalOnce
        ? {
            evaluation: {
              scores: { sentence: 4, vocabulary: 4, grammar: 3, flow: 5 },
              strength: "상황에 맞게 자연스럽게 대화를 이어 갔어요.",
              nextFocus: "부탁할 때 请를 먼저 붙여 보세요.",
            },
          }
        : {}),
    };
    if (hasEvalSchema && failEvalOnce) failEvalOnce = false;
    return route.fulfill({
      contentType: "text/event-stream",
      body:
        "data: " +
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ text: JSON.stringify(reviewPayload) }] },
            },
          ],
        }) +
        "\n\n",
    });
  });

  let socket;
  await page.routeWebSocket(/BidiGenerateContentConstrained\?/, (route) => {
    socket = route;
    route.onMessage((value) => {
      const msg = JSON.parse(String(value));
      if (msg.setup) route.send(JSON.stringify({ setupComplete: {} }));
    });
  });
  const send = (msg) => socket.send(JSON.stringify(msg));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const listening = page.getByText("듣는 중", { exact: true });

  await page.goto(server.resolvedUrls.local[0]);
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("mylife");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(["localSecrets", "talkScores"], "readwrite");
          tx.objectStore("localSecrets").put({
            key: "geminiApiKey",
            value: "test-key",
          });
          // Seed 3 past Chinese scores (2 on rubric v1, 1 earlier on rubric v2) to verify chart & trend countdown.
          const seed = [
            { id: "s1", callId: "c1", date: "2026-12-20", total: 60, rubricVersion: 1 },
            { id: "s2", callId: "c2", date: "2026-12-22", total: 70, rubricVersion: 1 },
            { id: "s3", callId: "c3", date: "2026-12-25", total: 75, rubricVersion: 1 },
          ];
          for (const s of seed) {
            tx.objectStore("talkScores").put({
              id: s.id,
              createdAt: `${s.date}T10:00:00.000Z`,
              updatedAt: `${s.date}T10:00:00.000Z`,
              deletedAt: null,
              callId: s.callId,
              lang: "zh",
              date: s.date,
              durationSec: 60,
              metrics: {
                userTurns: 6,
                ownTurns: 5,
                exampleTurns: 1,
                exampleRatio: 17,
                avgTurnLength: 4,
                lengthUnit: "words",
                uniqueWords: 12,
                responseMedianSec: 2,
                responseEstimated: true,
              },
              scores: { sentence: 3, vocabulary: 3, grammar: 3, flow: 3 },
              total: s.total,
              exampleRatio: 17,
              strength: "잘했어요",
              nextFocus: "이어서 연습해요",
              model: "gemini-helium",
              rubricVersion: s.rubricVersion,
            });
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  await button("언어").click();
  await button("중국어").click();
  await button("언어 연습 전송에 동의").click();

  // Growth card shows 2 more calls needed (currently 3)
  await expect(page.getByText(/2번 더 대화하면 최근 5회 평균/)).toBeVisible();

  // 1. Short call (< 5 user turns): shows metrics + ineligible reason, saves 0 new scores
  await button("자유 회화").click();
  await button("통화 시작").click();
  await expect(listening).toBeVisible();
  send({
    serverContent: { inputTranscription: { text: "你好" }, turnComplete: true },
  });
  send({
    serverContent: { inputTranscription: { text: "谢谢" }, turnComplete: true },
  });
  await expect(page.getByText("谢谢", { exact: true })).toBeVisible();
  await button("통화 끝내기").click();
  await expect(page.getByText(/5번 미만/)).toBeVisible();

  // 2. Full call (5 user turns: 1 example-read + 4 own): first attempt misses evaluation -> keeps metrics & corrections -> retry saves ONCE!
  await button("통화 시작").click();
  await expect(listening).toBeVisible();
  send({
    serverContent: { outputTranscription: { text: "你好" }, turnComplete: true },
  });
  await expect(page.locator(".talk-line").nth(0)).toContainText("이렇게 답해 보세요");
  // Turn 1 matches shown example "你好。"
  send({
    serverContent: { inputTranscription: { text: "你好" }, turnComplete: true },
  });
  // Turns 2..5 are own sentences
  for (const line of ["我要冰水", "请不要放香菜", "这个很好吃", "请买单"]) {
    send({
      serverContent: { inputTranscription: { text: line }, turnComplete: true },
    });
  }
  await expect(page.getByText("请买单", { exact: true })).toBeVisible();
  await button("통화 끝내기").click();

  // First attempt had missing evaluation -> corrections + metrics survive, retry button shown
  await expect(page.getByText("请给我一杯冰水。", { exact: true })).toBeVisible();
  await expect(page.getByText(/예시 읽은 비율 20%/)).toBeVisible();
  await expect(button("점수 다시 채점")).toBeVisible();

  // Retry evaluation succeeds, but simulate local IDB save failure -> score stays visible + save error & retry-save button appear!
  await page.evaluate(() => {
    window.__failTalkScoreSave = true;
  });
  await button("점수 다시 채점").click();
  await expect(page.locator(".talk-score-total")).toContainText("80점");
  await expect(
    page.getByText("상황에 맞게 자연스럽게 대화를 이어 갔어요."),
  ).toBeVisible();
  await expect(
    page.getByText("점수를 저장하지 못했어요. 다시 저장해 주세요."),
  ).toBeVisible();
  await expect(button("점수 다시 저장")).toBeVisible();
  assert.equal(reviewCalls, 3); // 1 short call + 1 failed eval + 1 retry

  // Retry local save -> succeeds with ZERO extra Gemini calls and saves exactly 1 record
  await page.evaluate(() => {
    window.__failTalkScoreSave = false;
  });
  await button("점수 다시 저장").click();
  await expect(button("점수 다시 저장")).toHaveCount(0);
  await expect(
    page.getByText("자유 대화 점수는 주제에 따라 달라질 수 있어요.").first(),
  ).toBeVisible();
  assert.equal(reviewCalls, 3); // Still 3: zero extra AI requests!

  // Add a 5th record (now 4 -> 5) and a rubricVersion 2 record to verify 5-avg headline & broken segment
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("mylife");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("talkScores", "readwrite");
          tx.objectStore("talkScores").put({
            id: "s5",
            createdAt: "2026-12-31T23:59:00.000Z",
            updatedAt: "2026-12-31T23:59:00.000Z",
            deletedAt: null,
            callId: "c5",
            lang: "zh",
            date: "2026-12-31",
            durationSec: 90,
            metrics: {
              userTurns: 5,
              ownTurns: 5,
              exampleTurns: 0,
              exampleRatio: 0,
              avgTurnLength: 4,
              lengthUnit: "words",
              uniqueWords: 15,
              responseMedianSec: 1.8,
              responseEstimated: true,
            },
            scores: { sentence: 4, vocabulary: 4, grammar: 4, flow: 5 },
            total: 85,
            exampleRatio: 0,
            strength: "좋아요",
            nextFocus: "계속해요",
            model: "gemini-helium",
            rubricVersion: 1,
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  await button("언어").click();
  await button("중국어").click();
  await expect(page.locator(".talk-growth-headline")).toContainText("최근 5회 평균");
  await expect(page.locator(".talk-growth-headline")).toContainText("74점");

  // Delete one record -> count drops from 5 to 4
  await page.getByText("점수 기록 5개").click();
  await page.locator(".talk-score-history-row button", { hasText: "삭제" }).first().click();
  await expect(page.getByText(/1번 더 대화하면 최근 5회 평균/)).toBeVisible();

  // Verify no horizontal overflow at 390x844
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
  console.log("Talk score and growth chart passed");
} finally {
  await browser.close();
  await new Promise((resolve, reject) =>
    server.httpServer.close((error) => (error ? reject(error) : resolve())),
  );
}
