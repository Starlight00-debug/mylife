import { probeWebkitHostScale } from "./webkit-scale.mjs";
import { chromium, expect, webkit } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const url = process.env.PREVIEW_URL ?? "http://127.0.0.1:4173/mylife/";
const dir =
  process.env.EVIDENCE_DIR ?? path.join(os.tmpdir(), "mylife-cardio-evidence");
await fs.mkdir(dir, { recursive: true });

for (const [engine, type] of [
  ["chromium", chromium],
  ["webkit", webkit],
]) {
  const browser = await type.launch();
  try {
    const scale = engine === "webkit" ? await probeWebkitHostScale(browser) : 1;
    const scaled = Math.abs(scale - 1) > 0.01;
    for (const colorScheme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: scaled
          ? { width: Math.round(390 * scale), height: Math.round(844 * scale) }
          : { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: !scaled,
        hasTouch: true,
        colorScheme,
        acceptDownloads: true,
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const label = (s) =>
        page.getByLabel(s, { exact: true }).filter({ visible: true });
      const button = (name) => page.getByRole("button", { name, exact: true });
      const field = (row, name) => label(`러닝 ${row} ${name}`);
      const type_ = async (row, name, text) => {
        await field(row, name).tap();
        await page.keyboard.type(text);
      };
      const blurTo = async (input, text) => {
        await input.tap();
        await page.keyboard.type(text);
        await label("오늘의 메모").tap();
      };
      const workout = () =>
        page
          .getByRole("navigation")
          .getByRole("button", { name: "운동", exact: true })
          .tap();
      const text = (s) =>
        page.getByText(s, { exact: true }).filter({ visible: true }).first();
      const fits = async (name) => {
        const bad = await page.evaluate(() => {
          const out = [
            ...document.querySelectorAll(
              ".cardio-row input, .cardio-row button, .cardio-row label > span, select",
            ),
          ]
            .filter((e) => e.checkVisibility())
            .filter((e) => {
              const r = e.getBoundingClientRect();
              const card = e.closest(".card")?.getBoundingClientRect();
              return (
                r.left < (card?.left ?? 0) ||
                r.right > (card?.right ?? innerWidth) + 0.5 ||
                (e.tagName === "SPAN" && e.scrollWidth > e.clientWidth)
              );
            })
            .map((e) => e.outerHTML.slice(0, 80));
          if (document.documentElement.scrollWidth > innerWidth)
            out.push("page overflow");
          return out;
        });
        assert.deepEqual(bad, [], name);
        await page.screenshot({
          path: path.join(dir, `${engine}-${colorScheme}-${name}.png`),
        });
      };
      const openForm = async () => {
        await button("＋ 헬스 기록").tap();
        await button("＋ 러닝").tap();
      };

      // The reason for a blocked save must be on screen, not only in the DOM:
      // above the bottom navigation and inside the viewport.
      const onScreen = async (message) => {
        const notice = page
          .getByText(message, { exact: true })
          .filter({ visible: true });
        await notice.waitFor();
        await expect
          .poll(async () => {
            const box = await notice.boundingBox();
            const nav = await page.getByRole("navigation").boundingBox();
            return box.y >= 0 && box.y + box.height <= nav.y;
          }, message)
          .toBe(true);
        return notice;
      };

      await page.goto(url);
      await page.getByRole("navigation").waitFor();
      await workout();

      // A blocked line far down the form, for strength and for cardio.
      for (const [first, second, target, message, fix] of [
        ["러닝", "벤치프레스", "횟수", "횟수를 입력하세요", "8"],
        [
          "벤치프레스",
          "러닝",
          "시간",
          "시간, 거리, 칼로리 중 하나를 입력하세요",
          "30",
        ],
      ]) {
        await button("＋ 헬스 기록").tap();
        await button(`＋ ${first}`).tap();
        for (let i = 0; i < 3; i++)
          await page
            .getByRole("button", { name: "＋ 세트 추가", exact: true })
            .tap();
        await button(`＋ ${second}`).tap();
        await label(`${second} 1 완료`).tap();
        await button("운동 저장").tap();
        const notice = await onScreen(message);
        await page.screenshot({
          path: path.join(
            dir,
            `${engine}-${colorScheme}-blocked-${target}.png`,
          ),
        });
        await expect(label(`${second} 1 ${target}`)).toBeFocused();
        await page.keyboard.type(fix);
        await expect(notice).toHaveCount(0);
        page.once("dialog", (d) => d.accept());
        await button("취소").tap();
      }

      await openForm();
      await field(1, "칼로리").waitFor();
      assert.deepEqual(
        await page
          .locator(".cardio-row input[inputmode]")
          .evaluateAll((inputs) =>
            inputs.map((e) => [e.getAttribute("aria-label"), e.inputMode]),
          ),
        [
          ["러닝 1 경사도", "decimal"],
          ["러닝 1 속도", "decimal"],
          ["러닝 1 시간", "decimal"],
          ["러닝 1 거리", "decimal"],
          ["러닝 1 칼로리", "numeric"],
        ],
      );

      // A completed line with nothing entered is blocked and focused.
      await label("러닝 1 완료").tap();
      await type_(1, "속도", "8.4");
      await button("운동 저장").tap();
      await text("시간, 거리, 칼로리 중 하나를 입력하세요").waitFor();
      await page.waitForFunction(() =>
        document.activeElement?.id.startsWith("gym-time-"),
      );

      // Automatic distance, hand edit, then clearing turns it on again.
      await page.keyboard.type("30");
      await expect(field(1, "거리")).toHaveValue("4.2");
      await type_(1, "거리", "4.35");
      await type_(1, "속도", "10");
      await expect(field(1, "거리")).toHaveValue("4.35");
      await field(1, "거리").tap();
      await page.keyboard.press("Backspace");
      await expect(field(1, "거리")).toHaveValue("");
      await field(1, "경사도").tap();
      await page.waitForFunction(
        () =>
          document.querySelector('[aria-label="러닝 1 거리"]').value === "5",
      );
      await page.keyboard.type("1");
      await type_(1, "속도", "8.4");
      await expect(field(1, "거리")).toHaveValue("4.2");
      await type_(1, "칼로리", "280");

      // Second completed line with a hand-typed distance, third not completed.
      await button("＋ 세트 추가").tap();
      await type_(2, "시간", "10");
      await type_(2, "거리", "1.5");
      await label("러닝 2 완료").tap();
      await button("＋ 세트 추가").tap();
      await type_(3, "시간", "99");
      // Integer fields drop the fraction, typed key by key or pasted.
      for (const name of ["러닝 1 칼로리", "벤치프레스 1 횟수"]) {
        if (name.startsWith("벤치")) await button("＋ 벤치프레스").tap();
        const input = label(name);
        const blur = () => label("오늘의 메모").tap();
        for (const [text, result] of [
          ["280.5", "280"],
          ["12.34", "12"],
        ]) {
          await blur();
          await input.tap();
          await page.keyboard.type(text, { delay: 20 });
          await blur();
          await expect(input, `${name} typed ${text}`).toHaveValue(result);
          await label("오늘의 메모").fill(text);
          await label("오늘의 메모").press("ControlOrMeta+a");
          await page.keyboard.press("ControlOrMeta+c");
          await input.tap();
          await page.keyboard.press("ControlOrMeta+a");
          await page.keyboard.press("ControlOrMeta+v");
          await blur();
          await expect(input, `${name} pasted ${text}`).toHaveValue(result);
        }
        await label("오늘의 메모").fill("");
      }
      await page.getByRole("button", { name: "세트 삭제" }).last().tap();
      await blurTo(label("러닝 1 칼로리"), "280");

      // Distance and calories share the second line at equal width.
      const widths = [];
      for (const name of ["거리", "칼로리"])
        widths.push((await field(1, name).boundingBox()).width);
      assert.ok(Math.abs(widths[0] - widths[1]) < 1, `widths ${widths}`);
      await fits("form");
      await button("운동 저장").tap();
      await text("운동을 기록했어요.").waitFor();
      const saved = async () => {
        await text("30분 · 4.2km · 280kcal · 경사 1% · 8.4km/h").waitFor();
        await text("10분 · 1.5km").waitFor();
        await text("99분 · 미완료").waitFor();
        await text("합계 40분 · 5.7km · 280kcal").waitFor();
      };
      await saved();
      await fits("history");
      await page
        .getByRole("navigation")
        .getByRole("button", { name: "식단", exact: true })
        .tap();
      await expect(page.getByLabel("완료한 유산소 칼로리")).toContainText(
        "280 kcal",
      );

      // Reopen the app.
      await page.reload();
      await workout();
      await saved();

      // Editing: calculated distance stays automatic, typed distance is kept.
      await button("기록 편집 →").tap();
      await expect(field(1, "경사도")).toHaveValue("1");
      await expect(field(1, "칼로리")).toHaveValue("280");
      await expect(field(2, "칼로리")).toHaveValue("");
      await expect(field(2, "속도")).toHaveValue("");
      await type_(1, "속도", "10");
      await expect(field(1, "거리")).toHaveValue("5");
      await type_(2, "속도", "12");
      await expect(field(2, "거리")).toHaveValue("1.5");
      await type_(1, "속도", "8.4");
      await button("운동 저장").tap();
      await text("10분 · 1.5km · 12km/h").waitFor();

      // Load previous: incline, speed, time; distance derived, calories blank.
      await openForm();
      await button("이전 기록 불러오기").tap();
      await expect(field(1, "경사도")).toHaveValue("1");
      await expect(field(1, "속도")).toHaveValue("8.4");
      await expect(field(1, "시간")).toHaveValue("30");
      await expect(field(1, "거리")).toHaveValue("4.2");
      await expect(field(1, "칼로리")).toHaveValue("");
      await expect(field(2, "거리")).toHaveValue("2");
      page.once("dialog", (d) => d.accept());
      await button("취소").tap();

      // Growth by distance, time and calories, completed lines only.
      const running = await label("종목 선택")
        .locator("option", { hasText: "러닝" })
        .getAttribute("value");
      await label("종목 선택").selectOption(running);
      for (const [metric, total] of [
        ["distanceKm", "5.7"],
        ["durationMin", "40"],
        ["calories", "280"],
      ]) {
        await label("그래프 항목").selectOption(metric);
        assert.equal(await page.locator(".bar-row b").innerText(), total);
      }
      await label("그래프 항목").scrollIntoViewIfNeeded();
      await fits("growth");

      // Backup file, clear the records, restore it through the settings UI.
      await page.getByRole("button", { name: "설정", exact: true }).tap();
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: /JSON 내보내기/ }).tap(),
      ]);
      const backup = path.join(dir, `${engine}-${colorScheme}-backup.json`);
      await file.saveAs(backup);
      const json = JSON.parse(await fs.readFile(backup, "utf8"));
      assert.ok(
        json.tables.gymSets.some(
          (s) => s.calories === 280 && s.speedKmh === 8.4 && s.inclinePct === 1,
        ),
      );
      await page.evaluate(async () => {
        const db = await new Promise((resolve) => {
          const q = indexedDB.open("mylife");
          q.onsuccess = () => resolve(q.result);
        });
        const tx = db.transaction(["gymSessions", "gymSets"], "readwrite");
        tx.objectStore("gymSessions").clear();
        tx.objectStore("gymSets").clear();
        await new Promise((resolve) => (tx.oncomplete = resolve));
        db.close();
      });
      page.on("dialog", (d) => d.accept());
      await page.locator('input[type="file"]').setInputFiles(backup);
      await page
        .getByText("파일에서 복원했습니다.", { exact: false })
        .waitFor();
      await page.reload();
      await workout();
      await text("30분 · 4.2km · 280kcal · 경사 1% · 8.4km/h").waitFor();
      assert.deepEqual(errors, []);
      console.log("PASS", engine, colorScheme);
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
console.log("Screenshots:", dir);
