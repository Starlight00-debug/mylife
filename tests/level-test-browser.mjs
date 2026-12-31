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

  let readingCalls = 0;
  let speakingCalls = 0;
  let failSpeakingOnce = true;
  let failPrimaryOnce = true;
  const readingRequestBodies = [];
  const calledModels = [];

  await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
    const url = new URL(route.request().url());
    const modelMatch = url.pathname.match(/\/models\/([^:]+):/);
    const modelName = modelMatch ? modelMatch[1] : "";
    calledModels.push(modelName);
    const rawBody = route.request().postData() ?? "";
    const body = route.request().postDataJSON();
    const isReadingReq = Boolean(
      body.generationConfig?.responseSchema?.properties?.items,
    );

    if (isReadingReq) {
      readingCalls++;
      readingRequestBodies.push(rawBody);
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
                      text: JSON.stringify({
                        items: [
                          { index: 1, transcript: "おはようございます", hiragana: "おはようございます" },
                          { index: 2, transcript: "水を2杯ください", hiragana: "みずをにはいください" },
                          { index: 3, transcript: "駅まで歩いて10分くらいです", hiragana: "えきまであるいてじゅっぷんくらいです" },
                          { index: 4, transcript: "明日の朝8時にホテルを出る予定です", hiragana: "あしたのあさはちじにほてるをでるよていです" },
                          { index: 5, transcript: "日本語はまだ難しいですが毎日少しずつ練習しています", hiragana: "にほんごはまだむずかしいですがまいにちすこしずつれんしゅうしています" },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }) +
          "\n\n",
      });
    }

    speakingCalls++;
    if (failSpeakingOnce) {
      failSpeakingOnce = false;
      return route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ error: { status: "INVALID_ARGUMENT" } }),
      });
    }
    if (failPrimaryOnce && modelName === "gemini-helium") {
      failPrimaryOnce = false;
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: { status: "UNAVAILABLE" } }),
      });
    }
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
                    text: JSON.stringify({
                      perQuestion: [
                        { index: 1, sentence: 4, vocabulary: 4, grammar: 4, flow: 4 },
                        { index: 2, sentence: 4, vocabulary: 3, grammar: 4, flow: 4 },
                      ],
                      pronunciationTips: [
                        "장음(お)을 조금 더 길게 끌어 주세요.",
                      ],
                      strength: "질문에 맞게 짧은 일본어 문장으로 잘 답했어요.",
                      nextFocus: "이유를 말할 때 から를 붙여 보세요.",
                    }),
                  },
                ],
              },
            },
          ],
        }) +
        "\n\n",
    });
  });

  const button = (name) => page.getByRole("button", { name, exact: true });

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
          // Seed 1 past Japanese level test (form 3 -> next should rotate to form 1!) AND 2 free-talk rows
          tx.objectStore("talkScores").put({
            id: "lt-prev",
            createdAt: "2026-12-10T10:00:00.000Z",
            updatedAt: "2026-12-10T10:00:00.000Z",
            deletedAt: null,
            callId: "lt-prev-call",
            lang: "ja",
            date: "2026-12-10",
            durationSec: 140,
            metrics: {
              userTurns: 9,
              ownTurns: 4,
              exampleTurns: 0,
              exampleRatio: 0,
              avgTurnLength: 0,
              lengthUnit: "words",
              uniqueWords: 0,
              responseMedianSec: null,
              responseEstimated: false,
            },
            scores: { sentence: 3, vocabulary: 3, grammar: 3, flow: 3 },
            total: 60,
            exampleRatio: 0,
            strength: "지난 강점",
            nextFocus: "지난 과제",
            model: "gemini-helium",
            rubricVersion: 1,
            kind: "level-test",
            testForm: 3,
            readingScore: 60,
            speakingScore: 60,
            scoringModel: "gemini-helium",
            scoringRubricVersion: 1,
          });
          for (const [id, date, total] of [
            ["ft-1", "2026-12-12", 50],
            ["ft-2", "2026-12-15", 55],
          ]) {
            tx.objectStore("talkScores").put({
              id,
              createdAt: `${date}T10:00:00.000Z`,
              updatedAt: `${date}T10:00:00.000Z`,
              deletedAt: null,
              callId: id,
              lang: "ja",
              date,
              durationSec: 90,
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
              total,
              exampleRatio: 17,
              strength: "자유 대화",
              nextFocus: "연습",
              model: "gemini-helium",
              rubricVersion: 1,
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

  // Check English & Chinese also expose Level Test entry cleanly
  await button("영어").click();
  await expect(page.locator(".level-test-growth-card")).toContainText("영어 레벨 테스트");
  await button("레벨 테스트 시작").click();
  await expect(page.locator(".level-test-card")).toContainText("읽기 1 / 5");
  await button("← 언어로 돌아가기").click();

  await button("중국어").click();
  await expect(page.locator(".level-test-growth-card")).toContainText("중국어 레벨 테스트");
  await button("레벨 테스트 시작").click();
  await expect(page.locator(".level-test-card")).toContainText("nǐ hǎo, xiè xie.");
  await expect(page.locator(".level-test-card")).toContainText("니 하오, 시에 시에.");
  await button("← 언어로 돌아가기").click();

  // Japanese: verify previous level test card is separate from free-talk count (2 free-talk rows -> "3번 더 대화하면")
  await button("일본어").click();
  await expect(page.locator(".level-test-growth-card")).toContainText("60점");
  await expect(page.locator(".level-test-growth-card")).toContainText("2026-12-24");
  await expect(page.locator(".talk-growth-card")).toContainText("3번 더 대화하면");

  // Start Japanese Level Test (should rotate from form 3 -> form 1 / 시험지 A)
  await button("레벨 테스트 시작").click();
  await expect(page.locator(".level-test-head")).toContainText("시험지 A");

  // Helper to record >= 1.15s take via fake mic
  async function recordTake() {
    await button("녹음 시작").click();
    await page.waitForTimeout(1250);
    await button("녹음 끝").click();
    await expect(page.getByText(/녹음 완료/)).toBeVisible();
  }

  // Reading 1: record, verify re-record works ONCE, and verify leave guard warns before discarding!
  await expect(page.locator(".level-test-card")).toContainText("おはようございます。");
  await expect(page.locator(".level-test-card")).toContainText("오하요고자이마스.");
  await recordTake();
  await button("다시 녹음 (1회 남음)").click();
  await page.waitForTimeout(1250);
  await button("녹음 끝").click();
  await expect(page.getByText("다시 녹음 1회 사용 완료")).toBeVisible();

  // Leave guard warning
  await button("← 언어로 돌아가기").click();
  await expect(page.getByText(/녹음한 내용이 모두 버려져요/)).toBeVisible();
  await button("계속 진행").click();

  await button("다음 문항 →").click();
  // Reading 2..5
  for (let i = 2; i <= 5; i++) {
    await recordTake();
    await button("다음 문항 →").click();
  }

  // Speaking 1..2 recorded, Speaking 3..4 skipped with "모르겠어요"
  await expect(page.locator(".level-test-card")).toContainText("말하기 1 / 4");
  await expect(page.locator(".level-test-card")).toContainText("좋아하는 음식은 무엇인가요?");
  await recordTake();
  await button("다음 문항 →").click();

  await expect(page.locator(".level-test-card")).toContainText("말하기 2 / 4");
  await recordTake();
  await button("다음 문항 →").click();

  await expect(page.locator(".level-test-card")).toContainText("말하기 3 / 4");
  await button("모르겠어요").click();

  await expect(page.locator(".level-test-card")).toContainText("말하기 4 / 4");
  await button("모르겠어요").click();

  // Summary screen: 5 reading, 2 speaking, 2 skipped
  await expect(page.locator(".level-test-summary")).toContainText("5 / 5");
  await expect(page.locator(".level-test-summary")).toContainText("2 / 4");
  await expect(page.locator(".level-test-summary")).toContainText("넘김 2개");

  // First submit: Request 1 succeeds, Request 2 fails -> recordings stay, retry button shown
  await button("채점 시작").click();
  await expect(button("채점 다시 시도")).toBeVisible();
  assert.equal(readingCalls, 1);
  assert.equal(speakingCalls, 1);

  // Verify Request 1 NEVER contained ground-truth reading sentences!
  for (const forbidden of [
    "おはようございます",
    "水を二杯ください",
    "駅まで歩いて十分くらいです",
    "明日の朝、八時にホテルを出る予定です",
    "日本語はまだ難しいですが",
  ]) {
    assert.ok(
      !readingRequestBodies[0].includes(forbidden),
      `Reference sentence leaked into Request 1: ${forbidden}`,
    );
  }

  // Retry scoring with simulated local save failure -> Request 1 is cached (still 1!), Request 2 falls back to gemini-3.8-flash!
  await page.evaluate(() => {
    window.__failTalkScoreSave = true;
  });
  await button("채점 다시 시도").click();
  // Reading 100, Speaking = (16+15)/80 = 39 -> Total = round((100+39)/2) = 70
  await expect(page.locator(".level-test-result")).toContainText("70점");
  await expect(page.locator(".level-test-result")).toContainText("지난 시험 대비 +10점");
  await expect(page.locator(".level-test-result")).toContainText("다른 모델 채점");
  await expect(page.locator(".level-test-result")).toContainText("장음(お)을 조금 더 길게");
  await expect(button("점수 다시 저장")).toBeVisible();
  assert.equal(readingCalls, 1); // Cached!

  // Retry save -> 0 extra Gemini calls, saves once
  const callsBeforeSaveRetry = readingCalls + speakingCalls;
  await page.evaluate(() => {
    window.__failTalkScoreSave = false;
  });
  await button("점수 다시 저장").click();
  await expect(button("점수 다시 저장")).toHaveCount(0);
  assert.equal(readingCalls + speakingCalls, callsBeforeSaveRetry);

  // Back to Language tab (no warning because saved & recordings discarded)
  await button("언어 탭으로 돌아가기").click();
  await expect(page.locator(".level-test-growth-card")).toContainText("70점");
  await expect(page.locator(".level-test-growth-card")).toContainText("지난 시험 대비 +10점");
  await expect(page.locator('[data-different-model="true"]')).toHaveCount(1);
  // Free talk still has only 2 rows ("3번 더 대화하면"), completely unpolluted!
  await expect(page.locator(".talk-growth-card")).toContainText("3번 더 대화하면");

  // No horizontal overflow at 390x844
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
  console.log("Level test E2E passed");
} finally {
  await browser.close();
  await new Promise((resolve, reject) =>
    server.httpServer.close((error) => (error ? reject(error) : resolve())),
  );
}
