import { probeWebkitHostScale } from "./webkit-scale.mjs";
import { chromium, webkit } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

const url = process.env.PREVIEW_URL ?? "http://127.0.0.1:4173/mylife/";
const screenshotDir = process.env.SCREENSHOT_DIR ?? "";
if (screenshotDir) await fs.mkdir(screenshotDir, { recursive: true });

const LAYOUT_WIDTHS = [390, 375];

async function checkLayout(page, contextName, expectedCssWidth) {
  const failures = await page.evaluate((targetWidth) => {
    const errors = [];
    const doc = document.documentElement;
    const viewportWidth = doc.clientWidth;
    if (Math.abs(viewportWidth - targetWidth) > 1) {
      errors.push(
        `unexpected viewport width: clientWidth=${viewportWidth}, innerWidth=${window.innerWidth}, expected=${targetWidth}`,
      );
    }
    if (doc.scrollWidth > viewportWidth) {
      errors.push(
        `page horizontal overflow: scrollWidth=${doc.scrollWidth} > clientWidth=${viewportWidth}`,
      );
    }
    if (doc.scrollWidth > window.innerWidth + 1) {
      errors.push(
        `page horizontal overflow: scrollWidth=${doc.scrollWidth} > innerWidth=${window.innerWidth}`,
      );
    }
    if (document.body.scrollWidth > viewportWidth) {
      errors.push(
        `body horizontal overflow: body.scrollWidth=${document.body.scrollWidth} > clientWidth=${viewportWidth}`,
      );
    }
    const selectors = [
      "button",
      "input",
      "select",
      "textarea",
      "h1",
      "h2",
      "h3",
      "nav button",
      ".meals-stat-box",
      ".meal-home-link",
      ".meals-recent-chip",
      ".meal-trend-row",
      ".meals-approx-tag",
      ".meal-home-action",
    ].join(",");
    for (const el of document.querySelectorAll(selectors)) {
      if (!el.checkVisibility()) continue;
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const label = `${el.tagName}:${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 35)}`;
      if (r.left < -1 || r.right > viewportWidth + 1) {
        errors.push(
          `overflow ${label} (${Math.round(r.left)}..${Math.round(r.right)} vs ${viewportWidth})`,
        );
      }
      if (el.tagName === "BUTTON" && r.height < 39.9) {
        errors.push(`touch height ${r.height.toFixed(1)} ${label}`);
      }
      if (
        ["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName) &&
        el.type !== "checkbox" &&
        parseFloat(style.fontSize) < 16
      ) {
        errors.push(`small input font ${style.fontSize} ${label}`);
      }
      if (
        (el.matches(
          "nav button, h1, h2, h3, .meals-type-grid button, .meals-approx-tag, .meal-home-action",
        ) ||
          style.whiteSpace === "nowrap") &&
        el.scrollWidth > el.clientWidth + 1
      ) {
        errors.push(
          `text clipped ${label} (${el.scrollWidth} > ${el.clientWidth})`,
        );
      }
    }
    return errors;
  }, expectedCssWidth);
  assert.deepEqual(failures, [], `Layout issues on ${contextName}`);
}

async function waitForStatKcal(page, expected) {
  await page.waitForFunction(
    (want) =>
      document.querySelector(".meals-stat-box strong")?.textContent?.trim() ===
      want,
    expected,
  );
  assert.equal(
    await page.locator(".meals-stat-box strong").first().innerText(),
    expected,
  );
}

async function seedExtraData(page) {
  await page.evaluate(async () => {
    const d = await new Promise((resolve, reject) => {
      const req = indexedDB.open("mylife");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const stamp = "2026-12-31T00:00:00.000Z";
    const tx = d.transaction(["gymSessions", "gymSets", "meals"], "readwrite");
    tx.objectStore("gymSessions").put({
      id: "meal-test-session",
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      date: "2026-12-31",
      startedAt: stamp,
      endedAt: stamp,
      memo: "유산소 연계 테스트",
    });
    tx.objectStore("gymSets").put({
      id: "meal-test-set-done",
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      sessionId: "meal-test-session",
      exerciseId: "cardio-run",
      order: 0,
      weightKg: 0,
      reps: 0,
      done: true,
      durationMin: 30,
      distanceKm: 4.2,
      calories: 280,
    });
    tx.objectStore("gymSets").put({
      id: "meal-test-set-undone",
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      sessionId: "meal-test-session",
      exerciseId: "cardio-run",
      order: 1,
      weightKg: 0,
      reps: 0,
      done: false,
      durationMin: 15,
      distanceKm: 2,
      calories: 999,
    });
    for (const [id, date, kcal, protein] of [
      ["trend-1", "2026-12-29", 1680, 92],
      ["trend-2", "2026-12-27", 1920, 108],
      ["trend-3", "2026-12-15", 1750, 88],
    ]) {
      tx.objectStore("meals").put({
        id,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
        date,
        time: "12:00",
        mealType: "점심",
        items: [
          {
            name: "비빔밥",
            amount: "1그릇",
            kcal,
            protein,
            carbs: 80,
            fat: 18,
          },
        ],
        memo: "",
        source: "manual",
        photoId: null,
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    d.close();
  });
}

const engines = [["chromium", chromium]];
if (process.env.INCLUDE_WEBKIT !== "0") engines.push(["webkit", webkit]);

async function launchBrowser(engine, browserType) {
  if (engine !== "chromium") return browserType.launch({ headless: true });
  for (const options of [
    { headless: true },
    { headless: true, channel: "chrome" },
    { headless: true, channel: "msedge" },
  ]) {
    try {
      return await browserType.launch(options);
    } catch {
      // Try next installed Chromium channel.
    }
  }
  return browserType.launch({ headless: true });
}

for (const [engine, browserType] of engines) {
  const browser = await launchBrowser(engine, browserType);
  try {
    const hostScale =
      engine === "webkit" ? await probeWebkitHostScale(browser) : 1;
    const hasNonUnitHostScale =
      engine === "webkit" && Math.abs(hostScale - 1) > 0.01;
    const viewportFor = (cssWidth, cssHeight = 844) =>
      hasNonUnitHostScale
        ? {
            width: Math.round(cssWidth * hostScale),
            height: Math.round(cssHeight * hostScale),
          }
        : { width: cssWidth, height: cssHeight };

    const context = await browser.newContext({
      viewport: viewportFor(390, 844),
      // On Windows hosts with non-100% display DPI, Playwright WinCairo WebKit's
      // fixedLayout (isMobile: true) pins the layout viewport to the unscaled
      // width while dividing innerWidth by the OS DPI scale, inflating scrollWidth
      // even on a blank document. Disable fixedLayout only when hostScale != 1
      // and scale the viewport so CSS clientWidth matches 390 / 375 exactly.
      isMobile: !hasNonUnitHostScale,
      hasTouch: true,
      deviceScaleFactor: 1,
      timezoneId: "Asia/Seoul",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.setFixedTime(new Date("2026-12-31T08:15:00+09:00"));
    await page.goto(url);
    await page.getByRole("navigation").waitFor();

    const nav = (name) =>
      page
        .getByRole("navigation", { name: "주 메뉴" })
        .getByRole("button", { name, exact: true })
        .click();
    const label = (name) =>
      page.getByLabel(name, { exact: true }).filter({ visible: true });

    async function checkResponsiveThemes(screenName, screenshotSlug = "") {
      for (const width of LAYOUT_WIDTHS) {
        await page.setViewportSize(viewportFor(width, 844));
        for (const theme of ["light", "dark"]) {
          await page.emulateMedia({ colorScheme: theme });
          await checkLayout(
            page,
            `${engine} ${screenName} ${width}px ${theme}`,
            width,
          );
          if (screenshotDir && screenshotSlug && width === 390) {
            await page.screenshot({
              path: path.join(
                screenshotDir,
                `${engine}-${screenshotSlug}-${theme}.png`,
              ),
            });
          }
        }
      }
      await page.setViewportSize(viewportFor(390, 844));
      await page.emulateMedia({ colorScheme: "light" });
    }

    // 1. Verify 5 bottom tabs and initial Home meal one-liner
    assert.equal(
      await page.getByRole("navigation").getByRole("button").count(),
      5,
    );
    await page.getByText("오늘 식단 · 아직 기록이 없어요").waitFor();
    await checkResponsiveThemes("home-empty");

    // Click home meal line -> opens Meals tab
    await page
      .getByRole("button", { name: /오늘 식단 · 아직 기록이 없어요/ })
      .click();
    await page.getByRole("heading", { name: /오늘의 식탁/ }).waitFor();
    // Cardio box must be hidden when no gymSets.calories exists
    assert.equal(await page.getByLabel("완료한 유산소 칼로리").count(), 0);
    assert.ok(
      !(await page.locator("main").innerText()).includes("남은 칼로리"),
    );

    // 2. Direct input: auto mealType = 아침 at 08:15, change to 점심, add/edit/delete items
    await page
      .getByRole("button", { name: "＋ 직접 입력", exact: true })
      .click();
    assert.equal(
      await page
        .getByRole("group", { name: "끼니 선택" })
        .getByRole("button", { name: "아침", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await page
      .getByRole("group", { name: "끼니 선택" })
      .getByRole("button", { name: "점심", exact: true })
      .click();
    await label("음식 1 이름").fill("현미밥");
    await label("음식 1 양 (선택)").fill("1공기");
    const kcal = label("음식 1 칼로리 (kcal, 어림값)");
    await kcal.fill("280.5");
    await kcal.blur();
    assert.equal(await kcal.inputValue(), "280");
    await kcal.fill("300");
    await label("음식 1 단백질 (g, 어림값)").fill("6");

    await page
      .getByRole("button", { name: "＋ 음식 항목 추가", exact: true })
      .click();
    await label("음식 2 이름").fill("닭가슴살");
    await label("음식 2 양 (선택)").fill("150g");
    await label("음식 2 칼로리 (kcal, 어림값)").fill("220");
    await label("음식 2 단백질 (g, 어림값)").fill("40");

    await page
      .getByRole("button", { name: "＋ 음식 항목 추가", exact: true })
      .click();
    await label("음식 3 이름").fill("지울항목");
    await page
      .getByRole("button", { name: "음식 3 삭제", exact: true })
      .click();
    assert.equal(await label("음식 3 이름").count(), 0);
    await label("식단 메모 (선택)").fill("점심 한 끼");

    await checkResponsiveThemes("meals-editor", "meals-editor");

    await page.getByRole("button", { name: "식단 저장", exact: true }).click();
    await page.getByText("식단을 기록했어요.", { exact: true }).waitFor();
    await page.getByText("현미밥", { exact: false }).first().waitFor();
    await page
      .getByText("520 kcal · 단백질 46g (어림값)", { exact: true })
      .waitFor();

    // 3. Recent menu re-add
    await page
      .locator(".meals-recent-chip", { hasText: "현미밥" })
      .first()
      .click();
    assert.equal(await label("음식 1 이름").inputValue(), "현미밥");
    await page.getByRole("button", { name: "식단 저장", exact: true }).click();
    await waitForStatKcal(page, "820");

    // 4. Edit existing meal & delete meal
    await page
      .getByRole("button", { name: "수정", exact: true })
      .first()
      .click();
    await checkResponsiveThemes("meals-edit");
    await label("음식 1 칼로리 (kcal, 어림값)").fill("250");
    await page.getByRole("button", { name: "식단 저장", exact: true }).click();
    await waitForStatKcal(page, "770");

    page.once("dialog", (d) => d.accept());
    await page
      .getByRole("button", { name: "삭제", exact: true })
      .first()
      .click();
    await page.getByText("식단 기록을 삭제했어요.", { exact: true }).waitFor();

    // 5. Optional goals in Settings (exceeded kcal + below protein, neutral color)
    await page.getByRole("button", { name: "설정", exact: true }).click();
    await label("목표 칼로리 (kcal, 선택)").fill("500");
    await label("목표 단백질 (g, 선택)").fill("100");
    await checkResponsiveThemes("settings", "settings");
    await page.getByRole("button", { name: "설정 닫기", exact: true }).click();

    // 6. Seed cardio calories + past trend meals and reload
    await seedExtraData(page);
    await page.reload();
    await page.getByRole("navigation").waitFor();

    // Check Home one-liner in light & dark across 390 & 375
    await page
      .getByText(/오늘 식단 · 520 kcal · 단백질 46g \(어림값\)/)
      .waitFor();
    await checkResponsiveThemes("home-filled", "home");

    // Check Meals Today screen with goals + cardio calories in light & dark across 390 & 375
    await nav("식단");
    await page.getByText("목표 500 kcal", { exact: true }).waitFor();
    await page.getByText("목표 100 g", { exact: true }).waitFor();
    const cardioBox = page.getByLabel("완료한 유산소 칼로리");
    await cardioBox.waitFor();
    assert.match(await cardioBox.innerText(), /280 kcal/);
    assert.ok(
      !(await page.locator("main").innerText()).includes("남은 칼로리"),
    );
    await checkResponsiveThemes("meals-today", "meals-today");

    // Check 7-day & 30-day trend view in light & dark across 390 & 375
    await page
      .getByRole("tab", { name: "7일 · 30일 추세", exact: true })
      .click();
    for (const period of ["최근 7일", "최근 30일"]) {
      await page.getByRole("button", { name: period, exact: true }).click();
      const slug = period === "최근 7일" ? "meals-trend-7d" : "meals-trend-30d";
      await checkResponsiveThemes(`meals-trend-${period}`, slug);
    }

    // Clear goals and verify goals disappear from Today view
    await page.getByRole("tab", { name: "오늘 식단", exact: true }).click();
    await page.getByText("식단 목표 설정 (선택)", { exact: true }).click();
    await page
      .getByRole("button", { name: "식단 목표 비우기", exact: true })
      .click();
    await page.getByText("목표 500 kcal").waitFor({ state: "detached" });
    await page.getByText("목표 100 g").waitFor({ state: "detached" });

    // 7. Midnight rollover: returning after midnight updates Today view and new entry date/mealType
    await nav("홈");
    await page.clock.setFixedTime(new Date("2027-01-01T12:30:00+09:00"));
    await nav("식단");
    assert.equal(await label("식단 조회 날짜").inputValue(), "2027-01-01");
    await page
      .getByRole("heading", { name: "오늘 먹은 양", exact: true })
      .waitFor();
    await page.getByText("아직 오늘 기록한 식단이 없어요.").waitFor();
    await waitForStatKcal(page, "0");

    await page
      .getByRole("button", { name: "＋ 직접 입력", exact: true })
      .click();
    assert.equal(await label("식단 날짜").inputValue(), "2027-01-01");
    assert.equal(await label("먹은 시각").inputValue(), "12:30");
    assert.equal(
      await page
        .getByRole("group", { name: "끼니 선택" })
        .getByRole("button", { name: "점심", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await label("음식 1 이름").fill("김밥");
    await label("음식 1 칼로리 (kcal, 어림값)").fill("400");
    await label("음식 1 단백질 (g, 어림값)").fill("12");
    await page.getByRole("button", { name: "식단 저장", exact: true }).click();
    await page.getByText("식단을 기록했어요.", { exact: true }).waitFor();
    assert.equal(await label("식단 조회 날짜").inputValue(), "2027-01-01");
    await waitForStatKcal(page, "400");

    // 8. In-progress draft date/mealType must NOT change when midnight passes
    await page.clock.setFixedTime(new Date("2027-01-01T23:50:00+09:00"));
    await page
      .getByRole("button", { name: "＋ 직접 입력", exact: true })
      .click();
    assert.equal(await label("식단 날짜").inputValue(), "2027-01-01");
    assert.equal(
      await page
        .getByRole("group", { name: "끼니 선택" })
        .getByRole("button", { name: "간식", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await label("음식 1 이름").fill("야식 토스트");
    await label("음식 1 칼로리 (kcal, 어림값)").fill("250");
    await label("음식 1 단백질 (g, 어림값)").fill("8");

    await page.clock.setFixedTime(new Date("2027-01-02T07:30:00+09:00"));
    await nav("홈");
    await nav("식단");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    assert.equal(await label("식단 날짜").inputValue(), "2027-01-01");
    assert.equal(await label("음식 1 이름").inputValue(), "야식 토스트");
    assert.equal(
      await page
        .getByRole("group", { name: "끼니 선택" })
        .getByRole("button", { name: "간식", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await page.getByRole("button", { name: "식단 저장", exact: true }).click();
    await page.getByText("식단을 기록했어요.", { exact: true }).waitFor();
    assert.equal(await label("식단 조회 날짜").inputValue(), "2027-01-01");
    await waitForStatKcal(page, "650");
    await page.getByRole("button", { name: "오늘", exact: true }).click();
    assert.equal(await label("식단 조회 날짜").inputValue(), "2027-01-02");
    await waitForStatKcal(page, "0");

    // 9. Manually selected custom date must NOT change across midnight
    await label("식단 조회 날짜").fill("2026-12-31");
    await waitForStatKcal(page, "520");
    await page.clock.setFixedTime(new Date("2027-01-03T19:10:00+09:00"));
    await nav("홈");
    await nav("식단");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    assert.equal(await label("식단 조회 날짜").inputValue(), "2026-12-31");
    await waitForStatKcal(page, "520");
    await page
      .getByRole("button", { name: "＋ 직접 입력", exact: true })
      .click();
    assert.equal(await label("식단 날짜").inputValue(), "2026-12-31");
    await page.getByRole("button", { name: "취소", exact: true }).click();
    await page.getByRole("button", { name: "오늘", exact: true }).click();
    assert.equal(await label("식단 조회 날짜").inputValue(), "2027-01-03");

    // 10. Staying on Meals Today screen across midnight updates Today totals and new entry
    await page.clock.setFixedTime(new Date("2027-01-04T18:45:00+09:00"));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    assert.equal(await label("식단 조회 날짜").inputValue(), "2027-01-04");
    await page
      .getByRole("heading", { name: "오늘 먹은 양", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "＋ 직접 입력", exact: true })
      .click();
    assert.equal(await label("식단 날짜").inputValue(), "2027-01-04");
    assert.equal(await label("먹은 시각").inputValue(), "18:45");
    assert.equal(
      await page
        .getByRole("group", { name: "끼니 선택" })
        .getByRole("button", { name: "저녁", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await page.getByRole("button", { name: "취소", exact: true }).click();

    assert.deepEqual(errors, []);
    console.log(
      `PASS ${engine}: all meals flows and 390/375 light/dark checks`,
    );
    await context.close();
  } finally {
    await browser.close();
  }
}
