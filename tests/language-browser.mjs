import { chromium } from "@playwright/test";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || undefined,
});
try {
  for (const colorScheme of ["light", "dark"]) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      colorScheme,
      isMobile: true,
      hasTouch: true,
    });
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.resolvedUrls.local[0]);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    async function check() {
      const clipped = await page
        .locator(".language *,nav button,.problem-link")
        .evaluateAll((nodes) =>
          nodes
            .filter(
              (n) =>
                n.clientWidth &&
                (n.scrollWidth > n.clientWidth + 1 ||
                  n.scrollHeight > n.clientHeight + 1),
            )
            .map((n) => n.outerHTML.slice(0, 140)),
        );
      assert.deepEqual(clipped, []);
    }
    await click("언어");
    await page.evaluate(() => {
      window.plays = [];
      Object.defineProperty(window, "speechSynthesis", {
        value: {
          getVoices: () => [],
          cancel() {},
          speak({ text, lang, rate }) {
            window.plays.push([text, lang, rate]);
          },
        },
      });
      window.SpeechSynthesisUtterance = class {
        constructor(text) {
          this.text = text;
        }
      };
    });
    await click("▶ 듣기");
    await page.getByText(/일본어 음성을 찾지/).waitFor();
    await page.evaluate(() => {
      speechSynthesis.getVoices = () => [{ lang: "ja-JP", localService: true }];
    });
    await page.getByLabel("여행 상황").selectOption("hotel");
    await page.locator(".language summary").click();
    await check();
    await click("체크인 전에 짐을 맡길 수 있습니까?");
    await check();
    await page.getByLabel("여행 상황").selectOption("directions");
    await page.locator(".language .card select").selectOption("exit");
    await page
      .getByText("실례합니다. 출구는 어느 쪽입니까?", { exact: true })
      .waitFor();
    await check();
    await click("▶ 듣기");
    await click("느리게 듣기");
    assert.deepEqual(
      await page.evaluate(() => window.plays),
      [1, 0.7].map((rate) => [
        "すみません。出口はどちらですか？",
        "ja-JP",
        rate,
      ]),
    );
    await page.getByLabel("한글 발음 가리기").check();
    await page.locator(".pronunciation").waitFor({ state: "hidden" });
    await click("대답 맞히기");
    await page.locator(".language .card .answer").first().click();
    await check();
    await click("카드");
    await click("정답 보기");
    await check();
    // Fail only the first card write. Retry the open answer without revealing again.
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name !== "langCards") return put.apply(this, args);
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Simulated full storage", "QuotaExceededError");
      };
    });
    await click("알았음");
    await page.getByText("저장하지 못했어요. 다시 시도해 주세요.").waitFor();
    // Tap the first available reveal button immediately, even between frames.
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        const button = [...document.querySelectorAll(".flashcard button")].find(
          (b) => b.textContent === "정답 보기" && !b.disabled,
        );
        if (!button) return;
        observer.disconnect();
        window.firstReveal =
          document.querySelector(".flashcard strong").textContent;
        button.click();
      });
      observer.observe(document.querySelector(".language"), {
        subtree: true,
        childList: true,
        attributes: true,
      });
    });
    await click("알았음");
    await page
      .locator(".flashcard strong")
      .getByText("い", { exact: true })
      .waitFor();
    assert.equal(await page.evaluate(() => window.firstReveal), "い");
    await page.getByRole("button", { name: "알았음", exact: true }).waitFor();
    await page.getByLabel("새 카드 묶음").selectOption("단어");
    await click("정답 보기");
    await click("모르겠음");
    await page.getByText("새로 배운 카드 2장", { exact: false }).waitFor();
    await click("영어");
    await page.locator(".language summary").click();
    await check();
    await click("다른 주제 →");
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.context().setOffline(true);
    await page.reload();
    await click("언어");
    await page.getByText("오늘의 주제", { exact: true }).waitFor();
    await click("일본어");
    await page.getByLabel("한글 발음 가리기").waitFor();
    assert.equal(await page.getByLabel("한글 발음 가리기").isChecked(), true);
    await click("홈");
    await page.getByText("오늘 복습할 카드").click();
    await page.getByText("새로 배운 카드 2장", { exact: false }).waitFor();
    await check();
    await page.clock.setFixedTime(new Date(Date.now() + 86400000));
    await click("홈");
    await page
      .getByText(/오늘 복습할 카드/)
      .filter({ hasText: "2장" })
      .click();
    await page.getByText(/남은 복습 2장/).waitFor();
    // Both previously graded cards must be shown face down when due again.
    await page
      .getByRole("button", { name: "정답 보기", exact: true })
      .waitFor();
    await click("정답 보기");
    await click("알았음");
    await page.getByText(/남은 복습 1장/).waitFor();
    // Finish the review and five new cards before extending today's quota.
    const mark = async () => {
      await click("정답 보기");
      await click("알았음");
    };
    await mark();
    for (let i = 0; i < 5; i++) await mark();
    await click("5장 더 배우기");
    await click("정답 보기");
    const current = await page.locator(".flashcard strong").innerText();
    await page.clock.setFixedTime(new Date(Date.now() + 2 * 86400000));
    // Trigger a render without unmounting Cards.
    await page.getByLabel("한글 발음 가리기").uncheck();
    // The previously missed card is due again alongside yesterday's five.
    await page.getByText(/남은 복습 6장 · 새로 배운 카드 0장/).waitFor();
    assert.equal(await page.locator(".flashcard strong").innerText(), current);
    await click("알았음");
    await page.getByText(/남은 복습 6장 · 새로 배운 카드 1장/).waitFor();
    for (let i = 0; i < 6; i++) await mark();
    await page.getByText(/남은 복습 0장 · 새로 배운 카드 1장/).waitFor();
    for (let i = 0; i < 4; i++) await mark();
    await page.getByText("오늘의 목표를 채웠어요!").waitFor();
    assert.equal(await page.locator(".flashcard").count(), 0);
    assert.deepEqual(errors, []);
    console.log(colorScheme, "390x844 passed");
    await page.context().close();
  }
  // No intervening reveal: the last graded card is the only review tomorrow.
  const repeat = await browser.newPage();
  repeat.setDefaultTimeout(6500);
  await repeat.goto(server.resolvedUrls.local[0]);
  const tap = (name) =>
    repeat.getByRole("button", { name, exact: true }).click();
  await tap("언어");
  await tap("카드");
  await tap("정답 보기");
  await tap("모르겠음");
  await repeat.getByText(/새로 배운 카드 1장/).waitFor();
  await repeat.clock.setFixedTime(new Date(Date.now() + 86400000));
  await repeat.getByLabel("한글 발음 가리기").check();
  await repeat.getByText(/남은 복습 1장/).waitFor();
  assert.equal(await repeat.locator(".flashcard strong").innerText(), "あ");
  await tap("정답 보기");
  await tap("알았음");
  await repeat.getByText(/남은 복습 0장/).waitFor();
  await repeat.context().close();

  // Cross midnight between grading and the queue refresh, with no intervening card.
  const midnight = await browser.newPage();
  midnight.setDefaultTimeout(6500);
  await midnight.clock.setFixedTime(new Date(2027, 0, 1, 23, 59, 59));
  await midnight.goto(server.resolvedUrls.local[0]);
  const press = (name) =>
    midnight.getByRole("button", { name, exact: true }).click();
  await press("언어");
  await press("카드");
  await press("정답 보기");
  await midnight.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === "langCards") {
        IDBObjectStore.prototype.put = put;
        const Clock = Date;
        window.Date = class extends Clock {
          constructor(...values) {
            super(...(values.length ? values : [2027, 0, 2, 0, 0, 1]));
          }
        };
      }
      return request;
    };
  });
  await press("모르겠음");
  await midnight.getByText(/남은 복습 1장/).waitFor();
  assert.equal(await midnight.locator(".flashcard strong").innerText(), "あ");
  await press("정답 보기");
  await press("알았음");
  await midnight.getByText(/남은 복습 0장/).waitFor();
  await midnight.context().close();
} finally {
  await browser.close();
  await server.close();
}
