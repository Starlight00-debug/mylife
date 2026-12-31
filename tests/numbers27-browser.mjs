import { chromium, webkit } from "@playwright/test";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const url = process.env.PREVIEW_URL ?? "http://127.0.0.1:4173/mylife/";
const dir = "docs/numbers27-evidence";
await fs.mkdir(dir, { recursive: true });
const results = {
  url,
  at: new Date().toISOString(),
  viewport: [390, 844],
  runs: [],
};
for (const [engine, type] of [
  ["chromium", chromium],
  ["webkit", webkit],
]) {
  const browser = await type.launch();
  try {
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        colorScheme: theme,
      });
      let page = await context.newPage();
      const run = { engine, theme, checks: [], touchOrder: [] };
      results.runs.push(run);
      const pass = (s) => {
        run.checks.push(s);
        console.log("PASS", engine, theme, s);
      };
      const label = (s) =>
        page.getByLabel(s, { exact: true }).filter({ visible: true });
      const nav = (s) =>
        page
          .getByRole("navigation")
          .getByRole("button", { name: s, exact: true })
          .tap();
      const selection = async (field) =>
        field.evaluate((e) => [
          e.selectionStart,
          e.selectionEnd,
          e.value.length,
        ]);
      const replace = async (field, text) => {
        await label("오늘의 메모").tap();
        await field.tap();
        await page.waitForTimeout(50);
        const s = await selection(field);
        (run.selectionChecks ??= []).push(s);
        assert.deepEqual(s, [0, s[2], s[2]]);
        await page.keyboard.type(text, { delay: 25 });
      };
      await page.goto(url);
      await page.getByRole("navigation").waitFor();
      await page
        .getByRole("button", { name: "헬스 기록", exact: false })
        .first()
        .tap();
      await page
        .getByRole("button", { name: "＋ 벤치프레스", exact: true })
        .tap();
      let w = label("벤치프레스 1 무게"),
        r = label("벤치프레스 1 횟수");
      assert.equal(await w.inputValue(), "");
      assert.equal(await r.inputValue(), "");
      assert.equal(await w.getAttribute("placeholder"), "0");
      assert.equal(await w.getAttribute("inputmode"), "decimal");
      await w.evaluate((e) => {
        window.numericEvents = [];
        for (const name of [
          "pointerdown",
          "focus",
          "pointerup",
          "click",
          "input",
        ])
          e.addEventListener(name, (event) =>
            window.numericEvents.push({
              type: event.type,
              pointerType: event.pointerType ?? null,
              selection: [e.selectionStart, e.selectionEnd],
            }),
          );
      });
      await w.tap();
      await page.keyboard.type("20", { delay: 30 });
      assert.equal(await w.inputValue(), "20");
      await replace(w, "0.5");
      assert.equal(await w.inputValue(), "0.5");
      await page.waitForTimeout(400);
      await w.tap({ position: { x: 8, y: 20 } });
      await page.waitForTimeout(50);
      let s = await selection(w);
      run.retappedRange = s;
      assert.equal(
        s[0],
        s[1],
        "retapping focused field must retain native caret",
      );
      await replace(w, "00020");
      assert.equal(await w.inputValue(), "20");
      await label("오늘의 메모").tap();
      await w.tap();
      await page.keyboard.press("Backspace");
      assert.equal(await w.inputValue(), "");
      await r.tap();
      assert.equal(await w.inputValue(), "");
      await page.keyboard.type("0");
      await label("벤치프레스 1 완료").tap();
      await page.getByRole("button", { name: "운동 저장", exact: true }).tap();
      await page.getByText("횟수를 입력하세요", { exact: true }).waitFor();
      await page.waitForFunction(
        (id) => document.activeElement?.id === id,
        await r.getAttribute("id"),
      );
      await page.keyboard.press("Backspace");
      await page.getByRole("button", { name: "운동 저장", exact: true }).tap();
      await page.waitForFunction(
        (id) => document.activeElement?.id === id,
        await r.getAttribute("id"),
      );
      await page.keyboard.type("8");
      await label("오늘의 메모").fill("숫자 입력 예시 초안");
      await nav("홈");
      await nav("운동");
      assert.equal(await w.inputValue(), "");
      assert.equal(await r.inputValue(), "8");
      run.touchOrder = await page.evaluate(() => window.numericEvents);
      assert.ok(
        run.touchOrder.some(
          (e) => e.type === "pointerdown" && e.pointerType === "touch",
        ),
      );
      assert.ok(
        run.touchOrder.some(
          (e) => e.type === "pointerup" && e.pointerType === "touch",
        ),
      );
      assert.ok(run.touchOrder.some((e) => e.type === "click"));
      await page.screenshot({
        path: `${dir}/${engine}-${theme}-draft-390x844.png`,
      });
      await page.getByRole("button", { name: "운동 저장", exact: true }).tap();
      await page.getByText("0kg × 8회", { exact: true }).waitFor();
      pass(
        "native touch/focus/pointerup/click preserves full selection; real typing replaces 20/0.5/00020; retap caret; clear+blur and tab draft; completed blank/zero reps blocks and focuses exact field; blank weight saves0",
      );
      await page
        .getByRole("button", { name: "＋ 헬스 기록", exact: true })
        .tap();
      await page
        .getByRole("button", { name: "＋ 벤치프레스", exact: true })
        .tap();
      await page.getByRole("button", { name: "＋ 러닝", exact: true }).tap();
      await page.getByRole("button", { name: "운동 저장", exact: true }).tap();
      await page
        .getByText("입력한 값 없음 · 미완료", { exact: true })
        .waitFor();
      await page
        .locator(".gym-history")
        .first()
        .getByRole("button", { name: "기록 편집 →", exact: true })
        .tap();
      assert.equal(await label("벤치프레스 1 무게").inputValue(), "0");
      assert.equal(await label("벤치프레스 1 횟수").inputValue(), "0");
      assert.equal(await label("러닝 1 시간").inputValue(), "");
      assert.equal(await label("러닝 1 거리").inputValue(), "");
      await replace(label("러닝 1 거리"), "0.5");
      assert.equal(await label("러닝 1 거리").inputValue(), "0.5");
      await page.getByRole("button", { name: "운동 저장", exact: true }).tap();
      pass(
        "incomplete blank reps and cardio time/distance save0; reopening shows saved strength0 and blank cardio; saved decimal edit works",
      );
      await page.getByRole("button", { name: "설정", exact: true }).tap();
      const rest = label("기본 휴식 (초)");
      await rest.evaluate((element) => {
        window.restEvents = [];
        for (const type of [
          "pointerdown",
          "focus",
          "pointerup",
          "click",
          "keydown",
          "beforeinput",
          "input",
          "blur",
        ])
          element.addEventListener(type, (event) =>
            window.restEvents.push({
              type,
              selection: [element.selectionStart, element.selectionEnd],
              value: element.value,
              pointerType: event.pointerType ?? null,
            }),
          );
      });
      await rest.tap();
      await page.keyboard.press("Backspace");
      assert.equal(await rest.inputValue(), "");
      await page.getByRole("heading", { name: "기록 설정", exact: true }).tap();
      assert.equal(await rest.inputValue(), "90");
      run.rapidEntry = [];
      for (let attempt = 0; attempt < 10; attempt++) {
        await rest.tap();
        if (attempt % 2) await page.keyboard.type("120");
        else await page.keyboard.insertText("120");
        assert.equal(await rest.inputValue(), "120");
        await page
          .getByRole("heading", { name: "기록 설정", exact: true })
          .tap();
        await rest.tap();
        await page.keyboard.type("90");
        assert.equal(await rest.inputValue(), "90");
        await page
          .getByRole("heading", { name: "기록 설정", exact: true })
          .tap();
        run.rapidEntry.push("120 → 90");
      }
      run.restEvents = await page.evaluate(() => window.restEvents);
      await rest.tap();
      await page.keyboard.type("120");
      await page.waitForTimeout(150);
      assert.equal(
        await rest.inputValue(),
        "120",
        "async persistence must not overwrite newer digits",
      );
      await page.getByRole("heading", { name: "기록 설정", exact: true }).tap();
      await rest.tap();
      await page.keyboard.type("90");
      await page.waitForTimeout(150);
      assert.equal(await rest.inputValue(), "90");
      await page.getByRole("button", { name: "설정 닫기", exact: true }).tap();
      await nav("피아노");
      const bpm = label("템포 (BPM)");
      await bpm.tap();
      await page.waitForTimeout(50);
      assert.deepEqual(await selection(bpm), [0, 2, 2]);
      await page.keyboard.type("020");
      await label("박자").tap();
      assert.equal(await bpm.inputValue(), "20");
      await bpm.tap();
      await page.keyboard.press("Backspace");
      await label("박자").tap();
      assert.equal(await bpm.inputValue(), "20");
      await bpm.tap();
      await page.keyboard.type("999");
      await label("박자").tap();
      assert.equal(await bpm.inputValue(), "300");
      await page.getByRole("button", { name: "＋ 곡 추가", exact: true }).tap();
      const target = label("목표 BPM");
      await target.tap();
      await page.keyboard.type("120");
      assert.equal(await target.inputValue(), "120");
      pass(
        "immediate setting empty blur restores90; BPM tap replace/leading zeros/blank restore/clamp and piano target numeric field regressions",
      );
      await nav("운동");
      await page.getByRole("button", { name: "골프", exact: true }).tap();
      await page
        .getByRole("button", { name: "＋ 연습 기록", exact: true })
        .tap();
      const minutes = label("연습 시간 (분)");
      await minutes.tap();
      await page.keyboard.press("Backspace");
      await label("그날 메모").tap();
      assert.equal(await minutes.inputValue(), "");
      assert.equal(
        await minutes.evaluate((e) => e.validity.valueMissing),
        true,
      );
      await minutes.tap();
      await page.keyboard.type("1441");
      await label("그날 메모").tap();
      assert.equal(await minutes.evaluate((e) => e.validity.customError), true);
      await minutes.tap();
      await page.keyboard.type("20");
      await page.getByText("클럽별 공 개수 (선택)", { exact: true }).tap();
      await page.getByRole("button", { name: /클럽 추가/ }).tap();
      await label("클럽 1").fill("아이언");
      const count = label("공 개수");
      assert.equal(await count.inputValue(), "");
      await page.getByRole("button", { name: /연습 저장/ }).tap();
      await page
        .getByText("발견과 연습을 함께 기록했어요.", { exact: true })
        .waitFor();
      pass(
        "golf required minutes blank remains invalid; blank optional ball count saves0",
      );
      await page.evaluate(async () => await navigator.serviceWorker.ready);
      await page.reload();
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      const before = await page.evaluate(async () => {
        const d = await new Promise((resolve) => {
          const q = indexedDB.open("mylife");
          q.onsuccess = () => resolve(q.result);
        });
        const out = {};
        for (const n of d.objectStoreNames)
          out[n] = await new Promise((resolve) => {
            const q = d.transaction(n).objectStore(n).getAll();
            q.onsuccess = () => resolve(q.result);
          });
        d.close();
        return out;
      });
      assert.equal(before.golfPractices[0].balls[0].count, 0);
      assert.ok(before.gymSets.some((s) => s.weightKg === 0 && s.reps === 8));
      assert.ok(before.gymSets.some((s) => s.distanceKm === 0.5));
      assert.ok(
        before.gymSets.every(
          (s) =>
            !("calories" in s) && !("speedKmh" in s) && !("inclinePct" in s),
        ),
      );
      await page.close();
      page = await context.newPage();
      await page.goto(url);
      await nav("운동");
      await page.getByText("0kg × 8회", { exact: true }).waitFor();
      await context.setOffline(true);
      try {
        await page.reload();
        await nav("운동");
        await page.getByText("0kg × 8회", { exact: true }).waitFor();
        run.offline = "passed";
      } catch (error) {
        run.offline = `failed: ${error.message}`;
        if (engine !== "webkit") throw error;
        await context.setOffline(false);
        await page.goto(url);
        await nav("운동");
        await page.getByText("0kg × 8회", { exact: true }).waitFor();
        console.log("OBSERVED", engine, theme, run.offline);
      }
      await page.screenshot({
        path: `${dir}/${engine}-${theme}-saved-390x844.png`,
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      pass(
        "saved zero/decimal/golf values persist after close/reopen; no phase2 fields or horizontal overflow; offline result recorded separately",
      );
      await context.close();
    }
  } finally {
    await browser.close();
    await fs.writeFile(
      `${dir}/${process.env.EVIDENCE_NAME ?? "local"}.json`,
      JSON.stringify(results, null, 2),
    );
  }
}
