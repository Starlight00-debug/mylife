import { chromium } from "@playwright/test";
import { preview } from "vite";
import assert from "node:assert/strict";

// Gemini is always mocked here. Screenshots are written only when asked for.
const shots = process.env.SCREENSHOT_DIR;
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const browser = await chromium.launch({
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
  ],
});
const line = (n) => ({
  text: `ご注文は${n}番でよろしいでしょうか？`,
  reading: `ごちゅうもんは ${n}ばんで よろしいでしょうか？`,
  koreanReading: `고추몬와 ${n}반데 요로시이데쇼카?`,
  meaning: `주문은 ${n}번으로 하시겠습니까?`,
});
const heard = { understood: true, reason: "" };

async function flow(colorScheme) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
    permissions: ["microphone"],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.addInitScript(() => {
    window.tracks = [];
    const get = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async (c) => {
      const stream = await get(c);
      window.tracks.push(...stream.getTracks());
      return stream;
    };
  });
  const answers = [];
  const requests = [];
  await page.route(
    "https://generativelanguage.googleapis.com/**",
    async (route) => {
      requests.push(route.request().postDataJSON());
      const answer = answers.shift();
      if (!answer) return route.fulfill({ status: 429, json: {} });
      await route.fulfill({
        json: {
          candidates: [
            { content: { parts: [{ text: JSON.stringify(answer) }] } },
          ],
        },
      });
    },
  );
  const button = (name) =>
    page.locator(".language").getByRole("button", { name, exact: true });
  const nav = (name) =>
    page.locator("nav").getByRole("button", { name, exact: true }).click();
  const twice = (el) => {
    el.click();
    el.click();
  };
  const live = () =>
    page.evaluate(
      () => window.tracks.filter((t) => t.readyState === "live").length,
    );
  const rows = (store) =>
    page.evaluate(
      (store) =>
        new Promise((resolve) => {
          const open = indexedDB.open("mylife");
          open.onsuccess = () => {
            const all = open.result
              .transaction(store)
              .objectStore(store)
              .getAll();
            all.onsuccess = () => {
              open.result.close();
              resolve(all.result);
            };
          };
        }),
      store,
    );
  async function check(name) {
    const clipped = await page
      .locator(".language *:not(audio),nav button")
      .evaluateAll((nodes) =>
        nodes
          .filter(
            (n) =>
              n.clientWidth &&
              (n.scrollWidth > n.clientWidth + 1 ||
                n.scrollHeight > n.clientHeight + 1),
          )
          .map((n) => n.outerHTML.slice(0, 160)),
      );
    assert.deepEqual(clipped, [], name);
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= 390),
    );
    if (shots)
      await page.locator(".language").screenshot({
        path: `${shots}/${colorScheme}-${name}.png`,
      });
  }
  async function record(ms = 1300) {
    await button("● 녹음 시작").click();
    await button("완료").waitFor();
    await page.waitForTimeout(ms);
  }

  await page.goto(server.resolvedUrls.local[0]);
  await nav("언어");

  // Repeat after me: consent and key first, a failure keeps the take.
  await button("따라 말하기").click();
  await record(300);
  assert.equal(await live(), 1);
  await check("recording");
  await button("취소하고 다시").click();
  await button("완료").waitFor();
  await page.waitForTimeout(1300);
  await button("완료").click();
  await button("AI에게 들려주기").waitFor();
  assert.equal(await live(), 0);
  assert(await button("AI에게 들려주기").isDisabled());
  await button("Gemini 설정 바로가기").click();
  await page.locator(".language input[type=password]").fill("test-only");
  await button("키 저장").click();
  await button("언어 연습 전송에 동의").click();
  await page.locator(".consent-box").waitFor({ state: "detached" });
  await check("take");
  assert.equal(requests.length, 0);
  await button("AI에게 들려주기").click();
  await button("다시 시도").waitFor();
  assert.equal(requests.length, 1);
  answers.push({
    ...heard,
    heard: "すみません",
    delivered: "partly",
    summary: "앞부분은 잘 들렸어요.",
    awkward: [
      { sound: "츠", tip: "혀끝을 윗니 뒤에 가볍게 대고 말해 보세요." },
    ],
    nextTry: "문장 끝을 조금 더 천천히 말해 보세요.",
  });
  await button("다시 시도").evaluate(twice);
  await page.getByText("일부만 전달돼요").waitFor();
  assert.equal(requests.length, 2);
  await check("repeat");

  // Moving to another tab turns the microphone off and keeps the take.
  await record();
  await nav("홈");
  await page.waitForFunction(() =>
    window.tracks.every((t) => t.readyState === "ended"),
  );
  await nav("언어");
  await button("아직 마치지 않은 녹음 1개 보기 →").click();
  await button("AI에게 들려주기").waitFor();
  await check("pending");
  await button("지우고 다시 녹음").click();
  await page.getByText("남은 녹음이 없어요.").waitFor();
  await button("← 연습으로 돌아가기").click();

  // Role play: one line at a time, help shows two answers.
  await button("상황극").click();
  answers.push({
    ...heard,
    heard: "",
    reply: line(1),
    hints: [line(2), line(3)],
  });
  await button("상황극 시작").evaluate(twice);
  await page.getByText(line(1).koreanReading).waitFor();
  assert.equal(await page.getByText(line(2).text).count(), 0);
  await button("도움").click();
  await page.getByText(line(2).text).waitFor();
  await page.getByText(line(3).text).waitFor();
  await check("roleplay");
  await record();
  await button("완료").click();
  answers.push({
    ...heard,
    heard: "はい",
    reply: line(4),
    hints: [line(5), line(6)],
  });
  await button("이 대답 보내기").evaluate(twice);
  await page.getByText("1 / 6번").waitFor();
  assert.equal(requests.length, 4);
  await button("여기서 마치기").click();

  // English speaking, then an expression becomes a card.
  await button("영어").click();
  await button("말하기").click();
  await record();
  await button("완료").click();
  answers.push({
    ...heard,
    summary: "하고 싶은 말을 끝까지 이어 갔어요.",
    strengths: ["I usually wake up early."],
    corrections: [
      {
        said: "Yesterday I go to the market.",
        better: "I went to the market yesterday.",
        meaning: "어제 시장에 갔어요.",
        reason: "지난 일이라 went를 써요.",
        confidence: "high",
      },
    ],
    phrases: ["I'm a morning person.", "It depends.", "I slept in."].map(
      (text) => ({ text, meaning: "바로 쓸 표현" }),
    ),
  });
  await button("AI에게 들려주기").click();
  await page.getByText("I went to the market yesterday.").waitFor();
  await check("speaking");
  await button("＋ 카드로 저장").first().click();
  await button("✓ 카드에 있어요").waitFor();

  // English talk: spoken or written answers, six at most.
  await button("이어 말하기").click();
  const question = (n) => ({
    ...heard,
    heard: "x",
    reply: { text: `What about number ${n}?`, meaning: `${n}번은 어때요?` },
  });
  answers.push(question(1));
  await button("질문 받기").click();
  for (let n = 1; n <= 6; n++) {
    await page.getByLabel("글로 답하기").fill(`Answer ${n}`);
    answers.push(
      n < 6 ? question(n + 1) : { ...heard, heard: "x", closing: "잘했어요." },
    );
    await button("글 보내기").evaluate(twice);
    await page.getByText(`${n} / 6번`).waitFor();
  }
  await page.getByText("마무리 · 잘했어요.").waitFor();
  assert.equal(await page.getByLabel("글로 답하기").count(), 0);
  assert.equal(requests.length, 12);
  await check("conversation");

  await button("카드").click();
  await button("정답 보기").click();
  await page.getByText("어제 시장에 갔어요.").waitFor();
  await check("card");
  await button("알았음").click();
  await page.getByText("남은 복습 0장 · 저장한 표현 1장").waitFor();

  // Everything is still there after a restart.
  await page.reload();
  await nav("언어");
  await button("말하기").click();
  await button("지난 연습 1개 보기").click();
  await page.locator(".language .card .answer").click();
  await page.getByText("I went to the market yesterday.").waitFor();
  const sessions = await rows("langSessions");
  assert.deepEqual(sessions.map((s) => s.mode).sort(), [
    "conversation",
    "repeat",
    "roleplay",
    "speaking",
  ]);
  const recordings = await rows("recordings");
  assert.equal(recordings.length, 3);
  assert(recordings.every((r) => r.kind === "language" && !r.langDraft));
  assert.deepEqual(errors, []);
  await context.close();
  console.log(colorScheme, "language speaking flow passed");
}
try {
  await Promise.all(["light", "dark"].map(flow));
} finally {
  await browser.close();
  await server.close();
}
