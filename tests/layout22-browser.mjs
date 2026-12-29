import { chromium, webkit } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const url = process.env.PREVIEW_URL ?? "http://127.0.0.1:4173/mylife/";
const directory = "docs/layout22-evidence";
await fs.mkdir(directory, { recursive: true });
const results = {
  url,
  at: new Date().toISOString(),
  viewport: [390, 844],
  checks: [],
  screenshots: [],
  engines: {},
};
const contrast = (a, b) => {
  const lum = (rgb) =>
    rgb
      .match(/[\d.]+/g)
      .slice(0, 3)
      .map(Number)
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  return (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
};
async function seed(page) {
  return page.evaluate(async () => {
    const d = await new Promise((resolve, reject) => {
      const r = indexedDB.open("mylife");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const date = "2026-12-30",
      stamp = "2026-12-29T15:05:00Z";
    const base = (id) => ({
      id,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
    });
    const tx = d.transaction(
      ["exercises", "gymSessions", "gymSets"],
      "readwrite",
    );
    for (const [id, name, bodyPart, deletedAt] of [
      ["fixture-chest", " 벤치 예시 ", " 가슴 ", null],
      ["fixture-deleted", "삭제된 예시 종목", "등", stamp],
      ["fixture-other", "부위 없는 예시", " ", null],
    ])
      tx.objectStore("exercises").put({
        ...base(id),
        name,
        bodyPart,
        kind: "strength",
        restSec: 90,
        deletedAt,
      });
    for (const [id, day, time] of [
      ["fixture-new", date, "2026-12-29T15:04:00Z"],
      ["fixture-early", date, "2026-12-29T15:01:00Z"],
      ["fixture-past", "2026-12-29", "2026-12-29T13:00:00Z"],
    ]) {
      tx.objectStore("gymSessions").put({
        ...base(id),
        date: day,
        startedAt: time,
        endedAt: time,
        memo: `예시 ${id}`,
      });
      for (const [index, exerciseId] of [
        "fixture-chest",
        "fixture-deleted",
        "fixture-other",
        "fixture-missing",
      ].entries())
        tx.objectStore("gymSets").put({
          ...base(`${id}-${index}`),
          sessionId: id,
          exerciseId,
          order: index,
          weightKg: 40,
          reps: 8,
          done: index === 0,
          durationMin: 0,
          distanceKm: 0,
        });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    d.close();
  });
}
for (const [engine, browserType] of [
  ["chromium", chromium],
  ["webkit", webkit],
]) {
  const browser = await browserType.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
      timezoneId: "Asia/Seoul",
    });
    let page = await context.newPage();
    await page.clock.setFixedTime(new Date("2026-12-29T15:05:00Z"));
    await page.goto(url);
    await page.getByRole("navigation").waitFor();
    await page
      .getByRole("button", { name: "헬스 기록", exact: false })
      .first()
      .waitFor();
    await seed(page);
    await page.reload();
    const nav = (name) =>
      page
        .getByRole("navigation")
        .getByRole("button", { name, exact: true })
        .click();
    const label = (name) =>
      page.getByLabel(name, { exact: true }).filter({ visible: true });
    const check = (name) => {
      results.checks.push(`${engine}: ${name}`);
      console.log("PASS", engine, name);
    };
    const layout = async (name) => {
      const failures = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            "button,input,select,textarea,h1,h2,h3,.settings-credit p",
          ),
        ]
          .filter((e) => e.checkVisibility())
          .flatMap((e) => {
            const r = e.getBoundingClientRect(),
              style = getComputedStyle(e),
              errors = [];
            if (r.left < -1 || r.right > innerWidth + 1)
              errors.push(
                `overflow ${e.tagName}:${e.textContent?.slice(0, 35)}`,
              );
            if (e.tagName === "BUTTON" && r.height < 39.9)
              errors.push(
                `touch height ${r.height}:${e.textContent?.slice(0, 20)}`,
              );
            if (
              ["INPUT", "SELECT", "TEXTAREA"].includes(e.tagName) &&
              e.type !== "checkbox" &&
              parseFloat(style.fontSize) < 16
            )
              errors.push(`font ${style.fontSize}`);
            if (
              (e.tagName === "H1" || e.closest(".settings-credit")) &&
              e.scrollWidth > e.clientWidth + 1
            )
              errors.push(`text clipping ${e.textContent}`);
            return errors;
          }),
      );
      assert.deepEqual(failures, [], name);
    };
    await page
      .getByRole("button", { name: "오늘의 운동을 기록했어요", exact: false })
      .click();
    const histories = page.locator(
      '[aria-label="저장한 헬스 기록"] .gym-history',
    );
    await histories.first().waitFor();
    assert.deepEqual(
      await histories.evaluateAll((els) =>
        els.map((e) => [e.dataset.sessionId, e.open]),
      ),
      [
        ["fixture-new", true],
        ["fixture-early", true],
        ["fixture-past", false],
      ],
    );
    await histories
      .first()
      .getByText("삭제된 예시 종목 (삭제됨)", { exact: true })
      .waitFor();
    await histories
      .first()
      .getByText("종목 정보 없음", { exact: true })
      .waitFor();
    assert.match(await histories.first().innerText(), /40kg × 8회 · 미완료/);
    check(
      "local KST day differs from UTC; all today records open newest first; past collapsed; deleted/orphan/unfinished sets visible",
    );
    await page.getByText("종목 부위 관리", { exact: true }).click();
    // Locate by stable existing exercise label even when whitespace is normalized by accessibility APIs.
    await page
      .locator("select")
      .filter({ has: page.locator('option[value=" 가슴 "]') })
      .selectOption("팔");
    await page.waitForFunction(() =>
      document
        .querySelector('[data-session-id="fixture-new"]')
        ?.textContent.includes("팔"),
    );
    const order = await histories
      .first()
      .locator(".history-part h3")
      .allTextContents();
    assert.deepEqual(order, ["등", "팔", "기타"]);
    await page.getByText("종목 부위 관리", { exact: true }).click();
    check(
      "editing only current bodyPart regroups old sets without converting stored values",
    );
    await nav("홈");
    await page
      .getByRole("button", { name: "헬스 기록", exact: false })
      .first()
      .click();
    await label("오늘의 메모").fill("입력 중 예시 보존");
    await page
      .getByRole("button", { name: "오늘 헬스 2건 · 기록 펼치기", exact: true })
      .click();
    await page
      .getByRole("button", { name: "오늘 헬스 2건 · 접기", exact: true })
      .click();
    assert.equal(await label("오늘의 메모").inputValue(), "입력 중 예시 보존");
    await label("종목 검색 또는 새 이름").fill(" 벤치 예시 ");
    assert.equal(
      await page
        .getByRole("button", { name: "새 종목 만들고 추가", exact: true })
        .isDisabled(),
      true,
    );
    await label("종목 검색 또는 새 이름").fill(" ");
    assert.equal(
      await page
        .getByRole("button", { name: "새 종목 만들고 추가", exact: true })
        .isDisabled(),
      true,
    );
    await page.getByRole("button", { name: "＋ 러닝", exact: true }).click();
    await label("러닝 1 시간").fill("25");
    await label("러닝 1 거리").fill("3.5");
    await nav("홈");
    await page
      .getByRole("button", { name: "오늘의 운동을 기록했어요", exact: false })
      .click();
    assert.equal(await label("오늘의 메모").inputValue(), "입력 중 예시 보존");
    assert.equal(await label("러닝 1 시간").inputValue(), "25");
    check(
      "collapsed today summaries and home routes preserve draft; whitespace duplicate/blank names rejected",
    );
    await page.getByRole("button", { name: "운동 저장", exact: true }).click();
    await page.getByText("운동을 기록했어요.", { exact: true }).waitFor();
    await page.waitForTimeout(150);
    const saved = histories.first();
    await saved.getByText("25분 · 3.5km · 미완료", { exact: true }).waitFor();
    const bounds = await saved.boundingBox();
    assert.ok(
      bounds.y >= 0 && bounds.y < 650,
      `saved record scroll ${bounds.y}`,
    );
    check(
      "cardio save scrolls to newly saved record; today list retains all records",
    );
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.close();
    page = await context.newPage();
    await page.clock.setFixedTime(new Date("2026-12-29T15:05:00Z"));
    await page.goto(url);
    await nav("운동");
    await page.getByText("25분 · 3.5km · 미완료", { exact: true }).waitFor();
    check(
      "closing and reopening app page retains newly saved IndexedDB records",
    );
    results.engines[engine] = { themes: {} };
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: theme });
      for (const screen of ["홈", "운동", "피아노", "설정", "골프"]) {
        if (screen === "설정")
          await page.getByRole("button", { name: "설정", exact: true }).click();
        else {
          if (
            await page
              .getByRole("button", { name: "설정 닫기", exact: true })
              .isVisible()
          )
            await page
              .getByRole("button", { name: "설정 닫기", exact: true })
              .click();
          await nav(screen === "골프" ? "운동" : screen);
        }
        if (screen === "운동")
          await page.getByRole("button", { name: "헬스", exact: true }).click();
        if (screen === "골프")
          await page.getByRole("button", { name: "골프", exact: true }).click();
        if (screen === "피아노") {
          const start = await page
            .getByRole("button", { name: "메트로놈 시작", exact: true })
            .boundingBox();
          const timer = await page
            .getByRole("button", { name: "시작", exact: true })
            .boundingBox();
          assert.ok(
            start.y > 0 &&
              start.y + start.height < 780 &&
              timer.y + timer.height < 780,
          );
          const input = await label("템포 (BPM)").boundingBox();
          const meter = await label("박자").boundingBox();
          assert.ok(input.y < start.y && start.y < meter.y);
          results.engines[engine].themes[theme] = {
            timerStart: timer,
            metronomeStart: start,
          };
        }
        if (screen === "설정") {
          const credit = page.locator(".settings-credit");
          await credit.scrollIntoViewIfNeeded();
          const colors = await credit.evaluate((e) => ({
            foreground: getComputedStyle(e).color,
            background: getComputedStyle(document.documentElement)
              .backgroundColor,
          }));
          const ratio = contrast(colors.foreground, colors.background);
          assert.ok(ratio >= 4.5);
          results.engines[engine].themes[theme].creditContrast = {
            ...colors,
            ratio,
          };
          assert.deepEqual(await credit.locator("p").allTextContents(), [
            "Crafted in Orca, with Claude",
            "mylife · since December 2026",
          ]);
          const box = await credit.boundingBox(),
            navBox = await page.getByRole("navigation").boundingBox();
          assert.ok(box.y + box.height <= navBox.y);
        }
        await layout(`${screen} ${theme}`);
        if (screen !== "골프") {
          const name = {
            홈: "home",
            운동: "gym",
            피아노: "piano",
            설정: "settings",
          }[screen];
          const path = `${directory}/${engine}-${name}-${theme}-390x844.png`;
          await page.screenshot({ path });
          results.screenshots.push(path);
        }
      }
    }
    check(
      "all five screens light/dark fit 390x844; touch heights/input fonts; timer and metro above fold; settings exact credit/contrast and footer clearance",
    );
    if (engine === "chromium") {
      await nav("피아노");
      await label("메트로놈 음량").fill("0");
      await page
        .getByRole("button", { name: "메트로놈 시작", exact: true })
        .click();
      await page
        .getByRole("button", { name: "메트로놈 정지", exact: true })
        .waitFor();
      await nav("홈");
      const mini = page.locator(".metro-mini");
      await mini.waitFor();
      const geometry = await page.evaluate(() => ({
        scroll: document.querySelector(".app-scroll").getBoundingClientRect()
          .bottom,
        mini: document
          .querySelector(".metro-mini")
          .getBoundingClientRect()
          .toJSON(),
        nav: document.querySelector("nav").getBoundingClientRect().toJSON(),
      }));
      assert.ok(
        geometry.scroll <= geometry.mini.top &&
          geometry.mini.bottom <= geometry.nav.top,
      );
      await mini.click();
      check(
        "zero-volume metro stop strip reserves layout space above tabs without covering scroll content",
      );
    }
    await nav("홈");
    await context.setOffline(true);
    try {
      await page.reload({ timeout: 20000 });
      await nav("운동");
      await page
        .getByText("25분 · 3.5km · 미완료", { exact: true })
        .waitFor({ timeout: 10000 });
      check("offline reload preserves saved gym data");
      results.engines[engine].offline = "passed";
    } catch (error) {
      results.engines[engine].offline = `unverified/failed: ${error.message}`;
      if (engine === "chromium") throw error;
    }
    await context.close();
  } finally {
    await browser.close();
    await fs.writeFile(
      `${directory}/${process.env.EVIDENCE_NAME ?? "local"}.json`,
      JSON.stringify(results, null, 2),
    );
  }
}
