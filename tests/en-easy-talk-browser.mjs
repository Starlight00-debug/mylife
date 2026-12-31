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

  await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/v1beta/auth_tokens")
      return route.fulfill({ json: { name: "auth_tokens/test-en-easy" } });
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
              ko: "피자와 치킨 중 어떤 걸 좋아해요?",
              replies: [
                { text: "I like pizza.", meaning: "저는 피자를 좋아해요." },
                { text: "I like chicken.", meaning: "저는 치킨을 좋아해요." },
              ],
            }
          : { index: item.index, ko: "저는 피자를 좋아해요." },
      );
      return route.fulfill({
        contentType: "text/event-stream",
        body:
          "data: " +
          JSON.stringify({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  parts: [
                    {
                      // Wrapped in code fence + prose to verify lenient parsing end-to-end
                      text:
                        "번역입니다:\n```json\n" +
                        JSON.stringify({ translations }) +
                        "\n```",
                    },
                  ],
                },
              },
            ],
          }) +
          "\n\n",
      });
    }

    // Post-call review wrapped in code fence + prose + omitted optional fields
    return route.fulfill({
      contentType: "text/event-stream",
      body:
        "data: " +
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  {
                    text:
                      "평가 결과예요:\n```json\n" +
                      JSON.stringify({
                        evaluation: {
                          scores: { sentence: 4, vocabulary: 4, grammar: 4, flow: 5 },
                          strength: "쉬운 문장으로 또박또박 잘 대답했어요.",
                          nextFocus: "좋아하는 이유도 짧게 덧붙여 보세요.",
                        },
                      }) +
                      "\n```\n잘했어요!",
                  },
                ],
              },
            },
          ],
        }) +
        "\n\n",
    });
  });

  const setups = [];
  let socket;
  await page.routeWebSocket(/BidiGenerateContentConstrained\?/, (route) => {
    socket = route;
    route.onMessage((value) => {
      const msg = JSON.parse(String(value));
      if (msg.setup) {
        setups.push(msg.setup);
        route.send(JSON.stringify({ setupComplete: {} }));
      }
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
          tx.objectStore("localSecrets").put({ key: "geminiApiKey", value: "test-key" });
          tx.objectStore("localSecrets").put({ key: "aiConsent:language", value: "true" });
          // Legacy English score WITHOUT difficulty -> must appear under 상!
          tx.objectStore("talkScores").put({
            id: "en-legacy",
            createdAt: "2026-12-20T10:00:00.000Z",
            updatedAt: "2026-12-20T10:00:00.000Z",
            deletedAt: null,
            callId: "en-legacy-call",
            lang: "en",
            date: "2026-12-20",
            durationSec: 100,
            metrics: {
              userTurns: 6,
              ownTurns: 6,
              exampleTurns: 0,
              exampleRatio: 0,
              avgTurnLength: 6,
              lengthUnit: "words",
              uniqueWords: 22,
              responseMedianSec: 1.9,
              responseEstimated: true,
            },
            scores: { sentence: 4, vocabulary: 3, grammar: 3, flow: 4 },
            total: 70,
            exampleRatio: 0,
            strength: "기존 상 기록",
            nextFocus: "계속 연습해요",
            model: "gemini-helium",
            rubricVersion: 1,
          });
          // Easy English score (하) -> must appear ONLY under 하!
          tx.objectStore("talkScores").put({
            id: "en-low-1",
            createdAt: "2026-12-22T10:00:00.000Z",
            updatedAt: "2026-12-22T10:00:00.000Z",
            deletedAt: null,
            callId: "en-low-call-1",
            lang: "en",
            date: "2026-12-22",
            durationSec: 90,
            metrics: {
              userTurns: 5,
              ownTurns: 4,
              exampleTurns: 1,
              exampleRatio: 20,
              avgTurnLength: 3.5,
              lengthUnit: "words",
              uniqueWords: 12,
              responseMedianSec: 2.4,
              responseEstimated: true,
            },
            scores: { sentence: 4, vocabulary: 4, grammar: 5, flow: 5 },
            total: 90,
            exampleRatio: 20,
            strength: "쉬운 문장을 잘 말했어요.",
            nextFocus: "한 문장 더 이어 보세요.",
            model: "gemini-helium",
            rubricVersion: 1,
            difficulty: "low",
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
  await button("영어").click();

  // 1. Growth chart separates 상 (legacy 70점) and 하 (90점)
  const growth = page.locator(".talk-growth-card");
  await expect(growth.getByRole("button", { name: "상", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(growth).toContainText("점수 기록 1개");
  await growth.getByText("점수 기록 1개").click();
  await expect(growth).toContainText("70점");
  await expect(growth).not.toContainText("90점");

  await growth.getByRole("button", { name: "하", exact: true }).click();
  await expect(growth).toContainText("점수 기록 1개");
  await expect(growth).toContainText("90점");
  await expect(growth).not.toContainText("70점");

  // 2. Open English live talk: default is 상, start call -> verify EXACT original prompt
  await button("실시간 회화").click();
  const diffGroup = page.getByRole("group", { name: "영어 회화 난이도" });
  await expect(diffGroup.getByRole("button", { name: "상", exact: true })).toHaveAttribute("aria-pressed", "true");

  await button("통화 시작").click();
  await expect(listening).toBeVisible();
  assert.equal(
    setups[0].systemInstruction.parts[0].text,
    "You are a friendly conversation partner for a language learner. Speak only in English and keep each reply short. Do not correct the learner during this conversation. Ask one simple question at a time. Start a casual conversation.",
  );
  await button("통화 끝내기").click();
  await expect(button("통화 시작")).toBeVisible();

  // 3. Switch to 하, verify easy topics & persistence across reload
  await diffGroup.getByRole("button", { name: "하", exact: true }).click();
  const topicOptions = await page
    .locator(".language select option")
    .allInnerTexts();
  assert.deepEqual(topicOptions, ["자유 대화", "음식", "학교", "취미", "가족", "주말"]);

  await page.reload();
  await button("언어").click();
  await button("영어").click();
  await button("실시간 회화").click();
  await expect(
    page
      .getByRole("group", { name: "영어 회화 난이도" })
      .getByRole("button", { name: "하", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");

  // 4. Run a full 하 conversation: verify middle-school setup, live translation + reply examples, and lenient score save
  await button("통화 시작").click();
  await expect(listening).toBeVisible();
  const lowSetup = setups[setups.length - 1];
  assert.ok(lowSetup.systemInstruction.parts[0].text.includes("middle-school"));
  assert.equal(
    lowSetup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs,
    1500,
  );

  send({
    serverContent: {
      outputTranscription: { text: "Do you like pizza or chicken?" },
      turnComplete: true,
    },
  });
  await expect(page.locator(".talk-line").nth(0)).toContainText("피자와 치킨 중 어떤 걸 좋아해요?");
  await expect(page.locator(".talk-line").nth(0)).toContainText("이렇게 답해 보세요");
  await expect(page.locator(".talk-line").nth(0)).toContainText("I like pizza.");

  // 5 user turns (1 example + 4 own)
  for (const line of [
    "I like pizza.",
    "I eat pizza on Friday.",
    "My family likes cheese pizza.",
    "It is very good.",
    "I also drink cola.",
  ]) {
    send({
      serverContent: { inputTranscription: { text: line }, turnComplete: true },
    });
  }
  await expect(page.getByText("I also drink cola.", { exact: true })).toBeVisible();
  await button("통화 끝내기").click();

  await expect(page.locator(".talk-score-card")).toContainText("하 · 중학생 기준");
  await expect(page.locator(".talk-score-total")).toContainText("85점");
  await expect(page.locator(".talk-score-card")).toContainText("예시 읽은 비율 20%");

  // 5. Return to English tab -> 하 now has 2 records, 상 still has 1 legacy record!
  await button("언어 화면으로").click();
  await expect(growth).toContainText("점수 기록 1개"); // 상 still 1!
  await growth.getByRole("button", { name: "하", exact: true }).click();
  await expect(growth).toContainText("점수 기록 2개"); // 하 now 2!
  await expect(growth).toContainText("85점");

  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
  console.log("English easy talk E2E passed");
} finally {
  await browser.close();
  await new Promise((resolve, reject) =>
    server.httpServer.close((error) => (error ? reject(error) : resolve())),
  );
}
